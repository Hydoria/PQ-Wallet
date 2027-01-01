import { finishPlan } from './plan-state';
import { walletEpoch, walletSignal, checkWallet } from '../lib/wallet-epoch';
// Hydoria 公链（原生接入）。
// - 钱包账户 = 以太坊地址：Native/Spot/Perp/EVM 四个资金域里是同一个 20 字节账户；
// - Native 账本控制（转账、把 HYDO 移到 Spot/Perp/EVM）由钱包对 EIP-712 Action 签名，组装成 NUP7 提交网关；
// - EVM 域走节点的以太坊 JSON-RPC，作为普通 EVM 网络加入（发送、DApp 等现有功能直接可用）；
// - 每次读写前核对网关的链身份（chainDomain / protocolDomain / NIR4 里的 EVM 链 ID）与网络配置的“钉”一致。
import {
  LaneGatewayClientV3,
  LaneGatewayErrorV3,
  nativeAccountModeKeyV1, decodeNativeAccountModeV1, NATIVE_GAS_POLICY_KEY_V1, decodeNativeGasPolicyV1,
  actionDigestV1,
  assembleSignedNativeIntentV2, assembleSpotOwnerFrameV1, assemblePerpLanePolicyV2,
  decodeNativeLedgerRevisionV1,
  decodeNativeSignerNoncesV1,
  laneActionIdV3,
  nativeIntentTypedDataV2,
  nativeLedgerRevisionKeyV1,
  nativeSignerNoncesKeyV1,
  nextNativeNonceV1,
  prepareNativeLedgerRequestV3, prepareNativeAccountControlV1,
  nativeAccountViewKeyV1, decodeNativeAccountViewV1, nativeAgentSlotKeyV1, decodeNativeAgentSlotV1, nativeAgentLiveV1,
  NATIVE_INTENT_RULES_KEY_V2, decodeNativeIntentRulesV2, subAccountAddressV1, schemeKeyAddressV1,
  walletProofFromSignatureV1, encodeKeyProofV1, preparePolicyAcceptanceV2,
  type NativeProofV1, type PreparedNativeIntentV2,
  type SigningDomainV1,
} from '../vendor/hydoria-sdk/index.js';
import { isEvmAddress } from '../lib/address-safety';
import { loadCore } from '../lib/core';
import { KV, STORES, audit, kvGet, kvSet, put, update } from '../lib/db';
import { utf8ToHex, type Hex } from '../lib/hex';
import { assembleJointFrame, CORE_TRANSFER, coreTransferData, DOMAIN_LABEL, HYDO_DECIMALS, MAX_SUBS, REFUSAL_TEXT, decodeIntent, isFundsOp, opAmount, prepareReturn, subLink, type CosignRequest, type HydoriaTarget, type MultisigPolicy, type ReturnMove, parseHydoriaNetwork, type HydoriaNetwork } from '../lib/hydoria';
import { rpcCall, RpcError, ethCall, getChainId } from '../lib/rpc';
import type { HydoriaAction, HydoriaPlan, RequestSource } from '../lib/types';
import { formatUnits, parseUnits } from '../lib/units';
import { addNetwork, networkById, tokenBalances } from './assets';
import { proposeTx, PLAN_TTL_SEC, POLICY_VERSION, nowSec, stagePlan, openConfirm, sourceKey, withPendingSlot } from './plans';
import { accounts } from './settings';
import { checkMember, pendingOps, startCosign, walletMember } from './hydoria-cosign';
import { signer } from './signer-host';
import { tr } from '@/lib/i18n';

// ---------------------------------------------------------------------------
// 网络
// ---------------------------------------------------------------------------

export async function networks(): Promise<HydoriaNetwork[]> {
  return (await kvGet<HydoriaNetwork[]>(KV.hydoriaNetworks)) ?? [];
}

export async function selected(): Promise<HydoriaNetwork | undefined> {
  const all = await networks();
  const id = await kvGet<string>(KV.hydoriaSelected);
  return all.find((n) => n.id === id) ?? all[0];
}

export async function select(id: unknown): Promise<void> {
  const born = walletEpoch();
  if (!(await networks()).some((n) => n.id === id)) throw new Error('HYDORIA_UNKNOWN_NETWORK');
  await kvSet(KV.hydoriaSelected, id, born);
}

export function client(n: HydoriaNetwork) {
  return new LaneGatewayClientV3({ baseUrl: n.gateway });
}

/** 核对网关的链身份与网络配置一致；返回签名域。 */
export async function verifiedDomain(n: HydoriaNetwork, signal?: AbortSignal): Promise<SigningDomainV1> {
  const c = client(n);
  let d: { chainDomain: string; protocolDomain: string };
  let sd: SigningDomainV1;
  try {
    [d, sd] = await Promise.all([c.domains(signal), c.signingDomain(signal)]);
  } catch (e) {
    throw gatewayError(e);
  }
  if (d.chainDomain !== n.chainDomain || d.protocolDomain !== n.protocolDomain || sd.chainDomain !== n.chainDomain) throw new Error('HYDORIA_PIN_MISMATCH');
  if (sd.evmChainId !== BigInt(n.evmChainId)) throw new Error('HYDORIA_CHAIN_ID_MISMATCH');
  return sd;
}

export function gatewayError(e: unknown): Error {
  if (e instanceof LaneGatewayErrorV3) return new Error(`HYDORIA_GATEWAY:${e.code}`);
  const m = (e as Error)?.message ?? String(e);
  if ((e as Error)?.name === 'TimeoutError' || /Failed to fetch|NetworkError|fetch failed/i.test(m)) return new Error('HYDORIA_UNREACHABLE');
  return e instanceof Error ? e : new Error(m);
}

/**
 * 添加（或更新）网络：核对网关身份；配置了 EVM RPC 时核对其链 ID，并把 EVM 域加为普通 EVM 网络。
 * 调用前钱包页已向用户申请对网关与 RPC 地址的访问权限。
 */
export async function addHydoriaNetwork(input: unknown, override?: { gateway?: string }): Promise<HydoriaNetwork> {
  const born = walletEpoch();
  const n = parseHydoriaNetwork(input, override ?? {});
  await verifiedDomain(n, AbortSignal.timeout(15000));
  if (n.evmRpc) {
    try {
      const id = Number(BigInt(await rpcCall<string>(n.evmRpc, 'eth_chainId')));
      if (id !== n.evmChainId) throw new Error('HYDORIA_CHAIN_ID_MISMATCH');
      checkWallet(born);
      const evm = await addNetwork({ name: `${n.name} EVM`, rpcUrl: n.evmRpc, chainId: n.evmChainId, nativeSymbol: 'HYDO', testnet: n.kind !== 'mainnet' });
      n.evmNetworkId = evm.id;
    } catch (e) {
      // Extension messages carry the error message, not RpcError.code.
      if (e instanceof RpcError && (e.code === 'RPC_NETWORK' || e.code === 'RPC_TIMEOUT')) throw new Error(e.code);
      throw e;
    }
  }
  const rest = (await networks()).filter((x) => x.id !== n.id);
  await kvSet(KV.hydoriaNetworks, [...rest, n], born);
  await kvSet(KV.hydoriaSelected, n.id, born);
  await audit('wallet-ui', 'hydoriaAddNetwork', `${n.id} ${n.gateway}`);
  return n;
}

export async function removeHydoriaNetwork(id: unknown): Promise<void> {
  const born = walletEpoch();
  await kvSet(KV.hydoriaNetworks, (await networks()).filter((x) => x.id !== id), born);
}

/** 读取网关发布的链身份（用于“从网关读取”：仍需与官方公布的值核对后再保存）。 */
export async function probeGateway(gateway: unknown): Promise<{ chainDomain: string; protocolDomain: string; evmChainId: number; height: number }> {
  const g = parseHydoriaNetwork({ gateway, evmChainId: 1, chainDomain: '11'.repeat(32), protocolDomain: '11'.repeat(32), nativeAsset: '11'.repeat(32) }).gateway;
  const c = new LaneGatewayClientV3({ baseUrl: g });
  try {
    const signal = AbortSignal.timeout(15000);
    const [d, sd, h] = await Promise.all([c.domains(signal), c.signingDomain(signal), c.head(signal)]);
    return { chainDomain: d.chainDomain, protocolDomain: d.protocolDomain, evmChainId: Number(sd.evmChainId), height: h.height };
  } catch (e) {
    throw gatewayError(e);
  }
}

// ---------------------------------------------------------------------------
// 资产
// ---------------------------------------------------------------------------

// Same upper bound as the Portal transfer fixture. The signed limit caps the charge.
export const MAX_NATIVE_UNITS = 200_000n;
export async function gasPolicy(c: LaneGatewayClientV3) {
  const { value, height } = await c.read('native', NATIVE_GAS_POLICY_KEY_V1);
  if (!value) throw new Error('HYDORIA_GAS_POLICY');
  const policy = decodeNativeGasPolicyV1(value);
  if (policy.effectiveHeight > BigInt(height) || policy.pricePerUnit * MAX_NATIVE_UNITS >= 1n << 128n)
    throw new Error('HYDORIA_GAS_POLICY');
  return policy;
}

export async function checkBudget(n: HydoriaNetwork, d: ReturnType<typeof decodeIntent>, balance?: string) {
  if (d.op.kind === 'return') return undefined;
  const policy = await gasPolicy(client(n));
  if (!d.gas || d.gas.policyRevision !== policy.revision || d.gas.maximumUnits > MAX_NATIVE_UNITS)
    throw new Error('HYDORIA_GAS_POLICY');
  if (balance === undefined || BigInt(balance) < opAmount(d.op) + policy.pricePerUnit * d.gas.maximumUnits)
    throw new Error('HYDORIA_INSUFFICIENT_FUNDS');
  return policy.pricePerUnit.toString();
}

async function accountMode(c: LaneGatewayClientV3, address: string) {
  const { value } = await c.read('native', nativeAccountModeKeyV1(address.toLowerCase())).catch(e => { throw gatewayError(e); });
  const mode = decodeNativeAccountModeV1(value);
  return mode.frozen ? 'frozen' : mode.master ? 'sub' : mode.multisig ? 'multisig' : 'single';
}

/** 主账户必须是未冻结的单钥账户；操作子账户时，还要链上确认它已开立且未冻结。 */
async function requireOwner(n: HydoriaNetwork, address: string, sub?: string) {
  const c = client(n);
  const modes = await Promise.all([accountMode(c, address), sub ? accountMode(c, sub) : 'sub']);
  if (modes[0] !== 'single' || modes[1] !== 'sub') throw new Error('HYDORIA_OWNER_REQUIRED');
}

/** 界面传来的操作对象 → 地址：子账户序号或多签地址。未传时操作主账户自己。 */
function subAddress(master: string, sub: unknown): string | undefined {
  if (sub === undefined || sub === null) return undefined;
  if (typeof sub === 'string') {
    if (!isEvmAddress(sub)) throw new Error('BAD_ADDRESS');
    return sub.toLowerCase();
  }
  if (!Number.isInteger(sub) || Number(sub) < 0 || Number(sub) >= MAX_SUBS) throw new Error('HYDORIA_BAD_SUB');
  return subAccountAddressV1(master.toLowerCase(), Number(sub));
}

/** 是否要多签成员联合签名：操作别人建的多签，或当前主账户自己已改为多签（它的子账户也一样）。 */
const isJoint = async (c: LaneGatewayClientV3, signer: string, sub: unknown) => typeof sub === 'string' || !!(await accountView(c, signer)).multisig;

export interface HydoriaOverview {
  /** 这个账户的操作由多签成员联合签名 */
  joint: boolean;
  maxGas?: string;
  mode: Awaited<ReturnType<typeof accountMode>> | 'unknown';
  network: HydoriaNetwork;
  address: string;
  height: number;
  timeMs: number;
  balances: Record<'native' | 'spot' | 'perp' | 'evm', string | null>;
  errors: Record<string, string>;
  /** EVM 域里用户添加过的代币；余额为 null 表示没有读到 */
  tokens: { address: string; symbol: string; decimals: number; balance: string | null }[];
}

/** 按 ID 取 Hydoria 网络（AI 对话绑定的网络）；不给 ID 时取当前选中的。 */
export async function networkFor(id?: string): Promise<HydoriaNetwork | undefined> {
  if (!id) return selected();
  const n = (await networks()).find((x) => x.id === id);
  if (!n) throw new Error('HYDORIA_UNKNOWN_NETWORK');
  return n;
}

export async function overview(accountIndex: unknown, networkId?: string, sub?: unknown): Promise<HydoriaOverview> {
  const n = await networkFor(networkId);
  if (!n) throw new Error('HYDORIA_NO_NETWORK');
  const acc = (await accounts()).find((a) => a.index === Number(accountIndex ?? 0));
  if (!acc) throw new Error('UNKNOWN_ACCOUNT');
  const address = subAddress(acc.address, sub) ?? acc.address;
  await verifiedDomain(n);
  const c = client(n);
  const head = await c.head().catch((e) => { throw gatewayError(e); });
  let joint = false;
  const mode = await accountMode(c, address).then(async (m) => {
    // 子账户能不能操作取决于主账户；都正常时按可操作处理
    const owner = typeof sub === 'string' ? address : acc.address;
    const o = address === owner ? m : m === 'sub' ? await accountMode(c, owner) : m === 'frozen' ? m : 'unknown' as const;
    if (o !== 'multisig') return typeof sub === 'string' && o === 'single' ? 'unknown' as const : o;
    joint = true;
    // 多签账户：本钱包有成员密钥就能发起请求
    return await walletMember(await accountView(c, owner)) ? 'single' : o;
  }).catch(() => 'unknown' as const);
  const balances: HydoriaOverview['balances'] = { native: null, spot: null, perp: null, evm: null };
  const errors: Record<string, string> = {};
  await Promise.all(
    (['native', 'spot', 'perp'] as const).map(async (d) => {
      try {
        balances[d] = (await c.balance(d, address.toLowerCase(), n.nativeAsset)).amount.toString();
      } catch (e) {
        errors[d] = gatewayError(e).message;
      }
    }),
  );
  if (n.evmRpc) {
    try {
      if (BigInt(await rpcCall<string>(n.evmRpc, 'eth_chainId')) !== BigInt(n.evmChainId)) throw new Error('HYDORIA_CHAIN_ID_MISMATCH');
      balances.evm = BigInt(await rpcCall<string>(n.evmRpc, 'eth_getBalance', [address, 'latest'])).toString();
    } catch (e) {
      const m = String((e as Error)?.message ?? e);
      errors.evm = /node role/i.test(m) ? tr('这个 EVM RPC 是验证者节点，不提供余额查询；请在网络配置里换成 follower 节点的 RPC') : m;
    }
  }
  const tokens = !n.evmNetworkId || address !== acc.address ? [] : await networkById(n.evmNetworkId).then((net) => tokenBalances(net, acc.address))
    .then((list) => list.map(({ address, symbol, decimals, balance }) => ({ address, symbol, decimals, balance }))).catch((e) => { errors.tokens = String(e); return []; });
  const maxGas = await gasPolicy(c).then(p => (p.pricePerUnit * MAX_NATIVE_UNITS).toString()).catch(() => undefined);
  return { maxGas, mode, joint, network: n, address, height: head.height, timeMs: head.timeMs, balances, errors, tokens };
}

// ---------------------------------------------------------------------------
// 发起：Native 转账与跨域移动（意图 → 可信确认窗口）
// ---------------------------------------------------------------------------

export interface HydoriaProposal {
  accountIndex: number;
  /** transfer：Native 内转给另一个账户；move：把自己的 HYDO 从 Native 移到 Spot / Perp / EVM */
  op: 'transfer' | 'move';
  to?: string;
  fromDomain?: 'native' | 'spot' | 'perp' | 'evm';
  domain?: 'spot' | 'perp' | 'evm';
  /** HYDO 十进制 */
  amount: string;
  source: RequestSource;
  note?: string;
  /** 不给时用当前选中的网络 */
  networkId?: string;
  /** 操作子账户（主账户签名）或多签账户（发起联合签名） */
  sub?: HydoriaTarget;
}

export async function freshNonce(c: LaneGatewayClientV3, signerAddr: string): Promise<bigint> {
  const r = await c.read('native', nativeSignerNoncesKeyV1(signerAddr));
  const used = r.value ? decodeNativeSignerNoncesV1(r.value) : [];
  const last = used.reduce((m, x) => (x > m ? x : m), 0n);
  return nextNativeNonceV1(last);
}

export function proposeHydoria(p: HydoriaProposal): Promise<{ planId: string; done: Promise<string> }> {
  // 子账户没有私钥，不能发普通 EVM 交易
  if (p.sub !== undefined && (p.fromDomain === 'evm' || p.domain === 'evm')) return Promise.reject(new Error('HYDORIA_BAD_DOMAIN'));
  if (p.fromDomain === 'evm') return evmReturn(p);
  return withPendingSlot(p.source, () => buildPlan(p));
}

/** Check the saved binding and the live chain before using the linked EVM network. */
export async function checkHydoriaEvm(id: string, networkId: string, sender: number, sending = true) {
  const n = await networkFor(id);
  if (!id || !networkId || !n?.evmRpc || n.evmNetworkId !== networkId) throw new Error('HYDORIA_BAD_DOMAIN');
  const net = await networkById(networkId);
  if (net.chainId !== n.evmChainId || net.rpcUrls.length !== 1 || net.rpcUrls[0] !== n.evmRpc ||
      await getChainId(n.evmRpc) !== n.evmChainId) throw new Error('HYDORIA_CHAIN_ID_MISMATCH');
  const acc = (await accounts()).find(a => a.index === sender);
  if (!acc) throw new Error('UNKNOWN_ACCOUNT');
  if (sending) {
    await verifiedDomain(n, AbortSignal.timeout(15000));
    await requireOwner(n, acc.address);
  }
  return { net, acc };
}

async function evmReturn(p: HydoriaProposal) {
  const n = await networkFor(p.networkId);
  if (!n?.evmRpc || !n.evmNetworkId || p.op !== 'move' || p.to || p.domain) throw new Error('HYDORIA_BAD_DOMAIN');
  const { net, acc } = await checkHydoriaEvm(n.id, n.evmNetworkId, p.accountIndex);
  const value = parseUnits(p.amount.trim(), HYDO_DECIMALS);
  const data = coreTransferData(acc.address, value);
  const call = { from: acc.address, to: CORE_TRANSFER, data };
  // Empty addresses also return 0x. The real facility must revert on mismatched msg.value.
  let reverted = false;
  try { await ethCall(net, { ...call, value: 0n }); }
  catch (e) {
    if (!(e instanceof RpcError && e.code === 'RPC_ERROR' && (e.rpcCode === 3 || /revert/i.test(e.message)))) throw e;
    reverted = true;
  }
  if (!reverted || await ethCall(net, { ...call, value }) !== '0x') throw new Error('HYDORIA_BAD_FACILITY');
  return proposeTx({ networkId: net.id, accountIndex: acc.index, to: CORE_TRANSFER, value, data, source: p.source });
}

async function buildPlan(p: HydoriaProposal): Promise<{ planId: string; done: Promise<string> }> {
  const born = walletEpoch();
  const n = await networkFor(p.networkId);
  if (!n) throw new Error('HYDORIA_NO_NETWORK');
  const acc = (await accounts()).find((a) => a.index === Number(p.accountIndex));
  if (!acc) throw new Error('UNKNOWN_ACCOUNT');
  const amount = parseUnits(String(p.amount ?? '').trim(), HYDO_DECIMALS);
  if (amount <= 0n) throw new Error('AMOUNT_ZERO');
  const domain = await verifiedDomain(n);
  const c = client(n);
  const owner = acc.address.toLowerCase();
  const account = subAddress(owner, p.sub) ?? owner;
  const signerAddr = typeof p.sub === 'string' ? account : owner;
  const joint = await isJoint(c, signerAddr, p.sub);
  const subAccount = subLink(account, signerAddr);
  if (p.fromDomain !== undefined && p.fromDomain !== 'native') {
    if (p.op !== 'move' || (p.fromDomain !== 'spot' && p.fromDomain !== 'perp') || p.domain || p.to) throw new Error('HYDORIA_BAD_DOMAIN');
    const [nonce, bal] = await Promise.all([freshNonce(c, signerAddr), c.balance(p.fromDomain, account, n.nativeAsset)]);
    if (bal.amount < amount) throw new Error('INSUFFICIENT_BALANCE');
    const returnMove = { from: p.fromDomain, amount: amount.toString(), asset: n.nativeAsset, evmChainId: n.evmChainId };
    const x = { n, prepared: prepareReturn(returnMove, domain, account, nonce, subAccount), returnMove, source: p.source, balanceBefore: bal.amount.toString() };
    return joint ? startCosign(born, x) : createPlan(born, { ...x, acc, mode: 'submit' });
  }
  let prepared: PreparedNativeIntentV2;
  let balanceBefore: string | undefined;
  try {
    const [rev, nonce, bal, policy] = await Promise.all([
      c.read('native', nativeLedgerRevisionKeyV1(account, 'native')),
      freshNonce(c, signerAddr),
      c.balance('native', account, n.nativeAsset),
      gasPolicy(c),
    ]);
    const preconditions = { gas: { policyRevision: policy.revision, maximumUnits: MAX_NATIVE_UNITS } };
    balanceBefore = bal.amount.toString();
    if (bal.amount < amount) throw new Error('HYDORIA_INSUFFICIENT_FUNDS');
    const ledgerRevision = rev.value ? decodeNativeLedgerRevisionV1(rev.value) : 0n;
    const base = { domain, account, subAccount, nonce, ledgerRevision, preconditions, fundsDomain: 'native' as const };
    if (p.op === 'transfer') {
      if (!isEvmAddress(p.to)) throw new Error('BAD_ADDRESS');
      const recipient = String(p.to).toLowerCase();
      if (recipient === account) throw new Error('HYDORIA_SELF_TRANSFER');
      prepared = prepareNativeLedgerRequestV3({ ...base, nativeAsset: n.nativeAsset, control: { kind: 'ledger_transfer', assetId: n.nativeAsset, recipient, amount } });
    } else if (p.domain === 'spot' || p.domain === 'perp') {
      prepared = prepareNativeLedgerRequestV3({ ...base, control: { kind: 'hydo_domain_transfer', to: p.domain, amount } });
    } else if (p.domain === 'evm') {
      // 默认移到本账户自己的 EVM 地址；也可指定另一个地址
      if (p.to && !isEvmAddress(p.to)) throw new Error('BAD_ADDRESS');
      const destination = (p.to || account).toLowerCase();
      prepared = prepareNativeLedgerRequestV3({ ...base, control: { kind: 'hydo_domain_transfer', to: 'evm', destination, amount } });
    } else throw new Error('HYDORIA_BAD_DOMAIN');
  } catch (e) {
    throw e instanceof LaneGatewayErrorV3 || /fetch/i.test(String((e as Error)?.message)) ? gatewayError(e) : e;
  }

  if (joint) return startCosign(born, { n, prepared, source: p.source, note: p.note, balanceBefore });
  return createPlan(born, { n, acc, prepared, source: p.source, note: p.note, mode: 'submit', balanceBefore });
}

// ---------------------------------------------------------------------------
// 账户管理：子账户与代理
// ---------------------------------------------------------------------------

/** 代理槽位关闭后要等 3 天才能再用（节点 AGENT_RETENTION_MS_V1）；多留 10 分钟避开链上时间误差。 */
const SLOT_REST_MS = 3n * 86_400_000n + 600_000n;

export interface HydoriaSub { index: number; name: string; address: string }
export interface HydoriaAgent { slot: number; name: string; address: string | null; approvedMs: number; expiresMs: number; state: 'live' | 'expired' | 'revoked' }

export async function ownerContext(accountIndex: unknown, networkId?: string) {
  const n = await networkFor(networkId);
  if (!n) throw new Error('HYDORIA_NO_NETWORK');
  const acc = (await accounts()).find((a) => a.index === Number(accountIndex));
  if (!acc) throw new Error('UNKNOWN_ACCOUNT');
  return { n, acc, c: client(n), domain: await verifiedDomain(n) };
}

export async function accountView(c: LaneGatewayClientV3, address: string) {
  const { value } = await c.read('native', nativeAccountViewKeyV1(address)).catch((e) => { throw gatewayError(e); });
  if (!value) throw new Error('HYDORIA_ACCOUNT_VIEW');
  return decodeNativeAccountViewV1(value);
}

/** 主账户在链上开立的子账户。 */
export async function subAccounts(accountIndex: unknown, networkId?: string): Promise<HydoriaSub[]> {
  const { acc, c } = await ownerContext(accountIndex, networkId);
  const master = acc.address.toLowerCase();
  const view = await accountView(c, master);
  return Promise.all(view.subAccounts.map(async (index) => {
    const address = subAccountAddressV1(master, index);
    const { sub } = await accountView(c, address);
    if (sub?.master !== master || sub.index !== index) throw new Error('HYDORIA_ACCOUNT_VIEW');
    return { index, name: sub.name, address };
  }));
}

/** 账户（或它的子账户）的代理，以及下一个可用槽位。 */
export async function agents(accountIndex: unknown, networkId?: string, sub?: unknown): Promise<{ agents: HydoriaAgent[]; freeSlot: number | null }> {
  const { n, acc, c } = await ownerContext(accountIndex, networkId);
  const account = subAddress(acc.address, sub) ?? acc.address.toLowerCase();
  const [view, rules, head] = await Promise.all([accountView(c, account), c.read('native', NATIVE_INTENT_RULES_KEY_V2), c.head()]).catch((e) => { throw gatewayError(e); });
  if (!rules.value) throw new Error('HYDORIA_ACCOUNT_VIEW');
  const max = decodeNativeIntentRulesV2(rules.value).maximumAgents;
  const now = BigInt(head.timeMs);
  const found: HydoriaAgent[] = [];
  let freeSlot: number | null = null;
  const waiting = (await pendingOps(n.id, account)).flatMap((o) => o.kind === 'approve-agent' ? [o.slot] : []);
  // agents 计数包含已关闭的槽位，读满这个数就不必再读
  for (let from = 0; from < max && (found.length < view.agents || freeSlot === null); from += 8) {
    const slots = Array.from({ length: Math.min(8, max - from) }, (_, i) => from + i);
    const rows = await Promise.all(slots.map((slot) => c.read('native', nativeAgentSlotKeyV1(account, slot)))).catch((e) => { throw gatewayError(e); });
    rows.forEach(({ value }, i) => {
      const slot = slots[i]!;
      const row = value ? decodeNativeAgentSlotV1(value) : null;
      if (!row || row.account !== account || row.slot !== slot) throw new Error('HYDORIA_ACCOUNT_VIEW');
      const a = row.agent;
      if (!a) {
        if (!waiting.includes(slot)) freeSlot ??= slot;
        return;
      }
      const closed = a.revokedMs || a.expiresMs;
      const live = nativeAgentLiveV1(a, now);
      if (!live && !waiting.includes(slot) && now >= closed + SLOT_REST_MS) freeSlot ??= slot;
      found.push({ slot, name: a.name, address: schemeKeyAddressV1(a.key), approvedMs: Number(a.approvedMs), expiresMs: Number(a.expiresMs), state: live ? 'live' : a.revokedMs ? 'revoked' : 'expired' });
    });
  }
  return { agents: found, freeSlot };
}

export type HydoriaManage =
  | { kind: 'set-sub-account'; index?: number; name: string }
  | { kind: 'approve-agent'; slot: number; name: string; key: string; expiresMs: string; possession: string }
  | { kind: 'revoke-agent'; slot: number }
  | { kind: 'revoke-all-agents' };

/** 账户管理操作 → 可信确认窗口。由完整钱包页面（lib/messages.ts）或 AI 工具（tools.ts）发起。 */
export function proposeManage(x: { accountIndex: number; networkId?: string; sub?: unknown; op: HydoriaManage; source?: RequestSource; note?: string }): Promise<{ planId: string; done: Promise<string> }> {
  const born = walletEpoch();
  const source: RequestSource = x.source ?? { kind: 'wallet-ui', origin: 'extension' };
  return withPendingSlot(source, async () => {
    const { n, acc, c, domain } = await ownerContext(x.accountIndex, x.networkId);
    const owner = acc.address.toLowerCase();
    const account = subAddress(owner, x.sub) ?? owner;
    const signerAddr = typeof x.sub === 'string' ? account : owner;
    const joint = await isJoint(c, signerAddr, x.sub);
    const op = x.op;
    let control: Parameters<typeof prepareNativeAccountControlV1>[1];
    if (op.kind === 'set-sub-account') {
      const used = (await accountView(c, signerAddr)).subAccounts;
      const waiting = (await pendingOps(n.id, account)).flatMap((o) => o.kind === 'set-sub-account' ? [o.index] : []);
      const index = op.index ?? Array.from({ length: MAX_SUBS }, (_, i) => i).find((i) => !used.includes(i) && !waiting.includes(i));
      if (index === undefined) throw new Error('HYDORIA_SUBS_FULL');
      if (op.index !== undefined && !used.includes(op.index)) throw new Error('HYDORIA_BAD_SUB');
      control = { kind: 'set_sub_account', index, name: checkName(op.name) };
    } else if (op.kind === 'approve-agent') {
      control = { kind: 'approve_agent', approval: { slot: op.slot, name: checkName(op.name), key: { scheme: 'secp256k1', key: op.key }, expiresMs: BigInt(op.expiresMs) }, possession: op.possession };
    } else if (op.kind === 'revoke-agent') control = { kind: 'revoke_agent', slot: op.slot };
    else if (op.kind === 'revoke-all-agents') control = { kind: 'revoke_all_agents' };
    else throw new Error('HYDORIA_UNSUPPORTED_INTENT');
    const [nonce, bal, policy] = await Promise.all([freshNonce(c, signerAddr), c.balance('native', account, n.nativeAsset), gasPolicy(c)]).catch((e) => { throw gatewayError(e); });
    const prepared = prepareNativeAccountControlV1({ domain, account, subAccount: subLink(account, signerAddr), nonce,
      preconditions: { gas: { policyRevision: policy.revision, maximumUnits: MAX_NATIVE_UNITS } } }, control);
    const y = { n, prepared, source, note: x.note, balanceBefore: bal.amount.toString() };
    return joint ? startCosign(born, y) : createPlan(born, { ...y, acc, mode: 'submit' });
  });
}

/** 确认窗口和待签列表都按操作账户（可能是子账户）及槽位读取撤销对象。 */
export async function revocationTarget(n: HydoriaNetwork, account: string, slot: number) {
  const { value } = await client(n).read('native', nativeAgentSlotKeyV1(account, slot)).catch((e) => { throw gatewayError(e); });
  const row = value && decodeNativeAgentSlotV1(value);
  if (!row || row.account !== account || row.slot !== slot || !row.agent) throw new Error('HYDORIA_ACCOUNT_VIEW');
  return { name: row.agent.name, address: schemeKeyAddressV1(row.agent.key) };
}

/** 链上名称最长 32 字节 UTF-8。 */
function checkName(name: unknown): string {
  const s = String(name ?? '').trim();
  if (!s || new TextEncoder().encode(s).length > 32 || /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/.test(s)) throw new Error('HYDORIA_BAD_NAME');
  return s;
}

/**
 * 由已准备好的意图生成确认计划。独立核对：钱包自己的 EIP-712 实现算出的摘要必须等于 SDK 的 signingDigest；
 * 解码结果必须是白名单内的操作、账户与签名者一致。
 */
export async function createPlan(born: number, x: { returnMove?: ReturnMove; n: HydoriaNetwork; acc: { index: number; address: string }; prepared: PreparedNativeIntentV2; source: RequestSource; note?: string; mode: 'submit' | 'sign' | 'cosign'; balanceBefore?: string }): Promise<{ planId: string; done: Promise<string> }> {
  checkWallet(born);
  const { n, acc, prepared, balanceBefore } = x;
  const owner = acc.address.toLowerCase();
  const { account } = prepared;
  const cosign = x.mode === 'cosign';
  if (cosign) checkMember(await accountView(client(n), prepared.signer), owner);
  else await requireOwner(n, owner, account === owner ? undefined : account);
  const decoded = decodeIntent(prepared.canonicalIntent, x.returnMove);
  const gasPrice = await checkBudget(n, decoded, balanceBefore);
  if (decoded.account !== account || decoded.signer !== (cosign ? prepared.signer : owner) || decoded.requestId !== prepared.requestId) throw new Error('HYDORIA_DIGEST_MISMATCH');
  if (decoded.chainDomain !== n.chainDomain) throw new Error('HYDORIA_PIN_MISMATCH');
  // 改名和开立在链上是同一种操作，确认窗口要分清
  let subName: string | undefined;
  if (decoded.op.kind === 'set-sub-account') {
    const { index } = decoded.op;
    if ((await accountView(client(n), account)).subAccounts.includes(index)) subName = (await accountView(client(n), subAccountAddressV1(account, index))).sub?.name;
  }
  const revokedAgent = decoded.op.kind === 'revoke-agent' ? await revocationTarget(n, account, decoded.op.slot) : undefined;
  return stage(born, { ...x, subName, revokedAgent, gasPrice, typed: JSON.stringify(nativeIntentTypedDataV2(prepared)), canonicalIntent: prepared.canonicalIntent, requestId: prepared.requestId, signingDigest: prepared.signingDigest });
}

/** 新成员同意加入多签：签 AcceptPolicy，签名存入待签请求。 */
export async function createPolicyPlan(born: number, x: { n: HydoriaNetwork; acc: { index: number; address: string }; policy: MultisigPolicy; source: RequestSource }) {
  const { signingDigest, typedData } = policyAcceptance(x.n, x.policy);
  return stage(born, { ...x, mode: 'cosign', typed: JSON.stringify(typedData), canonicalIntent: '', requestId: signingDigest, signingDigest });
}

export const policyAcceptance = (n: Pick<HydoriaNetwork, 'evmChainId' | 'chainDomain'>, p: MultisigPolicy) =>
  preparePolicyAcceptanceV2({ domain: { evmChainId: BigInt(n.evmChainId), chainDomain: n.chainDomain }, account: p.account, nonce: BigInt(p.nonce) }, BigInt(p.revision), { threshold: p.threshold, members: p.members });

async function stage(born: number, x: { n: HydoriaNetwork; acc: { index: number; address: string }; source: RequestSource; note?: string; mode: 'submit' | 'sign' | 'cosign'; typed: string; canonicalIntent: string; requestId: string; signingDigest: string; policy?: MultisigPolicy; subName?: string; revokedAgent?: HydoriaPlan['hydoria']['revokedAgent']; returnMove?: ReturnMove; gasPrice?: string; balanceBefore?: string }): Promise<{ planId: string; done: Promise<string> }> {
  const { n, acc, typed } = x;
  const core = await loadCore();
  const info = JSON.parse(core.eip712_info(typed));
  if (String(info.signingHash).replace(/^0x/, '') !== x.signingDigest) throw new Error('HYDORIA_DIGEST_MISMATCH');

  const planId = crypto.randomUUID();
  const expiresAt = nowSec() + PLAN_TTL_SEC;
  const payload = utf8ToHex(typed);
  const digest = core.evm_message_plan_digest(
    JSON.stringify({ planId, revision: 1, chainId: n.evmChainId, accountIndex: acc.index, kind: 'typedDataV4', payload, expiresAt, policyVersion: POLICY_VERSION }),
  ) as Hex;
  const plan: HydoriaPlan = {
    kind: 'hydoria-native',
    planId,
    revision: 1,
    networkId: n.id,
    chainId: n.evmChainId,
    accountIndex: acc.index,
    from: acc.address,
    expiresAt,
    policyVersion: POLICY_VERSION,
    digest,
    requestedBy: x.source,
    note: x.note?.slice(0, 1000),
    createdAt: Date.now(),
    status: 'awaiting',
    messageKind: 'typedDataV4',
    payload,
    hydoria: {
      networkId: n.id,
      gasPrice: x.gasPrice,
      returnMove: x.returnMove,
      policy: x.policy,
      subName: x.subName,
      revokedAgent: x.revokedAgent,
      networkName: n.name,
      gateway: n.gateway,
      canonicalIntent: x.canonicalIntent,
      requestId: x.requestId,
      signingDigest: x.signingDigest,
      evmChainId: n.evmChainId,
      chainDomain: n.chainDomain,
      balanceBefore: x.balanceBefore,
      mode: x.mode,
    },
  };
  await stagePlan(plan, born);
  await audit(sourceKey(x.source), 'hydoriaPropose', `${planId} ${x.mode} ${summarize(plan)}`);
  return { planId, done: (await openConfirm(plan, born)).done };
}

/**
 * DApp 交来的原生意图（NUI6 十六进制）：钱包解码并在确认窗口显示完整内容。
 * mode=sign 只签名并返回已签帧，由网站自己提交；mode=submit 由钱包提交并跟踪。
 */
export function proposeDappIntent(x: { canonicalIntent: unknown; allowed: string[]; origin: string; grantId?: string; connectedAt: number; mode: 'sign' | 'submit' }): Promise<{ planId: string; done: Promise<string> }> {
  const born = walletEpoch();
  const source: RequestSource = { kind: 'dapp', origin: x.origin, grantId: x.grantId, connectedAt: x.connectedAt };
  return withPendingSlot(source, async () => {
    const hex = String(x.canonicalIntent ?? '').toLowerCase().replace(/^0x/, '');
    if (!/^([0-9a-f]{2})+$/.test(hex) || hex.length > MAX_INTENT_HEX) throw new Error('HYDORIA_UNSUPPORTED_INTENT');
    const d = decodeIntent(hex);
    // 网站不能发起账户管理
    if (!isFundsOp(d.op)) throw new Error('HYDORIA_UNSUPPORTED_INTENT');
    const n = (await networks()).find((k) => k.chainDomain === d.chainDomain);
    if (!n) throw new Error('HYDORIA_UNKNOWN_NETWORK');
    if (!x.allowed.some((a) => a.toLowerCase() === d.account) || d.signer !== d.account) throw new Error('UNAUTHORIZED_ACCOUNT');
    const acc = (await accounts()).find((a) => a.address.toLowerCase() === d.account);
    if (!acc) throw new Error('UNAUTHORIZED_ACCOUNT');
    const domain = await verifiedDomain(n);
    if (d.op.kind === 'ledger-transfer' && d.op.asset !== n.nativeAsset) throw new Error('HYDORIA_UNSUPPORTED_INTENT');
    const prepared = preparedFrom(d, hex, domain);
    let balanceBefore: string | undefined;
    try {
      balanceBefore = (await client(n).balance('native', d.account, n.nativeAsset)).amount.toString();
    } catch {
      balanceBefore = undefined;
    }
    return createPlan(born, { n, acc, prepared, source, mode: x.mode, balanceBefore });
  });
}

/** 由收到的意图原文重建待签材料（请求 ID、摘要）。 */
export function preparedFrom(d: ReturnType<typeof decodeIntent>, canonicalIntent: string, domain: SigningDomainV1): PreparedNativeIntentV2 {
  const h = { account: d.account, signer: d.signer, nonce: BigInt(d.nonce), module: d.module, action: d.action };
  return { canonicalIntent, requestId: d.requestId, signingDigest: bytesToHex(actionDigestV1(domain, { ...h, payload: hexToBytes(canonicalIntent) })), domain, ...h };
}

export const MAX_INTENT_HEX = 2 * 4096;
export const bytesToHex = (b: Uint8Array) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');

/** 网站可读取的网络信息（链身份与网关，都是公开信息）。 */
export async function dappNetworkInfo() {
  const n = await selected();
  if (!n) return null;
  return { name: n.name, kind: n.kind, gateway: n.gateway, evmChainId: n.evmChainId, chainDomain: n.chainDomain, protocolDomain: n.protocolDomain, nativeAsset: n.nativeAsset };
}

export function summarize(p: HydoriaPlan): string {
  if (p.hydoria.policy) return policyText(p.hydoria.policy);
  return operationText(decodeIntent(p.hydoria.canonicalIntent, p.hydoria.returnMove).op);
}

export const policyText = (p: MultisigPolicy) => tr('同意成为 {account} 的多签成员', { account: p.account });

export function operationText(op: import('../lib/hydoria').HydoriaOp) {
  if (op.kind === 'set-sub-account') return tr('子账户 {index} 命名为“{name}”', { index: op.index, name: op.name });
  if (op.kind === 'approve-agent') return tr('授权代理“{name}”（槽位 {slot}）', { name: op.name, slot: op.slot });
  if (op.kind === 'revoke-agent') return tr('撤销代理（槽位 {slot}）', { slot: op.slot });
  if (op.kind === 'revoke-all-agents') return tr('撤销全部代理');
  if (op.kind === 'set-multisig') return tr('设为 {m}/{n} 多签', { m: op.threshold, n: op.members.length });
  const amt = `${formatUnits(BigInt(op.amount), HYDO_DECIMALS)} HYDO`;
  if (op.kind === 'ledger-transfer') return tr('转账 {amt} → {recipient}', { amt, recipient: op.recipient });
  if (op.kind === 'return') return `${amt} ${DOMAIN_LABEL[op.from]} → Native`;
  return `${amt} Native → ${DOMAIN_LABEL[op.to]}${op.to === 'evm' ? ` ${op.destination}` : ''}`;
}

// ---------------------------------------------------------------------------
// 批准：签名 → 组装 NUP7 → 提交 → 跟踪状态
// ---------------------------------------------------------------------------

export const hexToBytes = (h: string) => new Uint8Array((h.replace(/^0x/, '').match(/../g) ?? []).map((x) => parseInt(x, 16)));

export async function approveHydoria(p: HydoriaPlan, proofJson: unknown): Promise<{ actionId: string; result?: string }> {
  const network = await networkFor(p.hydoria.networkId);
  if (!network || network.gateway !== p.hydoria.gateway || network.chainDomain !== p.hydoria.chainDomain || network.evmChainId !== p.hydoria.evmChainId) throw new Error('HYDORIA_PIN_MISMATCH');
  await verifiedDomain(network);
  if (p.hydoria.policy) {
    if (policyAcceptance(network, p.hydoria.policy).signingDigest !== p.hydoria.signingDigest) throw new Error('HYDORIA_DIGEST_MISMATCH');
    return cosignPlan(p, proofJson);
  }
  const move = p.hydoria.returnMove;
  const d = decodeIntent(p.hydoria.canonicalIntent, move);
  const cosign = p.hydoria.mode === 'cosign';
  if (cosign) checkMember(await accountView(client(network), d.signer), p.from.toLowerCase());
  else if (d.signer !== p.from.toLowerCase()) throw new Error('HYDORIA_DIGEST_MISMATCH');
  else await requireOwner(network, d.signer, d.sub ? d.account : undefined);
  if (move && (move.asset !== network.nativeAsset || move.evmChainId !== network.evmChainId || p.hydoria.mode === 'sign')) throw new Error('HYDORIA_PIN_MISMATCH');
  if (!move) {
    const balance = await client(network).balance('native', d.account, network.nativeAsset);
    if (await checkBudget(network, d, balance.amount.toString()) !== p.hydoria.gasPrice) throw new Error('HYDORIA_GAS_POLICY');
  }
  if (cosign) return cosignPlan(p, proofJson);
  const r = await signTyped(p, proofJson);
  const prepared = preparedFrom(d, p.hydoria.canonicalIntent, { evmChainId: BigInt(p.hydoria.evmChainId), chainDomain: p.hydoria.chainDomain });
  if (prepared.signingDigest !== p.hydoria.signingDigest) throw new Error('HYDORIA_DIGEST_MISMATCH');
  // SDK 从签名恢复公钥并转成低 s；组装时再次核对签名者 = 意图头里的签名者
  const proof = walletProofFromSignatureV1(hexToBytes(p.hydoria.signingDigest), r.signature);
  const action = signedAction(network, d, prepared, move, { kind: 'key', proof }, p.planId);
  if (p.hydoria.mode === 'sign') {
    await finishPlan(p, 'approved');
    await audit(sourceKey(p.requestedBy), 'hydoriaSign', `${p.planId} ${action.actionId}`).catch(() => {});
    return { actionId: action.actionId, result: JSON.stringify({ requestId: d.requestId, actionId: action.actionId, signature: r.signature, canonicalFrame: action.frame }) };
  }
  // 提交前先持久化已签帧：回复丢失后可以原样重发
  await saveAction(action, false, p);
  void trackAction(action, true).catch(() => {});
  return { actionId: action.actionId };
}

async function signTyped(p: HydoriaPlan, proofJson: unknown) {
  const approval = { planId: p.planId, planRevision: p.revision, planDigest: p.digest, chainId: p.chainId, maxFeeWei: '0', expiresAt: p.expiresAt, proof: proofJson };
  const plan = { planId: p.planId, revision: p.revision, chainId: p.chainId, accountIndex: p.accountIndex, expiresAt: p.expiresAt, policyVersion: p.policyVersion, kind: 'typedDataV4', payload: p.payload };
  const r = await signer<{ signature: string; authRecord: string }>({ op: 'signMessage', plan, approval, now: nowSec() });
  if (r.authRecord) await kvSet(KV.authenticator, r.authRecord);
  return r;
}

/** 多签成员签名：只把签名存入待签请求，不提交。 */
async function cosignPlan(p: HydoriaPlan, proofJson: unknown): Promise<{ actionId: string }> {
  const r = await signTyped(p, proofJson);
  const proof = bytesToHex(encodeKeyProofV1(walletProofFromSignatureV1(hexToBytes(p.hydoria.signingDigest), r.signature)));
  await finishPlan(p, 'approved', { key: KV.hydoriaCosigns, apply: (rows) => {
    const { signingDigest: id, networkId, chainDomain, policy, canonicalIntent: intent, returnMove: move } = p.hydoria;
    const all = (rows as CosignRequest[] | undefined) ?? [];
    const row = all.find((x) => x.id === id);
    if (row) {
      if (!row.proofs.includes(proof)) row.proofs.push(proof);
      return all;
    }
    if (policy) throw new Error('HYDORIA_COSIGN_GONE');
    // 发起人的第一个签名：建立请求。更改成员的请求取代它用掉的那份同意（两者序号相同）
    const d = decodeIntent(intent, move);
    return [{ id, networkId, chainDomain, account: d.account, intent, move: move && { from: move.from, amount: move.amount }, proofs: [proof] },
      ...all.filter((x) => !(x.networkId === networkId && x.account === d.account && x.policy?.nonce === d.nonce))];
  } });
  chrome.runtime.sendMessage({ type: 'event', event: 'hydoria' }).catch(() => {});
  return { actionId: p.hydoria.requestId };
}

export function signedAction(network: HydoriaNetwork, d: ReturnType<typeof decodeIntent>, prepared: PreparedNativeIntentV2, move: ReturnMove | undefined, proof: NativeProofV1, planId: string): HydoriaAction {
  const owner = move && prepareReturn(move, prepared.domain, d.account, BigInt(d.nonce), d.sub);
  let frame: string;
  if (proof.kind === 'multisig' && d.sub) frame = assembleJointFrame(owner ?? prepared, proof.proofs);
  else if (owner) frame = (move.from === 'spot' ? assembleSpotOwnerFrameV1 : assemblePerpLanePolicyV2)(owner, proof).canonicalTransaction;
  else frame = assembleSignedNativeIntentV2(prepared, proof).canonicalFrame;
  return {
    planId,
    requestId: d.requestId,
    lane: move?.from,
    chainDomain: network.chainDomain,
    actionId: laneActionIdV3(hexToBytes(frame)),
    networkId: network.id,
    account: d.account,
    frame,
    operation: d.op,
    summary: operationText(d.op),
    state: 'pending',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/** 保存已签请求并提交（联合签名凑齐后使用，不再需要签名）。 */
export async function submitAction(action: HydoriaAction) {
  await saveAction(action);
  void trackAction(action, true).catch(() => {});
}

export async function actions(): Promise<HydoriaAction[]> {
  return (await kvGet<HydoriaAction[]>(KV.hydoriaActions)) ?? [];
}

export async function saveAction(a: HydoriaAction, existingOnly = false, plan?: HydoriaPlan, born = walletEpoch()) {
  const merge = (cur?: HydoriaAction[]) => {
    if (existingOnly && !cur?.some(x => x.actionId === a.actionId && !TERMINAL.has(x.state))) return undefined;
    const list = [a, ...(cur ?? []).filter((x) => x.actionId !== a.actionId)];
    // 历史上限只淘汰终态记录，待恢复的已签帧不能被截掉。
    let completed = 0;
    return list.filter((x) => !TERMINAL.has(x.state) || completed++ < 200)
      .map(x => TERMINAL.has(x.state) ? { ...x, frame: '' } : x);
  };
  if (plan) await finishPlan(plan, 'approved', { key: KV.hydoriaActions, apply: rows => merge(rows as HydoriaAction[] | undefined) });
  else if (!await update<HydoriaAction[] | undefined>(STORES.kv, KV.hydoriaActions, merge, born)) return;
  chrome.runtime.sendMessage({ type: 'event', event: 'hydoria', actionId: a.actionId }).catch(() => {});
}

export async function hydoriaHistory(networkId?: string): Promise<HydoriaAction[]> {
  const n = await networkFor(networkId);
  return (await actions()).filter(a => !n || (a.networkId === n.id && (!a.chainDomain || a.chainDomain === n.chainDomain)))
    .map(({ frame: _f, ...rest }) => ({
      ...rest, frame: '',
      summary: rest.operation ? operationText(rest.operation) : rest.summary,
      error: rest.refusalCode ? REFUSAL_TEXT[rest.refusalCode] ?? rest.refusalCode : rest.error,
    }));
}

export async function actionByPlan(planId: string): Promise<HydoriaAction | undefined> {
  return (await actions()).find((a) => a.planId === planId);
}

const TERMINAL = new Set(['executed', 'expired', 'refused']);

// 短定时器用于及时刷新，持久化的下次检查时间由统一闹钟兜底。
const tracking = new Set<string>();

async function trackAction(a: HydoriaAction, submit: boolean, born = walletEpoch()) {
  const key = born + ':' + a.actionId;
  if (tracking.has(key) || TERMINAL.has(a.state)) return;
  tracking.add(key);
  try {
    const n = (await networks()).find(x => x.id === a.networkId);
    checkWallet(born);
    if (!n || (a.chainDomain && a.chainDomain !== n.chainDomain)) return;
    const c = client(n);
    // 每轮在下次闹钟前释放占用。提交超时的结果未知，下轮先查状态。
    const signal = AbortSignal.any([walletSignal(born), AbortSignal.timeout(25_000)]);
    try {
      if (!submit) {
        try {
          const s = await c.status(a.actionId, signal);
          Object.assign(a, { state: s.state, rejected: s.rejected, height: s.height, error: undefined });
        } catch (e) {
          if (!(e instanceof LaneGatewayErrorV3 && e.code === 'unknown_action')) throw e;
          submit = true;
        }
      }
      if (submit) {
        checkWallet(born);
        await verifiedDomain(n, signal);
        checkWallet(born);
        const r = await c.submit(a.lane ?? 'native', hexToBytes(a.frame), signal, true);
        Object.assign(a, { state: r.status.state, rejected: r.status.rejected, height: r.status.height, error: undefined });
      }
    } catch (e) {
      if (submit && e instanceof LaneGatewayErrorV3 && e.code === 'duplicate') {
        if (e.status) Object.assign(a, { state: e.status.state, rejected: e.status.rejected, height: e.status.height, error: undefined });
      } else if (submit && e instanceof LaneGatewayErrorV3 && !e.retryable) {
        Object.assign(a, { state: 'refused', refusalCode: e.code, error: REFUSAL_TEXT[e.code] ?? e.code });
      } else {
        a.error = gatewayError(e).message;
      }
    }
    checkWallet(born);
    a.updatedAt = Date.now();
    if (TERMINAL.has(a.state)) {
      delete a.nextCheckAt;
      delete a.retryCount;
    } else {
      a.retryCount = (a.retryCount ?? 0) + 1;
      a.nextCheckAt = a.updatedAt + Math.min(1000 * 2 ** Math.min(a.retryCount - 1, 4), 15000);
    }
    await saveAction(a, true, undefined, born);
    if (a.nextCheckAt && (a.retryCount ?? 0) <= 5) {
      setTimeout(() => {
        if (born === walletEpoch()) void resumeHydoria(a.actionId).catch(() => {});
      }, Math.max(0, a.nextCheckAt - Date.now()));
    }
  } finally {
    tracking.delete(key);
  }
}

export async function resumeHydoria(only?: string) {
  const born = walletEpoch();
  const due = (await actions()).filter(a => (!only || only === a.actionId) && !TERMINAL.has(a.state) && (a.nextCheckAt ?? 0) <= Date.now());
  await Promise.allSettled(due.map(a => trackAction(a, false, born)));
}

export { formatUnits as formatHydo };
