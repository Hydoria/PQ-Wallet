import { bumpWalletEpoch } from '../../lib/wallet-epoch';
import 'fake-indexeddb/auto';
import * as workerThreads from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KV, STORES, clear, get, getAll, kvGet, kvSet, openDb, put } from '../../lib/db';
import type { Execution, HydoriaAction, SafeProposal, TxPlan, Vault } from '../../lib/types';
import { approve, proposeTx } from '../../background/plans';
import { pollExecutions } from '../../background/executor';
import { saveAction } from '../../background/hydoria';
import { btcImportPsbt, btcOverview, clearBtcOverviewCache, btcReceiveOffline, selectCoins, submitBtc, btcBroadcast, pollBtcExecutions } from '../../background/btc';
import { refreshProposals } from '../../background/safe';
import { exportBackup, importBackup } from '../../background/pq-backup';
import { chatSend } from '../../background/ai';
import { setLang } from '../../lib/i18n';
import { getSettings, setSettings } from '../../background/settings';
import { summarizeExecution } from '../../background/tools';

const mocks = vi.hoisted(() => ({ signer: vi.fn(), rpc: {
  getPendingNonce: vi.fn(), getBalance: vi.fn(), suggestFees: vi.fn(), estimateGas: vi.fn(),
  sendRawTransaction: vi.fn(), getReceipt: vi.fn(), getTransaction: vi.fn(), getLatestNonce: vi.fn(), blockNumber: vi.fn(),
} }));
vi.mock('../../background/signer-host', () => ({ signer: mocks.signer, signerStatus: async () => ({ unlocked: true }) }));
vi.mock('../../lib/rpc', async (original) => ({ ...await original<object>(), ...mocks.rpc }));
vi.mock('../../lib/core', () => ({ loadCore: async () => ({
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
  clearBtcOverviewCache();
  await kvSet(KV.accounts, [{ index: 0, address: A, label: 'A' }]);
  await kvSet(KV.networks, [net]);
  mocks.rpc.getPendingNonce.mockResolvedValue({ value: 0n, crossCheck: 'consistent' });
  mocks.rpc.getBalance.mockResolvedValue({ value: 100000n, crossCheck: 'consistent' });
  mocks.rpc.suggestFees.mockResolvedValue({ maxFeePerGas: 1n, maxPriorityFeePerGas: 1n });
  mocks.rpc.estimateGas.mockResolvedValue(21000n);
  mocks.rpc.sendRawTransaction.mockResolvedValue('0xcd');
  mocks.rpc.getReceipt.mockResolvedValue(null);
  mocks.rpc.getTransaction.mockResolvedValue(null);
  mocks.rpc.getLatestNonce.mockResolvedValue(0n);
  mocks.signer.mockImplementation(async (m) => {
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

it('审计 5：切网后自动与手动广播均不向错误端点发送，切回可恢复', async () => {
  const fetcher = vi.fn(async () => new Response('cd', { headers: { 'content-type': 'text/plain' } }));
  vi.stubGlobal('fetch', fetcher);
  await kvSet(KV.btcConfig, { network: 'bitcoin', esploraUrl: 'https://mainnet.test' });
  await put(STORES.executions, execution({ chain: 'btc', networkId: 'btc:signet', status: 'signed', hold: true, txHash: 'cd' as `0x${string}` }));
  await btcBroadcast('e');
  await pollBtcExecutions();
  expect(fetcher).not.toHaveBeenCalled();
  expect((await get<Execution>(STORES.executions, 'e'))!.status).toBe('signed');
  await kvSet(KV.btcConfig, { network: 'signet', esploraUrl: 'https://signet.test' });
  await submitBtc('e');
  expect(fetcher.mock.calls[0]![0]).toBe('https://signet.test/tx');
  expect((await get<Execution>(STORES.executions, 'e'))!.status).toBe('submitted');
});

it.each(['reverted', 'dropped', 'pending'] as const)('审计 6：Safe 外层交易 %s 时正确恢复提案', async (state) => {
  const p = { id: 'p', vault: A, chainId: 1, tx: { nonce: '0' }, signatures: [{ owner: B, signature: '0xab' }], status: 'executing', execTxHash: '0xcd' } as SafeProposal;
  await kvSet('safeProposals', [p]);
  await put(STORES.executions, execution({ status: state === 'dropped' ? 'dropped' : 'submitted' }));
  mocks.rpc.getReceipt.mockResolvedValue(state === 'reverted' ? { status: '0x0' } : null);
  await refreshProposals({ address: A, chainId: 1 } as Vault, net, 0n);
  const [restored] = (await kvGet<SafeProposal[]>('safeProposals'))!;
  expect(restored!.status).toBe(state === 'pending' ? 'executing' : 'collecting');
  expect(restored!.signatures).toEqual(p.signatures);
  expect(restored!.execTxHash).toBe(state === 'pending' ? '0xcd' : undefined);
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
  const b = { ...await exportBackup(), ...over };
  const { integrity: _, ...body } = b;
  b.integrity = { alg: 'hmac-sha-256', digest: fakeMac('pqw-backup-v2|' + canonical(body)) };
  for (const s of Object.values(STORES)) await clear(s);
  return JSON.stringify(b);
}
/** v1 旧版备份：只有不带密钥的 SHA-256 */
async function backupV1(over: Record<string, unknown> = {}) {
  await kvSet(KV.vault, 'encrypted-test-vault');
  const b = { ...await exportBackup(), formatVersion: 1, ...over } as any;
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
  it('导出 v2，认证码由签名 Worker 计算', async () => {
    await kvSet(KV.vault, 'encrypted-test-vault');
    const b = await exportBackup();
    expect(b.formatVersion).toBe(2);
    expect(b.integrity.alg).toBe('hmac-sha-256');
    const { integrity: _, ...body } = b;
    expect(b.integrity.digest).toBe(fakeMac('pqw-backup-v2|' + canonical(body)));
  });
  it('钱包锁定时不能导出（算不出认证码）', async () => {
    await kvSet(KV.vault, 'encrypted-test-vault');
    mocks.signer.mockImplementation(async (m) => { if (m.op === 'backupMac') throw new Error('LOCKED'); return {}; });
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
