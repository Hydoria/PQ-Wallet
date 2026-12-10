// 交易后总结的计算部分（架构 §10.5）：只用链上数据确定性计算，AI 叙述另行附加。
import { loadCore } from '../lib/core';
import { decodeCall, encodeAllowance, encodeBalanceOf } from '../lib/abi';
import { quantity, toQuantity } from '../lib/hex';
import * as rpc from '../lib/rpc';
import type { Execution, Network, PostTradeReport } from '../lib/types';
import { tokens } from './settings';
import { tr } from '@/lib/i18n';

async function nativeAt(net: Network, addr: string, block: bigint) {
  return quantity(await rpc.rpcAny<string>(net, 'eth_getBalance', [addr, toQuantity(block)]));
}

async function callAt(net: Network, to: string, data: `0x${string}`, block: bigint) {
  const r = await rpc.ethCall(net, { to, data }, toQuantity(block));
  return r.length >= 66 ? BigInt(r.slice(0, 66)) : 0n;
}

export async function buildReport(e: Execution, net: Network, receipt: rpc.Receipt): Promise<PostTradeReport> {
  const core = await loadCore();
  const bn = quantity(receipt.blockNumber);
  const prev = bn - 1n;
  const fee = quantity(receipt.gasUsed) * quantity(receipt.effectiveGasPrice);
  // 从已签字节解码交易内容（不依赖计划或调用方描述）
  const raw = JSON.parse(core.evm_decode_signed(e.raw));
  void raw;
  const tx = await rpc.rpcAny<{ to: string | null; input: string; value: string }>(net, 'eth_getTransactionByHash', [e.txHash]);
  const changes: PostTradeReport['balanceChanges'] = [];
  const before = await nativeAt(net, e.from, prev);
  const after = await nativeAt(net, e.from, bn);
  changes.push({ asset: 'native', symbol: net.nativeSymbol, decimals: 18, before: before.toString(), after: after.toString(), delta: (after - before).toString() });
  const allowanceChanges: PostTradeReport['allowanceChanges'] = [];
  if (tx?.to) {
    const call = decodeCall(tx.input);
    const known = (await tokens(net.id)).find((t) => t.address.toLowerCase() === tx.to!.toLowerCase());
    if (call.kind === 'erc20-transfer' || call.kind === 'erc20-transferFrom') {
      const b0 = await callAt(net, tx.to, encodeBalanceOf(e.from), prev);
      const b1 = await callAt(net, tx.to, encodeBalanceOf(e.from), bn);
      changes.push({ asset: tx.to, symbol: known?.symbol ?? tr('代币'), decimals: known?.decimals ?? 0, before: b0.toString(), after: b1.toString(), delta: (b1 - b0).toString() });
    }
    if (call.kind === 'erc20-approve' || call.kind === 'erc20-increaseAllowance') {
      const a0 = await callAt(net, tx.to, encodeAllowance(e.from, call.spender), prev);
      const a1 = await callAt(net, tx.to, encodeAllowance(e.from, call.spender), bn);
      allowanceChanges.push({ token: tx.to, spender: call.spender, before: a0.toString(), after: a1.toString() });
    }
  }
  return {
    planId: e.planId,
    txHash: e.txHash,
    status: receipt.status === '0x1' ? 'included' : 'failed',
    networkId: net.id,
    feeWei: fee.toString(),
    nativeSymbol: net.nativeSymbol,
    balanceChanges: changes,
    allowanceChanges,
    generatedAt: Date.now(),
  };
}
