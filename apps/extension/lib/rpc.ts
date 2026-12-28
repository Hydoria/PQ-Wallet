// JSON-RPC 客户端。RPC 返回值一律不可信（架构 §2.2 约束 8）：
// - 余额与 nonce 向多个端点查询并交叉核对；
// - 结果格式严格校验；超时与错误显式返回，不做猜测。
import { quantity, toQuantity, type Hex } from './hex';
import type { Network } from './types';

const TIMEOUT_MS = 12_000;
let seq = 1;

export class RpcError extends Error {
  constructor(public code: string, message: string, public rpcCode?: number, public data?: unknown) {
    super(message);
  }
}

export async function rpcCall<T = unknown>(url: string, method: string, params: unknown[] = []): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: seq++, method, params }),
      signal: ctl.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) throw new RpcError('RPC_HTTP', `HTTP ${res.status}`);
    const body = await res.json();
    if (body?.error) throw new RpcError('RPC_ERROR', String(body.error.message ?? 'error').slice(0, 300), body.error.code, body.error.data);
    if (!('result' in body)) throw new RpcError('RPC_MALFORMED', 'no result');
    return body.result as T;
  } catch (e) {
    if (e instanceof RpcError) throw e;
    if ((e as Error)?.name === 'AbortError') throw new RpcError('RPC_TIMEOUT', 'timeout');
    throw new RpcError('RPC_NETWORK', String((e as Error)?.message ?? e).slice(0, 200));
  } finally {
    clearTimeout(timer);
  }
}

/** 依次尝试各端点，返回第一个成功结果。 */
export async function rpcAny<T>(net: Network, method: string, params: unknown[] = []): Promise<T> {
  let last: unknown;
  for (const u of net.rpcUrls) {
    try {
      return await rpcCall<T>(u, method, params);
    } catch (e) {
      last = e;
      if (e instanceof RpcError && e.code === 'RPC_ERROR') throw e; // 节点明确拒绝：不换节点重试
    }
  }
  throw last ?? new RpcError('RPC_NETWORK', 'no endpoint');
}

export interface CrossChecked<T> {
  value: T;
  crossCheck: 'consistent' | 'inconsistent' | 'single-source';
}

/** 向前两个端点并行查询同一数量，比较结果。不一致时取较保守的值并标记。 */
export async function crossCheckedQuantity(
  net: Network,
  method: string,
  params: unknown[],
  conservative: 'min' | 'max',
): Promise<CrossChecked<bigint>> {
  const urls = net.rpcUrls.slice(0, 2);
  const results = await Promise.allSettled(urls.map((u) => rpcCall<string>(u, method, params).then(quantity)));
  const ok = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (ok.length === 0) {
    const r = results[0];
    throw r?.status === 'rejected' ? r.reason : new RpcError('RPC_NETWORK', 'no endpoint');
  }
  if (ok.length === 1) return { value: ok[0]!, crossCheck: 'single-source' };
  const [a, b] = ok as [bigint, bigint];
  if (a === b) return { value: a, crossCheck: 'consistent' };
  return { value: conservative === 'min' ? (a < b ? a : b) : a > b ? a : b, crossCheck: 'inconsistent' };
}

export async function getChainId(url: string): Promise<number> {
  return Number(quantity(await rpcCall<string>(url, 'eth_chainId')));
}

export async function getBalance(net: Network, addr: string) {
  // 余额取较小值（避免误以为余额充足）
  return crossCheckedQuantity(net, 'eth_getBalance', [addr, 'latest'], 'min');
}

export async function getPendingNonce(net: Network, addr: string) {
  // nonce 取较大值（避免与已在内存池中的交易冲突后被替换）
  return crossCheckedQuantity(net, 'eth_getTransactionCount', [addr, 'pending'], 'max');
}

export async function getLatestNonce(net: Network, addr: string, block = 'latest'): Promise<bigint> {
  return quantity(await rpcAny<string>(net, 'eth_getTransactionCount', [addr, block]));
}

export interface FeeSuggestion {
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  baseFee: bigint;
}

/** 费用建议：maxFee = 2 × baseFee + 优先费（常见做法，保证几个区块内可上链）。 */
export async function suggestFees(net: Network): Promise<FeeSuggestion> {
  const block = await rpcAny<{ baseFeePerGas?: string }>(net, 'eth_getBlockByNumber', ['latest', false]);
  if (!block?.baseFeePerGas) throw new RpcError('RPC_MALFORMED', 'no baseFee (EIP-1559 required)');
  const baseFee = quantity(block.baseFeePerGas);
  let tip: bigint;
  try {
    tip = quantity(await rpcAny<string>(net, 'eth_maxPriorityFeePerGas'));
  } catch {
    // BSC has a zero base fee: its gas price is the entire validator fee.
    // Do not substitute Ethereum's fixed fallback or silently quote a free transaction.
    if (net.chainId === 56 || net.chainId === 97) {
      tip = quantity(await rpcAny<string>(net, 'eth_gasPrice'));
    } else {
      tip = 1_000_000_000n;
    }
  }
  // 防止恶意 RPC 返回天价优先费：限制在 baseFee 的 2 倍与 50 gwei 之内
  const cap = 50_000_000_000n;
  if (tip > cap) tip = cap;
  return { baseFee, maxPriorityFeePerGas: tip, maxFeePerGas: baseFee * 2n + tip };
}

export async function estimateGas(net: Network, tx: { from: string; to?: string; value: bigint; data: Hex }): Promise<bigint> {
  const r = await rpcAny<string>(net, 'eth_estimateGas', [
    { from: tx.from, to: tx.to, value: toQuantity(tx.value), data: tx.data },
  ]);
  return quantity(r);
}

export async function ethCall(net: Network, tx: { from?: string; to: string; data: Hex; value?: bigint }, block = 'latest'): Promise<Hex> {
  const r = await rpcAny<string>(net, 'eth_call', [
    { from: tx.from, to: tx.to, data: tx.data, value: tx.value !== undefined ? toQuantity(tx.value) : undefined },
    block,
  ]);
  if (typeof r !== 'string' || !/^0x([0-9a-fA-F]{2})*$/.test(r)) throw new RpcError('RPC_MALFORMED', 'eth_call');
  return r as Hex;
}

export async function sendRawTransaction(net: Network, raw: Hex): Promise<Hex> {
  if (net.rpcUrls.length !== 1) throw new Error('BROADCAST_ENDPOINT_REQUIRED');
  return rpcCall<Hex>(net.rpcUrls[0]!, 'eth_sendRawTransaction', [raw]);
}

export interface Receipt {
  blockHash?: string;
  status: '0x1' | '0x0';
  blockNumber: string;
  gasUsed: string;
  effectiveGasPrice: string;
  transactionHash: string;
  transactionIndex?: string;
  logs: Array<{ address: string; topics: string[]; data: string; removed?: boolean;
    transactionHash?: string; blockHash?: string; blockNumber?: string; transactionIndex?: string; logIndex?: string }>;
}

export async function getReceipt(net: Network, hash: Hex): Promise<Receipt | null> {
  return rpcAny<Receipt | null>(net, 'eth_getTransactionReceipt', [hash]);
}

export async function getTransaction(net: Network, hash: Hex): Promise<{ hash: string; blockNumber: string | null } | null> {
  return rpcAny(net, 'eth_getTransactionByHash', [hash]);
}

export async function getCode(net: Network, addr: string): Promise<Hex> {
  return rpcAny<Hex>(net, 'eth_getCode', [addr, 'latest']);
}

export async function blockNumber(net: Network): Promise<bigint> {
  return quantity(await rpcAny<string>(net, 'eth_blockNumber'));
}

export async function blockHeader(net: Network, tag: string) {
  return rpcAny<{ number: string; hash: string } | null>(net, 'eth_getBlockByNumber', [tag, false]);
}

// 只在终态重组且旧哈希不可见时定位消耗该 nonce 的实际交易。
// 账户计数在区块末尾已推进，二分定位第一次推进的区块，不能只凭计数推断替换。
export async function transactionAtNonce(net: Network, from: string, nonce: bigint, height: bigint) {
  let lo = 0n, hi = height;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if (await getLatestNonce(net, from, toQuantity(mid)) > nonce) hi = mid;
    else lo = mid + 1n;
  }
  return transactionInBlock(net, from, nonce, lo);
}

export async function transactionInBlock(net: Network, from: string, nonce: bigint, height: bigint) {
  const block = await rpcAny<{ number: string; hash: string; transactions: { from: string; nonce: string; hash: string }[] }>(
    net, 'eth_getBlockByNumber', [toQuantity(height), true]);
  if (!block || quantity(block.number) !== height || !Array.isArray(block.transactions)) throw new Error('INVALID_BLOCK');
  const tx = block.transactions.find(t => t.from.toLowerCase() === from.toLowerCase() && quantity(t.nonce) === nonce);
  if (!tx || !/^0x[0-9a-f]{64}$/i.test(tx.hash)) throw new Error('UNVERIFIED_REPLACEMENT');
  return { height, blockHash: block.hash.toLowerCase(), txHash: tx.hash.toLowerCase() };
}
