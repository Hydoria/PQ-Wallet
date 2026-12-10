// 地址投毒防护（架构 §10.6、威胁模型 TM 地址投毒）。
import type { Recipient, RiskFinding } from './types';
import { tr } from '@/lib/i18n';

const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;

export function isEvmAddress(s: unknown): s is string {
  return typeof s === 'string' && ADDR_RE.test(s);
}

export function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** 首尾相同、中间不同：典型的地址投毒（攻击者生成首尾相同的靓号地址）。 */
export function lookalike(a: string, b: string, head = 4, tail = 4): boolean {
  const x = a.toLowerCase().slice(2);
  const y = b.toLowerCase().slice(2);
  if (x === y) return false;
  return x.slice(0, head) === y.slice(0, head) && x.slice(-tail) === y.slice(-tail);
}

export interface AddressContext {
  recipients: Recipient[];
  /** 本钱包自己的账户 */
  ownAccounts: string[];
  /** 历史交易对手（来自本地执行记录） */
  history: string[];
  /** 可选的已知恶意地址（本地匹配，不上传） */
  blocklist?: string[];
  /** 本钱包所知保险箱的成员地址（适配器合约）：转进去的资产取不出（审计 PQ-08） */
  vaultMembers?: string[];
}

/** 对一个目标地址做投毒、首次与阻止检查。 */
export function assessAddress(addr: string, ctx: AddressContext, kind: '收款人' | '合约' | '授权对象'): RiskFinding[] {
  const out: RiskFinding[] = [];
  // kind 是固定的三个类别之一（下面的判断用它），role 是按界面语言显示的名称
  const role = kind === '收款人' ? tr('收款人') : kind === '合约' ? tr('合约') : tr('授权对象');
  if (ctx.blocklist?.some((b) => sameAddress(b, addr))) {
    out.push({ code: 'ADDRESS_BLOCKLISTED', level: 'blocked', message: tr('{role}地址在已知恶意地址列表中', { role }) });
    return out;
  }
  if (/^0x0{40}$/i.test(addr)) {
    out.push({ code: 'ZERO_ADDRESS', level: 'blocked', message: tr('{role}是零地址，资产将无法找回', { role }) });
    return out;
  }
  if (kind !== '合约' && ctx.vaultMembers?.some((m) => sameAddress(m, addr))) {
    out.push({ code: 'VAULT_MEMBER_ADDRESS', level: 'blocked', message: tr('{role}是保险箱的成员地址（验证签名用的合约），它不能转出资产，转进去就取不回。要存入保险箱，请用保险箱地址', { role }) });
    return out;
  }
  const known = [...ctx.recipients.map((r) => r.address), ...ctx.ownAccounts, ...ctx.history];
  const similar = known.find((k) => lookalike(k, addr));
  if (similar) {
    out.push({
      code: 'ADDRESS_LOOKALIKE',
      level: 'high',
      message: tr('{role}地址与你用过的地址 {1}…{2} 首尾相同但中间不同，可能是地址投毒', { role, 1: similar.slice(0, 6), 2: similar.slice(-4) }),
    });
  }
  const isOwn = ctx.ownAccounts.some((a) => sameAddress(a, addr));
  const isRecipient = ctx.recipients.some((r) => sameAddress(r.address, addr));
  if (!isOwn && !isRecipient && kind === '收款人') {
    out.push({ code: 'FIRST_TIME_RECIPIENT', level: 'elevated', message: tr('首次向该地址付款，请逐字核对完整地址') });
  }
  return out;
}
