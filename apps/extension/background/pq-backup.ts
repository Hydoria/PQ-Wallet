import { walletEpoch, lockTicket } from '../lib/wallet-epoch';
// 后量子凭证（ADR-009 首发：生成、备份、导出公钥）与备份文件 v1（架构 §8）。
import { parseHydoriaNetwork, type HydoriaNetwork } from '../lib/hydoria';
import { parseBtcConfig, type BtcConfig } from './btc';
import { BUILTIN_NETWORKS, rpcUrlAllowed } from '../lib/networks';
import { isEvmAddress } from '../lib/address-safety';
import { loadCore } from '../lib/core';
import { KV, STORES, audit, kvGet, kvSet, openDb } from '../lib/db';
import { b64, bytesToHex, fromB64 } from '../lib/hex';
import { sanitizeText } from '../lib/text-safety';
import type { Vault, Account, Network, Recipient, Token } from '../lib/types';
import { DEFAULT_SETTINGS, getSettings, settingsWithPatch, type Settings } from './settings';
import { signer } from './signer-host';
import { hasWallet, lock, unlockHost } from './wallet';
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
  const born = walletEpoch();
  if (typeof suite !== 'string' || !(await credentialSuites()).includes(suite)) throw new Error('UNSUPPORTED_SUITE');
  const list = await pqCredentials();
  const account = list.filter((c) => c.suite === suite).length;
  if (account >= 10) throw new Error('TOO_MANY_CREDENTIALS');
  const r = await signer<{ publicKey: string }>({ op: 'pqPublicKey', suite, account });
  const c: PqCredential = { id: crypto.randomUUID(), suite, account, publicKey: r.publicKey, fingerprint: await pkFingerprint(r.publicKey), createdAt: Date.now() };
  await kvSet(KV.pqCredentials, [...list, c], born);
  await audit('wallet-ui', 'createPqCredential', `${suite}#${account}`);
  return c;
}

// ---------------------------------------------------------------------------
// v3：外层只含版本、加密密钥库和密文。密文复用 v2 的数据结构并绑定密钥库。
// v2（只读）：校验种子派生的认证码，配置为明文。
// v1（只读）：SHA-256 只能发现损坏，仅恢复密钥和派生账户。
// ---------------------------------------------------------------------------

type Inactive = Pick<BackupV1, 'recipients' | 'networks' | 'tokens' | 'safeVaults'>;
export interface BackupV1 {
  quarantine?: Partial<Inactive>;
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
  bitcoin?: BtcConfig;
  hydoria?: { networks: HydoriaNetwork[]; selected?: string };
  /** 保险箱备份文本（只含公开信息）；旧备份没有这一项 */
  safeVaults?: string[];
  offlineRecovery?: boolean;
  recoveryScope?: 'keys' | 'wallet';
  gaps?: unknown[];
  paths?: unknown[];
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

// v3 只暴露解锁必需的加密密钥库。其余数据与该密钥库的副本一起认证加密。
interface BackupV3 { format: 'pqw-backup'; formatVersion: 3; vault: string; sealed: string }
export const MAX_BACKUP_BYTES = 6 * 1024 * 1024;
const backupLabel = 'wallet-backup-v3';

async function readArchive(sealed?: string): Promise<Partial<BackupV1>> {
  if (!sealed) return {};
  const r = await signer<{ plaintext: string }>({ op: 'open', label: backupLabel, context: 'quarantine/1', sealed });
  return JSON.parse(new TextDecoder().decode(fromB64(r.plaintext)));
}

// Preserve historical derivation coverage without growing the core on each restore.
function mergePaths(rows: unknown[]): unknown[] {
  const paths = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    if (!row || typeof row !== 'object') throw new Error('BACKUP_FORMAT');
    const r = row as Record<string, unknown>;
    let key: string;
    if (r.family === 'btc' && typeof r.path === 'string' && typeof r.count === 'number'
        && Number.isSafeInteger(r.count) && r.count >= 0 && r.count <= 0x80000000) {
      key = 'btc/' + r.path;
      if (Number(paths.get(key)?.count) >= r.count) continue;
    } else if (r.family === 'safe' && typeof r.address === 'string') {
      key = canonical(['safe', r.chainId, r.address.toLowerCase(), r.index]);
      if (paths.has(key)) continue;
    } else if (r.family === 'hydoria' && typeof r.evmChainId === 'number') {
      key = 'hydoria/' + r.evmChainId;
      if (paths.has(key) && canonical(paths.get(key)) !== canonical(r)) throw new Error('BACKUP_INTEGRITY');
    } else throw new Error('BACKUP_FORMAT');
    paths.set(key, r);
  }
  return [...paths.values()];
}

const inactiveFields = ['recipients', 'networks', 'tokens', 'safeVaults'] as const;
function inactive(value: Partial<Inactive>): Partial<Inactive> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !inactiveFields.some(name => name === k)) ||
      Object.values(value).some(rows => !Array.isArray(rows))) throw new Error('BACKUP_FORMAT');
  return value;
}

// Take every user-controlled collection from the same readonly transaction.
async function backupSnapshot() {
  const { vaultBackupText } = await import('./safe');
  const db = await openDb();
  const tx = db.transaction([STORES.kv, STORES.recipients], 'readonly');
  const get = <T>(k: string) => tx.objectStore(STORES.kv).get(k) as IDBRequest<T | undefined>;
  const vault = get<string>(KV.vault), settings = get<Settings>(KV.settings);
  const labels = get<Account[]>(KV.accounts), pq = get<PqCredential[]>(KV.pqCredentials);
  const networks = get<Network[]>(KV.networks), tokens = get<Token[]>(KV.tokens);
  const btc = get<Record<string, unknown[]>>(KV.btcAddresses);
  const bitcoin = get<BtcConfig>(KV.btcConfig);
  const hydoria = get<HydoriaNetwork[]>(KV.hydoriaNetworks);
  const selected = get<string>(KV.hydoriaSelected);
  const safes = get<Vault[]>('safeVaults'), archive = get<string>(KV.recoveryArchive);
  const keysOnly = get<boolean>(KV.keysOnlyOrigin);
  const recipients = tx.objectStore(STORES.recipients).getAll() as IDBRequest<Recipient[]>;
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
  if (!vault.result) throw new Error('NO_WALLET');
  const prefs = { ...DEFAULT_SETTINGS, ...settings.result };
  const saved = safes.result ?? [];
  const prior = await readArchive(archive.result);
  const { recipients: contacts, networks: chains, tokens: assets, safeVaults } = prior;
  const quarantined = { recipients: contacts, networks: chains, tokens: assets, safeVaults };
  return {
    vault: vault.result,
    accounts: (labels.result ?? []).map(({index,label,address}) => ({index,label,address})),
    pqCredentials: (pq.result ?? []).map(({suite,account,fingerprint}) => ({suite,account,fingerprint})),
    recipients: recipients.result.map(({address,label}) => ({address,label})),
    networks: networks.result ?? [],
    tokens: tokens.result ?? [],
    settings: {
      networkId: prefs.networkId, idleMinutes: prefs.idleMinutes, showTestnets: prefs.showTestnets,
      safeServiceSync: prefs.safeServiceSync, language: prefs.language, theme: prefs.theme,
      aiNarrative: prefs.aiNarrative, web: prefs.web,
    },
    bitcoin: parseBtcConfig(bitcoin.result ? { ...bitcoin.result } : { network: 'bitcoin' }),
    hydoria: {
      networks: hydoria.result ?? [],
      selected: hydoria.result?.find(n => n.id === selected.result)?.id ?? hydoria.result?.[0]?.id,
    },
    safeVaults: saved.map(vaultBackupText),
    quarantine: archive.result ? quarantined : undefined,
    paths: mergePaths([
      ...(prior.paths ?? []),
      ...Object.entries(btc.result ?? {}).map(([path, rows]) => ({family:'btc',path,count:rows.length})),
      ...(hydoria.result ?? []).map(({id,kind,evmChainId,chainDomain,protocolDomain,nativeAsset}) =>
        ({family:'hydoria',id,kind,evmChainId,chainDomain,protocolDomain,nativeAsset})),
      ...saved.flatMap(v => v.members.filter(m => m.ownerIndex !== undefined).map(m =>
        ({family:'safe',chainId:v.chainId,address:v.address,index:m.ownerIndex}))),
    ]),
    recoveryScope: keysOnly.result ? 'keys' as const : prior.recoveryScope,
    gaps: prior.gaps ?? [],
  };
}

export async function exportBackup(): Promise<BackupV3> {
  const vault = await kvGet<string>(KV.vault);
  if (!vault) throw new Error('NO_WALLET');
  const body: Omit<BackupV1, 'integrity'> = {
    format: 'pqw-backup', formatVersion: BACKUP_FORMAT_VERSION, createdAt: new Date().toISOString(),
    ...await backupSnapshot(),
  };
  if (vault !== body.vault) throw new Error('WALLET_CHANGED');
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  if (bytes.length > 4 * 1024 * 1024) throw new Error('BACKUP_TOO_LARGE');
  const { sealed } = await signer<{ sealed: string }>({ op: 'seal', label: backupLabel, plaintext: b64(bytes) });
  const file: BackupV3 = { format: 'pqw-backup', formatVersion: 3, vault, sealed };
  if (!sealed || new Blob([JSON.stringify(file, null, 2)]).size > MAX_BACKUP_BYTES) throw new Error('BACKUP_TOO_LARGE');
  if (vault !== await kvGet(KV.vault)) throw new Error('WALLET_CHANGED');
  await audit('wallet-ui', 'exportBackup', '');
  return file;
}

/** 恢复：只在本机没有钱包时允许；校验完整性；用密码解锁后重新派生地址并与备份核对。 */
export async function importBackup(text: unknown, password: unknown): Promise<{ accounts: number; pqCredentials: number; warnings: string[] }> {
  // 创建、助记词导入与备份恢复共用签名会话，不能并发切换种子。
  const ticket = lockTicket();
  return navigator.locks.request('wallet-initialization', () => restoreBackup(text, password, ticket));
}

async function restoreBackup(text: unknown, password: unknown, ticket: number): Promise<{ accounts: number; pqCredentials: number; warnings: string[] }> {
  if (await hasWallet()) throw new Error('WALLET_EXISTS');
  if (typeof text !== 'string' || text.length > MAX_BACKUP_BYTES || new Blob([text]).size > MAX_BACKUP_BYTES) throw new Error('BACKUP_FORMAT');
  let b: BackupV1 | BackupV3;
  try {
    b = JSON.parse(text);
  } catch {
    throw new Error('BACKUP_FORMAT');
  }
  if (b?.format !== 'pqw-backup') throw new Error('BACKUP_FORMAT');
  const encrypted = b.formatVersion === 3;
  const legacy = b.formatVersion === 1;
  if (!encrypted && !legacy && b.formatVersion !== 2) throw new Error('BACKUP_VERSION_UNSUPPORTED');
  if (typeof b.vault !== 'string' || !b.vault || b.vault.length > 16384) throw new Error('BACKUP_FORMAT');
  const unlock = () => unlockHost({ vault: b.vault, password: String(password ?? ''), idleMs }, ticket);
  const idleMs = (await getSettings()).idleMinutes * 60_000;
  const warnings: string[] = [];
  const creds: PqCredential[] = [];
  let restored: Account[];
  try {
    if (b.formatVersion === 3) {
      if (Object.keys(b).length !== 4 || typeof b.sealed !== 'string') throw new Error('BACKUP_INTEGRITY');
      await unlock();
      try {
        const r = await signer<{ plaintext: string; legacy?: boolean }>({ op: 'open', label: backupLabel, sealed: b.sealed });
        const payload = JSON.parse(new TextDecoder().decode(fromB64(r.plaintext)));
        if (r.legacy || payload.format !== b.format || payload.formatVersion !== 2 || payload.vault !== b.vault) throw new Error();
        b = payload as BackupV1;
      } catch { throw new Error('BACKUP_INTEGRITY'); }
    }
    let archive: string | undefined;
    if (encrypted && (b.offlineRecovery === true || b.recoveryScope !== undefined || b.gaps !== undefined || b.paths !== undefined || b.quarantine !== undefined)) {
      const { networks, recipients, tokens, safeVaults, paths, gaps, recoveryScope } = b;
      if (recoveryScope !== undefined && recoveryScope !== 'keys' && recoveryScope !== 'wallet') throw new Error('BACKUP_FORMAT');
      if (gaps !== undefined && !Array.isArray(gaps)) throw new Error('BACKUP_FORMAT');
      if (paths !== undefined && !Array.isArray(paths)) throw new Error('BACKUP_FORMAT');
      if (b.offlineRecovery && b.quarantine !== undefined) throw new Error('BACKUP_FORMAT');
      const records = b.offlineRecovery === true
        ? inactive({ networks, recipients, tokens, safeVaults })
        : inactive(b.quarantine === undefined ? {} : b.quarantine);
      const saved = { ...records, paths: mergePaths(paths ?? []), gaps, recoveryScope };
      const plaintext = b64(new TextEncoder().encode(JSON.stringify(saved)));
      const result = await signer<{ sealed: string }>({ op: 'seal', label: backupLabel, context: 'quarantine/1', plaintext });
      if (!result.sealed) throw new Error('BACKUP_INTEGRITY');
      archive = result.sealed;
    }
    if (encrypted && b.offlineRecovery === true) {
      // Never activate externally supplied endpoints, recipients, or multisig relationships.
      b = { ...b, networks: [], recipients: [], tokens: [], safeVaults: [], settings: {
        showTestnets: b.settings?.showTestnets, language: b.settings?.language, theme: b.settings?.theme,
      } };
    }
    const decoded = b;
    const { integrity: integ, ...body } = b;
    if (legacy && (integ?.alg !== 'sha-256' || integ.digest !== (await integrity(body)))) throw new Error('BACKUP_INTEGRITY');
    if (!legacy && !encrypted && (integ?.alg !== BACKUP_MAC_ALG || typeof integ.digest !== 'string')) throw new Error('BACKUP_INTEGRITY');
    if (typeof b.vault !== 'string' || !Array.isArray(b.accounts) ||
        b.accounts.some((a) => !a || !Number.isInteger(a.index) || a.index < 0 || a.index >= 20 || !isEvmAddress(a.address)) ||
        ['recipients', 'networks', 'tokens', 'pqCredentials', 'safeVaults'].some((k) => decoded[k as keyof BackupV1] !== undefined && !Array.isArray(decoded[k as keyof BackupV1])) ||
        (b.settings != null && (typeof b.settings !== 'object' || Array.isArray(b.settings)))) throw new Error('BACKUP_FORMAT');

    if (!encrypted) await unlock();
    if (!legacy && !encrypted && !sameHex(await backupMac(body), integ.digest.toLowerCase())) throw new Error('BACKUP_INTEGRITY');
    if (legacy) {
      warnings.push(tr('旧版备份仅恢复密钥和派生账户，请手动核对并添加网络、代币、收款人和保险箱。'));
      b = { ...b, accounts: b.accounts.map(a => ({ ...a, label: '' })), networks: [], tokens: [], recipients: [], safeVaults: [], settings: {}, pqCredentials: [] };
    }
    if (b.accounts.length > 20 || b.accounts.some((a, i) => a.index !== i)) throw new Error('BACKUP_FORMAT');
    const n = Math.min(Math.max(b.accounts.length, 1), 20);
    const r = await signer<{ addresses: string[] }>({ op: 'addresses', indices: [...Array(n).keys()] });
    restored = r.addresses.map((address, index) => {
      const prev = legacy ? undefined : decoded.accounts.find((a) => a.index === index);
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
    if (encrypted && b.offlineRecovery === true && warnings.length) throw new Error('BACKUP_INTEGRITY');
    const recipients: Recipient[] = (b.recipients ?? []).filter((x) => x && isEvmAddress(x.address))
      .map((x) => ({ address: x.address, label: sanitizeText(x.label, 40), addedAt: Date.now(), uses: 0 }));
    const networks = (b.networks ?? []).filter((x) => x && typeof x.id === 'string' && Number.isSafeInteger(x.chainId) && x.chainId > 0 &&
      typeof x.name === 'string' && typeof x.nativeSymbol === 'string' && Array.isArray(x.rpcUrls) && x.rpcUrls.length > 0 && x.rpcUrls.every(rpcUrlAllowed));
    const tokens = (b.tokens ?? []).filter((x) => x && isEvmAddress(x.address) && typeof x.networkId === 'string' &&
      typeof x.symbol === 'string' && Number.isInteger(x.decimals) && x.decimals >= 0 && x.decimals <= 255);
    if (recipients.length !== (b.recipients ?? []).length || networks.length !== (b.networks ?? []).length ||
        tokens.length !== (b.tokens ?? []).length || new Set(recipients.map(r => r.address.toLowerCase())).size !== recipients.length) throw new Error('BACKUP_FORMAT');
    // 旧版没有记录同步偏好。恢复时不能把缺失的同意当作开启。
    const settings = settingsWithPatch({ ...await getSettings(), safeServiceSync: false }, b.settings ?? {}, [...BUILTIN_NETWORKS, ...networks]);
    if (typeof b.settings?.safeServiceSync !== 'boolean') warnings.push(tr('备份未记录保险箱同步偏好，已关闭外部同步。'));
    if (!encrypted || !b.bitcoin || !b.hydoria) warnings.push(tr('备份缺少部分网络配置，请核对 Bitcoin 和 Hydoria 网络后再使用。'));
    const extra: [string, unknown][] = [];
    if (encrypted && b.bitcoin) {
      if (!b.bitcoin.esploraUrl || typeof b.bitcoin.esploraUrl !== 'string') throw new Error('BACKUP_FORMAT');
      extra.push([KV.btcConfig, parseBtcConfig({ ...b.bitcoin })]);
    }
    if (encrypted && b.hydoria) {
      if (!Array.isArray(b.hydoria.networks)) throw new Error('BACKUP_FORMAT');
      const restoredNetworks = b.hydoria.networks.map(raw => {
        const n = parseHydoriaNetwork(raw);
        if (raw.id !== n.id) throw new Error('BACKUP_FORMAT');
        if (n.evmRpc) n.evmNetworkId = `eip155:${n.evmChainId}`;
        return n;
      });
      const ids = new Set(restoredNetworks.map(n => n.id));
      if (ids.size !== restoredNetworks.length) throw new Error('BACKUP_FORMAT');
      extra.push([KV.hydoriaNetworks, restoredNetworks]);
      if (b.hydoria.selected !== undefined) {
        if (!ids.has(b.hydoria.selected)) throw new Error('BACKUP_FORMAT');
        extra.push([KV.hydoriaSelected, b.hydoria.selected]);
      }
    }
    if (settings.idleMinutes * 60_000 !== idleMs) {
      await signer({ op: 'setIdle', idleMs: settings.idleMinutes * 60_000 });
    }
    const entries: [string, unknown][] = [
      ...extra,
      [KV.vault, b.vault], [KV.accounts, restored], [KV.backupConfirmed, true], [KV.pqCredentials, creds],
      [KV.networks, networks], [KV.tokens, tokens], [KV.settings, settings],
    ];
    if (legacy) entries.push([KV.keysOnlyOrigin, true]);
    if (archive) entries.push([KV.recoveryArchive, archive]);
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
  for (const t of b.safeVaults ?? []) {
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
