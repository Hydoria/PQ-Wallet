// 钱包生命周期：创建、导入、解锁、锁定、认证器登记、账户派生。
import { bumpWalletEpoch } from '../lib/wallet-epoch';
import { KV, STORES, audit, clear, kvGet, kvSet } from '../lib/db';
import type { Account } from '../lib/types';
import { accounts, getSettings } from './settings';
import { signer, signerStatus } from './signer-host';
import { tr } from '@/lib/i18n';
import { newPasswordProblem } from '@/lib/password';

export async function hasWallet(): Promise<boolean> {
  return !!(await kvGet<string>(KV.vault));
}

export async function walletState() {
  const exists = await hasWallet();
  const st = exists ? await signerStatus() : { unlocked: false, hasAuthenticator: false };
  return {
    exists,
    unlocked: st.unlocked,
    hasAuthenticator: !!(await kvGet<string>(KV.authenticator)),
    backupConfirmed: !!(await kvGet<boolean>(KV.backupConfirmed)),
    accounts: await accounts(),
  };
}

/** 核对已有密码（导出、登记认证器）：只做基本格式检查，旧钱包的密码不受新强度规则影响。 */
function checkPassword(pw: unknown): string {
  // 已有密码不会短于 8 位：报“密码错误”，不提示新密码规则
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 256) throw new Error('WRONG_PASSWORD');
  return pw;
}

/** 设新密码（创建、导入、修改）：按强度规则检查（审计 M-1）。 */
function checkNewPassword(pw: unknown): string {
  const problem = newPasswordProblem(pw);
  if (problem) throw new Error(problem);
  return pw as string;
}

async function deriveAccounts(count: number): Promise<Account[]> {
  const prev = await accounts();
  const r = await signer<{ addresses: string[] }>({ op: 'addresses', indices: [...Array(count).keys()] });
  const list = r.addresses.map((address, index) => ({ index, address, label: prev[index]?.label ?? tr('账户 {0}', { 0: index + 1 }) }));
  await kvSet(KV.accounts, list);
  return list;
}

/** 创建：返回助记词（只此一次），由钱包页展示给用户抄写并校验。 */
export async function createWallet(password: unknown): Promise<{ mnemonic: string }> {
  return navigator.locks.request('wallet-initialization', () => createNewWallet(password));
}

async function createNewWallet(password: unknown): Promise<{ mnemonic: string }> {
  if (await hasWallet()) throw new Error('WALLET_EXISTS');
  const pw = checkNewPassword(password);
  const r = await signer<{ vault: string; mnemonic: string }>({ op: 'create', password: pw });
  await kvSet(KV.vault, r.vault);
  await kvSet(KV.backupConfirmed, false);
  await unlock(pw);
  await deriveAccounts(1);
  await audit('wallet-ui', 'createWallet', '');
  return { mnemonic: r.mnemonic };
}

export async function importWallet(phrase: unknown, password: unknown): Promise<void> {
  return navigator.locks.request('wallet-initialization', () => importNewWallet(phrase, password));
}

async function importNewWallet(phrase: unknown, password: unknown): Promise<void> {
  if (await hasWallet()) throw new Error('WALLET_EXISTS');
  if (typeof phrase !== 'string' || phrase.length > 400) throw new Error('INVALID_MNEMONIC');
  const pw = checkNewPassword(password);
  const r = await signer<{ vault: string }>({ op: 'import', phrase: phrase.trim().toLowerCase().split(/\s+/).join(' '), password: pw });
  await kvSet(KV.vault, r.vault);
  await kvSet(KV.backupConfirmed, true); // 导入者已持有助记词
  await unlock(pw);
  await deriveAccounts(1);
  await audit('wallet-ui', 'importWallet', '');
}

export async function unlock(password: unknown): Promise<void> {
  const vault = await kvGet<string>(KV.vault);
  if (!vault) throw new Error('NO_WALLET');
  if (typeof password !== 'string' || password.length > 256) throw new Error('WRONG_PASSWORD');
  const s = await getSettings();
  const authRecord = await kvGet<string>(KV.authenticator);
  await signer({ op: 'unlock', vault, password, authRecord, idleMs: s.idleMinutes * 60_000 });
  const acc = await accounts();
  if (acc.length === 0) await deriveAccounts(1);
}

export async function lock(): Promise<void> {
  try {
    await signer({ op: 'lock' });
  } catch {
    /* 宿主已不存在即已锁定 */
  }
}

export async function addAccount(): Promise<Account[]> {
  const n = (await accounts()).length;
  if (n >= 20) throw new Error('TOO_MANY_ACCOUNTS');
  return deriveAccounts(n + 1);
}

/** 修改账户名称（仅本机显示用，1–24 个字符）。 */
export async function renameAccount(index: unknown, label: unknown): Promise<Account[]> {
  if (typeof index !== 'number' || typeof label !== 'string') throw new Error('BAD_INPUT');
  const name = label.trim();
  if (!name || [...name].length > 24 || /[\u0000-\u001f]/.test(name)) throw new Error('ACCOUNT_NAME');
  const list = await accounts();
  const a = list.find((x) => x.index === index);
  if (!a) throw new Error('BAD_INPUT');
  a.label = name;
  await kvSet(KV.accounts, list);
  return list;
}

/** 登记平台认证器（钱包页完成 navigator.credentials.create 后提交公钥）。 */
export async function registerAuthenticator(m: { password: unknown; credentialId: unknown; spki: unknown }, extOrigin: string) {
  if (await kvGet<string>(KV.authenticator)) throw new Error('ALREADY_REGISTERED');
  if (typeof m.credentialId !== 'string' || typeof m.spki !== 'string') throw new Error('BAD_INPUT');
  const r = await signer<{ authRecord: string }>({
    op: 'register',
    password: checkPassword(m.password),
    credentialId: m.credentialId,
    spki: m.spki,
    origin: extOrigin,
  });
  await kvSet(KV.authenticator, r.authRecord);
  await kvSet(KV.authenticatorCredentialId, m.credentialId);
  await audit('wallet-ui', 'registerAuthenticator', '');
}

export async function exportMnemonic(password: unknown): Promise<string> {
  const r = await signer<{ mnemonic: string }>({ op: 'exportMnemonic', password: checkPassword(password) });
  await audit('wallet-ui', 'exportMnemonic', '');
  return r.mnemonic;
}

export async function changePassword(oldPw: unknown, newPw: unknown): Promise<void> {
  const vault = await kvGet<string>(KV.vault);
  if (!vault) throw new Error('NO_WALLET');
  const r = await signer<{ vault: string }>({ op: 'changePassword', vault, oldPassword: String(oldPw ?? ''), newPassword: checkNewPassword(newPw) });
  await kvSet(KV.vault, r.vault);
  await audit('wallet-ui', 'changePassword', '');
}

/** 清除本机全部钱包数据（需要用户在钱包页二次确认，资产仍可用助记词恢复）。 */
export async function resetWallet(): Promise<void> {
  await lock();
  bumpWalletEpoch();
  for (const s of Object.values(STORES)) await clear(s);
}
