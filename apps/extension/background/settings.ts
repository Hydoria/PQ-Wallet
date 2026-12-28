// 设置、网络、代币、账户的读写（后台独占写入）。
import { walletEpoch, checkWallet, type WalletContext } from '../lib/wallet-epoch';
import { signer } from './signer-host';
import { DEFAULT_WEB, normalizeWeb, type WebSettings } from '../lib/web-access';
import { KV, kvGet, kvSet } from '../lib/db';
import { BUILTIN_NETWORKS, DEFAULT_NETWORK_ID } from '../lib/networks';
import type { Account, Network, Token } from '../lib/types';
import { tr } from '../lib/i18n';

export interface Settings {
  networkId: string;
  /** 空闲自动锁定（分钟） */
  idleMinutes: number;
  /** 交易后总结使用 AI 叙述 */
  aiNarrative: boolean;
  /** 实验功能（ADR-009）：默认关闭 */
  /** 显示测试网 */
  showTestnets: boolean;
  /** 保险箱提案与签名同步到 Safe 官方交易服务（Safe 网页可见；服务方能看到交易内容） */
  safeServiceSync: boolean;
  /** 界面语言：auto 跟随浏览器 */
  language: 'auto' | 'zh' | 'en';
  /** 主题：system 跟随系统 */
  theme: 'system' | 'light' | 'dark';
  /** AI 联网：总开关、是否允许提交（POST）、信任的网站 */
  web?: WebSettings;
}

export const DEFAULT_SETTINGS: Settings = {
  networkId: DEFAULT_NETWORK_ID,
  idleMinutes: 15,
  aiNarrative: false,
  showTestnets: false,
  safeServiceSync: true,
  language: 'auto',
  theme: 'system',
};

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await kvGet<Partial<Settings>>(KV.settings)) ?? {}) };
}

export async function setSettings(patch: Partial<Settings>, session?: WalletContext): Promise<Settings> {
  const born = walletEpoch();
  return navigator.locks.request('wallet-initialization', async () => {
    checkWallet(born);
    session?.check();
    const previous = await getSettings();
    const next = settingsWithPatch(previous, patch, await allNetworks());
    const changed = previous.idleMinutes !== next.idleMinutes;
    try {
      if (changed) await signer({ op: 'setIdle', idleMs: next.idleMinutes * 60_000 });
      session?.check();
      await kvSet(KV.settings, next, born, session?.signal);
    } catch (error) {
      if (changed) await (await import('./wallet')).lock();
      throw error;
    }
    return next;
  });
}

export function settingsWithPatch(cur: Settings, patch: Partial<Settings>, networks: Network[]): Settings {
  const next: Settings = { ...cur };
  if (typeof patch.networkId === 'string' && networks.some((n) => n.id === patch.networkId)) next.networkId = patch.networkId;
  if (typeof patch.idleMinutes === 'number' && patch.idleMinutes >= 1 && patch.idleMinutes <= 240) next.idleMinutes = Math.floor(patch.idleMinutes);
  if (typeof patch.aiNarrative === 'boolean') next.aiNarrative = patch.aiNarrative;
  if (typeof patch.showTestnets === 'boolean') next.showTestnets = patch.showTestnets;
  if (typeof patch.safeServiceSync === 'boolean') next.safeServiceSync = patch.safeServiceSync;
  if (patch.language === 'auto' || patch.language === 'zh' || patch.language === 'en') next.language = patch.language;
  if (patch.theme === 'system' || patch.theme === 'light' || patch.theme === 'dark') next.theme = patch.theme;
  if (patch.web !== undefined) next.web = normalizeWeb(patch.web, { ...DEFAULT_WEB, ...(cur.web ?? {}) });
  return next;
}

export async function customNetworks(): Promise<Network[]> {
  return (await kvGet<Network[]>(KV.networks)) ?? [];
}

export async function allNetworks(): Promise<Network[]> {
  const custom = await customNetworks();
  // 自定义网络可覆盖内置网络的 RPC（同一 id）
  const map = new Map<string, Network>();
  for (const n of BUILTIN_NETWORKS) map.set(n.id, n);
  for (const n of custom) map.set(n.id, n);
  return [...map.values()];
}

export async function getNetwork(id: string): Promise<Network | undefined> {
  return configuredNetwork(id, await customNetworks());
}

export function configuredNetwork(id: string, custom: Network[] = []) {
  return custom.find(n => n.id === id) ?? BUILTIN_NETWORKS.find(n => n.id === id);
}

export async function currentNetwork(): Promise<Network> {
  const s = await getSettings();
  return (await getNetwork(s.networkId)) ?? BUILTIN_NETWORKS[0]!;
}

/** 没改过名的账户（“账户 1” / “Account 1”）按当前语言显示；用户起的名字原样返回。 */
const DEFAULT_LABEL = /^(?:账户|Account) (\d+)$/;

export async function accounts(): Promise<Account[]> {
  const list = (await kvGet<Account[]>(KV.accounts)) ?? [];
  // 只认“序号 + 1”这个默认名：用户自己起的“账户 5”不动
  return list.map((a) => {
    const m = DEFAULT_LABEL.exec(a.label);
    return m && Number(m[1]) === a.index + 1 ? { ...a, label: tr('账户 {0}', { 0: a.index + 1 }) } : a;
  });
}

export async function tokens(networkId?: string): Promise<Token[]> {
  const all = (await kvGet<Token[]>(KV.tokens)) ?? [];
  return networkId ? all.filter((t) => t.networkId === networkId) : all;
}
