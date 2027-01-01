// 合约调用的资产变化：向节点请求 eth_simulateV1。节点不支持或太慢时返回 undefined，不影响发起交易。
import { sameAddress } from '../lib/address-safety';
import { toQuantity, type Hex } from '../lib/hex';
import * as rpc from '../lib/rpc';
import { parseSimulation } from '../lib/sim-changes';
import type { Network, SimChanges } from '../lib/types';
import { tokens } from './settings';
import { readTokenMeta } from './token-meta';

const TIMEOUT_MS = 5000;
const MAX_META = 6;

export async function simulateChanges(net: Network, tx: { from: string; to: string; value: bigint; data: Hex }): Promise<SimChanges | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), TIMEOUT_MS); });
  try {
    return await Promise.race([run(net, tx).catch(() => undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function run(net: Network, tx: { from: string; to: string; value: bigint; data: Hex }): Promise<SimChanges | undefined> {
  const result = await rpc.rpcAny<unknown>(net, 'eth_simulateV1', [
    { blockStateCalls: [{ calls: [{ from: tx.from, to: tx.to, value: toQuantity(tx.value), input: tx.data }] }], traceTransfers: true },
    'latest',
  ]);
  const changes = parseSimulation(result, tx.from);
  if (!changes) return undefined;
  const mine = await tokens(net.id);
  await Promise.all(changes.tokens.map(async (t, i) => {
    const saved = mine.find((x) => sameAddress(x.address, t.token));
    if (saved) Object.assign(t, { symbol: saved.symbol, decimals: saved.decimals, known: true });
    else if (i < MAX_META) Object.assign(t, await readTokenMeta(net, t.token).catch(() => ({})));
  }));
  return changes;
}
