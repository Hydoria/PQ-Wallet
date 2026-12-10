// 页面右上角的两个小按钮：切换亮暗主题、切换中英文。和设置里的“语言与外观”是同一份设置。
import { useState } from 'react';
import { call } from '@/lib/client';
import { getLang, tr } from '@/lib/i18n';
import { Icon } from './icons';
import { effectiveTheme, syncPrefs } from './prefs';
import { checkBackground } from './stale';

export function PrefToggles({ className = '' }: { className?: string }) {
  const [, bump] = useState(0);
  const [err, setErr] = useState('');
  const dark = effectiveTheme() === 'dark';
  const zh = getLang() === 'zh';
  const set = async (patch: { theme?: 'light' | 'dark'; language?: 'zh' | 'en' }) => {
    // 主题立即生效；语言变了 syncPrefs 会重载本页
    try {
      if (!syncPrefs(await call('setUiPrefs', patch))) bump((n) => n + 1);
      setErr('');
    } catch (e) {
      // 不悄悄失败：后台是旧版本时给出重新加载的提示，其他错误显示在按钮上
      if (!(await checkBackground())) setErr(String((e as Error)?.message ?? e));
    }
  };
  return (
    <div className={`pref-toggles ${className}`} data-testid="pref-toggles">
      {err && <span className="pref-err" role="alert" data-testid="pref-err">{tr('没切换成功：{err}', { err })}</span>}
      <button type="button" className="icon-btn" data-testid="toggle-theme" data-theme-now={dark ? 'dark' : 'light'} title={dark ? tr('切换到亮色') : tr('切换到暗色')} aria-label={dark ? tr('切换到亮色') : tr('切换到暗色')} onClick={() => set({ theme: dark ? 'light' : 'dark' })}>
        <Icon name={dark ? 'sun' : 'moon'} size={17} />
      </button>
      {/* 显示的是点了之后会换成的语言，用该语言自己的写法，两种语言的人都认得 */}
      <button type="button" className="icon-btn lang" data-testid="toggle-lang" data-lang-now={zh ? 'zh' : 'en'} title={zh ? 'Switch to English' : '切换到中文'} aria-label={zh ? 'Switch to English' : '切换到中文'} onClick={() => set({ language: zh ? 'en' : 'zh' })}>
        <span aria-hidden="true">{zh ? 'EN' : '中'}</span>
      </button>
    </div>
  );
}
