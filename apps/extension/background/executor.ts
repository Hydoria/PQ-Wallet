import { paymentEvidence, recoverPayment } from '../lib/payment-evidence';
import { executionState } from '../lib/execution-state';
import { type ChainSnapshot, canonicalHash, finalityPolicy, chainSnapshot, receiptState, snapshotRead, verifySnapshot, coolDown } from './finality';
import { reconcileOutcome } from './business-outcome';
import { saveExecution as save } from './execution-store';
// 执行状态机（架构 §9）：广播前已持久化；超时进入 unknown，先查链再决定重播同一笔交易；
// 不因重试创建新付款（只会重播同一份已签字节）。
import { STORES, audit, get, getAll, kvGet } from '../lib/db';
import { quantity, toQuantity, type Hex } from '../lib/hex';
import * as rpc from '../lib/rpc';
import type { Execution, SafeProposal, Network, Plan } from '../lib/types';
import { buildReport } from './report';
import { pollBtcExecutions } from './btc';
import { walletContext, type WalletContext } from '../lib/wallet-epoch';
import { maybeNarrate } from './ai';
import { getNetwork } from './settings';

const inflight = new Set<string>();

/** 广播（或重播）已签交易。 */
export async function submitExecution(planId: string): Promise<void> {
  const ctx = walletContext();
  if (inflight.has(planId)) return;
  inflight.add(planId);
  try {
    const e = await get<Execution>(STORES.executions, planId);
    if (!e || !executionState(e).canBroadcast) return;
    const net = await getNetwork(e.networkId);
    if (!net) return;
    try {
      ctx.check();
      const h = await rpc.sendRawTransaction(net, e.raw);
      if (typeof h === 'string' && h.toLowerCase() !== e.txHash.toLowerCase()) {
        // 节点返回的哈希与本地计算不一致：记录但以本地为准（哈希由已签字节确定）
        await audit('executor', 'hashMismatch', `${planId} ${h}`);
      }
      await save(e, { status: 'submitted', attempts: e.attempts + 1, lastError: undefined });
      followUp(planId, 0, ctx);
    } catch (err) {
      const msg = String((err as Error).message ?? err);
      if (err instanceof rpc.RpcError && err.code === 'RPC_ERROR') {
        // 节点明确拒绝：可能已经在池中或已上链，查链确认
        const known = /already known|known transaction|already imported|nonce too low/i.test(msg);
        if (known) {
          await save(e, { status: 'submitted', attempts: e.attempts + 1, lastError: msg.slice(0, 200) });
          await pollOne(e, ctx);
        } else {
          await save(e, { status: 'unknown', attempts: e.attempts + 1, lastError: msg.slice(0, 200) });
        }
      } else {
        // 超时或网络错误：状态未知，等待下次轮询先查链
        await save(e, { status: 'unknown', attempts: e.attempts + 1, lastError: msg.slice(0, 200) });
      }
    }
  } finally {
    inflight.delete(planId);
  }
}

function clearInclusion(e: Execution) {
  return save(e, { status: 'unknown', blockNumber: undefined, blockHash: undefined, receiptStatus: undefined,
    gasUsed: undefined, effectiveGasPrice: undefined, report: undefined });
}

async function pollOne(e: Execution, ctx: WalletContext, exclude?: string): Promise<void> {
  ctx.check();
  const network = await getNetwork(e.networkId);
  if (!network || network.chainId !== e.chainId) return;
  const candidates = exclude ? { ...network, rpcUrls: network.rpcUrls.filter(url => url !== exclude) } : network;
  const snapshot = await chainSnapshot(candidates, 'receipt');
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
    const fees = await snapshotRead(snapshot, async () => ({
      gasUsed: quantity(r.gasUsed).toString(), effectiveGasPrice: quantity(r.effectiveGasPrice).toString(),
    }));
    const bn = quantity(r.blockNumber);
    ctx.check();
    const sameReceipt = e.blockNumber === Number(bn) && e.blockHash === r.blockHash && e.receiptStatus === r.status;
    if (!await save(e, { status, lastError: undefined, blockNumber: Number(bn), blockHash: r.blockHash, receiptStatus: r.status,
      paymentEvidence: paymentEvidence({ ...e, status, blockHash: r.blockHash }, r),
      report: sameReceipt ? e.report : undefined, ...fees })) return;
    if (!e.report && (status !== 'included' || r.status === '0x1')) {
      try {
        await save(e, { report: await maybeNarrate(await buildReport(e, net, r), ctx) });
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
    if (!exclude && network.rpcUrls.some(url => url !== net.rpcUrls[0])) return pollOne(e, ctx, net.rpcUrls[0]);
    await save(e, { status: 'dropped', lastError: 'NONCE_USED_BY_OTHER_TX' });
    await audit('executor', 'dropped', e.planId);
    return;
  }
  if (exclude) return; // 复核节点落后时不重播
  await verifySnapshot(snapshot);
  ctx.check();
  await submitExecution(e.planId);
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
  return e.chain !== 'btc' && (e.status === 'finalized' || e.status === 'failed') &&
    e.blockNumber !== undefined && !!e.blockHash && e.finalityCheck !== 'checked';
}

async function checkReplacement(e: Execution, network: Network, s: ChainSnapshot, ctx: WalletContext) {
  const occupied = (snap: ChainSnapshot) => snapshotRead(snap, async () =>
    await rpc.getLatestNonce(snap.net, e.from, toQuantity(snap.height)) > BigInt(e.nonce) &&
    !await rpc.getTransaction(snap.net, e.txHash) && !await rpc.getReceipt(snap.net, e.txHash));
  if (!await occupied(s)) return;
  const other = network.rpcUrls.filter(url => url !== s.net.rpcUrls[0]);
  const witness = other.length ? await chainSnapshot({ ...network, rpcUrls: other }, 'receipt', BigInt(e.blockNumber!)) : s;
  if (witness !== s && !await occupied(witness)) return;
  const height = s.height < witness.height ? s.height : witness.height;
  const replacement = await snapshotRead(s, () => rpc.transactionAtNonce(s.net, e.from, BigInt(e.nonce), height));
  if (replacement.txHash === e.txHash.toLowerCase() || replacement.height > height) return;
  if (witness !== s) {
    const otherTx = await snapshotRead(witness, () => rpc.transactionInBlock(witness.net, e.from, BigInt(e.nonce), replacement.height));
    if (otherTx.txHash !== replacement.txHash || otherTx.blockHash !== replacement.blockHash) return;
  }
  for (const snap of new Set([s, witness])) {
    if (await snapshotRead(snap, () => canonicalHash(snap.net, replacement.height)) !== replacement.blockHash) return;
    await verifySnapshot(snap);
  }
  ctx.check();
  await save(e, { status: 'dropped', replacementHash: replacement.txHash, finalityCheck: undefined,
    blockHash: undefined, blockNumber: undefined, receiptStatus: undefined, gasUsed: undefined,
    effectiveGasPrice: undefined, paymentEvidence: undefined, lastError: 'NONCE_USED_BY_OTHER_TX' });
}

// 终态复核没有广播权限。缺失回执不能证明交易失败，更不能重放。
async function reviewTerminal(e: Execution, ctx: WalletContext) {
  const network = await getNetwork(e.networkId);
  if (!network || network.chainId !== e.chainId) return;
  const previous = BigInt(e.blockNumber!);
  const s = await chainSnapshot(network, 'receipt', previous);
  const canonical = await snapshotRead(s, () => canonicalHash(s.net, previous));
  await verifySnapshot(s);
  ctx.check();
  if (canonical === e.blockHash!.toLowerCase() && e.finalityCheck !== 'conflict') {
    if (s.head - previous >= finalityPolicy(e.chainId).reviewDepth) await save(e, { finalityCheck: 'checked' });
    return;
  }
  if (e.finalityCheck !== 'conflict' && !await save(e, { finalityCheck: 'conflict', report: undefined })) return;
  const r = await snapshotRead(s, () => rpc.getReceipt(s.net, e.txHash));
  if (!r) {
    coolDown(s);
    if (canonical !== e.blockHash!.toLowerCase()) await checkReplacement(e, network, s, ctx);
    return;
  }
  const status = await snapshotRead(s, () => receiptState(r, e.txHash, s));
  if (status === 'included') return;
  if (canonical === e.blockHash!.toLowerCase() && (r.blockHash?.toLowerCase() !== canonical || status !== e.status ||
      quantity(r.blockNumber) !== previous)) { coolDown(s); return; }
  const next: Execution = { ...e, status, finalityCheck: undefined, blockHash: r.blockHash };
  const proof = e.raw === '0x' ? recoverPayment(next, await get<Plan>(STORES.plans, e.planId), r) : paymentEvidence(next, r);
  ctx.check();
  await save(e, { status, finalityCheck: undefined,
    paymentEvidence: proof, blockNumber: Number(quantity(r.blockNumber)),
    blockHash: r.blockHash, receiptStatus: r.status, lastError: undefined, report: undefined,
    gasUsed: r.gasUsed ? quantity(r.gasUsed).toString() : undefined,
    effectiveGasPrice: r.effectiveGasPrice ? quantity(r.effectiveGasPrice).toString() : undefined });
}

/** 轮询未完成的执行（由 alarm 与启动时触发）。 */
export async function pollExecutions(): Promise<void> {
  const ctx = walletContext();
  const all = await getAll<Execution>(STORES.executions);
  await pollBtcExecutions().catch(() => {});
  // 优先处理未决交易。限制每轮历史复核数量，避免旧钱包首次升级阻塞付款。
  const reviews = all.filter(needsReview).sort((a, b) => (a.reviewedAt ?? 0) - (b.reviewedAt ?? 0)).slice(0, 8);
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

export async function history(limit = 200): Promise<Execution[]> {
  const all = await getAll<Execution>(STORES.executions);
  const proposals = await kvGet<SafeProposal[]>('safeProposals') ?? [];
  return all.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map(e => reconcileOutcome(e, proposals));
}

export type { Hex };
