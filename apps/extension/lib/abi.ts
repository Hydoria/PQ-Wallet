// 最小 ABI 编解码：只覆盖钱包需要识别的调用（转账、授权）。未知调用一律按“无法解码”处理。
import type { Hex } from './hex';
import { MAX_UINT256 } from './units';

export const SEL = {
  transfer: '0xa9059cbb',
  transferFrom: '0x23b872dd',
  approve: '0x095ea7b3',
  increaseAllowance: '0x39509351',
  setApprovalForAll: '0xa22cb465',
  balanceOf: '0x70a08231',
  allowance: '0xdd62ed3e',
  decimals: '0x313ce567',
  symbol: '0x95d89b41',
  /** Uniswap Permit2：approve(address token, address spender, uint160 amount, uint48 expiration) */
  permit2Approve: '0x87517c45',
} as const;

// 常见函数名，只用于显示。任何合约都能使用相同的选择器，不能据此判断调用是否安全。
const COMMON_FUNCTIONS: Record<string, string> = {
  '0xd0e30db0': 'deposit', '0x6e553f65': 'deposit', '0x2e1a7d4d': 'withdraw', '0xb460af94': 'withdraw', '0xba087652': 'redeem',
  '0xa0712d68': 'mint', '0x40c10f19': 'mint', '0x42966c68': 'burn', '0x4e71d92d': 'claim', '0x1e83409a': 'claim',
  '0xa694fc3a': 'stake', '0x2e17de78': 'unstake', '0xac9650d8': 'multicall', '0x5ae401dc': 'multicall',
  '0x24856bc3': 'execute', '0x3593564c': 'execute', '0x617ba037': 'supply', '0xa415bcad': 'borrow', '0x573ade81': 'repay',
  '0x38ed1739': 'swapExactTokensForTokens', '0x7ff36ab5': 'swapExactETHForTokens', '0x18cbafe5': 'swapExactTokensForETH',
  '0x8803dbee': 'swapTokensForExactTokens', '0x42842e0e': 'safeTransferFrom', '0xf242432a': 'safeTransferFrom',
  '0xf2fde38b': 'transferOwnership', '0x5c19a95c': 'delegate', '0x3659cfe6': 'upgradeTo', '0x4f1ef286': 'upgradeToAndCall',
  '0xd505accf': 'permit',
};
export const functionName = (selector: string): string | undefined => COMMON_FUNCTIONS[selector.toLowerCase()];

function word(v: bigint): string {
  if (v < 0n || v > MAX_UINT256) throw new Error('ABI_RANGE');
  return v.toString(16).padStart(64, '0');
}

function addrWord(a: string): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) throw new Error('ABI_ADDRESS');
  return a.slice(2).toLowerCase().padStart(64, '0');
}

export function encodeTransfer(to: string, amount: bigint): Hex {
  return `${SEL.transfer}${addrWord(to)}${word(amount)}` as Hex;
}
export function encodeApprove(spender: string, amount: bigint): Hex {
  return `${SEL.approve}${addrWord(spender)}${word(amount)}` as Hex;
}
export function encodeSetApprovalForAll(operator: string, approved: boolean): Hex {
  return `${SEL.setApprovalForAll}${addrWord(operator)}${word(approved ? 1n : 0n)}` as Hex;
}
/** Permit2 approve(token, spender, amount, expiration)；amount 和 expiration 都给 0 即撤销 */
export function encodePermit2Approve(token: string, spender: string, amount: bigint, expiration: bigint): Hex {
  return `${SEL.permit2Approve}${addrWord(token)}${addrWord(spender)}${word(amount)}${word(expiration)}` as Hex;
}
export function encodeBalanceOf(owner: string): Hex {
  return `${SEL.balanceOf}${addrWord(owner)}` as Hex;
}
export function encodeAllowance(owner: string, spender: string): Hex {
  return `${SEL.allowance}${addrWord(owner)}${addrWord(spender)}` as Hex;
}

function readWord(data: string, i: number): string | null {
  const s = data.slice(10 + 64 * i, 10 + 64 * (i + 1));
  return s.length === 64 ? s : null;
}
function readAddr(data: string, i: number): string | null {
  const w = readWord(data, i);
  if (!w || !/^0{24}/.test(w)) return null; // 高 12 字节必须为 0（规范编码）
  return '0x' + w.slice(24);
}
function readUint(data: string, i: number): bigint | null {
  const w = readWord(data, i);
  return w ? BigInt('0x' + w) : null;
}

export type DecodedCall =
  | { kind: 'none' } // 无 calldata：原生币转账
  | { kind: 'erc20-transfer'; to: string; amount: bigint }
  | { kind: 'erc20-transferFrom'; from: string; to: string; amount: bigint }
  | { kind: 'erc20-approve'; spender: string; amount: bigint }
  | { kind: 'erc20-increaseAllowance'; spender: string; amount: bigint }
  | { kind: 'setApprovalForAll'; operator: string; approved: boolean }
  | { kind: 'permit2-approve'; token: string; spender: string; amount: bigint; expiration: bigint }
  | { kind: 'unknown'; selector: string }
  // 发往钱包内置保险箱工厂的部署调用（由 WASM safe_decode_deploy_call 识别，地址按链编译进包）
  | { kind: 'vault-adapter'; ecdsa: string | null }
  | { kind: 'vault-create'; owners: string[]; threshold: string; clean: boolean };

/** WASM `safe_decode_deploy_call` 的返回。 */
export type VaultDeployCall = { kind: 'adapter'; ecdsa: string | null; blobLen: number } | { kind: 'create'; owners: string[]; threshold: string; clean: boolean };

/** 严格解码：参数个数与长度必须精确匹配，否则视为未知调用。 */
export function decodeCall(data: string): DecodedCall {
  const d = data.toLowerCase();
  if (d === '0x') return { kind: 'none' };
  const sel = d.slice(0, 10);
  const args = (n: number) => d.length === 10 + 64 * n;
  const unknown = { kind: 'unknown', selector: sel } as const;
  switch (sel) {
    case SEL.transfer: {
      const to = readAddr(d, 0), amount = readUint(d, 1);
      return args(2) && to && amount !== null ? { kind: 'erc20-transfer', to, amount } : unknown;
    }
    case SEL.transferFrom: {
      const from = readAddr(d, 0), to = readAddr(d, 1), amount = readUint(d, 2);
      return args(3) && from && to && amount !== null ? { kind: 'erc20-transferFrom', from, to, amount } : unknown;
    }
    case SEL.approve: {
      const spender = readAddr(d, 0), amount = readUint(d, 1);
      return args(2) && spender && amount !== null ? { kind: 'erc20-approve', spender, amount } : unknown;
    }
    case SEL.increaseAllowance: {
      const spender = readAddr(d, 0), amount = readUint(d, 1);
      return args(2) && spender && amount !== null ? { kind: 'erc20-increaseAllowance', spender, amount } : unknown;
    }
    case SEL.setApprovalForAll: {
      const operator = readAddr(d, 0), b = readUint(d, 1);
      return args(2) && operator && (b === 0n || b === 1n) ? { kind: 'setApprovalForAll', operator, approved: b === 1n } : unknown;
    }
    case SEL.permit2Approve: {
      const token = readAddr(d, 0), spender = readAddr(d, 1), amount = readUint(d, 2), exp = readUint(d, 3);
      return args(4) && token && spender && amount !== null && exp !== null
        ? { kind: 'permit2-approve', token, spender, amount, expiration: exp }
        : unknown;
    }
    default:
      return unknown;
  }
}

/** 解码 ABI string 返回值（代币 symbol）；兼容 bytes32。结果不可信，需净化后展示。 */
export function decodeAbiString(ret: string): string | null {
  const h = ret.startsWith('0x') ? ret.slice(2) : ret;
  try {
    if (h.length === 64) {
      // bytes32
      const bytes = h.match(/../g)!.map((x) => parseInt(x, 16)).filter((b) => b !== 0);
      return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
    }
    const off = Number(BigInt('0x' + h.slice(0, 64)));
    const len = Number(BigInt('0x' + h.slice(off * 2, off * 2 + 64)));
    if (len > 256) return null;
    const body = h.slice(off * 2 + 64, off * 2 + 64 + len * 2);
    if (body.length !== len * 2) return null;
    const bytes = new Uint8Array(body.match(/../g)?.map((x) => parseInt(x, 16)) ?? []);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
