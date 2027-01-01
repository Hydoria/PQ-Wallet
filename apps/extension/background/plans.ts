import { reconcileOutcome } from './business-outcome';
import type { BusinessOutcome, SafeProposal } from '../lib/types';
import { finishPlan } from './plan-state';
import { walletEpoch, checkWallet, walletSignal, currentSessionId, lockTicket, checkTicket } from '../lib/wallet-epoch';
// 计划构建、确认窗口与批准（架构 §9、§10.3）。
// 计划在后台构建并持久化；确认窗口独立解码待签字节、重新计算摘要与风险；签名由签名 Worker 在核验批准后完成。
import { loadCore } from '../lib/core';
import { broadcastResult, executionState, reservesNonce } from '../lib/execution-state';
import { KV, STORES, audit, get, getAll, kvGet, kvSet, put } from '../lib/db';
import { decodeCall } from '../lib/abi';
import { isHex, utf8ToHex, type Hex } from '../lib/hex';
import * as rpc from '../lib/rpc';
import type { DappConnection, Execution, MessagePlan, Plan, RequestSource, Simulation, TxPlan } from '../lib/types';
import { accounts, getNetwork } from './settings';
import { signer } from './signer-host';
import { simulateChanges } from './simulate';
import { anyAccount, permitSpenders, txSpenders } from './spenders';
import { submitExecution } from './executor';
import { approveBtc } from './btc';
import { approveSafe, validateSafePayment } from './safe';
import { actionByPlan, approveHydoria } from './hydoria';

export const PLAN_TTL_SEC = 10 * 60;
export const POLICY_VERSION = '1.0.0';
const MAX_PENDING_PER_SOURCE = 3; // TM-04：限制同一来源的待确认数量

type Waiter = { resolve: (v: string) => void; reject: (e: Error) => void };
const waiters = new Map<string, Waiter>();
const windows = new Map<number, string>(); // windowId → planId

export const nowSec = () => Math.floor(Date.now() / 1000);

export function sourceKey(s: RequestSource) {
  return `${s.kind}:${s.origin ?? ''}`;
}

const inflightBySource = new Map<string, number>();

/**
 * 同一来源的待确认数量上限（TM-04）。计数包含已保存的待确认计划与正在构建中的请求：
 * 先同步占位再查询存储，避免并发请求在异步查询期间同时通过检查。
 */
export async function withPendingSlot<T>(source: RequestSource, fn: () => Promise<T>): Promise<T> {
  const born = walletEpoch();
  const k = sourceKey(source);
  const n = (inflightBySource.get(k) ?? 0) + 1;
  inflightBySource.set(k, n);
  try {
    if ((await pendingFrom(source)) + n > MAX_PENDING_PER_SOURCE) throw new Error('TOO_MANY_PENDING');
    checkWallet(born);
    return await fn();
  } finally {
    const left = (inflightBySource.get(k) ?? 1) - 1;
    if (left > 0) inflightBySource.set(k, left);
    else inflightBySource.delete(k);
  }
}

export async function pendingFrom(source: RequestSource): Promise<number> {
  const plans = await getAll<Plan>(STORES.plans);
  return plans.filter((p) => p.status === 'awaiting' && p.expiresAt > nowSec() && sourceKey(p.requestedBy) === sourceKey(source)).length;
}

async function activeNonces(from: string, chainId: number): Promise<number[]> {
  const ex = await getAll<Execution>(STORES.executions);
  return ex.filter(e => reservesNonce(e, chainId, from)).map(e => e.nonce);
}

export interface TxProposal {
  networkId: string;
  accountIndex: number;
  to: string | null;
  value: bigint;
  data: Hex;
  source: RequestSource;
  note?: string;
  tokenHint?: TxPlan['tokenHint'];
  safeProposalId?: Hex;
  /** DApp 提供的 gas（仅作参考，钱包会重新估算并取较大值，最高 30M） */
  gasHint?: bigint;
  /** 网站指定的 nonce：钱包不支持替换交易，与钱包算出的不同就拒绝，避免“加速”变成重复付款 */
  nonceHint?: bigint;
  siteFeeIgnored?: boolean;
}

export function proposeTx(p: TxProposal): Promise<{ planId: string; done: Promise<string> }> {
  return withPendingSlot(p.source, () => buildTx(p));
}

async function buildTx(p: TxProposal): Promise<{ planId: string; done: Promise<string> }> {
  const born = walletEpoch();
  const core = await loadCore();
  const net = await getNetwork(p.networkId);
  if (!net) throw new Error('UNKNOWN_NETWORK');
  const acc = (await accounts()).find((a) => a.index === p.accountIndex);
  if (!acc) throw new Error('UNKNOWN_ACCOUNT');
  if (p.to !== null) p.to = core.evm_checksum_address(p.to);
  if (!isHex(p.data)) throw new Error('BAD_DATA');

  const [nonceR, balR, fees] = await Promise.all([rpc.getPendingNonce(net, acc.address), rpc.getBalance(net, acc.address), rpc.suggestFees(net)]);
  let nonce = Number(nonceR.value);
  const local = await activeNonces(acc.address, net.chainId);
  if (local.length) nonce = Math.max(nonce, Math.max(...local) + 1);

  if (p.nonceHint !== undefined && p.nonceHint !== BigInt(nonce)) throw new Error('NONCE_UNSUPPORTED');

  const simulating = p.to !== null && decodeCall(p.data).kind === 'unknown'
    ? simulateChanges(net, { from: acc.address, to: p.to, value: p.value, data: p.data }) : undefined;
  let sim: Simulation = {
    status: 'ok',
    crossCheck: nonceR.crossCheck === 'inconsistent' || balR.crossCheck === 'inconsistent' ? 'inconsistent' : nonceR.crossCheck === 'single-source' || balR.crossCheck === 'single-source' ? 'single-source' : 'consistent',
  };
  let gas: bigint;
  try {
    const est = await rpc.estimateGas(net, { from: acc.address, to: p.to ?? undefined, value: p.value, data: p.data });
    gas = est === 21000n && p.data === '0x' ? est : (est * 12n) / 10n;
    if (p.gasHint && p.gasHint > gas) gas = p.gasHint;
  } catch (e) {
    sim = { ...sim, status: e instanceof rpc.RpcError && e.code === 'RPC_ERROR' ? 'revert' : 'unavailable', detail: (e as Error).message };
    gas = p.gasHint ?? (p.data === '0x' ? 21000n : 500000n);
  }
  const changes = sim.status === 'ok' ? await simulating : undefined;
  if (changes) sim.changes = changes;
  const spenderIsAccount = await anyAccount(net, p.to === null ? [] : txSpenders(p.data, changes));
  // 上限只防异常估算。EIP-8037（Glamsterdam）把状态创建 gas 单独计量、可超过 EIP-7825 的 1677 万单笔上限：
  // 部署 ML-DSA 适配器（公钥块写成合约代码）一笔就要 3000 万以上。
  if (gas > 150_000_000n) gas = 150_000_000n;
  if (gas < 21_000n) gas = 21_000n;

  const unsignedTx = core.evm_build_unsigned(
    JSON.stringify({
      chainId: net.chainId,
      nonce,
      to: p.to,
      value: p.value.toString(),
      data: p.data,
      gasLimit: Number(gas),
      maxFeePerGas: fees.maxFeePerGas.toString(),
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas.toString(),
    }),
  ) as Hex;
  const planId = crypto.randomUUID();
  const expiresAt = nowSec() + PLAN_TTL_SEC;
  const digest = core.evm_plan_digest(
    JSON.stringify({ planId, revision: 1, chainId: net.chainId, accountIndex: acc.index, unsignedTx, expiresAt, policyVersion: POLICY_VERSION }),
  ) as Hex;
  const plan: TxPlan = {
    kind: 'evm-tx',
    planId,
    revision: 1,
    networkId: net.id,
    chainId: net.chainId,
    accountIndex: acc.index,
    from: acc.address,
    expiresAt,
    policyVersion: POLICY_VERSION,
    digest,
    requestedBy: p.source,
    note: p.note?.slice(0, 1000),
    createdAt: Date.now(),
    status: 'awaiting',
    simulation: sim,
    unsignedTx,
    tokenHint: p.tokenHint,
    safeProposalId: p.safeProposalId,
    siteFeeIgnored: p.siteFeeIgnored,
    spenderIsAccount,
  };
  await stagePlan(plan, born);
  await audit(sourceKey(p.source), 'proposeTx', `${planId} to=${p.to}`);
  return { planId, done: (await openConfirm(plan, born)).done };
}

export interface MessageProposal {
  networkId: string;
  accountIndex: number;
  messageKind: 'personal' | 'typedDataV4';
  /** personal：原始字节（0x）；typedDataV4：JSON 文本 */
  payload: string;
  source: RequestSource;
}

export function proposeMessage(p: MessageProposal): Promise<{ planId: string; done: Promise<string> }> {
  return withPendingSlot(p.source, () => buildMessage(p));
}

async function buildMessage(p: MessageProposal): Promise<{ planId: string; done: Promise<string> }> {
  const born = walletEpoch();
  const core = await loadCore();
  const net = await getNetwork(p.networkId);
  if (!net) throw new Error('UNKNOWN_NETWORK');
  const acc = (await accounts()).find((a) => a.index === p.accountIndex);
  if (!acc) throw new Error('UNKNOWN_ACCOUNT');
  let payload: Hex;
  if (p.messageKind === 'typedDataV4') {
    core.eip712_info(p.payload); // 解析失败直接拒绝
    payload = utf8ToHex(p.payload);
  } else {
    if (!isHex(p.payload)) throw new Error('BAD_DATA');
    payload = p.payload;
  }
  if (payload.length > 2 + 2 * 64 * 1024) throw new Error('MESSAGE_TOO_LARGE');
  const planId = crypto.randomUUID();
  const expiresAt = nowSec() + PLAN_TTL_SEC;
  const digest = core.evm_message_plan_digest(
    JSON.stringify({ planId, revision: 1, chainId: net.chainId, accountIndex: acc.index, kind: p.messageKind, payload, expiresAt, policyVersion: POLICY_VERSION }),
  ) as Hex;
  const plan: MessagePlan = {
    kind: 'evm-message',
    planId,
    revision: 1,
    networkId: net.id,
    chainId: net.chainId,
    accountIndex: acc.index,
    from: acc.address,
    expiresAt,
    policyVersion: POLICY_VERSION,
    digest,
    requestedBy: p.source,
    createdAt: Date.now(),
    status: 'awaiting',
    messageKind: p.messageKind,
    payload,
    spenderIsAccount: p.messageKind === 'typedDataV4' ? await anyAccount(net, permitSpenders(p.payload)) : undefined,
  };
  await stagePlan(plan, born);
  await audit(sourceKey(p.source), 'proposeMessage', `${planId} ${p.messageKind}`);
  return { planId, done: (await openConfirm(plan, born)).done };
}

export async function checkSource(source: RequestSource, from: string, network: string | null) {
  if (source.kind === 'chat' && source.chatSession !== currentSessionId()) throw new Error('LOCKED');
  if (source.kind !== 'dapp') return;
  const conn = source.origin && await get<DappConnection>(STORES.connections, source.origin);
  if (!conn || conn.grantId !== source.grantId || source.connectedAt === undefined || conn.connectedAt !== source.connectedAt ||
      !conn.accounts.some(a => a.toLowerCase() === from.toLowerCase()) ||
      (network !== null && conn.networkId !== network)) {
    throw new Error('CONNECTION_CHANGED');
  }
}

function checkConnection(plan: Plan) {
  return checkSource(plan.requestedBy, plan.from, plan.kind === 'hydoria-native' ? null : plan.networkId);
}

export async function stagePlan(plan: Plan, born: number) {
  checkWallet(born);
  await checkConnection(plan);
  await put(STORES.plans, plan, undefined, born);
}

/** 打开确认窗口。返回包装对象：直接返回 Promise 会被 async 展开，导致调用方一直等到用户批准。 */
export async function openConfirm(plan: Plan, born: number): Promise<{ done: Promise<string> }> {
  const { planId } = plan;
  checkWallet(born);
  const signal = walletSignal(born);
  let done!: Promise<string>;
  try {
    await navigator.locks.request('wallet-initialization', async () => {
      await checkConnection(plan);
      checkWallet(born);
      done = new Promise<string>((resolve, reject) => waiters.set(planId, { resolve, reject }));
      void done.catch(() => {});
    });
  } catch (error) {
    await reject(planId, (error as Error).message === 'LOCKED' ? 'LOCKED' : 'CONNECTION_CHANGED').catch(() => {});
    throw error;
  }
  const cancel = () => {
    waiters.get(planId)?.reject(new Error('WALLET_CHANGED'));
    waiters.delete(planId);
  };
  signal.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => {
    void expirePlan(planId).catch(() => {}); // 闹钟也会复核，覆盖休眠和计时器延迟。
  }, Math.max(0, plan.expiresAt * 1000 - Date.now()));
  const cleanup = () => {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  };
  void done.then(cleanup, cleanup);
  if (signal.aborted) cancel();
  try {
    checkWallet(born);
    if (!waiters.has(planId)) throw new Error('CONNECTION_CHANGED');
    const w = await chrome.windows.create({
      url: chrome.runtime.getURL(`/confirm.html?plan=${planId}`),
      type: 'popup',
      width: 460,
      height: 720,
      focused: true,
    });
    checkWallet(born);
    if (w?.id !== undefined) windows.set(w.id, planId);
  } catch (error) {
    cancel();
    await reject(planId, 'WINDOW_CLOSED').catch(() => {});
    throw error;
  }
  return { done };
}

/** 确认窗口被关闭而未作出决定：视为拒绝。 */
export function onWindowRemoved(windowId: number) {
  const planId = windows.get(windowId);
  if (!planId) return;
  windows.delete(windowId);
  void reject(planId, 'WINDOW_CLOSED').catch(() => {});
}

export async function getPlan(planId: unknown): Promise<Plan> {
  if (typeof planId !== 'string') throw new Error('UNKNOWN_PLAN');
  const p = await get<Plan>(STORES.plans, planId);
  if (!p) throw new Error('UNKNOWN_PLAN');
  return p;
}

export async function reject(planId: string, reason = 'USER_REJECTED'): Promise<void> {
  const born = walletEpoch();
  await navigator.locks.request('wallet-initialization', async () => {
    checkWallet(born);
    const p = await getPlan(planId);
    if (p.status === 'awaiting') await cancelPlan(p, reason);
  });
}

async function cancelPlan(p: Plan, reason: string) {
  const { planId } = p;
  await finishPlan(p, reason === 'PLAN_EXPIRED' ? 'expired' : 'rejected', undefined, reason);
  waiters.get(planId)?.reject(new Error(reason));
  waiters.delete(planId);
  void chrome.runtime.sendMessage({ type: 'event', event: 'planClosed', planId, reason }).catch(() => {});
  await audit(sourceKey(p.requestedBy), 'reject', planId + ' ' + reason).catch(() => {});
}

async function expirePlan(planId: string) {
  await navigator.locks.request('wallet-initialization', async () => {
    const row = await get<Plan>(STORES.plans, planId);
    if (row?.status === 'awaiting' && nowSec() >= row.expiresAt) await cancelPlan(row, 'PLAN_EXPIRED');
  });
}

// 入口在首次消息处理前等待启动扫描。上一后台的 Promise 与窗口关联无法恢复，
// 只终止未批准的计划。已提交的执行由原有执行跟踪器恢复。
export async function sweepPlans(restarted = false) {
  await navigator.locks.request('wallet-initialization', async () => {
    for (const row of await getAll<Plan>(STORES.plans)) {
      if (row.status !== 'awaiting') continue;
      if (nowSec() >= row.expiresAt) await cancelPlan(row, 'PLAN_EXPIRED');
      else if (restarted) await cancelPlan(row, 'BACKGROUND_RESTARTED');
    }
  });
}

export async function currentPlan(id: unknown): Promise<Plan> {
  const plan = await getPlan(id);
  if (plan.status !== 'awaiting' || nowSec() < plan.expiresAt) return plan;
  await expirePlan(plan.planId);
  return getPlan(id);
}

export function cancelWaiter(planId: string) {
  void chrome.runtime.sendMessage({ type: 'event', event: 'planClosed', planId, reason: 'CONNECTION_CHANGED' }).catch(() => {});
  waiters.get(planId)?.reject(new Error('CONNECTION_CHANGED'));
  waiters.delete(planId);
}

function planJson(p: TxPlan | MessagePlan) {
  const base = { planId: p.planId, revision: p.revision, chainId: p.chainId, accountIndex: p.accountIndex, expiresAt: p.expiresAt, policyVersion: p.policyVersion };
  return p.kind === 'evm-tx' ? { ...base, unsignedTx: p.unsignedTx } : { ...base, kind: p.messageKind, payload: p.payload };
}

/**
 * 批准：确认窗口提交自己计算的摘要与批准证明。摘要不一致直接拒绝（TM-26/TM-29）。
 * 签名 Worker 再次独立核验摘要、有效期、链 ID、费用上限与用户验证。
 */
export async function approve(planId: unknown, planDigest: unknown, proof: unknown): Promise<{ txHash?: string; signature?: string; execStatus?: string; broadcastPhase?: import('../lib/types').BroadcastAttempt['phase'] }> {
  // 首次写入已签记录与重置、替换互斥。网络广播不占用此锁。
  const ticket = lockTicket();
  const born = walletEpoch();
  const result = await navigator.locks.request('wallet-initialization', () => {
    checkTicket(ticket);
    return approvePlan(planId, planDigest, proof);
  });
  if (!result.executionId || !result.txHash) return result;
  const id = result.executionId;
  try {
    checkWallet(born);
    await submitExecution(id);
    const row = await get<Execution>(STORES.executions, id);
    checkWallet(born);
    if (!row || row.txHash !== result.txHash) throw new Error('EXECUTION_MISMATCH');
    const outcome = broadcastResult(row);
    if (row.requestedBy.kind === 'dapp' && outcome !== 'accepted') {
      waiters.get(id)?.reject(new Error(outcome === 'blocked' ? 'BROADCAST_BLOCKED' : 'BROADCAST_UNKNOWN:' + row.txHash));
    } else waiters.get(id)?.resolve(row.txHash);
    return { txHash: row.txHash, execStatus: row.status, broadcastPhase: row.broadcast?.phase };
  } catch (error) {
    waiters.get(id)?.reject(error as Error);
    throw error;
  } finally {
    waiters.delete(id);
  }
}

async function approvePlan(planId: unknown, planDigest: unknown, proof: unknown): Promise<{ txHash?: string; signature?: string; executionId?: string }> {
  const core = await loadCore();
  const p = await getPlan(planId);
  if (p.status !== 'awaiting') throw new Error('PLAN_NOT_AWAITING');
  if (nowSec() >= p.expiresAt) {
    await cancelPlan(p, 'PLAN_EXPIRED');
    throw new Error('PLAN_EXPIRED');
  }
  try {
    await checkConnection(p);
  } catch (error) {
    const reason = (error as Error).message;
    if (reason === 'CONNECTION_CHANGED' || reason === 'LOCKED') await cancelPlan(p, reason);
    throw error;
  }
  if (planDigest !== p.digest) throw new Error('DIGEST_MISMATCH');
  if (!proof || typeof proof !== 'object') throw new Error('PROOF_REQUIRED');
  const pr = proof as Record<string, unknown>;
  const proofJson =
    pr.kind === 'webauthn'
      ? { kind: 'webauthn', credentialId: pr.credentialId, authenticatorData: pr.authenticatorData, clientDataJSON: pr.clientDataJSON, signature: pr.signature }
      : pr.kind === 'password'
        ? { kind: 'password', password: pr.password }
        : null;
  if (!proofJson) throw new Error('PROOF_REQUIRED');

  if (p.kind === 'btc-tx') {
    const r = await approveBtc(p, proofJson);
    await audit(sourceKey(p.requestedBy), 'approve', `${p.planId} btc=${r.txid}`).catch(() => {});
    waiters.get(p.planId)?.resolve(r.txid);
    waiters.delete(p.planId);
    return { txHash: r.txid };
  }
  if (p.kind === 'safe-owner') {
    const r = await approveSafe(p, proofJson);
    await audit(sourceKey(p.requestedBy), 'approveSafe', `${p.planId} ${p.safe} ${p.safeTxHash}`).catch(() => {});
    waiters.get(p.planId)?.resolve(r.signature);
    waiters.delete(p.planId);
    return { signature: r.signature };
  }
  if (p.kind === 'hydoria-native') {
    const r = await approveHydoria(p, proofJson);
    await audit(sourceKey(p.requestedBy), 'approve', `${p.planId} hydoria=${r.actionId}`).catch(() => {});
    waiters.get(p.planId)?.resolve(r.result ?? r.actionId);
    waiters.delete(p.planId);
    return { txHash: r.actionId };
  }
  if (p.kind === 'evm-tx') {
    const decoded = JSON.parse(core.evm_decode_unsigned(p.unsignedTx));
    // nonce 冲突：期间另一笔交易已占用同一 nonce
    const local = await activeNonces(p.from, p.chainId);
    if (local.includes(decoded.nonce)) throw new Error('NONCE_CONFLICT');
    if (p.safeProposalId) await validateSafePayment(p.safeProposalId, decoded.to, p.chainId, decoded.data);
    const approval = { planId: p.planId, planRevision: p.revision, planDigest: p.digest, chainId: p.chainId, maxFeeWei: decoded.maxFeeWei, expiresAt: p.expiresAt, proof: proofJson };
    const r = await signer<{ raw: Hex; authRecord: string }>({ op: 'signTx', plan: planJson(p), approval, now: nowSec() });
    if (r.authRecord) await kvSet(KV.authenticator, r.authRecord);
    const signed = JSON.parse(core.evm_decode_signed(r.raw));
    const call = decoded.to ? decodeCall(decoded.data) : null;
    const counterparty = call?.kind === 'erc20-transfer' && call.amount > 0n ? call.to : call?.kind === 'none' && BigInt(decoded.value ?? 0) > 0n ? decoded.to : undefined;
    const ex: Execution = {
      planId: p.planId,
      digest: p.digest,
      networkId: p.networkId,
      chainId: p.chainId,
      from: signed.from,
      nonce: signed.nonce,
      raw: r.raw,
      txHash: signed.txHash,
      status: 'signed',
      attempts: 0,
      broadcast: { phase: 'prepared', sequence: 0, at: Date.now() },
      createdAt: Date.now(),
      updatedAt: Date.now(),
      requestedBy: p.requestedBy,
      safeProposalId: p.safeProposalId,
      counterparty: p.safeProposalId ? decoded.to : counterparty ?? undefined,
    };
    // 广播前持久化已签交易（架构 §9）
    await finishPlan(p, 'approved', { execution: ex });
    await audit(sourceKey(p.requestedBy), 'approve', `${p.planId} tx=${signed.txHash}`).catch(() => {});
    return { txHash: signed.txHash, executionId: p.planId };
  }
  const approval = { planId: p.planId, planRevision: p.revision, planDigest: p.digest, chainId: p.chainId, maxFeeWei: '0', expiresAt: p.expiresAt, proof: proofJson };
  const r = await signer<{ signature: string; authRecord: string }>({ op: 'signMessage', plan: planJson(p), approval, now: nowSec() });
  if (r.authRecord) await kvSet(KV.authenticator, r.authRecord);
  await finishPlan(p, 'approved');
  await audit(sourceKey(p.requestedBy), 'approveMessage', p.planId).catch(() => {});
  waiters.get(p.planId)?.resolve(r.signature);
  waiters.delete(p.planId);
  return { signature: r.signature };
}

export async function authenticatorOptions() {
  return { credentialId: (await kvGet<string>(KV.authenticatorCredentialId)) ?? null };
}

/** 计划的结果（供 AI 对话显示）：只返回状态与交易哈希，不含计划内容。 */
export async function planOutcome(planId: unknown): Promise<{ status: string; txHash?: string; execStatus?: string; broadcastPhase?: import('../lib/types').BroadcastAttempt['phase']; business?: BusinessOutcome; endReason?: string; endedAt?: number }> {
  if (typeof planId !== 'string') throw new Error('UNKNOWN_PLAN');
  let p = await get<Plan>(STORES.plans, planId);
  if (!p) return { status: 'unknown' };
  if (p.status === 'awaiting' && nowSec() >= p.expiresAt) p = await currentPlan(planId);
  if (p.status === 'rejected' || p.status === 'expired') {
    return { status: p.status, endReason: p.endReason, endedAt: p.endedAt };
  }
  if (p.kind === 'hydoria-native') {
    const a = await actionByPlan(planId);
    const map: Record<string, string> = { pending: 'submitted', accepted: 'submitted', certified: 'submitted', ordered: 'included', executed: a?.rejected ? 'failed' : 'finalized', expired: 'dropped', refused: 'failed' };
    return { status: p.status, txHash: a?.actionId, execStatus: a ? map[a.state] : undefined };
  }
  const e = await get<Execution>(STORES.executions, planId);
  if (e && p.kind === 'evm-tx' && (p.safeProposalId || executionState(e).status !== e.status)) {
    const view = reconcileOutcome(e, await kvGet<SafeProposal[]>('safeProposals') ?? [], p.safeProposalId);
    return { status: p.status, txHash: view.txHash, execStatus: view.status, broadcastPhase: e.broadcast?.phase, business: view.business };
  }
  return { status: p.status, txHash: e?.txHash, execStatus: e?.status, broadcastPhase: e?.broadcast?.phase };
}
