import { paymentEvidence, recoverPayment } from './payment-evidence';
import { checkWallet, walletEpoch } from './wallet-epoch';
// IndexedDB 薄封装（架构 §8）。不存明文秘密：密钥库为密文，认证器记录带 MAC。
// 所有扩展页面与后台共用同一数据库（同源）；写操作集中在后台，页面只读（确认窗口除外：只读）。

const DB_NAME = 'pqw';
const DB_VERSION = 2;

export const STORES = {
  kv: 'kv',
  plans: 'plans',
  executions: 'executions',
  recipients: 'recipients',
  connections: 'connections',
  audit: 'audit',
  conversations: 'conversations',
  pages: 'pages',
} as const;
export type StoreName = (typeof STORES)[keyof typeof STORES];

let dbp: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = event => {
      if (event.oldVersion === 1) {
        const rows = req.transaction!.objectStore(STORES.audit).openCursor(null, 'prev');
        let count = 0;
        rows.onsuccess = () => {
          const cursor = rows.result;
          if (!cursor) return;
          const row = cursor.value;
          if (++count > 1000) cursor.delete();
          else cursor.update({ ...row, actor: redactUrls(String(row.actor)), detail: redactUrls(String(row.detail)).slice(0, 500) });
          cursor.continue();
        };
        return;
      }
      const db = req.result;
      db.createObjectStore(STORES.kv);
      db.createObjectStore(STORES.plans, { keyPath: 'planId' });
      const ex = db.createObjectStore(STORES.executions, { keyPath: 'planId' });
      ex.createIndex('status', 'status');
      ex.createIndex('from', 'from');
      db.createObjectStore(STORES.recipients, { keyPath: 'address' });
      db.createObjectStore(STORES.connections, { keyPath: 'origin' });
      db.createObjectStore(STORES.audit, { keyPath: 'id', autoIncrement: true });
      db.createObjectStore(STORES.conversations, { keyPath: 'id' });
      db.createObjectStore(STORES.pages, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); dbp = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function get<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).get(key));
}

export async function getAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).getAll());
}

export async function getAllByIndex<T>(store: StoreName, index: string, value: IDBValidKey): Promise<T[]> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).index(index).getAll(value));
}

export async function put(store: StoreName, value: unknown, key?: IDBValidKey, born = walletEpoch(), signal?: AbortSignal): Promise<void> {
  const db = await openDb();
  checkWallet(born);
  if (signal?.aborted) throw new Error('LOCKED');
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function del(store: StoreName, key: IDBValidKey): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clear(store: StoreName): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** 原子读改写：在一个 readwrite 事务内完成（用于 nonce 预留等）。 */
export async function update<T>(store: StoreName, key: IDBValidKey, fn: (cur: T | undefined, tx: IDBTransaction) => T,
    born?: number, options?: { also?: StoreName; guard?: (tx: IDBTransaction) => () => void }): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(options?.also ? [store, options.also] : store, 'readwrite');
    const guard = options?.guard?.(tx);
    const os = tx.objectStore(store);
    const r = os.get(key);
    let next: T;
    r.onsuccess = () => {
      try {
        if (born !== undefined) checkWallet(born);
        guard?.();
        next = fn(r.result as T | undefined, tx);
      } catch (error) {
        tx.abort();
        reject(error);
        return;
      }
      if (next === undefined) return;
      if (os.keyPath === null) os.put(next, key);
      else os.put(next);
    };
    tx.oncomplete = () => resolve(next);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// 键值存储的固定键
export const KV = {
  vault: 'vault', // Uint8Array：加密密钥库
  authenticator: 'authenticator', // Uint8Array：认证器记录（MAC 保护）
  authenticatorCredentialId: 'authenticatorCredentialId', // string base64url（公开）
  accounts: 'accounts', // Account[]
  settings: 'settings',
  networks: 'networks', // Network[]（用户自定义）
  tokens: 'tokens', // Token[]
  pqCredentials: 'pqCredentials',
  aiConfig: 'aiConfig',
  aiKey: 'aiKey', // 加密后的 API 密钥
  backupConfirmed: 'backupConfirmed',
  keysOnlyOrigin: 'keysOnlyOrigin',
  recoveryArchive: 'recoveryArchive', // encrypted, never activated
  experimental: 'experimental',
  btcConfig: 'btcConfig', // Bitcoin 网络与 Esplora 地址
  btcAddresses: 'btcAddresses', // 已派生的 Bitcoin 地址（公开信息）
  uiContext: 'uiContext', // 钱包界面当前选择（链、账户、保险箱），供 AI 上下文使用
  hydoriaNetworks: 'hydoriaNetworks', // HydoriaNetwork[]
  hydoriaSelected: 'hydoriaSelected', // 当前 Hydoria 网络 id
  hydoriaActions: 'hydoriaActions', // HydoriaAction[]（待处理 + 最近 200 条终态）
  hydoriaMultisigs: 'hydoriaMultisigs', // 用户添加的多签账户 { networkId, address }[]
  hydoriaCosigns: 'hydoriaCosigns', // CosignRequest[]（48 小时后失效并清除）
} as const;

export async function kvGet<T>(k: string): Promise<T | undefined> {
  return get<T>(STORES.kv, k);
}
export async function kvSet(k: string, v: unknown, born = walletEpoch(), signal?: AbortSignal): Promise<void> {
  return put(STORES.kv, v, k, born, signal);
}

export async function audit(actor: string, action: string, detail: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORES.audit, 'readwrite');
    const store = tx.objectStore(STORES.audit);
    const add = store.add({ at: Date.now(), actor: redactUrls(actor), action, detail: redactUrls(detail).slice(0, 500) });
    add.onsuccess = () => {
      const id = Number(add.result);
      if (id > 1000) store.delete(IDBKeyRange.upperBound(id - 1000));
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

export function redactUrls(text: string) {
  return text.replace(/https?:\/\/[^\s]+/gi, raw => {
    try { return new URL(raw).origin; } catch { return '[URL]'; }
  });
}

// 保留活动摘要。EVM 的已签字节用于构建摘要与解码历史调用，终态后保留 30 天。
// 在一个读写事务中重新判断状态，避免与新提交、重置竞争。
export async function pruneHistory(now = Date.now()) {
  const db = await openDb();
  const cutoff = now - 30 * 86400_000;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORES.plans, STORES.executions, STORES.kv], 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const kv = tx.objectStore(STORES.kv);
    const actions = kv.get(KV.hydoriaActions);
    actions.onsuccess = () => {
      const rows = actions.result;
      if (!Array.isArray(rows)) return;
      let changed = false;
      for (const row of rows) {
        if (row.frame && ['executed', 'expired', 'refused'].includes(row.state)) {
          row.frame = '';
          changed = true;
        }
      }
      if (changed) kv.put(rows, KV.hydoriaActions);
    };
    for (const name of [STORES.plans, STORES.executions]) {
      const request = tx.objectStore(name).openCursor();
      request.onsuccess = () => {
        const c = request.result;
        if (!c) return;
        const row = c.value;
        if (name === STORES.plans) {
          if (['expired', 'rejected', 'awaiting'].includes(row.status) && row.expiresAt * 1000 < cutoff) c.delete();
        } else if (row.chain !== 'btc' && row.status === 'finalized' && row.raw === '0x' &&
            !row.paymentEvidence?.asset && !row.safeProposalId && row.counterparty && row.finalityCheck !== 'conflict') {
          const plan = tx.objectStore(STORES.plans).get(row.planId);
          plan.onsuccess = () => {
            const proof = recoverPayment(row, plan.result);
            if (proof) c.update({ ...row, paymentEvidence: proof });
            c.continue();
          };
          return;
        } else if ((row.chain === 'btc' || (row.terminalAt ?? row.updatedAt) < cutoff) && !row.hold && ['finalized', 'failed', 'dropped'].includes(row.status) && (row.raw !== '0x' || row.signedPsbt)) {
          const proof = paymentEvidence(row);
          if (proof) row.paymentEvidence = proof;
          delete row.signedPsbt;
          row.raw = '0x';
          c.update(row);
        }
        c.continue();
      };
    }
  });
}
