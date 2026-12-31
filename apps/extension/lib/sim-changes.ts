// 从模拟执行（eth_simulateV1）的事件里读出“我的资产会怎样变化”。
// 事件由合约自己发出，节点也不可信：结果只作参考，不能当成保证。
import type { SimChanges } from './types';

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const APPROVAL = '0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925';
const APPROVAL_FOR_ALL = '0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31';
const TRANSFER_SINGLE = '0xc3d58168c5ae7397731d063d5bbf3d657854427343f4c083240f7aacaa2d0f62';
const TRANSFER_BATCH = '0x4a39dc06d4c0dbc64b70af90fd698a233a518aa5d07e595d983b8c0526c8f7fb';
const PERMIT2_APPROVAL = '0xda9fa7c1b00402c17d0161b249b1ab8bbec047c5a52207b9c112deffd817036b';
const PERMIT2_PERMIT = '0xc6a377bfc4eb120024a8ac08eef205be16b817020812c73223e81d1bdb9708ec';
/** traceTransfers 用这个地址表示原生币转账。 */
const NATIVE = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

const addrOf = (topic?: string) => (topic && /^0x0{24}[0-9a-f]{40}$/i.test(topic) ? `0x${topic.slice(26)}`.toLowerCase() : null);
const uint = (hex: string, i = 0) => {
  const w = hex.slice(2 + 64 * i, 2 + 64 * (i + 1));
  if (!/^[0-9a-f]{64}$/i.test(w)) throw new Error('SIM_LOG');
  return BigInt(`0x${w}`);
};

/** 格式不对时抛错，由调用方按“没有资产变化信息”处理。 */
export function parseSimulation(result: unknown, owner: string): SimChanges | null {
  const c = (result as any)?.[0]?.calls?.[0];
  if (!c || c.status !== '0x1' || !Array.isArray(c.logs) || c.logs.length > 2000) return null;
  const me = owner.toLowerCase();
  const fungible = new Map<string, bigint>();
  const nfts: SimChanges['nfts'] = [];
  const approvals = new Map<string, SimChanges['approvals'][number]>();
  for (const l of c.logs) {
    const topics: string[] = Array.isArray(l?.topics) ? l.topics.map((t: unknown) => String(t).toLowerCase()) : [];
    const token = String(l?.address ?? '').toLowerCase();
    const data = String(l?.data ?? '0x');
    if (!/^0x[0-9a-f]{40}$/.test(token)) throw new Error('SIM_LOG');
    const move = (from: string | null, to: string | null, id: bigint | null, amount: bigint) => {
      if (from === to || (from !== me && to !== me)) return;
      if (id !== null) nfts.push({ token, id: id.toString(), amount: amount.toString(), out: from === me });
      else fungible.set(token, (fungible.get(token) ?? 0n) + (to === me ? amount : -amount));
    };
    const approve = (spender: string | null, asset: string, off: boolean) => {
      const k = `${asset}:${spender}`;
      if (off) approvals.delete(k);
      else if (spender) approvals.set(k, { token: asset, spender });
    };
    switch (topics[0]) {
      case TRANSFER:
        if (topics.length === 4) move(addrOf(topics[1]), addrOf(topics[2]), BigInt(topics[3]!), 1n);
        else if (topics.length === 3) move(addrOf(topics[1]), addrOf(topics[2]), null, uint(data));
        break;
      case TRANSFER_SINGLE:
        move(addrOf(topics[2]), addrOf(topics[3]), uint(data, 0), uint(data, 1));
        break;
      case TRANSFER_BATCH: {
        const from = addrOf(topics[2]), to = addrOf(topics[3]);
        if (from !== me && to !== me) break;
        const ids = Number(uint(data, 0)) / 32, amounts = Number(uint(data, 1)) / 32;
        const n = Number(uint(data, ids));
        if (n > 200) throw new Error('SIM_LOG');
        for (let i = 1; i <= n; i++) move(from, to, uint(data, ids + i), uint(data, amounts + i));
        break;
      }
      case APPROVAL:
        // 花掉已有额度时，有些代币也会发出 Approval：同一调用里无法分清，按授权提示
        if (addrOf(topics[1]) === me) approve(addrOf(topics[2]), token, topics.length === 3 ? uint(data) === 0n : /^0x0+$/.test(topics[2] ?? ''));
        break;
      case APPROVAL_FOR_ALL:
        if (addrOf(topics[1]) === me) approve(addrOf(topics[2]), token, uint(data) === 0n);
        break;
      case PERMIT2_APPROVAL:
      case PERMIT2_PERMIT:
        if (addrOf(topics[1]) === me) approve(addrOf(topics[3]), addrOf(topics[2]) ?? token, uint(data) === 0n);
        break;
    }
  }
  const native = fungible.get(NATIVE) ?? 0n;
  fungible.delete(NATIVE);
  return {
    native: native.toString(),
    tokens: [...fungible].filter(([, v]) => v !== 0n).map(([token, v]) => ({ token, amount: v.toString() })),
    nfts,
    approvals: [...approvals.values()],
  };
}
