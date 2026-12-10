// 原型消息协议与计划摘要。
// 注意：原型用 SHA-256(规范化 JSON) 计算计划摘要；正式实现使用 wallet-encoding（规范编码 v1，SHA3-256）编译为 WASM。

export type CallerKind = 'chat' | 'confirm' | 'offscreen' | 'background' | 'dapp' | 'unknown';

export interface Caller {
  kind: CallerKind;
  /** 由浏览器给出的来源，不取请求自报值（TM-01） */
  origin: string;
  topFrame: boolean;
}

export interface Intent {
  kind: 'transfer';
  chainId: string;
  to: string;
  amountAtomic: string;
}

export interface Plan {
  planId: string;
  revision: number;
  intent: Intent;
  requestedBy: { kind: CallerKind; origin: string };
  createdAt: string;
}

/** 按 sender 判定调用方（架构 §3：调用身份由宿主确认）。 */
export function classifySender(sender: chrome.runtime.MessageSender, extBase: string): Caller {
  const url = sender.url ?? '';
  if (url.startsWith(extBase)) {
    const path = new URL(url).pathname;
    const map: Record<string, CallerKind> = {
      '/chat.html': 'chat',
      '/confirm.html': 'confirm',
      '/offscreen.html': 'offscreen',
      '/background.js': 'background',
    };
    return { kind: map[path] ?? 'unknown', origin: 'extension', topFrame: sender.frameId === 0 || sender.frameId === undefined };
  }
  if (sender.tab && url) {
    return { kind: 'dapp', origin: sender.origin ?? new URL(url).origin, topFrame: sender.frameId === 0 };
  }
  return { kind: 'unknown', origin: 'unknown', topFrame: false };
}

const CHAIN_RE = /^[-a-z0-9]{3,8}:[-_a-zA-Z0-9]{1,32}$/;
const EVM_ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
const AMOUNT_RE = /^(0|[1-9][0-9]{0,77})$/;

/** 严格校验意图：字段必须完全一致，不允许多余字段（与 schemas 的 additionalProperties: false 一致）。 */
export function validateIntent(x: unknown): Intent | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  const keys = Object.keys(o).sort().join(',');
  if (keys !== 'amountAtomic,chainId,kind,to') return null;
  if (o.kind !== 'transfer') return null;
  if (typeof o.chainId !== 'string' || !CHAIN_RE.test(o.chainId)) return null;
  if (typeof o.to !== 'string' || !EVM_ADDR_RE.test(o.to)) return null;
  if (typeof o.amountAtomic !== 'string' || !AMOUNT_RE.test(o.amountAtomic)) return null;
  return { kind: 'transfer', chainId: o.chainId, to: o.to, amountAtomic: o.amountAtomic };
}

function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + canonicalJson(o[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

export async function planDigest(plan: Plan): Promise<string> {
  const data = new TextEncoder().encode('pqw-proto-digest|' + canonicalJson(plan));
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 短指纹：前 80 位 Crockford Base32，4 位分组（ADR-003 §7）。 */
export function fingerprint(hex: string): string {
  let bits = BigInt('0x' + hex.slice(0, 20));
  let s = '';
  for (let i = 15; i >= 0; i--) s += CROCKFORD[Number((bits >> BigInt(5 * i)) & 31n)];
  return s.match(/.{4}/g)!.join('-');
}

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const t = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i);
  return out;
}

export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(hex.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return out;
}

/** 用户验证断言（WebAuthn），挑战值 = 计划摘要（ADR-004 提议方案）。 */
export interface UserVerification {
  credentialId: string;
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
}
