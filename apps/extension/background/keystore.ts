// Keystore 文件 v1：单独的加密密钥文件，便于在另一台设备或重装后导入。
// - 内容：本机密钥库（Argon2id + AES-256-GCM 加密的助记词熵，见 key-vault），密码就是导出时的钱包密码；
// - 不含账户名、网络、收款人、保险箱等其它数据（这些在完整备份文件里）；
// - 地址、词数等明文字段只用于识别文件，都由认证码保护：认证码的密钥由助记词派生，改动任何字段都会被发现；
// - 不是以太坊 V3 keystore：V3 只装单个私钥且用 AES-128，达不到抗量子要求。
import { KV, STORES, audit, kvGet, openDb } from '../lib/db';
import { accounts } from './settings';
import { signer } from './signer-host';
import { canonical, sameHex } from './pq-backup';
import { bumpWalletEpoch } from '../lib/wallet-epoch';
import { tr } from '../lib/i18n';
import { lock, unlock } from './wallet';
import { newPasswordProblem, validExistingPassword } from '../lib/password';

export const KEYSTORE_FORMAT = 'pqw-keystore';
export const KEYSTORE_VERSION = 1;
const MAC_ALG = 'hmac-sha-256';
const MAX_KEYSTORE_CHARS = 16 * 1024;

export interface KeystoreV1 {
  format: typeof KEYSTORE_FORMAT;
  formatVersion: typeof KEYSTORE_VERSION;
  app: 'PQ Wallet';
  createdAt: string;
  /** 账户 1 的 EVM 地址（公开），用于识别文件属于哪个钱包 */
  address: string;
  /** 助记词词数：12 或 24 */
  wordCount: 12 | 24;
  /** 说明用；实际参数在加密密钥库的文件头里，并受 AES-GCM 认证 */
  kdf: 'argon2id';
  cipher: 'aes-256-gcm';
  /** base64：加密密钥库 v1 */
  vault: string;
  mac: { alg: typeof MAC_ALG; digest: string };
}

type Body = Omit<KeystoreV1, 'mac'>;

function macData(b: Body): string {
  return 'pqw-keystore-v1|' + canonical(b);
}

/** 文件名：PQWallet-Keystore_0xAbCd-1234_2026-12-19.json（产品名、类型、地址首尾、日期，一眼能认出来） */
export function keystoreFileName(address: string, createdAt: string): string {
  const a = /^0x[0-9a-fA-F]{40}$/.test(address) ? `${address.slice(0, 6)}-${address.slice(-4)}` : 'wallet';
  return `PQWallet-Keystore_${a}_${createdAt.slice(0, 10)}.json`;
}

/** 导出：需要钱包已解锁（认证码由当前会话的种子计算）。 */
export async function exportKeystore(): Promise<{ fileName: string; keystore: KeystoreV1 }> {
  const vault = await kvGet<string>(KV.vault);
  if (!vault) throw new Error('NO_WALLET');
  // 地址从当前会话重新派生，不取本地存储里的账户列表（存储可能被改过，导出的文件就会认证失败）
  const address = (await signer<{ addresses: string[] }>({ op: 'addresses', indices: [0] })).addresses[0];
  if (!address) throw new Error('NO_WALLET');
  const { bits } = await signer<{ bits: number }>({ op: 'entropyBits' });
  const body: Body = {
    format: KEYSTORE_FORMAT,
    formatVersion: KEYSTORE_VERSION,
    app: 'PQ Wallet',
    createdAt: new Date().toISOString(),
    address,
    wordCount: bits >= 256 ? 24 : 12,
    kdf: 'argon2id',
    cipher: 'aes-256-gcm',
    vault,
  };
  const { mac } = await signer<{ mac: string }>({ op: 'backupMac', data: macData(body) });
  if (typeof mac !== 'string' || !/^[0-9a-f]{64}$/.test(mac)) throw new Error('KEYSTORE_INTEGRITY');
  await audit('wallet-ui', 'exportKeystore', address);
  return { fileName: keystoreFileName(address, body.createdAt), keystore: { ...body, mac: { alg: MAC_ALG, digest: mac } } };
}

function parse(text: unknown): KeystoreV1 {
  if (typeof text !== 'string' || text.length > MAX_KEYSTORE_CHARS) throw new Error('KEYSTORE_FORMAT');
  let k: KeystoreV1;
  try {
    k = JSON.parse(text);
  } catch {
    throw new Error('KEYSTORE_FORMAT');
  }
  if (k?.format !== KEYSTORE_FORMAT) throw new Error('KEYSTORE_FORMAT');
  if (k.formatVersion !== KEYSTORE_VERSION) throw new Error('KEYSTORE_VERSION_UNSUPPORTED');
  if (typeof k.vault !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(k.vault) || typeof k.address !== 'string' ||
      k.mac?.alg !== MAC_ALG || typeof k.mac.digest !== 'string') throw new Error('KEYSTORE_FORMAT');
  return k;
}

export interface KeystoreImportResult {
  address: string;
  /** 本机原有钱包与 keystore 是同一个钱包：只换了密钥库（密码），其它数据保留 */
  sameWallet: boolean;
  /** 本机原有其它钱包的数据已清除 */
  replaced: boolean;
  /** keystore 的密码达不到新密码规则（例如旧版本导出的 8 位密码）：界面建议立即改密码 */
  weakPassword: boolean;
}

/**
 * 导入：先在签名 Worker 的临时会话里核对 keystore 密码、认证码和地址，全部通过后才改动本机数据。
 * 本机已有钱包时，还要先核对当前钱包密码；如果是另一个钱包，本机原有数据会被清除（界面需要用户二次确认）。
 */
export async function importKeystore(text: unknown, password: unknown, currentPassword: unknown): Promise<KeystoreImportResult> {
  return navigator.locks.request('wallet-initialization', () => doImport(text, password, currentPassword));
}

async function doImport(text: unknown, password: unknown, currentPassword: unknown): Promise<KeystoreImportResult> {
  const k = parse(text);
  if (!validExistingPassword(password)) throw new Error('WRONG_PASSWORD');
  const current = await kvGet<string>(KV.vault);
  const exists = !!current;
  if (exists) {
    if (!validExistingPassword(currentPassword)) throw new Error('CURRENT_PASSWORD_WRONG');
    const ok = await signer<{ ok: boolean }>({ op: 'verifyVault', vault: current, password: currentPassword }).catch(() => ({ ok: false }));
    if (!ok.ok) throw new Error('CURRENT_PASSWORD_WRONG');
  }
  const { mac: _mac, ...body } = k;
  const r = await signer<{ address: string; mac: string }>({ op: 'inspectVault', vault: k.vault, password, macData: macData(body) });
  if (!sameHex(r.mac, k.mac.digest.toLowerCase()) || r.address.toLowerCase() !== k.address.toLowerCase()) throw new Error('KEYSTORE_INTEGRITY');

  const before = exists ? (await accounts())[0]?.address : undefined;
  const sameWallet = !!before && before.toLowerCase() === r.address.toLowerCase();
  const replace = exists && !sameWallet;
  if (replace) {
    await lock();
    bumpWalletEpoch();
  }
  // 核对期间若本机钱包已变化则中止。清理和新钱包初始化必须一起提交或一起回滚。
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(replace ? Object.values(STORES) : [STORES.kv], 'readwrite', { durability: 'strict' });
    const kv = tx.objectStore(STORES.kv);
    const check = kv.get(KV.vault);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('KEYSTORE_WRITE_FAILED'));
    check.onsuccess = () => {
      if (check.result !== current) return tx.abort();
      if (replace) for (const store of Object.values(STORES)) tx.objectStore(store).clear();
      kv.put(k.vault, KV.vault);
      if (!sameWallet) {
        kv.put([{ index: 0, address: r.address, label: tr('账户 {0}', { 0: 1 }) }], KV.accounts);
        kv.put(false, KV.backupConfirmed);
      }
    };
  });
  await unlock(password);
  await audit('wallet-ui', 'importKeystore', `${r.address}${sameWallet ? ' same-wallet' : exists ? ' replaced' : ''}`);
  return { address: r.address, sameWallet, replaced: exists && !sameWallet, weakPassword: !!newPasswordProblem(password) };
}
