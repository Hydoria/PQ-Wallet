import { confirmSession, lockTicket, walletContext, bumpWalletEpoch } from '../../lib/wallet-epoch';
import 'fake-indexeddb/auto';
import * as workerThreads from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KV, STORES, clear, get, getAll, kvGet, kvSet, openDb, put } from '../../lib/db';
import type { Execution, HydoriaAction, SafeProposal, TxPlan, Vault } from '../../lib/types';
import { approve, proposeTx } from '../../background/plans';
import { pollExecutions } from '../../background/executor';
import { LaneGatewayClientV3 } from '../../vendor/hydoria-sdk/index.js';
import { resumeHydoria, saveAction } from '../../background/hydoria';
import { btcImportPsbt, btcOverview, clearBtcOverviewCache, btcReceiveOffline, selectCoins, submitBtc, btcBroadcast, pollBtcExecutions } from '../../background/btc';
import { refreshProposals } from '../../background/safe';
import { exportBackup, importBackup } from '../../background/pq-backup';
import { chatSend } from '../../background/ai';
import { setLang } from '../../lib/i18n';
import { getSettings, setSettings } from '../../background/settings';
import { summarizeExecution } from '../../background/tools';

const mocks = vi.hoisted(() => ({ encodeSignatures: vi.fn(() => '0x'), signer: vi.fn(), status: vi.fn(), host: vi.fn(), rpc: {
  transactionInBlock: vi.fn(), transactionAtNonce: vi.fn(), getChainId: vi.fn(), blockHeader: vi.fn(), getCode: vi.fn(), ethCall: vi.fn(),
  getPendingNonce: vi.fn(), getBalance: vi.fn(), suggestFees: vi.fn(), estimateGas: vi.fn(),
  sendRawTransaction: vi.fn(), getReceipt: vi.fn(), getTransaction: vi.fn(), getLatestNonce: vi.fn(), blockNumber: vi.fn(),
} }));
vi.mock('../../background/signer-host', () => ({ signer: mocks.signer, hasOffscreen: mocks.host, signerStatus: mocks.status }));
vi.mock('../../lib/rpc', async (original) => ({ ...await original<object>(), ...mocks.rpc }));
vi.mock('../../lib/core', () => ({ loadCore: async () => ({
  safe_tx_hash: () => '0xaa', safe_is_valid_signature_calldata: () => '0x1234', safe_encode_signatures: mocks.encodeSignatures, safe_exec_calldata: () => '0x',
  evm_checksum_address: (s: string) => s,
  evm_build_unsigned: (s: string) => s,
  evm_plan_digest: (s: string) => JSON.parse(s).planId,
  evm_decode_unsigned: (s: string) => JSON.stringify({ ...JSON.parse(s), maxFeeWei: '21000' }),
  evm_decode_signed: (s: string) => s,
  btc_address_script: () => '0014abcd',
  btc_describe_plan: () => JSON.stringify({ fee: '1000', vsize: 100 }),
  btc_plan_digest: () => '0x01',
  btc_chain_code: (n: string) => n === 'regtest' ? 3 : 0,
  pq_suites: () => JSON.stringify([{ suite: 'test-suite', kind: 'signature', canRead: true }]),
}) }));

// 代替签名 Worker 的备份认证码：同一“种子”算出同一结果（真实实现见 key-vault backup_mac）
const fakeMac = (data: string, seed = 'test-seed') => createHash('sha256').update(seed + '|' + data).digest('hex');
const blockHash = (height: bigint) => '0x' + height.toString(16).padStart(64, '0');
const wordHex = (n: number) => '0x' + n.toString(16).padStart(64, '0');
const A = '0x' + '11'.repeat(20);
const B = '0x' + '22'.repeat(20);
const net = { id: 'eip155:1', chainId: 1, name: 'test', rpcUrls: ['https://rpc.test'], nativeSymbol: 'ETH', testnet: true };
const source = { kind: 'wallet-ui' as const };
function execution(patch: Partial<Execution> = {}): Execution {
  return { planId: 'e', digest: '0x01', networkId: net.id, chainId: 1, from: A, nonce: 0, raw: '0xab', txHash: '0xcd', status: 'submitted', attempts: 0, createdAt: 0, updatedAt: 0, requestedBy: source, ...patch };
}
function plan(id: string, chainId = 1): TxPlan {
  return { kind: 'evm-tx', planId: id, revision: 1, digest: id as `0x${string}`, networkId: `eip155:${chainId}`, chainId, from: A, accountIndex: 0, expiresAt: Math.floor(Date.now() / 1000) + 600, policyVersion: '1.0.0', requestedBy: source, status: 'awaiting', createdAt: 0, unsignedTx: JSON.stringify({ nonce: 0, to: B, data: '0x' }) as `0x${string}` };
}

// Node 24 起 worker_threads 才带 Web Locks；更早的版本用同名排他队列代替，语义相同：同名请求逐个执行，回调抛错也放锁。
const queues = new Map<string, Promise<unknown>>();
const locks: Pick<LockManager, 'request'> = (workerThreads as { locks?: LockManager }).locks ?? {
  request: ((name: string, cb: () => unknown) => {
    const run = (queues.get(name) ?? Promise.resolve()).then(() => cb());
    queues.set(name, run.catch(() => undefined));
    return run;
  }) as LockManager['request'],
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('navigator', { locks });
  vi.stubGlobal('chrome', { runtime: { sendMessage: vi.fn(async () => ({})), getURL: (s: string) => s }, windows: { create: vi.fn(async () => ({ id: 1 })) } });
  for (const s of Object.values(STORES)) await clear(s);
  vi.resetAllMocks();
  confirmSession(lockTicket(), 'fixture-session');
  mocks.status.mockResolvedValue({ unlocked: true, sessionId: 'fixture-session' });
  mocks.host.mockResolvedValue(false);
  clearBtcOverviewCache();
  await kvSet(KV.accounts, [{ index: 0, address: A, label: 'A' }]);
  await kvSet(KV.networks, [net]);
  mocks.rpc.getPendingNonce.mockResolvedValue({ value: 0n, crossCheck: 'consistent' });
  mocks.rpc.getBalance.mockResolvedValue({ value: 100000n, crossCheck: 'consistent' });
  mocks.rpc.suggestFees.mockResolvedValue({ maxFeePerGas: 1n, maxPriorityFeePerGas: 1n });
  mocks.rpc.estimateGas.mockResolvedValue(21000n);
  mocks.rpc.sendRawTransaction.mockResolvedValue('0xcd');
  mocks.rpc.getReceipt.mockResolvedValue(null);
  mocks.rpc.getChainId.mockResolvedValue(1);
  mocks.rpc.blockHeader.mockImplementation(async (_, number) => ({ number, hash: blockHash(BigInt(number)) }));
  mocks.rpc.blockNumber.mockResolvedValue(10n);
  mocks.rpc.getTransaction.mockResolvedValue(null);
  mocks.rpc.getLatestNonce.mockResolvedValue(0n);
  mocks.signer.mockImplementation(async (m) => {
    if (m.op === 'unlock') {
      const status = { unlocked: true, sessionId: crypto.randomUUID() };
      mocks.status.mockResolvedValue(status);
      return status;
    }
    if (m.op === 'lock') return { unlocked: false };
    if (m.op === 'addresses') return { addresses: [A] };
    if (m.op === 'backupMac') return { mac: fakeMac(m.data) };
    if (m.op === 'seal') return { sealed: m.plaintext };
    if (m.op === 'open') return { plaintext: m.sealed };
    if (m.op === 'signTx') return { raw: JSON.stringify({ from: A, nonce: 0, txHash: '0xcd' }) };
    return {};
  });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('审计 2–3：EVM nonce 隔离与并发批准', () => {
  it('其他链的高 nonce 不抬高本链 nonce，也不阻止本链批准', async () => {
    await put(STORES.executions, execution({ chainId: 2, networkId: 'eip155:2', nonce: 40 }));
    const r = await proposeTx({ networkId: net.id, accountIndex: 0, to: B, value: 1n, data: '0x', source });
    const p = await get<TxPlan>(STORES.plans, r.planId);
    expect(JSON.parse(p!.unsignedTx).nonce).toBe(0);
    await put(STORES.executions, execution({ chainId: 2, nonce: 0 }));
    await approve(r.planId, p!.digest, { kind: 'password', password: 'test-password' });
    await expect.poll(async () => (await get<Execution>(STORES.executions, r.planId))?.status).toBe('submitted');
  });
  it('同链待处理 nonce 会占用序号', async () => {
    await put(STORES.executions, execution({ nonce: 4 }));
    const r = await proposeTx({ networkId: net.id, accountIndex: 0, to: B, value: 1n, data: '0x', source });
    expect(JSON.parse((await get<TxPlan>(STORES.plans, r.planId))!.unsignedTx).nonce).toBe(5);
  });
  it('两个并发批准只能签出一笔同 nonce 交易，另一笔明确冲突', async () => {
    await put(STORES.plans, plan('a'));
    await put(STORES.plans, plan('b'));
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    mocks.signer.mockImplementation(async () => { await gate; return { raw: JSON.stringify({ from: A, nonce: 0, txHash: '0xcd' }) }; });
    const approvals = Promise.allSettled(['a', 'b'].map((id) => approve(id, id, { kind: 'password', password: 'test-password' })));
    await expect.poll(() => mocks.signer.mock.calls.length).toBeGreaterThan(0);
    release();
    const result = await approvals;
    expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((result.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.message).toBe('NONCE_CONFLICT');
    expect(mocks.signer).toHaveBeenCalledTimes(1);
    await expect.poll(async () => (await getAll<Execution>(STORES.executions))[0]?.status).toBe('submitted');
  });
  it('签名失败释放锁，后续计划可以继续批准', async () => {
    await put(STORES.plans, plan('a'));
    mocks.signer.mockRejectedValueOnce(new Error('WRONG_PASSWORD'));
    await expect(approve('a', 'a', { kind: 'password' })).rejects.toThrow('WRONG_PASSWORD');
    await approve('a', 'a', { kind: 'password' });
    await expect.poll(async () => (await get<Execution>(STORES.executions, 'a'))?.status).toBe('submitted');
  });
});

it('审计 4：真实 IndexedDB 并发保存不会丢失任何已签帧', async () => {
  const action = (id: string) => ({ actionId: id, state: 'pending', frame: `signed-${id}` } as HydoriaAction);
  await Promise.all(Array.from({ length: 20 }, (_, i) => saveAction(action(String(i)))));
  expect((await kvGet<HydoriaAction[]>(KV.hydoriaActions))!.map((x) => x.frame).sort()).toEqual(Array.from({ length: 20 }, (_, i) => `signed-${i}`).sort());
  await kvSet(KV.hydoriaActions, [action('old'), ...Array.from({ length: 200 }, (_, i) => ({ ...action(String(i)), state: 'executed' }))]);
  await saveAction(action('new'));
  expect((await kvGet<HydoriaAction[]>(KV.hydoriaActions))!.some((x) => x.actionId === 'old')).toBe(true);
});

it('Hydoria 超过 60 轮仍会恢复，按持久化时间重试，终态清除帧和重试状态', async () => {
  const a = { actionId: 'recover', networkId: 'local', state: 'pending', frame: '0x1234', retryCount: 60 };
  await kvSet(KV.hydoriaNetworks, [{ id: 'local', gateway: 'https://gateway.invalid' }]);
  await kvSet(KV.hydoriaActions, [a]);
  const status = vi.spyOn(LaneGatewayClientV3.prototype, 'status')
    .mockRejectedValueOnce(new Error('OFFLINE'))
    .mockResolvedValueOnce({ state: 'executed', height: 2 } as never);
  const submit = vi.spyOn(LaneGatewayClientV3.prototype, 'submit');
  await resumeHydoria();
  const [retry] = (await kvGet<HydoriaAction[]>(KV.hydoriaActions))!;
  expect(retry).toMatchObject({ ...a, retryCount: 61, error: 'OFFLINE' });
  expect(retry!.nextCheckAt).toBeGreaterThan(Date.now());
  await resumeHydoria();
  expect(status).toHaveBeenCalledTimes(1);
  await kvSet(KV.hydoriaActions, [{ ...retry, nextCheckAt: 1 }]);
  await Promise.all([resumeHydoria(), resumeHydoria()]);
  await resumeHydoria();
  expect(status).toHaveBeenCalledTimes(2);
  expect(submit).not.toHaveBeenCalled();
  const [done] = (await kvGet<HydoriaAction[]>(KV.hydoriaActions))!;
  expect(done).toMatchObject({ state: 'executed', frame: '', height: 2 });
  expect(done?.nextCheckAt).toBeUndefined();
  expect(done?.retryCount).toBeUndefined();
  expect(done?.error).toBeUndefined();
});

it('Hydoria 网关超时释放轮询占用，下一轮先查询且不重复提交', async () => {
  const a = { actionId: 'timeout', networkId: 'local', state: 'pending', frame: '0x1234' };
  await kvSet(KV.hydoriaNetworks, [{ id: 'local', gateway: 'https://gateway.invalid' }]);
  await kvSet(KV.hydoriaActions, [a]);
  const timeout = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(timeout.signal);
  const status = vi.spyOn(LaneGatewayClientV3.prototype, 'status').mockImplementationOnce(async (_, signal) => {
    timeout.abort(new Error('TIMEOUT'));
    signal!.throwIfAborted();
    throw new Error('MISSING_TIMEOUT');
  }).mockResolvedValueOnce({ state: 'executed' } as never);
  const submit = vi.spyOn(LaneGatewayClientV3.prototype, 'submit');
  await resumeHydoria();
  const [pending] = (await kvGet<HydoriaAction[]>(KV.hydoriaActions))!;
  expect(pending).toMatchObject({ ...a, error: 'TIMEOUT' });
  await kvSet(KV.hydoriaActions, [{ ...pending, nextCheckAt: 1 }]);
  await resumeHydoria();
  expect(status).toHaveBeenCalledTimes(2);
  expect(submit).not.toHaveBeenCalled();
  expect(await kvGet(KV.hydoriaActions)).toMatchObject([{ state: 'executed', frame: '' }]);
});

it('Hydoria 旧钱包的状态回复不能覆盖替换后的同名请求', async () => {
  const a = { actionId: 'same', networkId: 'local', state: 'pending', frame: '0x1234' };
  await kvSet(KV.hydoriaNetworks, [{ id: 'local', gateway: 'https://gateway.invalid' }]);
  await kvSet(KV.hydoriaActions, [a]);
  vi.spyOn(LaneGatewayClientV3.prototype, 'status').mockImplementationOnce(async () => {
    bumpWalletEpoch();
    await kvSet(KV.hydoriaActions, [{ ...a, frame: '0x5678' }]);
    return { state: 'executed' } as never;
  });
  await resumeHydoria();
  expect(await kvGet(KV.hydoriaActions)).toEqual([{ ...a, frame: '0x5678' }]);
});

it('审计 5：切网后自动与手动广播均不向错误端点发送，切回可恢复', async () => {
  const fetcher = vi.fn(async () => new Response('cd', { headers: { 'content-type': 'text/plain' } }));
  vi.stubGlobal('fetch', fetcher);
  await kvSet(KV.btcConfig, { network: 'bitcoin', esploraUrl: 'https://mainnet.test' });
  const { migrateHeldTransactions } = await import('../../background/btc');
  await put(STORES.executions, execution({ chain: 'btc', networkId: 'btc:signet', status: 'signed', hold: true, signedPsbt: 'fixture', txHash: 'cd' as `0x${string}` }));
  await migrateHeldTransactions();
  const held = await get<Execution>(STORES.executions, 'e');
  expect(held?.sealedHold).toBeTruthy();
  await expect(btcBroadcast('e')).rejects.toThrow('BTC_NETWORK_CHANGED');
  expect(mocks.signer).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'open' }));
  expect(await get(STORES.executions, 'e')).toEqual(held);
  await pollBtcExecutions();
  expect(fetcher).not.toHaveBeenCalled();
  expect((await get<Execution>(STORES.executions, 'e'))!.status).toBe('signed');
  await kvSet(KV.btcConfig, { network: 'signet', esploraUrl: 'https://signet.test' });
  await submitBtc('e');
  expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockRejectedValueOnce(new Error('offline'));
  await expect(btcBroadcast('e')).rejects.toThrow();
  expect(await get(STORES.executions, 'e')).toEqual(held);
  fetcher.mockResolvedValueOnce(new Response('wrong'));
  await expect(btcBroadcast('e')).rejects.toThrow('BTC_TXID_MISMATCH');
  expect(await get(STORES.executions, 'e')).toEqual(held);
  await btcBroadcast('e');
  expect(fetcher.mock.calls[0]![0]).toBe('https://signet.test/tx');
  expect((await get<Execution>(STORES.executions, 'e'))!.status).toBe('submitted');
});

it.each(['reverted', 'dropped', 'pending'] as const)('审计 6：Safe 外层交易 %s 时正确恢复提案', async (state) => {
  const p = { id: 'p', vault: A, chainId: 1, tx: { nonce: '0' }, signatures: [{ owner: B, signature: '0xab' }], status: 'executing', execPlanId: 'e', execTxHash: '0xcd' } as SafeProposal;
  await kvSet('safeProposals', [p]);
  await put(STORES.executions, execution({ safeProposalId: p.id, counterparty: A, blockNumber: 8, blockHash: blockHash(8n), replacementHash: blockHash(77n), replacementBlockNumber: 8, replacementBlockHash: blockHash(8n), status: state === 'dropped' ? 'dropped' : state === 'reverted' ? 'failed' : 'submitted' }));
  mocks.rpc.ethCall.mockResolvedValue(wordHex(0));
  mocks.rpc.getReceipt.mockResolvedValue(state === 'reverted' ? { transactionHash: '0xcd', blockNumber: '0x8', blockHash: blockHash(8n), status: '0x0' } : null);
  await refreshProposals({ address: A, chainId: 1 } as Vault, net, 0n);
  const [restored] = (await kvGet<SafeProposal[]>('safeProposals'))!;
  expect(restored!.status).toBe(state === 'pending' ? 'executing' : 'collecting');
  expect(restored!.signatures).toEqual(p.signatures);
  expect(restored!.execTxHash).toBe(state === 'pending' ? '0xcd' : undefined);
});

it.each(['orphan', 'missing', 'reorg'])('回执链证据 %s 时不终结，恢复一致后再确认', async fault => {
  const receipt = { transactionHash: '0xcd', blockNumber: '0x7', blockHash: blockHash(7n), status: '0x0', gasUsed: '0x1', effectiveGasPrice: '0x1' };
  await put(STORES.executions, execution());
  mocks.rpc.getReceipt.mockResolvedValue(receipt);
  if (fault === 'reorg') {
    mocks.rpc.blockHeader.mockResolvedValueOnce({ number: '0x8', hash: blockHash(8n) })
      .mockResolvedValueOnce({ number: '0x7', hash: blockHash(7n) })
      .mockResolvedValueOnce({ number: '0x8', hash: blockHash(99n) });
  } else mocks.rpc.getReceipt.mockResolvedValueOnce({ ...receipt, blockHash: fault === 'orphan' ? blockHash(77n) : undefined });
  await pollExecutions();
  expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted', lastError: expect.any(String) });
  await pollExecutions();
  expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'failed', blockHash: receipt.blockHash, lastError: undefined });
});

it('核验期间链头回退撤销旧上链展示和报告，不终结或重发', async () => {
  await put(STORES.executions, execution({ status: 'included', blockNumber: 8, report: {} as Execution['report'] }));
  mocks.rpc.getReceipt.mockResolvedValue({ transactionHash: '0xcd', blockNumber: '0x8', blockHash: blockHash(8n), status: '0x1' });
  mocks.rpc.blockNumber.mockResolvedValueOnce(10n).mockResolvedValueOnce(9n);
  await pollExecutions();
  expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'unknown', report: undefined, blockNumber: undefined });
  expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
});

it('保险箱导入只用同链节点和同一确认高度，读取期间重组时丢弃身份', async () => {
  const { confirmedVaultIdentity } = await import('../../background/safe');
  const owners = '0x' + [wordHex(32), wordHex(1), A].map(x => x.slice(2).padStart(64, '0')).join('');
  mocks.rpc.getChainId.mockResolvedValueOnce(56);
  mocks.rpc.ethCall.mockResolvedValueOnce(owners).mockResolvedValueOnce(wordHex(1));
  const n = { ...net, rpcUrls: ['https://wrong.invalid', ...net.rpcUrls] };
  expect(await confirmedVaultIdentity(n, A)).toMatchObject({ owners: [A], threshold: 1 });
  expect(mocks.rpc.ethCall).toHaveBeenCalledTimes(2);
  for (const [provider, , block] of mocks.rpc.ethCall.mock.calls) {
    expect(provider.rpcUrls).toEqual(net.rpcUrls);
    expect(block).toBe('0x8');
  }
  mocks.rpc.ethCall.mockResolvedValueOnce(owners).mockResolvedValueOnce(wordHex(1));
  mocks.rpc.blockHeader.mockResolvedValueOnce({ number: '0x8', hash: blockHash(8n) })
    .mockResolvedValueOnce({ number: '0x8', hash: blockHash(88n) });
  await expect(confirmedVaultIdentity(net, A)).rejects.toThrow('CHAIN_REORG');
});

it('首个节点查不到已确认交易时在备用节点独立复核，不能误作废', async () => {
  const rpcUrls = ['https://empty.test', 'https://indexed.test'];
  await kvSet(KV.networks, [{ ...net, rpcUrls }]);
  await put(STORES.executions, execution());
  mocks.rpc.getLatestNonce.mockResolvedValue(1n);
  mocks.rpc.getReceipt.mockImplementation(async n => n.rpcUrls[0] === rpcUrls[0] ? null : {
    transactionHash: '0xcd', blockNumber: '0x7', blockHash: blockHash(7n), status: '0x1', gasUsed: '0x1', effectiveGasPrice: '0x1',
  });
  await pollExecutions();
  expect(mocks.rpc.getReceipt.mock.calls.map(([n]) => n.rpcUrls[0])).toEqual([rpcUrls[0], rpcUrls[0], rpcUrls[1]]);
  expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'finalized', blockNumber: 7 });
  expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
});

it('nonce 推进和索引缺失不能作废，必须定位替换交易', async () => {
  await put(STORES.executions, execution());
  mocks.rpc.getLatestNonce.mockResolvedValueOnce(1n).mockResolvedValueOnce(0n).mockResolvedValue(1n);
  await pollExecutions();
  expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted' });
  expect(mocks.rpc.getLatestNonce).toHaveBeenLastCalledWith(net, A, '0x8');
  mocks.rpc.getTransaction.mockResolvedValueOnce(null).mockResolvedValueOnce({ hash: '0xcd', blockNumber: '0x8' });
  await pollExecutions();
  expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted' });
  await pollExecutions();
  expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted' });
  expect(mocks.rpc.transactionAtNonce).toHaveBeenCalled();
  mocks.rpc.transactionAtNonce.mockResolvedValue({ height: 7n, blockHash: blockHash(7n), txHash: blockHash(77n) });
  await pollExecutions();
  expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'dropped', replacementBlockNumber: 7, replacementBlockHash: blockHash(7n) });
  expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
});

it.each([
  ['executing', 'unknown', 'pending'], ['failed', 'failed', 'failed'], ['executed', 'finalized', 'executed'],
])('Safe 外层成功、内部 %s 时确认页、历史和 AI 共用业务结果', async (state, status, businessStatus) => {
  const { planOutcome } = await import('../../background/plans');
  const { history } = await import('../../background/executor');
  const p = { ...plan('e'), status: 'approved', safeProposalId: '0x99' };
  const ex = execution({ status: 'finalized', blockHash: blockHash(8n), blockNumber: 8, counterparty: A, safeProposalId: '0x99' });
  await put(STORES.plans, p);
  await put(STORES.executions, ex);
  const row = { id: p.safeProposalId, vault: A, chainId: 1, execPlanId: 'e', execTxHash: ex.txHash, execBlockNumber: 8, execBlockHash: blockHash(8n), status: state };
  await kvSet('safeProposals', [row]);
  const business = { outerStatus: 'finalized', businessStatus };
  expect(await planOutcome('e')).toMatchObject({ execStatus: status, business });
  const [view] = await history();
  expect(view).toMatchObject({ status, business });
  expect(summarizeExecution(view!)).toMatchObject({ status, business });
  expect(await get(STORES.executions, 'e')).toEqual(ex);
  await kvSet('safeProposals', [{ ...row, execTxHash: '0xab' }]);
  expect(await planOutcome('e')).toMatchObject({ execStatus: 'unknown' });
});

it.each(['0x0', '0x1'])('EVM 失败回执在确认前被重组，按新的 %s 回执结算', async status => {
  const receipt = { transactionHash: '0xcd', blockNumber: '0x9', blockHash: blockHash(9n), status: '0x0', gasUsed: '0x5208', effectiveGasPrice: '0x1' };
  await put(STORES.executions, execution());
  mocks.rpc.getReceipt.mockResolvedValueOnce(receipt);
  await pollExecutions();
  const read = () => get<Execution>(STORES.executions, 'e');
  expect(await read()).toMatchObject({ status: 'included', receiptStatus: '0x0' });
  expect((await read())?.report).toBeUndefined();
  mocks.rpc.getTransaction.mockResolvedValueOnce({ hash: '0xcd', blockNumber: null });
  await pollExecutions();
  expect(await read()).toMatchObject({ status: 'unknown', blockNumber: undefined, receiptStatus: undefined });
  mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, status, blockHash: blockHash(10n), blockNumber: '0xa' });
  await pollExecutions();
  expect(await read()).toMatchObject({ status: 'included', blockHash: blockHash(10n) });
  mocks.rpc.blockNumber.mockResolvedValue(12n);
  await pollExecutions();
  expect(await read()).toMatchObject({ status: status === '0x0' ? 'failed' : 'finalized', receiptStatus: status });
  expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
});

it('EVM 不用其他交易的回执确认当前付款', async () => {
  await put(STORES.executions, execution());
  mocks.rpc.getReceipt.mockResolvedValue({ transactionHash: '0xff', blockNumber: '0x8', blockHash: blockHash(8n), status: '0x0', gasUsed: '0x1', effectiveGasPrice: '0x1' });
  await pollExecutions();
  expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted', lastError: 'INVALID_RECEIPT' });
});

it.each([false, true])('审计 7：重组后同一字节恢复广播（仍在池中=%s）', async (inPool) => {
  await put(STORES.executions, execution({ status: 'included', blockNumber: 8, gasUsed: '21000', report: {} as Execution['report'] }));
  mocks.rpc.getTransaction.mockResolvedValue(inPool ? { hash: '0xcd', blockNumber: null } : null);
  await pollExecutions();
  expect(mocks.rpc.sendRawTransaction).toHaveBeenCalledTimes(inPool ? 0 : 1);
  if (!inPool) expect(mocks.rpc.sendRawTransaction).toHaveBeenCalledWith(net, '0xab');
  const e = (await get<Execution>(STORES.executions, 'e'))!;
  expect(e.status).toBe(inPool ? 'unknown' : 'submitted');
  expect(e.blockNumber).toBeUndefined();
  expect(e.report).toBeUndefined();
});

it('审计 8：恰够不找零费用即可付款，差一聪仍拒绝', () => {
  const vsize = (k: string[], change: boolean) => 11 + k.length * 68 + 31 + (change ? 31 : 0);
  expect(selectCoins([{ value: 50110n, kind: 'p2wpkh' }], 50000n, 1, vsize)).toEqual({ picked: [0], fee: 110n, change: 0n });
  expect(() => selectCoins([{ value: 50109n, kind: 'p2wpkh' }], 50000n, 1, vsize)).toThrow('INSUFFICIENT_FUNDS');
});

const canonical = (v: any): string => Array.isArray(v) ? '[' + v.map(canonical).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}' : JSON.stringify(v);
/** v2 备份：改过字段后用同一“种子”重新算认证码（模拟持有助记词的本人） */
async function backup(over: Record<string, unknown> = {}) {
  await kvSet(KV.vault, 'encrypted-test-vault');
  const b = { ...JSON.parse(Buffer.from((await exportBackup()).sealed, "base64").toString()), ...over };
  const { integrity: _, ...body } = b;
  b.integrity = { alg: 'hmac-sha-256', digest: fakeMac('pqw-backup-v2|' + canonical(body)) };
  for (const s of Object.values(STORES)) await clear(s);
  return JSON.stringify(b);
}
/** v1 旧版备份：只有不带密钥的 SHA-256 */
async function backupV1(over: Record<string, unknown> = {}) {
  await kvSet(KV.vault, 'encrypted-test-vault');
  const b = { ...JSON.parse(Buffer.from((await exportBackup()).sealed, "base64").toString()), formatVersion: 1, ...over } as any;
  const { integrity: _, ...body } = b;
  b.integrity = { alg: 'sha-256', digest: '0x' + Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('pqw-backup-v1|' + canonical(body)))).toString('hex') };
  for (const s of Object.values(STORES)) await clear(s);
  return JSON.stringify(b);
}

it('审计 L-4/L-5：读到旧格式的 AI 对话时校验 ID 并按新格式重新封装', async () => {
  const c = { id: 'old', title: 'old', messages: [], updatedAt: 1 };
  await put(STORES.conversations, { id: 'old', sealed: Buffer.from(JSON.stringify(c)).toString('base64'), updatedAt: 1 });
  await put(STORES.conversations, { id: 'moved', sealed: Buffer.from(JSON.stringify(c)).toString('base64'), updatedAt: 1 });
  mocks.signer.mockImplementation(async (m) => {
    if (m.op === 'open') return { plaintext: m.sealed, legacy: true };
    if (m.op === 'seal') return { sealed: 'v2:' + m.context };
    return {};
  });
  const { chatList } = await import('../../background/ai');
  const list = await chatList();
  expect(list.map((x) => x.id)).toEqual(['old']); // 旧密文被搬到别的记录下：拒绝
  expect((await get<{ sealed: string }>(STORES.conversations, 'old'))!.sealed).toBe('v2:old');
  expect(mocks.signer).toHaveBeenCalledWith(expect.objectContaining({ op: 'seal', label: 'conversation', context: 'old' }));
});

describe('审计 M-2：备份文件用助记词派生的认证码防篡改', () => {
  it('v3 仅含加密密钥库和认证密文，使用独立用途标签', async () => {
    await kvSet(KV.vault, 'encrypted-test-vault');
    const b = await exportBackup();
    expect(b.formatVersion).toBe(3);
    expect(Object.keys(b).sort()).toEqual(['format', 'formatVersion', 'sealed', 'vault']);
    expect(mocks.signer).toHaveBeenCalledWith(expect.objectContaining({ op: 'seal', label: 'wallet-backup-v3' }));
  });
  it('钱包锁定时不能导出（算不出认证码）', async () => {
    await kvSet(KV.vault, 'encrypted-test-vault');
    mocks.signer.mockImplementation(async (m) => { if (m.op === 'seal') throw new Error('LOCKED'); return {}; });
    await expect(exportBackup()).rejects.toThrow('LOCKED');
  });
  it('改了网络等非秘密字段、重算不带密钥的摘要也无法通过，且不落盘', async () => {
    const text = JSON.parse(await backup());
    text.networks = [{ ...net, id: 'evil', rpcUrls: ['https://evil.test'] }];
    const { integrity: _, ...body } = text;
    text.integrity = { alg: 'hmac-sha-256', digest: fakeMac('pqw-backup-v2|' + canonical(body), 'attacker-seed') };
    await expect(importBackup(JSON.stringify(text), 'pw')).rejects.toThrow('BACKUP_INTEGRITY');
    expect(await kvGet(KV.vault)).toBeUndefined();
    expect(mocks.signer).toHaveBeenLastCalledWith({ op: 'lock' });
  });
  it('v2 不接受降级成 sha-256 摘要', async () => {
    const text = JSON.parse(await backup());
    text.integrity = { alg: 'sha-256', digest: text.integrity.digest };
    await expect(importBackup(JSON.stringify(text), 'pw')).rejects.toThrow('BACKUP_INTEGRITY');
  });
  it('旧版 v1 备份仍可恢复，并提示无法防篡改', async () => {
    const r = await importBackup(await backupV1({ accounts: [{ index: 0, address: A, label: 'A' }] }), 'pw');
    expect(await kvGet(KV.vault)).toBe('encrypted-test-vault');
    expect(r.warnings.join(' ')).toContain('旧版备份');
  });
});

it('审计 9：校验和有效的坏账户备份不落盘，可直接重试正确备份', async () => {
  const text = await backup({ accounts: [{ index: 0, address: null }] });
  await expect(importBackup(text, 'pw')).rejects.toThrow('BACKUP_FORMAT');
  expect(await kvGet(KV.vault)).toBeUndefined();
  const valid = await backup({ accounts: [{ index: 0, address: A, label: 'A' }] });
  await importBackup(valid, 'pw');
  expect(await kvGet(KV.vault)).toBe('encrypted-test-vault');
  expect(await kvGet(KV.accounts)).toEqual([{ index: 0, address: A, label: 'A' }]);
});
it('审计 9：派生失败关闭临时会话，已有配置不被修改', async () => {
  const text = await backup({ pqCredentials: [{ suite: 'test-suite', account: 0 }] });
  await kvSet('preserve', 'original');
  mocks.signer.mockImplementation(async (m) => {
    if (m.op === 'unlock') return { unlocked: true, sessionId: 'fixture-session' };
    if (m.op === 'lock') return { unlocked: false };
    if (m.op === 'addresses') return { addresses: [A] };
    if (m.op === 'pqPublicKey') throw new Error('DERIVATION_FAILED');
    if (m.op === 'backupMac') return { mac: fakeMac(m.data) };
    return {};
  });
  await expect(importBackup(text, 'pw')).rejects.toThrow('DERIVATION_FAILED');
  expect(await kvGet(KV.vault)).toBeUndefined();
  expect(await kvGet(KV.accounts)).toBeUndefined();
  expect(await kvGet('preserve')).toBe('original');
  expect(mocks.signer).toHaveBeenLastCalledWith({ op: 'lock' });
});
it('审计 9：写入中断回滚整个恢复事务', async () => {
  const text = await backup({ accounts: [{ index: 0, address: A, label: 'A' }] });
  const db = await openDb();
  const original = db.transaction.bind(db);
  const spy = vi.spyOn(db, 'transaction').mockImplementation(((...args: any[]) => {
    const tx = original(...args as Parameters<typeof db.transaction>);
    if (Array.isArray(args[0]) && args[0].includes(STORES.recipients)) tx.objectStore(STORES.kv).get('anything').onsuccess = () => tx.abort();
    return tx;
  }) as typeof db.transaction);
  await expect(importBackup(text, 'pw')).rejects.toThrow();
  spy.mockRestore();
  expect(await kvGet(KV.vault)).toBeUndefined();
  expect(await kvGet(KV.accounts)).toBeUndefined();
  expect(await getAll(STORES.recipients)).toEqual([]);
  expect(mocks.signer).toHaveBeenLastCalledWith({ op: 'lock' });
});

it('审计 10：历史手续费使用各自币种精度，EVM 兼容旧记录', () => {
  const report = { feeWei: '1000', feeDecimals: 8, nativeSymbol: 'BTC', balanceChanges: [] } as unknown as NonNullable<Execution['report']>;
  expect(summarizeExecution(execution({ report })).report).toMatchObject({ feeNative: '0.00001', nativeSymbol: 'BTC' });
  expect(summarizeExecution(execution({ report: { ...report, feeDecimals: undefined, nativeSymbol: 'ETH', feeWei: '1000000000000000' } })).report!.feeNative).toBe('0.001');
});
it('审计 11：存储裁剪不能裁掉本轮返回给界面的回答', async () => {
  await kvSet(KV.aiConfig, { provider: 'openai', baseUrl: 'https://ai.test', model: 'test' });
  const scope = { chain: 'evm', networkId: net.id, accountIndex: 0 };
  const conversation = { id: 'c', title: 'test', scope, messages: Array.from({ length: 10 }, () => ({ role: 'user', text: 'a'.repeat(700) })), updatedAt: 0 };
  await put(STORES.conversations, { id: 'c', sealed: Buffer.from(JSON.stringify(conversation)).toString('base64') });
  const answer = 'answer'.repeat(300);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }))));
  const r = await chatSend('c', 'question');
  expect(fetch).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ redirect: 'error' }));
  expect(r.messages).toEqual([{ role: 'user', text: 'question' }, { role: 'assistant', text: answer, toolCalls: [] }]);
  const saved = await get<{ sealed: string }>(STORES.conversations, 'c');
  const decoded = JSON.parse(Buffer.from(saved!.sealed, 'base64').toString());
  expect(decoded.messages.length).toBeLessThan(12);
  expect(Buffer.byteLength(JSON.stringify(decoded))).toBeLessThanOrEqual(8000);
});

it('审计 9：并发恢复只允许一个临时种子会话，第二次不改变成功恢复的钱包', async () => {
  const text = await backup({ accounts: [{ index: 0, address: A, label: 'A' }] });
  const outcomes = await Promise.allSettled([importBackup(text, 'pw-a'), importBackup(text, 'pw-b')]);
  expect(outcomes.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect((outcomes.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason.message).toBe('WALLET_EXISTS');
  expect(mocks.signer.mock.calls.filter(([m]) => m.op === 'unlock')).toHaveLength(1);
  expect(await kvGet(KV.accounts)).toEqual([{ index: 0, address: A, label: 'A' }]);
});


it('集成回归：原子恢复保留语言与主题，恢复警告使用英文', async () => {
  const text = await backup({ settings: { language: 'en', theme: 'dark' }, accounts: [{ index: 0, address: B, label: '' }] });
  setLang('en');
  try {
    const result = await importBackup(text, 'pw');
    expect(await getSettings()).toMatchObject({ language: 'en', theme: 'dark' });
    expect(await kvGet(KV.accounts)).toEqual([{ index: 0, address: A, label: 'Account 1' }]);
    expect(result.warnings.length).toBeGreaterThan(1);
    expect(result.warnings.join(' ')).not.toMatch(/[一-鿿]/);
    await setSettings({ language: 'zh', theme: 'light' });
    expect(await getSettings()).toMatchObject({ language: 'zh', theme: 'light' });
  } finally { setLang('zh'); }
});


it('比特币：并发派生不同账户不能覆盖地址簿，扫描限流且同账户请求合并', async () => {
  mocks.signer.mockImplementation(async (m) => ({ addresses: Array.from({ length: m.count }, (_, i) => ({ index: m.start + i, address: `${m.network}-${m.account}-${m.kind}-${m.change}-${m.start + i}` })) }));
  await Promise.all([btcReceiveOffline(0), btcReceiveOffline(1)]);
  expect(Object.keys((await kvGet<Record<string, unknown>>(KV.btcAddresses))!)).toHaveLength(4);
  let active = 0, max = 0, calls = 0;
  vi.stubGlobal('fetch', vi.fn(async () => {
    active++; max = Math.max(max, active); calls++;
    await new Promise((r) => queueMicrotask(r));
    active--;
    const stats = { funded_txo_count: 0, funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 0 };
    return new Response(JSON.stringify({ chain_stats: stats, mempool_stats: stats }), { headers: { 'content-type': 'application/json' } });
  }));
  const [a, b] = await Promise.all([btcOverview(0), btcOverview(0)]);
  expect(a).toEqual(b);
  expect(a.balance).toBe('0');
  expect(calls).toBe(80);
  expect(max).toBeLessThanOrEqual(4);
  // 半分钟内再看一次不重复查询；要求重新查（构建交易、手动刷新）时才查
  await btcOverview(0);
  expect(calls).toBe(80);
  await btcOverview(0, undefined, { fresh: true });
  expect(calls).toBe(160);
});

it('比特币：重置钱包后，旧钱包的缓存和还在途中的查询都作废，不把旧地址给新钱包', async () => {
  let seed = 'old';
  mocks.signer.mockImplementation(async (m) => ({ addresses: Array.from({ length: m.count }, (_, i) => ({ index: m.start + i, address: `${seed}-${m.account}-${m.kind}-${m.change}-${m.start + i}` })) }));
  const stats = { funded_txo_count: 0, funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 0 };
  const ok = () => new Response(JSON.stringify({ chain_stats: stats, mempool_stats: stats }), { headers: { 'content-type': 'application/json' } });
  vi.stubGlobal('fetch', vi.fn(async () => ok()));
  expect((await btcOverview(0)).receive.p2wpkh).toMatch(/^old-/);

  // 重置并换成另一份种子：半分钟内再看，不能拿到旧钱包的收款地址
  bumpWalletEpoch();
  await clear(STORES.kv);
  seed = 'new';
  expect((await btcOverview(0)).receive.p2wpkh).toMatch(/^new-/);

  // 查询途中重置：旧查询报错，也不把旧地址写回地址簿
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let n = 0;
  vi.stubGlobal('fetch', vi.fn(async () => { if (++n === 3) await gate; return ok(); }));
  const stale = btcOverview(0, undefined, { fresh: true });
  await vi.waitFor(() => expect(n).toBeGreaterThanOrEqual(3));
  bumpWalletEpoch();
  await clear(STORES.kv);
  seed = 'newer';
  release();
  await expect(stale).rejects.toThrow('WALLET_CHANGED');
  const bookNow = (await kvGet<Record<string, { address: string }[]>>(KV.btcAddresses)) ?? {};
  expect(Object.values(bookNow).flat().some((e) => e.address.startsWith('new-'))).toBe(false);
  expect((await btcOverview(0)).receive.p2wpkh).toMatch(/^newer-/);
});

it('比特币：扫描失败后可重试，不保留失败的合并请求', async () => {
  mocks.signer.mockImplementation(async (m) => ({ addresses: Array.from({ length: m.count }, (_, i) => ({ index: m.start + i, address: `${m.network}-${m.account}-${m.kind}-${m.change}-${m.start + i}` })) }));
  const fetcher = vi.fn(async () => new Response('rate limited', { status: 429 }));
  vi.stubGlobal('fetch', fetcher);
  await expect(btcOverview(0)).rejects.toThrow('ESPLORA_HTTP_429');
  fetcher.mockImplementation(async () => {
    const stats = { funded_txo_count: 0, funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 0 };
    return new Response(JSON.stringify({ chain_stats: stats, mempool_stats: stats }), { headers: { 'content-type': 'application/json' } });
  });
  expect((await btcOverview(0)).balance).toBe('0');
});


it('比特币：PSBT 导入查询期间切网，不得改变待签计划的网络标签', async () => {
  await kvSet(KV.btcConfig, { network: 'regtest', esploraUrl: 'http://localhost/esplora' });
  mocks.signer.mockImplementation(async (m) => m.op === 'btcPsbtImport' ? {
    accountIndex: 0, inputs: [{ txid: 'aa'.repeat(32), vout: 0, value: '10000', kind: 'p2wpkh', change: 0, index: 0 }],
    outputs: [{ address: 'bcrt1qtest', value: '9000' }], lockTime: 0,
  } : { addresses: [{ address: 'bcrt1qtest' }] });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    await kvSet(KV.btcConfig, { network: 'bitcoin', esploraUrl: 'https://other.test' });
    return new Response(JSON.stringify(url.includes('/outspend/') ? { spent: false } : { vout: [{ value: 10000, scriptpubkey: '0014abcd' }] }), { headers: { 'content-type': 'application/json' } });
  }));
  const r = await btcImportPsbt({ psbt: 'test', broadcast: false, source });
  const p = await get<any>(STORES.plans, r.planId);
  expect(p.btc.network).toBe('regtest');
  expect(p.networkId).toBe('btc:regtest');
  expect(p.chainId).toBe(3);
  expect(p.from).toBe('btc:regtest:0');
});

it.each(['edit', 'delete', 'clear'])('旧对话重新封装期间发生 %s，迁移不覆盖新内容或恢复已删除记录', async (action) => {
  const { chatGet, chatDelete, chatClearAll } = await import('../../background/ai');
  const c = { id: 'old', title: 'old', messages: [], updatedAt: 1 };
  const edited = { id: c.id, sealed: 'new-content', updatedAt: 1 };
  await put(STORES.conversations, { id: c.id, sealed: Buffer.from(JSON.stringify(c)).toString('base64'), updatedAt: 1 });
  mocks.signer.mockImplementation(async (m) => {
    if (m.op === 'open') return { plaintext: m.sealed, legacy: true };
    if (m.op === 'seal') {
      if (action === 'edit') await put(STORES.conversations, edited);
      else if (action === 'delete') await chatDelete(c.id);
      else await chatClearAll();
      return { sealed: 'migrated' };
    }
    return {};
  });
  await chatGet(c.id);
  expect(mocks.signer).toHaveBeenCalledWith(expect.objectContaining({ op: 'seal', context: c.id }));
  expect(await get(STORES.conversations, c.id)).toEqual(action === 'edit' ? edited : undefined);
});

it('服务地址或提供商改变后不会沿用 AI 密钥，模型切换可保留', async () => {
  const { setAiConfig } = await import('../../background/ai');
  const cfg = { provider: 'openai', model: 'm', baseUrl: 'https://one.invalid/v1/', disclosureAccepted: true };
  const save = () => setAiConfig({ ...cfg, apiKey: 'test-secret' });
  await save();
  expect(await kvGet(KV.aiKey)).toMatchObject({ context: expect.any(String) });
  expect((await setAiConfig({ ...cfg, baseUrl: 'https://one.invalid/v1', model: 'm2' })).hasKey).toBe(true);
  for (const patch of [{ provider: 'anthropic' }, { baseUrl: 'https://two.invalid' }, { clearKey: true }]) {
    await save();
    expect((await setAiConfig({ ...cfg, ...patch })).hasKey).toBe(false);
    expect(await kvGet(KV.aiKey)).toBeUndefined();
  }
  await expect(setAiConfig({ ...cfg, baseUrl: 'https://one.invalid/?key=test' })).rejects.toThrow('AI_URL_NOT_ALLOWED');
});

it('旧 v1 只恢复重新派生的账户，不使用来源不明的标签、网络或收款人', async () => {
  await importBackup(await backupV1({ accounts: [{ index: 0, address: A, label: 'forged' }], recipients: [{address:B}], networks: [net] }), 'pw');
  expect(await kvGet(KV.networks)).toEqual([]);
  expect(await getAll(STORES.recipients)).toEqual([]);
  expect(JSON.stringify(await kvGet(KV.accounts))).not.toContain('forged');
});

it('备份恢复完整保留超过旧上限的收款人、代币和网络', async () => {
  const recipients = Array.from({ length: 501 }, (_, i) => ({ address: '0x' + (i + 1).toString(16).padStart(40, '0'), label: String(i) }));
  const tokens = recipients.map(r => ({ ...r, decimals: 18, symbol: 'T', networkId: net.id }));
  const networks = tokens.slice(0, 51).map((_, i) => ({ ...net, id: 'eip155:' + (i + 1), chainId: i + 1 }));
  await importBackup(await backup({ recipients, tokens, networks }), 'pw');
  expect(await getAll(STORES.recipients)).toHaveLength(501);
  expect(await kvGet(KV.tokens)).toEqual(tokens);
  expect(await kvGet(KV.networks)).toEqual(networks);
});

it('超过可恢复上限时拒绝导出，不生成无法恢复的文件', async () => {
  await kvSet(KV.vault, 'vault');
  await kvSet(KV.tokens, [{ symbol: 'x'.repeat(4 * 1024 * 1024) }]);
  await expect(exportBackup()).rejects.toThrow('BACKUP_TOO_LARGE');
});

it('生命周期写入拒绝过时快照，重置事务中断时跨表回滚', async () => {
  const { commitVault, resetWallet } = await import('../../background/wallet');
  await kvSet(KV.vault, 'old');
  await put(STORES.recipients, { address: A });
  await expect(commitVault(undefined, { [KV.vault]: 'new' })).rejects.toThrow();
  await expect(commitVault('stale', { [KV.vault]: 'new' })).rejects.toThrow();
  const clearStore = IDBObjectStore.prototype.clear;
  vi.spyOn(IDBObjectStore.prototype, 'clear').mockImplementation(function (this: IDBObjectStore) {
    const req = clearStore.call(this);
    if (this.name === STORES.recipients) req.onsuccess = () => this.transaction.abort();
    return req;
  });
  await expect(resetWallet()).rejects.toThrow();
  expect(await kvGet(KV.vault)).toBe('old');
  expect(await getAll(STORES.recipients)).toHaveLength(1);
});

it('审计日志不记录 URL 的凭据、路径或查询参数', async () => {
  const { audit } = await import('../../lib/db');
  await audit('https://secret@one.invalid', 'set', 'RPC https://two.invalid/secret?key=secret');
  expect(await getAll(STORES.audit)).toMatchObject([{ actor: 'https://one.invalid', detail: 'RPC https://two.invalid' }]);
});

it('旧的待广播 PSBT 解锁后迁移，普通记录中不再有原文', async () => {
  const { migrateHeldTransactions, btcReadSigned } = await import('../../background/btc');
  await put(STORES.executions, execution({ chain: 'btc', status: 'signed', hold: true, signedPsbt: 'fixture' }));
  await migrateHeldTransactions();
  const row = await get<Execution>(STORES.executions, 'e');
  expect(row?.raw).toBe('0x');
  expect(row?.signedPsbt).toBeUndefined();
  expect(await btcReadSigned('e')).toBe('fixture');
});

it('选择文件先检查字节数，过时读操作和取消都不能回填', async () => {
  const { LatestFile } = await import('../../ui/files');
  const reader = new LatestFile();
  const apply = vi.fn(), fail = vi.fn(), text = vi.fn();
  await reader.read({ size: 5, text } as unknown as File, 4, apply, fail);
  expect(text).not.toHaveBeenCalled();
  expect(fail).toHaveBeenCalledOnce();
  let finish!: (value: string) => void;
  const slow = { size: 3, text: () => new Promise<string>(resolve => { finish = resolve; }) } as File;
  const first = reader.read(slow, 4, apply, fail);
  await reader.read(new File(['new'], 'ok'), 4, apply, fail);
  finish('old');
  await first;
  expect(apply).toHaveBeenLastCalledWith('new');
  const pending = reader.read(slow, 4, apply, fail);
  reader.cancel();
  finish('old');
  await pending;
  expect(apply).not.toHaveBeenCalledWith('old');
});

it('保险箱只改门槛也会使旧备份失效', async () => {
  const { vaultBackupKey, vaultNeedsBackup } = await import('../../lib/vault-recovery');
  const v = { threshold: 1, members: [{ adapter: A }, { adapter: B }] };
  expect(vaultNeedsBackup({ ...v, threshold: 2, backup: { key: vaultBackupKey(v) } })).toBe(true);
});

it('清理只移除终态签名和过期草稿，保留待重播交易', async () => {
  const { pruneHistory } = await import('../../lib/db');
  await put(STORES.executions, execution({ status: 'finalized', signedPsbt: 'signed' }));
  await put(STORES.executions, execution({ planId: 'pending', status: 'unknown' }));
  await put(STORES.executions, execution({ planId: 'recent', status: 'finalized', updatedAt: Date.now() }));
  await put(STORES.plans, { ...plan('old', 1), expiresAt: 1 });
  await put(STORES.plans, plan('open'));
  await pruneHistory();
  const done = await get<Execution>(STORES.executions, 'e');
  expect(done?.raw).toBe('0x');
  expect(done?.signedPsbt).toBeUndefined();
  expect((await get<Execution>(STORES.executions, 'pending'))?.raw).toBe('0xab');
  expect((await get<Execution>(STORES.executions, 'recent'))?.raw).toBe('0xab');
  expect(await getAll(STORES.plans)).toMatchObject([{ planId: 'open' }]);
});

it.each(['create', 'import', 'changePassword'])('%s 最后一笔写入中断后不能留下部分新钱包', async op => {
  const { createWallet, importWallet, changePassword } = await import('../../background/wallet');
  const password = 'R!ver-Lantern-774';
  const old = op === 'changePassword' ? 'old-vault' : undefined;
  if (old) await kvSet(KV.vault, old);
  mocks.signer.mockImplementation(async m => m.op === 'addresses' ? { addresses: [B] } : { vault: 'new-vault', unlocked: true, sessionId: 'fixture-session' });
  const putRow = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    const request = putRow.call(this, value, key);
    if (key === (old ? KV.vault : KV.accounts)) request.onsuccess = () => this.transaction.abort();
    return request;
  });
  const task = op === 'create' ? createWallet(password) : old ? changePassword('old-password', password) : importWallet('test fixture', password);
  await expect(task).rejects.toThrow('KEYSTORE_WRITE_FAILED');
  expect(await kvGet(KV.vault)).toBe(old);
  expect(await kvGet(KV.backupConfirmed)).toBeUndefined();
  expect(await kvGet(KV.accounts)).toEqual([{ index: 0, address: A, label: 'A' }]);
  if (!old) expect(mocks.signer).toHaveBeenLastCalledWith({ op: 'lock' });
});

it('V3.1 retains inactive records and stable BTC, Hydoria and safe paths through ten JSON restores', async () => {
  const btc = { family: 'btc', path: 'bitcoin/0/p2tr/0', count: 20 };
  const hydoria = { id: 'hydoria:77', kind: 'testnet', evmChainId: 77, chainDomain: '11'.repeat(32), protocolDomain: '22'.repeat(32), nativeAsset: '33'.repeat(32) };
  const safe = { family: 'safe', chainId: 1, address: B, index: 4 };
  const quarantine = { recipients: [{ address: B, label: 'inactive' }], networks: [net], safeVaults: ['inactive'], tokens: [{ symbol: 'inactive' }] };
  await kvSet(KV.vault, 'test-vault');
  await kvSet(KV.recoveryArchive, Buffer.from(JSON.stringify({ ...quarantine, recoveryScope: 'wallet',
    gaps: [{ missing: 1 }], paths: [btc, safe, safe, { family: 'hydoria', ...hydoria }] })).toString('base64'));
  for (let i = 0; i < 10; i++) {
    await kvSet(KV.btcAddresses, { [btc.path]: Array(i === 0 ? 40 : 10).fill({}) });
    await kvSet(KV.hydoriaNetworks, [{ ...hydoria, name: 'Test', gateway: 'https://gateway.invalid' }]);
    const file = await exportBackup();
    const body = JSON.parse(Buffer.from(file.sealed, 'base64').toString());
    expect(body.paths).toEqual([{ ...btc, count: 40 }, safe, { family: 'hydoria', ...hydoria }]);
    expect(body.quarantine).toEqual(quarantine);
    expect(body.gaps).toEqual([{ missing: 1 }]);
    for (const s of Object.values(STORES)) await clear(s);
    await importBackup(JSON.stringify(file), 'pw');
    expect(await kvGet(KV.hydoriaSelected)).toBe(hydoria.id);
    expect(await getAll(STORES.recipients)).toEqual([]);
    expect(await kvGet(KV.tokens)).toEqual([]);
    expect(await kvGet('safeVaults')).toBeUndefined();
  }
  await kvSet(KV.hydoriaNetworks, [{ ...hydoria, chainDomain: 'different' }]);
  await expect(exportBackup()).rejects.toThrow('BACKUP_INTEGRITY');
});

it('V1 recovery stays keys-only through JSON export and restore', async () => {
  await importBackup(await backupV1(), 'pw');
  for (let i = 0; i < 2; i++) {
    const file = await exportBackup();
    expect(JSON.parse(Buffer.from(file.sealed, 'base64').toString()).recoveryScope).toBe('keys');
    for (const s of Object.values(STORES)) await clear(s);
    await importBackup(JSON.stringify(file), 'pw');
  }
});

it.each(['evm', 'btc'])('%s 广播回执晚于重置时，不得复活已删除交易', async chain => {
  const { submitExecution } = await import('../../background/executor');
  const { resetWallet } = await import('../../background/wallet');
  await kvSet(KV.vault, 'fixture');
  let finish!: () => void, started!: () => void;
  const sent = new Promise<void>(resolve => { started = resolve; });
  const response = new Promise<void>(resolve => { finish = resolve; });
  if (chain === 'btc') {
    await put(STORES.executions, execution({ chain, networkId: 'btc:bitcoin', status: 'signed' }));
    vi.stubGlobal('fetch', async () => { started(); await response; return new Response('0xcd'); });
  } else {
    await put(STORES.executions, execution({ status: 'signed' }));
    mocks.rpc.sendRawTransaction.mockImplementationOnce(async () => { started(); await response; return '0xcd'; });
  }
  const task = chain === 'btc' ? submitBtc('e') : submitExecution('e');
  await sent;
  await resetWallet();
  expect(await getAll(STORES.executions)).toEqual([]);
  finish();
  await task;
  expect(await getAll(STORES.executions)).toEqual([]);
  expect(await kvGet(KV.vault)).toBeUndefined();
});

it('Hydoria 旧回执不能重新插入已清除的交易', async () => {
  const a = { actionId: 'old', state: 'pending', frame: 'signed' } as HydoriaAction;
  await saveAction(a);
  await clear(STORES.kv);
  await saveAction(a, true);
  expect(await kvGet(KV.hydoriaActions)).toBeUndefined();
});

it('旧备份缺少授权时关闭外部同步，提示检查缺失的网络配置', async () => {
  const text = await backup({ settings: { theme: 'dark' } });
  const result = await importBackup(text, 'pw');
  expect((await getSettings()).safeServiceSync).toBe(false);
  expect(result.warnings.join(' ')).toContain('Hydoria');
});

it.each([true, false])('v3 恢复 Safe 同步偏好 %s、Bitcoin 端点与 Hydoria 选中网络', async enabled => {
  const networks = [41, 42].map(evmChainId => ({
    id: 'hydoria:' + evmChainId, name: 'Local', kind: 'local', gateway: 'https://gateway.invalid',
    evmChainId, chainDomain: '11'.repeat(32), nativeAsset: '22'.repeat(32), protocolDomain: '33'.repeat(32),
  }));
  await kvSet(KV.vault, 'fixture');
  await kvSet(KV.hydoriaNetworks, networks);
  await kvSet(KV.hydoriaSelected, networks[1]!.id);
  const btc = { network: 'signet', esploraUrl: 'https://btc.invalid/index' };
  await kvSet(KV.btcConfig, btc);
  const prefs = { language: 'en', theme: 'dark', safeServiceSync: enabled, aiNarrative: false } as const;
  await setSettings(prefs);
  const file = JSON.stringify(await exportBackup());
  for (const store of Object.values(STORES)) await clear(store);
  await importBackup(file, 'pw');
  expect(await getSettings()).toMatchObject(prefs);
  expect(await kvGet(KV.hydoriaNetworks)).toEqual(networks);
  expect(await kvGet(KV.hydoriaSelected)).toBe(networks[1]!.id);
  expect(await kvGet(KV.btcConfig)).toEqual(btc);
});

it('Bitcoin 切网保留旧版自定义地址，显式清空只重置当前网络', async () => {
  const { btcConfig, setBtcConfig, DEFAULT_ESPLORA } = await import('../../background/btc');
  const signet = { network: 'signet', esploraUrl: 'https://signet.invalid/private' };
  const testnet = { network: 'testnet', esploraUrl: 'https://testnet.invalid/private' };
  await kvSet(KV.btcConfig, signet);
  await setBtcConfig(testnet);
  expect(await setBtcConfig({ network: 'signet' })).toEqual(signet);
  expect(await btcConfig()).toEqual(signet);
  await setBtcConfig({ network: 'signet', esploraUrl: '' });
  expect(await setBtcConfig({ network: 'testnet' })).toEqual(testnet);
  expect(await setBtcConfig({ network: 'signet' })).toEqual({ network: 'signet', esploraUrl: DEFAULT_ESPLORA.signet });
});

it('普通备份只包含当前 Bitcoin 服务，不带出其他网络的私有节点', async () => {
  const { setBtcConfig } = await import('../../background/btc');
  await kvSet(KV.vault, 'fixture');
  await setBtcConfig({ network: 'signet', esploraUrl: 'https://signet.invalid/private' });
  await setBtcConfig({ network: 'bitcoin' });
  const file = await exportBackup();
  const body = Buffer.from(file.sealed, 'base64').toString();
  expect(body).not.toContain('signet.invalid');
  expect(JSON.parse(body).bitcoin.network).toBe('bitcoin');
});

it('手动广播解密期间切网，既不提交也不解除密封', async () => {
  const cfg = { network: 'signet', esploraUrl: 'https://index.invalid' };
  await kvSet(KV.btcConfig, cfg);
  const row = execution({ chain: 'btc', networkId: 'btc:signet', status: 'signed', hold: true, raw: '0x', sealedHold: 'sealed' });
  await put(STORES.executions, row);
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  mocks.signer.mockImplementationOnce(async m => {
    expect(m.op).toBe('open');
    await kvSet(KV.btcConfig, { ...cfg, network: 'bitcoin' });
    return { plaintext: Buffer.from('{"raw":"0xab","signedPsbt":"fixture"}').toString('base64') };
  });
  await expect(btcBroadcast('e')).rejects.toThrow('BTC_NETWORK_CHANGED');
  expect(fetcher).not.toHaveBeenCalled();
  expect(await get(STORES.executions, 'e')).toEqual(row);
});

async function v3Fixture(change: (body: any) => void) {
  await kvSet(KV.vault, 'fixture');
  const file = await exportBackup();
  // 此文件的 Worker 测试替身把 JSON 编成 base64，模拟已经过认证的旧版数据体。
  const body = JSON.parse(Buffer.from(file.sealed, 'base64').toString());
  change(body);
  file.sealed = Buffer.from(JSON.stringify(body)).toString('base64');
  for (const store of Object.values(STORES)) await clear(store);
  return JSON.stringify(file);
}

it('早期 v3 配置缺失时明确提示并关闭外部同步', async () => {
  const file = await v3Fixture(body => {
    delete body.settings.safeServiceSync;
    delete body.bitcoin;
    delete body.hydoria;
  });
  const { warnings } = await importBackup(file, 'pw');
  expect((await getSettings()).safeServiceSync).toBe(false);
  expect(warnings.join(' ')).toMatch(/外部同步|External sync/);
  expect(warnings.join(' ')).toContain('Hydoria');
});

it.each(['bitcoin', 'hydoria'])('v3 的 %s 网络配置无效时不写入半个钱包', async field => {
  const file = await v3Fixture(body => {
    body[field] = field === 'bitcoin'
      ? { network: 'signet', esploraUrl: 'file:///invalid' }
      : { networks: [], selected: 'hydoria:404' };
  });
  await expect(importBackup(file, 'pw')).rejects.toThrow();
  expect(await kvGet(KV.vault)).toBeUndefined();
  expect(await kvGet(KV.btcConfig)).toBeUndefined();
  expect(await kvGet(KV.hydoriaNetworks)).toBeUndefined();
  expect(mocks.signer).toHaveBeenLastCalledWith({ op: 'lock' });
});

it('旧回执不能回滚已完成的交易或覆盖新交易', async () => {
  const { saveExecution } = await import('../../background/execution-store');
  const stale = execution({ status: 'submitted' });
  for (const current of [execution({ status: 'finalized' }), execution({ txHash: '0x1234' })]) {
    await put(STORES.executions, current);
    expect(await saveExecution(stale, { status: 'unknown' })).toBe(false);
    expect(await get(STORES.executions, 'e')).toEqual(current);
  }
});

it('重置与签名交错时，签名写入和批准记录在重置前完成并一起清除', async () => {
  const { resetWallet } = await import('../../background/wallet');
  await kvSet(KV.vault, 'fixture');
  await put(STORES.plans, plan('signing'));
  let started!: () => void, release!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  const pause = new Promise<void>(resolve => { release = resolve; });
  mocks.signer.mockImplementationOnce(async () => {
    started();
    await pause;
    return { raw: JSON.stringify({ from: A, nonce: 0, txHash: '0xcd' }) };
  });
  const signing = approve('signing', 'signing', { kind: 'password', password: 'fixture' });
  await ready;
  const reset = resetWallet();
  release();
  await Promise.all([expect(signing).rejects.toThrow('WALLET_CHANGED'), reset]);
  expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  expect(await getAll(STORES.executions)).toEqual([]);
  expect(await getAll(STORES.plans)).toEqual([]);
  expect(await kvGet(KV.vault)).toBeUndefined();
});

function ownerList(...addresses: string[]) {
  return wordHex(32) + wordHex(addresses.length).slice(2) + addresses.map(a => a.slice(2).padStart(64, '0')).join('');
}

it('同成员导入同步新门限，保留本机成员身份', async () => {
  const { importProposal } = await import('../../background/safe');
  const network = { ...net, id: 'eip155:31337', chainId: 31337 };
  const vault = { address: A, chainId: network.chainId, networkId: network.id, threshold: 1, members: [{ adapter: A, ownerIndex: 5 }, { adapter: B }] };
  await kvSet(KV.networks, [network]);
  await kvSet('safeVaults', [vault]);
  mocks.rpc.getChainId.mockResolvedValue(31337);
  mocks.rpc.ethCall.mockResolvedValueOnce(ownerList(B, A)).mockResolvedValueOnce(wordHex(2));
  await importProposal(JSON.stringify({ type: 'pqw-safe-tx', v: 1, chainId: 31337, vault, tx: null, signatures: [] }));
  expect(await kvGet('safeVaults')).toEqual([{ ...vault, threshold: 2 }]);
});

it.each(['threshold', 'latest', 'owners'])('执行前重新核对 Safe %s，拒绝旧授权', async fault => {
  const { executeProposal } = await import('../../background/safe');
  const vault = { address: A, chainId: 1, networkId: net.id, threshold: 1, members: [{ adapter: A }, { adapter: B }] };
  await kvSet('safeVaults', [vault]);
  await kvSet('safeProposals', [{ id: 'p', vault: A, chainId: 1, status: 'collecting', signatures: [{}], tx: { nonce: '0' } }]);
  mocks.rpc.ethCall.mockResolvedValueOnce(fault === 'owners' ? ownerList(A) : ownerList(A, B))
    .mockResolvedValueOnce(wordHex(fault === 'threshold' ? 2 : 1))
    .mockResolvedValueOnce(ownerList(A, B)).mockResolvedValueOnce(wordHex(2)).mockResolvedValueOnce(wordHex(0));
  await expect(executeProposal('p', 0)).rejects.toThrow(fault === 'threshold' ? 'NOT_ENOUGH_SIGNATURES' : 'OWNERS_MISMATCH');
  expect(await kvGet('safeVaults')).toEqual([{ ...vault, threshold: fault === 'threshold' ? 2 : 1 }]);
  expect(await getAll(STORES.plans)).toEqual([]);
});

it('生成付款计划后门限升高，签名前再次校验并阻止旧签名集', async () => {
  const { validateSafePayment } = await import('../../background/safe');
  const vault = { address: A, chainId: 1, networkId: net.id, threshold: 1, members: [{ adapter: A }, { adapter: B }] };
  await kvSet('safeVaults', [vault]);
  await kvSet('safeProposals', [{ id: '0xaa', vault: A, chainId: 1, status: 'collecting', signatures: [{}], tx: { nonce: '0' } }]);
  mocks.rpc.ethCall.mockResolvedValueOnce(ownerList(A, B)).mockResolvedValueOnce(wordHex(2));
  await expect(validateSafePayment('0xaa', A, 1, '0x')).rejects.toThrow('NOT_ENOUGH_SIGNATURES');
  expect(await kvGet('safeVaults')).toEqual([{ ...vault, threshold: 2 }]);
});

it('历史读取失败后下一轮切换节点重建快照，回执能力独立且冷却可过期', async () => {
  const { confirmedVaultIdentity } = await import('../../background/safe');
  const { chainSnapshot, snapshotRead } = await import('../../background/finality');
  const network = { ...net, rpcUrls: ['https://limited.test', 'https://archive.test'] };
  mocks.rpc.ethCall.mockRejectedValueOnce(new Error('NO_HISTORY')).mockResolvedValueOnce(wordHex(1))
    .mockResolvedValueOnce(ownerList(A)).mockResolvedValueOnce(wordHex(1));
  await expect(confirmedVaultIdentity(network, A)).rejects.toThrow('NO_HISTORY');
  expect((await confirmedVaultIdentity(network, A)).snapshot.net.rpcUrls).toEqual([network.rpcUrls[1]]);
  expect(mocks.rpc.ethCall.mock.calls.map(([n]) => n.rpcUrls[0])).toEqual([network.rpcUrls[0], network.rpcUrls[0], network.rpcUrls[1], network.rpcUrls[1]]);
  const receipt = await chainSnapshot(network, 'receipt');
  expect(receipt.net.rpcUrls).toEqual([network.rpcUrls[0]]);
  await expect(snapshotRead(receipt, async () => { throw new Error('NO_RECEIPT'); })).rejects.toThrow('NO_RECEIPT');
  expect((await chainSnapshot(network, 'receipt')).net.rpcUrls).toEqual([network.rpcUrls[1]]);
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
  try {
    expect((await chainSnapshot(network)).net.rpcUrls).toEqual([network.rpcUrls[0]]);
  } finally { now.mockRestore(); }
});

it('清理 30 天前的原文后仍可识别仿冒地址，付款证据不能跨交易复用', async () => {
  const { pruneHistory } = await import('../../lib/db');
  const { paymentHistory } = await import('../../background/business-outcome');
  const { assessAddress } = await import('../../lib/address-safety');
  const raw = `0x02e0018080808094${B.slice(2)}0180c0800101` as const;
  await put(STORES.executions, execution({ raw, counterparty: B, status: 'finalized', updatedAt: 1 }));
  const warnings = async () => assessAddress(B.slice(0, 10) + 'ff' + B.slice(12), {
    ownAccounts: [A], recipients: [], history: paymentHistory(await getAll(STORES.executions), 1, A),
  }, '收款人').map(f => f.code);
  expect(await warnings()).toContain('ADDRESS_LOOKALIKE');
  await pruneHistory();
  const e = (await get<Execution>(STORES.executions, 'e'))!;
  expect(e.raw).toBe('0x');
  expect(e.paymentEvidence).toEqual({ asset: 'native', chainId: 1, txHash: '0xcd', payer: A, recipient: B });
  expect(await warnings()).toContain('ADDRESS_LOOKALIKE');
  expect(paymentHistory([{ ...e, txHash: '0x01' }, { ...e, finalityCheck: 'conflict' }, { ...e, status: 'failed' }], 1, A)).toEqual([]);
});

it('旧版清理过原文后仅从摘要匹配的已批准计划恢复收款人', async () => {
  const { pruneHistory } = await import('../../lib/db');
  const { paymentHistory } = await import('../../background/business-outcome');
  const unsignedTx = `0x02dd018080808094${B.slice(2)}0180c0` as const;
  for (const planId of ['match', 'wrong', 'rejected']) {
    await put(STORES.plans, { ...plan(planId), unsignedTx, digest: planId === 'wrong' ? '0xff' : '0x01',
      status: planId === 'rejected' ? 'rejected' : 'approved' });
    await put(STORES.executions, execution({ planId, raw: '0x', counterparty: B, status: 'finalized' }));
  }
  await pruneHistory();
  expect(paymentHistory(await getAll(STORES.executions), 1, A)).toEqual([B]);
  expect((await get<Execution>(STORES.executions, 'match'))?.paymentEvidence?.recipient).toBe(B);
});

it.each(['empty', 'truncated', 'duplicate', 'threshold'])('历史调用 %s 也会冷却节点并切换完整快照', async fault => {
  const { confirmedVaultIdentity } = await import('../../background/safe');
  const rpcUrls = [`https://${fault}.test`, 'https://good.test'];
  const network = { ...net, rpcUrls };
  mocks.rpc.ethCall.mockResolvedValueOnce(fault === 'empty' ? '0x' : fault === 'truncated' ? ownerList(A).slice(0, -2)
    : fault === 'duplicate' ? ownerList(A, A) : ownerList(A)).mockResolvedValueOnce(wordHex(2))
    .mockResolvedValueOnce(ownerList(A)).mockResolvedValueOnce(wordHex(1));
  await expect(confirmedVaultIdentity(network, A)).rejects.toThrow();
  expect((await confirmedVaultIdentity(network, A)).snapshot.net.rpcUrls).toEqual([rpcUrls[1]]);
  expect(mocks.rpc.ethCall.mock.calls.map(([n]) => n.rpcUrls[0])).toEqual([rpcUrls[0], rpcUrls[0], rpcUrls[1], rpcUrls[1]]);
});

it.each(['valid', 'short', 'invalid'])('SafeAuthorization 排除离任及重复签名并复验当前成员 %s', async mode => {
  const { validateSafePayment, safeList } = await import('../../background/safe');
  const C = '0x' + '33'.repeat(20), D = '0x' + '44'.repeat(20);
  const vault = { address: A, chainId: 1, networkId: net.id, threshold: 2, members: [A, B, C].map(adapter => ({ adapter })) };
  const signatures = (mode === 'short' ? [D, A, A] : [D, A, A, B]).map(owner => ({ owner, signature: '0xab' }));
  await kvSet('safeVaults', [vault]);
  await kvSet('safeProposals', [{ id: '0xaa', vault: A, chainId: 1, status: 'collecting', tx: { nonce: '1' }, signatures }]);
  expect((await safeList()).proposals[0]!.signers).toEqual(mode === 'short' ? [A] : [A, B]);
  const magic = '0x1626ba7e' + '0'.repeat(56);
  mocks.rpc.ethCall.mockResolvedValueOnce(ownerList(A, B, C)).mockResolvedValueOnce(wordHex(2))
    .mockResolvedValueOnce(ownerList(A, B, C)).mockResolvedValueOnce(wordHex(2)).mockResolvedValueOnce(wordHex(1))
    .mockResolvedValueOnce(magic).mockResolvedValueOnce(mode === 'invalid' ? wordHex(0) : magic)
    .mockResolvedValueOnce(ownerList(A, B, C)).mockResolvedValueOnce(wordHex(2)).mockResolvedValueOnce(wordHex(1));
  const validation = validateSafePayment('0xaa', A, 1, '0x');
  if (mode === 'valid') {
    await validation;
    expect(mocks.encodeSignatures).toHaveBeenCalledWith(JSON.stringify([signatures[1], signatures[3]]));
    expect(mocks.rpc.ethCall.mock.calls.slice(5, 7).map(([, tx, tag]) => [tx.to, tag])).toEqual([[A, '0x8'], [B, '0x8']]);
  } else {
    await expect(validation).rejects.toThrow(mode === 'short' ? 'NOT_ENOUGH_SIGNATURES' : 'SIGNATURE_INVALID');
    expect(mocks.encodeSignatures).not.toHaveBeenCalled();
  }
});

it('分链复核窗口达到后停止常规复核', async () => {
  const { finalityPolicy } = await import('../../background/finality');
  expect(finalityPolicy(56).reviewDepth).toBeGreaterThan(finalityPolicy(1).reviewDepth);
  await put(STORES.executions, execution({ status: 'finalized', blockNumber: 8, blockHash: blockHash(8n) }));
  mocks.rpc.blockNumber.mockResolvedValue(20n);
  await pollExecutions();
  expect(await get(STORES.executions, 'e')).toMatchObject({ finalityCheck: 'checked' });
  mocks.rpc.blockNumber.mockClear();
  await pollExecutions();
  expect(mocks.rpc.blockNumber).not.toHaveBeenCalled();
});

it('付款历史只包含本链本账户已确认付款和 Safe 实际收款人', async () => {
  const { paymentHistory, reconcileOutcome } = await import('../../background/business-outcome');
  const vault = '0x' + '44'.repeat(20);
  const native = execution({ status: 'finalized', counterparty: B });
  const ex = { ...native, counterparty: vault, safeProposalId: '0x99' as const, blockNumber: 8, blockHash: blockHash(8n) };
  const proposal = { id: ex.safeProposalId, chainId: 1, execPlanId: ex.planId, execTxHash: ex.txHash, vault,
    execBlockNumber: 8, execBlockHash: ex.blockHash, status: 'executed', tx: { operation: 0, to: B, value: '1', data: '0x' } } as SafeProposal;
  const payment = reconcileOutcome(ex, [proposal]);
  const token = reconcileOutcome(ex, [{ ...proposal, tx: { ...proposal.tx, to: vault, value: '0',
    data: `0xa9059cbb${B.slice(2).padStart(64, '0')}${wordHex(1).slice(2)}` } }]);
  expect(paymentHistory([payment, token], 1, A)).toEqual([]);
  expect(paymentHistory([payment, token], 1, vault)).toEqual([B]); // 缺少 Transfer 事件
  expect(JSON.stringify(summarizeExecution(payment))).not.toContain(B);
  expect(summarizeExecution(payment).counterparty).toBe('0x2222…2222');
  expect(paymentHistory([ex, { ...native, chainId: 56 }, { ...native, from: vault }, { ...native, status: 'included' },
    reconcileOutcome(ex, [{ ...proposal, status: 'failed' }]), reconcileOutcome(ex, [{ ...proposal, unverified: true }]),
    reconcileOutcome(ex, [{ ...proposal, tx: { ...proposal.tx, operation: 1 } }]),
    reconcileOutcome(ex, [{ ...proposal, tx: { ...proposal.tx, value: '0' } }])], 1, vault)).toEqual([]);
});

describe('终态冲突与付款证据', () => {
  const orphan = execution({ status: 'finalized', blockNumber: 8, blockHash: blockHash(99n), txHash: '0xbb' });

  it('冲突保留 nonce，旧计划无法批准，签名完成后入库也重新检查', async () => {
    const { finishPlan } = await import('../../background/plan-state');
    const { submitExecution } = await import('../../background/executor');
    const old = plan('old');
    await put(STORES.plans, old);
    await put(STORES.executions, orphan);
    await pollExecutions();
    expect(await get(STORES.executions, 'e')).toMatchObject({ finalityCheck: 'conflict' });
    const fresh = await proposeTx({ networkId: net.id, accountIndex: 0, to: B, value: 1n, data: '0x', source });
    expect(JSON.parse((await get<TxPlan>(STORES.plans, fresh.planId))!.unsignedTx).nonce).toBe(1);
    await expect(approve(old.planId, old.digest, { kind: 'password', password: 'test-password' })).rejects.toThrow('NONCE_CONFLICT');
    const race = plan('race');
    await put(STORES.plans, race);
    await expect(finishPlan(race, 'approved', { execution: execution({ planId: race.planId, digest: race.digest, status: 'signed' }) }))
      .rejects.toThrow('NONCE_CONFLICT');
    expect(await get(STORES.plans, 'race')).toMatchObject({ status: 'awaiting' });
    expect(await get(STORES.executions, 'race')).toBeUndefined();
    await submitExecution('e');
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it.each(['proved', 'disagree', 'otherHash', 'same', 'missing'])('重组替换只读复核 %s', async fault => {
    const rpcUrls = [`https://first-${fault}.test`, `https://second-${fault}.test`];
    await kvSet(KV.networks, [{ ...net, rpcUrls }]);
    await put(STORES.executions, orphan);
    mocks.rpc.getLatestNonce.mockImplementation(async n => fault === 'disagree' && n.rpcUrls[0] === rpcUrls[1] ? 0n : 1n);
    const replacement = blockHash(77n);
    mocks.rpc.transactionInBlock.mockResolvedValue({ height: 7n, blockHash: blockHash(7n), txHash: fault === 'otherHash' ? blockHash(88n) : replacement });
    if (fault === 'missing') mocks.rpc.transactionAtNonce.mockRejectedValue(new Error('NO_INDEX'));
    else mocks.rpc.transactionAtNonce.mockResolvedValue({ height: 7n, blockHash: blockHash(7n), txHash: fault === 'same' ? orphan.txHash : replacement });
    await pollExecutions();
    const row = await get<Execution>(STORES.executions, 'e');
    if (fault === 'proved') {
      expect(row).toMatchObject({ status: 'dropped', replacementHash: replacement });
      expect(row?.blockHash).toBeUndefined();
    } else expect(row?.finalityCheck).toBe('conflict');
    expect(mocks.rpc.getLatestNonce).toHaveBeenCalledTimes(2);
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('通过历史 nonce 二分定位实际替换交易，拒绝错误发送方', async () => {
    const { transactionAtNonce } = await vi.importActual<typeof import('../../lib/rpc')>('../../lib/rpc');
    let from = A;
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      const { method, params } = JSON.parse(init.body);
      const result = method === 'eth_getTransactionCount' ? (BigInt(params[1]) >= 6n ? '0x1' : '0x0')
        : { number: params[0], hash: blockHash(6n), transactions: [{ from, nonce: '0x0', hash: blockHash(88n) }] };
      return { ok: true, json: async () => ({ result }) };
    }));
    expect(await transactionAtNonce(net, A, 0n, 12n)).toEqual({ height: 6n, txHash: blockHash(88n), blockHash: blockHash(6n) });
    from = B;
    await expect(transactionAtNonce(net, A, 0n, 12n)).rejects.toThrow('UNVERIFIED_REPLACEMENT');
  });

  it('确认高度不足时立即换节点，长期停滞也换节点', async () => {
    const { chainSnapshot } = await import('../../background/finality');
    const rpcUrls = ['https://behind.test', 'https://current.test'];
    await kvSet(KV.networks, [{ ...net, rpcUrls }]);
    await put(STORES.executions, { ...orphan, blockHash: blockHash(8n) });
    mocks.rpc.blockNumber.mockImplementation(async n => n.rpcUrls[0] === rpcUrls[0] ? 9n : 50n);
    await pollExecutions();
    expect(await get(STORES.executions, 'e')).toMatchObject({ finalityCheck: 'checked' });
    const network = { ...net, rpcUrls };
    expect((await chainSnapshot(network)).head).toBe(50n);
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
    try { expect((await chainSnapshot(network)).head).toBe(50n); }
    finally { now.mockRestore(); }
  });

  it('冲突交易反复轮询不延长原文保留期，清理后仍可对账', async () => {
    const { pruneHistory } = await import('../../lib/db');
    await put(STORES.executions, { ...orphan, updatedAt: 1 });
    await pollExecutions();
    await pruneHistory();
    expect(await get(STORES.executions, 'e')).toMatchObject({ raw: '0x', finalityCheck: 'conflict' });
    mocks.rpc.getReceipt.mockResolvedValue({ transactionHash: orphan.txHash, blockNumber: '0x8', blockHash: blockHash(8n), status: '0x1' });
    await pollExecutions();
    expect(await get(STORES.executions, 'e')).toMatchObject({ raw: '0x', status: 'finalized', blockHash: blockHash(8n) });
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it.each(['threshold', 'owner', 'nonce'])('验签期间改变 %s，最终授权快照阻止签名', async fault => {
    const { validateSafePayment } = await import('../../background/safe');
    await kvSet('safeVaults', [{ address: A, chainId: 1, networkId: net.id, threshold: 1, members: [{ adapter: A }, { adapter: B }] }]);
    await kvSet('safeProposals', [{ id: '0xaa', vault: A, chainId: 1, status: 'collecting', tx: { nonce: '0' }, signatures: [{ owner: A, signature: '0xab' }] }]);
    mocks.rpc.ethCall.mockResolvedValueOnce(ownerList(A, B)).mockResolvedValueOnce(wordHex(1))
      .mockResolvedValueOnce(ownerList(A, B)).mockResolvedValueOnce(wordHex(1)).mockResolvedValueOnce(wordHex(0))
      .mockImplementationOnce(async () => { mocks.rpc.blockNumber.mockResolvedValue(11n); return '0x1626ba7e' + '0'.repeat(56); })
      .mockResolvedValueOnce(fault === 'owner' ? ownerList(A) : ownerList(A, B))
      .mockResolvedValueOnce(wordHex(fault === 'threshold' ? 2 : 1)).mockResolvedValueOnce(wordHex(fault === 'nonce' ? 1 : 0));
    await expect(validateSafePayment('0xaa', A, 1, '0x')).rejects.toThrow(fault === 'nonce' ? 'SAFE_NONCE_MISMATCH' : 'OWNERS_MISMATCH');
    expect(mocks.rpc.ethCall.mock.calls.slice(-3).map(([, , tag]) => tag)).toEqual(['0xb', '0xb', '0xb']);
    expect(mocks.encodeSignatures).not.toHaveBeenCalled();
  });
});

describe('保险箱回执与钱包生命周期', () => {
  const id = '0x' + '33'.repeat(32);
  const success = '0x442e715f626346e8c54381002da614f62bee8d27386535b2521ec8540898556e';
  const failure = '0x23428b18acfb3ea64b08dc0c1d296ea9c09702c09083ca5272e64d115b687d23';
  const v = { address: A, chainId: 1 } as Vault;
  const proposal = { id, vault: A, chainId: 1, tx: { nonce: '0' }, signatures: [{ owner: B, signature: '0xab' }], status: 'executing', execPlanId: 'e', execTxHash: '0xcd' };
  const log = { address: A, topics: [success, id], data: '0x' + '0'.repeat(64) };
  const receipt = { transactionHash: '0xcd', blockNumber: '0x8', blockHash: blockHash(8n), status: '0x1', logs: [log] };
  const read = async () => (await kvGet<SafeProposal[]>('safeProposals'))![0]!;
  const outer = execution({ status: 'finalized', counterparty: A, blockNumber: 8, blockHash: blockHash(8n), safeProposalId: id as `0x${string}` });
  beforeEach(async () => {
    await put(STORES.executions, outer);
    await put(STORES.executions, { ...outer, planId: 'second', safeProposalId: '0x55', txHash: '0xef' });
    mocks.rpc.ethCall.mockResolvedValue(wordHex(1));
    await kvSet('safeProposals', [proposal]);
  });

  it('旧执行已失效时，用核验后的成功回执替换旧指针并持久化', async () => {
    await kvSet('safeProposals', [{ ...proposal, status: 'executed', execBlockNumber: 8, execBlockHash: outer.blockHash }]);
    await put(STORES.executions, { ...outer, status: 'failed', blockHash: blockHash(7n) });
    await put(STORES.executions, { ...outer, planId: 'second', txHash: '0xef' });
    mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, transactionHash: '0xef' });
    await refreshProposals(v, net, 1n);
    expect(await read()).toMatchObject({ status: 'executed', execPlanId: 'second', execTxHash: '0xef', execBlockHash: outer.blockHash });
    await refreshProposals(v, net, 1n);
    expect(mocks.rpc.getReceipt).toHaveBeenCalledTimes(1);
  });

  it('已移除、错链上位置、成功失败并存的日志均不能确认 Safe 结果', async () => {
    const failed = { ...log, topics: [failure, id] };
    for (const logs of [[{ ...log, removed: true }], [{ ...log, transactionHash: '0xff' }],
      [{ ...log, blockHash: blockHash(7n) }], [{ ...log, blockNumber: '0x7' }], [log, failed], [failed, log]]) {
      await kvSet('safeProposals', [proposal]);
      mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, logs });
      await refreshProposals(v, net, 1n);
      expect(await read()).toMatchObject({ status: 'executing', unverified: true });
    }
  });

  it('ERC20 付款证明要求 Transfer 属于同一回执且未被移除', async () => {
    const { safePayment } = await import('../../lib/payment-evidence');
    const token = '0x' + '33'.repeat(20);
    const topic = (a: string) => '0x' + a.slice(2).padStart(64, '0');
    const tx = { nonce: '0', value: '0', operation: 0, to: token, data: '0xa9059cbb' + topic(B).slice(2) + wordHex(2).slice(2) };
    const transfer = { address: token, topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', topic(A), topic(B)], data: wordHex(2) };
    const payment = (patch: object) => safePayment({ ...proposal, tx, execBlockHash: outer.blockHash } as SafeProposal,
      { ...receipt, transactionIndex: '0x1', logs: [{ ...transfer, ...patch }] } as any);
    expect(payment({ removed: false })).toMatchObject({ version: 2, recipient: B });
    for (const fault of [{ removed: true }, { transactionHash: '0xff' }, { blockHash: blockHash(1n) },
      { blockNumber: '0x7' }, { transactionIndex: '0x0' }]) expect(payment(fault)).toBeUndefined();
  });

  it('Safe 旧付款记录只有再次核实成功事件及 Transfer 才能升级', async () => {
    const { safePayment } = await import('../../lib/payment-evidence');
    const token = '0x' + '33'.repeat(20);
    const topic = (a: string) => '0x' + a.slice(2).padStart(64, '0');
    const tx = { nonce: '0', value: '0', operation: 0, to: token, data: '0xa9059cbb' + topic(B).slice(2) + wordHex(2).slice(2) };
    const transfer = { address: token, topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', topic(A), topic(B)], data: wordHex(2) };
    const old = { asset: 'erc20', payer: A, recipient: B, chainId: 1, txHash: outer.txHash, token, amount: '2', blockHash: outer.blockHash };
    await kvSet('safeProposals', [{ ...proposal, tx, status: 'executed', execBlockNumber: 8, execBlockHash: outer.blockHash, execPayment: old }]);
    expect(safePayment(await read())).toBeUndefined();
    mocks.rpc.getReceipt.mockResolvedValueOnce({ ...receipt, logs: [transfer] }).mockResolvedValueOnce({ ...receipt, logs: [log, transfer] });
    await refreshProposals(v, net, 1n);
    expect(safePayment(await read())).toBeUndefined();
    await refreshProposals(v, net, 1n);
    expect(safePayment(await read())).toMatchObject({ version: 2, recipient: B, token });
  });

  it.each(['collecting', 'failed', 'retry'])('外层回滚后重组成功，从独立执行记录恢复 %s', async mode => {
    const { history } = await import('../../background/executor');
    const { resumeSafeExecutions } = await import('../../background/safe');
    await kvSet('safeVaults', [{ ...v, networkId: net.id }]);
    await put(STORES.executions, { ...outer, status: 'failed' });
    mocks.rpc.ethCall.mockResolvedValue(wordHex(0));
    mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, status: '0x0', logs: [] });
    await refreshProposals(v, net, 0n);
    const reset = await read();
    expect(reset.status).toBe('collecting');
    if (mode === 'failed') await kvSet('safeProposals', [{ ...reset, status: 'failed' }]);
    if (mode === 'retry') {
      await kvSet('safeProposals', [{ ...reset, status: 'executing', execPlanId: 'retry', execTxHash: '0xff' }]);
      await put(STORES.executions, { ...outer, planId: 'retry', status: 'failed', txHash: '0xff' });
    }
    const hash = blockHash(11n);
    mocks.rpc.blockHeader.mockImplementation(async (_, number) => ({ number, hash }));
    mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, blockHash: hash });
    mocks.rpc.ethCall.mockResolvedValue(wordHex(1));
    await pollExecutions();
    await resumeSafeExecutions();
    expect(await read()).toMatchObject({ status: 'executed', execPlanId: 'e', execTxHash: '0xcd', execBlockHash: hash });
    expect((await history()).find(e => e.planId === 'e')?.business?.businessStatus).toBe('executed');
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it.each(['valid', 'absent', 'contract', 'payer', 'recipient', 'amount'])('Safe ERC-20 付款事件 %s', async fault => {
    const { history } = await import('../../background/executor');
    const { paymentHistory } = await import('../../background/business-outcome');
    const token = '0x' + '44'.repeat(20);
    const topic = (a: string) => '0x' + a.slice(2).padStart(64, '0');
    const tx = { nonce: '0', operation: 0, value: '0', to: token, data: '0xa9059cbb' + topic(B).slice(2) + wordHex(1).slice(2) };
    const event = { address: fault === 'contract' ? A : token, data: wordHex(fault === 'amount' ? 2 : 1),
      topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
        topic(fault === 'payer' ? B : A), topic(fault === 'recipient' ? A : B)] };
    await kvSet('safeProposals', [{ ...proposal, tx }]);
    mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, logs: fault === 'absent' ? [log] : [log, event] });
    await refreshProposals(v, net, 1n);
    expect((await read()).status).toBe('executed');
    expect(paymentHistory(await history(), 1, A)).toEqual(fault === 'valid' ? [B] : []);
  });

  it.each(['executing', 'executed'])('终态重组后先隔离再对账，%s 全程不得重播', async status => {
    const { history } = await import('../../background/executor');
    const { safeList } = await import('../../background/safe');
    const old = blockHash(99n);
    await put(STORES.executions, { ...outer, blockHash: old });
    await kvSet('safeProposals', [{ ...proposal, status, execBlockNumber: 8, execBlockHash: old }]);
    await pollExecutions();
    expect(await get(STORES.executions, 'e')).toMatchObject({ finalityCheck: 'conflict' });
    expect((await history()).find(e => e.planId === 'e')?.status).toBe('unknown');
    expect((await safeList()).proposals[0]).toMatchObject({ status: 'executing', unverified: true });
    mocks.rpc.getReceipt.mockResolvedValue(receipt);
    await pollExecutions();
    await refreshProposals(v, net, 1n);
    expect(await read()).toMatchObject({ status: 'executed', execBlockHash: receipt.blockHash });
    expect((await history()).find(e => e.planId === 'e')?.business?.businessStatus).toBe('executed');
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('复核窗口结束后 Safe 发现区块冲突，重新安排只读复核', async () => {
    await put(STORES.executions, { ...outer, finalityCheck: 'checked', blockHash: blockHash(99n) });
    mocks.rpc.getReceipt.mockResolvedValue(receipt);
    await refreshProposals(v, net, 1n);
    expect(await get(STORES.executions, 'e')).toMatchObject({ finalityCheck: 'conflict' });
    await pollExecutions();
    await refreshProposals(v, net, 1n);
    expect(await read()).toMatchObject({ status: 'executed', execBlockHash: receipt.blockHash });
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('旧版成功记录遇到失败事件，列表与历史一起改为失败', async () => {
    const { history } = await import('../../background/executor');
    const { safeList } = await import('../../background/safe');
    await kvSet('safeProposals', [{ ...proposal, status: 'executed' }]);
    expect((await safeList()).proposals[0]).toMatchObject({ status: 'executing', unverified: true });
    mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, logs: [{ ...log, topics: [failure, id] }] });
    await refreshProposals(v, net, 1n);
    expect((await safeList()).proposals[0]).toMatchObject({ status: 'failed', execBlockHash: receipt.blockHash });
    expect((await history()).find(e => e.planId === 'e')?.status).toBe('failed');
    expect((await get<Execution>(STORES.executions, 'e'))!.status).toBe('finalized');
  });

  it.each(['hash', 'height', 'pending'])('外层证据 %s 与主链事件不一致时不换成员，恢复后再核对', async fault => {
    const current = { ...v, members: [{ adapter: A }] };
    await kvSet('safeVaults', [current]);
    await kvSet('safeProposals', [{ ...proposal, swap: { old: A, member: { adapter: B } } }]);
    await put(STORES.executions, { ...outer, blockNumber: fault === 'height' ? 7 : 8,
      blockHash: fault === 'hash' ? blockHash(7n) : outer.blockHash, status: fault === 'pending' ? 'included' : 'finalized' });
    mocks.rpc.getReceipt.mockResolvedValue(receipt);
    await refreshProposals(v, net, 1n);
    expect(await read()).toMatchObject({ status: 'executing', unverified: true });
    expect(await kvGet('safeVaults')).toEqual([current]);
    await put(STORES.executions, outer);
    mocks.rpc.ethCall.mockResolvedValueOnce(wordHex(1)).mockResolvedValueOnce(ownerList(B));
    await refreshProposals({ ...v }, net, 1n);
    expect(await read()).toMatchObject({ status: 'executed', execBlockNumber: 8, execBlockHash: receipt.blockHash });
  });

  it('旧终态缺少区块证据时历史先待核验，再按真实事件补证', async () => {
    const { history } = await import('../../background/executor');
    await kvSet('safeProposals', [{ ...proposal, status: 'executed' }]);
    expect((await history()).find(e => e.planId === 'e')?.status).toBe('unknown');
    mocks.rpc.getReceipt.mockResolvedValue(receipt);
    await refreshProposals(v, net, 1n);
    expect((await history()).find(e => e.planId === 'e')?.status).toBe('finalized');
    await put(STORES.executions, { ...outer, blockHash: blockHash(2n) });
    expect((await history()).find(e => e.planId === 'e')?.status).toBe('unknown');
  });

  it('先看到 B 到 C，下一轮才看到 A 到 B 时可逆推且保留本机 C 身份', async () => {
    const C = '0x' + '33'.repeat(20);
    const current = { ...v, members: [{ adapter: C, role: 'local', ownerIndex: 9 }] };
    const first = { ...proposal, swap: { old: A, member: { adapter: B } } };
    const last = { ...proposal, id: '0x55', tx: { nonce: '1' }, execPlanId: 'second', execTxHash: '0xef', swap: { old: B, member: { adapter: C } } };
    await kvSet('safeVaults', [current]);
    await kvSet('safeProposals', [last, first]);
    mocks.rpc.getReceipt.mockResolvedValueOnce({ ...receipt, transactionHash: last.execTxHash, logs: [{ ...log, topics: [success, last.id] }] })
      .mockResolvedValueOnce(null).mockResolvedValueOnce(receipt);
    for (const state of ['executing', 'executed']) {
      mocks.rpc.ethCall.mockResolvedValueOnce(wordHex(2)).mockResolvedValueOnce(ownerList(C));
      await refreshProposals({ ...v }, net, 2n);
      expect(await kvGet('safeProposals')).toMatchObject([{ status: 'executed' }, { status: state }]);
      expect(await kvGet('safeVaults')).toEqual([current]);
    }
  });

  it('Safe 换成员等待两块确认，浅层成功回执消失不改变成员', async () => {
    const vault = { ...v, members: [{ adapter: A }] };
    await kvSet('safeVaults', [vault]);
    await kvSet('safeProposals', [{ ...proposal, swap: { old: A, member: { adapter: B } } }]);
    mocks.rpc.ethCall.mockResolvedValue(wordHex(0));
    mocks.rpc.blockNumber.mockResolvedValue(9n);
    mocks.rpc.getReceipt.mockResolvedValueOnce(receipt);
    await refreshProposals(v, net, 1n);
    await refreshProposals(v, net, 0n);
    expect(await read()).toMatchObject({ status: 'executing', execTxHash: '0xcd' });
    expect(await kvGet('safeVaults')).toEqual([vault]);
    expect(mocks.rpc.ethCall).toHaveBeenCalledTimes(2);
    mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, status: '0x0', logs: [] });
    await refreshProposals(v, net, 0n);
    expect((await read()).status).toBe('executing');
    mocks.rpc.blockNumber.mockResolvedValue(10n);
    await put(STORES.executions, { ...outer, status: 'failed' });
    await refreshProposals(v, net, 0n);
    expect((await read()).status).toBe('collecting');
    expect(await kvGet('safeVaults')).toEqual([vault]);
  });

  it('Safe 离线期间连续轮换同一成员，逆序存储也按 nonce 整批对账且保留本地身份', async () => {
    const C = '0x' + '33'.repeat(20);
    const D = '0x' + '44'.repeat(20);
    const keep = { adapter: D, ownerIndex: 7, fingerprint: 'local' };
    const finalMember = { adapter: C, ownerIndex: 3, fingerprint: 'rotated' };
    const vault = { ...v, members: [{ adapter: A }, keep] };
    const first = { ...proposal, swap: { old: A, member: { adapter: B } } };
    const second = { ...proposal, id: '0x55', tx: { nonce: '1' }, execPlanId: 'second', execTxHash: '0xef', swap: { old: B, member: finalMember } };
    await kvSet('safeVaults', [vault]);
    await kvSet('safeProposals', [second, first]);
    const secondReceipt = { ...receipt, transactionHash: '0xef', logs: [{ ...log, topics: [success, second.id] }] };
    let missing = true;
    mocks.rpc.getReceipt.mockImplementation(async (_, hash) =>
      hash === first.execTxHash ? receipt : missing ? null : secondReceipt);
    const word = (x: string) => x.padStart(64, '0');
    const owners = '0x' + word('20') + word('2') + word(D.slice(2)) + word(C.slice(2));
    mocks.rpc.ethCall.mockResolvedValueOnce(wordHex(2)).mockResolvedValueOnce(owners)
      .mockResolvedValueOnce(wordHex(2)).mockResolvedValueOnce(owners);
    const view = { ...v };
    await expect(refreshProposals(view, net, 2n)).rejects.toThrow('SAFE_MEMBERS_STALE');
    expect(await kvGet('safeVaults')).toEqual([vault]);
    expect(await kvGet('safeProposals')).toMatchObject([{ status: 'executing' }, { status: 'executing' }]);
    missing = false;
    // 上次标记 unverified 会改变数组顺序。显式按倒序再次加载。
    await kvSet('safeProposals', [second, first]);
    await refreshProposals(view, net, 2n);
    expect(mocks.rpc.ethCall).toHaveBeenLastCalledWith(net, expect.any(Object), '0x8');
    expect(await kvGet('safeVaults')).toEqual([{ ...vault, members: [finalMember, keep] }]);
    expect(await kvGet('safeProposals')).toMatchObject([{ status: 'executed' }, { status: 'executed' }]);
    await refreshProposals(view, net, 2n);
    expect(mocks.rpc.getReceipt).toHaveBeenCalledTimes(4);
  });

  it('导入已同步末态后补齐历史提案，不覆盖本地角色和密钥关联', async () => {
    const C = '0x' + '33'.repeat(20);
    const current = { ...v, members: [{ adapter: C, role: 'local', ownerIndex: 9, fingerprint: 'known' }] };
    const first = { ...proposal, swap: { old: A, member: { adapter: B } } };
    const last = { ...proposal, id: '0x55', tx: { nonce: '1' }, execPlanId: 'second', execTxHash: '0xef', swap: { old: B, member: { adapter: C } } };
    await kvSet('safeVaults', [current]);
    await kvSet('safeProposals', [last, first]);
    mocks.rpc.getReceipt.mockResolvedValueOnce({ ...receipt, transactionHash: last.execTxHash, logs: [{ ...log, topics: [success, last.id] }] })
      .mockResolvedValueOnce(receipt);
    const owners = '0x' + [wordHex(32), wordHex(1), C].map(x => x.slice(2).padStart(64, '0')).join('');
    mocks.rpc.ethCall.mockResolvedValueOnce(wordHex(2)).mockResolvedValueOnce(owners);
    await refreshProposals({ ...v }, net, 2n);
    expect(await kvGet('safeVaults')).toEqual([current]);
    expect(await kvGet('safeProposals')).toMatchObject([{ status: 'executed' }, { status: 'executed' }]);
  });

  it('Safe 事件匹配但区块哈希不属于主链时保留待核验状态', async () => {
    mocks.rpc.getReceipt.mockResolvedValueOnce({ ...receipt, blockHash: blockHash(999n) });
    await refreshProposals(v, net, 1n);
    expect(await read()).toMatchObject({ status: 'executing', unverified: true });
  });

  it('其他设备的 nonce 变化只有在已确认区块也可见才终止收集', async () => {
    await kvSet('safeProposals', [{ ...proposal, execTxHash: undefined, status: 'collecting' }]);
    mocks.rpc.ethCall.mockResolvedValueOnce('0x' + '0'.repeat(64)).mockResolvedValueOnce('0x' + '1'.padStart(64, '0'));
    await refreshProposals(v, net, 1n);
    expect((await read()).status).toBe('collecting');
    await refreshProposals(v, net, 1n);
    expect((await read()).status).toBe('failed');
  });

  it.each(['offline', 'stale', 'abort'])('换成员遇到 %s 时保留执行状态，重试原子更新成员和提案', async fault => {
    const { resumeSafeExecutions } = await import('../../background/safe');
    const old = { ...v, networkId: net.id, members: [{ adapter: A }], label: 'latest' };
    const swap = { old: A, member: { adapter: B } };
    await kvSet('safeVaults', [old]);
    await kvSet('safeProposals', [{ ...proposal, swap }]);
    const word = (x: string) => x.padStart(64, '0');
    const owners = (account: string) => '0x' + word('20') + word('1') + word(account.slice(2));
    mocks.rpc.getReceipt.mockResolvedValue(receipt);
    mocks.rpc.ethCall.mockResolvedValueOnce('0x' + word('1'));
    if (fault === 'offline') mocks.rpc.ethCall.mockRejectedValueOnce(new Error('OFFLINE'));
    else mocks.rpc.ethCall.mockResolvedValueOnce(owners(fault === 'stale' ? A : B));
    const original = IDBObjectStore.prototype.put;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      const request = original.call(this, value, key);
      if (fault === 'abort' && key === 'safeProposals') request.onsuccess = () => this.transaction.abort();
      return request;
    });
    await resumeSafeExecutions();
    if (fault === 'abort') expect(spy).toHaveBeenCalledWith(expect.any(Array), 'safeVaults');
    spy.mockRestore();
    expect(await read()).toMatchObject({ status: 'executing', execTxHash: '0xcd' });
    expect(await kvGet('safeVaults')).toEqual([old]);
    mocks.rpc.ethCall.mockResolvedValueOnce('0x' + word('1')).mockResolvedValueOnce(owners(B));
    await resumeSafeExecutions();
    await resumeSafeExecutions();
    expect((await read()).status).toBe('executed');
    expect(await kvGet('safeVaults')).toEqual([{ ...old, members: [swap.member] }]);
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('重启恢复先保留断网执行，恢复联网按事件确认，不重新广播', async () => {
    const { resumeSafeExecutions } = await import('../../background/safe');
    await kvSet('safeVaults', [{ ...v, networkId: net.id }]);
    mocks.rpc.ethCall.mockRejectedValueOnce(new Error('OFFLINE')).mockResolvedValueOnce('0x' + '1'.padStart(64, '0'));
    mocks.rpc.getReceipt.mockResolvedValueOnce(receipt);
    await resumeSafeExecutions();
    expect((await read()).status).toBe('executing');
    await resumeSafeExecutions();
    expect((await read()).status).toBe('executed');
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('重置后旧回执不恢复提案和签名', async () => {
    const { resetWallet } = await import('../../background/wallet');
    await kvSet(KV.vault, 'fixture');
    mocks.rpc.getReceipt.mockImplementationOnce(async () => {
      await resetWallet();
      return { status: '0x0' };
    });
    await refreshProposals(v, net, 0n);
    expect(await kvGet('safeProposals')).toBeUndefined();
  });

  it('回执等待期间删除记录时禁止重新插入', async () => {
    mocks.rpc.getReceipt.mockImplementationOnce(async () => {
      await kvSet('safeProposals', []);
      return receipt;
    });
    await expect(refreshProposals(v, net, 1n)).rejects.toThrow('UNKNOWN_PROPOSAL');
    expect(await kvGet('safeProposals')).toEqual([]);
  });

  it.each([
    ['回执暂缺', null],
    ['外层交易不同', { ...receipt, transactionHash: '0xab' }],
    ['缺少事件', { ...receipt, logs: [] }],
    ['其他保险箱', { ...receipt, logs: [{ ...log, address: B }] }],
    ['其他提案', { ...receipt, logs: [{ ...log, topics: [success, '0x' + '44'.repeat(32)] }] }],
  ])('%s 时 nonce 推进不代表执行成功，后续按匹配回执确认', async (_, delayed) => {
    mocks.rpc.getReceipt.mockResolvedValueOnce(delayed).mockResolvedValueOnce(receipt);
    await refreshProposals(v, net, 1n);
    expect(await read()).toMatchObject({ status: 'executing', unverified: true, execTxHash: '0xcd' });
    await refreshProposals(v, net, 1n);
    expect((await read()).status).toBe('executed');
    expect((await read()).unverified).toBeUndefined();
  });

  it('RPC 异常后取得明确失败事件，外层成功也不算提案成功', async () => {
    mocks.rpc.getReceipt.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
      ...receipt, logs: [{ ...log, topics: [failure, id] }],
    });
    await refreshProposals(v, net, 1n);
    expect((await read()).unverified).toBe(true);
    await refreshProposals(v, net, 1n);
    expect((await read()).status).toBe('failed');
  });
});

it('AI 服务即使忽略取消，旧响应也不会继续调用工具或写入新钱包', async () => {
  const { resetWallet } = await import('../../background/wallet');
  await kvSet(KV.vault, 'old');
  await kvSet(KV.aiConfig, { provider: 'openai', baseUrl: 'https://ai.invalid', model: 'test' });
  const request = vi.fn(async (_url, init) => {
    await resetWallet();
    await kvSet(KV.vault, 'new');
    await kvSet(KV.accounts, [{ index: 0, address: B, label: 'B' }]);
    expect(init.signal.aborted).toBe(true);
    const message = { content: 'old response', tool_calls: [{ id: 'tc', type: 'function', function: { name: 'getBalances', arguments: '{}' } }] };
    return new Response(JSON.stringify({ choices: [{ message }] }));
  });
  vi.stubGlobal('fetch', request);
  await expect(chatSend(null, 'old question', { chain: 'evm', networkId: net.id, accountIndex: 0 })).rejects.toThrow('WALLET_CHANGED');
  expect(await kvGet(KV.vault)).toBe('new');
  expect(request).toHaveBeenCalledOnce();
  expect(mocks.rpc.getBalance).not.toHaveBeenCalled();
  expect(await getAll(STORES.conversations)).toEqual([]);
});

it('切换钱包立即取消尚未完成的交易确认', async () => {
  const { openConfirm } = await import('../../background/plans');
  const { done } = await openConfirm(plan('previous-wallet'), walletContext().born);
  bumpWalletEpoch();
  await expect(done).rejects.toThrow('WALLET_CHANGED');
});

it('钱包切换时失效的 DApp 弹窗不能再授权', async () => {
  const { handleDapp, answerConnect } = await import('../../background/dapp');
  const pending = handleDapp({ kind: 'dapp', topFrame: true, origin: 'https://site.invalid' }, 'eth_requestAccounts', []);
  await vi.waitFor(() => expect(chrome.windows.create).toHaveBeenCalled());
  const url = vi.mocked(chrome.windows.create).mock.calls[0]![0]!.url as string;
  const id = new URL(url, 'https://extension.invalid').searchParams.get('connect');
  expect(id).toBeTruthy();
  bumpWalletEpoch();
  await expect(pending).rejects.toMatchObject({ code: 4900 });
  await expect(answerConnect(id, true, 0)).rejects.toThrow('UNKNOWN_REQUEST');
});

describe('跨异步边界的 WalletContext', () => {
  it('读取 BTC 地址簿后切换钱包，不再派生或返回收款地址', async () => {
    mocks.status.mockImplementationOnce(async () => {
      bumpWalletEpoch();
      return { unlocked: true, sessionId: 'fixture-session' };
    });
    await expect(btcReceiveOffline()).rejects.toThrow('WALLET_CHANGED');
    expect(mocks.signer).not.toHaveBeenCalled();
    expect(await kvGet(KV.btcAddresses)).toBeUndefined();
  });

  it('等待 Safe nonce 时切换钱包，不为新付款人创建计划', async () => {
    const { executeProposal } = await import('../../background/safe');
    await kvSet('safeVaults', [{ address: A, chainId: 1, networkId: net.id, threshold: 1 }]);
    await kvSet('safeProposals', [{ id: 'p', vault: A, chainId: 1, status: 'collecting', signatures: [{}], tx: { nonce: '0' } }]);
    mocks.rpc.ethCall.mockImplementationOnce(async () => {
      bumpWalletEpoch();
      return '0x' + '0'.repeat(64);
    });
    await expect(executeProposal('p', 0)).rejects.toThrow('WALLET_CHANGED');
    expect(mocks.rpc.getPendingNonce).not.toHaveBeenCalled();
    expect(await getAll(STORES.plans)).toEqual([]);
  });

  it('旧报告不能读取新钱包的 AI 服务并发出请求', async () => {
    const { maybeNarrate } = await import('../../background/ai');
    const ctx = walletContext();
    bumpWalletEpoch();
    await setSettings({ aiNarrative: true });
    await kvSet(KV.aiConfig, { provider: 'openai', baseUrl: 'https://ai.invalid', model: 'test' });
    vi.stubGlobal('fetch', vi.fn());
    await expect(maybeNarrate({ feeWei: '1', balanceChanges: [], allowanceChanges: [] } as NonNullable<Execution['report']>, ctx)).rejects.toThrow('WALLET_CHANGED');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('BTC 轮询收到旧确认后不得启动新钱包余额扫描', async () => {
    const { pollBtc } = await import('../../background/btc');
    vi.stubGlobal('fetch', vi.fn(async () => {
      bumpWalletEpoch();
      return Response.json({ confirmed: true, block_height: 1 });
    }));
    await expect(pollBtc(execution({ chain: 'btc', networkId: 'btc:bitcoin' }))).rejects.toThrow('WALLET_CHANGED');
    expect(mocks.status).not.toHaveBeenCalled();
  });

  it('DApp 账户查询中切换钱包，不能沿用旧连接签名', async () => {
    const { handleDapp } = await import('../../background/dapp');
    const settings = await import('../../background/settings');
    const origin = 'https://site.invalid';
    await put(STORES.connections, { origin, accounts: [A], networkId: net.id });
    vi.spyOn(settings, 'accounts').mockImplementationOnce(async () => {
      bumpWalletEpoch();
      return [{ index: 0, address: A, label: 'A' }];
    });
    await expect(handleDapp({ origin, topFrame: true, kind: 'dapp' }, 'personal_sign', ['0xab', A])).rejects.toThrow('WALLET_CHANGED');
    expect(chrome.windows.create).not.toHaveBeenCalled();
  });

  it('等待计划落库期间切换钱包，不能重新绑定确认窗口', async () => {
    const { openConfirm } = await import('../../background/plans');
    const { born } = walletContext();
    bumpWalletEpoch();
    await expect(openConfirm(plan('old'), born)).rejects.toThrow('WALLET_CHANGED');
    expect(chrome.windows.create).not.toHaveBeenCalled();
  });
});

describe('签名宿主故障与认证器原子登记', () => {
  it('锁定无响应时关闭宿主并复核', async () => {
    const { lock } = await import('../../background/wallet');
    mocks.signer.mockReturnValueOnce(new Promise(() => {}));
    mocks.host.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const closeDocument = vi.fn(async () => {});
    vi.stubGlobal('chrome', { ...chrome, offscreen: { closeDocument } });
    const pending = lock();
    await vi.advanceTimersByTimeAsync(5001);
    await pending;
    expect(closeDocument).toHaveBeenCalledOnce();
    expect(mocks.host).toHaveBeenCalledTimes(2);
  });

  it('宿主仍存在，无法确认锁定时禁止清除密钥库', async () => {
    const { resetWallet } = await import('../../background/wallet');
    await kvSet(KV.vault, 'old');
    mocks.signer.mockRejectedValueOnce(new Error('CHANNEL_CLOSED'));
    mocks.host.mockResolvedValue(true);
    vi.stubGlobal('chrome', { ...chrome, offscreen: { closeDocument: vi.fn(async () => {}) } });
    await expect(resetWallet()).rejects.toThrow('LOCK_UNCONFIRMED');
    expect(await kvGet(KV.vault)).toBe('old');
  });

  const credential = { password: 'pw', credentialId: 'credential', spki: 'key' };
  it('认证器的第二次写入中断时回滚整笔事务并锁定会话', async () => {
    const { registerAuthenticator } = await import('../../background/wallet');
    await kvSet(KV.vault, 'old');
    mocks.signer.mockResolvedValueOnce({ authRecord: 'record' });
    const original = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      const request = original.call(this, value, key);
      if (key === KV.authenticatorCredentialId) request.onsuccess = () => this.transaction.abort();
      return request;
    });
    await expect(registerAuthenticator(credential, 'extension')).rejects.toThrow();
    expect(await kvGet(KV.authenticator)).toBeUndefined();
    expect(await kvGet(KV.authenticatorCredentialId)).toBeUndefined();
    expect(mocks.signer).toHaveBeenLastCalledWith({ op: 'lock' });
  });

  it('并发登记仅提交同一组认证记录与凭证 ID', async () => {
    const { registerAuthenticator } = await import('../../background/wallet');
    await kvSet(KV.vault, 'old');
    mocks.signer.mockImplementation(async m => ({ authRecord: 'record-' + m.credentialId }));
    const results = await Promise.allSettled(['a', 'b'].map(credentialId =>
      registerAuthenticator({ ...credential, credentialId }, 'extension')));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(await kvGet(KV.authenticator)).toBe('record-' + await kvGet(KV.authenticatorCredentialId));
    expect(mocks.signer).toHaveBeenCalledOnce();
  });
});

it('相同地址重新授权后不能继续批准之前连接的计划', async () => {
  const origin = 'https://site.invalid';
  await put(STORES.connections, { origin, networkId: net.id, accounts: [A], connectedAt: 2 });
  const p = plan('old-connect');
  p.requestedBy = { kind: 'dapp', origin, connectedAt: 1 };
  await put(STORES.plans, p);
  await expect(approve(p.planId, p.digest, { kind: 'password', password: 'pw' })).rejects.toThrow('CONNECTION_CHANGED');
  expect(mocks.signer).not.toHaveBeenCalled();
});

it('锁定取消会话范围内的 AI 请求，不使钱包身份和本地交易报告失效', async () => {
  const { maybeNarrate } = await import('../../background/ai');
  const { lock } = await import('../../background/wallet');
  await setSettings({ aiNarrative: true });
  await kvSet(KV.aiConfig, { provider: 'openai', baseUrl: 'https://ai.invalid', model: 'test' });
  const ctx = walletContext();
  const report = { feeWei: '1', balanceChanges: [], allowanceChanges: [] } as NonNullable<Execution['report']>;
  let signal: AbortSignal | undefined;
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    signal = init.signal;
    await lock();
    return Response.json({ choices: [{ message: { content: 'late' } }] });
  }));
  expect(await maybeNarrate(report, ctx)).toBe(report);
  expect(signal?.aborted).toBe(true);
  expect(ctx.signal.aborted).toBe(false);
});

it('Safe 部署在适配器查询期间切换钱包，停止后续成员查询和交易确认', async () => {
  const { deployVault } = await import('../../background/safe');
  await kvSet('safeVaults', [{ address: A, chainId: 31337, networkId: net.id, members: [{ adapter: A }, { adapter: B }] }]);
  mocks.rpc.getCode.mockImplementationOnce(async () => {
    bumpWalletEpoch();
    return '0x01';
  });
  expect(await deployVault(A, 0)).toEqual({ started: true });
  expect(await getAll(STORES.plans)).toEqual([]);
  expect(mocks.rpc.getCode).toHaveBeenCalledOnce();
  expect(chrome.windows.create).not.toHaveBeenCalled();
});

describe('交易计划与连接授权的状态转换', () => {
  const proof = { kind: 'password', password: 'fixture' };
  const origin = 'https://site.invalid';
  const grant = { origin, accounts: [A], networkId: net.id, connectedAt: 42, grantId: 'first' };
  const request = { kind: 'dapp' as const, origin, connectedAt: 42, grantId: 'first' };

  it('批准已进入签名阶段时关闭窗口，批准与执行结果保持一致', async () => {
    const { openConfirm, onWindowRemoved } = await import('../../background/plans');
    const p = plan('closing');
    await put(STORES.plans, p);
    const { done } = await openConfirm(p, walletContext().born);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    mocks.signer.mockImplementationOnce(async () => {
      await gate;
      return { raw: JSON.stringify({ from: A, nonce: 0, txHash: '0xcd' }) };
    });
    const accepted = approve(p.planId, p.digest, proof);
    await vi.waitFor(() => expect(mocks.signer).toHaveBeenCalledOnce());
    onWindowRemoved(1);
    release();
    await accepted;
    await navigator.locks.request('wallet-initialization', () => {});
    await expect(done).resolves.toBe('0xcd');
    expect(await get(STORES.plans, p.planId)).toMatchObject({ status: 'approved' });
    await expect.poll(async () => (await get<Execution>(STORES.executions, p.planId))?.status).toBe('submitted');
  });

  it('拒绝在先时批准不能签名或广播', async () => {
    const { reject } = await import('../../background/plans');
    await put(STORES.plans, plan('reject-first'));
    const denied = reject('reject-first');
    const accepted = approve('reject-first', 'reject-first', proof);
    await denied;
    await expect(accepted).rejects.toThrow('PLAN_NOT_AWAITING');
    expect(mocks.signer).not.toHaveBeenCalled();
    expect(await getAll(STORES.executions)).toEqual([]);
  });

  it('过期计划的调用方也收到终态', async () => {
    const { openConfirm } = await import('../../background/plans');
    const p = { ...plan('expired'), expiresAt: 1 };
    await put(STORES.plans, p);
    const { done } = await openConfirm(p, walletContext().born);
    await expect(approve(p.planId, p.digest, proof)).rejects.toThrow('PLAN_EXPIRED');
    await expect(done).rejects.toThrow('PLAN_EXPIRED');
    expect(await get(STORES.plans, p.planId)).toMatchObject({ status: 'expired' });
  });

  it('执行记录写入失败时批准回滚且不广播', async () => {
    await put(STORES.plans, plan('rollback'));
    const add = IDBObjectStore.prototype.add;
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, value, key) {
      const r = add.call(this, value, key);
      if (this.name === STORES.executions) r.onsuccess = () => this.transaction.abort();
      return r;
    });
    await expect(approve('rollback', 'rollback', proof)).rejects.toThrow();
    expect(await get(STORES.plans, 'rollback')).toMatchObject({ status: 'awaiting' });
    expect(await getAll(STORES.executions)).toEqual([]);
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('授权撤销与待批准计划共同终止，并通知网站', async () => {
    const { openConfirm } = await import('../../background/plans');
    const { revokeConnection } = await import('../../background/dapp');
    await put(STORES.connections, grant);
    const p = { ...plan('revoke'), requestedBy: request };
    await put(STORES.plans, p);
    await put(STORES.plans, plan('other'));
    const { done } = await openConfirm(p, walletContext().born);
    await revokeConnection(origin);
    await expect(done).rejects.toThrow('CONNECTION_CHANGED');
    expect(await get(STORES.connections, origin)).toBeUndefined();
    expect(await get(STORES.plans, 'revoke')).toMatchObject({ status: 'rejected', endReason: 'CONNECTION_CHANGED', endedAt: expect.any(Number) });
    expect(await get(STORES.plans, 'other')).toMatchObject({ status: 'awaiting' });
  });

  it('异步账户查询不能在撤销后恢复连接', async () => {
    const { revokeConnection, switchConnection } = await import('../../background/dapp');
    const settings = await import('../../background/settings');
    await put(STORES.connections, grant);
    vi.spyOn(settings, 'accounts').mockImplementationOnce(async () => {
      await revokeConnection(origin);
      return [{ index: 0, address: B, label: 'B' }];
    });
    await expect(switchConnection(origin, 0)).rejects.toThrow('Connection changed');
    expect(await get(STORES.connections, origin)).toBeUndefined();
  });

  it('时间戳与地址相同也不能复用旧授权', async () => {
    await put(STORES.connections, { ...grant, grantId: 'second' });
    await put(STORES.plans, { ...plan('grant'), requestedBy: request });
    await expect(approve('grant', 'grant', proof)).rejects.toThrow('CONNECTION_CHANGED');
    expect(mocks.signer).not.toHaveBeenCalled();
  });
});

describe('会话锁定优先级', () => {
  const scope = { chain: 'evm', networkId: net.id, accountIndex: 0 };
  const config = { provider: 'openai', baseUrl: 'https://ai.invalid', model: 'test', hasKey: false };

  it('锁定后新建的上下文没有解锁权限，迟到的状态不能恢复会话', async () => {
    const { lock } = await import('../../background/wallet');
    const { requireSession } = await import('../../background/session');
    mocks.status.mockImplementationOnce(async () => {
      await lock();
      return { unlocked: true, sessionId: 'fixture-session' };
    });
    await expect(requireSession()).rejects.toThrow('LOCKED');
    expect(() => walletContext().forSession()).toThrow('LOCKED');
    await expect(requireSession()).rejects.toThrow('LOCKED');
  });

  it('签名宿主已锁定时拒绝无密钥对话、联网决定和隐私授权', async () => {
    const { chatWebDecision, chatConsentDecision } = await import('../../background/ai');
    mocks.status.mockResolvedValue({ unlocked: false });
    await kvSet(KV.aiConfig, config);
    vi.stubGlobal('fetch', vi.fn());
    await expect(chatSend(null, 'test', scope)).rejects.toThrow('LOCKED');
    await expect(chatWebDecision('c', 't', 'once')).rejects.toThrow('LOCKED');
    await expect(chatConsentDecision('c', 't', 'allow')).rejects.toThrow('LOCKED');
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.signer).not.toHaveBeenCalled();
  });

  it('锁定再解锁也不能恢复进行中的模型工具调用', async () => {
    const { lock, unlock } = await import('../../background/wallet');
    await kvSet(KV.vault, 'fixture');
    await kvSet(KV.aiConfig, config);
    let signal: AbortSignal | undefined;
    vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
      signal = options.signal;
      await lock();
      await unlock('pw');
      return Response.json({ choices: [{ message: { content: '', tool_calls: [
        { id: 'tc', type: 'function', function: { name: 'getBalances', arguments: '{}' } },
      ] } }] });
    }));
    await expect(chatSend(null, 'test', scope)).rejects.toThrow('LOCKED');
    expect(signal?.aborted).toBe(true);
    expect(mocks.rpc.getBalance).not.toHaveBeenCalled();
    expect(await getAll(STORES.conversations)).toEqual([]);
    expect(walletContext().forSession().signal.aborted).toBe(false);
  });

  it('锁定发生在解锁回包之前，过期解锁必须再次关闭宿主', async () => {
    const { lock, unlock } = await import('../../background/wallet');
    await kvSet(KV.vault, 'fixture');
    let open = false;
    mocks.signer.mockImplementation(async m => {
      if (m.op === 'unlock') {
        await lock();
        open = true;
      } else if (m.op === 'lock') open = false;
      return { unlocked: open };
    });
    await expect(unlock('pw')).rejects.toThrow('LOCKED');
    expect(open).toBe(false);
    expect(mocks.signer.mock.calls.map(([m]) => m.op)).toEqual(['unlock', 'lock', 'lock']);
    expect(() => walletContext().forSession()).toThrow('LOCKED');
  });

  it('等待 Web Lock 的解锁请求在手动锁定后不得启动宿主', async () => {
    const { lock, unlock } = await import('../../background/wallet');
    await kvSet(KV.vault, 'fixture');
    const ticket = lockTicket();
    await lock();
    await expect(unlock('pw', ticket)).rejects.toThrow('LOCKED');
    expect(mocks.signer.mock.calls.map(([m]) => m.op)).toEqual(['lock']);
  });
});

it('会话失效时，排队中的 AI 网站信任授权不落盘', async () => {
  const { lock } = await import('../../background/wallet');
  const ctx = walletContext().forSession();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const holding = navigator.locks.request('wallet-initialization', () => gate);
  const web = (await getSettings()).web;
  const queued = setSettings({ web: { ...web, trusted: ['https://site.invalid'] } }, ctx);
  await lock();
  release();
  await holding;
  await expect(queued).rejects.toThrow('LOCKED');
  expect((await getSettings()).web).toEqual(web);
});

it('锁定再解锁后旧 AI 计划不可批准，等待者收到明确终态', async () => {
  const { currentSessionId } = await import('../../lib/wallet-epoch');
  const { openConfirm } = await import('../../background/plans');
  const { lock, unlock } = await import('../../background/wallet');
  await kvSet(KV.vault, 'fixture');
  const p = plan('chat-session');
  p.requestedBy = { kind: 'chat', chatSession: currentSessionId() };
  await put(STORES.plans, p);
  const { done } = await openConfirm(p, walletContext().born);
  await lock();
  await unlock('pw');
  await expect(approve(p.planId, p.digest, { kind: 'password', password: 'pw' })).rejects.toThrow('LOCKED');
  await expect(done).rejects.toThrow('LOCKED');
  expect(await get(STORES.plans, p.planId)).toMatchObject({ status: 'rejected' });
  expect(await getAll(STORES.executions)).toEqual([]);
});

it('Safe 和 Hydoria 关联记录写入失败时，计划也必须回滚', async () => {
  const { finishPlan } = await import('../../background/plan-state');
  for (const key of ['safeProposals', KV.hydoriaActions]) {
    const p = plan(key);
    await put(STORES.plans, p);
    await kvSet(key, ['original']);
    await expect(finishPlan(p, 'approved', { key, apply: () => { throw new Error('STALE_RECORD'); } })).rejects.toThrow('STALE_RECORD');
    expect(await get(STORES.plans, key)).toMatchObject({ status: 'awaiting' });
    expect(await kvGet(key)).toEqual(['original']);
  }
});

it('Safe 外层执行与提案同事务提交，失效提案阻止广播记录落盘', async () => {
  const { finishPlan } = await import('../../background/plan-state');
  const p = plan('safe-outer');
  p.safeProposalId = '0x1234';
  await put(STORES.plans, p);
  const ex = execution({ planId: p.planId, digest: p.digest, counterparty: A });
  await expect(finishPlan(p, 'approved', { execution: ex })).rejects.toThrow('STALE_PROPOSAL');
  expect(await getAll(STORES.executions)).toEqual([]);
  expect(await get(STORES.plans, p.planId)).toEqual(p);
  const proposal = { id: p.safeProposalId, status: 'collecting', vault: A, chainId: 1 };
  await kvSet('safeProposals', [proposal]);
  await finishPlan(p, 'approved', { execution: ex });
  expect(await kvGet('safeProposals')).toEqual([{ ...proposal, status: 'executing', execPlanId: p.planId, execTxHash: ex.txHash }]);
  expect(await getAll(STORES.executions)).toEqual([ex]);
  expect(await get(STORES.plans, p.planId)).toMatchObject({ status: 'approved' });
});

it('到期主动结束确认并通知页面，无需点击批准', async () => {
  const { openConfirm } = await import('../../background/plans');
  const p = plan('expired-window');
  p.expiresAt = Math.floor(Date.now() / 1000);
  await put(STORES.plans, p);
  const { done } = await openConfirm(p, walletContext().born);
  const ended = expect(done).rejects.toThrow('PLAN_EXPIRED');
  await vi.advanceTimersByTimeAsync(1);
  await ended;
  expect(await get(STORES.plans, p.planId)).toMatchObject({ status: 'expired' });
  expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ event: 'planClosed', planId: p.planId }));
});

it('普通扫描保留有效请求，后台重启仅终止孤立请求，已签名记录不变', async () => {
  const { sweepPlans } = await import('../../background/plans');
  const signed = { ...plan('signed'), status: 'approved' };
  const ex = execution({ planId: signed.planId, digest: signed.digest, status: 'signed' });
  await put(STORES.executions, ex);
  await put(STORES.plans, signed);
  await put(STORES.plans, plan('live'));
  await put(STORES.plans, { ...plan('past'), expiresAt: 1 });
  await sweepPlans();
  expect(await get(STORES.plans, 'past')).toMatchObject({ status: 'expired' });
  expect(await get(STORES.plans, 'live')).toMatchObject({ status: 'awaiting' });
  await sweepPlans(true);
  await sweepPlans(true);
  const { planOutcome } = await import('../../background/plans');
  expect(await planOutcome('live')).toMatchObject({ status: 'rejected', endReason: 'BACKGROUND_RESTARTED', endedAt: expect.any(Number) });
  expect(await planOutcome('past')).toMatchObject({ status: 'expired', endReason: 'PLAN_EXPIRED' });
  expect(await get(STORES.plans, 'signed')).toEqual(signed);
  expect(await getAll(STORES.executions)).toEqual([ex]);
});

it.each(['USER_REJECTED', 'WINDOW_CLOSED', 'LOCKED'])('持久化真实终止原因 %s，迟到的窗口关闭不能覆盖它', async reason => {
  const { reject, planOutcome } = await import('../../background/plans');
  await put(STORES.plans, plan('ended'));
  await reject('ended', reason);
  const result = await planOutcome('ended');
  expect(result).toMatchObject({ status: 'rejected', endReason: reason, endedAt: expect.any(Number) });
  await reject('ended', 'WINDOW_CLOSED');
  expect(await planOutcome('ended')).toEqual(result);
});

describe('跨轮确认、旧证据对账与广播结果', () => {
  const v = { address: A, chainId: 1, networkId: net.id, threshold: 1, members: [{ adapter: B }] } as Vault;
  const id = blockHash(33n) as `0x${string}`;
  const p = { id, chainId: 1, vault: A, tx: { nonce: '0' }, signatures: [], status: 'executing', execPlanId: 'e', execTxHash: '0xcd' };
  const receipt = { transactionHash: '0xcd', blockHash: blockHash(8n), blockNumber: '0x8', status: '0x1', gasUsed: '0x1', effectiveGasPrice: '0x1', logs: [] };
  const outer = execution({ safeProposalId: id, counterparty: A, status: 'finalized', finalityCheck: 'checked', blockNumber: 8, blockHash: receipt.blockHash });
  const old = { ...p, status: 'executed', execBlockNumber: 8, execBlockHash: receipt.blockHash,
    execPayment: { asset: 'erc20', chainId: 1, txHash: '0xcd', payer: A, recipient: B } };
  const log = (proposalId: string, success = true) => ({ address: A, data: wordHex(0), topics: [
    success ? '0x442e715f626346e8c54381002da614f62bee8d27386535b2521ec8540898556e'
      : '0x23428b18acfb3ea64b08dc0c1d296ea9c09702c09083ca5272e64d115b687d23', proposalId,
  ] });

  describe('历史连续性与冲突恢复', () => {
    const urls = ['https://a175.invalid', 'https://b175.invalid'];
    const n = { ...net, rpcUrls: urls };
    const r = receipt;
    it('共同高度一致但交易区块分叉时隔离', async () => {
      await kvSet(KV.networks, [n]);
      mocks.rpc.blockNumber.mockImplementation(async node => (node.rpcUrls[0] === urls[0] ? 10n : 9n));
      mocks.rpc.blockHeader.mockImplementation(async (node, h) => ({
        number: h,
        hash: blockHash(node.rpcUrls[0] === urls[1] && BigInt(h) >= 8n ? 908n : BigInt(h)),
      }));
      mocks.rpc.getReceipt.mockResolvedValue(r);
      await put(STORES.executions, execution());
      await pollExecutions();
      expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted', lastError: 'CHAIN_REORG' });
    });
    it('已复核终态换代后立即失效并只读恢复', async () => {
      const { chainSnapshot } = await import('../../background/finality');
      const { history } = await import('../../background/executor');
      mocks.rpc.blockNumber.mockResolvedValue(25n);
      await chainSnapshot(n);
      await kvSet(KV.networks, [n]);
      await put(STORES.executions, execution());
      mocks.rpc.getReceipt.mockResolvedValue(r);
      await pollExecutions();
      await pollExecutions();
      expect((await history())[0]).toMatchObject({ finalityCheck: 'checked' });
      mocks.rpc.blockHeader.mockImplementation(async (_, h) => ({ number: h, hash: blockHash(900n + BigInt(h)) }));
      await chainSnapshot(n);
      await pollExecutions();
      expect((await history())[0]).toMatchObject({ status: 'unknown', finalityCheck: 'conflict' });
      mocks.rpc.getReceipt.mockResolvedValue({ ...r, blockHash: blockHash(908n) });
      await pollExecutions();
      expect((await history())[0]).toMatchObject({ status: 'finalized', blockHash: blockHash(908n) });
      expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
    });
    it('授权期间更改节点不能发送到旧地址', async () => {
      const { submitExecution } = await import('../../background/executor');
      await put(STORES.executions, execution({ status: 'signed', broadcast: { phase: 'prepared', sequence: 0, at: 1 } }));
      mocks.rpc.getChainId.mockImplementationOnce(async () => {
        const { addNetwork } = await import('../../background/assets');
        await addNetwork({ name: 'New', chainId: 1, rpcUrl: urls[0], rpcUrl2: urls[1] });
        return 1;
      });
      await submitExecution('e');
      expect(await kvGet(KV.networks)).toMatchObject([{ rpcUrls: urls }]);
      expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
    });
    it('旧版同块冲突须独立节点核实', async () => {
      await put(STORES.executions, { ...outer, safeProposalId: undefined, receiptStatus: '0x1', finalityCheck: 'conflict' });
      mocks.rpc.getReceipt.mockResolvedValue(r);
      await pollExecutions();
      expect(await get(STORES.executions, 'e')).toMatchObject({ finalityCheck: 'conflict', receiptConflict: true });
      await kvSet(KV.networks, [n]);
      const { reviewConflict } = await import('../../background/executor');
      await reviewConflict('e');
      expect((await get<Execution>(STORES.executions, 'e'))?.finalityCheck).toBeUndefined();
    });
    it('Safe 同块外层失败经独立复核后恢复', async () => {
      await kvSet(KV.networks, [n]);
      await put(STORES.executions, outer);
      await kvSet('safeProposals', [old]);
      mocks.rpc.getReceipt.mockResolvedValue({ ...r, status: '0x0' });
      mocks.rpc.ethCall.mockResolvedValue(wordHex(0));
      await refreshProposals(v, n, 0n);
      expect(await get(STORES.executions, 'e')).toMatchObject({
        status: 'finalized',
        finalityCheck: 'conflict',
        receiptConflict: true,
      });
      await pollExecutions();
      expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'failed', receiptStatus: '0x0' });
      await refreshProposals(v, n, 0n);
      expect(await kvGet('safeProposals')).toMatchObject([{ status: 'collecting' }]);
      expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
    });
    it('旧版检查点不能回退至两个落后节点', async () => {
      const { chainSnapshot } = await import('../../background/finality');
      await kvSet('confirmation:1', { highest: 200n, height: 198n, hash: blockHash(198n), revision: 'old' });
      await expect(chainSnapshot(n)).rejects.toThrow('RPC_BEHIND');
      expect(await kvGet('confirmation:1')).toMatchObject({ highest: 200n });
    });
    it('验证后落库前出现分歧不能写入成功', async () => {
      const store = await import('../../background/execution-store');
      const { chainSnapshot } = await import('../../background/finality');
      await kvSet(KV.networks, [n]);
      await put(STORES.executions, execution());
      mocks.rpc.getReceipt.mockResolvedValue(r);
      const original = store.saveExecution;
      vi.spyOn(store, 'saveExecution').mockImplementationOnce(async (e, patch, snapshot) => {
        mocks.rpc.blockHeader.mockImplementation(async (node, h) => ({
          number: h,
          hash: blockHash(node.rpcUrls[0] === urls[1] ? 908n : BigInt(h)),
        }));
        await expect(chainSnapshot(n)).rejects.toThrow('CHAIN_REORG');
        return original(e, patch, snapshot);
      });
      await pollExecutions();
      expect(await kvGet('confirmation:1')).toMatchObject({ dispute: 8n });
      expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted', lastError: 'CHAIN_REORG' });
    });
    it('双节点高度不同且没有分叉时等待共同确认深度', async () => {
      await kvSet(KV.networks, [n]);
      mocks.rpc.blockNumber.mockImplementation(async node => (node.rpcUrls[0] === urls[0] ? 10n : 9n));
      await put(STORES.executions, execution());
      mocks.rpc.getReceipt.mockResolvedValue(r);
      await pollExecutions();
      expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'included' });
      mocks.rpc.blockNumber.mockResolvedValue(10n);
      await pollExecutions();
      expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'finalized' });
    });

    it('历史复核的最低高度不能排除稍慢的见证节点', async () => {
      const { chainSnapshot } = await import('../../background/finality');
      mocks.rpc.blockNumber.mockImplementation(async node => node.rpcUrls[0] === urls[0] ? 10n : 9n);
      await expect(chainSnapshot(n, 'receipt', 8n)).rejects.toThrow('INSUFFICIENT_CONFIRMATIONS');
      expect(await kvGet('confirmation:1')).toMatchObject({ height: 7n });
    });
    it('正常推进不隔离终态，分叉仅隔离本链交易', async () => {
      const { chainSnapshot } = await import('../../background/finality');
      const first = await chainSnapshot(n);
      await put(STORES.executions, outer);
      await put(STORES.executions, { ...outer, planId: 'bnb', chainId: 56 });
      mocks.rpc.blockNumber.mockResolvedValue(12n);
      expect((await chainSnapshot(n)).context.generation).toBe(first.context.generation);
      expect(await get(STORES.executions, 'e')).toMatchObject({ finalityCheck: 'checked' });
      mocks.rpc.blockHeader.mockImplementation(async (_, h) => ({ number: h, hash: blockHash(900n + BigInt(h)) }));
      expect((await chainSnapshot(n)).context.generation).not.toBe(first.context.generation);
      expect(await get(STORES.executions, 'e')).toMatchObject({ finalityCheck: 'conflict' });
      expect(await get(STORES.executions, 'bnb')).toMatchObject({ finalityCheck: 'checked' });
    });
    it('唯一后备节点低于确认锚点时仍须验证历史', async () => {
      const { chainSnapshot } = await import('../../background/finality');
      await kvSet(KV.networks, [n]);
      mocks.rpc.blockNumber.mockResolvedValue(200n);
      await chainSnapshot(n);
      expect(await kvGet('confirmation:1')).toMatchObject({ height: 198n, hash: blockHash(198n) });
      mocks.rpc.getChainId.mockImplementation(async url => (url === urls[0] ? 56 : 1));
      mocks.rpc.blockNumber.mockResolvedValue(199n);
      mocks.rpc.blockHeader.mockImplementation(async (_, h) => ({ number: h, hash: blockHash(900n + BigInt(h)) }));
      mocks.rpc.getReceipt.mockResolvedValue({ ...r, blockHash: blockHash(908n) });
      await put(STORES.executions, execution());
      await pollExecutions();
      await pollExecutions();
      expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted', lastError: 'CHAIN_REORG' });
      expect(await kvGet('confirmation:1')).toMatchObject({ height: 198n, hash: blockHash(198n) });
    });
    it('单个异常高节点不能压制两个一致节点', async () => {
      const { chainSnapshot } = await import('../../background/finality');
      const network = { ...net, rpcUrls: [...urls, 'https://c175.invalid'] };
      mocks.rpc.blockNumber.mockImplementation(async n => (n.rpcUrls[0] === urls[0] ? 10000n : 200n));
      expect((await chainSnapshot(network)).head).toBe(200n);
      mocks.rpc.getChainId.mockImplementation(async url => (url === urls[0] ? 56 : 1));
      mocks.rpc.blockNumber.mockResolvedValue(201n);
      expect((await chainSnapshot(network)).head).toBe(201n);
      expect(await kvGet('confirmation:1')).toMatchObject({ highest: 201n });
    });
    it('普通交易遇持久化分歧时不发送', async () => {
      const { chainSnapshot } = await import('../../background/finality');
      await kvSet(KV.networks, [n]);
      mocks.rpc.blockHeader.mockImplementation(async (a, h) => ({
        number: h,
        hash: blockHash(a.rpcUrls[0] === urls[0] ? 99n : 88n),
      }));
      await expect(chainSnapshot(n)).rejects.toThrow('CHAIN_REORG');
      await put(STORES.executions, execution({ status: 'signed', broadcast: { phase: 'prepared', sequence: 0, at: 1 } }));
      await pollExecutions();
      expect(await kvGet('confirmation:1')).toMatchObject({ dispute: 8n });
      expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
      expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'unknown', broadcast: { phase: 'blocked' } });
    });
    it('浅层新回执不能保留已被替换的 Safe 成功状态', async () => {
      const { history } = await import('../../background/executor');
      await put(STORES.executions, outer);
      await kvSet('safeProposals', [old]);
      mocks.rpc.blockHeader.mockImplementation(async (_, h) => ({ number: h, hash: blockHash(900n + BigInt(h)) }));
      mocks.rpc.getReceipt.mockResolvedValue({ ...r, blockNumber: '0x9', blockHash: blockHash(909n) });
      await refreshProposals(v, net, 1n);
      expect((await history())[0]).toMatchObject({ status: 'unknown', finalityCheck: 'conflict' });
      expect(await kvGet('safeProposals')).toMatchObject([{ status: 'executing', unverified: true }]);
    });
    it('缺失回执时也要验证旧 Safe 区块', async () => {
      const { history } = await import('../../background/executor');
      await put(STORES.executions, outer);
      await kvSet('safeProposals', [old]);
      mocks.rpc.blockHeader.mockImplementation(async (_, h) => ({ number: h, hash: blockHash(900n + BigInt(h)) }));
      await refreshProposals(v, net, 1n);
      expect((await history())[0]?.business?.businessStatus).not.toBe('executed');
      expect(await kvGet('confirmation:1')).toMatchObject({ height: 8n, hash: blockHash(908n) });
    });
    it('人工复查后须明确解除暂停才可重发', async () => {
      const { reviewReceipt } = await import('../../background/safe');
      await kvSet('safeVaults', [v]);
      await kvSet('safeProposals', [
        {
          ...old,
          id: '0xaa',
          status: 'executing',
          execPayment: undefined,
          execBlockHash: undefined,
          execBlockNumber: undefined,
          signatures: [{ owner: B, signature: '0xab' }],
          unverified: true,
          nonceConflict: { height: 8, hash: blockHash(99n) },
        },
      ]);
      await put(
        STORES.executions,
        execution({ status: 'unknown', counterparty: A, safeProposalId: '0xaa', raw: '0x02dc010101010194' + A.slice(2) + '8080' }),
      );
      mocks.rpc.ethCall.mockResolvedValueOnce(wordHex(0));
      expect(await reviewReceipt('0xaa')).toEqual({ verified: false });
      expect((await kvGet<SafeProposal[]>('safeProposals'))![0]!.unverified).toBeUndefined();
      mocks.rpc.ethCall
        .mockResolvedValueOnce(ownerList(B))
        .mockResolvedValueOnce(wordHex(1))
        .mockResolvedValueOnce(ownerList(B))
        .mockResolvedValueOnce(wordHex(1))
        .mockResolvedValueOnce(wordHex(0))
        .mockResolvedValueOnce('0x1626ba7e' + '0'.repeat(56))
        .mockResolvedValueOnce(ownerList(B))
        .mockResolvedValueOnce(wordHex(1))
        .mockResolvedValueOnce(wordHex(0));
      await pollExecutions();
      expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
      const { resumeBroadcast } = await import('../../background/safe');
      const hold = (await kvGet<SafeProposal[]>('safeProposals'))![0]!.rebroadcastHeld;
      await expect(resumeBroadcast('0xaa', '0xcd', 'stale')).rejects.toThrow('STALE_PROPOSAL');
      await resumeBroadcast('0xaa', '0xcd', hold);
      expect((await kvGet<SafeProposal[]>('safeProposals'))![0]!.rebroadcastHeld).toBeUndefined();
      await pollExecutions();
      expect(mocks.rpc.sendRawTransaction).toHaveBeenCalledTimes(1);
    });
    it('同块回执矛盾需独立节点复核才能恢复', async () => {
      await kvSet(KV.networks, [n]);
      await put(STORES.executions, { ...outer, safeProposalId: undefined, paymentEvidence: old.execPayment, receiptStatus: '0x1' });
      mocks.rpc.getReceipt.mockResolvedValue({ ...r, status: '0x0' });
      await pollExecutions();
      expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'finalized', finalityCheck: 'conflict' });
      const { reviewConflict } = await import('../../background/executor');
      await reviewConflict('e');
      expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'failed', receiptStatus: '0x0' });
      expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
      expect(new Set(mocks.rpc.getReceipt.mock.calls.map(([a]) => a.rpcUrls[0])).size).toBe(2);
    });

    it('孤立高水位可回退，但不能越过此前多源支持的高度', async () => {
      const { chainSnapshot, verifySnapshot } = await import('../../background/finality');
      mocks.rpc.blockNumber.mockResolvedValue(200n);
      await chainSnapshot(n);
      mocks.rpc.blockNumber.mockResolvedValue(10000n);
      const high = await chainSnapshot(net);
      mocks.rpc.blockNumber.mockResolvedValue(100n);
      await expect(chainSnapshot(n)).rejects.toThrow('RPC_BEHIND');
      mocks.rpc.blockNumber.mockImplementation(async node => node.rpcUrls[0] === urls[0] ? 197n : 195n);
      await expect(chainSnapshot(n)).rejects.toThrow('RPC_BEHIND');
      mocks.rpc.blockNumber.mockResolvedValue(201n);
      expect((await chainSnapshot(n)).head).toBe(201n);
      mocks.rpc.blockNumber.mockResolvedValue(10000n);
      await expect(verifySnapshot(high)).rejects.toThrow('CHAIN_REORG');
    });
    it('单节点重复或同一来源的两个路径不能解除同块冲突', async () => {
      const { reviewConflict } = await import('../../background/executor');
      await put(STORES.executions, { ...outer, safeProposalId: undefined, paymentEvidence: old.execPayment, receiptStatus: '0x1' });
      mocks.rpc.getReceipt.mockResolvedValue({ ...r, status: '0x0' });
      await pollExecutions();
      await reviewConflict('e');
      await kvSet(KV.networks, [{ ...net, rpcUrls: ['https://rpc.test/a', 'https://rpc.test/b'] }]);
      await reviewConflict('e');
      expect(await get(STORES.executions, 'e')).toMatchObject({ finalityCheck: 'conflict', receiptConflict: true });
      expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
    });
    it('只有钱包页面能解除暂停或触发冲突复查', async () => {
      const { ALLOWED } = await import('../../lib/messages');
      for (const method of ['safeResumeBroadcast', 'reviewConflict']) {
        expect(Object.keys(ALLOWED).filter(k => ALLOWED[k as keyof typeof ALLOWED].has(method))).toEqual(['wallet-ui']);
      }
    });
    it('查链与重发授权之间发生重组时等待下一轮', async () => {
      await put(STORES.executions, execution({ status: 'unknown' }));
      let reads = 0;
      mocks.rpc.blockHeader.mockImplementation(async (_, h) => ({
        number: h, hash: blockHash(BigInt(h) + (++reads > 2 ? 900n : 0n)),
      }));
      await pollExecutions();
      expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'unknown', lastError: 'CHAIN_REORG' });
      expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
      await pollExecutions();
      expect(mocks.rpc.sendRawTransaction).toHaveBeenCalledTimes(1);
    });
    it('后备节点无法读取旧锚点时不得签发广播授权', async () => {
      const { chainSnapshot } = await import('../../background/finality');
      mocks.rpc.blockNumber.mockResolvedValue(200n);
      await chainSnapshot(n);
      mocks.rpc.getChainId.mockImplementation(async url => (url === urls[0] ? 56 : 1));
      mocks.rpc.blockNumber.mockResolvedValue(197n);
      await expect(chainSnapshot(n, 'broadcast')).rejects.toThrow('RPC_BEHIND');
    });
    it('分叉解决后不同高度的旧快照也必须失效', async () => {
      const { chainSnapshot, verifySnapshot } = await import('../../background/finality');
      const urls = ['https://old175.invalid', 'https://peer175.invalid', 'https://new175.invalid'];
      const network = { ...net, rpcUrls: urls };
      mocks.rpc.getChainId.mockImplementation(async u => (u === urls[2] ? 56 : 1));
      const old = await chainSnapshot(network);
      mocks.rpc.blockHeader.mockImplementation(async (n, h) => ({
        number: h,
        hash: blockHash((n.rpcUrls[0] === urls[0] ? 0n : 900n) + BigInt(h)),
      }));
      await expect(chainSnapshot(network)).rejects.toThrow('CHAIN_REORG');
      mocks.rpc.getChainId.mockImplementation(async u => (u === urls[0] ? 56 : 1));
      mocks.rpc.blockNumber.mockImplementation(async n => (n.rpcUrls[0] === urls[0] ? 10n : 11n));
      const fresh = await chainSnapshot(network);
      expect(fresh.hash).toBe(blockHash(909n));
      expect(old.hash).toBe(blockHash(8n));
      await expect(verifySnapshot(old)).rejects.toThrow('CHAIN_REORG');
    });
  });

  it('分歧跨轮持久化，冷却及单节点下线不能解除，重新一致后恢复', async () => {
    const rpcUrls = ['https://fork359.invalid', 'https://other359.invalid'];
    await kvSet(KV.networks, [{ ...net, rpcUrls }]);
    await put(STORES.executions, execution());
    mocks.rpc.blockNumber.mockImplementation(async n => n.rpcUrls[0] === rpcUrls[0] ? 200n : 199n);
    mocks.rpc.getLatestNonce.mockResolvedValue(1n);
    mocks.rpc.getReceipt.mockImplementation(async n => n.rpcUrls[0] === rpcUrls[0] ? null : receipt);
    mocks.rpc.blockHeader.mockImplementation(async (n, h) => ({ number: h, hash: n.rpcUrls[0] === rpcUrls[0] ? blockHash(99n) : blockHash(BigInt(h)) }));
    for (let i = 0; i < 3; i++) await pollExecutions();
    expect(await kvGet('confirmation:1')).toMatchObject({ highest: 200n, dispute: 197n });
    mocks.rpc.getChainId.mockImplementation(async url => url === rpcUrls[0] ? 56 : 1);
    await pollExecutions();
    expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted', lastError: 'CHAIN_REORG' });
    mocks.rpc.getChainId.mockResolvedValue(1);
    mocks.rpc.blockHeader.mockImplementation(async (_, h) => ({ number: h, hash: blockHash(BigInt(h)) }));
    await pollExecutions();
    expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'finalized' });
  });

  it('首选节点下线后不能用高度 10 覆盖历史最高 200', async () => {
    const rpcUrls = ['https://head359.invalid', 'https://behind359.invalid'];
    await kvSet(KV.networks, [{ ...net, rpcUrls }]);
    await put(STORES.executions, execution());
    mocks.rpc.blockNumber.mockImplementation(async n => n.rpcUrls[0] === rpcUrls[0] ? 200n : 10n);
    mocks.rpc.getLatestNonce.mockResolvedValue(1n);
    mocks.rpc.getReceipt.mockImplementation(async n => n.rpcUrls[0] === rpcUrls[0] ? null : receipt);
    await pollExecutions();
    mocks.rpc.getChainId.mockImplementation(async url => url === rpcUrls[0] ? 56 : 1);
    await pollExecutions();
    expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted', lastError: 'RPC_BEHIND' });
    expect(await kvGet('confirmation:1')).toMatchObject({ highest: 200n });
  });

  it('普通交易迁移遇到回滚回执立即隔离历史成功', async () => {
    const { history } = await import('../../background/executor');
    await put(STORES.executions, { ...outer, safeProposalId: undefined, paymentEvidence: old.execPayment, receiptStatus: '0x1' });
    mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, status: '0x0' });
    await pollExecutions();
    expect((await history())[0]).toMatchObject({ status: 'unknown', finalityCheck: 'conflict' });
    expect((await history())[0]?.paymentEvidence).toBeUndefined();
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('Safe 迁移发现明确失败事件，先撤销成功展示，再独立对账', async () => {
    const { history } = await import('../../background/executor');
    await kvSet('safeProposals', [old]);
    await put(STORES.executions, outer);
    mocks.rpc.ethCall.mockResolvedValue(wordHex(1));
    mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, logs: [log(id, false)] });
    await refreshProposals(v, net, 1n);
    expect((await history())[0]?.business?.businessStatus).toBe('pending');
    await refreshProposals(v, net, 1n);
    expect((await history())[0]?.business?.businessStatus).toBe('failed');
  });

  it('旧回执离线独立退避，后续新提案立即完成', async () => {
    const { resumeSafeExecutions } = await import('../../background/safe');
    const second = { ...p, id: blockHash(34n), execPlanId: 'second', execTxHash: '0xef' };
    await kvSet('safeVaults', [v]);
    await kvSet('safeProposals', [old, second]);
    await put(STORES.executions, outer);
    await put(STORES.executions, { ...outer, planId: 'second', safeProposalId: second.id, txHash: '0xef' });
    mocks.rpc.ethCall.mockResolvedValue(wordHex(2));
    mocks.rpc.getReceipt.mockImplementation(async (_, hash) => {
      if (hash === '0xcd') throw new Error('archive offline');
      return { ...receipt, transactionHash: '0xef', logs: [log(second.id)] };
    });
    for (let i = 0; i < 3; i++) await resumeSafeExecutions();
    expect(mocks.rpc.getReceipt.mock.calls.map(([, hash]) => hash)).toEqual(['0xef', '0xcd']);
    expect(await kvGet('safeProposals')).toMatchObject([{ paymentRetryAt: expect.any(Number) }, { status: 'executed' }]);
  });

  it('旧版无隔离原因的提案保留隔离，补齐外层与事件证据后恢复', async () => {
    const { reviewReceipt } = await import('../../background/safe');
    const { ALLOWED } = await import('../../lib/messages');
    expect(ALLOWED['wallet-ui'].has('safeReviewReceipt')).toBe(true);
    expect(ALLOWED.popup.has('safeReviewReceipt')).toBe(false);
    await kvSet('safeVaults', [v]);
    await kvSet('safeProposals', [{ ...p, unverified: true }]);
    await put(STORES.executions, { ...outer, status: 'submitted', finalityCheck: undefined, blockNumber: undefined, blockHash: undefined });
    mocks.rpc.ethCall.mockResolvedValue(wordHex(0));
    expect(await reviewReceipt(id)).toEqual({ verified: false });
    expect(await kvGet('safeProposals')).toMatchObject([{ status: 'executing', unverified: true }]);
    await put(STORES.executions, outer);
    mocks.rpc.ethCall.mockResolvedValue(wordHex(1));
    mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, logs: [log(id)] });
    expect(await reviewReceipt(id)).toEqual({ verified: true });
    expect(mocks.rpc.getBalance).not.toHaveBeenCalled();
    expect(await kvGet('safeProposals')).toMatchObject([{ status: 'executed' }]);
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it.each(['spent', 'available', 'possibly-sent'])('Safe 内部失败后的重试占用：%s', async mode => {
    const { reservesNonce } = await import('../../lib/execution-state');
    await kvSet('safeProposals', [{ ...old, status: 'failed', execPayment: undefined }]);
    await put(STORES.executions, outer);
    await put(STORES.executions, execution({ planId: 'retry', nonce: 1, status: 'signed', txHash: '0xef', safeProposalId: id, counterparty: A,
      raw: `0x02dc010101010194${A.slice(2)}8080`, broadcast: mode === 'possibly-sent' ? undefined : { phase: 'prepared', sequence: 0, at: 1 } }));
    mocks.rpc.getLatestNonce.mockResolvedValue(1n);
    mocks.rpc.ethCall.mockResolvedValue(wordHex(mode === 'available' ? 0 : 1));
    for (let i = 0; i < 3; i++) await pollExecutions();
    const retry = (await get<Execution>(STORES.executions, 'retry'))!;
    expect(reservesNonce(retry, 1, A)).toBe(mode !== 'spent');
    if (mode === 'spent') expect(retry).toMatchObject({ status: 'failed', raw: '0x', broadcast: { phase: 'superseded' } });
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('Safe 只向完成验权的健康节点发送', async () => {
    const rpcUrls = ['https://lag359.invalid', 'https://new359.invalid'];
    await kvSet(KV.networks, [{ ...net, rpcUrls }]);
    await kvSet('safeVaults', [v]);
    await kvSet('safeProposals', [{ ...p, id: '0xaa', signatures: [{ owner: B, signature: '0xab' }] }]);
    await put(STORES.executions, execution({ safeProposalId: '0xaa', counterparty: A, status: 'signed',
      raw: `0x02dc010101010194${A.slice(2)}8080`, broadcast: { phase: 'prepared', sequence: 0, at: 1 } }));
    mocks.rpc.blockNumber.mockImplementation(async n => n.rpcUrls[0] === rpcUrls[0] ? 10n : 200n);
    mocks.rpc.ethCall.mockResolvedValueOnce(ownerList(B)).mockResolvedValueOnce(wordHex(1))
      .mockResolvedValueOnce(ownerList(B)).mockResolvedValueOnce(wordHex(1)).mockResolvedValueOnce(wordHex(0))
      .mockResolvedValueOnce('0x1626ba7e' + '0'.repeat(56)).mockResolvedValueOnce(ownerList(B)).mockResolvedValueOnce(wordHex(1)).mockResolvedValueOnce(wordHex(0));
    await pollExecutions();
    expect(mocks.rpc.ethCall.mock.calls).toHaveLength(9);
    expect(mocks.rpc.ethCall.mock.calls.every(([n]) => n.rpcUrls[0] === rpcUrls[1])).toBe(true);
    expect(mocks.rpc.sendRawTransaction).toHaveBeenCalledWith({ ...net, rpcUrls: [rpcUrls[1]] }, expect.any(String));
  });

  it('并发中的 prepared 不能被当成已终止并告知网站可重试', async () => {
    const { broadcastResult } = await import('../../lib/execution-state');
    const row = execution({ status: 'signed', broadcast: { phase: 'prepared', sequence: 0, at: 1 } });
    expect(broadcastResult(row)).toBe('unknown');
    expect(broadcastResult({ ...row, status: 'failed', raw: '0x' })).toBe('blocked');
  });

  it.each(['blocked', 'unknown', 'accepted'])('DApp 发送结果：%s', async mode => {
    const { handleDapp } = await import('../../background/dapp');
    const origin = 'https://wallet-test.invalid';
    await put(STORES.connections, { origin, accounts: [A], networkId: net.id, connectedAt: 1, grantId: 'grant' });
    const result = handleDapp({ origin, topFrame: true, kind: 'dapp' }, 'eth_sendTransaction', [{ from: A, to: B, value: '0x1' }])
      .catch(e => e);
    await expect.poll(() => vi.mocked(chrome.windows.create).mock.calls.length).toBe(1);
    const plan = (await getAll<TxPlan>(STORES.plans))[0]!;
    if (mode === 'blocked') mocks.rpc.getChainId.mockRejectedValue(new Error('offline'));
    if (mode === 'unknown') mocks.rpc.sendRawTransaction.mockRejectedValue(new Error('timeout'));
    const approved = await approve(plan.planId, plan.digest, { kind: 'password', password: 'test-password' });
    expect(approved.broadcastPhase).toBe(mode);
    if (mode === 'accepted') expect(await result).toBe('0xcd');
    else expect(await result).toMatchObject({ code: mode === 'blocked' ? -32003 : -32000 });
    if (mode === 'blocked') {
      mocks.rpc.getChainId.mockResolvedValue(1);
      await pollExecutions();
      expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
    }
  });
});

it('后台重启恢复原会话，忽略过时锁定通知，发现签名端身份漂移立即失效', async () => {
  vi.resetModules();
  const epoch = await import('../../lib/wallet-epoch');
  const ticket = epoch.lockTicket();
  expect(epoch.observeSession(true, ticket, 'active')).toBe(true);
  const context = epoch.walletContext().forSession();
  epoch.invalidateSession('old');
  context.check();
  expect(epoch.observeSession(true, ticket, 'other')).toBe(false);
  expect(() => context.check()).toThrow('LOCKED');
  expect(epoch.observeSession(true, ticket, 'active')).toBe(false);
});

describe('广播前重新核验执行与授权', () => {
  const vault = { address: A, chainId: 1, networkId: net.id, members: [{ ownerIndex: 0, adapter: B, hybrid: true }], threshold: 1 };
  const tx = { nonce: '0', value: '0', operation: 0, to: B, data: '0x' };
  const proposal = { id: '0xaa', vault: A, chainId: 1, status: 'collecting', signatures: [], tx };
  beforeEach(async () => {
    await kvSet('safeVaults', [vault]);
    await kvSet('safeProposals', [proposal]);
  });

  it.each(['owner', 'threshold', 'nonce'])('签名前核验最新 %s，失效时不调用签名器', async fault => {
    const { approveSafe } = await import('../../background/safe');
    const p = { ...plan('owner'), kind: 'safe-owner', ownerIndex: 0, hybrid: true, proposalId: proposal.id, safeTxHash: proposal.id, safe: A, tx } as any;
    mocks.rpc.ethCall.mockResolvedValueOnce(ownerList(fault === 'owner' ? A : B))
      .mockResolvedValueOnce(wordHex(fault === 'threshold' ? 2 : 1)).mockResolvedValueOnce(wordHex(fault === 'nonce' ? 1 : 0));
    await expect(approveSafe(p, {})).rejects.toThrow(fault === 'nonce' ? 'SAFE_NONCE_MISMATCH' : 'OWNERS_MISMATCH');
    expect(mocks.signer).not.toHaveBeenCalled();
  });

  it('导入时已确认成员仍在但最新成员已变，拒绝写入签名', async () => {
    const { importProposal } = await import('../../background/safe');
    const network = { ...net, id: 'eip155:31337', chainId: 31337 };
    const local = { ...vault, chainId: network.chainId, networkId: network.id };
    await kvSet(KV.networks, [network]);
    await kvSet('safeVaults', [local]);
    await kvSet('safeProposals', [{ ...proposal, chainId: network.chainId }]);
    mocks.rpc.getChainId.mockResolvedValue(31337);
    mocks.rpc.ethCall.mockResolvedValueOnce(ownerList(B)).mockResolvedValueOnce(wordHex(1))
      .mockResolvedValueOnce(ownerList(A)).mockResolvedValueOnce(wordHex(1)).mockResolvedValueOnce(wordHex(0));
    await expect(importProposal(JSON.stringify({ type: 'pqw-safe-tx', v: 1, chainId: 31337, vault: local, tx,
      signatures: [{ owner: B, signature: '0xab' }] }))).rejects.toThrow('OWNERS_MISMATCH');
    expect(await kvGet('safeProposals')).toMatchObject([{ signatures: [] }]);
  });

  it.each(['valid', 'nonce', 'other', 'pointer', 'bytes'])('已签交易恢复广播前复查 %s', async fault => {
    const { submitExecution } = await import('../../background/executor');
    const row = { ...proposal, status: 'executing', execPlanId: 'e', execTxHash: '0xcd', signatures: [{ owner: B, signature: '0xab' }] };
    const signed = execution({ status: 'signed', safeProposalId: '0xaa', counterparty: A,
      raw: `0x02dc010101010194${A.slice(2)}8080` });
    await kvSet('safeProposals', [row]);
    await put(STORES.executions, signed);
    mocks.rpc.ethCall.mockResolvedValueOnce(ownerList(B)).mockResolvedValueOnce(wordHex(1))
      .mockResolvedValueOnce(ownerList(B)).mockResolvedValueOnce(wordHex(1)).mockResolvedValueOnce(wordHex(0))
      .mockImplementationOnce(async () => {
        if (fault === 'other') await put(STORES.executions, { ...signed, planId: 'other', txHash: '0xef', status: 'finalized', nonce: 1 });
        if (fault === 'pointer') await kvSet('safeProposals', [{ ...row, execPlanId: 'other' }]);
        if (fault === 'bytes') await put(STORES.executions, { ...signed, raw: '0xab' });
        return '0x1626ba7e' + '0'.repeat(56);
      }).mockResolvedValueOnce(ownerList(B)).mockResolvedValueOnce(wordHex(1)).mockResolvedValueOnce(wordHex(fault === 'nonce' ? 1 : 0));
    await submitExecution('e');
    expect(mocks.rpc.ethCall).toHaveBeenCalledTimes(9);
    expect(mocks.rpc.sendRawTransaction).toHaveBeenCalledTimes(fault === 'valid' ? 1 : 0);
    if (fault === 'bytes') expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'signed', raw: '0xab' });
    if (fault === 'valid') expect(mocks.rpc.sendRawTransaction).toHaveBeenCalledWith(net, signed.raw);
  });

  it.each(['signed', 'unknown'] as const)('重启后禁止广播已被成功尝试取代的 %s 重试', async status => {
    await kvSet('safeProposals', [{ ...proposal, status: 'executed', execPlanId: 'e', execTxHash: '0xcd' }]);
    const first = execution({ safeProposalId: '0xaa', counterparty: A, status: 'finalized', finalityCheck: 'checked' });
    await put(STORES.executions, first);
    await put(STORES.executions, { ...first, finalityCheck: undefined, status, planId: 'retry', nonce: 1, txHash: '0xef',
      raw: '0x02dc010101010194' + A.slice(2) + '8080' });
    await pollExecutions();
    await pollExecutions();
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
    expect(await get(STORES.executions, 'retry')).toMatchObject({ status: 'unknown', lastError: 'PROPOSAL_NOT_OPEN' });
  });
});

it('缓慢增长的滞后节点也不能优先于当前节点', async () => {
  const { chainSnapshot } = await import('../../background/finality');
  const network = { ...net, rpcUrls: ['https://slow.test', 'https://fresh.test'] };
  let height = 10n;
  mocks.rpc.blockNumber.mockImplementation(async n => n.rpcUrls[0] === network.rpcUrls[0] ? height++ : 200n);
  for (let i = 0; i < 4; i++) expect((await chainSnapshot(network)).head).toBe(200n);
});

it('替换交易自身发生重组后只读恢复原交易', async () => {
  const original = execution({ status: 'finalized', blockNumber: 8, blockHash: blockHash(9n) });
  await put(STORES.executions, original);
  mocks.rpc.getLatestNonce.mockResolvedValue(1n);
  mocks.rpc.transactionAtNonce.mockResolvedValue({ height: 8n, blockHash: blockHash(8n), txHash: blockHash(20n) });
  await pollExecutions();
  expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'dropped', replacementHash: blockHash(20n) });
  mocks.rpc.getReceipt.mockResolvedValue({ transactionHash: original.txHash, status: '0x1', blockNumber: '0x8', blockHash: blockHash(9n) });
  mocks.rpc.blockHeader.mockImplementation(async (_, number) => ({ number, hash: blockHash(9n) }));
  await pollExecutions();
  const row = await get<Execution>(STORES.executions, 'e');
  expect(row).toMatchObject({ status: 'finalized', blockHash: blockHash(9n) });
  expect(row?.replacementHash).toBeUndefined();
  expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
});

it('旧版无替换区块的 dropped 只读隔离，不释放 nonce 也不广播', async () => {
  const { executionState } = await import('../../lib/execution-state');
  const legacy = execution({ status: 'dropped', finalityCheck: 'checked' });
  await put(STORES.executions, legacy);
  expect(executionState(legacy)).toEqual({ status: 'unknown', holdsNonce: true, canBroadcast: false });
  await pollExecutions();
  expect(mocks.rpc.getReceipt).toHaveBeenCalled();
  expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
});

describe('广播、确认上下文和重组恢复', () => {
  const rpcUrls = ['https://primary.invalid', 'https://secondary.invalid'];
  const v = { address: A, chainId: 1, networkId: net.id, members: [{ adapter: B }], threshold: 1 } as Vault;
  const proposal = { id: '0xaa', chainId: 1, vault: A, tx: { nonce: '0' }, signatures: [{ owner: B, signature: '0xab' }], status: 'collecting' };
  const receipt = { transactionHash: '0xcd', status: '0x1', blockNumber: '0x8', blockHash: blockHash(8n), gasUsed: '0x1', effectiveGasPrice: '0x1', logs: [] };
  const prepared = execution({ status: 'signed', safeProposalId: '0xaa', counterparty: A,
    raw: `0x02dc010101010194${A.slice(2)}8080`, broadcast: { phase: 'prepared', sequence: 0, at: 1 } });

  it('切换钱包后传输失败不跨节点重发，也不回写旧结果', async () => {
    const real = await vi.importActual<typeof import('../../lib/rpc')>('../../lib/rpc');
    mocks.rpc.sendRawTransaction.mockImplementation(real.sendRawTransaction);
    await kvSet(KV.networks, [{ ...net, rpcUrls }]);
    await put(STORES.executions, execution({ status: 'signed' }));
    const fetcher = vi.fn(async () => { bumpWalletEpoch(); throw new Error('offline'); });
    vi.stubGlobal('fetch', fetcher);
    await pollExecutions();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'unknown', broadcast: { phase: 'sending', sequence: 1 } });
  });

  it('节点回传不同哈希时保留原交易并禁止显示广播成功', async () => {
    await put(STORES.executions, execution({ status: 'signed' }));
    mocks.rpc.sendRawTransaction.mockResolvedValueOnce('0xef');
    await pollExecutions();
    expect(await get(STORES.executions, 'e')).toMatchObject({
      txHash: '0xcd', status: 'unknown', lastError: 'HASH_MISMATCH', broadcast: { phase: 'unknown', sequence: 1 },
    });
  });

  it('请求超时先查链，再使用新授权切换发送节点', async () => {
    await kvSet(KV.networks, [{ ...net, rpcUrls }]);
    await put(STORES.executions, execution({ status: 'signed' }));
    mocks.rpc.sendRawTransaction.mockRejectedValueOnce(new Error('timeout'));
    await pollExecutions();
    expect(mocks.rpc.sendRawTransaction).toHaveBeenCalledTimes(1);
    expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'unknown', broadcast: { phase: 'unknown', sequence: 1 } });
    await pollExecutions();
    expect(mocks.rpc.sendRawTransaction.mock.calls.map(([n]) => n.rpcUrls)).toEqual(rpcUrls.map(url => [url]));
    expect(mocks.rpc.getReceipt.mock.invocationCallOrder[0]).toBeLessThan(mocks.rpc.sendRawTransaction.mock.invocationCallOrder[1]!);
    expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted', broadcast: { phase: 'accepted', sequence: 2 } });
  });

  it.each([10n, 199n])('备用节点高度 %s 落后或分叉都不能确认旧回执', async height => {
    const rpcUrls = [`https://first-${height}.invalid`, `https://second-${height}.invalid`];
    await kvSet(KV.networks, [{ ...net, rpcUrls }]);
    await put(STORES.executions, execution());
    mocks.rpc.blockNumber.mockImplementation(async n => n.rpcUrls[0] === rpcUrls[0] ? 200n : height);
    mocks.rpc.getLatestNonce.mockResolvedValue(1n);
    mocks.rpc.getReceipt.mockImplementation(async n => n.rpcUrls[0] === rpcUrls[0] ? null : receipt);
    mocks.rpc.blockHeader.mockImplementation(async (n, h) => ({ number: h, hash: n.rpcUrls[0] === rpcUrls[0] ? blockHash(99n) : blockHash(BigInt(h)) }));
    await pollExecutions();
    expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'submitted', lastError: height === 10n ? 'RPC_BEHIND' : 'CHAIN_REORG' });
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it.each(['prepared', 'sending', 'legacy'])('已核实前次成功时仅释放可证明未发送的 nonce：%s', async phase => {
    const { reservesNonce } = await import('../../lib/execution-state');
    await kvSet('safeProposals', [{ ...proposal, status: 'executed', execPlanId: 'old', execTxHash: '0xef', execBlockNumber: 8, execBlockHash: receipt.blockHash }]);
    await put(STORES.executions, { ...prepared, status: 'finalized', planId: 'old', txHash: '0xef', nonce: 1,
      blockHash: receipt.blockHash, blockNumber: 8, finalityCheck: 'checked' });
    await put(STORES.executions, { ...prepared, status: phase === 'sending' ? 'unknown' : 'signed',
      attempts: phase === 'sending' ? 1 : 0, broadcast: phase === 'legacy' ? undefined :
        phase === 'sending' ? { phase, sequence: 1, at: 1 } : prepared.broadcast });
    for (let i = 0; i < 3; i++) await pollExecutions();
    const row = (await get<Execution>(STORES.executions, 'e'))!;
    expect(reservesNonce(row, 1, A)).toBe(phase !== 'prepared');
    if (phase === 'prepared') expect(row).toMatchObject({ status: 'failed', raw: '0x', broadcast: { phase: 'superseded' } });
    const fresh = await proposeTx({ networkId: net.id, accountIndex: 0, to: B, value: 1n, data: '0x', source });
    expect(JSON.parse((await get<TxPlan>(STORES.plans, fresh.planId))!.unsignedTx).nonce).toBe(phase === 'prepared' ? 0 : 1);
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it.each([true, false])('nonce 回退只有区块被替换后才解除隔离，有执行记录 %s', async linked => {
    const { resumeSafeExecutions } = await import('../../background/safe');
    await kvSet('safeVaults', [v]);
    await kvSet('safeProposals', [linked ? { ...proposal, status: 'executing', execPlanId: 'e', execTxHash: '0xcd' } : proposal]);
    if (linked) await put(STORES.executions, { ...prepared, status: 'submitted', attempts: 1 });
    mocks.rpc.ethCall.mockResolvedValue(wordHex(1));
    await refreshProposals(v, net, 1n);
    mocks.rpc.ethCall.mockResolvedValue(wordHex(0));
    await resumeSafeExecutions();
    expect(await kvGet('safeProposals')).toMatchObject([{ status: linked ? 'executing' : 'failed', nonceConflict: { height: 8 } }]);
    mocks.rpc.blockHeader.mockImplementation(async (_, number) => ({ number, hash: blockHash(99n) }));
    if (linked) {
      mocks.rpc.getReceipt.mockRejectedValueOnce(new Error('offline'));
      await resumeSafeExecutions();
      expect(await kvGet('safeProposals')).toMatchObject([{ unverified: true, nonceConflict: { height: 8 } }]);
    }
    await resumeSafeExecutions();
    const row = (await kvGet<SafeProposal[]>('safeProposals'))![0]!;
    expect(row.status).toBe(linked ? 'executing' : 'collecting');
    expect(row.nonceConflict).toBeUndefined();
    expect(row.unverified).toBeUndefined();
    expect(mocks.rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('无关合约的重复业务事件不影响外层确认', async () => {
    const log = { address: B, topics: ['0x442e715f626346e8c54381002da614f62bee8d27386535b2521ec8540898556e', blockHash(33n)], data: wordHex(0) };
    await put(STORES.executions, execution());
    mocks.rpc.getReceipt.mockResolvedValue({ ...receipt, logs: [{ ...log, logIndex: '0x0' }, { ...log, logIndex: '0x1' }] });
    await pollExecutions();
    expect(await get(STORES.executions, 'e')).toMatchObject({ status: 'finalized' });
  });

  it('旧版 ERC20 记录即使已过复核窗口也不作为可信收款人', async () => {
    const { paymentHistory } = await import('../../background/business-outcome');
    const e = execution({ status: 'finalized', blockHash: receipt.blockHash, blockNumber: 8, finalityCheck: 'checked', raw: '0x',
      paymentEvidence: { asset: 'erc20', payer: A, recipient: B, chainId: 1, txHash: '0xcd', blockHash: receipt.blockHash, token: A, amount: '2' } });
    expect(paymentHistory([e], 1, A)).toEqual([]);
    await put(STORES.executions, e);
    mocks.rpc.getReceipt.mockResolvedValue(receipt);
    await pollExecutions();
    expect(mocks.rpc.getReceipt).toHaveBeenCalled();
    expect((await get<Execution>(STORES.executions, 'e'))?.paymentEvidence).toBeUndefined();
  });

  it('批准返回交易哈希不代表发送成功，失败后显示广播结果未知', async () => {
    const { planOutcome } = await import('../../background/plans');
    const { broadcastLabel } = await import('../../lib/business-label');
    const { setLang } = await import('../../lib/i18n');
    const fresh = await proposeTx({ networkId: net.id, accountIndex: 0, to: B, value: 1n, data: '0x', source });
    const p = (await get<TxPlan>(STORES.plans, fresh.planId))!;
    mocks.rpc.sendRawTransaction.mockRejectedValue(new Error('offline'));
    expect(await approve(fresh.planId, p.digest, { kind: 'password', password: 'test-password' })).toMatchObject({ txHash: '0xcd' });
    await expect.poll(async () => (await planOutcome(fresh.planId)).broadcastPhase).toBe('unknown');
    const result = await planOutcome(fresh.planId);
    expect(result.execStatus).toBe('unknown');
    setLang('en');
    try {
      expect(broadcastLabel(result.execStatus, result.broadcastPhase)).toContain('Broadcast result unknown');
      expect(broadcastLabel('unknown', 'blocked')).toBe('Broadcast blocked');
    } finally { setLang('zh'); }
  });
});

it('后台模块重载后仍保留分歧；一致后再次重载也不能回退高度', async () => {
  const network = { ...net, rpcUrls: ['https://cold1.invalid', 'https://cold2.invalid'] };
  mocks.rpc.blockNumber.mockResolvedValue(200n);
  mocks.rpc.blockHeader.mockImplementation(async (n, h) => ({
    number: h, hash: blockHash(n.rpcUrls[0] === network.rpcUrls[0] ? 99n : 88n),
  }));
  const initial = await import('../../background/finality');
  await expect(initial.chainSnapshot(network)).rejects.toThrow('CHAIN_REORG');
  vi.resetModules();
  const restarted = await import('../../background/finality');
  mocks.rpc.getChainId.mockImplementation(async url => url === network.rpcUrls[0] ? 56 : 1);
  await expect(restarted.chainSnapshot(network)).rejects.toThrow('CHAIN_REORG');
  mocks.rpc.getChainId.mockResolvedValue(1);
  mocks.rpc.blockHeader.mockImplementation(async (_, h) => ({ number: h, hash: blockHash(BigInt(h)) }));
  expect((await restarted.chainSnapshot(network)).head).toBe(200n);
  vi.resetModules();
  const again = await import('../../background/finality');
  mocks.rpc.blockNumber.mockResolvedValue(10n);
  await expect(again.chainSnapshot(network)).rejects.toThrow('RPC_BEHIND');
});
