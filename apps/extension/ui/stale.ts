// 后台和页面版本不一致时的提示。
// 插件文件在磁盘上被换成新的以后，浏览器里已打开的页面一刷新就是新的，后台却要等“重新加载插件”才换。
// 这时页面发的新消息后台不认识，按钮点了没反应。这里把它查出来并明说，而不是悄悄失败。
import { BUILD_ID } from '@/lib/build';
import { tr } from '@/lib/i18n';

let shown = false;

function show(): void {
  if (shown) return;
  shown = true;
  const bar = document.createElement('div');
  bar.setAttribute('data-testid', 'stale-banner');
  bar.setAttribute('role', 'alert');
  bar.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;display:flex;gap:12px;align-items:center;justify-content:center;padding:10px 16px;background:#b45309;color:#fff;font:600 13px/1.4 system-ui,sans-serif';
  const text = document.createElement('span');
  text.textContent = tr('插件已更新，重新加载后才能正常使用。');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('data-testid', 'stale-reload');
  btn.textContent = tr('重新加载插件');
  btn.style.cssText = 'padding:5px 12px;border-radius:8px;border:0;background:#fff;color:#92400e;font:inherit;cursor:pointer';
  btn.addEventListener('click', () => chrome.runtime.reload());
  bar.append(text, btn);
  document.body.append(bar);
}

/** 问后台的构建编号，和本页的不同就提示。后台没回应（正在启动）不算。 */
export async function checkBackground(): Promise<boolean> {
  if (BUILD_ID === 'dev') return false;
  try {
    const r: any = await chrome.runtime.sendMessage({ type: 'state' });
    if (r?.result && r.result.build !== BUILD_ID) {
      show();
      return true;
    }
  } catch {
    // 后台不可达：不下结论
  }
  return false;
}

/** 没人处理的失败：在页面底部显示几秒，不让按钮“点了没反应”。 */
function showFailure(reason: unknown): void {
  const msg = String((reason as Error)?.message ?? reason ?? '').slice(0, 160);
  if (!msg || shown) return;
  document.querySelector('[data-testid="unhandled-error"]')?.remove();
  const box = document.createElement('div');
  box.setAttribute('data-testid', 'unhandled-error');
  box.setAttribute('role', 'alert');
  box.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483646;max-width:min(520px,90vw);padding:9px 14px;border-radius:10px;background:#7f1d1d;color:#fff;font:500 13px/1.4 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3)';
  box.textContent = tr('操作没成功：{msg}', { msg });
  document.body.append(box);
  setTimeout(() => box.remove(), 6000);
}

/** 页面加载时查一次；之后只要有请求失败且没人处理，就再查一次，不是版本问题就把错误显示出来。 */
export function watchBackground(): void {
  void checkBackground();
  window.addEventListener('unhandledrejection', (e) => {
    void checkBackground().then((stale) => { if (!stale) showFailure(e.reason); });
  });
}
