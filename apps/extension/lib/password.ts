// 新密码强度规则（审计 M-1）。只用于设新密码（创建、导入、修改）；解锁、签名、导出等核对已有密码时不用，
// 已有钱包的旧密码不受影响。核心（Rust）另有至少 12 字节的兜底检查。
//
// 密钥库被拿走后，唯一能挡住离线爆破的是密码本身：Argon2id 让每次猜测变慢，但挡不住“password1”这类常见密码。

export const MIN_PASSWORD_CHARS = 12;
export const MAX_PASSWORD_CHARS = 256;

/** 与新密码统一按 Unicode 码点计上限，旧密码不重新套用强度规则。 */
export function validExistingPassword(pw: unknown): pw is string {
  return typeof pw === 'string' && pw.length > 0 && pw.length <= 2 * MAX_PASSWORD_CHARS && [...pw].length <= MAX_PASSWORD_CHARS;
}

/** 去掉大小写、空白与符号后完全等于其中之一，视为常见密码。 */
const COMMON = [
  'password', 'passw0rd', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'iloveyou', 'admin', 'welcome',
  'letmein', 'abc123', 'abcdef', 'abcdefg', 'abcdefgh', 'monkey', 'dragon', 'football', 'baseball', 'sunshine',
  'princess', 'starwars', 'whatever', 'trustno1', 'bitcoin', 'ethereum', 'crypto', 'wallet', 'metamask',
];

export type PasswordProblem = 'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_WEAK';

/** 新密码有什么问题；没有问题返回 null。 */
export function newPasswordProblem(pw: unknown): PasswordProblem | null {
  if (typeof pw !== 'string') return 'PASSWORD_TOO_SHORT';
  const chars = [...pw];
  if (chars.length < MIN_PASSWORD_CHARS) return 'PASSWORD_TOO_SHORT';
  if (chars.length > MAX_PASSWORD_CHARS) return 'PASSWORD_TOO_WEAK';
  // 不同字符太少（如 “aaaaaaaaaaaa”、“121212121212”）
  if (new Set(chars.map((c) => c.toLowerCase())).size < 6) return 'PASSWORD_TOO_WEAK';
  // 连续递增或递减的字符（如 “123456789012”、“abcdefghijkl”）
  const codes = chars.map((c) => c.codePointAt(0)!);
  let run = 1;
  let longest = 1;
  for (let i = 1; i < codes.length; i++) {
    const d = codes[i]! - codes[i - 1]!;
    run = (d === 1 || d === -1) && (i < 2 || codes[i - 1]! - codes[i - 2]! === d) ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  if (longest * 2 > chars.length) return 'PASSWORD_TOO_WEAK';
  // 常见密码加数字或符号（如 “Password1234!”）
  const core = pw.toLowerCase().replace(/[^a-z]/g, '');
  if (core.length > 0 && COMMON.some((c) => core === c || core === c.repeat(2))) return 'PASSWORD_TOO_WEAK';
  return null;
}

/** 0–4 的强度分，只用于界面提示；能否使用以 newPasswordProblem 为准。 */
export function passwordScore(pw: string): number {
  if (newPasswordProblem(pw)) return 0;
  const len = [...pw].length;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  return Math.min(4, 1 + (len >= 16 ? 1 : 0) + (len >= 20 ? 1 : 0) + (classes >= 3 ? 1 : 0));
}
