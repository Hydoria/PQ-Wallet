// AI 联网：由后台代发 HTTP 请求。只取文字交给模型，不渲染、不执行网页内容。
// 不带登录状态和来源信息；不访问本机和内网；限制大小和时间。
import { DEFAULT_WEB, MAX_BODY, assessRequest, autoAllowed, htmlToText, parseWebUrl, type SiteAssessment, type WebRequest, type WebSettings } from '../lib/web-access';
import { sanitizeText } from '../lib/text-safety';
import { audit } from '../lib/db';
import { accounts, getSettings } from './settings';
import { recipients } from './assets';
import { safeList } from './safe';
import { history } from './executor';

const TIMEOUT_MS = 15_000;
const MAX_BYTES = 512 * 1024;
/** 交给模型的文字上限 */
export const MAX_TEXT = 6000;
const TEXT_TYPES = /^(text\/|application\/(json|xml|xhtml\+xml|[a-z0-9.+-]*\+json|[a-z0-9.+-]*\+xml))/i;
const CONTENT_TYPE = { json: 'application/json', form: 'application/x-www-form-urlencoded', text: 'text/plain' } as const;

export async function webSettings(): Promise<WebSettings> {
  return { ...DEFAULT_WEB, ...((await getSettings()).web ?? {}) };
}

export interface Prepared {
  req: WebRequest;
  assessment: SiteAssessment;
  /** true：必须先问用户 */
  ask: boolean;
}

/** 校验模型给出的请求参数，并评估。出错时抛出错误码。 */
export async function prepare(args: unknown): Promise<Prepared> {
  const s = await webSettings();
  if (!s.enabled) throw new Error('WEB_DISABLED');
  const a = (args ?? {}) as Record<string, unknown>;
  const method = a.method === 'POST' ? 'POST' : 'GET';
  if (method === 'POST' && !s.allowPost) throw new Error('WEB_POST_DISABLED');
  const parsed = parseWebUrl(a.url);
  if ('error' in parsed) throw new Error(parsed.error);
  const body = method === 'POST' && typeof a.body === 'string' ? a.body : undefined;
  if (body !== undefined && body.length > MAX_BODY) throw new Error('WEB_BODY_TOO_LARGE');
  const contentType = a.contentType === 'form' || a.contentType === 'text' ? a.contentType : 'json';
  const req: WebRequest = { url: parsed.url.toString(), host: parsed.url.hostname.toLowerCase(), method, body, contentType: method === 'POST' ? contentType : undefined };
  const assessment = assessRequest(req, await walletStrings());
  return { req, assessment, ask: !autoAllowed(req, assessment, s) };
}

/** 不该出现在外发请求里的钱包信息：各账户的完整地址。 */
async function walletStrings(): Promise<string[]> {
  const out: string[] = [];
  try {
    for (const a of await accounts()) out.push(a.address, a.address.slice(2));
  } catch {
    /* 钱包未解锁时没有账户列表 */
  }
  // 收款人和保险箱的地址同样不该被带出去（会暴露你和谁往来）
  try {
    for (const r of await recipients()) out.push(r.address, r.address.replace(/^0x/, ''));
  } catch {
    /* 没有收款人记录 */
  }
  // 交易哈希能在浏览器上直接查到你的地址，同样算钱包数据
  try {
    for (const e of (await history()).slice(0, 50)) if (typeof e.txHash === 'string' && e.txHash.length >= 12) out.push(e.txHash, e.txHash.replace(/^0x/, ''));
  } catch {
    /* 没有交易记录 */
  }
  try {
    for (const v of (await safeList()).vaults) out.push(v.address, v.address.slice(2));
  } catch {
    /* 没有保险箱 */
  }
  return out;
}

export interface WebResult {
  url: string;
  status: number;
  contentType: string;
  title?: string;
  text: string;
  truncated: boolean;
}

/** 发出请求并抽取文字。调用前必须已经通过 prepare，并且用户已同意（或属于免询问的情况）。 */
export async function doFetch(req: WebRequest, signal?: AbortSignal): Promise<WebResult> {
  // 发出前再校验一次：req 存在对话记录里，不能假设没被改过
  const again = parseWebUrl(req.url);
  if ('error' in again) throw new Error(again.error);
  const s = await webSettings();
  if (!s.enabled) throw new Error('WEB_DISABLED');
  if (req.method === 'POST' && !s.allowPost) throw new Error('WEB_POST_DISABLED');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await fetch(again.url.toString(), {
        method: req.method,
        body: req.method === 'POST' ? (req.body ?? '') : undefined,
        headers: req.method === 'POST' ? { 'content-type': CONTENT_TYPE[req.contentType ?? 'json'], accept: 'text/html,application/json,text/plain,*/*;q=0.5' } : { accept: 'text/html,application/json,text/plain,*/*;q=0.5' },
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        // 提交内容时不跟随跳转（避免内容被转交给别的网站）
        redirect: req.method === 'POST' ? 'error' : 'follow',
        signal: signal ? AbortSignal.any([signal, ctl.signal]) : ctl.signal,
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw new Error('WEB_TIMEOUT');
      throw new Error('WEB_NETWORK');
    }
    // 跳转后的落点必须仍是可访问的 https 域名，且不能换到另一个网站
    const final = parseWebUrl(res.url || req.url);
    if ('error' in final) throw new Error('WEB_REDIRECT_BLOCKED');
    const finalHost = final.url.hostname.toLowerCase();
    if (finalHost !== req.host && !sameSite(finalHost, req.host)) throw new Error(`WEB_REDIRECT_OTHER_SITE: ${finalHost}`);
    const contentType = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (contentType && !TEXT_TYPES.test(contentType)) throw new Error(`WEB_NOT_TEXT: ${sanitizeText(contentType, 60)}`);
    const { text: raw, truncated: cut } = await readLimited(res, MAX_BYTES);
    const isHtml = contentType.includes('html') || (!contentType && /<html[\s>]/i.test(raw.slice(0, 2000)));
    const { title, text } = isHtml ? htmlToText(raw) : { title: '', text: raw };
    await audit('chat', 'webFetch', `${req.method} ${req.host} ${res.status}`);
    return { url: final.url.toString().slice(0, 500), status: res.status, contentType: contentType || 'unknown', title: title || undefined, text: text.slice(0, MAX_TEXT), truncated: cut || text.length > MAX_TEXT };
  } finally {
    clearTimeout(timer);
  }
}

/** 同一网站内的跳转（example.com ↔ www.example.com）。 */
function sameSite(a: string, b: string): boolean {
  const strip = (h: string) => h.replace(/^www\./, '');
  return strip(a) === strip(b);
}

async function readLimited(res: Response, max: number): Promise<{ text: string; truncated: boolean }> {
  const reader = res.body?.getReader();
  if (!reader) return { text: '', truncated: false };
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > max) {
      chunks.push(value.slice(0, max - size));
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    size += value.length;
  }
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) {
    all.set(c, o);
    o += c.length;
  }
  return { text: new TextDecoder('utf-8', { fatal: false }).decode(all), truncated };
}
