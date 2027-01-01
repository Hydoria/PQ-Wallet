// 登录签名（ERC-4361）：核对消息里的域名就是发起请求的网站，防止钓鱼网站转手别的网站的登录消息。
export interface SignInMessage {
  scheme?: string;
  domain: string;
  address: string;
  chainId?: string;
}

const HEAD = /^(?:([a-zA-Z][a-zA-Z0-9+.-]*):\/\/)?(\S+) wants you to sign in with your Ethereum account:\r?\n(0x[0-9a-fA-F]{40})(?:\r?\n|$)/;
const HINT = /wants you to sign in with your\s+Ethereum\s+account/i;

export function parseSignIn(text: string): SignInMessage | null {
  const m = HEAD.exec(text);
  if (!m) return null;
  return { scheme: m[1]?.toLowerCase(), domain: m[2]!, address: m[3]!, chainId: /^Chain ID: (\d+)\r?$/m.exec(text)?.[1] };
}

/** 像登录消息，但格式不标准，无法核对。 */
export function looksLikeSignIn(text: string): boolean {
  return HINT.test(text);
}

/** 域名（含端口）与来源是否一致。域名没写端口时，只有来源用默认端口才算一致。 */
export function signInMatchesOrigin(m: SignInMessage, origin: string): boolean {
  try {
    const site = new URL(origin);
    const claimed = new URL(`${site.protocol}//${m.domain}`);
    if (claimed.username || claimed.password || claimed.pathname !== '/' || claimed.search || claimed.hash) return false;
    if (m.scheme && `${m.scheme}:` !== site.protocol) return false;
    return claimed.host === site.host;
  } catch {
    return false;
  }
}
