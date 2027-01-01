// 页面里的以太坊接口（EIP-1193、EIP-6963，另带旧网站仍在用的几个别名）。
// 不持有秘密，只转发请求；事件由后台状态的前后差异得出，不接收单独的“事件”消息。
import { DAPP_EXT, DAPP_PAGE, type DappState, type ExtMessage } from './dapp-channel';

type Listener = (...a: unknown[]) => void;
type RequestArgs = { method: string; params?: unknown[] | object };
type JsonRpc = { id?: unknown; method: string; params?: unknown[] | object };

export class ProviderRpcError extends Error {
  constructor(public code: number, message: string, public data?: unknown) {
    super(message);
    this.name = 'ProviderRpcError';
  }
}

export function createProvider(post: (m: object) => void) {
  let seq = 0;
  let state: DappState | undefined;
  let connected = false;
  let watching = false;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
  const listeners = new Map<string, Set<Listener>>();
  const once = new WeakMap<Listener, Listener>();

  function emit(event: string, data: unknown) {
    for (const fn of [...(listeners.get(event) ?? [])]) {
      try {
        fn(data);
      } catch (e) {
        // 网站自己的监听器出错不影响其他监听器，但要让网站开发者看得到
        setTimeout(() => { throw e; });
      }
    }
  }

  function update(next: DappState) {
    const prev = state;
    state = next;
    if (!connected) {
      connected = true;
      emit('connect', { chainId: next.chainId });
    }
    if (!prev) return;
    if (prev.chainId !== next.chainId) {
      emit('chainChanged', next.chainId);
      emit('networkChanged', String(Number(next.chainId)));
    }
    if (prev.accounts.join() !== next.accounts.join()) emit('accountsChanged', [...next.accounts]);
  }

  function receive(m: ExtMessage) {
    if (m.channel !== DAPP_EXT) return;
    if (typeof m.id === 'number') {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error) p.reject(new ProviderRpcError(m.error.code ?? -32603, m.error.message ?? 'Error', m.error.data));
      else p.resolve(m.result);
    } else if (m.state) {
      update(m.state);
    } else if (m.lost && connected) {
      connected = false;
      emit('disconnect', new ProviderRpcError(4900, 'The wallet extension was updated or disabled. Reload the page.'));
    }
  }

  function request(args: RequestArgs): Promise<unknown> {
    if (!args || typeof args !== 'object' || typeof args.method !== 'string' || !args.method) {
      return Promise.reject(new ProviderRpcError(-32602, 'Invalid request'));
    }
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        post({ channel: DAPP_PAGE, id, method: args.method, params: args.params ?? [] });
      } catch {
        // 参数里有函数等不能传递的值
        pending.delete(id);
        reject(new ProviderRpcError(-32602, 'Request params cannot be serialized'));
      }
    });
  }

  function on(event: string, fn: Listener) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(fn);
    // 只监听、不发请求的页面也要收到变化
    if (!watching) {
      watching = true;
      post({ channel: DAPP_PAGE, watch: true });
    }
    return provider;
  }

  function removeListener(event: string, fn: Listener) {
    const set = listeners.get(event);
    set?.delete(fn);
    const wrapped = once.get(fn);
    if (wrapped) set?.delete(wrapped);
    return provider;
  }

  const rpcReply = (r: JsonRpc) =>
    request(r).then(
      (result) => ({ id: r.id, jsonrpc: '2.0', result }),
      (error) => { throw error; },
    );

  function sendAsync(r: JsonRpc, cb: (e: unknown, r?: unknown) => void) {
    rpcReply(r).then((x) => cb(null, x), (e) => cb(e, { id: r?.id, jsonrpc: '2.0', error: e }));
  }

  const provider = {
    isPqWallet: true,
    request,
    on,
    addListener: on,
    once(event: string, fn: Listener) {
      const wrapped: Listener = (...a) => {
        removeListener(event, wrapped);
        fn(...a);
      };
      once.set(fn, wrapped);
      return on(event, wrapped);
    },
    removeListener,
    off: removeListener,
    removeAllListeners(event?: string) {
      if (event === undefined) listeners.clear();
      else listeners.delete(event);
      return provider;
    },
    isConnected: () => connected,
    // 旧接口：早于 EIP-1193 的网站仍在用
    enable: () => request({ method: 'eth_requestAccounts' }),
    send(a: string | JsonRpc, b?: unknown) {
      if (typeof a === 'string') return request({ method: a, params: (b as unknown[] | undefined) ?? [] });
      if (typeof b === 'function') return sendAsync(a, b as (e: unknown, r?: unknown) => void);
      return rpcReply(a);
    },
    sendAsync,
    get chainId() {
      return state?.chainId ?? null;
    },
    get networkVersion() {
      return state ? String(Number(state.chainId)) : null;
    },
    get selectedAddress() {
      return state?.accounts[0] ?? null;
    },
  };
  return { provider, receive };
}
