// Keystore 文件导入导出：导出带认证码；导入先核对再落盘；替换另一个钱包前核对当前密码。
import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import * as workerThreads from 'node:worker_threads';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KV, STORES, clear, getAll, kvGet, kvSet, put } from '../../lib/db';
import { exportKeystore, importKeystore, keystoreFileName } from '../../background/keystore';

const A = '0x' + 'ab'.repeat(20);
const B = '0x' + 'cd'.repeat(20);
// 模拟两个钱包：密钥库内容、密码、账户 1 地址、种子
const WALLETS: Record<string, { password: string; address: string; seed: string }> = {
  'VaultA': { password: 'pw-a-correct', address: A, seed: 'seed-a' },
  'VaultB': { password: 'pw-b-correct', address: B, seed: 'seed-b' },
};
const mac = (seed: string, data: string) => createHash('sha256').update(seed + '|' + data).digest('hex');
let session: string | null = 'VaultA';

const mocks = vi.hoisted(() => ({ signer: vi.fn() }));
vi.mock('../../background/signer-host', () => ({ signer: mocks.signer, hasOffscreen: async () => false, signerStatus: async () => ({ unlocked: true, sessionId: 'fixture-session' }) }));

const locks: Pick<LockManager, 'request'> = (workerThreads as { locks?: LockManager }).locks ?? {
  request: ((_: string, cb: () => unknown) => Promise.resolve().then(cb)) as LockManager['request'],
};

beforeEach(async () => {
  vi.stubGlobal('navigator', { locks });
  for (const s of Object.values(STORES)) await clear(s);
  session = 'VaultA';
  await kvSet(KV.vault, 'VaultA');
  await kvSet(KV.accounts, [{ index: 0, address: A, label: 'Mine' }]);
  mocks.signer.mockReset();
  mocks.signer.mockImplementation(async (m) => {
    const open = (v: string, pw: string) => {
      const w = WALLETS[v];
      if (!w || w.password !== pw) throw new Error('WRONG_PASSWORD');
      return w;
    };
    switch (m.op) {
      case 'entropyBits': return { bits: 256 };
      case 'backupMac': return { mac: mac(WALLETS[session!]!.seed, m.data) };
      case 'verifyVault': open(m.vault, m.password); return { ok: true };
      case 'inspectVault': { const w = open(m.vault, m.password); return { address: w.address, mac: mac(w.seed, m.macData) }; }
      case 'unlock': open(m.vault, m.password); session = m.vault; return { unlocked: true, sessionId: 'fixture-session' };
      case 'lock': session = null; return { unlocked: false };
      case 'addresses': return { addresses: [WALLETS[session!]!.address] };
      default: return {};
    }
  });
});

/** 在“另一台设备”上导出钱包 B 的 keystore，然后恢复本机的钱包 A */
async function exportedOther(): Promise<string> {
  session = 'VaultB';
  await kvSet(KV.vault, 'VaultB');
  await kvSet(KV.accounts, [{ index: 0, address: B, label: 'Other' }]);
  const text = await exported();
  session = 'VaultA';
  await kvSet(KV.vault, 'VaultA');
  await kvSet(KV.accounts, [{ index: 0, address: A, label: 'Mine' }]);
  return text;
}

async function exported(): Promise<string> {
  const r = await exportKeystore();
  return JSON.stringify(r.keystore);
}

describe('导出', () => {
  it('文件名能认出产品、类型、地址和日期；内容带认证码、不含明文秘密', async () => {
    const r = await exportKeystore();
    expect(r.fileName).toMatch(/^PQWallet-Keystore_0xabab-abab_\d{4}-\d{2}-\d{2}\.json$/);
    expect(r.keystore).toMatchObject({ format: 'pqw-keystore', formatVersion: 1, address: A, wordCount: 24, kdf: 'argon2id', cipher: 'aes-256-gcm', vault: 'VaultA' });
    expect(r.keystore.mac.alg).toBe('hmac-sha-256');
    expect(JSON.stringify(r.keystore)).not.toMatch(/Mine|pw-a/);
  });
  it('文件名对不规范的地址也安全', () => {
    expect(keystoreFileName('../../etc', '2026-12-19T00:00:00Z')).toBe('PQWallet-Keystore_wallet_2026-12-19.json');
  });
});

describe('导入', () => {
  it('新设备：核对密码与认证码后导入，并提醒抄写助记词', async () => {
    const text = await exported();
    for (const s of Object.values(STORES)) await clear(s);
    const r = await importKeystore(text, 'pw-a-correct', undefined);
    expect(r).toEqual({ address: A, sameWallet: false, replaced: false, weakPassword: false });
    expect(await kvGet(KV.vault)).toBe('VaultA');
    expect(await kvGet(KV.backupConfirmed)).toBe(false);
  });
  it('旧版本导出的弱密码 keystore 仍能导入，但提示改密码', async () => {
    WALLETS['VaultC'] = { password: 'short-pw', address: A, seed: 'seed-a' };
    await kvSet(KV.vault, 'VaultC');
    const text = await exported();
    for (const s of Object.values(STORES)) await clear(s);
    expect((await importKeystore(text, 'short-pw', undefined)).weakPassword).toBe(true);
  });
  it('密码错、字段被改、版本不认识都不落盘', async () => {
    const text = await exported();
    for (const s of Object.values(STORES)) await clear(s);
    await expect(importKeystore(text, 'wrong', undefined)).rejects.toThrow('WRONG_PASSWORD');
    const k = JSON.parse(text);
    await expect(importKeystore(JSON.stringify({ ...k, address: B }), 'pw-a-correct', undefined)).rejects.toThrow('KEYSTORE_INTEGRITY');
    await expect(importKeystore(JSON.stringify({ ...k, wordCount: 12 }), 'pw-a-correct', undefined)).rejects.toThrow('KEYSTORE_INTEGRITY');
    await expect(importKeystore(JSON.stringify({ ...k, formatVersion: 2 }), 'pw-a-correct', undefined)).rejects.toThrow('KEYSTORE_VERSION_UNSUPPORTED');
    await expect(importKeystore('{"format":"pqw-backup"}', 'pw-a-correct', undefined)).rejects.toThrow('KEYSTORE_FORMAT');
    await expect(importKeystore('x'.repeat(20000), 'pw-a-correct', undefined)).rejects.toThrow('KEYSTORE_FORMAT');
    expect(await kvGet(KV.vault)).toBeUndefined();
  });
  it('已有钱包：当前密码错误时拒绝，本机数据不变', async () => {
    const other = await exportedOther();
    await expect(importKeystore(other, 'pw-b-correct', 'wrong')).rejects.toThrow('CURRENT_PASSWORD_WRONG');
    await expect(importKeystore(other, 'pw-b-correct', undefined)).rejects.toThrow('CURRENT_PASSWORD_WRONG');
    expect(await kvGet(KV.vault)).toBe('VaultA');
  });
  it('同一个钱包：只换密钥库，账户名等数据保留', async () => {
    const text = await exported();
    await put(STORES.recipients, { address: B, label: 'friend', addedAt: 0, uses: 0 });
    const r = await importKeystore(text, 'pw-a-correct', 'pw-a-correct');
    expect(r).toEqual({ address: A, sameWallet: true, replaced: false, weakPassword: false });
    expect(await kvGet(KV.accounts)).toEqual([{ index: 0, address: A, label: 'Mine' }]);
    expect(await getAll(STORES.recipients)).toHaveLength(1);
  });
  it('另一个钱包：核对通过后清除本机数据并换成 keystore 的钱包', async () => {
    const other = await exportedOther();
    await put(STORES.recipients, { address: B, label: 'friend', addedAt: 0, uses: 0 });
    const r = await importKeystore(other, 'pw-b-correct', 'pw-a-correct');
    expect(r).toEqual({ address: B, sameWallet: false, replaced: true, weakPassword: false });
    expect(await kvGet(KV.vault)).toBe('VaultB');
    expect(await getAll(STORES.recipients)).toEqual([]);
    expect((await kvGet<{ address: string }[]>(KV.accounts))![0]!.address).toBe(B);
  });
  it('另一个钱包的 keystore 密码错误时，本机钱包不被清除', async () => {
    const other = await exportedOther();
    await expect(importKeystore(other, 'wrong', 'pw-a-correct')).rejects.toThrow('WRONG_PASSWORD');
    expect(await kvGet(KV.vault)).toBe('VaultA');
    expect(await kvGet(KV.accounts)).toEqual([{ index: 0, address: A, label: 'Mine' }]);
  });
});

it('替换写入末尾事务中止时，原密钥库、账户和其他表一起回滚', async () => {
  const other = await exportedOther();
  await put(STORES.recipients, { address: B, label: 'friend' });
  await kvSet(KV.backupConfirmed, true);
  const original = IDBObjectStore.prototype.put;
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    const request = original.call(this, value, key);
    if (key === KV.backupConfirmed) request.onsuccess = () => this.transaction.abort();
    return request;
  });
  try {
    await expect(importKeystore(other, 'pw-b-correct', 'pw-a-correct')).rejects.toThrow('KEYSTORE_WRITE_FAILED');
  } finally {
    spy.mockRestore();
  }
  expect(await kvGet(KV.vault)).toBe('VaultA');
  expect(await kvGet(KV.accounts)).toEqual([{ index: 0, address: A, label: 'Mine' }]);
  expect(await kvGet(KV.backupConfirmed)).toBe(true);
  expect(await getAll(STORES.recipients)).toEqual([{ address: B, label: 'friend' }]);
  expect(session).toBeNull();
});

it('Keystore 导入和当前钱包验证均接受 256 个 Unicode 码点', async () => {
  const pw = '😀🎨🎸🎮🚲🌊🍇🍋'.repeat(32);
  WALLETS['VaultD'] = { password: pw, address: A, seed: 'seed-a' };
  await kvSet(KV.vault, 'VaultD');
  const text = await exported();
  await expect(importKeystore(text, pw, pw)).resolves.toMatchObject({ sameWallet: true, weakPassword: false });
  expect(session).toBe('VaultD');
  await expect(importKeystore(text, pw + 'x', pw)).rejects.toThrow('WRONG_PASSWORD');
});

it('核验期间本机密钥库发生变化，导入不能覆盖新版本', async () => {
  const other = await exportedOther();
  const signer = mocks.signer.getMockImplementation()!;
  mocks.signer.mockImplementation(async (m) => {
    const result = await signer(m);
    if (m.op === 'inspectVault') await kvSet(KV.vault, 'newer');
    return result;
  });
  await expect(importKeystore(other, 'pw-b-correct', 'pw-a-correct')).rejects.toThrow('KEYSTORE_WRITE_FAILED');
  expect(await kvGet(KV.vault)).toBe('newer');
  expect(await kvGet(KV.accounts)).toEqual([{ index: 0, address: A, label: 'Mine' }]);
});

it('密钥库替换已提交但自动解锁失败时返回成功并提示重新解锁', async () => {
  const text = await exportedOther();
  const signer = mocks.signer.getMockImplementation()!;
  mocks.signer.mockImplementation(async m => {
    if (m.op === 'unlock') throw new Error('WORKER_UNAVAILABLE');
    return signer(m);
  });
  const sendMessage = vi.fn(async () => {});
  vi.stubGlobal('chrome', { runtime: { sendMessage } });
  try {
    const result = await importKeystore(text, 'pw-b-correct', 'pw-a-correct');
    expect(result).toMatchObject({ address: B, replaced: true, needsUnlock: true });
    expect(sendMessage).toHaveBeenCalledWith({ type: 'event', event: 'walletReplaced', needsUnlock: true });
    expect(await kvGet(KV.vault)).toBe('VaultB');
    expect(session).toBeNull();
  } finally { vi.unstubAllGlobals(); }
});
