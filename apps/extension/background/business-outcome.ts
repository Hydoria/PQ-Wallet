import { sameAddress } from '../lib/address-safety';
import type { BusinessOutcome, Execution, SafeProposal } from '../lib/types';

// 只投影展示结果，不把 Safe 内部失败写回外层执行状态机。
export function reconcileOutcome(e: Execution, rows: SafeProposal[], proposalId = e.safeProposalId): Execution {
  const p = rows.find(row => row.execPlanId === e.planId && row.chainId === e.chainId &&
    row.execTxHash?.toLowerCase() === e.txHash.toLowerCase() && (!proposalId || row.id === proposalId) &&
    e.counterparty && sameAddress(row.vault, e.counterparty));
  if (!proposalId && !p) return e;
  const outerStatus = e.status;
  const businessStatus: BusinessOutcome['businessStatus'] =
    outerStatus === 'failed' || outerStatus === 'dropped' ? 'failed' :
    outerStatus !== 'finalized' || !p || p.unverified ? 'pending' :
    p.status === 'executed' || p.status === 'failed' ? p.status : 'pending';
  const status = outerStatus !== 'finalized' ? outerStatus :
    businessStatus === 'executed' ? 'finalized' : businessStatus === 'failed' ? 'failed' : 'unknown';
  return { ...e, status, business: { outerStatus, businessStatus } };
}
