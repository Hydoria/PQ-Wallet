// IndexedDB 薄封装（架构 §8）。不存明文秘密：密钥库为密文，认证器记录带 MAC。
// 所有扩展页面与后台共用同一数据库（同源）；写操作集中在后台，页面只读（确认窗口除外：只读）。

const DB_NAME = 'pqw';
const DB_VERSION = 1;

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
    req.onupgradeneeded = () => {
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
    req.onsuccess = () => resolve(req.result);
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

export async function put(store: StoreName, value: unknown, key?: IDBValidKey): Promise<void> {
  const db = await openDb();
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
export async function update<T>(store: StoreName, key: IDBValidKey, fn: (cur: T | undefined) => T): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    const r = os.get(key);
    let next: T;
    r.onsuccess = () => {
      next = fn(r.result as T | undefined);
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
  experimental: 'experimental',
  btcConfig: 'btcConfig', // Bitcoin 网络与 Esplora 地址
  btcAddresses: 'btcAddresses', // 已派生的 Bitcoin 地址（公开信息）
  uiContext: 'uiContext', // 钱包界面当前选择（链、账户、保险箱），供 AI 上下文使用
  hydoriaNetworks: 'hydoriaNetworks', // HydoriaNetwork[]
  hydoriaSelected: 'hydoriaSelected', // 当前 Hydoria 网络 id
  hydoriaActions: 'hydoriaActions', // HydoriaAction[]（待处理 + 最近 200 条终态）
} as const;

export async function kvGet<T>(k: string): Promise<T | undefined> {
  return get<T>(STORES.kv, k);
}
export async function kvSet(k: string, v: unknown): Promise<void> {
  return put(STORES.kv, v, k);
}

export async function audit(actor: string, action: string, detail: string): Promise<void> {
  await put(STORES.audit, { at: Date.now(), actor, action, detail: detail.slice(0, 500) });
}
