import { openDb, STORES } from '../lib/db';
import type { Execution, Plan } from '../lib/types';

type Effect = { execution: Execution } | { key: string; apply: (value: unknown) => unknown };

// 仅在事务内读取并推进 awaiting。已签结果和批准状态必须一起提交，提交后才能广播。
export async function finishPlan(plan: Plan, status: Exclude<Plan['status'], 'awaiting'>, effect?: Effect) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const stores = effect ? [STORES.plans, 'execution' in effect ? STORES.executions : STORES.kv] : [STORES.plans];
    const tx = db.transaction(stores, 'readwrite', { durability: 'strict' });
    const plans = tx.objectStore(STORES.plans);
    const current = plans.get(plan.planId);
    let error: unknown;
    const abort = (e: unknown) => { error = e; tx.abort(); };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(error ?? tx.error ?? new Error('PLAN_WRITE_FAILED'));
    current.onsuccess = () => {
      const row: Plan | undefined = current.result;
      if (row?.status !== 'awaiting' || row.revision !== plan.revision || row.digest !== plan.digest) {
        return abort(new Error('PLAN_NOT_AWAITING'));
      }
      try {
        plans.put({ ...row, status });
        if (!effect) return;
        if ('execution' in effect) {
          tx.objectStore(STORES.executions).add(effect.execution);
        } else {
          const kv = tx.objectStore(STORES.kv);
          const read = kv.get(effect.key);
          read.onsuccess = () => {
            try { kv.put(effect.apply(read.result), effect.key); }
            catch (e) { abort(e); }
          };
        }
      } catch (e) { abort(e); }
    };
  });
}
