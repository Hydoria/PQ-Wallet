// 页面 Provider（主世界）：EIP-1193 + EIP-6963。不持有任何秘密，只转发请求。
export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_start',
  world: 'MAIN',
  allFrames: false,
  main() {
    const PAGE = 'pqw-page';
    const EXT = 'pqw-ext';
    let seq = 0;
    const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
    const listeners = new Map<string, Set<(...a: unknown[]) => void>>();

    class ProviderRpcError extends Error {
      constructor(public code: number, message: string, public data?: unknown) {
        super(message);
      }
    }

    window.addEventListener('message', (e) => {
      if (e.source !== window || e.data?.channel !== EXT) return;
      if (typeof e.data.id === 'number') {
        const p = pending.get(e.data.id);
        if (!p) return;
        pending.delete(e.data.id);
        if (e.data.error) p.reject(new ProviderRpcError(e.data.error.code ?? -32603, e.data.error.message ?? 'Error'));
        else p.resolve(e.data.result);
      } else if (typeof e.data.event === 'string') {
        for (const fn of listeners.get(e.data.event) ?? []) {
          try {
            fn(e.data.data);
          } catch {
            /* 忽略监听器错误 */
          }
        }
      }
    });

    const provider = {
      isPqWallet: true,
      request(args: { method: string; params?: unknown[] | object }) {
        if (!args || typeof args.method !== 'string') return Promise.reject(new ProviderRpcError(-32602, 'Invalid request'));
        const id = ++seq;
        return new Promise((resolve, reject) => {
          pending.set(id, { resolve, reject });
          window.postMessage({ channel: PAGE, id, method: args.method, params: args.params ?? [] }, location.origin);
        });
      },
      on(event: string, fn: (...a: unknown[]) => void) {
        const s = listeners.get(event) ?? new Set();
        s.add(fn);
        listeners.set(event, s);
        return provider;
      },
      removeListener(event: string, fn: (...a: unknown[]) => void) {
        listeners.get(event)?.delete(fn);
        return provider;
      },
    };
    Object.freeze(provider);

    const info = Object.freeze({
      uuid: crypto.randomUUID(),
      name: 'PQ Wallet',
      icon: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"%3E%3Crect width="32" height="32" rx="7" fill="%23234"%2F%3E%3Ctext x="16" y="21" font-size="13" text-anchor="middle" fill="white" font-family="sans-serif"%3EPQ%3C%2Ftext%3E%3C%2Fsvg%3E',
      rdns: 'io.pqwallet',
    });
    const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
    window.addEventListener('eip6963:requestProvider', announce);
    announce();
    // 不覆盖已有的 window.ethereum（避免与其他钱包争抢），只在空缺时提供
    if (!(window as any).ethereum) {
      Object.defineProperty(window, 'ethereum', { value: provider, configurable: false, writable: false });
    }
  },
});
