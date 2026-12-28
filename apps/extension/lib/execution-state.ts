import { isHex } from './hex';
import type { Execution, SafeProposal } from './types';

// 旧记录缺少冲突来源时按同块矛盾处理，只有明确的区块替换可走普通重组恢复。
export type ConflictRecovery = 'reorg' | 'receipt';
export function conflictRecovery(reason: ConflictRecovery): Partial<Execution> {
  return { finalityCheck: 'conflict', receiptConflict: reason === 'receipt', report: undefined, paymentEvidence: undefined };
}

export interface ExecutionState {
  status: Execution['status'];
  holdsNonce: boolean;
  canBroadcast: boolean;
}

// 隔离只改变对外状态。即使视图为 unknown，也没有重播权限。
export function executionState(e: Execution): ExecutionState {
  const conflict = e.finalityCheck === 'conflict' || (e.chain !== 'btc' && e.status === 'dropped' &&
    (!isHex(e.replacementHash, 32) || e.replacementHash.toLowerCase() === e.txHash.toLowerCase() ||
      !isHex(e.replacementBlockHash, 32) || !Number.isSafeInteger(e.replacementBlockNumber) || e.replacementBlockNumber! < 0));
  const status = conflict ? 'unknown' : e.status;
  const holdsNonce = ['signed', 'submitted', 'unknown', 'included'].includes(status);
  return { status, holdsNonce, canBroadcast: !conflict && holdsNonce && status !== 'included' && e.raw !== '0x' };
}

export function reservesNonce(e: Execution, chainId: number, from: string) {
  return e.chain !== 'btc' && e.chainId === chainId && e.from.toLowerCase() === from.toLowerCase() && executionState(e).holdsNonce;
}

// 每笔执行记录就是一次独立尝试，提案上的当前指针可变，记录上的反向关联永久保留。
export type ExecutionAttempt = Execution & { safeProposalId: NonNullable<Execution['safeProposalId']> };

export function attemptFor(e: Execution, p: Pick<SafeProposal, 'id' | 'chainId' | 'vault'>): e is ExecutionAttempt {
  return e.chain !== 'btc' && e.safeProposalId === p.id && e.chainId === p.chainId &&
    e.counterparty?.toLowerCase() === p.vault.toLowerCase();
}

export function blocksRetry(e: Execution) {
  return !['failed', 'dropped'].includes(executionState(e).status);
}

// 旧版 signed 可能已发往节点但尚未写回，不能仅凭 attempts 为零释放 nonce。
export function provenUnsent(e: Execution) {
  return e.chain !== 'btc' && e.attempts === 0 && e.broadcast?.sequence === 0 &&
    (e.broadcast.phase === 'prepared' || e.broadcast.phase === 'blocked');
}

// 交易哈希在签名时已确定，不能单独作为节点接受的证据。
export function broadcastResult(e: Execution): 'accepted' | 'blocked' | 'unknown' {
  if (executionState(e).status === 'submitted' || (e.finalityCheck !== 'conflict' &&
      (e.status === 'included' || e.status === 'finalized' || (e.status === 'failed' && e.blockHash)))) return 'accepted';
  // prepared 可能正在被另一轮提交，只有持久化的终止记录才能通知网站重新发起。
  if (e.status === 'failed' && e.raw === '0x' &&
      (provenUnsent(e) || e.broadcast?.phase === 'superseded')) return 'blocked';
  return 'unknown';
}
