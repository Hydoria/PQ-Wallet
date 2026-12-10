// DApp 通道（隔离世界）：把页面 Provider 的请求转给后台；来源由浏览器的 sender 决定（TM-01）。
export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_start',
  allFrames: false, // 只在顶层框架提供（TM-06）
  main() {
    const PAGE = 'pqw-page';
    const EXT = 'pqw-ext';
    window.addEventListener('message', async (e) => {
      if (e.source !== window || e.data?.channel !== PAGE || typeof e.data.id !== 'number') return;
      const { id, method, params } = e.data;
      let res: any;
      try {
        res = await chrome.runtime.sendMessage({ type: 'dapp', method, params });
      } catch {
        res = { error: { code: 4900, message: 'Disconnected' } };
      }
      window.postMessage({ channel: EXT, id, result: res?.result, error: res?.error }, location.origin);
    });
    chrome.runtime.onMessage.addListener((m) => {
      if (m?.type === 'pqw-event') window.postMessage({ channel: EXT, event: m.event, data: m.data }, location.origin);
    });
  },
});
