import { kvGet, STORES, update } from '../lib/db';
import { walletEpoch, checkWallet } from '../lib/wallet-epoch';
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

// 按链保存高度与分叉证据，不保存 RPC 地址。节点冷却和后台重启均不能清除分歧。
interface Checkpoint {
  highest: bigint;
  height: bigint;
  hash: string;
  dispute?: bigint;
  revision: string;
}

export const checkpointKey = (chainId: number) => 'confirmation:' + chainId;

export async function dispute(snapshot: ChainSnapshot, height: bigint): Promise<never> {
  await update<Checkpoint>(STORES.kv, checkpointKey(snapshot.net.chainId), current => {
    if (!current) throw new Error('CHAIN_REORG');
    return { ...current, dispute: current.dispute !== undefined && current.dispute < height ? current.dispute : height,
      revision: crypto.randomUUID() };
  }, snapshot.born);
  throw new Error('CHAIN_REORG');
}

export function checkpointAllows(checkpoint: Checkpoint | undefined, snapshot: ChainSnapshot) {
  return !!checkpoint && checkpoint.dispute === undefined &&
    snapshot.head + finalityPolicy(snapshot.net.chainId).maxLag >= checkpoint.highest &&
    (checkpoint.height !== snapshot.height || checkpoint.hash === snapshot.hash);
}

export interface ChainSnapshot {
  readonly context: ConfirmationContext;
  readonly born: number;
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
  const born = walletEpoch();
  const storageKey = checkpointKey(network.chainId);
  const previous = await kvGet<Checkpoint>(storageKey);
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
  const floor = previous?.highest ?? 0n;
  const highest = valid.reduce((h, s) => s.head > h ? s.head : h,
    prior && prior.highest > floor ? prior.highest : floor);
  const fresh = valid.filter(s => s.head + policy.maxLag >= highest);
  fresh.sort((a, b) => until(a.net.rpcUrls[0]!) - until(b.net.rpcUrls[0]!));
  const selected = fresh[0];
  if (!selected) {
    if (valid.length) throw new Error('RPC_BEHIND');
    throw last ?? new Error('RPC_NETWORK');
  }
  const snapshot = { ...selected, born, context: { chainId: network.chainId, highest } };
  const common = fresh.reduce((h, node) => node.height < h ? node.height : h, selected.height);
  const agree = async (height: bigint) => {
    const hashes = await Promise.all(fresh.map(node =>
      node.height === height ? node.hash : canonicalHash(node.net, height)));
    return new Set(hashes).size === 1;
  };
  // 分歧必须由独立节点在争议高度及共同确认高度重新达成一致。
  if (previous?.dispute !== undefined &&
      (fresh.length < 2 || common < previous.dispute || !await agree(previous.dispute))) throw new Error('CHAIN_REORG');
  const divided = fresh.length > 1 && !await agree(common);
  // 缩小到单个见证节点的复查不能覆盖主快照锚点。
  if (prior && !divided) {
    checkWallet(born);
    return snapshot;
  }
  if (!divided && previous && previous.hash && previous.height <= selected.height &&
      fresh.length === 1 && network.rpcUrls.length > 1) {
    const anchor = selected.height === previous.height ? selected.hash : await canonicalHash(selected.net, previous.height);
    if (anchor !== previous.hash) return dispute(snapshot, previous.height);
  }
  checkWallet(born);
  await update<Checkpoint>(STORES.kv, storageKey, current => {
    if (current?.revision !== previous?.revision) {
      if (!divided && current && current.dispute === undefined && current.height === selected.height &&
          current.hash === selected.hash && current.highest === highest) return current;
      if (!divided || !current) throw new Error('CHAIN_REORG');
      return { ...current, dispute: current.dispute ?? common, revision: crypto.randomUUID() };
    }
    const keepAnchor = previous && previous.height > selected.height && !divided;
    return { highest, height: keepAnchor ? previous.height : selected.height, hash: keepAnchor ? previous.hash : selected.hash,
      dispute: divided ? common : undefined,
      revision: crypto.randomUUID() };
  }, born);
  if (divided) throw new Error('CHAIN_REORG');
  return snapshot;
}

export async function verifySnapshot(snapshot: ChainSnapshot) {
  const [head, hash] = await snapshotRead(snapshot, () => Promise.all([
    rpc.blockNumber(snapshot.net), canonicalHash(snapshot.net, snapshot.height),
  ]));
  const checkpoint = await kvGet<Checkpoint>(checkpointKey(snapshot.net.chainId));
  checkWallet(snapshot.born);
  if (!checkpointAllows(checkpoint, snapshot) || head < snapshot.head || hash !== snapshot.hash) {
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
