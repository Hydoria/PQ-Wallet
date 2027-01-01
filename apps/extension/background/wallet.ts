// 钱包生命周期：创建、导入、解锁、锁定、认证器登记、账户派生。
import { replaceWallet, walletEpoch, walletContext, invalidateSession, lockTicket, checkTicket, confirmSession, observeSession } from '../lib/wallet-epoch';
import { KV, STORES, audit, openDb, kvGet, kvSet } from '../lib/db';
import type { Account } from '../lib/types';
import type { UiContext } from './ai';
import { accounts, getSettings } from './settings';
import { signer, signerStatus, hasOffscreen } from './signer-host';
import { tr } from '@/lib/i18n';
import { newPasswordProblem, validExistingPassword } from '@/lib/password';

export async function hasWallet(): Promise<boolean> {
  return !!(await kvGet<string>(KV.vault));
}

export async function walletState() {
  const ticket = lockTicket();
  const exists = await hasWallet();
  const st = exists ? await signerStatus() : { unlocked: false, hasAuthenticator: false };
  const ui = await kvGet<UiContext>(KV.uiContext);
  return {
    exists,
    unlocked: exists && observeSession(st.unlocked, ticket, st.sessionId),
    hasAuthenticator: !!(await kvGet<string>(KV.authenticator)),
    backupConfirmed: !!(await kvGet<boolean>(KV.backupConfirmed)),
    accounts: await accounts(),
    selectedAccount: ui?.accountIndex,
    selectedVault: ui?.chain === 'evm' ? ui.vault : null,
  };
}

/** 核对已有密码（导出、登记认证器）：只做基本格式检查，旧钱包的密码不受新强度规则影响。 */
function checkPassword(pw: unknown): string {
  if (!validExistingPassword(pw)) throw new Error('WRONG_PASSWORD');
  return pw;
}

/** 设新密码（创建、导入、修改）：按强度规则检查（审计 M-1）。 */
function checkNewPassword(pw: unknown): string {
  const problem = newPasswordProblem(pw);
  if (problem) throw new Error(problem);
  return pw as string;
}

async function deriveAccounts(count: number, born = walletEpoch()): Promise<Account[]> {
  const prev = await accounts();
  const r = await signer<{ addresses: string[] }>({ op: 'addresses', indices: [...Array(count).keys()] });
  const list = r.addresses.map((address, index) => ({ index, address, label: prev[index]?.label ?? tr('账户 {0}', { 0: index + 1 }) }));
  await kvSet(KV.accounts, list, born);
  return list;
}

// 事务内不等待 Worker 或网络；先检查读到的密钥库版本，再提交全部数据。
export async function commitVault(expected: string | undefined, entries: Record<string, unknown>, clearAll = false) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(clearAll ? Object.values(STORES) : [STORES.kv], 'readwrite', { durability: 'strict' });
    const kv = tx.objectStore(STORES.kv);
    const check = kv.get(KV.vault);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('KEYSTORE_WRITE_FAILED'));
    check.onsuccess = () => {
      if (check.result !== expected) return tx.abort();
      if (clearAll) for (const name of Object.values(STORES)) tx.objectStore(name).clear();
      for (const [key, value] of Object.entries(entries)) kv.put(value, key);
    };
  });
}

async function initialize(vault: string, password: string, imported: boolean, ticket: number) {
  try {
    const active = await unlockHost({ vault, password, idleMs: (await getSettings()).idleMinutes * 60_000 }, ticket);
    const { addresses } = await signer<{ addresses: string[] }>({ op: 'addresses', indices: [0] });
    checkTicket(active);
    if (!addresses[0]) throw new Error('NO_WALLET');
    await commitVault(undefined, {
      [KV.vault]: vault, [KV.backupConfirmed]: imported, [KV.keysOnlyOrigin]: imported,
      [KV.accounts]: [{ index: 0, address: addresses[0], label: tr('账户 {0}', { 0: 1 }) }],
    });
  } catch (error) {
    await lock();
    throw error;
  }
  await audit('wallet-ui', imported ? 'importWallet' : 'createWallet', '').catch(() => {});
}

/** 创建：返回助记词（只此一次），由钱包页展示给用户抄写并校验。 */
export async function createWallet(password: unknown): Promise<{ mnemonic: string }> {
  const ticket = lockTicket();
  return navigator.locks.request('wallet-initialization', () => createNewWallet(password, ticket));
}

async function createNewWallet(password: unknown, ticket: number): Promise<{ mnemonic: string }> {
  if (await hasWallet()) throw new Error('WALLET_EXISTS');
  const pw = checkNewPassword(password);
  const r = await signer<{ vault: string; mnemonic: string }>({ op: 'create', password: pw });
  await initialize(r.vault, pw, false, ticket);
  return { mnemonic: r.mnemonic };
}

export async function importWallet(phrase: unknown, password: unknown): Promise<void> {
  const ticket = lockTicket();
  return navigator.locks.request('wallet-initialization', () => importNewWallet(phrase, password, ticket));
}

async function importNewWallet(phrase: unknown, password: unknown, ticket: number): Promise<void> {
  if (await hasWallet()) throw new Error('WALLET_EXISTS');
  if (typeof phrase !== 'string' || phrase.length > 400) throw new Error('INVALID_MNEMONIC');
  const pw = checkNewPassword(password);
  const r = await signer<{ vault: string }>({ op: 'import', phrase: phrase.trim().toLowerCase().split(/\s+/).join(' '), password: pw });
  await initialize(r.vault, pw, true, ticket);
}

let locking: Promise<void> | undefined;

// Called while holding wallet-initialization. A lock preempts even a pending unlock.
export async function unlockHost(payload: Record<string, unknown>, ticket: number) {
  if (locking) await locking;
  checkTicket(ticket);
  invalidateSession();
  const attempt = lockTicket();
  const reply = await signer({ ...payload, op: 'unlock' });
  if (attempt !== lockTicket() || reply?.unlocked !== true || !reply.sessionId) {
    await lock();
    throw new Error('LOCKED');
  }
  confirmSession(attempt, reply.sessionId);
  return attempt;
}

export async function unlock(password: unknown, ticket = lockTicket()): Promise<void> {
  const vault = await kvGet<string>(KV.vault);
  if (!vault) throw new Error('NO_WALLET');
  if (!validExistingPassword(password)) throw new Error('WRONG_PASSWORD');
  const s = await getSettings();
  const authRecord = await kvGet<string>(KV.authenticator);
  const active = await unlockHost({ vault, password, authRecord, idleMs: s.idleMinutes * 60_000 }, ticket);
  const acc = await accounts();
  if (acc.length === 0) await deriveAccounts(1);
  checkTicket(active);
}

let explicitLocks = 0;
export const lockRequests = () => explicitLocks;

export async function lock(): Promise<void> {
  explicitLocks++;
  return lockBeforeReplacement();
}

export async function lockBeforeReplacement(): Promise<void> {
  invalidateSession();
  locking ??= lockHost().finally(() => { locking = undefined; });
  return locking;
}

async function lockHost() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ack = await Promise.race([
      signer({ op: 'lock' }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('LOCK_TIMEOUT')), 5000);
      }),
    ]);
    if (ack?.unlocked === false) return;
  } catch {
    // Lost replies do not establish whether the worker still holds a session.
  } finally {
    clearTimeout(timer);
  }
  try {
    if (!(await hasOffscreen())) return;
    await chrome.offscreen.closeDocument();
    if (!(await hasOffscreen())) {
      await chrome.runtime.sendMessage({ type: 'event', event: 'locked' }).catch(() => {});
      return;
    }
  } catch {
    // Fail closed if the host cannot be inspected or terminated.
  }
  throw new Error('LOCK_UNCONFIRMED');
}

export async function addAccount(): Promise<Account[]> {
  const born = walletEpoch();
  const n = (await accounts()).length;
  if (n >= 20) throw new Error('TOO_MANY_ACCOUNTS');
  return deriveAccounts(n + 1, born);
}

/** 修改账户名称（仅本机显示用，1–24 个字符）。 */
export async function renameAccount(index: unknown, label: unknown): Promise<Account[]> {
  const born = walletEpoch();
  if (typeof index !== 'number' || typeof label !== 'string') throw new Error('BAD_INPUT');
  const name = label.trim();
  if (!name || [...name].length > 24 || /[\u0000-\u001f]/.test(name)) throw new Error('ACCOUNT_NAME');
  const list = await accounts();
  const a = list.find((x) => x.index === index);
  if (!a) throw new Error('BAD_INPUT');
  a.label = name;
  await kvSet(KV.accounts, list, born);
  return list;
}

/** 登记平台认证器（钱包页完成 navigator.credentials.create 后提交公钥）。 */
export async function registerAuthenticator(m: { password: unknown; credentialId: unknown; spki: unknown }, extOrigin: string) {
  const ctx = walletContext();
  await navigator.locks.request('wallet-initialization', async () => {
    ctx.check();
    const vault = await kvGet<string>(KV.vault);
    if (!vault) throw new Error('NO_WALLET');
    if (await kvGet<string>(KV.authenticator)) throw new Error('ALREADY_REGISTERED');
    if (typeof m.credentialId !== 'string' || !m.credentialId || typeof m.spki !== 'string') throw new Error('BAD_INPUT');
    try {
      const r = await signer<{ authRecord: string }>({
        op: 'register', password: checkPassword(m.password), credentialId: m.credentialId,
        spki: m.spki, origin: extOrigin,
      });
      ctx.check();
      if (!r.authRecord) throw new Error('BAD_AUTH_RECORD');
      await commitVault(vault, {
        [KV.authenticator]: r.authRecord,
        [KV.authenticatorCredentialId]: m.credentialId,
      });
    } catch (error) {
      await lock();
      throw error;
    }
  });
  await audit('wallet-ui', 'registerAuthenticator', '');
}

export async function exportMnemonic(password: unknown): Promise<string> {
  const r = await signer<{ mnemonic: string }>({ op: 'exportMnemonic', password: checkPassword(password) });
  await audit('wallet-ui', 'exportMnemonic', '');
  return r.mnemonic;
}

export async function changePassword(oldPw: unknown, newPw: unknown): Promise<void> {
  await navigator.locks.request('wallet-initialization', async () => {
    const vault = await kvGet<string>(KV.vault);
    if (!vault) throw new Error('NO_WALLET');
    const r = await signer<{ vault: string }>({ op: 'changePassword', vault, oldPassword: checkPassword(oldPw), newPassword: checkNewPassword(newPw) });
    invalidateSession();
    await commitVault(vault, { [KV.vault]: r.vault });
    await audit('wallet-ui', 'changePassword', '').catch(() => {});
  });
}

/** 清除本机全部钱包数据（需要用户在钱包页二次确认，资产仍可用助记词恢复）。 */
export async function resetWallet(): Promise<void> {
  await navigator.locks.request('wallet-initialization', async () => {
    const current = await kvGet<string>(KV.vault);
    await replaceWallet(async () => {
      await lock();
      await commitVault(current, {}, true);
    });
    await chrome.runtime.sendMessage({ type: 'event', event: 'walletReplaced' }).catch(() => {});
  });
}
