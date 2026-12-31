// Hydoria 公链接入：网络配置、待签意图的独立解码（后台与确认窗口共用）。
// 编码、EIP-712 待签数据与 NUP7 组装用内置的 Hydoria SDK（vendor/hydoria-sdk，原样复制，不修改）。
import { encodeKeyProofV1, type KeyProofV1, PROTOCOL_ADDRESSES, encodeApproveAgentV1, encodeSetSubAccountV1, isProtocolAddress, schemeKeyAddressV1, subAccountAddressV1, prepareSpotOwnerFrameV1, preparePerpLanePolicyV2, PERP_POLICY_AGENT, type SigningDomainV1, canonicalMultisigV1, decodeKeyProofV1, encodeMultisigV1, inspectNativeIntentV2, type InspectedNativeIntentV2 } from '../vendor/hydoria-sdk/index.js';
import { lazyTr, trKey } from '@/lib/i18n';

/** HYDO 精度（crates/protocol/hydoria.rs：HYDO_DECIMALS = 18）。 */
export const HYDO_DECIMALS = 18;

// Hydoria crates/protocol/hydo_transfer.rs, payable sendToCore(address,uint128).
export const CORE_TRANSFER = PROTOCOL_ADDRESSES.hydoCoreTransfer;
export function coreTransferData(address: string, amount: bigint): `0x${string}` {
  if (!/^0x[0-9a-f]{40}$/i.test(address) || amount <= 0n || amount >= 1n << 128n) throw new Error('HYDORIA_BAD_DOMAIN');
  return `0x132bd1ac${address.slice(2).toLowerCase().padStart(64, '0')}${amount.toString(16).padStart(64, '0')}`;
}
export function isCoreReturn(from: string, tx: { to?: string | null; data: string; value: string | bigint }) {
  const value = BigInt(tx.value);
  return tx.to?.toLowerCase() === CORE_TRANSFER && value > 0n && value < (1n << 128n) &&
    tx.data.toLowerCase() === coreTransferData(from, value);
}

/** 单个原生意图的上限（与 SDK MAX_LANE_ACTION_BYTES_V3 同量级；钱包只构造很小的转账意图）。 */
export const MAX_INTENT_BYTES = 4096;

/**
 * 一个 Hydoria 网络。chainDomain / protocolDomain / nativeAsset 是“链身份钉”：来自官方发布的网络配置，
 * 钱包每次连接网关都核对网关返回的值与钉一致，不一致即拒绝（防止被引到另一条链签名）。
 */
export interface HydoriaNetwork {
  id: string;
  name: string;
  kind: 'mainnet' | 'testnet' | 'local';
  /** 网关地址（/v3 接口所在的 origin） */
  gateway: string;
  /** 以太坊 JSON-RPC（EVM 域），可选 */
  evmRpc?: string;
  evmExplorer?: string;
  evmChainId: number;
  chainDomain: string;
  protocolDomain: string;
  nativeAsset: string;
  /** 由此网络自动添加的 EVM 网络 id（eip155:<chainId>） */
  evmNetworkId?: string;
}

export type HydoriaDomain = 'native' | 'spot' | 'perp' | 'evm';
export const DOMAIN_LABEL: Record<HydoriaDomain, string> = lazyTr({ native: trKey('Native（链上账本）'), spot: trKey('Spot（现货）'), perp: trKey('Perp（合约）'), evm: trKey('EVM') });
/** 资产行备注里用的短名 */
export const DOMAIN_SHORT: Record<HydoriaDomain, string> = { native: 'Native', spot: 'Spot', perp: 'Perp', evm: 'EVM' };

/** 合计各资金域余额；没读到的域（null）按 0 计。 */
export function sumDomains(balances: Partial<Record<HydoriaDomain, string | null>>): bigint {
  return Object.values(balances).reduce((sum, v) => sum + BigInt(v ?? 0), 0n);
}

const HEX32 = /^[0-9a-f]{64}$/;

function httpOrigin(u: unknown, name: string): string {
  if (typeof u !== 'string') throw new Error(`HYDORIA_CONFIG:${name}`);
  let url: URL;
  try {
    url = new URL(u.trim());
  } catch {
    throw new Error(`HYDORIA_CONFIG:${name}`);
  }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && local)) || url.username || url.password) throw new Error(`HYDORIA_CONFIG:${name}`);
  return url.origin + (url.pathname === '/' ? '' : url.pathname.replace(/\/$/, ''));
}

/**
 * 解析网络配置。接受两种写法：
 *  1. 钱包自己的格式（与 HydoriaNetwork 字段同名）；
 *  2. Hydoria Portal 的 portal-config 网络项：{ id, name, kind, chain: { chainDomain, protocolDomain, nativeAsset, gateways:[...], evm:{ chainId, rpc, explorer } } }
 *     （Portal 的 gateways 是站内代理路径，钱包需要可直连的网关地址，可另传 gateway 覆盖）。
 */
export function parseHydoriaNetwork(input: unknown, override: { gateway?: string } = {}): HydoriaNetwork {
  if (!input || typeof input !== 'object') throw new Error('HYDORIA_CONFIG:format');
  const o = input as Record<string, any>;
  const chain = o.chain && typeof o.chain === 'object' ? o.chain : o;
  const evm = chain.evm && typeof chain.evm === 'object' ? chain.evm : {};
  const pin = (k: string) => {
    const v = String(chain[k] ?? '').toLowerCase().replace(/^0x/, '');
    if (!HEX32.test(v) || /^0+$/.test(v)) throw new Error(`HYDORIA_CONFIG:${k}`);
    return v;
  };
  const gwRaw = override.gateway ?? o.gateway ?? (Array.isArray(chain.gateways) ? chain.gateways.find((g: unknown) => typeof g === 'string' && /^https?:\/\//.test(g)) : undefined);
  const evmChainId = Number(o.evmChainId ?? evm.chainId);
  if (!Number.isSafeInteger(evmChainId) || evmChainId < 1) throw new Error('HYDORIA_CONFIG:evmChainId');
  const name = String(o.name ?? '').trim().slice(0, 40) || `Hydoria ${evmChainId}`;
  const kind = o.kind === 'mainnet' ? 'mainnet' : o.kind === 'local' ? 'local' : 'testnet';
  const rpc = o.evmRpc ?? evm.rpc;
  const explorer = o.evmExplorer ?? evm.explorer;
  return {
    id: `hydoria:${evmChainId}`,
    name,
    kind,
    gateway: httpOrigin(gwRaw, 'gateway'),
    evmRpc: rpc ? httpOrigin(rpc, 'evmRpc') : undefined,
    evmExplorer: explorer ? httpOrigin(explorer, 'evmExplorer') : undefined,
    evmChainId,
    chainDomain: pin('chainDomain'),
    protocolDomain: pin('protocolDomain'),
    nativeAsset: pin('nativeAsset'),
  };
}

/** 钱包能识别并显示的原生操作。识别不了的一律不签。 */
export interface ReturnMove { from: 'spot' | 'perp'; amount: string; asset: string; evmChainId: number }

export const MAX_SUBS = 32;

/** 子账户链接：signer 是主账户，account 是它按序号推导出的子账户。同一账户返回 undefined，两者无关则抛错。 */
export function subLink(account: string, signer: string): { master: string; index: number } | undefined {
  if (account === signer) return undefined;
  for (let index = 0; index < MAX_SUBS; index++) if (subAccountAddressV1(signer, index) === account) return { master: signer, index };
  throw new Error('HYDORIA_UNSUPPORTED_INTENT');
}

/**
 * 多签主账户替子账户签名的帧。SDK 的组装函数只允许多签为自己签名，链上则认主账户的多签（intent_auth.rs verify_signer_v1），
 * 所以这里按同一格式拼：NUP7 ‖ 意图长度 ‖ 意图 ‖ 2 ‖ 签名数 ‖ 成员签名；Spot、Perp 帧再加 30 字节头和结尾的 0。
 * 签名须事先用 verifyMultisigProofsV1 核对过。格式与 SDK 逐字节一致，由单元测试保证。
 */
export function assembleJointFrame(prepared: { canonicalIntent: string; laneHeader?: string }, proofs: readonly KeyProofV1[]): string {
  const u32 = (n: number) => n.toString(16).padStart(8, '0');
  const intent = prepared.canonicalIntent;
  const payload = u32(intent.length / 2) + intent + '02' + proofs.length.toString(16).padStart(2, '0') + proofs.map((p) => hex(encodeKeyProofV1(p))).join('');
  const frame = '843f36b2b881ab3a0100' + hex(new TextEncoder().encode('NUP7')) + '0004' + u32(payload.length / 2) + payload;
  return prepared.laneHeader === undefined ? frame : prepared.laneHeader + frame + '00';
}

export function prepareReturn(move: ReturnMove, domain: SigningDomainV1, account: string, nonce: bigint, subAccount?: { master: string; index: number }) {
  const transfer = { to: 'native' as const, asset: move.asset, amount: BigInt(move.amount) };
  if (move.from === 'spot') return prepareSpotOwnerFrameV1({ domain, account, nonce, subAccount, ops: [{ kind: 'transfer', ...transfer }] });
  if (move.from !== 'perp') throw new Error('HYDORIA_BAD_DOMAIN');
  return preparePerpLanePolicyV2({ domain, subAccount, action: { account, nonce, agent: PERP_POLICY_AGENT, ...transfer } });
}

/** 账户管理：开立或改名子账户、授权和撤销代理。不转移资产，只付 Gas。 */
export type HydoriaManageOp =
  | { kind: 'set-sub-account'; index: number; name: string }
  | { kind: 'approve-agent'; slot: number; name: string; agent: string; expiresMs: string }
  | { kind: 'revoke-agent'; slot: number }
  | { kind: 'revoke-all-agents' }
  | { kind: 'set-multisig'; revision: string; threshold: number; members: string[] };

/** 操作对象：当前账户的子账户序号，或别人建的多签账户的地址；不给时是当前账户自己。 */
export type HydoriaTarget = number | string;

/** 新成员同意加入多签时签的内容（AcceptPolicy）。 */
export interface MultisigPolicy { account: string; nonce: string; revision: string; threshold: number; members: string[] }

/** 待联合签名的请求。id 是待签摘要；action 签的是原生意图，policy 签的是成员同意。 */
export interface CosignRequest {
  id: string;
  networkId: string;
  chainDomain: string;
  account: string;
  intent?: string;
  move?: { from: 'spot' | 'perp'; amount: string };
  policy?: MultisigPolicy;
  /** 成员签名（SDK 编码的 KeyProof，十六进制），已核对过签名与成员身份 */
  proofs: string[];
}

export type HydoriaFundsOp =
  | { kind: 'return'; from: 'spot' | 'perp'; to: 'native'; amount: string; asset: string }
  | { kind: 'ledger-transfer'; asset: string; recipient: string; amount: string }
  | { kind: 'domain-move'; to: 'spot' | 'perp'; amount: string }
  | { kind: 'domain-move'; to: 'evm'; destination: string; amount: string };

export type HydoriaOp = HydoriaFundsOp | HydoriaManageOp;
export const isFundsOp = (op: HydoriaOp): op is HydoriaFundsOp => 'amount' in op;
export const opAmount = (op: HydoriaOp) => (isFundsOp(op) ? BigInt(op.amount) : 0n);

export interface DecodedIntent {
  requestId: string;
  chainDomain: string;
  account: string;
  /** 子账户的请求由主账户签名，此时与 account 不同 */
  signer: string;
  sub?: { master: string; index: number };
  nonce: string;
  module: number;
  action: number;
  gas?: { policyRevision: bigint; maximumUnits: bigint };
  expectedRevision?: string;
  op: HydoriaOp;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const bytes = (h: string) => new Uint8Array((h.match(/../g) ?? []).map((x) => parseInt(x, 16)));
const be = (b: Uint8Array) => b.reduce((a, x) => (a << 8n) | BigInt(x), 0n);
const ascii = (b: Uint8Array) => String.fromCharCode(...b);

/** 账户管理控制（SUB1、AGA1、AGR1、全部撤销）。重新编码后必须与原文逐字节一致。 */
function decodeManage(kind: number, version: number, p: Uint8Array, sub: boolean): HydoriaManageOp | undefined {
  const tag = ascii(p.subarray(0, 4));
  const text = (b: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, b.indexOf(0) < 0 ? b.length : b.indexOf(0)));
  const same = (b: Uint8Array) => {
    if (hex(b) !== hex(p)) throw new Error('HYDORIA_UNSUPPORTED_INTENT');
  };
  // 只签带新成员同意签名的 MSG2。MSG1 不证明新成员持有私钥，填错地址会永久锁死账户，钱包不支持。
  // MSG2 ‖ 签名数 ‖ 修订 u64 ‖ 门限 ‖ 成员数 ‖ 成员 20×n ‖ 同意签名
  if (kind === 4 && version === 2 && tag === 'MSG2' && !sub && p.length > 15) {
    const end = 15 + 20 * p[14]!;
    const members = Array.from({ length: p[14]! }, (_, i) => '0x' + hex(p.subarray(15 + 20 * i, 35 + 20 * i)));
    const multisig = canonicalMultisigV1({ threshold: p[13]!, members });
    if (hex(encodeMultisigV1(multisig)) !== hex(p.subarray(13, end)) || p[4]! < multisig.threshold || p[4]! > members.length) throw new Error('HYDORIA_UNSUPPORTED_INTENT');
    let at = end;
    for (let i = 0; i < p[4]!; i++) at = decodeKeyProofV1(p, at).next;
    if (at !== p.length) throw new Error('HYDORIA_UNSUPPORTED_INTENT');
    return { kind: 'set-multisig', revision: be(p.subarray(5, 13)).toString(), threshold: multisig.threshold, members };
  }
  if (version !== 1) return undefined;
  if (kind === 14 && tag === 'SUB1' && p.length === 4 + 1 + 32 && !sub) {
    const op = { kind: 'set-sub-account' as const, index: p[4]!, name: text(p.subarray(5)) };
    same(encodeSetSubAccountV1(op.index, op.name));
    return op;
  }
  // 只认钱包自己生成的 secp256k1 代理密钥：AGA1 ‖ 槽位 ‖ 名称 ‖ 算法 1 ‖ 公钥 33 ‖ 到期 ‖ 算法 1 ‖ 签名 64
  if (kind === 1 && tag === 'AGA1' && p.length === 4 + 1 + 32 + 34 + 8 + 65 && p[37] === 1) {
    const key = { scheme: 'secp256k1' as const, key: hex(p.subarray(38, 71)) };
    const slot = p[4]!, name = text(p.subarray(5, 37)), expiresMs = be(p.subarray(71, 79));
    same(encodeApproveAgentV1({ slot, name, key, expiresMs }, hex(p.subarray(80))));
    return { kind: 'approve-agent', slot, name, agent: schemeKeyAddressV1(key), expiresMs: expiresMs.toString() };
  }
  if (kind === 2 && tag === 'AGR1' && p.length === 5) return { kind: 'revoke-agent', slot: p[4]! };
  if (kind === 3 && p.length === 0) return { kind: 'revoke-all-agents' };
  return undefined;
}

/** 解码钱包支持的 Ledger 控制（GLT4、HDT3、HDT4）与账户管理控制。不在白名单内的意图抛错。 */
export function decodeIntent(canonicalIntent: string, move?: ReturnMove): DecodedIntent {
  const i: InspectedNativeIntentV2 = inspectNativeIntentV2(canonicalIntent, MAX_INTENT_BYTES);
  const link = subLink(i.account, i.signer);
  // Only the exact single, self-directed owner frame is allowed. No extra legs or payments.
  if (move) {
    const rebuilt = prepareReturn(move, { chainDomain: i.chainDomain, evmChainId: BigInt(move.evmChainId) }, i.account, i.nonce, link);
    if (rebuilt.canonicalIntent !== canonicalIntent) throw new Error('HYDORIA_UNSUPPORTED_INTENT');
    return { requestId: i.requestId, chainDomain: i.chainDomain, account: i.account, signer: i.signer, sub: link,
      nonce: i.nonce.toString(), module: i.module, action: i.action,
      op: { kind: 'return', from: move.from, to: 'native', asset: move.asset, amount: BigInt(move.amount).toString() } };
  }
  if (i.body.kind !== 'kernel-control') throw new Error('HYDORIA_UNSUPPORTED_INTENT');
  const b = i.body;
  const p = bytes(b.payload);
  const tag = ascii(p.subarray(0, 4));
  let op: HydoriaOp;
  const manage = decodeManage(b.controlKind, b.controlVersion, p, !!link);
  if (manage) op = manage;
  else if (b.controlKind === 6 && tag === 'GLT4' && p.length === 4 + 32 + 20 + 16 + 1 && p[p.length - 1] === 3) {
    op = { kind: 'ledger-transfer', asset: hex(p.subarray(4, 36)), recipient: '0x' + hex(p.subarray(36, 56)), amount: be(p.subarray(56, 72)).toString() };
  } else if (b.controlKind === 9 && tag === 'HDT3' && p.length === 4 + 2 + 16 && p[4] === 3 && (p[5] === 1 || p[5] === 2)) {
    op = { kind: 'domain-move', to: p[5] === 1 ? 'spot' : 'perp', amount: be(p.subarray(6, 22)).toString() };
  } else if (b.controlKind === 9 && tag === 'HDT4' && !link && p.length === 4 + 20 + 16) {
    op = { kind: 'domain-move', to: 'evm', destination: '0x' + hex(p.subarray(4, 24)), amount: be(p.subarray(24, 40)).toString() };
  } else throw new Error('HYDORIA_UNSUPPORTED_INTENT');
  const recipient = op.kind === 'ledger-transfer' ? op.recipient : op.kind === 'domain-move' && op.to === 'evm' ? op.destination : undefined;
  if (recipient && (/^0x0{40}$/.test(recipient) || isProtocolAddress(recipient))) throw new Error('BAD_ADDRESS');
  return {
    requestId: i.requestId,
    chainDomain: i.chainDomain,
    account: i.account,
    signer: i.signer,
    sub: link,
    nonce: i.nonce.toString(),
    module: i.module,
    action: i.action,
    gas: i.gas,
    expectedRevision: b.expectedRevision?.toString(),
    op,
  };
}

export { REFUSAL_TEXT } from './hydoria-text';
