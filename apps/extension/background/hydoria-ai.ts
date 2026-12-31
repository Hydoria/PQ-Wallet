// AI 助手的 Hydoria 账户管理：查询，以及发起管理操作。
// 签名一律走可信确认窗口；代理私钥只在账户管理页生成和显示，不经过这里，也不会进入对话。
import type { RequestSource } from '../lib/types';
import { sanitizeText } from '../lib/text-safety';
import { tr } from '../lib/i18n';
import { agents, proposeManage, selected, subAccounts, networkFor } from './hydoria';
import { cosigns, multisigs, proposePolicy, signRequest } from './hydoria-cosign';
import { accounts } from './settings';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const iso = (ms: number) => new Date(ms).toISOString();

async function context(accountIndex: number, networkId?: string) {
  const acc = (await accounts()).find((x) => x.index === accountIndex);
  if (!acc) throw new Error('UNKNOWN_ACCOUNT');
  const all = await multisigs(networkId);
  const address = acc.address.toLowerCase();
  return { acc, all, main: all.find((m) => m.address === address) };
}

export async function hydoriaAccounts(accountIndex: number, networkId?: string, subIndex?: number) {
  const { acc, all, main } = await context(accountIndex, networkId);
  const [subs, list, requests] = await Promise.all([subAccounts(accountIndex, networkId), agents(accountIndex, networkId, subIndex), cosigns(networkId)]);
  return {
    main: { label: sanitizeText(acc.label, 40), address: short(acc.address), multisig: main ? { threshold: main.threshold, members: main.members.map(short) } : null },
    subAccounts: subs.map((s) => ({ subIndex: s.index, name: sanitizeText(s.name, 40), address: short(s.address) })),
    agentsOf: subIndex === undefined ? 'main' : `subIndex ${subIndex}`,
    agents: list.agents.map((x) => ({ slot: x.slot, name: sanitizeText(x.name, 40), address: x.address && short(x.address), state: x.state, expires: iso(x.expiresMs) })),
    canAddAgent: list.freeSlot !== null && !main,
    otherMultisigs: all.filter((m) => m !== main).map((m) => ({ address: short(m.address), threshold: `${m.threshold}/${m.members.length}`, thisWalletIsMember: m.member })),
    pendingRequests: requests.filter((r) => !r.error).slice(0, 20).map((r) => ({
      requestId: r.id.slice(0, 10), account: short(r.account), summary: r.summary.replace(/0x[0-9a-fA-F]{40}/g, short), signatures: `${r.signed.length}/${r.threshold}`,
      canSign: r.canSign, readyToSubmit: r.ready, stale: r.stale, expires: iso(r.expiresAt),
    })),
  };
}

export interface ManageArgs {
  accountIndex: number; op: 'create-sub-account' | 'rename-sub-account' | 'new-agent' | 'revoke-agent' | 'revoke-all-agents' | 'set-multisig' | 'sign-request';
  subIndex?: number; name?: string; days?: number; slot?: number; threshold?: number; members?: string[]; requestId?: string; note?: string;
}

export async function manageHydoria(a: ManageArgs, networkId: string, source: RequestSource): Promise<{ data: unknown; planId?: string }> {
  const need = <K extends keyof ManageArgs>(k: K): NonNullable<ManageArgs[K]> => {
    if (a[k] === undefined) throw new Error(`AI_OUTPUT_INVALID: ${k} required for ${a.op}`);
    return a[k] as NonNullable<ManageArgs[K]>;
  };
  const waiting = (planId: string, note = tr('已打开可信确认窗口，等待用户核对与批准')) => ({ data: { status: 'awaiting_user_confirmation', note }, planId });
  const { main } = await context(a.accountIndex, networkId);
  const manage = async (op: Parameters<typeof proposeManage>[0]['op'], sub?: number | string) =>
    waiting((await proposeManage({ accountIndex: a.accountIndex, networkId, sub, op, source, note: a.note })).planId);
  // 主账户自己是多签时，按多签账户操作
  const target = a.subIndex ?? main?.address;
  switch (a.op) {
    case 'create-sub-account': return manage({ kind: 'set-sub-account', name: need('name') });
    case 'rename-sub-account': return manage({ kind: 'set-sub-account', index: need('subIndex'), name: need('name') });
    case 'revoke-agent': return manage({ kind: 'revoke-agent', slot: need('slot') }, target);
    case 'revoke-all-agents': return manage({ kind: 'revoke-all-agents' }, target);
    case 'new-agent': {
      if (main) throw new Error('HYDORIA_UNSUPPORTED_INTENT');
      const name = need('name');
      if ((await selected())?.id !== (await networkFor(networkId))?.id) throw new Error('HYDORIA_SWITCH_NETWORK');
      if (a.subIndex !== undefined && !(await subAccounts(a.accountIndex, networkId)).some((s) => s.index === a.subIndex)) throw new Error('HYDORIA_BAD_SUB');
      const q = new URLSearchParams({ account: String(a.accountIndex), name, days: String(a.days ?? 90), ...(a.subIndex === undefined ? {} : { sub: String(a.subIndex) }) });
      await chrome.tabs.create({ url: chrome.runtime.getURL(`/wallet.html#haccounts?${q}`) });
      return { data: { status: 'opened_account_page', note: tr('已打开账户管理页并填好名称和有效期，请用户在页面生成并保存私钥，再到确认窗口批准') } };
    }
    case 'set-multisig': {
      const { id } = await proposePolicy(a.accountIndex, networkId, main?.address, { threshold: need('threshold'), members: need('members') });
      const row = (await cosigns(networkId)).find((r) => r.id === id);
      const next = tr('同意签名凑够门限后，请用户在账户管理的多签标签页提交');
      if (!row?.canSign) return { data: { status: 'request_created', requestId: id.slice(0, 10), note: next } };
      return waiting((await signRequest(id, source)).planId, next);
    }
    case 'sign-request': {
      const id = need('requestId');
      const rows = (await cosigns(networkId)).filter((r) => r.id.startsWith(id));
      if (rows.length !== 1) throw new Error('HYDORIA_COSIGN_GONE');
      return waiting((await signRequest(rows[0]!.id, source)).planId);
    }
  }
}
