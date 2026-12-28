import { decodeSignedEip1559 } from './signed-evm';
import { decodeCall } from './abi';
import { isHex } from './hex';
import { sameAddress } from './address-safety';
import type { Execution, PaymentEvidence, SafeProposal, Plan } from './types';

function recipient(tx: { to: string | null; data: string; value: bigint } | null) {
  if (!tx?.to) return;
  const call = decodeCall(tx.data);
  if (call.kind === 'none' && tx.value > 0n) return tx.to;
  if (call.kind === 'erc20-transfer' && call.amount > 0n && tx.value === 0n) return call.to;
}

export function safeRecipient(p: SafeProposal) {
  const tx = p.tx;
  if (!tx || tx.operation !== 0 || p.swap || !isHex(tx.data) || !/^\d+$/.test(tx.value)) return;
  const to = recipient({ ...tx, value: BigInt(tx.value) });
  return to && !sameAddress(to, p.vault) ? to : undefined;
}

// 普通付款只从已签字节提取。Safe 的付款证据由已核验的内部调用生成。
export function paymentEvidence(e: Execution): PaymentEvidence | undefined {
  if (e.chain === 'btc' || e.status !== 'finalized' || e.finalityCheck === 'conflict') return;
  const saved = e.paymentEvidence;
  if (saved && saved.chainId === e.chainId && saved.txHash === e.txHash &&
      sameAddress(saved.payer, e.business ? e.counterparty ?? '' : e.from) &&
      isHex(saved.recipient, 20) && !sameAddress(saved.payer, saved.recipient) &&
      (!e.safeProposalId && !e.business || e.business?.businessStatus === 'executed')) return saved;
  if (e.business || e.safeProposalId) return;
  const to = recipient(decodeSignedEip1559(e.raw));
  if (!to || !isHex(to, 20) || sameAddress(to, e.from)) return;
  return { chainId: e.chainId, txHash: e.txHash, payer: e.from, recipient: to };
}

// 旧版已清理签名原文时，仅从同一笔已批准计划的 EIP-1559 待签字节恢复。
// 签名和待签编码的前八个字段相同，且收款人必须与当时落库的执行摘要一致。
export function recoverPayment(e: Execution, p?: Plan): PaymentEvidence | undefined {
  if (!p || p.kind !== 'evm-tx' || p.status !== 'approved' || p.safeProposalId || e.safeProposalId ||
      p.planId !== e.planId || p.digest !== e.digest || p.chainId !== e.chainId || p.networkId !== e.networkId ||
      !sameAddress(p.from, e.from) || !e.counterparty || e.raw !== '0x') return;
  const proof = paymentEvidence({ ...e, raw: p.unsignedTx });
  return proof && sameAddress(proof.recipient, e.counterparty) ? proof : undefined;
}
