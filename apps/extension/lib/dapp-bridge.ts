// 内容脚本：把页面请求转给后台，并让页面看到的账户和网络与后台保持一致。
// 状态只有一个来源：以本页面的来源向后台查询（来源由浏览器的 sender 决定）。后台不向标签页推送地址，
// 所以标签页跳到别的网站、后台重启、页面从缓存恢复，都不会错发或漏掉变化。
import { DAPP_EXT, DAPP_PAGE, type DappState } from './dapp-channel';

/** 这些请求会改变授权或网络：先让页面收到事件，再返回结果。 */
const CHANGES_STATE = new Set(['eth_requestAccounts', 'wallet_requestPermissions', 'wallet_revokePermissions', 'wallet_switchEthereumChain', 'wallet_addEthereumChain']);

export interface BridgeEnv {
  send(m: object): Promise<any>;
  post(m: object): void;
  /** 扩展上下文是否还有效（扩展更新后，旧页面里的内容脚本会失效） */
  alive(): boolean;
}

export function createBridge(env: BridgeEnv) {
  // 没用过钱包的页面不查询，避免每个网页都唤醒后台
  let first: Promise<void> | undefined;
  let queue: Promise<void> = Promise.resolve();
  let lost = false;

  function checkLost() {
    if (lost || env.alive()) return;
    lost = true;
    env.post({ channel: DAPP_EXT, lost: true });
  }

  /** 串行查询，保证页面最后收到的是最新状态。 */
  function sync(): Promise<void> {
    queue = queue.then(async () => {
      try {
        const r = await env.send({ type: 'dappState' });
        if (r?.result) env.post({ channel: DAPP_EXT, state: r.result as DappState });
      } catch {
        checkLost();
      }
    });
    return queue;
  }

  const start = () => (first ??= sync());

  async function fromPage(m: any) {
    if (m?.channel !== DAPP_PAGE) return;
    if (m.watch === true) return void start();
    if (typeof m.id !== 'number') return;
    const { id, method, params } = m;
    await start();
    let res: any;
    try {
      res = await env.send({ type: 'dapp', method, params });
      if (!res) throw new Error('NO_RESPONSE');
    } catch {
      checkLost();
      res = { error: { code: 4900, message: 'Disconnected' } };
    }
    if (CHANGES_STATE.has(method)) await sync();
    env.post({ channel: DAPP_EXT, id, result: res.result, error: res.error });
  }

  /** 后台说有变化，或页面重新可见。 */
  function refresh() {
    if (first && !lost) void sync();
  }

  return { fromPage, refresh };
}
