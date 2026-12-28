import { STORES, update } from '../lib/db';
import type { Execution } from '../lib/types';

// 只有审批流程能创建执行记录。异步回执在同一事务中核对原交易仍存在，
// 防止重置、替换或并发轮询后把旧快照写回。
export async function saveExecution(e: Execution, patch: Partial<Execution>): Promise<boolean> {
  const next = await update<Execution | undefined>(STORES.executions, e.planId, current => {
    if (!current || current.txHash !== e.txHash || current.raw !== e.raw || current.status !== e.status ||
        current.chainId !== e.chainId || current.networkId !== e.networkId || current.safeProposalId !== e.safeProposalId ||
        current.blockNumber !== e.blockNumber || current.replacementBlockNumber !== e.replacementBlockNumber ||
        current.attempts !== e.attempts || current.broadcast?.phase !== e.broadcast?.phase || current.updatedAt !== e.updatedAt || current.hold !== e.hold || current.blockHash !== e.blockHash ||
        current.finalityCheck !== e.finalityCheck || current.receiptConflict !== e.receiptConflict || current.reviewedAt !== e.reviewedAt ||
        current.replacementHash !== e.replacementHash || current.replacementBlockHash !== e.replacementBlockHash) return undefined;
    const reviewOnly = patch.reviewedAt !== undefined || patch.finalityCheck === 'checked';
    const row = { ...current, ...patch, updatedAt: reviewOnly ? current.updatedAt : Date.now() };
    if (row.chain !== 'btc' && ['finalized', 'failed', 'dropped'].includes(row.status)) {
      row.terminalAt ??= ['finalized', 'failed', 'dropped'].includes(current.status) ? current.updatedAt : row.updatedAt;
    }
    if (row.chain === 'btc' && !row.hold && ['finalized', 'failed', 'dropped'].includes(row.status)) {
      row.raw = '0x';
      delete row.signedPsbt;
    }
    return row;
  });
  if (!next) return false;
  Object.assign(e, next);
  if (patch.reviewedAt !== undefined || patch.finalityCheck === 'checked') return true;
  chrome.runtime.sendMessage({ type: 'event', event: 'execution', planId: e.planId }).catch(() => {});
  return true;
}
