// DApp 通道（隔离世界）：把页面 Provider 的请求转给后台；来源由浏览器的 sender 决定（TM-01）。
import { createBridge } from '@/lib/dapp-bridge';
import { DAPP_CHANGED } from '@/lib/dapp-channel';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_start',
  allFrames: false, // 只在顶层框架提供（TM-06）
  main() {
    const bridge = createBridge({
      send: async (m) => chrome.runtime.sendMessage(m),
      post: (m) => window.postMessage(m, location.origin),
      alive: () => !!chrome.runtime?.id,
    });
    window.addEventListener('message', (e) => {
      if (e.source === window) void bridge.fromPage(e.data);
    });
    chrome.runtime.onMessage.addListener((m) => {
      if (m?.type === DAPP_CHANGED) bridge.refresh();
    });
    // 页面在后台冻结或进入往返缓存时收不到通知：回来时补一次
    window.addEventListener('pageshow', (e) => { if (e.persisted) bridge.refresh(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') bridge.refresh(); });
  },
});
