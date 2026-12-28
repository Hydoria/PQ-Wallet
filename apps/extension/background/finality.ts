import { receiptEvidence } from '../lib/receipt-evidence';
import { isHex, quantity, toQuantity } from '../lib/hex';
import * as rpc from '../lib/rpc';
import type { Network } from '../lib/types';

export interface FinalityPolicy { readonly depth: bigint; readonly maxLag: bigint; readonly reviewDepth: bigint; readonly cooldownMs: number }
const defaultPolicy: FinalityPolicy = { depth: 2n, maxLag: 3n, reviewDepth: 12n, cooldownMs: 60_000 };
// 本地复核窗口，不将区块深度等同于共识最终性。
const policies: Partial<Record<number, FinalityPolicy>> = {
  56: { ...defaultPolicy, reviewDepth: 30n },
  97: { ...defaultPolicy, reviewDepth: 30n },
  31337: { ...defaultPolicy, reviewDepth: 4n },
};
export function finalityPolicy(chainId: number): FinalityPolicy {
  return policies[chainId] ?? defaultPolicy;
}

type Capability = 'receipt' | 'history';
const progress = new Map<string, { head: bigint; since: number }>();
const failures = new Map<string, number>();
const key = (net: Network, url: string, capability: Capability) => JSON.stringify([net.chainId, url, capability]);

// 失败只影响当前网络、节点和读取能力。下一轮从完整快照重新开始。
export function coolDown(snapshot: ChainSnapshot) {
  const { net, capability } = snapshot;
  const policy = finalityPolicy(net.chainId);
  const id = key(net, net.rpcUrls[0]!, capability);
  progress.delete(id);
  failures.set(id, Date.now() + policy.cooldownMs);
}

export async function snapshotRead<T>(snapshot: ChainSnapshot, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (err) {
    coolDown(snapshot);
    throw err;
  }
}

export interface ConfirmationContext {
  readonly chainId: number;
  readonly highest: bigint;
}

export interface ChainSnapshot {
  readonly context: ConfirmationContext;
  readonly capability: Capability;
  readonly net: Network;
  readonly head: bigint;
  readonly height: bigint;
  readonly hash: string;
}

export async function canonicalHash(net: Network, height: bigint) {
  const header = await rpc.blockHeader(net, toQuantity(height));
  if (!header || quantity(header.number) !== height || !isHex(header.hash, 32)) throw new Error('INVALID_BLOCK');
  return header.hash.toLowerCase();
}

// 选择可用节点后固定整轮读取。中途失败不能用另一个节点拼接证据。
export async function chainSnapshot(network: Network, capability: Capability = 'history', minimumHeight = 0n, prior?: ConfirmationContext): Promise<ChainSnapshot> {
  if (prior && prior.chainId !== network.chainId) throw new Error('CHAIN_ID_MISMATCH');
  const policy = finalityPolicy(network.chainId);
  let last: unknown;
  const now = Date.now();
  for (const [id, seen] of progress) if (now - seen.since > policy.cooldownMs * 3) progress.delete(id);
  for (const [id, until] of failures) if (until <= now) failures.delete(id);
  const until = (url: string) => failures.get(key(network, url, capability)) ?? 0;
  // 先比较同链节点的有效高度，再固定一个端点读取业务证据。
  const candidates = await Promise.all([...new Set(network.rpcUrls)].map(async url => {
    try {
      if (await rpc.getChainId(url) !== network.chainId) throw new Error('CHAIN_ID_MISMATCH');
      const net = { ...network, rpcUrls: [url] };
      const head = await rpc.blockNumber(net);
      const id = key(net, url, capability);
      if (head < minimumHeight + policy.depth) {
        failures.set(id, now + policy.cooldownMs);
        throw new Error('INSUFFICIENT_CONFIRMATIONS');
      }
      if (network.rpcUrls.length > 1) {
        const seen = progress.get(id);
        if (!seen || head > seen.head) progress.set(id, { head, since: now });
        else if (now - seen.since >= policy.cooldownMs) {
          failures.set(id, now + policy.cooldownMs);
          progress.delete(id);
          // 全部节点同时停滞时仍允许复核已有区块。
        }
      }
      const height = head - policy.depth;
      return { net, capability, head, height, hash: await canonicalHash(net, height) };
    } catch (error) {
      last = error;
    }
  }));
  const valid = candidates.filter((s): s is NonNullable<typeof s> => !!s);
  const highest = valid.reduce((h, s) => s.head > h ? s.head : h, prior?.highest ?? 0n);
  const fresh = valid.filter(s => s.head + policy.maxLag >= highest);
  fresh.sort((a, b) => until(a.net.rpcUrls[0]!) - until(b.net.rpcUrls[0]!));
  if (fresh[0]) return { ...fresh[0], context: { chainId: network.chainId, highest } };
  if (valid.length) throw new Error('RPC_BEHIND');
  throw last ?? new Error('RPC_NETWORK');
}

export async function verifySnapshot(snapshot: ChainSnapshot) {
  const [head, hash] = await snapshotRead(snapshot, () => Promise.all([
    rpc.blockNumber(snapshot.net), canonicalHash(snapshot.net, snapshot.height),
  ]));
  if (head < snapshot.head || hash !== snapshot.hash) {
    coolDown(snapshot);
    throw new Error('CHAIN_REORG');
  }
}

export async function receiptState(receipt: rpc.Receipt, hash: string, snapshot: ChainSnapshot) {
  const { height, blockHash } = receiptEvidence(receipt, hash);
  if (height > snapshot.head || blockHash !== await snapshotRead(snapshot, () => canonicalHash(snapshot.net, height))) {
    throw new Error('CHAIN_REORG');
  }
  await verifySnapshot(snapshot);
  if (height > snapshot.height) return 'included';
  return receipt.status === '0x1' ? 'finalized' : 'failed';
}
