import { paymentEvidence, safeRecipient } from '../lib/payment-evidence';
import { isHex } from '../lib/hex';
import { sameAddress } from '../lib/address-safety';
import type { BusinessOutcome, Execution, SafeProposal } from '../lib/types';

export function matchesExecution(p: SafeProposal, e: Execution) {
  return e.finalityCheck !== 'conflict' && p.execPlanId === e.planId && p.chainId === e.chainId && (!e.safeProposalId || p.id === e.safeProposalId) &&
    p.execTxHash?.toLowerCase() === e.txHash.toLowerCase() && e.counterparty && sameAddress(p.vault, e.counterparty) &&
    Number.isSafeInteger(e.blockNumber) && e.blockNumber === p.execBlockNumber &&
    e.blockHash && isHex(e.blockHash, 32) && p.execBlockHash?.toLowerCase() === e.blockHash.toLowerCase();
}

export function paymentHistory(rows: Execution[], chainId: number, from: string): string[] {
  return rows.flatMap(e => {
    const proof = paymentEvidence(e);
    return proof && proof.chainId === chainId && sameAddress(proof.payer, from) ? [proof.recipient] : [];
  });
}

// 只投影展示结果，不把 Safe 内部失败写回外层执行状态机。
export function reconcileOutcome(e: Execution, rows: SafeProposal[], proposalId = e.safeProposalId): Execution {
  if (e.finalityCheck === 'conflict') e = { ...e, status: 'unknown', report: undefined };
  const p = rows.find(row => row.execPlanId === e.planId && row.chainId === e.chainId &&
    row.execTxHash?.toLowerCase() === e.txHash.toLowerCase() && (!proposalId || row.id === proposalId) &&
    e.counterparty && sameAddress(row.vault, e.counterparty));
  if (!proposalId && !p) return e;
  const outerStatus = e.status;
  const businessStatus: BusinessOutcome['businessStatus'] =
    outerStatus === 'failed' || outerStatus === 'dropped' ? 'failed' :
    outerStatus !== 'finalized' || !p || p.unverified || !matchesExecution(p, e) ? 'pending' :
    p.status === 'executed' || p.status === 'failed' ? p.status : 'pending';
  const status = outerStatus !== 'finalized' ? outerStatus :
    businessStatus === 'executed' ? 'finalized' : businessStatus === 'failed' ? 'failed' : 'unknown';
  const paymentRecipient = businessStatus === 'executed' && p ? safeRecipient(p) : undefined;
  const proof = paymentRecipient && p ? { chainId: e.chainId, payer: p.vault, recipient: paymentRecipient, txHash: e.txHash } : undefined;
  return { ...e, status, business: { outerStatus, businessStatus }, paymentRecipient, paymentEvidence: proof };
}
