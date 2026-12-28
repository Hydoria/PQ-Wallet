import { useLayoutEffect, useState, Fragment, type ReactNode } from 'react';
import { call, onEvent } from '@/lib/client';

// 一次锁定销毁整个旧组件树，避免旧的异步响应把明文重新填回页面。
export function SessionBoundary({ children }: { children: ReactNode }) {
  const [epoch, setEpoch] = useState(0);
  useLayoutEffect(() => {
    const reset = () => setEpoch(e => e + 1);
    const off = onEvent(e => {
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
  return <Fragment key={epoch}>{children}</Fragment>;
}
