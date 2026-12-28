import { attemptFor, blocksRetry, reservesNonce } from '../lib/execution-state';
import { openDb, STORES } from '../lib/db';
import type { Execution, Plan, SafeProposal } from '../lib/types';

type Effect = { execution: Execution } | { key: string; apply: (value: unknown) => unknown };

// 仅在事务内读取并推进 awaiting。已签结果和批准状态必须一起提交，提交后才能广播。
export async function finishPlan(plan: Plan, status: Exclude<Plan['status'], 'awaiting'>, effect?: Effect, reason?: string) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const stores = effect ? [STORES.plans, 'execution' in effect ? STORES.executions : STORES.kv] : [STORES.plans];
    if (plan.kind === 'evm-tx' && plan.safeProposalId && effect && 'execution' in effect) stores.push(STORES.kv);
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
        plans.put({ ...row, status, endedAt: Date.now(), endReason: reason });
        if (!effect) return;
        if ('execution' in effect) {
          const ex = effect.execution;
          if (ex.planId !== row.planId || ex.digest !== row.digest || ex.chainId !== row.chainId) {
            return abort(new Error('EXECUTION_MISMATCH'));
          }
          const executions = tx.objectStore(STORES.executions);
          if (row.kind === 'evm-tx') {
            // 签名期间可能发生重组。在同一写事务内再次验证占用和历史尝试。
            const prior = executions.getAll();
            prior.onsuccess = () => {
              for (const other of prior.result as Execution[]) {
                if (other.nonce === ex.nonce && reservesNonce(other, ex.chainId, ex.from)) return abort(new Error('NONCE_CONFLICT'));
                if (row.safeProposalId && ex.counterparty && attemptFor(other, {
                  id: row.safeProposalId, chainId: row.chainId, vault: ex.counterparty,
                }) && blocksRetry(other)) return abort(new Error('STALE_PROPOSAL'));
              }
            };
          }
          executions.add(ex);
          if (row.kind === 'evm-tx' && row.safeProposalId) {
            const kv = tx.objectStore(STORES.kv);
            const read = kv.get('safeProposals');
            read.onsuccess = () => {
              const all: SafeProposal[] = read.result ?? [];
              const proposal = all.find(p => p.id === row.safeProposalId);
              if (!proposal || proposal.status !== 'collecting' || proposal.chainId !== row.chainId ||
                  proposal.vault.toLowerCase() !== ex.counterparty?.toLowerCase()) {
                return abort(new Error('STALE_PROPOSAL'));
              }
              proposal.status = 'executing';
              proposal.execPlanId = row.planId;
              proposal.execTxHash = ex.txHash;
              delete proposal.unverified;
              kv.put(all, 'safeProposals');
            };
          }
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
