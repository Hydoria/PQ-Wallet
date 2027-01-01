// 找出交易或离线授权的授权对象，查它是不是普通账户。查询失败时返回 undefined，不提示也不阻塞。
import { decodeCall } from '../lib/abi';
import { isEvmAddress } from '../lib/address-safety';
import { PERMIT_TYPES } from '../lib/risk';
import * as rpc from '../lib/rpc';
import type { Network, SimChanges } from '../lib/types';

export function txSpenders(data: string, changes?: SimChanges): string[] {
  const c = decodeCall(data);
  switch (c.kind) {
    case 'erc20-approve':
    case 'erc20-increaseAllowance':
    case 'permit2-approve':
      return c.amount > 0n ? [c.spender] : [];
    case 'setApprovalForAll':
      return c.approved ? [c.operator] : [];
    default:
      return changes?.approvals.map((a) => a.spender) ?? [];
  }
}

export function permitSpenders(json: string): string[] {
  const d = JSON.parse(json);
  return PERMIT_TYPES.has(d?.primaryType) && isEvmAddress(d.message?.spender) ? [d.message.spender] : [];
}

export async function anyAccount(net: Network, spenders: string[]): Promise<boolean | undefined> {
  try {
    const codes = await Promise.all([...new Set(spenders)].slice(0, 10).map((a) => rpc.getCode(net, a)));
    // EIP-7702 委托（0xef0100 + 地址）的账户仍由私钥控制，按普通账户算
    return codes.some((c) => /^0x(ef0100[0-9a-f]{40})?$/i.test(c)) || undefined;
  } catch {
    return undefined;
  }
}
