import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { audit, getAll, kvGet, STORES } from '../../lib/db';

it('原地升级历史日志，清除路径、凭据及超量记录，保留原有密钥库', async () => {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('pqw', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('kv').put('encrypted-fixture', 'vault');
      const rows = req.result.createObjectStore('audit', { keyPath: 'id', autoIncrement: true });
      for (let i = 0; i < 1001; i++) rows.add({ actor: 'https://marker@example.invalid', detail: 'https://example.invalid/marker?token=marker' });
    };
    req.onsuccess = () => { req.result.close(); resolve(); };
    req.onerror = () => reject(req.error);
  });
  const old = await getAll<{id:number}>(STORES.audit);
  expect(old).toHaveLength(1000);
  expect(old[0]?.id).toBe(2);
  expect(JSON.stringify(old)).not.toContain('marker');
  expect(await kvGet('vault')).toBe('encrypted-fixture');
  await audit('wallet-ui', 'test', 'ok');
  const rows = await getAll<{id:number}>(STORES.audit);
  expect(rows).toHaveLength(1000);
  expect(rows[0]?.id).toBe(3);
});
