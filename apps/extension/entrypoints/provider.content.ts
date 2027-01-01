// 页面 Provider（主世界）：EIP-1193 + EIP-6963。不持有任何秘密，只转发请求。
import logo from '@/assets/logo.svg?raw';
import { createProvider } from '@/lib/dapp-provider';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_start',
  world: 'MAIN',
  allFrames: false,
  main() {
    const { provider, receive } = createProvider((m) => window.postMessage(m, location.origin));
    window.addEventListener('message', (e) => {
      if (e.source === window && e.data) receive(e.data);
    });

    const info = Object.freeze({
      uuid: crypto.randomUUID(),
      name: 'PQ Wallet',
      icon: `data:image/svg+xml,${encodeURIComponent(logo.trim())}`,
      rdns: 'io.pqwallet',
    });
    const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
    window.addEventListener('eip6963:requestProvider', announce);
    announce();
    // 不覆盖已有的 window.ethereum，只在空缺时提供；保持可改写，后加载的钱包和网站仍能设置自己的。
    if (!(window as any).ethereum) {
      Object.defineProperty(window, 'ethereum', { value: provider, configurable: true, writable: true, enumerable: true });
      window.dispatchEvent(new Event('ethereum#initialized'));
    }
  },
});
