// 金额换算：全部用 bigint 与十进制字符串，不经过浮点数（架构约束 13：数字由确定性代码计算）。

const DEC_RE = /^(0|[1-9][0-9]*)(\.[0-9]+)?$/;

/** "1.5" + 18 位小数 → 1500000000000000000n。超过精度或格式错误时抛错，不做四舍五入。 */
export function parseUnits(s: string, decimals: number): bigint {
  const t = s.trim();
  if (!DEC_RE.test(t)) throw new Error('AMOUNT_FORMAT');
  const [i = '0', frac = ''] = t.split('.');
  if (frac.length > decimals) throw new Error('AMOUNT_PRECISION');
  return BigInt(i) * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals) || '0');
}

/** 最小单位 → 十进制字符串，去掉末尾的 0。 */
export function formatUnits(v: bigint, decimals: number, maxFrac = decimals): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const base = 10n ** BigInt(decimals);
  const i = a / base;
  let f = (a % base).toString().padStart(decimals, '0').slice(0, maxFrac).replace(/0+$/, '');
  const s = f ? `${i}.${f}` : `${i}`;
  return neg ? `-${s}` : s;
}

export const MAX_UINT256 = (1n << 256n) - 1n;

export const formatBalance = (v: string | bigint | null | undefined, decimals = 18) => (v === null || v === undefined ? '—' : trim(formatUnits(BigInt(v), decimals)));
function trim(s: string) {
  const [i, f] = s.split('.');
  if (i === '0' && f && /^0{6}/.test(f) && /[1-9]/.test(f)) return '<0.000001';
  return f ? `${i}.${f.slice(0, 6).replace(/0+$/, '') || '0'}` : s;
}
