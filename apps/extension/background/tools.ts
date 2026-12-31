import type { WalletContext } from '../lib/wallet-epoch';
// 工具执行（内置 AI 与自定义页面共用同一套工具与校验，架构 §10.9 接口一致性）。
// 数据最小化：地址以短标签表示；数字由钱包计算后原样返回。
import { encodeApprove, encodePermit2Approve, encodeSetApprovalForAll } from '../lib/abi';
import { isEvmAddress, sameAddress } from '../lib/address-safety';
import { toolByName } from '../lib/ai-tools';
import type { Execution, RequestSource } from '../lib/types';
import { formatUnits } from '../lib/units';
import { validate } from '../lib/validate';
import type { AiScope } from '../lib/ai-scope';
import { parseUnits } from '../lib/units';
import { balances, networkById, proposeTransfer, recipients } from './assets';
import { PERMIT2, describeAddress, listApprovals, simulateTransfer, tokenInfo, txDetail, txId } from './ai-read';
import { btcConfig, btcOverview, proposeBtc } from './btc';
import { history } from './executor';
import { hydoriaAccounts, manageHydoria } from './hydoria-ai';
import { overview as hydoriaOverview, proposeHydoria } from './hydoria';
import { proposeTx } from './plans';
import { proposePayment, safeList, vaultStatus } from './safe';
import { accounts, currentNetwork, tokens } from './settings';
import { tr } from '@/lib/i18n';
import { sanitizeText } from '../lib/text-safety';

export class ToolError extends Error {}

/**
 * 全部账户与保险箱的只读概况：用户在对话里点了“允许”之后才给模型。
 * 余额取对话所在的 EVM 网络（比特币、Hydoria 对话取钱包当前 EVM 网络）；地址只给短标签。
 */
export async function allWallets(scope: AiScope) {
  const net = scope.chain === 'evm' || scope.chain === 'vault' ? await networkById(scope.networkId) : await currentNetwork();
  const accs = (await accounts()).slice(0, 20);
  const list = await Promise.all(accs.map(async (x) => {
    const base = { accountIndex: x.index, label: sanitizeText(x.label, 40), address: short(x.address), current: scope.chain !== 'vault' && scope.accountIndex === x.index };
    try {
      const b = await balances(x.index, net.id);
      const toks = b.tokens.filter((t: any) => t.balance !== null && BigInt(t.balance) > 0n).slice(0, 5).map((t: any) => ({ symbol: t.symbol, amount: formatUnits(BigInt(t.balance), t.decimals) }));
      return { ...base, native: { symbol: b.native.symbol, amount: formatUnits(BigInt(b.native.balance), 18) }, tokens: toks };
    } catch {
      return { ...base, native: null, tokens: [] };
    }
  }));
  const vaults = (await safeList()).vaults.slice(0, 10).map((v) => ({
    label: sanitizeText(v.label, 40), address: short(v.address), networkId: v.networkId, threshold: `${v.threshold}/${v.members.length}`,
    current: scope.chain === 'vault' && sameAddress(scope.vault, v.address),
  }));
  return { network: net.name, accounts: list, vaults, note: tr('余额是 {network} 上的；只能查看，转账等操作只针对本对话绑定的对象', { network: net.name }) };
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export interface ToolResult {
  /** 返回给模型的数据（已最小化） */
  data: unknown;
  /** 创建的计划（前端显示“已打开确认窗口”） */
  planId?: string;
  /** draftPage 的页面草稿 */
  page?: unknown;
}

/** 执行一次工具调用。参数先经 Schema 严格校验，失败返回 AI_OUTPUT_INVALID（不做尽力猜测）。 */
export async function runTool(name: string, args: unknown, source: RequestSource, allowed: ReadonlySet<string>, scope?: AiScope, onlyAccounts?: readonly number[], ctx?: WalletContext): Promise<ToolResult> {
  const def = toolByName(name);
  if (!def || !allowed.has(name)) throw new ToolError('TOOL_NOT_ALLOWED');
  // 对话绑定了账户：由钱包注入，覆盖模型给出的任何值（模型无法操作别的账户）
  if (scope && scope.chain !== 'vault' && args && typeof args === 'object' && 'accountIndex' in (def.parameters.properties ?? {})) args = { ...(args as object), accountIndex: scope.accountIndex };
  const e = validate(def.parameters, args);
  if (e) throw new ToolError(`AI_OUTPUT_INVALID: ${e.path} ${e.message}`);
  const a = args as Record<string, any>;
  const evmNet = scope?.chain === 'evm' || scope?.chain === 'vault' ? scope.networkId : undefined;
  const hydNet = scope?.chain === 'hydoria' ? scope.networkId : undefined;
  if (scope?.chain === 'btc' && (name === 'getBtcBalance' || name === 'createBtcTransferIntent')) {
    const cur = (await btcConfig()).network;
    if (cur !== scope.network) throw new ToolError(tr('BTC_SCOPE_NETWORK: 本对话绑定比特币 {network}，钱包当前比特币网络是 {cur}；请用户在钱包里切换到该网络后再试', { network: scope.network, cur }));
  }
  switch (name) {
    case 'listAccounts':
      return { data: (await accounts()).map((x) => ({ accountIndex: x.index, label: x.label, address: short(x.address) })) };
    case 'getBalances': {
      const b = await balances(a.accountIndex, evmNet);
      return {
        data: {
          network: b.network.name,
          native: { symbol: b.native.symbol, amount: formatUnits(BigInt(b.native.balance), 18) },
          tokens: b.tokens.map((t: any) => ({ symbol: t.symbol, contract: t.address, amount: t.balance === null ? null : formatUnits(BigInt(t.balance), t.decimals) })),
        },
      };
    }
    case 'getHistory':
      return { data: (await scopedHistory(scope, onlyAccounts)).slice(0, a.limit ?? 10).map(summarizeExecution) };
    case 'getTransaction':
      return { data: await txDetail(a.id, await historyFilter(scope, onlyAccounts)).catch(toolErr) };
    case 'listApprovals':
      return { data: await listApprovals(a.accountIndex, evmNet ? await networkById(evmNet) : await currentNetwork()).catch(toolErr) };
    case 'getTokenInfo':
      return { data: await tokenInfo(a.contract, evmNet ? await networkById(evmNet) : await currentNetwork()).catch(toolErr) };
    case 'checkAddress':
      return { data: await describeAddress(a.address, evmNet ? await networkById(evmNet) : await currentNetwork(), a.accountIndex).catch(toolErr) };
    case 'simulateTransfer': {
      const to = await resolveRecipient(a.to);
      const net = evmNet ? await networkById(evmNet) : await currentNetwork();
      return { data: await simulateTransfer({ accountIndex: a.accountIndex, to: to.address, toLabel: to.viaRecipient ? to.label : undefined, amount: a.amount, asset: a.asset }, net).catch(toolErr) };
    }
    case 'listRecipients':
      return { data: (await recipients()).map((r) => ({ name: r.label, address: short(r.address) })) };
    case 'createTransferIntent': {
      const to = await resolveRecipient(a.to);
      const net = evmNet ? await networkById(evmNet) : await currentNetwork();
      let token: string | undefined;
      if (a.asset !== 'native') {
        const t = (await tokens(net.id)).find((x) => sameAddress(x.address, a.asset));
        if (!t) throw new ToolError('UNKNOWN_ASSET');
        token = t.address;
      }
      ctx?.check();
      const { planId } = await proposeTransfer({ accountIndex: a.accountIndex, to: to.address, amount: a.amount, token, note: a.note, networkId: net.id }, { ...source, label: to.viaRecipient ? tr('收款人记录：{label}', { label: to.label }) : source.label });
      return { data: { status: 'awaiting_user_confirmation', note: tr('已打开可信确认窗口，等待用户核对与批准') }, planId };
    }
    case 'createRevokeApprovalIntent': {
      const net = evmNet ? await networkById(evmNet) : await currentNetwork();
      const tx =
        a.kind === 'nft' ? { to: a.token, data: encodeSetApprovalForAll(a.spender, false) } : a.kind === 'permit2' ? { to: PERMIT2, data: encodePermit2Approve(a.token, a.spender, 0n, 0n) } : { to: a.token, data: encodeApprove(a.spender, 0n) };
      ctx?.check();
      const { planId } = await proposeTx({ networkId: net.id, accountIndex: a.accountIndex, to: tx.to, value: 0n, data: tx.data, source });
      return { data: { status: 'awaiting_user_confirmation' }, planId };
    }
    case 'getHydoriaBalances': {
      const o = await hydoriaOverview(a.accountIndex, hydNet);
      const f = (v: string | null) => (v === null ? null : formatUnits(BigInt(v), 18));
      return {
        data: {
          network: `Hydoria ${o.network.name}${o.network.kind === 'mainnet' ? tr('（主网）') : tr('（测试网/本地链，无真实价值）')}`,
          account: short(o.address),
          height: o.height,
          HYDO: { native: f(o.balances.native), spot: f(o.balances.spot), perp: f(o.balances.perp), evm: o.network.evmRpc ? f(o.balances.evm) : tr('未配置 EVM RPC') },
        },
      };
    }
    case 'createHydoriaIntent': {
      if (a.op === 'transfer' && !a.to) throw new ToolError('AI_OUTPUT_INVALID: to required for transfer');
      if (a.op === 'move' && !a.domain) throw new ToolError('AI_OUTPUT_INVALID: domain required for move');
      const to = a.to ? await resolveRecipient(a.to) : undefined;
      ctx?.check();
      const { planId } = await proposeHydoria({ accountIndex: a.accountIndex, op: a.op, domain: a.op === 'move' ? a.domain : undefined, to: to?.address, amount: a.amount, note: a.note, networkId: hydNet, source: { ...source, label: to?.viaRecipient ? tr('收款人记录：{label}', { label: to.label }) : source.label } });
      return { data: { status: 'awaiting_user_confirmation', note: tr('已打开可信确认窗口，等待用户核对与批准') }, planId };
    }
    case 'getHydoriaAccounts':
      return { data: await hydoriaAccounts(a.accountIndex, hydNet, a.subIndex).catch(toolErr) };
    case 'createHydoriaManageIntent':
      // 只在绑定了 Hydoria 账户的对话里可用
      if (scope?.chain !== 'hydoria') throw new ToolError('TOOL_NOT_ALLOWED');
      ctx?.check();
      return manageHydoria(a as Parameters<typeof manageHydoria>[0], scope.networkId, source).catch(toolErr);
    case 'getBtcBalance': {
      const o = await btcOverview(a.accountIndex);
      return { data: { network: tr('比特币 {network}', { network: o.config.network }), balanceBTC: formatUnits(BigInt(o.balance), 8), nextReceiveAddress: o.receive.p2wpkh ? short(o.receive.p2wpkh) : null, usedAddresses: o.used.length } };
    }
    case 'createBtcTransferIntent': {
      ctx?.check();
      const { planId } = await proposeBtc({ accountIndex: a.accountIndex, to: a.to, amount: a.amount, note: a.note, source });
      return { data: { status: 'awaiting_user_confirmation', note: tr('已打开可信确认窗口，等待用户核对与批准') }, planId };
    }
    case 'getVaultStatus': {
      if (scope?.chain !== 'vault') throw new ToolError('TOOL_NOT_ALLOWED');
      const st = await vaultStatus(scope.vault);
      const v = st.vault;
      const open = (await safeList()).proposals.filter((p) => sameAddress(p.vault, v.address) && (p.status === 'collecting' || p.status === 'executing'));
      return {
        data: {
          vault: tr('{label}（{1}）', { label: v.label, 1: short(v.address) }),
          balance: `${formatUnits(BigInt(st.balance), 18)} ETH`,
          tokens: ('tokenBalances' in st ? st.tokenBalances ?? [] : []).filter((t) => t.balance !== null).map((t) => ({ symbol: t.symbol, address: t.address, balance: formatUnits(BigInt(t.balance!), t.decimals) })),
          threshold: `${v.threshold}/${v.members.length}`,
          members: v.members.map((m) => ({ role: m.role, onThisDevice: m.ownerIndex !== undefined, kind: m.hybrid ? tr('混合（ECDSA + ML-DSA）') : tr('纯 ML-DSA') })),
          deployed: st.deployed.safe,
          selfCheckOk: 'checkOk' in st ? st.checkOk : null,
          openProposals: open.map((p) => ({ id: String(p.id).slice(0, 10), signatures: p.signers.length, status: p.status, note: p.note ?? null })),
        },
      };
    }
    case 'createVaultPaymentProposal': {
      if (scope?.chain !== 'vault') throw new ToolError('TOOL_NOT_ALLOWED');
      const to = await resolveRecipient(a.to);
      ctx?.check();
      const { id, done } = await proposePayment({ vault: scope.vault, to: to.address, amount: a.amount, token: a.asset ?? 'native', note: a.note }, source).catch((e) => {
        throw new ToolError(String((e as Error).message));
      });
      done.catch(() => {});
      return { data: { status: 'awaiting_member_signature', proposal: String(id).slice(0, 10), note: tr('已打开确认窗口请本机成员签名；之后其他成员签名达到门限才能执行') } };
    }
    case 'draftPage':
      return { data: { status: 'draft_shown_to_user' }, page: a.page };
    default:
      throw new ToolError('TOOL_NOT_ALLOWED');
  }
}

async function resolveRecipient(to: string): Promise<{ address: string; label: string; viaRecipient: boolean }> {
  if (to.startsWith('recipient:')) {
    const name = to.slice('recipient:'.length).trim();
    const r = (await recipients()).find((x) => x.label === name);
    if (!r) throw new ToolError('UNKNOWN_RECIPIENT');
    return { address: r.address, label: r.label, viaRecipient: true };
  }
  if (!isEvmAddress(to)) throw new ToolError('AI_OUTPUT_INVALID: to');
  return { address: to, label: '', viaRecipient: false };
}

function toolErr(e: unknown): never {
  throw new ToolError(String((e as Error).message ?? e).slice(0, 160));
}

/** 对话绑定了账户或网络时，交易记录只给它自己的。 */
async function historyFilter(scope?: AiScope, onlyAccounts?: readonly number[]): Promise<(e: Execution) => boolean> {
  // 自定义页面：只给保存页面时选定的账户的记录
  if (onlyAccounts) {
    const mine = (await accounts()).filter((x) => onlyAccounts.includes(x.index)).map((x) => x.address);
    return (x) => x.chain !== 'btc' && mine.some((m) => sameAddress(x.from, m));
  }
  if (scope?.chain === 'evm') {
    const acc = (await accounts()).find((x) => x.index === scope.accountIndex);
    return (x) => x.chain !== 'btc' && x.networkId === scope.networkId && (!acc || sameAddress(x.from, acc.address));
  }
  if (scope?.chain === 'btc') return (x) => x.chain === 'btc' && x.networkId === `btc:${scope.network}`;
  return () => true;
}

async function scopedHistory(scope?: AiScope, onlyAccounts?: readonly number[]) {
  return (await history()).filter(await historyFilter(scope, onlyAccounts));
}

export function summarizeExecution(e: Execution) {
  return {
    id: txId(e),
    time: new Date(e.createdAt).toISOString(),
    status: e.status,
    business: e.business,
    counterparty: e.paymentRecipient ? short(e.paymentRecipient) : e.counterparty ? short(e.counterparty) : null,
    report: e.report
      ? {
          feeNative: formatUnits(BigInt(e.report.feeWei), e.report.feeDecimals ?? 18),
          nativeSymbol: e.report.nativeSymbol,
          changes: e.report.balanceChanges.map((c) => ({ symbol: c.symbol, delta: formatUnits(BigInt(c.delta), c.decimals) })),
        }
      : null,
  };
}
