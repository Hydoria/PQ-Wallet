import { quantity } from '../lib/hex';
import type { Receipt } from '../lib/rpc';

// 普通交易与 Safe 业务状态使用同一确认深度，回滚交易也需等待。
export const CONFIRMATIONS = 2n;

export function receiptState(receipt: Receipt, hash: string, head: bigint) {
  if (receipt.transactionHash?.toLowerCase() !== hash.toLowerCase() ||
      !['0x1', '0x0'].includes(receipt.status)) throw new Error('INVALID_RECEIPT');
  if (head - quantity(receipt.blockNumber) < CONFIRMATIONS) return 'included';
  return receipt.status === '0x1' ? 'finalized' : 'failed';
}
