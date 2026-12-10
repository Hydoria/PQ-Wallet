// Safe 官方交易服务（Safe Transaction Service）对接：让 Safe 网页看到保险箱的待签队列与签名进度，
// 成员之间也能经它传递待签交易（不必再用文件）。
// - 服务是不可信的外部方：拉回来的交易由本机重新计算 safeTxHash 核对，每个签名都在链上 isValidSignature 验证后才合并。
// - 签名由本机钱包生成（ML-DSA，Safe 网页与 App 生成不了），这里只负责提交与同步。
// - 隐私：开启后 Safe 的服务方能看到交易内容（收款地址、金额、签名）。设置里可以关闭。
import { isEvmAddress } from '../lib/address-safety';
import { isHex, type Hex } from '../lib/hex';
import type { SafeProposal, SafeTxJson, Vault } from '../lib/types';

/** Safe 官方交易服务地址（按链 ID）。只列出与本钱包相关的网络。 */
export const SAFE_SERVICE: Record<number, string> = {
  1: 'https://api.safe.global/tx-service/eth',
  10: 'https://api.safe.global/tx-service/oeth',
  8453: 'https://api.safe.global/tx-service/base',
  42161: 'https://api.safe.global/tx-service/arb1',
  84532: 'https://api.safe.global/tx-service/basesep',
  11155111: 'https://api.safe.global/tx-service/sep',
};

const ZERO = '0x0000000000000000000000000000000000000000';
const TIMEOUT_MS = 20_000;

/** Safe 网页（app.safe.global）里打开保险箱的链接。 */
const WEB_PREFIX: Record<number, string> = { 1: 'eth', 10: 'oeth', 8453: 'base', 42161: 'arb1', 84532: 'basesep', 11155111: 'sep' };
export function safeWebUrl(chainId: number, safe: string): string | null {
  const p = WEB_PREFIX[chainId];
  return p ? `https://app.safe.global/home?safe=${p}:${safe}` : null;
}
export function safeQueueUrl(chainId: number, safe: string): string | null {
  const p = WEB_PREFIX[chainId];
  return p ? `https://app.safe.global/transactions/queue?safe=${p}:${safe}` : null;
}

/** Safe 网页的“设置 → 成员”页：列出的 Owners 就是各成员的适配器地址。 */
export function safeMembersUrl(chainId: number, safe: string): string | null {
  const p = WEB_PREFIX[chainId];
  return p ? `https://app.safe.global/settings/setup?safe=${p}:${safe}` : null;
}

export function hasService(chainId: number): boolean {
  return chainId in SAFE_SERVICE;
}

export class SafeServiceError extends Error {}

/** 服务限流（429）时稍等重试几次；其余结果原样返回。 */
async function req(chainId: number, path: string, init?: { method?: string; body?: unknown }): Promise<{ status: number; body: any }> {
  for (let i = 0; ; i++) {
    const r = await reqOnce(chainId, path, init);
    if (r.status !== 429 || i >= 3) return r;
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
}

async function reqOnce(chainId: number, path: string, init?: { method?: string; body?: unknown }): Promise<{ status: number; body: any }> {
  const base = SAFE_SERVICE[chainId];
  if (!base) throw new SafeServiceError('SAFE_SERVICE_UNSUPPORTED');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${base}${path}`, {
      method: init?.method ?? 'GET',
      headers: init?.body ? { 'content-type': 'application/json' } : undefined,
      body: init?.body ? JSON.stringify(init.body) : undefined,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: ctl.signal,
    });
    const text = await res.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text.slice(0, 300);
    }
    return { status: res.status, body };
  } catch (e) {
    throw new SafeServiceError((e as Error).name === 'AbortError' ? 'SAFE_SERVICE_TIMEOUT' : 'SAFE_SERVICE_UNREACHABLE');
  } finally {
    clearTimeout(t);
  }
}

const brief = (b: unknown) => (typeof b === 'string' ? b : JSON.stringify(b)).slice(0, 240);

/** 单个合约签名（v=0）按 Safe 格式编码：r = 所有者地址，s = 动态数据偏移 65，v = 0，随后是 长度‖签名。 */
export function encodeContractSignature(owner: string, signature: Hex): Hex {
  const word = (h: string) => h.replace(/^0x/, '').toLowerCase().padStart(64, '0');
  const data = signature.replace(/^0x/, '').toLowerCase();
  const len = (data.length / 2).toString(16);
  return `0x${word(owner)}${word('41')}00${word(len)}${data}` as Hex;
}

/** 解出 Safe 格式中的单个合约签名；不是合约签名或格式不对返回 null。 */
export function decodeContractSignature(sig: string): { owner: string; signature: Hex } | null {
  if (!isHex(sig)) return null;
  const h = sig.slice(2).toLowerCase();
  if (h.length < 130 + 64) return null;
  const v = parseInt(h.slice(128, 130), 16);
  if (v !== 0) return null;
  const owner = `0x${h.slice(24, 64)}`;
  const off = Number(BigInt(`0x${h.slice(64, 128)}`));
  if (!Number.isSafeInteger(off) || off < 65 || (off + 32) * 2 > h.length) return null;
  const len = Number(BigInt(`0x${h.slice(off * 2, off * 2 + 64)}`));
  const start = off * 2 + 64;
  if (!Number.isSafeInteger(len) || len === 0 || len > 10_000 || start + len * 2 > h.length) return null;
  return { owner, signature: `0x${h.slice(start, start + len * 2)}` as Hex };
}

function txBody(p: SafeProposal) {
  return {
    to: p.tx.to,
    value: p.tx.value,
    data: p.tx.data === '0x' ? null : p.tx.data,
    operation: p.tx.operation,
    safeTxGas: '0',
    baseGas: '0',
    gasPrice: '0',
    gasToken: ZERO,
    refundReceiver: ZERO,
    nonce: Number(p.tx.nonce),
    contractTransactionHash: p.id,
  };
}

/** 服务端这笔交易已有的签名者（小写地址）；服务端没有这笔交易时返回 null。 */
async function remoteSigners(chainId: number, id: Hex): Promise<Set<string> | null> {
  const r = await req(chainId, `/api/v1/multisig-transactions/${id}/`);
  if (r.status === 404) return null;
  if (r.status !== 200) throw new SafeServiceError(`SAFE_SERVICE_HTTP_${r.status}: ${brief(r.body)}`);
  return new Set((Array.isArray(r.body?.confirmations) ? r.body.confirmations : []).map((c: any) => String(c?.owner ?? '').toLowerCase()));
}

/**
 * 把本机的提案与签名推送到交易服务：服务端没有这笔交易时以第一位签名者提交提案，
 * 其余签名逐个作为确认提交。返回服务端现有的签名数。
 */
export async function pushProposal(v: Vault, p: SafeProposal): Promise<{ pushed: number }> {
  if (!hasService(v.chainId) || p.signatures.length === 0) return { pushed: 0 };
  let have = await remoteSigners(v.chainId, p.id);
  let pushed = 0;
  if (!have) {
    const first = p.signatures[0]!;
    const r = await req(v.chainId, `/api/v1/safes/${v.address}/multisig-transactions/`, {
      method: 'POST',
      body: { safe: v.address, ...txBody(p), sender: first.owner, signature: encodeContractSignature(first.owner, first.signature), origin: JSON.stringify({ name: 'PQ Wallet', note: p.note?.slice(0, 100) ?? '' }) },
    });
    if (r.status !== 201 && r.status !== 200) throw new SafeServiceError(`SAFE_SERVICE_HTTP_${r.status}: ${brief(r.body)}`);
    pushed++;
    have = new Set([first.owner.toLowerCase()]);
  }
  for (const s of p.signatures) {
    if (have.has(s.owner.toLowerCase())) continue;
    const r = await req(v.chainId, `/api/v1/multisig-transactions/${p.id}/confirmations/`, { method: 'POST', body: { signature: encodeContractSignature(s.owner, s.signature) } });
    if (r.status !== 201 && r.status !== 200) throw new SafeServiceError(`SAFE_SERVICE_HTTP_${r.status}: ${brief(r.body)}`);
    pushed++;
  }
  return { pushed };
}

export interface RemoteTx {
  safeTxHash: Hex;
  tx: SafeTxJson;
  signatures: { owner: string; signature: Hex }[];
  note?: string;
}

/**
 * 拉取保险箱在服务端尚未执行的交易（nonce ≥ 当前链上 nonce）。只接受无退款参数的交易（本钱包只生成这种），
 * 其余字段由调用方重新计算哈希核对；签名由调用方链上验证。
 */
export async function pullPending(v: Vault, chainNonce: bigint): Promise<RemoteTx[]> {
  if (!hasService(v.chainId)) return [];
  const r = await req(v.chainId, `/api/v1/safes/${v.address}/multisig-transactions/?executed=false&nonce__gte=${chainNonce}&limit=20`);
  if (r.status === 404) return [];
  if (r.status !== 200) throw new SafeServiceError(`SAFE_SERVICE_HTTP_${r.status}: ${brief(r.body)}`);
  const out: RemoteTx[] = [];
  for (const t of Array.isArray(r.body?.results) ? r.body.results : []) {
    if (!t || t.isExecuted) continue;
    const zeroish = (x: unknown) => x === null || x === undefined || String(x) === '0' || String(x).toLowerCase() === ZERO;
    if (![t.safeTxGas, t.baseGas, t.gasPrice, t.gasToken, t.refundReceiver].every(zeroish)) continue;
    if (!isEvmAddress(t.to) || !/^\d{1,78}$/.test(String(t.value)) || (t.operation !== 0 && t.operation !== 1) || !Number.isSafeInteger(t.nonce)) continue;
    const data = t.data === null || t.data === undefined ? '0x' : String(t.data);
    if (!isHex(data) || !isHex(t.safeTxHash)) continue;
    const signatures = [];
    for (const c of Array.isArray(t.confirmations) ? t.confirmations.slice(0, 10) : []) {
      const d = c?.signature ? decodeContractSignature(String(c.signature)) : null;
      if (d && isEvmAddress(c.owner) && d.owner.toLowerCase() === String(c.owner).toLowerCase()) signatures.push(d);
    }
    let note: string | undefined;
    try {
      const o = typeof t.origin === 'string' ? JSON.parse(t.origin) : null;
      if (typeof o?.note === 'string' && o.note) note = o.note.slice(0, 100);
    } catch {
      /* origin 不是 JSON：忽略 */
    }
    out.push({ safeTxHash: t.safeTxHash as Hex, tx: { to: t.to, value: String(t.value), data: data as Hex, operation: t.operation, nonce: String(t.nonce) }, signatures, note });
  }
  return out;
}

/** 服务端是否已索引这个保险箱。 */
export async function isIndexed(v: Vault): Promise<boolean> {
  if (!hasService(v.chainId)) return false;
  const r = await req(v.chainId, `/api/v1/safes/${v.address}/`);
  return r.status === 200;
}
