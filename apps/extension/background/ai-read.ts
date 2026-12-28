import { businessLabel } from '@/lib/business-label';
// AI 与自定义页面的只读查询：授权一览、转账前模拟、单笔交易详情、代币信息、地址核对。
// 这里的函数都不创建计划、不打开确认窗口、不写钱包数据；账户地址和收款人地址只给短标签。
import { SEL, decodeAbiString, decodeCall, encodeAllowance, encodeBalanceOf, encodeTransfer } from '../lib/abi';
import { isEvmAddress, lookalike, sameAddress } from '../lib/address-safety';
import { loadCore } from '../lib/core';
import type { Hex } from '../lib/hex';
import * as rpc from '../lib/rpc';
import { sanitizeText, symbolSuspicious } from '../lib/text-safety';
import type { Execution, Network, Token } from '../lib/types';
import { formatUnits, parseUnits } from '../lib/units';
import { recipients } from './assets';
import { history, pollExecutions } from './executor';
import { accounts, allNetworks, tokens } from './settings';
import { tr } from '@/lib/i18n';

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Approval(address indexed owner, address indexed spender, uint256 value) */
const APPROVAL_TOPIC = '0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925';
const UNLIMITED = 1n << 255n;
const MAX_APPROVALS = 20;

const topicOf = (a: string) => `0x${a.slice(2).toLowerCase().padStart(64, '0')}`;

async function account(index: number) {
  const acc = (await accounts()).find((a) => a.index === index);
  if (!acc) throw new Error('UNKNOWN_ACCOUNT');
  return acc;
}

/** 读已签的 EIP-1559 交易（0x02 开头）里的 to、value、data。格式不对就返回 null，不猜。 */
export function decodeSignedEip1559(raw: string): { to: string | null; value: bigint; data: string } | null {
  if (!/^0x02([0-9a-fA-F]{2})+$/.test(raw)) return null;
  const b = raw.slice(4);
  let pos = 0;
  const byte = () => {
    if (pos + 2 > b.length) throw new Error('RLP');
    const v = parseInt(b.slice(pos, pos + 2), 16);
    pos += 2;
    return v;
  };
  const len = (n: number) => {
    if (n > 4) throw new Error('RLP');
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 256 + byte();
    return v;
  };
  /** 读一项的头：返回内容长度和是否列表 */
  const head = () => {
    const p = byte();
    if (p < 0x80) {
      pos -= 2;
      return { list: false, size: 1 };
    }
    if (p < 0xb8) return { list: false, size: p - 0x80 };
    if (p < 0xc0) return { list: false, size: len(p - 0xb7) };
    if (p < 0xf8) return { list: true, size: p - 0xc0 };
    return { list: true, size: len(p - 0xf7) };
  };
  const str = () => {
    const h = head();
    if (h.list || pos + h.size * 2 > b.length) throw new Error('RLP');
    const v = b.slice(pos, pos + h.size * 2);
    pos += h.size * 2;
    return v;
  };
  try {
    const outer = head();
    if (!outer.list || pos + outer.size * 2 !== b.length) return null;
    for (let i = 0; i < 5; i++) str(); // chainId、nonce、优先费、最高费、gas
    const to = str();
    const value = str();
    const data = str();
    if (to.length !== 0 && to.length !== 40) return null;
    return { to: to ? `0x${to}` : null, value: value ? BigInt(`0x${value}`) : 0n, data: `0x${data}`.toLowerCase() };
  } catch {
    return null;
  }
}

/** 已签交易里的调用内容（从已签字节解码，不信任任何描述）。 */
async function signedCall(e: Execution): Promise<{ to: string | null; value: bigint; call: ReturnType<typeof decodeCall> | null } | null> {
  if (e.chain === 'btc' || typeof e.raw !== 'string') return null;
  const d = decodeSignedEip1559(e.raw);
  return d ? { to: d.to, value: d.value, call: d.to ? decodeCall(d.data) : null } : null;
}

async function chainDecimals(net: Network, token: string): Promise<number | null> {
  try {
    const n = Number(BigInt((await rpc.ethCall(net, { to: token, data: SEL.decimals as Hex })).slice(0, 66)));
    return Number.isInteger(n) && n >= 0 && n <= 36 ? n : null;
  } catch {
    return null;
  }
}

async function chainSymbol(net: Network, token: string): Promise<string | null> {
  try {
    const s = sanitizeText(decodeAbiString(await rpc.ethCall(net, { to: token, data: SEL.symbol as Hex })) ?? '', 16);
    return s || null;
  } catch {
    return null;
  }
}

/** Uniswap Permit2（各链同一地址） */
export const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
/** ApprovalForAll(address indexed owner, address indexed operator, bool approved) */
const APPROVAL_FOR_ALL_TOPIC = '0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31';
/** Permit2：Approval(owner, token, spender, uint160 amount, uint48 expiration) 与 Permit(owner, token, spender, ...) */
const PERMIT2_TOPICS = ['0xda9fa7c1b00402c17d0161b249b1ab8bbec047c5a52207b9c112deffd817036b', '0xc6a377bfc4eb120024a8ac08eef205be16b817020812c73223e81d1bdb9708ec'];
const SEL_IS_APPROVED_FOR_ALL = '0xe985e9c5';
const SEL_PERMIT2_ALLOWANCE = '0x927da105';
const UNLIMITED160 = 1n << 159n;

type ApprovalKind = 'erc20' | 'nft' | 'permit2';
interface Lead {
  kind: ApprovalKind;
  /** 代币或 NFT 合约 */
  token: string;
  spender: string;
  since: number | null;
  foundBy: 'wallet-history' | 'chain-log';
}
type Log = { address: string; topics: string[] };
const topicAddr = (t: unknown) => (typeof t === 'string' && /^0x0{24}[0-9a-fA-F]{40}$/.test(t) ? `0x${t.slice(26)}` : null);

async function logs(net: Network, filter: Record<string, unknown>): Promise<Log[] | null> {
  try {
    const r = await rpc.rpcAny<Log[]>(net, 'eth_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', ...filter }]);
    return Array.isArray(r) ? r.slice(-500) : [];
  } catch {
    return null;
  }
}

/**
 * 当前仍然有效的授权，三类：代币 approve、NFT 全部授权（setApprovalForAll）、Permit2。
 * 线索有两处：本钱包发出过的授权交易；链上的授权记录（节点不支持长区间查询时退回到只查已添加的代币，再不行就跳过）。
 * 每条线索都再读一次链上的当前状态，已经失效的不列出。
 */
export async function listApprovals(accountIndex: number, net: Network) {
  const acc = await account(accountIndex);
  const toks = await tokens(net.id);
  const found = new Map<string, Lead>();
  const add = (l: Lead) => {
    const k = `${l.kind}|${l.token.toLowerCase()}|${l.spender.toLowerCase()}`;
    const cur = found.get(k);
    if (!cur) found.set(k, l);
    else if (l.since !== null && (cur.since === null || l.since > cur.since)) cur.since = l.since;
  };
  for (const e of await history()) {
    if (e.chain === 'btc' || e.networkId !== net.id || !sameAddress(e.from, acc.address)) continue;
    const c = await signedCall(e);
    if (!c?.to || !c.call) continue;
    const base = { since: e.createdAt, foundBy: 'wallet-history' as const };
    if (c.call.kind === 'erc20-approve' || c.call.kind === 'erc20-increaseAllowance') add({ kind: 'erc20', token: c.to, spender: c.call.spender, ...base });
    else if (c.call.kind === 'setApprovalForAll') add({ kind: 'nft', token: c.to, spender: c.call.operator, ...base });
    else if (c.call.kind === 'permit2-approve' && sameAddress(c.to, PERMIT2)) add({ kind: 'permit2', token: c.call.token, spender: c.call.spender, ...base });
  }
  const me = topicOf(acc.address);
  const chain = { foundBy: 'chain-log' as const, since: null };
  // 代币：先不限合约查全部；节点拒绝就只查已添加的代币
  let erc20Scan: 'all' | 'added' | 'none' = 'all';
  let l = await logs(net, { topics: [APPROVAL_TOPIC, me] });
  if (l === null) {
    erc20Scan = 'none';
    if (toks.length) {
      l = await logs(net, { address: toks.slice(0, 30).map((t) => t.address), topics: [APPROVAL_TOPIC, me] });
      if (l !== null) erc20Scan = 'added';
    }
  }
  for (const x of l ?? []) {
    // 4 个主题的是单个 NFT 的授权（tokenId 也在主题里），不是代币额度
    const sp = x?.topics?.length === 3 ? topicAddr(x.topics[2]) : null;
    if (isEvmAddress(x?.address) && sp) add({ kind: 'erc20', token: x.address, spender: sp, ...chain });
  }
  const nftLogs = await logs(net, { topics: [APPROVAL_FOR_ALL_TOPIC, me] });
  for (const x of nftLogs ?? []) {
    const op = x?.topics?.length === 3 ? topicAddr(x.topics[2]) : null;
    if (isEvmAddress(x?.address) && op) add({ kind: 'nft', token: x.address, spender: op, ...chain });
  }
  const p2Logs = await logs(net, { address: PERMIT2, topics: [PERMIT2_TOPICS, me] });
  for (const x of p2Logs ?? []) {
    const tk = topicAddr(x?.topics?.[2]);
    const sp = topicAddr(x?.topics?.[3]);
    if (tk && sp) add({ kind: 'permit2', token: tk, spender: sp, ...chain });
  }

  const core = await loadCore();
  const now = Math.floor(Date.now() / 1000);
  const items: Array<Record<string, unknown>> = [];
  for (const c of [...found.values()].slice(0, 80)) {
    const known = toks.find((t) => sameAddress(t.address, c.token));
    const base = { kind: c.kind, token: core.evm_checksum_address(c.token), symbol: known?.symbol ?? null, spender: core.evm_checksum_address(c.spender), since: c.since ? new Date(c.since).toISOString() : null, foundBy: c.foundBy };
    const amountText = async (v: bigint, unlimited: boolean) => {
      if (unlimited) return tr('无限');
      const decimals = known?.decimals ?? (await chainDecimals(net, c.token));
      return decimals === null ? tr('{raw}（最小单位，精度未知）', { raw: v.toString() }) : formatUnits(v, decimals);
    };
    try {
      if (c.kind === 'erc20') {
        const r = await rpc.ethCall(net, { to: c.token, data: encodeAllowance(acc.address, c.spender) });
        const v = r.length >= 66 ? BigInt(r.slice(0, 66)) : 0n;
        if (v === 0n) continue;
        items.push({ ...base, unlimited: v >= UNLIMITED, allowance: await amountText(v, v >= UNLIMITED), expires: null });
      } else if (c.kind === 'nft') {
        const r = await rpc.ethCall(net, { to: c.token, data: `${SEL_IS_APPROVED_FOR_ALL}${topicOf(acc.address).slice(2)}${topicOf(c.spender).slice(2)}` as Hex });
        if (r.length < 66 || BigInt(r.slice(0, 66)) !== 1n) continue;
        items.push({ ...base, unlimited: true, allowance: tr('该合约下的全部 NFT'), expires: null });
      } else {
        const r = await rpc.ethCall(net, { to: PERMIT2, data: `${SEL_PERMIT2_ALLOWANCE}${topicOf(acc.address).slice(2)}${topicOf(c.token).slice(2)}${topicOf(c.spender).slice(2)}` as Hex });
        if (r.length < 2 + 128) continue;
        const v = BigInt(`0x${r.slice(2, 66)}`);
        const exp = Number(BigInt(`0x${r.slice(66, 130)}`));
        if (v === 0n || exp <= now) continue;
        items.push({ ...base, unlimited: v >= UNLIMITED160, allowance: await amountText(v, v >= UNLIMITED160), expires: new Date(exp * 1000).toISOString() });
      }
    } catch {
      continue;
    }
    if (items.length >= MAX_APPROVALS) break;
  }
  // 危险的排前面：无限额度和 NFT 全部授权
  items.sort((x, y) => Number(y.unlimited) - Number(x.unlimited));
  const missed: string[] = [];
  if (erc20Scan === 'added') missed.push(tr('未添加的代币上由别处发起的授权'));
  if (erc20Scan === 'none') missed.push(tr('由别处发起的代币授权'));
  if (nftLogs === null) missed.push(tr('由别处发起的 NFT 授权'));
  if (p2Logs === null) missed.push(tr('由别处发起的 Permit2 授权'));
  return {
    network: net.name,
    account: short(acc.address),
    complete: missed.length === 0,
    coverage: missed.length === 0 ? tr('已查代币、NFT 全部授权和 Permit2，包含本钱包发出的和链上记录里的') : tr('本钱包发出的授权都在这里；节点不支持按记录查询，查不到：{missed}', { missed: missed.join('、') }),
    items,
  };
}

/**
 * 转账前模拟：估算会不会失败、手续费上限、转账后余额。不创建计划，不打开确认窗口。
 * 结果只是估算；最终内容以确认窗口为准。
 */
export async function simulateTransfer(p: { accountIndex: number; to: string; toLabel?: string; amount: string; asset: string }, net: Network) {
  const acc = await account(p.accountIndex);
  if (!isEvmAddress(p.to)) throw new Error('BAD_ADDRESS');
  let token: Token | undefined;
  if (p.asset !== 'native') {
    token = (await tokens(net.id)).find((t) => sameAddress(t.address, p.asset));
    if (!token) throw new Error('UNKNOWN_ASSET');
  }
  const amount = parseUnits(p.amount, token ? token.decimals : 18);
  if (amount <= 0n) throw new Error('AMOUNT_ZERO');
  const [bal, fees] = await Promise.all([rpc.getBalance(net, acc.address), rpc.suggestFees(net)]);
  const native = bal.value;
  let tokenBal: bigint | null = null;
  if (token) {
    try {
      tokenBal = BigInt((await rpc.ethCall(net, { to: token.address, data: encodeBalanceOf(acc.address) })).slice(0, 66));
    } catch {
      tokenBal = null;
    }
  }
  const tx = token ? { from: acc.address, to: token.address, value: 0n, data: encodeTransfer(p.to, amount) } : { from: acc.address, to: p.to, value: amount, data: '0x' as Hex };
  let outcome: 'likely-ok' | 'would-fail' | 'unknown' = 'likely-ok';
  let reason: string | null = null;
  let gas = token ? 100_000n : 21_000n;
  const shortOfAsset = token ? tokenBal !== null && tokenBal < amount : native < amount;
  if (shortOfAsset) {
    outcome = 'would-fail';
    reason = tr('余额不足');
  } else {
    try {
      const est = await rpc.estimateGas(net, tx);
      gas = est === 21000n && !token ? est : (est * 12n) / 10n;
    } catch (e) {
      if (e instanceof rpc.RpcError && e.code === 'RPC_ERROR') {
        outcome = 'would-fail';
        reason = sanitizeText((e as Error).message, 160);
      } else {
        outcome = 'unknown';
        reason = tr('节点没有返回估算结果');
      }
    }
  }
  const maxFee = gas * fees.maxFeePerGas;
  const likelyFee = gas * (fees.baseFee + fees.maxPriorityFeePerGas);
  const nativeAfter = native - (token ? 0n : amount) - maxFee;
  if (outcome === 'likely-ok' && nativeAfter < 0n) {
    outcome = 'would-fail';
    reason = tr('余额不够付手续费');
  }
  const f = (v: bigint, d = 18) => formatUnits(v, d);
  const to = await describeAddress(p.to, net, p.accountIndex);
  return {
    network: net.name,
    asset: token ? token.symbol : net.nativeSymbol,
    amount: p.amount,
    to: p.toLabel ? tr('{label}（{addr}）', { label: p.toLabel, addr: short(p.to) }) : short(p.to),
    outcome,
    reason,
    gasLimit: gas.toString(),
    feeLikely: `${f(likelyFee)} ${net.nativeSymbol}`,
    feeMax: `${f(maxFee)} ${net.nativeSymbol}`,
    balanceNow: { [net.nativeSymbol]: f(native), ...(token && tokenBal !== null ? { [token.symbol]: f(tokenBal, token.decimals) } : {}) },
    balanceAfterAtLeast: {
      [net.nativeSymbol]: nativeAfter < 0n ? tr('不足') : f(nativeAfter),
      ...(token && tokenBal !== null ? { [token.symbol]: tokenBal >= amount ? f(tokenBal - amount, token.decimals) : tr('不足') } : {}),
    },
    recipient: to,
    note: tr('这是估算，不是结果，也不代表对方地址正确；发起后以确认窗口显示的内容为准'),
  };
}

/** 一个地址和钱包的关系：是不是自己的账户、已保存的收款人、以前付过款、合约，或者和熟悉的地址只是首尾相同。 */
export async function describeAddress(address: string, net: Network, accountIndex?: number) {
  if (!isEvmAddress(address)) throw new Error('BAD_ADDRESS');
  const accs = await accounts();
  const own = accs.find((a) => sameAddress(a.address, address));
  const recs = await recipients().catch(() => []);
  const saved = recs.find((r) => sameAddress(r.address, address));
  const me = accountIndex === undefined ? undefined : accs.find((a) => a.index === accountIndex);
  const hist = (await history()).filter((e) => e.chain !== 'btc' && (!me || sameAddress(e.from, me.address)));
  const paidBefore = hist.filter((e) => e.counterparty && sameAddress(e.counterparty, address) && (e.status === 'included' || e.status === 'finalized')).length;
  // 地址投毒：与熟悉的地址首尾相同但不是同一个
  const familiar = [...recs.map((r) => ({ a: r.address, name: r.label })), ...accs.map((a) => ({ a: a.address, name: a.label })), ...hist.filter((e) => e.counterparty).map((e) => ({ a: e.counterparty!, name: tr('以前的付款对象') }))];
  const twin = saved || own ? undefined : familiar.find((x) => !sameAddress(x.a, address) && lookalike(x.a, address));
  let isContract: boolean | null = null;
  try {
    isContract = (await rpc.getCode(net, address)) !== '0x';
  } catch {
    isContract = null;
  }
  return {
    address: short(address),
    ownAccount: own ? sanitizeText(own.label, 40) : null,
    savedRecipient: saved ? sanitizeText(saved.label, 60) : null,
    paidBefore,
    isContract,
    warning: twin ? tr('与“{name}”的地址首尾相同但不是同一个地址，可能是仿冒地址', { name: sanitizeText(twin.name, 40) }) : null,
  };
}

const STATUS_TEXT: Record<string, () => string> = {
  signed: () => tr('已签名，还没有广播'),
  submitted: () => tr('已广播，等待上链'),
  unknown: () => tr('广播结果不明，钱包会再查'),
  included: () => tr('已上链，等待最终确认'),
  finalized: () => tr('已上链并最终确认'),
  failed: () => tr('已上链，但执行失败'),
  dropped: () => tr('已被丢弃，没有上链'),
};

export const txId = (e: Execution) => e.planId.slice(0, 8);

/** 单笔交易详情。id 是交易记录里的编号（缺省为最近一笔）；还在等待的交易会先向节点查一次最新状态。 */
export async function txDetail(id: string | undefined, keep: (e: Execution) => boolean) {
  const pick = async () => {
    const all = (await history()).filter(keep);
    return id ? all.find((e) => e.planId.startsWith(id)) : all[0];
  };
  let e = await pick();
  if (!e) throw new Error(id ? 'UNKNOWN_TRANSACTION' : 'NO_TRANSACTIONS');
  if (e.status === 'signed' || e.status === 'submitted' || e.status === 'unknown' || e.status === 'included') {
    await Promise.race([pollExecutions().catch(() => {}), new Promise((r) => setTimeout(r, 8000))]);
    e = (await pick()) ?? e;
  }
  const base = {
    id: txId(e),
    time: new Date(e.createdAt).toISOString(),
    status: e.status,
    business: e.business,
    statusText: businessLabel(e.business) ?? STATUS_TEXT[e.status]?.() ?? e.status,
    pending: e.status === 'signed' || e.status === 'submitted' || e.status === 'unknown',
    lastError: e.lastError ? sanitizeText(e.lastError, 160) : null,
  };
  if (e.chain === 'btc') {
    return {
      ...base,
      network: e.networkId,
      kind: tr('比特币转账'),
      amount: e.btcAmount ? `${formatUnits(BigInt(e.btcAmount), 8)} BTC` : null,
      fee: e.btcFee ? `${formatUnits(BigInt(e.btcFee), 8)} BTC` : null,
      to: e.counterparty ? short(e.counterparty) : null,
      block: e.blockNumber ?? null,
    };
  }
  const net = (await allNetworks()).find((n) => n.id === e!.networkId);
  const c = await signedCall(e);
  const toks = net ? await tokens(net.id) : [];
  const tok = c?.to ? toks.find((t) => sameAddress(t.address, c.to!)) : undefined;
  let kind = tr('合约调用');
  let amount: string | null = null;
  if (c?.call?.kind === 'none') {
    kind = tr('原生币转账');
    amount = `${formatUnits(c.value, 18)} ${net?.nativeSymbol ?? ''}`.trim();
  } else if (c?.call?.kind === 'erc20-transfer') {
    kind = tr('代币转账');
    amount = tok ? `${formatUnits(c.call.amount, tok.decimals)} ${tok.symbol}` : tr('{raw}（最小单位，代币未添加）', { raw: c.call.amount.toString() });
  } else if (c?.call?.kind === 'erc20-approve') {
    kind = c.call.amount === 0n ? tr('撤销代币授权') : tr('代币授权');
    amount = c.call.amount >= UNLIMITED ? tr('无限') : tok ? `${formatUnits(c.call.amount, tok.decimals)} ${tok.symbol}` : c.call.amount.toString();
  } else if (c && c.to === null) kind = tr('部署合约');
  let confirmations: number | null = null;
  if (net && e.blockNumber !== undefined) {
    try {
      confirmations = Math.max(0, Number((await rpc.blockNumber(net)) - BigInt(e.blockNumber)) + 1);
    } catch {
      confirmations = null;
    }
  }
  return {
    ...base,
    network: net?.name ?? e.networkId,
    kind,
    amount,
    to: e.counterparty ? short(e.counterparty) : c?.to ? short(c.to) : null,
    token: c?.call?.kind && c.call.kind !== 'none' && c.to ? c.to : null,
    spender: c?.call?.kind === 'erc20-approve' ? c.call.spender : null,
    nonce: e.nonce,
    block: e.blockNumber ?? null,
    confirmations,
    fee: e.report ? `${formatUnits(BigInt(e.report.feeWei), e.report.feeDecimals ?? 18)} ${e.report.nativeSymbol}` : null,
    balanceChanges: e.report ? e.report.balanceChanges.map((x) => ({ symbol: x.symbol, delta: formatUnits(BigInt(x.delta), x.decimals) })) : null,
  };
}

/** 代币信息：直接读链上的 symbol 和 decimals，并和钱包里保存的对比。symbol 是合约自己报的，不可信。 */
export async function tokenInfo(contract: string, net: Network) {
  if (!isEvmAddress(contract)) throw new Error('BAD_ADDRESS');
  const added = (await tokens(net.id)).find((t) => sameAddress(t.address, contract));
  let isContract: boolean | null = null;
  try {
    isContract = (await rpc.getCode(net, contract)) !== '0x';
  } catch {
    isContract = null;
  }
  if (isContract === false) return { network: net.name, contract, isContract: false, added: !!added, note: tr('这个地址上没有合约，不是代币') };
  const [decimals, symbol] = await Promise.all([chainDecimals(net, contract), chainSymbol(net, contract)]);
  const warnings: string[] = [];
  if (decimals === null) warnings.push(tr('读不到精度，可能不是标准代币'));
  if (symbol && symbolSuspicious(symbol)) warnings.push(tr('符号里有不常见的字符，可能在仿冒别的代币'));
  if (added && decimals !== null && added.decimals !== decimals) warnings.push(tr('钱包里保存的精度是 {a}，链上现在是 {b}', { a: added.decimals, b: decimals }));
  return {
    network: net.name,
    contract,
    isContract,
    symbolOnChain: symbol,
    decimals,
    added: !!added,
    savedAs: added ? { symbol: added.symbol, decimals: added.decimals } : null,
    warnings,
    note: tr('符号由合约自己填写，任何人都能发同名代币；认代币只看合约地址'),
  };
}

/** 完整地址（只在用户在对话里点了允许之后才给模型）。 */
export async function fullAddresses(accountIndex: number) {
  const acc = await account(accountIndex);
  const recs = await recipients().catch(() => []);
  return { account: { label: sanitizeText(acc.label, 40), address: acc.address }, recipients: recs.slice(0, 30).map((r) => ({ name: sanitizeText(r.label, 60), address: r.address })) };
}
