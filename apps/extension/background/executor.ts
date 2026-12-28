import { needsPaymentReview, paymentEvidence, recoverPayment } from '../lib/payment-evidence';
import { confirmedFailure, validateSafePayment } from './safe';
import { decodeSignedEip1559 } from '../lib/signed-evm';
import { attemptFor, blocksRetry, conflictRecovery, provenUnsent, reservesNonce, executionState } from '../lib/execution-state';
import { type ChainSnapshot, checkpointAllows, checkpointKey, dispute, canonicalHash, finalityPolicy, chainSnapshot, receiptState, snapshotRead, verifySnapshot, coolDown } from './finality';
import { matchesExecution, reconcileOutcome } from './business-outcome';
import { saveExecution as save } from './execution-store';
// 执行状态机（架构 §9）：广播前已持久化；超时进入 unknown，先查链再决定重播同一笔交易；
// 不因重试创建新付款（只会重播同一份已签字节）。
import { KV, STORES, openDb, audit, get, getAll, kvGet } from '../lib/db';
import { quantity, toQuantity, type Hex } from '../lib/hex';
import * as rpc from '../lib/rpc';
import type { Execution, SafeProposal, Network, Plan } from '../lib/types';
import { buildReport } from './report';
import { pollBtcExecutions } from './btc';
import { walletContext, type WalletContext } from '../lib/wallet-epoch';
import { maybeNarrate } from './ai';
import { configuredNetwork, getNetwork } from './settings';

const inflight = new Set<string>();

// 先持久化发送意图。若进程在网络调用前后终止，下次只能按结果未知查链。
async function reserveBroadcast(e: Execution, ctx: WalletContext, error?: string,
    failure?: Awaited<ReturnType<typeof confirmedFailure>>, authorized?: ChainSnapshot, configured?: Network): Promise<boolean> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORES.executions, STORES.kv], 'readwrite', { durability: 'strict' });
    const store = tx.objectStore(STORES.executions);
    const attempts = store.getAll();
    const checkpoint = authorized ? tx.objectStore(STORES.kv).get(checkpointKey(e.chainId)) : undefined;
    const networks = tx.objectStore(STORES.kv).get(KV.networks);
    const proposals = tx.objectStore(STORES.kv).get('safeProposals');
    let next: Execution | undefined;
    tx.onabort = () => reject(tx.error ?? new Error('BROADCAST_ABORTED'));
    tx.oncomplete = () => {
      if (next) Object.assign(e, next);
      resolve(next?.broadcast?.phase === 'sending');
    };
    proposals.onsuccess = () => {
      if (ctx.signal.aborted) return;
      const all: Execution[] = attempts.result;
      const current = all.find(a => a.planId === e.planId);
      if (!current || !executionState(current).canBroadcast || current.status !== e.status ||
          current.updatedAt !== e.updatedAt || current.raw !== e.raw || current.txHash !== e.txHash ||
          current.safeProposalId !== e.safeProposalId || current.chainId !== e.chainId || current.networkId !== e.networkId ||
          current.counterparty !== e.counterparty || current.nonce !== e.nonce || current.from !== e.from ||
          current.attempts !== e.attempts || current.broadcast?.phase !== e.broadcast?.phase) return;
      const rows: SafeProposal[] = proposals.result ?? [];
      const p = e.safeProposalId ? rows.find(row => attemptFor(current, row)) : undefined;
      const winner = p && all.find(a => a.planId !== e.planId && attemptFor(a, p) &&
        a.status === 'finalized' && matchesExecution(p, a));
      const unsent = provenUnsent(current);
      // 外层已确认且业务已对账的 ExecutionFailure 同样消耗 Safe nonce。
      const superseded = unsent && winner && p && !p.unverified && !p.nonceConflict &&
        (p.status === 'executed' || (p.status === 'failed' && failure?.planId === winner.planId &&
          failure.txHash === winner.txHash && failure.blockHash === winner.blockHash));
      const active = configuredNetwork(e.networkId, networks.result);
      if (authorized && (!active || active.chainId !== e.chainId ||
          JSON.stringify(active.rpcUrls) !== JSON.stringify(configured?.rpcUrls) ||
          !active.rpcUrls.includes(authorized.net.rpcUrls[0]!))) error = 'UNKNOWN_NETWORK';
      if (authorized && !checkpointAllows(checkpoint?.result, authorized)) error = 'CHAIN_REORG';
      const blocked = error || !authorized || all.some(a => a.planId !== e.planId && a.nonce === e.nonce && reservesNonce(a, e.chainId, e.from)) ||
        (e.safeProposalId && (!p || p.unverified || p.rebroadcastHeld || p.status !== 'executing' || p.execPlanId !== e.planId ||
          p.execTxHash !== e.txHash || all.some(a => a.planId !== e.planId && attemptFor(a, p) && blocksRetry(a))));
      const now = Date.now();
      const sequence = current.attempts + (blocked ? 0 : 1);
      next = { ...current, updatedAt: now, attempts: sequence, status: superseded ? 'failed' : 'unknown',
        broadcast: { phase: superseded ? 'superseded' : blocked ? (unsent ? 'blocked' : 'unknown') : 'sending', sequence, at: now },
        lastError: superseded ? 'SUPERSEDED' : blocked ? error || 'BROADCAST_BLOCKED' : undefined };
      // 网站收到明确拒绝后不会再有该请求的后台自动发送。
      const rejected = blocked && unsent && current.requestedBy.kind === 'dapp' && !current.safeProposalId;
      if (superseded || rejected) {
        next.status = 'failed';
        next.raw = '0x';
        next.terminalAt = now;
      }
      store.put(next);
    };
  });
}

export async function submitExecution(planId: string, checked?: ChainSnapshot): Promise<void> {
  const ctx = walletContext();
  if (inflight.has(planId)) return;
  inflight.add(planId);
  try {
    const e = await get<Execution>(STORES.executions, planId);
    if (!e || e.chain === 'btc' || !executionState(e).canBroadcast) return;
    const net = await getNetwork(e.networkId);
    if (!net || net.chainId !== e.chainId || !net.rpcUrls.length) {
      if (!ctx.signal.aborted) await reserveBroadcast(e, ctx, 'UNKNOWN_NETWORK');
      return;
    }
    let authorized: ChainSnapshot | undefined;
    let url: string | undefined;
    let error: string | undefined;
    try {
      ctx.check();
      if (!e.safeProposalId) {
        const start = e.attempts % net.rpcUrls.length;
        const rpcUrls = [...net.rpcUrls.slice(start), ...net.rpcUrls.slice(0, start)];
        authorized = await chainSnapshot({ ...net, rpcUrls }, 'broadcast');
        url = authorized.net.rpcUrls[0];
      }
      if (e.safeProposalId) {
        const tx = decodeSignedEip1559(e.raw);
        if (!tx?.to || tx.to.toLowerCase() !== e.counterparty?.toLowerCase() || tx.value !== 0n) throw new Error('STALE_PROPOSAL');
        authorized = await validateSafePayment(e.safeProposalId, tx.to, e.chainId, tx.data as Hex, e);
        url = authorized.net.rpcUrls[0];
        if (!url || !net.rpcUrls.includes(url)) throw new Error('STALE_PROPOSAL');
      }
      if (!url || !authorized) throw new Error('RPC_NETWORK');
      if (checked && (checked.context.generation !== authorized.context.generation ||
          checked.net.chainId !== authorized.net.chainId)) throw new Error('CHAIN_REORG');
      await verifySnapshot(authorized);
    } catch (err) {
      error = String((err as Error)?.message || 'BROADCAST_BLOCKED').slice(0, 200);
    }
    const failure = !ctx.signal.aborted && e.safeProposalId && error === 'PROPOSAL_NOT_OPEN' && provenUnsent(e)
      ? await confirmedFailure(e, net).catch(() => undefined) : undefined;
    if (ctx.signal.aborted || !await reserveBroadcast(e, ctx, error, failure, authorized, net) || !url || ctx.signal.aborted) return;
    const attempt = { sequence: e.attempts, at: e.broadcast!.at };
    try {
      // 一个授权只对应一次发送，换节点必须先重新轮询和验权。
      const h = await rpc.sendRawTransaction({ ...net, rpcUrls: [url] }, e.raw);
      if (ctx.signal.aborted) return;
      if (typeof h !== 'string' || h.toLowerCase() !== e.txHash.toLowerCase()) throw new Error('HASH_MISMATCH');
      if (await save(e, { status: 'submitted', broadcast: { ...attempt, phase: 'accepted' }, lastError: undefined })) {
        followUp(planId, 0, ctx);
      }
    } catch (err) {
      if (ctx.signal.aborted) return;
      const msg = String((err as Error).message ?? err);
      await save(e, { status: 'unknown', broadcast: { ...attempt, phase: 'unknown' }, lastError: msg.slice(0, 200) });
    }
  } finally {
    inflight.delete(planId);
  }
}

function clearInclusion(e: Execution) {
  return save(e, { status: 'unknown', blockNumber: undefined, blockHash: undefined, receiptStatus: undefined,
    gasUsed: undefined, effectiveGasPrice: undefined, report: undefined });
}

async function pollOne(e: Execution, ctx: WalletContext, prior?: ChainSnapshot): Promise<void> {
  ctx.check();
  if (inflight.has(e.planId)) return;
  const network = await getNetwork(e.networkId);
  if (!network || network.chainId !== e.chainId) return;
  const candidates = prior ? { ...network, rpcUrls: network.rpcUrls.filter(url => url !== prior.net.rpcUrls[0]) } : network;
  const snapshot = await chainSnapshot(candidates, 'receipt', 0n, prior?.context);
  const { net } = snapshot;
  const r = await snapshotRead(snapshot, () => rpc.getReceipt(net, e.txHash));
  if (r) {
    let status: Execution['status'];
    try {
      status = await receiptState(r, e.txHash, snapshot);
    } catch (err) {
      coolDown(snapshot);
      if (e.status === 'included' && ['CHAIN_REORG', 'INVALID_RECEIPT'].includes((err as Error).message)) {
        await clearInclusion(e);
      }
      throw err;
    }
    if (prior) {
      const height = quantity(r.blockNumber);
      if (height > prior.head) throw new Error('RPC_BEHIND');
      if (await canonicalHash(prior.net, height) !== r.blockHash?.toLowerCase()) return dispute(prior, height);
      await verifySnapshot(prior);
    }
    const fees = await snapshotRead(snapshot, async () => ({
      gasUsed: quantity(r.gasUsed).toString(), effectiveGasPrice: quantity(r.effectiveGasPrice).toString(),
    }));
    const bn = quantity(r.blockNumber);
    ctx.check();
    const sameReceipt = e.blockNumber === Number(bn) && e.blockHash === r.blockHash && e.receiptStatus === r.status;
    if (!await save(e, { status, lastError: undefined, blockNumber: Number(bn), blockHash: r.blockHash, receiptStatus: r.status,
      paymentEvidence: paymentEvidence({ ...e, status, blockHash: r.blockHash }, r),
      report: sameReceipt ? e.report : undefined, ...fees }, snapshot)) return;
    if (!e.report && (status !== 'included' || r.status === '0x1')) {
      try {
        await save(e, { report: await maybeNarrate(await buildReport(e, net, r), ctx) }, snapshot);
      } catch (err) {
        if (ctx.signal.aborted) return;
        await audit('executor', 'reportFailed', `${e.planId} ${(err as Error).message}`); // 总结失败不影响交易状态（架构 §9）
      }
    }
    return;
  }
  if (e.status === 'included' && !await clearInclusion(e)) return;
  const tx = await snapshotRead(snapshot, () => rpc.getTransaction(net, e.txHash));
  if (tx) {
    if (tx.blockNumber != null) coolDown(snapshot);
    return;
  }
  coolDown(snapshot);
  // 不在链上也不在池中：若该 nonce 已被其他交易占用，则本交易已作废；否则重播同一份字节
  const latest = await snapshotRead(snapshot, () => rpc.getLatestNonce(net, e.from));
  if (latest > BigInt(e.nonce)) {
    const confirmed = await snapshotRead(snapshot, () => rpc.getLatestNonce(net, e.from, toQuantity(snapshot.height)));
    if (confirmed <= BigInt(e.nonce)) return;
    // 排除交易在查询期间刚上链或刚进入节点索引的情况。
    if (await snapshotRead(snapshot, () => rpc.getReceipt(net, e.txHash)) || await snapshotRead(snapshot, () => rpc.getTransaction(net, e.txHash))) return;
    await verifySnapshot(snapshot);
    ctx.check();
    // 缺失索引也会返回 null。另有节点时，在独立快照中重做整轮检查后才允许作废。
    if (!prior && network.rpcUrls.some(url => url !== net.rpcUrls[0])) return pollOne(e, ctx, snapshot);
    return checkReplacement(e, network, snapshot, ctx, prior);
  }
  if (prior) return; // 复核节点落后时不重播
  await verifySnapshot(snapshot);
  ctx.check();
  await submitExecution(e.planId, snapshot);
}

const TERMINAL = new Set(['finalized', 'failed', 'dropped']);

/** 广播后的短间隔跟踪（Service Worker 存活期间每 3 秒一次，最多 3 分钟）；之后由 alarm 接管。 */
const following = new Set<string>();
function followUp(planId: string, n: number, ctx: WalletContext) {
  if (n === 0) {
    if (following.has(planId)) return;
    following.add(planId);
  }
  if (n >= 60) return void following.delete(planId);
  setTimeout(async () => {
    if (ctx.signal.aborted) return void following.delete(planId);
    const e = await get<Execution>(STORES.executions, planId);
    if (!e || TERMINAL.has(e.status)) return void following.delete(planId);
    try {
      if (e.status !== 'signed') await pollOne(e, ctx);
    } catch {
      /* 下次再试 */
    }
    followUp(planId, n + 1, ctx);
  }, 3000);
}

export function needsReview(e: Execution) {
  if (e.chain === 'btc') return false;
  if (e.status === 'dropped') return e.finalityCheck !== 'checked' || executionState(e).status === 'unknown';
  return (e.status === 'finalized' || e.status === 'failed') && e.blockNumber !== undefined && !!e.blockHash && (e.finalityCheck !== 'checked' || needsPaymentReview(e.paymentEvidence));
}

async function checkReplacement(e: Execution, network: Network, s: ChainSnapshot, ctx: WalletContext, prior?: ChainSnapshot) {
  const occupied = (snap: ChainSnapshot) => snapshotRead(snap, async () =>
    await rpc.getLatestNonce(snap.net, e.from, toQuantity(snap.height)) > BigInt(e.nonce) &&
    !await rpc.getTransaction(snap.net, e.txHash) && !await rpc.getReceipt(snap.net, e.txHash));
  if (!await occupied(s)) return;
  const other = network.rpcUrls.filter(url => url !== s.net.rpcUrls[0]);
  const witness = prior ?? (other.length ? await chainSnapshot({ ...network, rpcUrls: other }, 'receipt', BigInt(e.replacementBlockNumber ?? e.blockNumber ?? 0), s.context) : s);
  if (witness !== s && !await occupied(witness)) return;
  const height = s.height < witness.height ? s.height : witness.height;
  const replacement = await snapshotRead(s, () => rpc.transactionAtNonce(s.net, e.from, BigInt(e.nonce), height));
  if (replacement.txHash === e.txHash.toLowerCase() || replacement.height > height ||
      replacement.height > BigInt(Number.MAX_SAFE_INTEGER)) return;
  if (witness !== s) {
    const otherTx = await snapshotRead(witness, () => rpc.transactionInBlock(witness.net, e.from, BigInt(e.nonce), replacement.height));
    if (otherTx.txHash !== replacement.txHash || otherTx.blockHash !== replacement.blockHash) return dispute(s, replacement.height);
  }
  for (const snap of new Set([s, witness])) {
    if (await snapshotRead(snap, () => canonicalHash(snap.net, replacement.height)) !== replacement.blockHash) return;
    await verifySnapshot(snap);
  }
  ctx.check();
  await save(e, { status: 'dropped', replacementHash: replacement.txHash, finalityCheck: undefined, receiptConflict: undefined,
    replacementBlockNumber: Number(replacement.height), replacementBlockHash: replacement.blockHash,
    blockHash: undefined, blockNumber: undefined, receiptStatus: undefined, gasUsed: undefined,
    effectiveGasPrice: undefined, paymentEvidence: undefined, lastError: 'NONCE_USED_BY_OTHER_TX' }, s);
}

function receiptLogKey(receipt: rpc.Receipt) {
  return JSON.stringify((receipt.logs ?? []).map(log => [log.address, log.topics, log.data])).toLowerCase();
}

// 终态复核没有广播权限。缺失回执不能证明交易失败，更不能重放。
async function reviewTerminal(e: Execution, ctx: WalletContext) {
  const network = await getNetwork(e.networkId);
  if (!network || network.chainId !== e.chainId) return;
  const replaced = e.status === 'dropped';
  const previous = BigInt((replaced ? e.replacementBlockNumber : e.blockNumber) ?? 0);
  const recorded = (replaced ? e.replacementBlockHash : e.blockHash)?.toLowerCase();
  const s = await chainSnapshot(network, 'receipt', previous);
  // 获取快照本身可能触发历史换代。只接续同一笔、同一区块的隔离记录。
  if (e.historyVersion !== s.context.generation) {
    const current = await get<Execution>(STORES.executions, e.planId);
    ctx.check();
    if (!current || current.status !== e.status || current.txHash !== e.txHash || current.chainId !== e.chainId ||
        current.networkId !== e.networkId || current.blockHash !== e.blockHash || current.blockNumber !== e.blockNumber ||
        current.replacementBlockHash !== e.replacementBlockHash || current.replacementBlockNumber !== e.replacementBlockNumber) return;
    e = current;
  }
  const canonical = recorded ? await snapshotRead(s, () => canonicalHash(s.net, previous)) : undefined;
  const unchanged = !!canonical && canonical === recorded && executionState(e).status !== 'unknown';
  await verifySnapshot(s);
  ctx.check();
  if (unchanged) {
    if (needsPaymentReview(e.paymentEvidence)) {
      const receipt = await snapshotRead(s, () => rpc.getReceipt(s.net, e.txHash));
      if (!receipt) return;
      try {
        if (await receiptState(receipt, e.txHash, s) !== 'finalized' ||
            quantity(receipt.blockNumber) !== previous || receipt.blockHash?.toLowerCase() !== recorded) throw new Error('INVALID_RECEIPT');
      } catch (error) {
        if (!['INVALID_RECEIPT', 'CHAIN_REORG'].includes((error as Error).message)) throw error;
        ctx.check();
        await save(e, conflictRecovery('receipt'), s);
        return;
      }
      const proof = e.raw === '0x' ? recoverPayment(e, await get<Plan>(STORES.plans, e.planId), receipt) : paymentEvidence(e, receipt);
      ctx.check();
      if (!await save(e, { paymentEvidence: proof, reviewedAt: Date.now() }, s)) return;
    }
    if (s.head - previous >= finalityPolicy(e.chainId).reviewDepth) await save(e, { finalityCheck: 'checked' }, s);
    return;
  }
  if (e.finalityCheck !== 'conflict' && !await save(e, conflictRecovery('reorg'), s)) return;
  const r = await snapshotRead(s, () => rpc.getReceipt(s.net, e.txHash));
  if (!r) {
    coolDown(s);
    if (replaced || canonical !== recorded) await checkReplacement(e, network, s, ctx);
    return;
  }
  const status = await snapshotRead(s, () => receiptState(r, e.txHash, s));
  if (status === 'included') return;
  if (replaced && recorded && canonical === recorded) return;
  if (canonical === recorded && !replaced && (e.receiptConflict !== false || status !== e.status ||
      r.blockHash?.toLowerCase() !== canonical || quantity(r.blockNumber) !== previous)) {
    if (!e.receiptConflict && !await save(e, { receiptConflict: true }, s)) return;
    const others = network.rpcUrls.filter(url => new URL(url).origin !== new URL(s.net.rpcUrls[0]!).origin);
    if (!others.length || r.blockHash?.toLowerCase() !== canonical || quantity(r.blockNumber) !== previous) return;
    const witness = await chainSnapshot({ ...network, rpcUrls: others }, 'receipt', previous, s.context);
    const other = await snapshotRead(witness, () => rpc.getReceipt(witness.net, e.txHash));
    if (!other || await receiptState(other, e.txHash, witness) !== status ||
        other.blockHash?.toLowerCase() !== canonical || quantity(other.blockNumber) !== previous ||
        receiptLogKey(other) !== receiptLogKey(r)) { coolDown(s); return; }
    await verifySnapshot(s);
  }
  const next: Execution = { ...e, status, finalityCheck: undefined, blockHash: r.blockHash };
  const proof = e.raw === '0x' ? recoverPayment(next, await get<Plan>(STORES.plans, e.planId), r) : paymentEvidence(next, r);
  ctx.check();
  await save(e, { status, finalityCheck: undefined, receiptConflict: undefined,
    replacementHash: undefined, replacementBlockNumber: undefined, replacementBlockHash: undefined,
    paymentEvidence: proof, blockNumber: Number(quantity(r.blockNumber)),
    blockHash: r.blockHash, receiptStatus: r.status, lastError: undefined, report: undefined,
    gasUsed: r.gasUsed ? quantity(r.gasUsed).toString() : undefined,
    effectiveGasPrice: r.effectiveGasPrice ? quantity(r.effectiveGasPrice).toString() : undefined }, s);
}

/** 轮询未完成的执行（由 alarm 与启动时触发）。 */
export async function pollExecutions(): Promise<void> {
  const ctx = walletContext();
  const all = await getAll<Execution>(STORES.executions);
  await pollBtcExecutions().catch(() => {});
  // 优先处理未决交易。限制每轮历史复核数量，避免旧钱包首次升级阻塞付款。
  const reviews = all.filter(e => needsReview(e) &&
    (!e.receiptConflict || Date.now() - (e.reviewedAt ?? 0) >= finalityPolicy(e.chainId).cooldownMs))
    .sort((a, b) => (a.reviewedAt ?? 0) - (b.reviewedAt ?? 0)).slice(0, 8);
  for (const e of [...all.filter(row => !TERMINAL.has(row.status)), ...reviews]) {
    if (e.chain === 'btc') continue;
    ctx.check();
    try {
      if (needsReview(e)) {
        // 轮转复核队列，缺少回执的旧交易不能永久占满所有名额。
        if (await save(e, { reviewedAt: Date.now() })) await reviewTerminal(e, ctx);
      }
      else if (e.status === 'signed') await submitExecution(e.planId);
      else if (e.status === 'submitted' || e.status === 'unknown' || e.status === 'included') await pollOne(e, ctx);
    } catch (err) {
      await save(e, { lastError: String((err as Error).message).slice(0, 200) });
    }
  }
}

export async function reviewConflict(planId: unknown) {
  const ctx = walletContext();
  if (typeof planId !== 'string') throw new Error('UNKNOWN_PLAN');
  const e = await get<Execution>(STORES.executions, planId);
  ctx.check();
  if (e?.receiptConflict && e.finalityCheck === 'conflict' && needsReview(e)) await reviewTerminal(e, ctx);
}

export async function history(limit = 200): Promise<Execution[]> {
  const all = await getAll<Execution>(STORES.executions);
  const proposals = await kvGet<SafeProposal[]>('safeProposals') ?? [];
  return all.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map(e => reconcileOutcome(e, proposals));
}

export type { Hex };
