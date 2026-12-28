import { isHex, quantity } from './hex';
import type { Receipt } from './rpc';

const SUCCESS = '0x442e715f626346e8c54381002da614f62bee8d27386535b2521ec8540898556e';
const FAILURE = '0x23428b18acfb3ea64b08dc0c1d296ea9c09702c09083ca5272e64d115b687d23';

export interface ReceiptEvidence {
  height: bigint;
  blockHash: string;
  logs: Receipt['logs'];
  outcome: (vault: string, id: string) => 'executed' | 'failed' | undefined;
}

// 节点可能省略日志的冗余字段。只要提供了这些字段，就必须和外层回执一致。
export function receiptEvidence(r: Receipt, expected: string): ReceiptEvidence {
  if (r.transactionHash?.toLowerCase() !== expected.toLowerCase() || !isHex(r.blockHash, 32) ||
      !['0x0', '0x1'].includes(r.status) || (r.logs !== undefined && !Array.isArray(r.logs))) throw new Error('INVALID_RECEIPT');
  const height = quantity(r.blockNumber);
  if (height > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('INVALID_RECEIPT');
  const logs = r.logs ?? [];
  let transactionIndex = r.transactionIndex === undefined ? undefined : quantity(r.transactionIndex);
  const outcomes = new Map<string, 'executed' | 'failed'>();
  const indices = new Set<bigint>();
  for (const log of logs) {
    if (!log || !isHex(log.address, 20) || !Array.isArray(log.topics) || !isHex(log.data) ||
        (log.removed !== undefined && log.removed !== false) ||
        (log.transactionHash !== undefined && log.transactionHash.toLowerCase() !== expected.toLowerCase()) ||
        (log.blockHash !== undefined && log.blockHash.toLowerCase() !== r.blockHash.toLowerCase()) ||
        (log.blockNumber !== undefined && quantity(log.blockNumber) !== height)) throw new Error('INVALID_RECEIPT');
    if (log.transactionIndex !== undefined) {
      const index = quantity(log.transactionIndex);
      transactionIndex ??= index;
      if (index !== transactionIndex) throw new Error('INVALID_RECEIPT');
    }
    if (log.logIndex !== undefined) {
      const index = quantity(log.logIndex);
      if (indices.has(index)) throw new Error('INVALID_RECEIPT');
      indices.add(index);
    }
    const topic = log.topics[0]?.toLowerCase();
    if (topic !== SUCCESS && topic !== FAILURE) continue;
    if (!(log.topics.length === 2 && isHex(log.data, 32)) &&
        !(log.topics.length === 1 && isHex(log.data, 64))) throw new Error('INVALID_RECEIPT');
    const id = log.topics[1] ?? log.data.slice(0, 66);
    const key = log.address.toLowerCase() + ':' + id.toLowerCase();
    if (r.status !== '0x1' || outcomes.has(key)) throw new Error('INVALID_RECEIPT');
    outcomes.set(key, topic === SUCCESS ? 'executed' : 'failed');
  }
  return { height, blockHash: r.blockHash.toLowerCase(), logs, outcome: (vault, id) => r.status === '0x0' ? 'failed' :
    outcomes.get(vault.toLowerCase() + ':' + id.toLowerCase()) };
}
