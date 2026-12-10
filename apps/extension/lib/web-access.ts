// AI 联网：网址校验、网站评估、网页文字抽取（纯函数，后台与界面共用）。
// 模型和网页都是不可信方：这里的规则决定哪些请求根本不发、哪些必须先问用户。
import { sanitizeText } from './text-safety';

export type WebMethod = 'GET' | 'POST';

export interface WebRequest {
  url: string;
  host: string;
  method: WebMethod;
  body?: string;
  contentType?: 'json' | 'form' | 'text';
}

export interface WebSettings {
  /** 总开关：关闭后 AI 没有联网工具 */
  enabled: boolean;
  /** 允许 POST（向网站提交内容）；关闭后只能读取 */
  allowPost: boolean;
  /** 信任的网站（主机名）：对它们的读取不再逐次询问 */
  trusted: string[];
}

export const DEFAULT_WEB: WebSettings = { enabled: true, allowPost: true, trusted: [] };
export const MAX_TRUSTED = 50;
export const MAX_URL = 2000;
export const MAX_BODY = 4000;

/** 主机名格式（小写、点分、不是 IP）。 */
export function validHost(h: unknown): h is string {
  return typeof h === 'string' && h.length <= 253 && /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(h);
}

const LOCAL_SUFFIX = ['.local', '.localhost', '.internal', '.lan', '.home', '.corp', '.intranet', '.home.arpa', '.test', '.invalid', '.onion'];

/**
 * 解析并校验网址。只允许 https、域名（不允许 IP 和本机、内网名字）、不带账号密码。
 * 返回错误码字符串表示拒绝。
 */
export function parseWebUrl(input: unknown): { url: URL } | { error: string } {
  if (typeof input !== 'string' || !input || input.length > MAX_URL) return { error: 'WEB_URL_INVALID' };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000- \u007f]/.test(input.trim())) return { error: 'WEB_URL_INVALID' };
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { error: 'WEB_URL_INVALID' };
  }
  if (url.protocol !== 'https:') return { error: 'WEB_HTTPS_ONLY' };
  if (url.username || url.password) return { error: 'WEB_URL_CREDENTIALS' };
  const host = url.hostname.toLowerCase();
  // IP 字面量（含 IPv6、十进制和十六进制写法，浏览器会规范成点分形式）一律不允许：挡住本机和内网
  if (host.startsWith('[') || /^[0-9.]+$/.test(host) || /^0x/i.test(host)) return { error: 'WEB_HOST_NOT_ALLOWED' };
  if (host === 'localhost' || !host.includes('.') || LOCAL_SUFFIX.some((s) => host.endsWith(s))) return { error: 'WEB_HOST_NOT_ALLOWED' };
  if (!validHost(host)) return { error: 'WEB_HOST_NOT_ALLOWED' };
  url.hash = '';
  return { url };
}

/** 常见网站（只用于评估时说明“这是常见网站”和识别仿冒，不代表自动信任）。 */
export const KNOWN_SITES: Record<string, string> = {
  'coingecko.com': 'price', 'coinmarketcap.com': 'price', 'defillama.com': 'price', 'llama.fi': 'price',
  'etherscan.io': 'explorer', 'basescan.org': 'explorer', 'arbiscan.io': 'explorer', 'blockscout.com': 'explorer',
  'mempool.space': 'explorer', 'blockstream.info': 'explorer',
  'ethereum.org': 'docs', 'bitcoin.org': 'docs', 'github.com': 'docs', 'githubusercontent.com': 'docs', 'wikipedia.org': 'docs',
  'safe.global': 'docs', 'nist.gov': 'docs',
};

/** 主机是否属于某个常见网站（本身或其子域名）。 */
export function knownSite(host: string): string | null {
  for (const k of Object.keys(KNOWN_SITES)) if (host === k || host.endsWith(`.${k}`)) return k;
  return null;
}

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

/** 疑似仿冒：名字和常见网站只差一两个字符，或把常见网站的名字放在别的域名前面。 */
export function lookalikeOf(host: string): string | null {
  if (knownSite(host)) return null;
  const labels = host.split('.');
  const last2 = labels.slice(-2).join('.');
  for (const k of Object.keys(KNOWN_SITES)) {
    const name = k.split('.')[0]!;
    if (host.includes(`${k}.`)) return k; // etherscan.io.example.com
    if (name.length >= 6 && labels.some((l) => l !== name && l.includes(name))) return k; // etherscan-login.com
    const dist = editDistance(last2, k);
    if (dist > 0 && dist <= (k.length >= 10 ? 2 : 1)) return k; // ethersсan.io、etherscam.io
  }
  return null;
}

export type SiteLevel = 'known' | 'neutral' | 'caution';

export interface SiteAssessment {
  level: SiteLevel;
  /** 结论代码，界面按代码显示文字 */
  findings: string[];
  /** 常见网站或被仿冒的网站 */
  ref?: string;
}

/**
 * 评估一次请求：网站本身像不像正常网站，以及这次请求会不会带出钱包信息。
 * walletStrings：钱包的完整地址等不该出现在请求里的字符串。
 */
export function assessRequest(req: WebRequest, walletStrings: string[] = []): SiteAssessment {
  const findings: string[] = [];
  let level: SiteLevel = 'neutral';
  const url = new URL(req.url);
  const host = req.host;
  const known = knownSite(host);
  const fake = lookalikeOf(host);
  let ref: string | undefined;
  if (known) {
    level = 'known';
    ref = known;
    findings.push('KNOWN_SITE');
  }
  if (fake) {
    level = 'caution';
    ref = fake;
    findings.push('LOOKALIKE');
  }
  if (host.split('.').some((l) => l.startsWith('xn--'))) {
    level = 'caution';
    findings.push('PUNYCODE');
  }
  if (host.split('.').length > 4) findings.push('DEEP_SUBDOMAIN');
  if (url.port && url.port !== '443') findings.push('ODD_PORT');
  const sent = `${decodeSafe(url.pathname + url.search)}\n${req.body ?? ''}`.toLowerCase();
  if (walletStrings.some((s) => s.length >= 12 && sent.includes(s.toLowerCase()))) {
    level = 'caution';
    findings.push('CARRIES_WALLET_DATA');
  }
  if (url.search.length > 300) findings.push('LONG_QUERY');
  if (req.method === 'POST') findings.push('POST_SUBMIT');
  if (!known && !fake) findings.push('UNKNOWN_SITE');
  return { level, findings, ref };
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** 信任名单里的一项：主机名；非标准端口时带上端口（同一域名的另一个端口可能是另一个服务）。 */
export function trustKey(url: string): string {
  const u = new URL(url);
  const host = u.hostname.toLowerCase();
  return u.port && u.port !== '443' ? `${host}:${u.port}` : host;
}

/** 这次请求能不能不问用户直接发：只有信任网站上的读取，且请求里不带钱包信息。 */
export function autoAllowed(req: WebRequest, a: SiteAssessment, s: WebSettings): boolean {
  return req.method === 'GET' && s.trusted.includes(trustKey(req.url)) && !a.findings.includes('CARRIES_WALLET_DATA') && a.level !== 'caution';
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'head', 'object', 'embed', 'textarea', 'select']);
const BREAK_TAGS = new Set(['br', 'p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article', 'table']);

/**
 * 去掉标签，只留文字。逐字符扫描，耗时与长度成正比：
 * 网页是对方给的，不能用会回溯的正则（大量不闭合的 <script 会把后台拖死）。
 * 不闭合的脚本、样式、注释：其后的内容全部丢弃。
 */
function stripTags(html: string): string {
  const lower = html.toLowerCase();
  const out: string[] = [];
  let i = 0;
  const n = html.length;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) {
      out.push(html.slice(i));
      break;
    }
    out.push(html.slice(i, lt));
    if (lower.startsWith('<!--', lt)) {
      const end = lower.indexOf('-->', lt + 4);
      if (end < 0) break;
      i = end + 3;
      out.push(' ');
      continue;
    }
    const m = /^<\/?([a-z][a-z0-9]*)/.exec(lower.slice(lt, lt + 24));
    const gt = html.indexOf('>', lt + 1);
    if (!m) {
      // 不是标签（例如 “a < b”）：按文字保留这个字符
      out.push('<');
      i = lt + 1;
      continue;
    }
    if (gt < 0) break;
    const name = m[1]!;
    const closing = lower[lt + 1] === '/';
    if (!closing && SKIP_TAGS.has(name)) {
      const end = lower.indexOf(`</${name}`, gt + 1);
      if (end < 0) break;
      const endGt = html.indexOf('>', end);
      if (endGt < 0) break;
      i = endGt + 1;
      out.push(' ');
      continue;
    }
    out.push(BREAK_TAGS.has(name) ? '\n' : ' ');
    i = gt + 1;
  }
  return out.join('');
}

/** 把 HTML 变成纯文字：去掉脚本、样式和标签。不执行、不渲染任何网页内容。 */
export function htmlToText(html: string): { title: string; text: string } {
  const lower = html.slice(0, 20000).toLowerCase();
  const t0 = lower.indexOf('<title');
  const t1 = t0 < 0 ? -1 : lower.indexOf('>', t0);
  const t2 = t1 < 0 ? -1 : lower.indexOf('</title', t1);
  const title = t2 > t1 && t1 >= 0 ? html.slice(t1 + 1, Math.min(t2, t1 + 400)) : '';
  const body = stripTags(html);
  const decode = (s: string) =>
    s
      .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
        const k = e.toLowerCase();
        if (ENTITIES[k]) return ENTITIES[k]!;
        if (k.startsWith('#')) {
          const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
          return Number.isFinite(n) && n > 31 && n < 0x10ffff ? String.fromCodePoint(n) : ' ';
        }
        return m;
      })
      .replace(/[ \t\r\f\v]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  return { title: sanitizeText(decode(title), 200), text: decode(body) };
}

/** 校验并规范化设置里的联网选项。 */
export function normalizeWeb(patch: unknown, cur: WebSettings): WebSettings {
  if (!patch || typeof patch !== 'object') return cur;
  const p = patch as Record<string, unknown>;
  const next = { ...cur };
  if (typeof p.enabled === 'boolean') next.enabled = p.enabled;
  if (typeof p.allowPost === 'boolean') next.allowPost = p.allowPost;
  if (Array.isArray(p.trusted)) {
    const hosts = p.trusted
      .map((h) => (typeof h === 'string' ? h.trim().toLowerCase() : ''))
      .filter((h) => /^[^:]+(:[0-9]{1,5})?$/.test(h) && validHost(h.split(':')[0]) && !('error' in parseWebUrl(`https://${h}/`)))
      .map((h) => trustKey(`https://${h}/`));
    next.trusted = [...new Set(hosts)].slice(0, MAX_TRUSTED);
  }
  return next;
}
