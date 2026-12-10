// Hydoria 公链接入：网络配置、待签意图的独立解码（后台与确认窗口共用）。
// 编码、EIP-712 待签数据与 NUP7 组装用内置的 Hydoria SDK（vendor/hydoria-sdk，原样复制，不修改）。
import { inspectNativeIntentV2, type InspectedNativeIntentV2 } from '../vendor/hydoria-sdk/index.js';
import { lazyTr, trKey } from '@/lib/i18n';

/** HYDO 精度（crates/protocol/hydoria.rs：HYDO_DECIMALS = 18）。 */
export const HYDO_DECIMALS = 18;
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
export type HydoriaOp =
  | { kind: 'ledger-transfer'; asset: string; recipient: string; amount: string }
  | { kind: 'domain-move'; to: 'spot' | 'perp'; amount: string }
  | { kind: 'domain-move'; to: 'evm'; destination: string; amount: string };

export interface DecodedIntent {
  requestId: string;
  chainDomain: string;
  account: string;
  signer: string;
  nonce: string;
  module: number;
  action: number;
  expectedRevision?: string;
  op: HydoriaOp;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const bytes = (h: string) => new Uint8Array((h.match(/../g) ?? []).map((x) => parseInt(x, 16)));
const be = (b: Uint8Array) => b.reduce((a, x) => (a << 8n) | BigInt(x), 0n);
const ascii = (b: Uint8Array) => String.fromCharCode(...b);

/** 解码钱包支持的 Ledger 控制（GLT4、HDT3、HDT4）。不在白名单内的意图抛错。 */
export function decodeIntent(canonicalIntent: string): DecodedIntent {
  const i: InspectedNativeIntentV2 = inspectNativeIntentV2(canonicalIntent, MAX_INTENT_BYTES);
  if (i.body.kind !== 'kernel-control') throw new Error('HYDORIA_UNSUPPORTED_INTENT');
  const b = i.body;
  const p = bytes(b.payload);
  const tag = ascii(p.subarray(0, 4));
  let op: HydoriaOp;
  if (b.controlKind === 6 && tag === 'GLT4' && p.length === 4 + 32 + 20 + 16 + 1 && p[p.length - 1] === 3) {
    op = { kind: 'ledger-transfer', asset: hex(p.subarray(4, 36)), recipient: '0x' + hex(p.subarray(36, 56)), amount: be(p.subarray(56, 72)).toString() };
  } else if (b.controlKind === 9 && tag === 'HDT3' && p.length === 4 + 2 + 16 && p[4] === 3 && (p[5] === 1 || p[5] === 2)) {
    op = { kind: 'domain-move', to: p[5] === 1 ? 'spot' : 'perp', amount: be(p.subarray(6, 22)).toString() };
  } else if (b.controlKind === 9 && tag === 'HDT4' && p.length === 4 + 20 + 16) {
    op = { kind: 'domain-move', to: 'evm', destination: '0x' + hex(p.subarray(4, 24)), amount: be(p.subarray(24, 40)).toString() };
  } else throw new Error('HYDORIA_UNSUPPORTED_INTENT');
  return {
    requestId: i.requestId,
    chainDomain: i.chainDomain,
    account: i.account,
    signer: i.signer,
    nonce: i.nonce.toString(),
    module: i.module,
    action: i.action,
    expectedRevision: b.expectedRevision?.toString(),
    op,
  };
}

export { REFUSAL_TEXT } from './hydoria-text';
