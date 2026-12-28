import { useLayoutEffect, useState, Fragment, type ReactNode } from 'react';
import { tr } from '@/lib/i18n';
import { call, onEvent } from '@/lib/client';

// 一次锁定销毁整个旧组件树，避免旧的异步响应把明文重新填回页面。
export function SessionBoundary({ children }: { children: ReactNode }) {
  const [imported, setImported] = useState(false);
  const [epoch, setEpoch] = useState(0);
  useLayoutEffect(() => {
    const reset = () => setEpoch(e => e + 1);
    const off = onEvent(e => {
      if (e.event === 'walletReplaced') setImported(e.needsUnlock === true);
      if (e.event === 'locked' || e.event === 'walletReplaced') reset();
    });
    let check = 0;
    const visible = async () => {
      const id = ++check;
      if (document.hidden) return;
      document.documentElement.style.visibility = 'hidden';
      const state = await call<{ unlocked: boolean; exists: boolean }>('state').catch(() => null);
      if (id !== check) return;
      if (!state || (state.exists && !state.unlocked && !document.querySelector('[data-testid="unlock-pw"]'))) reset();
      requestAnimationFrame(() => { if (id === check) document.documentElement.style.visibility = ''; });
    };
    document.addEventListener('visibilitychange', visible);
    return () => { off(); document.removeEventListener('visibilitychange', visible); };
  }, []);
  return <>
    {imported && <div role="status" className="callout warn">
      {tr('Keystore 已导入。自动解锁失败，请使用导入文件的密码解锁。')}
      <button onClick={() => setImported(false)}>{tr('关闭')}</button>
    </div>}
    <Fragment key={epoch}>{children}</Fragment>
  </>;
}
