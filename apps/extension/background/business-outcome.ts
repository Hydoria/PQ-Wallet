import { decodeSignedEip1559 } from '../lib/signed-evm';
import { decodeCall } from '../lib/abi';
import { isHex } from '../lib/hex';
import { sameAddress } from '../lib/address-safety';
import type { BusinessOutcome, Execution, SafeProposal } from '../lib/types';

export function matchesExecution(p: SafeProposal, e: Execution) {
  return p.execPlanId === e.planId && p.chainId === e.chainId && (!e.safeProposalId || p.id === e.safeProposalId) &&
    p.execTxHash?.toLowerCase() === e.txHash.toLowerCase() && e.counterparty && sameAddress(p.vault, e.counterparty) &&
    Number.isSafeInteger(e.blockNumber) && e.blockNumber === p.execBlockNumber &&
    e.blockHash && isHex(e.blockHash, 32) && p.execBlockHash?.toLowerCase() === e.blockHash.toLowerCase();
}

function recipient(tx: { to: string | null; data: string; value: bigint } | null) {
  if (!tx?.to) return;
  const call = decodeCall(tx.data);
  if (call.kind === 'none' && tx.value > 0n) return tx.to;
  if (call.kind === 'erc20-transfer' && call.amount > 0n && tx.value === 0n) return call.to;
}

function safeRecipient(p: SafeProposal) {
  const tx = p.tx;
  if (!tx || tx.operation !== 0 || p.swap || !isHex(tx.data) || !/^\d+$/.test(tx.value)) return;
  const to = recipient({ ...tx, value: BigInt(tx.value) });
  return to && !sameAddress(to, p.vault) ? to : undefined;
}

export function paymentHistory(rows: Execution[], chainId: number, from: string): string[] {
  return rows.flatMap(e => {
    if (e.chain === 'btc' || e.chainId !== chainId || e.status !== 'finalized' || !sameAddress(e.from, from)) return [];
    const to = e.business || e.safeProposalId
      ? e.business?.businessStatus === 'executed' && e.paymentRecipient
      : recipient(decodeSignedEip1559(e.raw));
    return to && isHex(to, 20) && !sameAddress(to, e.from) ? [to] : [];
  });
}

// 只投影展示结果，不把 Safe 内部失败写回外层执行状态机。
export function reconcileOutcome(e: Execution, rows: SafeProposal[], proposalId = e.safeProposalId): Execution {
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
  return { ...e, status, business: { outerStatus, businessStatus }, paymentRecipient };
}
