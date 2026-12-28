// 签名宿主（ADR-004）：offscreen 文档，只接受来自后台 Service Worker 的请求（TM-33），转交签名 Worker。
import signerWorkerPath from '../../workers/signer.worker.ts?worker&url';

// Trusted Types：唯一允许的策略，只放行签名 Worker 这一个固定地址
const workerUrl = new URL(signerWorkerPath, self.location.href).href;
const policy = (self as any).trustedTypes.createPolicy('signer-worker', {
  createScriptURL: (u: string) => {
    if (u !== workerUrl) throw new TypeError('blocked script URL');
    return u;
  },
});
const worker = new Worker(policy.createScriptURL(workerUrl), { type: 'module' });
const waiting = new Map<number, (v: any) => void>();
let seq = 0;
worker.onmessage = (e) => {
  if (e.data.event === 'locked') {
    void chrome.runtime.sendMessage({ type: 'event', event: 'locked', sessionId: e.data.sessionId }).catch(() => {});
    return;
  }
  waiting.get(e.data.id)?.(e.data);
  waiting.delete(e.data.id);
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.target !== 'offscreen') return false;
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('/background.js')) {
    sendResponse({ error: 'FORBIDDEN_SENDER' });
    return false;
  }
  const id = ++seq;
  waiting.set(id, ({ id: _id, ...rest }) => sendResponse(rest));
  worker.postMessage({ id, ...msg.payload });
  return true;
});
