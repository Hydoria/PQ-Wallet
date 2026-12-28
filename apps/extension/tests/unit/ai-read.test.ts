// AI 只读查询：授权一览、转账前模拟、单笔详情、代币信息、地址核对。
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeCall, encodeApprove, encodePermit2Approve, encodeSetApprovalForAll, encodeTransfer } from '../../lib/abi';
import type { Execution } from '../../lib/types';
import { decodeSignedEip1559 } from '../../lib/signed-evm';
import { describeAddress, listApprovals, simulateTransfer, tokenInfo, txDetail } from '../../background/ai-read';
import { runTool } from '../../background/tools';
import { validatePage } from '../../lib/page-dsl';
import { SCOPE_TOOLS } from '../../lib/ai-scope';
import { TOOLS } from '../../lib/ai-tools';
import { RpcError } from '../../lib/rpc';
import { STORES, clear, put } from '../../lib/db';
import { prepare } from '../../background/web';

const ME = '0x' + 'a1'.repeat(20);
const OTHER = '0x' + 'b2'.repeat(20);
const TOKEN = '0x' + 'c3'.repeat(20);
const SPENDER = '0x' + 'd4'.repeat(20);
const SPENDER2 = '0x' + 'e5'.repeat(20);
const FRIEND = '0x1234' + '00'.repeat(16) + 'abcd';
const TWIN = '0x1234' + 'ff'.repeat(16) + 'abcd';
const net = { id: 'eip155:1', chainId: 1, name: 'Testnet', rpcUrls: ['https://rpc.test'], nativeSymbol: 'ETH', testnet: true };

const m = vi.hoisted(() => ({
  history: [] as unknown[],
  polled: 0,
  rpc: { getBalance: vi.fn(), suggestFees: vi.fn(), estimateGas: vi.fn(), ethCall: vi.fn(), rpcAny: vi.fn(), getCode: vi.fn(), blockNumber: vi.fn() },
}));
vi.mock('../../lib/rpc', async (original) => ({ ...(await original<object>()), ...m.rpc }));
vi.mock('../../lib/core', () => ({ loadCore: async () => ({ evm_checksum_address: (s: string) => s }) }));
vi.mock('../../background/settings', async (original) => ({
  ...(await original<object>()),
  accounts: async () => [{ index: 0, label: '账户 1', address: '0x' + 'a1'.repeat(20) }, { index: 1, label: '账户 2', address: '0x' + 'b2'.repeat(20) }],
  tokens: async () => [{ networkId: 'eip155:1', address: '0x' + 'c3'.repeat(20), symbol: 'USDT', decimals: 6, addedAt: 0 }],
  allNetworks: async () => [{ id: 'eip155:1', chainId: 1, name: 'Testnet', rpcUrls: ['https://rpc.test'], nativeSymbol: 'ETH', testnet: true }],
}));
vi.mock('../../background/assets', async (original) => ({
  ...(await original<object>()),
  recipients: async () => [{ address: '0x1234' + '00'.repeat(16) + 'abcd', label: '小王', addedAt: 0, uses: 1 }],
}));
vi.mock('../../background/executor', async (original) => ({
  ...(await original<object>()),
  history: async () => m.history,
  pollExecutions: async () => {
    m.polled++;
  },
}));

// 最小 RLP 编码：只用来拼测试用的已签交易
const strip = (h: string) => h.replace(/^0x/, '');
function item(h: string): string {
  const b = strip(h);
  const n = b.length / 2;
  if (n === 1 && parseInt(b, 16) < 0x80) return b;
  if (n <= 55) return (0x80 + n).toString(16).padStart(2, '0') + b;
  const l = n.toString(16).padStart(n > 255 ? 4 : 2, '0');
  return (0xb7 + l.length / 2).toString(16) + l + b;
}
function signed(to: string | null, value: string, data: string): `0x${string}` {
  const body = ['01', '05', '3b9aca00', '77359400', '5208', to ?? '', value, data, null, '01', 'aa'.repeat(32), 'bb'.repeat(32)].map((x) => (x === null ? 'c0' : item(x))).join('');
  const n = body.length / 2;
  const l = n.toString(16).padStart(n > 255 ? 4 : 2, '0');
  return `0x02${n <= 55 ? (0xc0 + n).toString(16) : (0xf7 + l.length / 2).toString(16) + l}${body}`;
}
function exec(patch: Partial<Execution>): Execution {
  return { planId: 'aaaaaaaa-0000', digest: '0x01', networkId: net.id, chainId: 1, from: ME, nonce: 3, raw: signed(OTHER, '0de0b6b3a7640000', ''), txHash: '0xcd', status: 'finalized', attempts: 0, createdAt: 1_700_000_000_000, updatedAt: 0, requestedBy: { kind: 'wallet-ui' }, ...patch } as Execution;
}
const word = (v: bigint) => `0x${v.toString(16).padStart(64, '0')}`;

/** 工具入口直接读数据库里的交易记录（它和执行模块互相引用，替身换不进去），所以两边都放一份 */
async function setHistory(list: Execution[]) {
  m.history = list;
  await clear(STORES.executions);
  for (const e of list) await put(STORES.executions, e);
}

beforeEach(async () => {
  await clear(STORES.executions);
  m.history = [];
  m.polled = 0;
  for (const f of Object.values(m.rpc)) f.mockReset();
  m.rpc.getBalance.mockResolvedValue({ value: 10n ** 18n, crossCheck: 'consistent' });
  m.rpc.suggestFees.mockResolvedValue({ baseFee: 10n ** 9n, maxPriorityFeePerGas: 10n ** 9n, maxFeePerGas: 3n * 10n ** 9n });
  m.rpc.estimateGas.mockResolvedValue(21000n);
  m.rpc.getCode.mockResolvedValue('0x');
  m.rpc.blockNumber.mockResolvedValue(110n);
});

describe('已签交易解码', () => {
  it('读出原生币转账和代币授权的 to、value、data', () => {
    expect(decodeSignedEip1559(signed(OTHER, '0de0b6b3a7640000', ''))).toEqual({ to: OTHER, value: 10n ** 18n, data: '0x' });
    const d = decodeSignedEip1559(signed(TOKEN, '', encodeApprove(SPENDER, 5n)));
    expect(d).toEqual({ to: TOKEN, value: 0n, data: encodeApprove(SPENDER, 5n) });
    expect(decodeSignedEip1559(signed(null, '', '0x6000'))?.to).toBeNull();
  });
  it('格式不对一律返回 null：旧式交易、截断、多余字节、乱码', () => {
    const ok = signed(OTHER, '01', '');
    for (const bad of ['0xf86c01', ok.slice(0, -2), `${ok}00`, '0x02zz', '0x', '0x02', 'nope']) expect(decodeSignedEip1559(bad)).toBeNull();
  });
});

describe('授权一览', () => {
  const NFT = '0x' + '7a'.repeat(20);
  const P2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
  const pad = (a: string) => strip(word(BigInt(a)));
  /** 按查询的主题分别给记录；null 表示节点拒绝 */
  const logsBy = (by: { erc20?: unknown; erc20Added?: unknown; nft?: unknown; permit2?: unknown }) =>
    m.rpc.rpcAny.mockImplementation(async (_n: unknown, _m: string, [f]: [{ address?: unknown; topics: unknown[] }]) => {
      const t0 = f.topics[0];
      const r = Array.isArray(t0) ? by.permit2 : String(t0).startsWith('0x1730') ? by.nft : f.address ? by.erc20Added : by.erc20;
      if (r === null || r === undefined) throw new Error('range too large');
      return r;
    });

  it('三类都查：代币、NFT 全部授权、Permit2；读当前状态，失效的不列；无限和全部排前面', async () => {
    m.history = [
      exec({ raw: signed(TOKEN, '', encodeApprove(SPENDER, 5n)) }),
      exec({ planId: 'bbbb', from: OTHER, raw: signed(TOKEN, '', encodeApprove(SPENDER2, 5n)) }),
      exec({ planId: 'cccc' }),
      exec({ planId: 'dddd', raw: signed(NFT, '', encodeSetApprovalForAll(SPENDER, true)) }),
      exec({ planId: 'eeee', raw: signed(P2, '', encodePermit2Approve(TOKEN, SPENDER2, 9n, 99n)) }),
    ];
    logsBy({
      // 别处发起的代币授权；4 个主题的是单个 NFT 的授权，不算；格式不对的丢弃
      erc20: [{ address: OTHER, topics: ['0x8c5b', word(BigInt(ME)), word(BigInt(SPENDER2))] }, { address: NFT, topics: ['0x8c5b', word(BigInt(ME)), word(BigInt(SPENDER)), word(1n)] }, { address: TOKEN, topics: ['0x8c5b', word(BigInt(ME)), '0xbad'] }],
      nft: [{ address: OTHER, topics: ['0x1730', word(BigInt(ME)), word(BigInt(SPENDER2))] }],
      permit2: [],
    });
    const future = BigInt(Math.floor(Date.now() / 1000) + 3600);
    m.rpc.ethCall.mockImplementation(async (_n: unknown, tx: { to: string; data: string }) => {
      if (tx.data.startsWith('0xe985e9c5')) return word(tx.to === NFT ? 1n : 0n); // NFT：只有本钱包发出的那条还有效
      if (tx.data.startsWith('0x927da105')) return `${word(3_000_000n)}${strip(word(future))}${strip(word(0n))}`;
      if (tx.data.startsWith('0xdd62ed3e')) return tx.to === TOKEN && tx.data.endsWith(pad(SPENDER)) ? word(2_500_000n) : tx.to === OTHER ? word((1n << 256n) - 1n) : word(0n);
      return word(18n); // decimals
    });
    const r = await listApprovals(0, net);
    expect(r.complete).toBe(true);
    expect(r.items.map((x) => [x.kind, x.token, x.spender, x.unlimited, x.allowance, x.foundBy])).toEqual([
      ['nft', NFT, SPENDER, true, '该合约下的全部 NFT', 'wallet-history'],
      ['erc20', OTHER, SPENDER2, true, '无限', 'chain-log'],
      ['erc20', TOKEN, SPENDER, false, '2.5', 'wallet-history'],
      ['permit2', TOKEN, SPENDER2, false, '3', 'wallet-history'],
    ]);
    expect(r.items[3]!.expires).toBe(new Date(Number(future) * 1000).toISOString());
    expect(r.items[2]!.since).toBe(new Date(1_700_000_000_000).toISOString());
    expect(JSON.stringify(r)).not.toContain(ME);
    // 查链上记录时只按本账户过滤；Permit2 只查 Permit2 合约
    for (const c of m.rpc.rpcAny.mock.calls) expect(c[2][0].topics[1]).toBe(word(BigInt(ME)));
    expect(m.rpc.rpcAny.mock.calls.find((c) => Array.isArray(c[2][0].topics[0]))![2][0].address).toBe(P2);
  });
  it('Permit2 过期或额度为 0 的不列', async () => {
    m.history = [exec({ raw: signed(P2, '', encodePermit2Approve(TOKEN, SPENDER, 9n, 99n)) })];
    logsBy({ erc20: [], nft: [], permit2: [] });
    m.rpc.ethCall.mockResolvedValue(`${word(3_000_000n)}${strip(word(100n))}${strip(word(0n))}`);
    expect((await listApprovals(0, net)).items).toEqual([]);
  });
  it('节点不让查全部记录：退回到只查已添加的代币，并照实说明查不到什么', async () => {
    m.history = [exec({ raw: signed(TOKEN, '', encodeApprove(SPENDER, 1n)) })];
    logsBy({ erc20: null, erc20Added: [{ address: TOKEN, topics: ['0x8c5b', word(BigInt(ME)), word(BigInt(SPENDER2))] }], nft: null, permit2: [] });
    m.rpc.ethCall.mockResolvedValue(word((1n << 256n) - 1n));
    const r = await listApprovals(0, net);
    expect(r.items.map((x) => x.spender)).toEqual([SPENDER, SPENDER2]);
    expect(r.items[0]).toMatchObject({ unlimited: true, allowance: '无限' });
    expect(r.complete).toBe(false);
    expect(r.coverage).toMatch(/未添加的代币上由别处发起的授权、由别处发起的 NFT 授权$/);
    logsBy({});
    expect((await listApprovals(0, net)).coverage).toMatch(/由别处发起的代币授权、由别处发起的 NFT 授权、由别处发起的 Permit2 授权/);
  });
  it('撤销意图按类型生成对应的调用，都只是归零或取消', () => {
    expect(decodeCall(encodeSetApprovalForAll(SPENDER, false))).toEqual({ kind: 'setApprovalForAll', operator: SPENDER, approved: false });
    expect(decodeCall(encodePermit2Approve(TOKEN, SPENDER, 0n, 0n))).toEqual({ kind: 'permit2-approve', token: TOKEN, spender: SPENDER, amount: 0n, expiration: 0n });
    const def = TOOLS.find((t) => t.name === 'createRevokeApprovalIntent')!;
    expect((def.parameters.properties!.kind as { enum: string[] }).enum).toEqual(['erc20', 'nft', 'permit2']);
  });
});

describe('转账前模拟', () => {
  it('正常情况给出手续费和转账后余额，并注明只是估算', async () => {
    const r = await simulateTransfer({ accountIndex: 0, to: OTHER, amount: '0.5', asset: 'native' }, net);
    expect(r.outcome).toBe('likely-ok');
    expect(r.feeMax).toBe('0.000063 ETH');
    expect(r.balanceAfterAtLeast.ETH).toBe('0.499937');
    expect(r.note).toMatch(/估算.*确认窗口/);
    expect(r.recipient.ownAccount).toBe('账户 2');
    expect(JSON.stringify(r)).not.toContain(OTHER);
  });
  it('余额不足、不够付手续费、合约拒绝、节点没回应，分别照实报告', async () => {
    expect((await simulateTransfer({ accountIndex: 0, to: OTHER, amount: '2', asset: 'native' }, net)).outcome).toBe('would-fail');
    expect(m.rpc.estimateGas).not.toHaveBeenCalled();
    expect(await simulateTransfer({ accountIndex: 0, to: OTHER, amount: '1', asset: 'native' }, net)).toMatchObject({ outcome: 'would-fail', reason: '余额不够付手续费' });
    m.rpc.estimateGas.mockRejectedValue(new RpcError('RPC_ERROR', 'execution reverted: paused'));
    m.rpc.ethCall.mockResolvedValue(word(9_000_000n));
    expect(await simulateTransfer({ accountIndex: 0, to: OTHER, amount: '1', asset: TOKEN }, net)).toMatchObject({ outcome: 'would-fail', reason: 'execution reverted: paused', asset: 'USDT' });
    m.rpc.estimateGas.mockRejectedValue(new Error('timeout'));
    expect((await simulateTransfer({ accountIndex: 0, to: OTHER, amount: '0.1', asset: 'native' }, net)).outcome).toBe('unknown');
    await expect(simulateTransfer({ accountIndex: 0, to: OTHER, amount: '1', asset: SPENDER }, net)).rejects.toThrow('UNKNOWN_ASSET');
  });
  it('代币转账用代币精度，模拟的是 transfer 调用', async () => {
    m.rpc.ethCall.mockResolvedValue(word(9_000_000n));
    m.rpc.estimateGas.mockResolvedValue(50_000n);
    const r = await simulateTransfer({ accountIndex: 0, to: OTHER, amount: '1.5', asset: TOKEN }, net);
    expect(m.rpc.estimateGas.mock.calls[0]![1]).toMatchObject({ to: TOKEN, value: 0n, data: encodeTransfer(OTHER, 1_500_000n) });
    expect(r.balanceAfterAtLeast.USDT).toBe('7.5');
    expect(r.gasLimit).toBe('60000');
  });
});

describe('地址核对', () => {
  it('认出已保存的收款人；首尾相同的另一个地址给出仿冒提醒', async () => {
    expect(await describeAddress(FRIEND, net, 0)).toMatchObject({ savedRecipient: '小王', warning: null });
    const t = await describeAddress(TWIN, net, 0);
    expect(t.savedRecipient).toBeNull();
    expect(t.warning).toMatch(/小王.*仿冒/);
  });
  it('普通 ERC-20 转账必须匹配实际 Transfer，清理原文后仍绑定区块', async () => {
    const { paymentEvidence } = await import('../../lib/payment-evidence');
    const blockHash = word(8n);
    const e = exec({ counterparty: SPENDER, raw: signed(TOKEN, '', encodeTransfer(SPENDER, 7n)), blockHash });
    const event = { address: TOKEN, data: word(7n), topics: [
      '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', word(BigInt(ME)), word(BigInt(SPENDER)),
    ] };
    const receipt = { status: '0x1' as const, blockHash, blockNumber: '0x8', transactionHash: e.txHash,
      gasUsed: '0x1', effectiveGasPrice: '0x1', logs: [event] };
    expect(paymentEvidence(e, { ...receipt, logs: [] })).toBeUndefined();
    expect(paymentEvidence(e, { ...receipt, logs: [{ ...event, data: word(6n) }] })).toBeUndefined();
    const proof = paymentEvidence(e, receipt);
    expect(proof).toMatchObject({ asset: 'erc20', payer: ME, recipient: SPENDER, token: TOKEN, amount: '7' });
    const pruned = { ...e, paymentEvidence: proof, raw: '0x' as const };
    m.history = [e, pruned, { ...pruned, blockHash: word(9n) }];
    expect((await describeAddress(SPENDER, net, 0)).paidBefore).toBe(1);
  });
  it('统计以前成功付过几次；合约地址标出', async () => {
    const paid = { counterparty: SPENDER, raw: signed(SPENDER, '01', '') };
    m.history = [exec(paid), exec({ ...paid, status: 'failed' }), exec({ ...paid, from: OTHER }),
      exec({ ...paid, chainId: 56 }), exec({ ...paid, status: 'included' }),
      exec({ ...paid, raw: signed(SPENDER, '', '') }), exec({ ...paid, raw: signed(TOKEN, '', encodeApprove(SPENDER, 1n)) })];
    m.rpc.getCode.mockResolvedValue('0x6000');
    expect(await describeAddress(SPENDER, net, 0)).toMatchObject({ paidBefore: 1, isContract: true });
  });
});

describe('单笔交易详情', () => {
  it('还在等待的交易先查一次最新状态；已确认的不查', async () => {
    m.history = [exec({ status: 'submitted' })];
    const r = await txDetail(undefined, () => true);
    expect(m.polled).toBe(1);
    expect(r).toMatchObject({ id: 'aaaaaaaa', pending: true, statusText: '已广播，等待上链', kind: '原生币转账', amount: '1 ETH', nonce: 3 });
    m.history = [exec({ status: 'finalized', blockNumber: 101 })];
    expect(await txDetail('aaaaaaaa', () => true)).toMatchObject({ pending: false, confirmations: 10, block: 101 });
    expect(m.polled).toBe(1);
  });
  it('只能看范围内的记录；编号不存在时报错', async () => {
    m.history = [exec({})];
    await expect(txDetail('aaaaaaaa', () => false)).rejects.toThrow('UNKNOWN_TRANSACTION');
    await expect(txDetail('ffffffff', () => true)).rejects.toThrow('UNKNOWN_TRANSACTION');
    await expect(txDetail(undefined, () => false)).rejects.toThrow('NO_TRANSACTIONS');
  });
  it('代币授权显示代币、被授权方和额度', async () => {
    m.history = [exec({ raw: signed(TOKEN, '', encodeApprove(SPENDER, 2_000_000n)) })];
    expect(await txDetail(undefined, () => true)).toMatchObject({ kind: '代币授权', amount: '2 USDT', token: TOKEN, spender: SPENDER });
  });
});

describe('代币信息', () => {
  it('读链上精度和符号，与钱包保存的不一致时提醒', async () => {
    m.rpc.getCode.mockResolvedValue('0x6000');
    m.rpc.ethCall.mockImplementation(async (_n: unknown, tx: { data: string }) => (tx.data === '0x313ce567' ? word(18n) : `0x${'0'.repeat(62)}20${'0'.repeat(62)}04${Buffer.from('USDT').toString('hex').padEnd(64, '0')}`));
    const r = await tokenInfo(TOKEN, net);
    expect(r).toMatchObject({ symbolOnChain: 'USDT', decimals: 18, added: true, savedAs: { symbol: 'USDT', decimals: 6 } });
    expect(r.warnings?.join()).toMatch(/保存的精度是 6，链上现在是 18/);
  });
  it('没有合约的地址直接说明不是代币', async () => {
    expect(await tokenInfo(OTHER, net)).toMatchObject({ isContract: false });
  });
});

describe('权限边界', () => {
  it('新增的工具全部是只读级；完整地址不能经通用入口取得（自定义页面拿不到）', async () => {
    for (const n of ['listApprovals', 'simulateTransfer', 'getTransaction', 'getTokenInfo', 'checkAddress', 'getFullAddresses']) {
      expect(TOOLS.find((t) => t.name === n)?.level).toBe('read');
      expect(SCOPE_TOOLS.evm).toContain(n);
    }
    await expect(runTool('getFullAddresses', { accountIndex: 0 }, { kind: 'custom-page', origin: 'page:x' }, new Set(['getFullAddresses']))).rejects.toThrow('TOOL_NOT_ALLOWED');
    for (const chain of ['vault', 'btc', 'hydoria'] as const) expect(SCOPE_TOOLS[chain]).not.toContain('getFullAddresses');
  });
  it('收款人列表和交易记录仍然只给短标签', async () => {
    await setHistory([exec({ counterparty: FRIEND })]);
    const all = new Set(['listRecipients', 'getHistory', 'getTransaction']);
    const src = { kind: 'chat' as const, origin: 'chat' };
    const out = JSON.stringify([await runTool('listRecipients', {}, src, all), await runTool('getHistory', {}, src, all), await runTool('getTransaction', {}, src, all)]);
    expect(out).toContain('0x1234…abcd');
    expect(out).not.toContain(FRIEND);
    expect(out).not.toContain(ME);
    expect(out).not.toContain('0xcd');
  });
  it('网址里带着账户地址或交易哈希的联网请求：标为带钱包数据，信任的网站也不能免问', async () => {
    const hash = `0x${'9f'.repeat(32)}`;
    await setHistory([exec({ txHash: hash as `0x${string}` })]);
    for (const url of [`https://etherscan.io/tx/${hash}`, `https://etherscan.io/address/${ME}`, `https://etherscan.io/address/${ME.slice(2).toUpperCase()}`]) {
      const p = await prepare({ url });
      expect(p.assessment.findings, url).toContain('CARRIES_WALLET_DATA');
      expect(p.ask).toBe(true);
    }
    expect((await prepare({ url: 'https://etherscan.io/gastracker' })).assessment.findings).not.toContain('CARRIES_WALLET_DATA');
  });
  it('自定义页面的交易记录只含保存时选定的账户', async () => {
    await setHistory([exec({}), exec({ planId: 'bbbbbbbb-1', from: OTHER })]);
    const src = { kind: 'custom-page' as const, origin: 'page:x' };
    const r = await runTool('getHistory', {}, src, new Set(['getHistory']), undefined, [1]);
    expect((r.data as { id: string }[]).map((x) => x.id)).toEqual(['bbbbbbbb']);
    await expect(runTool('getTransaction', { id: 'aaaaaaaa' }, src, new Set(['getTransaction']), undefined, [1])).rejects.toThrow('UNKNOWN_TRANSACTION');
  });
});

describe('页面：新数据源、多列、键值列表、条件展示', () => {
  const page = (layout: unknown[], dataSources: unknown[] = [{ id: 'ap', tool: 'listApprovals' }, { id: 'tx', tool: 'getTransaction', params: { id: 'aaaaaaaa' } }]) => ({ schemaVersion: '0.1', title: '授权一览', layout, dataSources });
  it('合法的授权一览页通过', () => {
    const v = validatePage(page([
      { type: 'columns', columns: [[{ type: 'stat', label: '授权数', source: 'ap', field: 'rowCount' }], [{ type: 'kv', source: 'tx', rows: [{ key: 'statusText', label: '状态' }] }]] },
      { type: 'text', text: '没有授权', when: { source: 'ap', is: 'empty' } },
      { type: 'table', source: 'ap', columns: [{ key: 'symbol', label: '代币' }, { key: 'spender', label: '被授权方' }], when: { source: 'ap', is: 'notEmpty' } },
    ]));
    expect(v).toMatchObject({ ok: true });
  });
  it('拒绝：多列再套多列、条件引用不存在的数据源、条件里写表达式、不认识的数据源、能写链的数据源', () => {
    const col = { type: 'columns', columns: [[{ type: 'text', text: 'a' }], [{ type: 'text', text: 'b' }]] };
    expect(validatePage(page([{ type: 'columns', columns: [[col], [{ type: 'text', text: 'b' }]] }])).ok).toBe(false);
    expect(validatePage(page([{ type: 'columns', columns: [[{ type: 'text', text: 'a' }]] }])).ok).toBe(false);
    expect(validatePage(page([{ type: 'text', text: 'x', when: { source: 'nope', is: 'empty' } }])).ok).toBe(false);
    expect(validatePage(page([{ type: 'columns', columns: [[{ type: 'text', text: 'a', when: { source: 'nope', is: 'empty' } }], [{ type: 'text', text: 'b' }]] }])).ok).toBe(false);
    expect(validatePage(page([{ type: 'text', text: 'x', when: { source: 'ap', is: 'rows > 3' } }])).ok).toBe(false);
    expect(validatePage(page([{ type: 'text', text: 'x', when: { source: 'ap', is: 'empty', expr: '1' } }])).ok).toBe(false);
    expect(validatePage(page([{ type: 'kv', source: 'missing', rows: [{ key: 'a', label: 'a' }] }])).ok).toBe(false);
    for (const tool of ['getFullAddresses', 'simulateTransfer', 'createTransferIntent', 'fetchUrl']) expect(validatePage(page([{ type: 'text', text: 'x' }], [{ id: 'd', tool }])).ok).toBe(false);
  });
});

describe('BNB simulation', () => {
  it('uses BNB units for native amounts, fees and balance changes', async () => {
    const bsc = { ...net, id: 'eip155:56', chainId: 56, name: 'BNB Smart Chain', nativeSymbol: 'BNB', testnet: false };
    m.rpc.suggestFees.mockResolvedValue({baseFee: 0n, maxPriorityFeePerGas: 50000000n, maxFeePerGas: 50000000n});
    const result = await simulateTransfer({ accountIndex: 0, to: OTHER, amount: '0.1', asset: 'native' }, bsc);
    expect(result.asset).toBe('BNB');
    expect(result.feeMax).toBe('0.00000105 BNB');
    expect(result.balanceNow).toEqual({BNB: '1'});
    expect(result.balanceAfterAtLeast).toEqual({BNB: '0.89999895'});
  });
});
