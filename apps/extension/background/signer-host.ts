import { tr } from '@/lib/i18n';
// 后台 → 签名宿主（offscreen 文档）的通道。
let creating: Promise<void> | null = null;

export async function ensureOffscreen(): Promise<void> {
  const contexts = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] });
  if (contexts.length > 0) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: 'offscreen.html',
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification: tr('签名 Worker 宿主：持有解锁会话，执行密钥派生与签名'),
    })
    .finally(() => {
      creating = null;
    });
  await creating;
}

export async function hasOffscreen(): Promise<boolean> {
  const contexts = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] });
  return contexts.length > 0;
}

export class SignerError extends Error {}

/** 发给签名 Worker；返回值含 error 字段时抛出。 */
export async function signer<T = any>(payload: Record<string, unknown>): Promise<T> {
  await ensureOffscreen();
  const r: any = await chrome.runtime.sendMessage({ target: 'offscreen', payload });
  if (!r) throw new SignerError('SIGNER_UNAVAILABLE');
  if (r.error) throw new SignerError(String(r.error));
  return r as T;
}

/** 查询锁定状态；offscreen 文档不存在即视为锁定（浏览器重启、宿主终止）。 */
export async function signerStatus(): Promise<{ unlocked: boolean; hasAuthenticator: boolean }> {
  if (!(await hasOffscreen())) return { unlocked: false, hasAuthenticator: false };
  try {
    return await signer({ op: 'status' });
  } catch {
    return { unlocked: false, hasAuthenticator: false };
  }
}
