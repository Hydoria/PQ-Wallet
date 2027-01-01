// AI 对话的作用范围：每个对话绑定一条链上的一个网络与一个账户（或一个保险箱）。
// 模型只看到该范围适用的工具；账户、网络由钱包注入，模型无法改到别的账户或网络上。

import { trKey } from './i18n';

export type AiScope =
  | { chain: 'evm'; networkId: string; accountIndex: number }
  | { chain: 'vault'; networkId: string; vault: string }
  | { chain: 'btc'; network: string; accountIndex: number }
  | { chain: 'hydoria'; networkId: string; accountIndex: number };

export function scopeKey(s: AiScope): string {
  switch (s.chain) {
    case 'evm':
      return `evm|${s.networkId}|a${s.accountIndex}`;
    case 'vault':
      return `vault|${s.networkId}|${s.vault.toLowerCase()}`;
    case 'btc':
      return `btc|${s.network}|a${s.accountIndex}`;
    case 'hydoria':
      return `hyd|${s.networkId}|a${s.accountIndex}`;
  }
}

/** 网络分组键（会话列表按网络分组）。 */
export function scopeNetworkKey(s: AiScope): string {
  return s.chain === 'btc' ? `btc|${s.network}` : s.chain === 'hydoria' ? `hyd|${s.networkId}` : `evm|${s.networkId}`;
}

const IDX = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < 20 ? (v as number) : null);
const ID = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 80 && !/[\u0000-\u001f|]/.test(v) ? v : null);

/** 严格解析来自页面的范围；格式不对返回 null。 */
export function parseScope(v: unknown): AiScope | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (o.chain === 'evm' || o.chain === 'hydoria' || o.chain === 'btc') {
    const accountIndex = IDX(o.accountIndex);
    if (accountIndex === null) return null;
    if (o.chain === 'btc') {
      const network = ID(o.network);
      return network ? { chain: 'btc', network, accountIndex } : null;
    }
    const networkId = ID(o.networkId);
    return networkId ? { chain: o.chain, networkId, accountIndex } : null;
  }
  if (o.chain === 'vault') {
    const networkId = ID(o.networkId);
    const vault = typeof o.vault === 'string' && /^0x[0-9a-fA-F]{40}$/.test(o.vault) ? o.vault : null;
    return networkId && vault ? { chain: 'vault', networkId, vault } : null;
  }
  return null;
}

/** 每种范围开放给模型的工具。钱包设置类操作永不开放；Hydoria 账户管理只能发起，由用户在确认窗口批准。listAllWallets 是全部钱包的只读概况，每个对话要用户点过允许才给。 */
export const SCOPE_TOOLS: Record<AiScope['chain'], readonly string[]> = {
  evm: ['getBalances', 'getHistory', 'getTransaction', 'listApprovals', 'getTokenInfo', 'listRecipients', 'checkAddress', 'simulateTransfer', 'getFullAddresses', 'createTransferIntent', 'createRevokeApprovalIntent', 'draftPage', 'listAllWallets'],
  vault: ['getVaultStatus', 'listRecipients', 'createVaultPaymentProposal', 'listAllWallets'],
  btc: ['getBtcBalance', 'getHistory', 'getTransaction', 'createBtcTransferIntent', 'listAllWallets'],
  hydoria: ['getHydoriaBalances', 'listRecipients', 'createHydoriaIntent', 'getHydoriaAccounts', 'createHydoriaManageIntent', 'listAllWallets'],
};

/** 能力标签（对话页顶部展示）。这里是原文，显示前用 tr 取词。 */
export const SCOPE_ABILITIES: Record<AiScope['chain'], string[]> = {
  evm: [trKey('查余额与代币'), trKey('查交易记录与单笔状态'), trKey('查代币授权'), trKey('转账前模拟与地址核对'), trKey('转账（确认窗口批准）'), trKey('撤销代币授权'), trKey('生成功能页面')],
  vault: [trKey('查保险箱余额、门限与待签'), trKey('发起付款提案（成员签名）')],
  btc: [trKey('查比特币余额'), trKey('查交易记录与单笔状态'), trKey('转账（确认窗口批准）')],
  hydoria: [trKey('查四个资金域余额'), trKey('Native 转账'), trKey('在资金域之间移动'), trKey('管理子账户、代理和多签（确认窗口批准）')],
};

export const SCOPE_SUGGESTIONS: Record<AiScope['chain'], string[]> = {
  evm: [trKey('我的余额是多少'), trKey('最近有哪些交易'), trKey('给收款人 小王 转 0.01')],
  vault: [trKey('保险箱现在有多少钱，有几笔待签'), trKey('从保险箱付 0.1 ETH 给收款人 小王')],
  btc: [trKey('我的比特币余额'), trKey('最近的比特币交易')],
  hydoria: [trKey('四个资金域各有多少 HYDO'), trKey('把 1 HYDO 移到 Spot'), trKey('我有哪些子账户和代理')],
};
