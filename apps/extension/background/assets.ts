import { walletEpoch, checkWallet } from '../lib/wallet-epoch';
// 余额、代币、收款人、网络管理与钱包页转账。
import { SEL, decodeAbiString, decodeCall, encodeBalanceOf, encodeTransfer } from '../lib/abi';
import { isEvmAddress, sameAddress } from '../lib/address-safety';
import { loadCore } from '../lib/core';
import { KV, STORES, audit, del, getAll, kvGet, kvSet, put } from '../lib/db';
import type { Hex } from '../lib/hex';
import { BUILTIN_NETWORKS, rpcUrlAllowed } from '../lib/networks';
import * as rpc from '../lib/rpc';
import { sanitizeText, symbolSuspicious } from '../lib/text-safety';
import { decodeSignedEip1559 } from '../lib/signed-evm';
import type { Execution, Network, Recipient, RequestSource, Token } from '../lib/types';
import { formatUnits, parseUnits } from '../lib/units';
import { proposeTx } from './plans';
import { accounts, allNetworks, currentNetwork, customNetworks, getNetwork, tokens } from './settings';

export async function balances(accountIndex: number, networkId?: string) {
  const net = networkId ? await networkById(networkId) : await currentNetwork();
  const acc = (await accounts()).find((a) => a.index === accountIndex);
  if (!acc) throw new Error('UNKNOWN_ACCOUNT');
  const native = await rpc.getBalance(net, acc.address);
  return {
    network: net,
    address: acc.address,
    native: { symbol: net.nativeSymbol, decimals: 18, balance: native.value.toString(), crossCheck: native.crossCheck },
    tokens: await tokenBalances(net, acc.address),
  };
}

/** 用户添加过的代币及余额；单个代币读取失败不影响其他代币。 */
export async function tokenBalances(net: Network, owner: string) {
  return Promise.all(
    (await tokens(net.id)).map(async (t) => {
      try {
        const r = await rpc.ethCall(net, { to: t.address, data: encodeBalanceOf(owner) });
        return { ...t, balance: BigInt(r.slice(0, 66)).toString(), error: undefined as string | undefined };
      } catch (e) {
        return { ...t, balance: null, error: String((e as Error).message).slice(0, 100) };
      }
    }),
  );
}

/** 已签交易要转出的金额，用于链上确认前的记录；合约调用没有附带原生币、或代币不在列表里时没有。 */
export async function signedPayment(e: Execution): Promise<Execution['payment']> {
  const tx = e.chain === 'btc' ? null : decodeSignedEip1559(e.raw);
  if (!tx?.to) return undefined;
  const c = decodeCall(tx.data);
  if (c.kind === 'erc20-transfer') {
    const t = (await tokens(e.networkId)).find((x) => sameAddress(x.address, tx.to!));
    return t && { amount: c.amount.toString(), symbol: t.symbol, decimals: t.decimals };
  }
  const net = tx.value > 0n ? await getNetwork(e.networkId) : undefined;
  return net && { amount: tx.value.toString(), symbol: net.nativeSymbol, decimals: 18 };
}

export async function addToken(address: unknown, networkId?: string): Promise<Token> {
  const born = walletEpoch();
  if (!isEvmAddress(address)) throw new Error('BAD_ADDRESS');
  const core = await loadCore();
  const addr = core.evm_checksum_address(address);
  const net = networkId ? await networkById(networkId) : await currentNetwork();
  const code = await rpc.getCode(net, addr);
  if (code === '0x') throw new Error('NOT_A_CONTRACT');
  const dec = await rpc.ethCall(net, { to: addr, data: SEL.decimals as Hex });
  const decimals = Number(BigInt(dec.slice(0, 66)));
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new Error('BAD_DECIMALS');
  const symRaw = decodeAbiString(await rpc.ethCall(net, { to: addr, data: SEL.symbol as Hex }));
  // 代币元数据不可信：净化后保存；可疑符号加标注
  let symbol = sanitizeText(symRaw ?? '?', 16) || '?';
  if (symbolSuspicious(symbol)) symbol = `⚠${symbol}`;
  const all = (await kvGet<Token[]>(KV.tokens)) ?? [];
  if (all.some((t) => t.networkId === net.id && sameAddress(t.address, addr))) throw new Error('TOKEN_EXISTS');
  const t: Token = { networkId: net.id, address: addr, symbol, decimals, addedAt: Date.now() };
  await kvSet(KV.tokens, [...all, t], born);
  return t;
}

export async function removeToken(networkId: unknown, address: unknown) {
  const born = walletEpoch();
  const all = (await kvGet<Token[]>(KV.tokens)) ?? [];
  await kvSet(KV.tokens, all.filter((t) => !(t.networkId === networkId && typeof address === 'string' && sameAddress(t.address, address))), born);
}

export async function addNetwork(n: unknown): Promise<Network> {
  const born = walletEpoch();
  const o = (n ?? {}) as Record<string, unknown>;
  const rpcUrl = String(o.rpcUrl ?? '');
  if (!rpcUrlAllowed(rpcUrl)) throw new Error('RPC_URL_NOT_ALLOWED');
  const name = sanitizeText(o.name, 40);
  const symbol = sanitizeText(o.nativeSymbol, 12) || 'ETH';
  if (!name) throw new Error('NAME_REQUIRED');
  // 链 ID 以 RPC 实测为准，并与用户填写的值核对（防止 RPC 冒充其他链）
  const chainId = await rpc.getChainId(rpcUrl);
  if (o.chainId !== undefined && Number(o.chainId) !== chainId) throw new Error('CHAIN_ID_MISMATCH');
  // 可选的第二个 RPC：用于余额与 nonce 交叉核对（架构 §9），链 ID 同样实测核对
  const rpcUrl2 = String(o.rpcUrl2 ?? '').trim();
  const rpcUrls = [rpcUrl];
  if (rpcUrl2 && rpcUrl2 !== rpcUrl) {
    if (!rpcUrlAllowed(rpcUrl2)) throw new Error('RPC_URL_NOT_ALLOWED');
    if ((await rpc.getChainId(rpcUrl2)) !== chainId) throw new Error('CHAIN_ID_MISMATCH');
    rpcUrls.push(rpcUrl2);
  }
  const id = `eip155:${chainId}`;
  const builtin = BUILTIN_NETWORKS.find((n) => n.id === id);
  const net: Network = { ...builtin, id, chainId, name, rpcUrls, nativeSymbol: o.nativeSymbol ? symbol : builtin?.nativeSymbol ?? symbol, testnet: builtin?.testnet ?? !!o.testnet, custom: true };
  const custom = (await customNetworks()).filter((x) => x.id !== id);
  await kvSet(KV.networks, [...custom, net], born);
  await audit('wallet-ui', 'addNetwork', `${id} ${rpcUrls.join(' ')}`);
  return net;
}

export async function removeNetwork(id: unknown) {
  const born = walletEpoch();
  await kvSet(KV.networks, (await customNetworks()).filter((x) => x.id !== id), born);
}

export async function listNetworks() {
  return allNetworks();
}

export async function recipients(): Promise<Recipient[]> {
  return getAll<Recipient>(STORES.recipients);
}

export async function addRecipient(address: unknown, label: unknown): Promise<void> {
  const born = walletEpoch();
  if (!isEvmAddress(address)) throw new Error('BAD_ADDRESS');
  const core = await loadCore();
  const addr = core.evm_checksum_address(address);
  await put(STORES.recipients, { address: addr, label: sanitizeText(label, 40) || addr.slice(0, 10), addedAt: Date.now(), uses: 0 } satisfies Recipient, undefined, born);
}

export async function removeRecipient(address: unknown) {
  if (typeof address === 'string') await del(STORES.recipients, address);
}

/** 钱包页（或对话、页面意图）发起的转账：金额以十进制字符串给出，由确定性代码换算为最小单位。 */
export async function proposeTransfer(m: { accountIndex: unknown; to: unknown; amount: unknown; token?: unknown; note?: unknown; networkId?: string }, source: RequestSource) {
  const born = walletEpoch();
  const net = m.networkId ? await networkById(m.networkId) : await currentNetwork();
  if (!isEvmAddress(m.to)) throw new Error('BAD_ADDRESS');
  if (typeof m.amount !== 'string') throw new Error('AMOUNT_FORMAT');
  const idx = Number(m.accountIndex ?? 0);
  if (m.token) {
    const t = (await tokens(net.id)).find((x) => typeof m.token === 'string' && sameAddress(x.address, m.token));
    if (!t) throw new Error('UNKNOWN_TOKEN');
    const amt = parseUnits(m.amount, t.decimals);
    if (amt <= 0n) throw new Error('AMOUNT_ZERO');
    checkWallet(born);
    return proposeTx({
      networkId: net.id, accountIndex: idx, to: t.address, value: 0n, data: encodeTransfer(m.to, amt), source,
      note: typeof m.note === 'string' ? m.note : undefined, tokenHint: { address: t.address, symbol: t.symbol, decimals: t.decimals },
    });
  }
  const v = parseUnits(m.amount, 18);
  if (v <= 0n) throw new Error('AMOUNT_ZERO');
  checkWallet(born);
  return proposeTx({ networkId: net.id, accountIndex: idx, to: m.to, value: v, data: '0x', source, note: typeof m.note === 'string' ? m.note : undefined });
}

/** Maximum is a quote; the confirmation window recalculates fees before signing. */
export async function maxTransfer(accountIndex: number, to: unknown, networkId: string) {
  if (!isEvmAddress(to)) throw new Error('BAD_ADDRESS');
  const net = await networkById(networkId);
  const acc = (await accounts()).find((a) => a.index === accountIndex);
  if (!acc) throw new Error('UNKNOWN_ACCOUNT');
  const [balance, fees] = await Promise.all([rpc.getBalance(net, acc.address), rpc.suggestFees(net)]);
  const estimate = await rpc.estimateGas(net, { from: acc.address, to, value: 1n, data: '0x' });
  if (estimate < 21000n || estimate > 125_000_000n) throw new Error('RPC_MALFORMED');
  const gas = estimate === 21000n ? estimate : (estimate * 12n) / 10n;
  const value = balance.value - gas * fees.maxFeePerGas;
  return { amount: formatUnits(value > 0n ? value : 0n, 18) };
}

export { getNetwork };

/** 按 ID 取网络（AI 对话绑定的网络）；找不到时报错，不退回当前网络。 */
export async function networkById(id: string) {
  const n = await getNetwork(id);
  if (!n) throw new Error('UNKNOWN_NETWORK');
  return n;
}
