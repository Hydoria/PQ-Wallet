// 网站请求添加网络（EIP-3085）的参数检查。只检查格式；链 ID 在用户批准后向 RPC 实测核对。
import { rpcUrlAllowed } from './networks';
import { quantity } from './hex';
import { sanitizeText } from './text-safety';

export interface SiteNetwork {
  chainId: number;
  name: string;
  nativeSymbol: string;
  rpcUrl: string;
  explorerUrl?: string;
}

const LOCAL = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function explorerAllowed(u: unknown): u is string {
  if (typeof u !== 'string' || u.length > 200) return false;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** 参数不合格时抛出说明（英文，返回给网站）。 */
export function parseSiteNetwork(p: unknown, origin: string): SiteNetwork {
  const o = (p ?? {}) as Record<string, any>;
  let id: bigint;
  try {
    id = quantity(o.chainId);
  } catch {
    throw new Error('Invalid chainId');
  }
  if (id <= 0n || id > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Invalid chainId');
  const name = sanitizeText(o.chainName, 40).trim();
  if (!name) throw new Error('Invalid chainName');
  const nativeSymbol = sanitizeText(o.nativeCurrency?.symbol, 12).trim();
  if (!nativeSymbol) throw new Error('Invalid nativeCurrency');
  if (o.nativeCurrency.decimals !== 18) throw new Error('nativeCurrency.decimals must be 18');
  // 公网网站不能让钱包去访问用户本机的端口
  const local = LOCAL.has(new URL(origin).hostname);
  const rpcUrl = (Array.isArray(o.rpcUrls) ? o.rpcUrls : []).find((u: unknown): u is string =>
    typeof u === 'string' && u.length <= 300 && rpcUrlAllowed(u) && (local || !LOCAL.has(new URL(u).hostname)));
  if (!rpcUrl) throw new Error('rpcUrls must contain an https URL');
  const explorerUrl = (Array.isArray(o.blockExplorerUrls) ? o.blockExplorerUrls : []).find(explorerAllowed)?.replace(/\/+$/, '');
  return { chainId: Number(id), name, nativeSymbol, rpcUrl, ...(explorerUrl ? { explorerUrl } : {}) };
}
