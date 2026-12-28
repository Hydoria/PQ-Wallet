import { isHex, quantity, toQuantity } from '../lib/hex';
import * as rpc from '../lib/rpc';
import type { Network } from '../lib/types';

export interface FinalityPolicy { readonly depth: bigint }
const defaultPolicy: FinalityPolicy = { depth: 2n };
const policies: Partial<Record<number, FinalityPolicy>> = {};

export interface ChainSnapshot {
  readonly net: Network;
  readonly head: bigint;
  readonly height: bigint;
  readonly hash: string;
}

async function canonicalHash(net: Network, height: bigint) {
  const header = await rpc.blockHeader(net, toQuantity(height));
  if (!header || quantity(header.number) !== height || !isHex(header.hash, 32)) throw new Error('INVALID_BLOCK');
  return header.hash.toLowerCase();
}

// 选择可用节点后固定整轮读取。中途失败不能用另一个节点拼接证据。
export async function chainSnapshot(network: Network): Promise<ChainSnapshot> {
  const policy = policies[network.chainId] ?? defaultPolicy;
  let last: unknown;
  for (const url of network.rpcUrls) {
    try {
      if (await rpc.getChainId(url) !== network.chainId) throw new Error('CHAIN_ID_MISMATCH');
      const net = { ...network, rpcUrls: [url] };
      const head = await rpc.blockNumber(net);
      if (head < policy.depth) throw new Error('INSUFFICIENT_CONFIRMATIONS');
      const height = head - policy.depth;
      return { net, head, height, hash: await canonicalHash(net, height) };
    } catch (error) {
      last = error;
    }
  }
  throw last ?? new Error('RPC_NETWORK');
}

export async function verifySnapshot(snapshot: ChainSnapshot) {
  const [head, hash] = await Promise.all([rpc.blockNumber(snapshot.net), canonicalHash(snapshot.net, snapshot.height)]);
  if (head < snapshot.head || hash !== snapshot.hash) throw new Error('CHAIN_REORG');
}

export async function receiptState(receipt: rpc.Receipt, hash: string, snapshot: ChainSnapshot) {
  if (receipt.transactionHash?.toLowerCase() !== hash.toLowerCase() ||
      !['0x1', '0x0'].includes(receipt.status) || !isHex(receipt.blockHash, 32)) throw new Error('INVALID_RECEIPT');
  const height = quantity(receipt.blockNumber);
  if (height > snapshot.head || receipt.blockHash.toLowerCase() !== await canonicalHash(snapshot.net, height)) {
    throw new Error('CHAIN_REORG');
  }
  await verifySnapshot(snapshot);
  if (height > snapshot.height) return 'included';
  return receipt.status === '0x1' ? 'finalized' : 'failed';
}
