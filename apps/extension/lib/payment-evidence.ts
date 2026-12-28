import { receiptEvidence } from './receipt-evidence';
import { decodeSignedEip1559 } from './signed-evm';
import { decodeCall } from './abi';
import { isHex } from './hex';
import { sameAddress } from './address-safety';
import type { EvidenceVersion, Execution, PaymentEvidence, SafeProposal, Plan } from './types';

import type { Receipt } from './rpc';

const VERSION: EvidenceVersion = 2;
export function needsPaymentReview(proof?: PaymentEvidence) {
  return proof?.asset === 'erc20' && proof.version !== VERSION;
}

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const topic = (address: string) => '0x' + address.slice(2).toLowerCase().padStart(64, '0');

type Call = { to: string | null; data: string; value: bigint };
type Identity = Pick<PaymentEvidence, 'chainId' | 'payer' | 'txHash'>;

function identify(tx: Call | null, id: Identity, blockHash?: string, receipt?: Receipt, saved?: PaymentEvidence): PaymentEvidence | undefined {
  if (!tx?.to || !isHex(tx.to, 20)) return;
  const call = decodeCall(tx.data);
  if (call.kind === 'none' && tx.value > 0n && !sameAddress(tx.to, id.payer)) {
    return { ...id, asset: 'native', recipient: tx.to };
  }
  if (call.kind !== 'erc20-transfer' || call.amount <= 0n || tx.value !== 0n ||
      sameAddress(call.to, id.payer) || !isHex(blockHash, 32)) return;
  const amount = call.amount.toString();
  if (!receipt) {
    if (saved?.version === VERSION && saved.asset === 'erc20' && saved.blockHash === blockHash && saved.txHash === id.txHash &&
        saved.chainId === id.chainId && saved.payer === id.payer && saved.recipient === call.to &&
        saved.token === tx.to && saved.amount === amount) return saved;
    return;
  }
  if (receipt.status !== '0x1' || receipt.blockHash?.toLowerCase() !== blockHash.toLowerCase()) return;
  let logs: Receipt['logs'];
  try { logs = receiptEvidence(receipt, id.txHash).logs; } catch { return; }
  const matches = logs.some(log => isHex(log?.address, 20) && sameAddress(log.address, tx.to!) &&
    log.topics?.length === 3 && log.topics.every(t => isHex(t, 32)) &&
    log.topics[0]!.toLowerCase() === TRANSFER && log.topics[1]!.toLowerCase() === topic(id.payer) &&
    log.topics[2]!.toLowerCase() === topic(call.to) && isHex(log.data, 32) && BigInt(log.data) === call.amount);
  if (matches) return { ...id, version: VERSION, asset: 'erc20', token: tx.to, recipient: call.to, amount, blockHash };
}

export function safePayment(p: SafeProposal, receipt?: Receipt) {
  const tx = p.tx;
  if (!p.execTxHash || !tx || tx.operation !== 0 || p.swap || !isHex(tx.data) || !/^\d+$/.test(tx.value)) return;
  return identify({ ...tx, value: BigInt(tx.value) }, { payer: p.vault, chainId: p.chainId, txHash: p.execTxHash },
    p.execBlockHash, receipt, p.execPayment);
}

export function paymentEvidence(e: Execution, receipt?: Receipt): PaymentEvidence | undefined {
  if (e.chain === 'btc' || e.status !== 'finalized' || e.finalityCheck === 'conflict') return;
  const saved = e.paymentEvidence;
  const safe = !!(e.business || e.safeProposalId);
  if (safe && e.business?.businessStatus !== 'executed') return;
  if (!receipt && saved && saved.chainId === e.chainId && saved.txHash === e.txHash &&
      sameAddress(saved.payer, safe ? e.counterparty ?? '' : e.from) &&
      isHex(saved.recipient, 20) && !sameAddress(saved.payer, saved.recipient) &&
      (saved.asset === 'native' || (saved.version === VERSION && saved.asset === 'erc20' && isHex(saved.blockHash, 32) && saved.blockHash === e.blockHash))) return saved;
  if (safe) return;
  return identify(decodeSignedEip1559(e.raw), { chainId: e.chainId, payer: e.from, txHash: e.txHash }, e.blockHash, receipt);
}

// 旧版已清理签名原文时，仅从同一笔已批准计划的 EIP-1559 待签字节恢复。
// 签名和待签编码的前八个字段相同，且收款人必须与当时落库的执行摘要一致。
export function recoverPayment(e: Execution, p?: Plan, receipt?: Receipt): PaymentEvidence | undefined {
  if (!p || p.kind !== 'evm-tx' || p.status !== 'approved' || p.safeProposalId || e.safeProposalId ||
      p.planId !== e.planId || p.digest !== e.digest || p.chainId !== e.chainId || p.networkId !== e.networkId ||
      !sameAddress(p.from, e.from) || !e.counterparty || e.raw !== '0x') return;
  const proof = paymentEvidence({ ...e, raw: p.unsignedTx }, receipt);
  return proof && sameAddress(proof.recipient, e.counterparty) ? proof : undefined;
}
