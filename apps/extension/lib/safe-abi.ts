// 保险箱只读调用的最小 ABI 编解码（固定选择器，参数均为静态类型或单个 bytes）。
import type { Hex } from './hex';

export const SAFE_SEL = {
  getOwners: '0xa0e67e2b',
  getThreshold: '0xe75235b8',
  nonce: '0xaffed0e0',
  getModulesPaginated: '0xcc2f8452',
  isValidSignature: '0x1626ba7e',
  /** PqTimelockAllowance.getAllowance(safe, delegate, token) → (amount, spent, periodMin, periodStart) */
  getAllowance: '0xe7092b41',
  /** PqTimelockAllowance.getDelegates(address safe) → address[] */
  getDelegates: '0x169db77d',
  /** PqTimelockAllowance.getTokens(address safe, address delegate) → address[] */
  getTokens: '0x8d0e8e1d',
  /** PqTimelockAllowance.delayOf(address safe) → uint32 */
  delayOf: '0xcf6c566f',
  /** PqTimelockAllowance.recentPayments(address safe, uint256 n) → (uint256[] ids, Payment[] list) */
  recentPayments: '0x819c7c43',
  /** PqTimelockAllowance.queuedPayments(address safe, uint256 start, uint256 n) → (uint256[] ids, Payment[] list)：排队中的付款（分页） */
  queuedPayments: '0x42826267',
  /** PqTimelockAllowance.queuedCount(address safe) → uint256 */
  queuedCount: '0xaa3c8daa',
  /** PqTimelockAllowance.getPayment(uint256 id) → Payment */
  getPayment: '0x3280a836',
  /** PqTimelockAllowance.cancelHash(uint256 id) → bytes32 */
  cancelHash: '0x5f412fcd',
  /** PqTimelockAllowance.recentAdminOps(address safe, uint256 n) → (uint256[] ids, AdminOp[] list) */
  recentAdminOps: '0xa9444880',
  /** PqTimelockAllowance.getAdminOp(uint256 id) → AdminOp */
  getAdminOp: '0x8949464b',
  /** PqTimelockAllowance.cancelAdminHash(uint256 id) → bytes32 */
  cancelAdminHash: '0x7fb94612',
  ecdsaSigner: '0x7854c9f7',
  publicKey: '0x63ffab31',
  verifier: '0x2b7ac3f3',
} as const;

/** ERC-1271 成功返回值 */
export const MAGIC_1271 = '0x1626ba7e';
/** 链表哨兵（Safe 所有者与模块） */
export const SENTINEL = '0x0000000000000000000000000000000000000001';
/** keccak256("guard_manager.guard.address") */
export const GUARD_SLOT = '0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8';
/** keccak256("fallback_manager.handler.address") */
export const FALLBACK_SLOT = '0x6c9a6c4a39284e37ed1cf53d337577d14212a4870fb976a4366c693b939918d5';
/** Safe 1.5 的模块守卫槽 keccak256("module_manager.module_guard.address")；1.4.1 不使用，存在非零值即异常 */

export const word = (v: bigint | string): string => {
  const n = typeof v === 'string' ? BigInt(v) : v;
  return n.toString(16).padStart(64, '0');
};

export function encode(sel: string, ...args: (bigint | string)[]): Hex {
  return (sel + args.map(word).join('')) as Hex;
}

export function wordAt(ret: string, i: number): bigint {
  const h = ret.slice(2 + i * 64, 2 + (i + 1) * 64);
  if (h.length !== 64) throw new Error('ABI_DECODE');
  return BigInt('0x' + h);
}

export function addrAt(ret: string, i: number): string {
  return '0x' + wordAt(ret, i).toString(16).padStart(40, '0');
}

/** 解码返回值中的 address[]（`offset` 为第几个字的偏移量）。 */
export function addressArray(ret: string, offsetWord = 0): string[] {
  const off = Number(wordAt(ret, offsetWord)) / 32;
  const n = Number(wordAt(ret, off));
  if (n > 100) throw new Error('ABI_DECODE');
  return [...Array(n)].map((_, i) => addrAt(ret, off + 1 + i));
}

/** isValidSignature(bytes32,bytes) 调用数据由 WASM 生成；这里判断返回值。 */
export function isMagic(ret: string): boolean {
  return ret.slice(0, 10).toLowerCase() === MAGIC_1271;
}
