// 后量子凭证（ADR-009 首发：生成、备份、导出公钥）与备份文件 v1（架构 §8）。
import { BUILTIN_NETWORKS, rpcUrlAllowed } from '../lib/networks';
import { isEvmAddress } from '../lib/address-safety';
import { loadCore } from '../lib/core';
import { KV, STORES, audit, getAll, kvGet, kvSet, openDb } from '../lib/db';
import { bytesToHex, fromB64 } from '../lib/hex';
import { sanitizeText } from '../lib/text-safety';
import type { Account, Network, Recipient, Token } from '../lib/types';
import { accounts, customNetworks, getSettings, settingsWithPatch, type Settings } from './settings';
import { signer } from './signer-host';
import { hasWallet, lock } from './wallet';
import { tr } from '@/lib/i18n';

/** 抗量子套件目录（ADR-010），由 Rust 核心给出；界面与校验都以它为准，不在前端写死。 */
export interface PqSuiteInfo {
  suite: string;
  kind: 'signature' | 'kem';
  name: string;
  family: string;
  nistLevel: number;
  standard: string;
  standardFinal: boolean;
  publicKeyLen: number;
  outputLen: number;
  status: 'experimental' | 'active' | 'deprecated' | 'blocked';
  canGenerate: boolean;
  canUse: boolean;
  canRead: boolean;
  provider: string | null;
  verifiers: string[];
}

let suiteCache: PqSuiteInfo[] | null = null;

export async function pqSuites(): Promise<PqSuiteInfo[]> {
  if (!suiteCache) suiteCache = JSON.parse((await loadCore()).pq_suites()) as PqSuiteInfo[];
  return suiteCache;
}

/** 可以生成凭证的签名套件。 */
async function credentialSuites(): Promise<string[]> {
  return (await pqSuites()).filter((s) => s.kind === 'signature' && s.canGenerate).map((s) => s.suite);
}

/** 算法自检：一次性随机种子，不碰用户密钥；每个允许验证的实现逐一核对。 */
export async function pqSelfTest(suite: unknown): Promise<{ suite: string; ok: boolean; publicKeyLen: number; outputLen: number; checkedBy: string[]; ms: number }> {
  if (typeof suite !== 'string' || !(await pqSuites()).some((s) => s.suite === suite)) throw new Error('UNSUPPORTED_SUITE');
  const rand = () => bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  const t0 = performance.now();
  const r = JSON.parse((await loadCore()).pq_self_test(suite, rand(), rand()));
  return { ...r, ms: Math.round(performance.now() - t0) };
}

/** 助记词熵位数（12 词 128、24 词 256）。安全级别 3、5 的凭证在 12 词钱包上实际只有 128 位（审计 CORE-05，只提示不阻止）。 */
export async function pqEntropyBits(): Promise<{ bits: number }> {
  return signer<{ bits: number }>({ op: 'entropyBits' });
}

export interface PqCredential {
  id: string;
  suite: string;
  account: number;
  publicKey: string; // base64
  fingerprint: string;
  createdAt: number;
}

async function pkFingerprint(pkB64: string): Promise<string> {
  const core = await loadCore();
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', fromB64(pkB64)));
  return core.digest_fingerprint(bytesToHex(h));
}

export async function pqCredentials(): Promise<PqCredential[]> {
  return (await kvGet<PqCredential[]>(KV.pqCredentials)) ?? [];
}

const MAX_PQ_CREDENTIALS = 200;

export async function createPqCredential(suite: unknown): Promise<PqCredential> {
  if (typeof suite !== 'string' || !(await credentialSuites()).includes(suite)) throw new Error('UNSUPPORTED_SUITE');
  const list = await pqCredentials();
  const account = list.filter((c) => c.suite === suite).length;
  if (account >= 10) throw new Error('TOO_MANY_CREDENTIALS');
  const r = await signer<{ publicKey: string }>({ op: 'pqPublicKey', suite, account });
  const c: PqCredential = { id: crypto.randomUUID(), suite, account, publicKey: r.publicKey, fingerprint: await pkFingerprint(r.publicKey), createdAt: Date.now() };
  await kvSet(KV.pqCredentials, [...list, c]);
  await audit('wallet-ui', 'createPqCredential', `${suite}#${account}`);
  return c;
}

// ---------------------------------------------------------------------------
// 备份文件：只含加密后的密钥库与非秘密的配置。
// - v2（当前）：完整性为带密钥的认证码，密钥由助记词派生（HKDF-SHA-256），只有持有同一助记词的人才能算出；
//   网络、收款人等非秘密字段被改动后无法重新生成有效的认证码（审计 M-2）。
// - v1（旧版，只读）：完整性只是不带密钥的 SHA-256，只能发现损坏，挡不住有意篡改；恢复时给出提示。
// ---------------------------------------------------------------------------

export interface BackupV1 {
  format: 'pqw-backup';
  formatVersion: 1 | 2;
  createdAt: string;
  vault: string; // base64，Argon2id + AES-256-GCM（密钥库 v1）
  accounts: Array<{ index: number; label: string; address: string }>;
  pqCredentials: Array<{ suite: string; account: number; fingerprint: string }>;
  recipients: Array<{ address: string; label: string }>;
  networks: Network[];
  tokens: Token[];
  settings: Partial<Settings>;
  /** 保险箱备份文本（只含公开信息）；旧备份没有这一项 */
  safeVaults?: string[];
  integrity: { alg: 'sha-256' | 'hmac-sha-256'; digest: string };
}

const BACKUP_FORMAT_VERSION = 2;
/** v2 认证码的算法标识：HKDF-SHA-256（种子派生，见 key-vault `backup_mac`） */
const BACKUP_MAC_ALG = 'hmac-sha-256';

export function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

/** v1 校验和（旧版备份只读）。 */
async function integrity(b: Omit<BackupV1, 'integrity'>): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('pqw-backup-v1|' + canonical(b)));
  return bytesToHex(h);
}

/** v2 认证码：在签名 Worker 里用当前解锁会话的种子计算；钱包锁定时失败（LOCKED）。 */
async function backupMac(b: Omit<BackupV1, 'integrity'>): Promise<string> {
  const r = await signer<{ mac: string }>({ op: 'backupMac', data: 'pqw-backup-v2|' + canonical(b) });
  if (typeof r.mac !== 'string' || !/^[0-9a-f]{64}$/.test(r.mac)) throw new Error('BACKUP_INTEGRITY');
  return r.mac;
}

/** 常量时间比较两个十六进制串。 */
export function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function exportBackup(): Promise<BackupV1> {
  const vault = await kvGet<string>(KV.vault);
  if (!vault) throw new Error('NO_WALLET');
  const s = await getSettings();
  const body: Omit<BackupV1, 'integrity'> = {
    format: 'pqw-backup',
    formatVersion: BACKUP_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    vault,
    accounts: (await accounts()).map((a) => ({ index: a.index, label: a.label, address: a.address })),
    pqCredentials: (await pqCredentials()).map((c) => ({ suite: c.suite, account: c.account, fingerprint: c.fingerprint })),
    recipients: (await getAll<Recipient>(STORES.recipients)).map((r) => ({ address: r.address, label: r.label })),
    networks: await customNetworks(),
    tokens: (await kvGet<Token[]>(KV.tokens)) ?? [],
    settings: { networkId: s.networkId, idleMinutes: s.idleMinutes, showTestnets: s.showTestnets },
    safeVaults: await (await import('./safe')).allVaultBackups(),
  };
  const digest = await backupMac(body);
  await audit('wallet-ui', 'exportBackup', '');
  return { ...body, integrity: { alg: BACKUP_MAC_ALG, digest } };
}

const MAX_BACKUP_CHARS = 512 * 1024;

/** 恢复：只在本机没有钱包时允许；校验完整性；用密码解锁后重新派生地址并与备份核对。 */
export async function importBackup(text: unknown, password: unknown): Promise<{ accounts: number; pqCredentials: number; warnings: string[] }> {
  // 创建、助记词导入与备份恢复共用签名会话，不能并发切换种子。
  return navigator.locks.request('wallet-initialization', () => restoreBackup(text, password));
}

async function restoreBackup(text: unknown, password: unknown): Promise<{ accounts: number; pqCredentials: number; warnings: string[] }> {
  if (await hasWallet()) throw new Error('WALLET_EXISTS');
  if (typeof text !== 'string' || text.length > MAX_BACKUP_CHARS) throw new Error('BACKUP_FORMAT');
  let b: BackupV1;
  try {
    b = JSON.parse(text);
  } catch {
    throw new Error('BACKUP_FORMAT');
  }
  if (b?.format !== 'pqw-backup') throw new Error('BACKUP_FORMAT');
  if (b.formatVersion !== 1 && b.formatVersion !== BACKUP_FORMAT_VERSION) throw new Error('BACKUP_VERSION_UNSUPPORTED');
  const { integrity: integ, ...body } = b;
  const legacy = b.formatVersion === 1;
  if (legacy) {
    if (integ?.alg !== 'sha-256' || integ.digest !== (await integrity(body))) throw new Error('BACKUP_INTEGRITY');
  } else if (integ?.alg !== BACKUP_MAC_ALG || typeof integ.digest !== 'string') {
    throw new Error('BACKUP_INTEGRITY');
  }
  if (typeof b.vault !== 'string' || !Array.isArray(b.accounts) ||
      b.accounts.some((a) => !a || !Number.isInteger(a.index) || a.index < 0 || a.index >= 20 || !isEvmAddress(a.address)) ||
      ['recipients', 'networks', 'tokens', 'pqCredentials', 'safeVaults'].some((k) => b[k as keyof BackupV1] !== undefined && !Array.isArray(b[k as keyof BackupV1])) ||
      (b.settings != null && (typeof b.settings !== 'object' || Array.isArray(b.settings)))) throw new Error('BACKUP_FORMAT');

  const warnings: string[] = [];
  if (legacy) warnings.push(tr('这是旧版备份，只能发现损坏、不能防篡改。请核对恢复后的网络、代币和常用收款人，并重新导出一份新备份'));
  const creds: PqCredential[] = [];
  let restored: Account[];
  try {
    // 所有可能失败的解析、派生都在落盘前完成；失败即销毁临时解锁会话。
    await signer({ op: 'unlock', vault: b.vault, password: String(password ?? ''), idleMs: (await getSettings()).idleMinutes * 60_000 });
    // v2：解锁后用助记词派生的密钥核对认证码，任何字段被改过都拒绝恢复
    if (!legacy && !sameHex(await backupMac(body), integ.digest.toLowerCase())) throw new Error('BACKUP_INTEGRITY');
    const n = Math.min(Math.max(b.accounts.length, 1), 20);
    const r = await signer<{ addresses: string[] }>({ op: 'addresses', indices: [...Array(n).keys()] });
    restored = r.addresses.map((address, index) => {
      const prev = b.accounts.find((a) => a.index === index);
      if (prev && prev.address.toLowerCase() !== address.toLowerCase()) warnings.push(tr('账户 {0} 地址与备份记录不一致，以重新派生的结果为准', { 0: index + 1 }));
      return { index, address, label: sanitizeText(prev?.label, 40) || tr('账户 {0}', { 0: index + 1 }) };
    });
    const all = b.pqCredentials ?? [];
    if (all.length > MAX_PQ_CREDENTIALS) warnings.push(tr('后量子凭证超过 {MAX_PQ_CREDENTIALS} 个，多出的已跳过', { MAX_PQ_CREDENTIALS }));
    for (const c of all.slice(0, MAX_PQ_CREDENTIALS)) {
      if (typeof c?.suite !== 'string' || !Number.isInteger(c.account) || c.account < 0 || c.account >= 10) {
        warnings.push(tr('一条后量子凭证记录格式不对：已跳过'));
        continue;
      }
      if (!(await pqSuites()).some((x) => x.suite === c.suite && x.kind === 'signature' && x.canRead)) {
        warnings.push(tr('不认识的套件 {0}：已跳过，升级钱包后可从助记词重新生成', { 0: sanitizeText(c.suite, 60) }));
        continue;
      }
      const pk = await signer<{ publicKey: string }>({ op: 'pqPublicKey', suite: c.suite, account: c.account, existing: true });
      const fp = await pkFingerprint(pk.publicKey);
      if (fp !== c.fingerprint) warnings.push(tr('后量子凭证 {suite}#{account} 指纹不一致', { suite: c.suite, account: c.account }));
      creds.push({ id: crypto.randomUUID(), suite: c.suite, account: c.account, publicKey: pk.publicKey, fingerprint: fp, createdAt: Date.now() });
    }
    const recipients: Recipient[] = (b.recipients ?? []).slice(0, 500).filter((x) => x && isEvmAddress(x.address))
      .map((x) => ({ address: x.address, label: sanitizeText(x.label, 40), addedAt: Date.now(), uses: 0 }));
    const networks = (b.networks ?? []).slice(0, 50).filter((x) => x && typeof x.id === 'string' && Number.isSafeInteger(x.chainId) && x.chainId > 0 &&
      typeof x.name === 'string' && typeof x.nativeSymbol === 'string' && Array.isArray(x.rpcUrls) && x.rpcUrls.length > 0 && x.rpcUrls.every(rpcUrlAllowed));
    const tokens = (b.tokens ?? []).slice(0, 500).filter((x) => x && isEvmAddress(x.address) && typeof x.networkId === 'string' &&
      typeof x.symbol === 'string' && Number.isInteger(x.decimals) && x.decimals >= 0 && x.decimals <= 255);
    const settings = settingsWithPatch(await getSettings(), b.settings ?? {}, [...BUILTIN_NETWORKS, ...networks]);
    const entries: [string, unknown][] = [
      [KV.vault, b.vault], [KV.accounts, restored], [KV.backupConfirmed, true], [KV.pqCredentials, creds],
      [KV.networks, networks], [KV.tokens, tokens], [KV.settings, settings],
    ];
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORES.kv, STORES.recipients], 'readwrite');
      const kv = tx.objectStore(STORES.kv);
      let error: Error | null = null;
      const exists = kv.get(KV.vault);
      exists.onsuccess = () => {
        if (exists.result) { error = new Error('WALLET_EXISTS'); tx.abort(); return; }
        for (const [key, value] of entries) kv.put(value, key);
        for (const recipient of recipients) tx.objectStore(STORES.recipients).put(recipient);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(error ?? tx.error ?? new Error('BACKUP_WRITE_FAILED'));
    });
  } catch (e) {
    await lock();
    throw e;
  }
  // 保险箱：逐个按链上成员核对后登记，并用助记词找回本机的成员密钥；连不上网络时给出提示，之后可用保险箱备份文件导入
  let failed = 0;
  for (const t of (Array.isArray(b.safeVaults) ? b.safeVaults : []).slice(0, 20)) {
    try {
      await (await import('./safe')).importProposal(t);
    } catch {
      failed++;
    }
  }
  if (failed) warnings.push(tr('{failed} 个保险箱未能恢复（网络不通或链上成员已变更），请用保险箱备份文件导入', { failed }));
  await audit('wallet-ui', 'importBackup', `${restored.length} accounts`).catch(() => warnings.push(tr('恢复成功，但审计记录写入失败')));
  // 认证器与设备绑定，不随备份恢复；提示用户重新启用
  warnings.push(tr('系统验证与设备绑定，需在设置中重新启用'));
  return { accounts: restored.length, pqCredentials: creds.length, warnings };
}
