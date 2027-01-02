// 网站连接：页面接口、内容脚本、后台授权与风险提示。
import * as workerThreads from 'node:worker_threads';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORES, clear, get, getAll, kvSet, put } from '../../lib/db';
import { createBridge } from '../../lib/dapp-bridge';
import { DAPP_CHANGED, DAPP_EXT } from '../../lib/dapp-channel';
import { createProvider } from '../../lib/dapp-provider';
import { utf8ToHex } from '../../lib/hex';
import { assessPersonal, assessTx } from '../../lib/risk';
import { RpcError } from '../../lib/rpc';
import { parseSimulation } from '../../lib/sim-changes';
import { parseSiteNetwork } from '../../lib/site-network';
import { parseSignIn, signInMatchesOrigin } from '../../lib/siwe';
import type { DappConnection, SimChanges, Simulation } from '../../lib/types';
import * as dapp from '../../background/dapp';
import { setSettings } from '../../background/settings';
import { anyAccount, permitSpenders, txSpenders } from '../../background/spenders';

const m = vi.hoisted(() => ({ proposeTx: vi.fn(), propose: vi.fn(), vaults: vi.fn(), rpcAny: vi.fn(), getChainId: vi.fn(), meta: vi.fn() }));
vi.mock('../../background/plans', () => ({ proposeTx: m.proposeTx, proposeMessage: vi.fn(), cancelWaiter: vi.fn() }));
vi.mock('../../background/safe', () => ({ vaults: m.vaults, propose: m.propose, findVault: vi.fn() }));
vi.mock('../../background/hydoria', () => ({ dappNetworkInfo: vi.fn(), proposeDappIntent: vi.fn() }));
vi.mock('../../background/token-meta', () => ({ readTokenMeta: m.meta }));
vi.mock('../../lib/rpc', async (original) => ({ ...await original<object>(), rpcAny: m.rpcAny, getCode: (net: unknown, a: string) => m.rpcAny(net, 'eth_getCode', [a]), getChainId: m.getChainId }));
vi.mock('../../background/settings', async (original) => ({ ...await original<object>(), accounts: async () => [{ index: 0, address: '0x' + '11'.repeat(20), label: 'A' }, { index: 1, address: '0x' + '22'.repeat(20), label: 'B' }] }));

const A = '0x' + '11'.repeat(20);
const B = '0x' + '22'.repeat(20);
const T = '0x' + 'cc'.repeat(20);
const origin = 'https://site.invalid';
const caller = { kind: 'dapp' as const, topFrame: true, origin };
const ask = (method: string, params: unknown = [], from = origin) => dapp.handleDapp({ ...caller, origin: from }, method, params);
const chain = (id: number, name = 'N') => ({ id: `eip155:${id}`, chainId: id, name, rpcUrls: ['https://rpc.invalid'], nativeSymbol: 'ETH', testnet: true, custom: true });
const add = (over: object = {}) => ({ chainId: '0x7a6b', chainName: 'Gamma', nativeCurrency: { name: 'G', symbol: 'GAM', decimals: 18 }, rpcUrls: ['https://rpc.gamma.invalid'], ...over });

const queues = new Map<string, Promise<unknown>>();
const locks = (workerThreads as { locks?: LockManager }).locks ?? {
  request: (name: string, cb: () => unknown) => {
    const run = (queues.get(name) ?? Promise.resolve()).then(() => cb());
    queues.set(name, run.catch(() => undefined));
    return run;
  },
};
let create: ReturnType<typeof vi.fn>;
let sendTab: ReturnType<typeof vi.fn>;

/** 发出请求，等到弹窗出现。 */
async function open(method: string, params: unknown = [], from = origin) {
  const before = create.mock.calls.length;
  const result = ask(method, params, from);
  result.catch(() => {});
  await vi.waitFor(() => expect(create.mock.calls.length).toBe(before + 1));
  return { result, id: new URL(create.mock.calls.at(-1)![0].url, 'https://x').searchParams.get('connect')! };
}
const connect = (networkId = 'eip155:31337', accounts = [A], from = origin) =>
  put(STORES.connections, { origin: from, accounts, networkId, connectedAt: 1, grantId: 'g' } satisfies DappConnection);
const conn = () => get<DappConnection>(STORES.connections, origin);

beforeEach(async () => {
  for (const s of Object.values(STORES)) await clear(s);
  vi.resetAllMocks();
  create = vi.fn(async () => ({ id: 1 }));
  sendTab = vi.fn(async () => {});
  vi.stubGlobal('navigator', { locks });
  vi.stubGlobal('chrome', {
    runtime: { sendMessage: vi.fn(async () => ({})), getURL: (s: string) => s, getManifest: () => ({ version: '9.9.9' }) },
    windows: { create }, tabs: { query: async () => [{ id: 1 }, { id: 2 }], sendMessage: sendTab },
  });
  m.vaults.mockResolvedValue([]);
  await kvSet('networks', [chain(31337, 'A'), chain(31338, 'B')]);
  await setSettings({ networkId: 'eip155:31337' });
});
afterEach(() => vi.unstubAllGlobals());

describe('页面接口', () => {
  const state = (accounts: string[], chainId = '0x1') => ({ channel: DAPP_EXT, state: { accounts, chainId } });
  it('由状态差异得出事件，相同状态不重复', () => {
    const { provider, receive } = createProvider(() => {});
    const got: unknown[] = [];
    for (const e of ['connect', 'chainChanged', 'networkChanged', 'accountsChanged']) provider.on(e, (d) => got.push([e, d]));
    receive(state([]));
    receive(state([]));
    receive(state([A]));
    receive(state([A], '0x7a6a'));
    receive(state([], '0x7a6a'));
    expect(got).toEqual([['connect', { chainId: '0x1' }], ['accountsChanged', [A]], ['chainChanged', '0x7a6a'], ['networkChanged', '31338'], ['accountsChanged', []]]);
    expect([provider.chainId, provider.networkVersion, provider.selectedAddress, provider.isConnected()]).toEqual(['0x7a6a', '31338', null, true]);
  });
  it('once 只触发一次，off 能移除 once 登记的监听器；监听器出错不影响其他监听器', () => {
    vi.useFakeTimers();
    const { provider, receive } = createProvider(() => {});
    const a = vi.fn(), b = vi.fn(), c = vi.fn();
    provider.once('accountsChanged', a);
    provider.once('accountsChanged', b).off('accountsChanged', b);
    provider.on('accountsChanged', () => { throw new Error('site'); }).on('accountsChanged', c);
    receive(state([]));
    receive(state([A]));
    receive(state([B]));
    expect([a.mock.calls.length, b.mock.calls.length, c.mock.calls.length]).toEqual([1, 0, 2]);
    vi.clearAllTimers();
    vi.useRealTimers();
  });
  it('错误带 code 和 data；旧式 send/sendAsync 可用', async () => {
    const sent: any[] = [];
    const { provider, receive } = createProvider((x) => sent.push(x));
    const p = provider.request({ method: 'eth_call' });
    receive({ channel: DAPP_EXT, id: sent[0].id, error: { code: 3, message: 'reverted', data: '0xdead' } });
    await expect(p).rejects.toMatchObject({ code: 3, data: '0xdead' });
    const q = provider.send('eth_chainId');
    receive({ channel: DAPP_EXT, id: sent[1].id, result: '0x1' });
    await expect(q).resolves.toBe('0x1');
    const cb = vi.fn();
    provider.sendAsync({ id: 7, method: 'eth_chainId' }, cb);
    receive({ channel: DAPP_EXT, id: sent[2].id, result: '0x1' });
    await vi.waitFor(() => expect(cb).toHaveBeenCalledWith(null, { id: 7, jsonrpc: '2.0', result: '0x1' }));
    await expect(provider.request(undefined as never)).rejects.toMatchObject({ code: -32602 });
  });
});

describe('内容脚本', () => {
  const setup = () => {
    const posted: any[] = [];
    let alive = true;
    const send = vi.fn(async (x: any): Promise<any> => ({ result: x.type === 'dappState' ? { accounts: [], chainId: '0x1' } : 'ok' }));
    return { posted, send, kill: () => { alive = false; send.mockRejectedValue(new Error('gone')); }, bridge: createBridge({ send, post: (x) => posted.push(x), alive: () => alive }) };
  };
  it('没用过钱包的页面收到通知也不查询', () => {
    const { bridge, send } = setup();
    bridge.refresh();
    expect(send).not.toHaveBeenCalled();
  });
  it('只监听不请求的页面也能收到变化', async () => {
    const { bridge, posted } = setup();
    await bridge.fromPage({ channel: 'pqw-page', watch: true });
    bridge.refresh();
    await vi.waitFor(() => expect(posted.filter((x) => x.state)).toHaveLength(2));
  });
  it('改变授权的请求先更新状态，再返回结果', async () => {
    const { bridge, posted } = setup();
    await bridge.fromPage({ channel: 'pqw-page', id: 1, method: 'eth_requestAccounts', params: [] });
    expect(posted.map((x) => (x.state ? 'state' : x.id))).toEqual(['state', 'state', 1]);
  });
  it('扩展失效时返回 4900 并只通知一次断开', async () => {
    const { bridge, posted, kill } = setup();
    kill();
    await bridge.fromPage({ channel: 'pqw-page', id: 1, method: 'eth_chainId' });
    await bridge.fromPage({ channel: 'pqw-page', id: 2, method: 'eth_chainId' });
    expect(posted.filter((x) => x.lost)).toHaveLength(1);
    expect(posted.filter((x) => x.error?.code === 4900)).toHaveLength(2);
  });
});

describe('状态与通知', () => {
  it('广播不含地址、网络和网站；每个来源只能查到自己的授权', async () => {
    await connect();
    await dapp.switchConnection(origin, 1);
    expect(sendTab.mock.calls).toEqual([[1, { type: DAPP_CHANGED }, { frameId: 0 }], [2, { type: DAPP_CHANGED }, { frameId: 0 }]]);
    expect(await dapp.dappState(caller)).toEqual({ accounts: [B], chainId: '0x7a69' });
    expect(await dapp.dappState({ ...caller, origin: 'https://other.invalid' })).toEqual({ accounts: [], chainId: '0x7a69' });
    await expect(dapp.dappState({ ...caller, topFrame: false })).rejects.toMatchObject({ code: 4100 });
  });
  it('删除网络时，正在用它的网站换到仍存在的网络并收到通知', async () => {
    await connect('eip155:31338');
    await dapp.removeNetwork('eip155:31338');
    expect((await conn())?.networkId).toBe('eip155:31337');
    expect(sendTab).toHaveBeenCalled();
  });
  it('删除自定义网络仅结束该网络的待连接请求，恢复内置 RPC 不误取消', async () => {
    const keep = await open('eth_requestAccounts', [], 'https://keep.invalid');
    await setSettings({ networkId: 'eip155:31338' });
    const pending = await open('eth_requestAccounts');
    await dapp.removeNetwork('eip155:31338');
    expect(() => dapp.getConnectRequest(pending.id)).toThrow('UNKNOWN_REQUEST');
    await expect(pending.result).rejects.toMatchObject({ code: 4901 });
    await expect(dapp.answerConnect(pending.id, true, 0)).rejects.toThrow('UNKNOWN_REQUEST');
    expect(await conn()).toBeUndefined();
    await dapp.removeNetwork('eip155:31337');
    await dapp.answerConnect(keep.id, true, 1);
    await expect(keep.result).resolves.toEqual([B]);
  });
});

describe('切换和添加网络', () => {
  it('未连接的网站切换时明确报错，不再假装成功', async () => {
    await expect(ask('wallet_switchEthereumChain', [{ chainId: '0x7a6a' }])).rejects.toMatchObject({ code: 4100 });
    await expect(ask('wallet_switchEthereumChain', [{ chainId: '0x7a6b' }])).rejects.toMatchObject({ code: 4902 });
  });
  it('已有的链不弹窗，也不采用网站给的 RPC', async () => {
    await connect();
    await expect(ask('wallet_addEthereumChain', [add({ chainId: '0x7a6a' })])).resolves.toBeNull();
    expect(create).not.toHaveBeenCalled();
    expect(m.getChainId).not.toHaveBeenCalled();
    expect((await conn())?.networkId).toBe('eip155:31338');
  });
  it('新的链经用户批准并实测链 ID 后才添加、切换', async () => {
    await connect();
    const { result, id } = await open('wallet_addEthereumChain', [add()]);
    m.getChainId.mockResolvedValueOnce(1);
    await expect(dapp.answerConnect(id, true, undefined)).rejects.toThrow('CHAIN_ID_MISMATCH');
    expect((await conn())?.networkId).toBe('eip155:31337');
    m.getChainId.mockResolvedValueOnce(31339);
    await dapp.answerConnect(id, true, undefined);
    await expect(result).resolves.toBeNull();
    expect((await conn())?.networkId).toBe('eip155:31339');
  });
  it('用户拒绝时不添加', async () => {
    const { result, id } = await open('wallet_addEthereumChain', [add()], 'https://reject-add.invalid');
    await dapp.answerConnect(id, false, undefined);
    await expect(result).rejects.toMatchObject({ code: 4001 });
    await expect(ask('wallet_switchEthereumChain', [{ chainId: '0x7a6b' }])).rejects.toMatchObject({ code: 4902 });
  });
  it('连接的是保险箱时，不能换到没有该保险箱的网络', async () => {
    await connect('eip155:31337', [T]);
    m.vaults.mockResolvedValue([{ address: T, chainId: 31337 }]);
    await expect(ask('wallet_switchEthereumChain', [{ chainId: '0x7a6a' }])).rejects.toMatchObject({ code: 4200 });
    await expect(dapp.switchConnectionNetwork(origin, 'eip155:31338')).rejects.toThrow('VAULT_OTHER_NETWORK');
  });
  it.each([
    [{ chainId: 'x' }], [{ chainId: '0x0' }], [{ chainName: '' }], [{ nativeCurrency: { symbol: 'G', decimals: 6 } }],
    [{ rpcUrls: ['http://rpc.invalid'] }], [{ rpcUrls: ['http://127.0.0.1:8545'] }], [{ rpcUrls: ['https://localhost:1'] }], [{ rpcUrls: undefined }],
  ])('拒绝不合格的参数 %j', (over) => {
    expect(() => parseSiteNetwork(add(over), origin)).toThrow();
  });
  it('本机网站可以用本机 RPC；浏览器地址只收 https', () => {
    expect(parseSiteNetwork(add({ rpcUrls: ['http://127.0.0.1:8545'], blockExplorerUrls: ['javascript:alert(1)', 'https://scan.invalid/'] }), 'http://localhost:3000'))
      .toMatchObject({ rpcUrl: 'http://127.0.0.1:8545', explorerUrl: 'https://scan.invalid' });
  });
});

describe('授权与限制', () => {
  it.each(['address', 'network'])('更换授权 %s 后不能再用旧窗口覆盖', async (field) => {
    await connect();
    const { id, result } = await open('wallet_requestPermissions', [{ eth_accounts: {} }]);
    if (field === 'address') await dapp.switchConnection(origin, 1);
    else await dapp.switchConnectionNetwork(origin, 'eip155:31338');
    const changed = await conn();
    await expect(result).rejects.toMatchObject({ code: 4100 });
    await expect(dapp.answerConnect(id, true, 0)).rejects.toThrow('UNKNOWN_REQUEST');
    expect(await conn()).toEqual(changed);
  });

  it('在写入授权前再次核对 Hydoria 网络，变更后必须按新网络确认', async () => {
    const { dappNetworkInfo } = await import('../../background/hydoria');
    vi.mocked(dappNetworkInfo).mockResolvedValue({ ...chain(1), kind: 'local', gateway: 'http://localhost', evmChainId: 1, chainDomain: 'new', protocolDomain: 'p', nativeAsset: 'a' });
    const { id, result } = await open('eth_requestAccounts');
    await expect(dapp.answerConnect(id, true, 0, undefined, 'old')).rejects.toThrow('HYDORIA_NETWORK_CHANGED');
    expect(await conn()).toBeUndefined();
    await dapp.answerConnect(id, true, 0, undefined, 'new');
    await expect(result).resolves.toEqual([A]);
  });

  it('重新选择账户会弹窗：批准后换账户，拒绝则保留原授权', async () => {
    await connect('eip155:31338');
    const first = await open('wallet_requestPermissions', [{ eth_accounts: {} }]);
    await dapp.answerConnect(first.id, false, undefined);
    await expect(first.result).rejects.toMatchObject({ code: 4001 });
    expect((await conn())?.accounts).toEqual([A]);
    const next = await open('wallet_requestPermissions', [{ eth_accounts: {} }]);
    await dapp.answerConnect(next.id, true, 1);
    await expect(next.result).resolves.toEqual([{ invoker: origin, parentCapability: 'eth_accounts', caveats: [{ type: 'restrictReturnedAccounts', value: [B] }] }]);
    expect(await conn()).toMatchObject({ accounts: [B], networkId: 'eip155:31338' });
  });
  it('一分钟内拒绝 3 次后暂停弹窗；不弹窗的成功请求不能清零；其他网站不受影响', async () => {
    const spam = 'https://spam.invalid';
    await connect('eip155:31337', [A], spam);
    for (let i = 0; i < 3; i++) {
      const { result, id } = await open('wallet_requestPermissions', [{ eth_accounts: {} }], spam);
      await dapp.answerConnect(id, false, undefined);
      await expect(result).rejects.toMatchObject({ code: 4001 });
      await expect(ask('eth_requestAccounts', [], spam)).resolves.toEqual([A]);
    }
    await expect(ask('wallet_requestPermissions', [{ eth_accounts: {} }], spam)).rejects.toMatchObject({ code: -32005 });
    await open('eth_requestAccounts', [], 'https://calm.invalid');
  });
  it('加代币：符号和精度取自链上', async () => {
    await connect();
    m.meta.mockResolvedValue({ symbol: 'REAL', decimals: 6 });
    const { id } = await open('wallet_watchAsset', { type: 'ERC20', options: { address: T, symbol: 'FAKE', decimals: 2 } });
    expect(dapp.getConnectRequest(id)).toMatchObject({ kind: 'watchAsset', token: { address: T, symbol: 'REAL', decimals: 6 } });
    await dapp.answerConnect(id, false, undefined);
    await expect(ask('wallet_watchAsset', { type: 'ERC721', options: { address: T } })).rejects.toMatchObject({ code: 4200 });
  });
});

describe('交易与错误', () => {
  it('nonce 和手续费交给计划检查；nonce 不受支持时返回参数错误', async () => {
    await connect();
    m.proposeTx.mockRejectedValue(new Error('NONCE_UNSUPPORTED'));
    await expect(ask('eth_sendTransaction', [{ from: A, to: B, nonce: '0x2', maxFeePerGas: '0x1' }])).rejects.toMatchObject({ code: -32602 });
    expect(m.proposeTx).toHaveBeenCalledWith(expect.objectContaining({ nonceHint: 2n, siteFeeIgnored: true }));
    await expect(ask('eth_sendTransaction', [{ from: A, to: B, authorizationList: [] }])).rejects.toMatchObject({ code: 4200 });
  });
  it('保险箱提案已建立时不说成用户拒绝', async () => {
    await connect('eip155:31337', [T]);
    m.vaults.mockResolvedValue([{ address: T, chainId: 31337 }]);
    m.propose.mockResolvedValue({ id: '0xaa', done: Promise.resolve('') });
    await expect(ask('eth_sendTransaction', [{ from: T, to: B }])).rejects.toMatchObject({ code: dapp.VAULT_QUEUED, data: { status: 'queued', safeTxHash: '0xaa' } });
  });
  it('合约回滚数据交给网站；节点不能冒充钱包错误码', async () => {
    const fail = (rpcCode: number, data?: unknown) => Object.assign(new RpcError('RPC_ERROR', 'x'), { rpcCode, data });
    m.rpcAny.mockRejectedValueOnce(fail(3, '0xdead'));
    await expect(ask('eth_call', [{}])).rejects.toMatchObject({ code: 3, data: '0xdead' });
    m.rpcAny.mockRejectedValueOnce(fail(4001));
    await expect(ask('eth_call', [{}])).rejects.toMatchObject({ code: -32603 });
  });
  it('没有遗留计划', async () => expect(await getAll(STORES.plans)).toEqual([]));
});

describe('登录消息核对', () => {
  const text = (domain: string, over: { a?: string; c?: string } = {}) => `${domain} wants you to sign in with your Ethereum account:\n${over.a ?? A}\n\nURI: https://x\nVersion: 1\nChain ID: ${over.c ?? '1'}\nNonce: abcdefgh`;
  const codes = (s: string, at = origin) => assessPersonal(utf8ToHex(s), { origin: at, from: A, chainId: 1 }).findings.map((f) => `${f.code}:${f.level}`).slice(1);
  it.each([
    ['site.invalid', origin, true], ['https://site.invalid', origin, true], ['SITE.invalid', origin, true], ['http://site.invalid', origin, false],
    ['site.invalid.evil.invalid', origin, false], ['site.invalid@evil.invalid', origin, false], ['evil.invalid/site.invalid', origin, false],
    ['localhost:3000', 'http://localhost:3000', true], ['localhost', 'http://localhost:3000', false],
  ])('%s 对 %s：%s', (domain, at, ok) => {
    expect(signInMatchesOrigin(parseSignIn(text(domain))!, at)).toBe(ok);
  });
  it('分级：域名不符阻止，账户不符为高危，无法核对或链不同为升高', () => {
    expect(codes(text('site.invalid'))).toEqual([]);
    expect(codes(text('app.other.invalid'))).toEqual(['SIGN_IN_DOMAIN:blocked']);
    expect(codes(text('site.invalid', { a: B }))).toEqual(['SIGN_IN_ACCOUNT:high']);
    expect(codes(text('site.invalid', { c: '5' }))).toEqual(['SIGN_IN_CHAIN:elevated']);
    expect(codes(` ${text('app.other.invalid')}`)).toEqual(['SIGN_IN_MALFORMED:elevated']);
    expect(codes('A'.repeat(4001))).toEqual(['LONG_MESSAGE:elevated']);
  });
});

describe('模拟资产变化', () => {
  const pad = (x: string) => '0x' + x.replace('0x', '').padStart(64, '0');
  const P = '0x' + 'dd'.repeat(20);
  const N = '0x' + 'ee'.repeat(20);
  const TR = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const AP = '0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925';
  const log = (address: string, topics: string[], v: bigint) => ({ address, topics, data: pad(v.toString(16)) });
  const sim = (logs: unknown[], status = '0x1') => parseSimulation([{ calls: [{ status, logs }] }], A);
  it('汇总原生币、代币、NFT 与授权', () => {
    expect(sim([
      log(N, [TR, pad(A), pad(P)], 5n), log(T, [TR, pad(P), pad(A)], 9n), log(T, [TR, pad(A), pad(P)], 2n), log(T, [TR, pad(P), pad(B)], 100n),
      { address: T, topics: [TR, pad(P), pad(A), pad('7')], data: '0x' }, log(T, [AP, pad(A), pad(P)], 1n),
    ])).toEqual({ native: '-5', tokens: [{ token: T, amount: '7' }], nfts: [{ token: T, id: '7', amount: '1', out: false }], approvals: [{ token: T, spender: P }] });
    expect(sim([log(T, [AP, pad(A), pad(P)], 1n), log(T, [AP, pad(A), pad(P)], 0n)])!.approvals).toEqual([]);
    expect(sim([], '0x0')).toBeNull();
    expect(() => sim([{ address: T, topics: [TR, pad(A), pad(P)], data: '0x' }])).toThrow();
  });
  const none: SimChanges = { native: '0', tokens: [], nfts: [], approvals: [] };
  const level = (changes: SimChanges | undefined, over: Partial<Simulation> = {}) =>
    assessTx({ decoded: { chainId: 1, from: A, to: P, value: '0', data: '0x12345678', nonce: 0 } as never, expectedChainId: 1, toIsContract: true, expiresAt: 2, now: 1, externalSource: false,
      simulation: { status: 'ok', crossCheck: 'consistent', ...over, changes } as Simulation, addressCtx: { recipients: [], ownAccounts: [], history: [] } })
      .findings.find((f) => /UNDECODED|SIMULATED/.test(f.code))?.level;
  it('看不懂的调用按模拟结果说明，不标高危', () => {
    const t = (amount: string) => [{ token: T, amount }] as SimChanges['tokens'];
    for (const c of [{ ...none, native: '-1', tokens: t('5') }, { ...none, native: '-1' }, none, undefined, { ...none, approvals: [{ token: T, spender: P }] }]) expect(level(c)).toBe('elevated');
  });
  it('授权对象：撤销不算；普通账户和 EIP-7702 账户算，合约不算；查不到不提示', async () => {
    const w = (x: string) => x.replace('0x', '').padStart(64, '0');
    expect(txSpenders('0x095ea7b3' + w(P) + w('5'))).toEqual([P]);
    expect(txSpenders('0x095ea7b3' + w(P) + w('0'))).toEqual([]);
    expect(txSpenders('0x12345678', { ...none, approvals: [{ token: T, spender: P }] })).toEqual([P]);
    expect(permitSpenders(JSON.stringify({ primaryType: 'Permit', message: { spender: P } }))).toEqual([P]);
    expect(permitSpenders(JSON.stringify({ primaryType: 'Mail', message: { spender: P } }))).toEqual([]);
    const check = (code: string) => { m.rpcAny.mockResolvedValueOnce(code); return anyAccount(chain(1), [P]); };
    expect([await anyAccount(chain(1), []), await check('0x'), await check('0xef0100' + 'ab'.repeat(20)), await check('0x6001')]).toEqual([undefined, true, true, undefined]);
    m.rpcAny.mockRejectedValueOnce(new Error('down'));
    expect(await anyAccount(chain(1), [P])).toBeUndefined();
  });
});
