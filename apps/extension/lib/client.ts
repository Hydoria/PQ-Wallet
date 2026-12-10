// 扩展页面 → 后台的调用封装。
export class WalletError extends Error {
  constructor(public code: number | string, message: string) {
    super(message);
  }
}

export async function call<T = any>(type: string, payload: Record<string, unknown> = {}): Promise<T> {
  const r: any = await chrome.runtime.sendMessage({ type, ...payload });
  if (!r) throw new WalletError('NO_RESPONSE', 'NO_RESPONSE');
  if (r.error) throw new WalletError(r.error.code, r.error.message);
  return r.result as T;
}

/** 订阅后台事件（执行状态变化等）。返回取消函数。 */
export function onEvent(fn: (e: { event: string; [k: string]: unknown }) => void): () => void {
  const l = (m: any) => {
    if (m?.type === 'event') fn(m);
  };
  chrome.runtime.onMessage.addListener(l);
  return () => chrome.runtime.onMessage.removeListener(l);
}
