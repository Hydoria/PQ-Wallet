import { isHex } from './hex';
import type { Execution, SafeProposal } from './types';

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
