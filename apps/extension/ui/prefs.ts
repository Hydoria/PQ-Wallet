// 语言与主题：设置保存在后台；界面页另在 localStorage 留一份，供 boot.js 和 i18n 在渲染前同步读取。
import { LANG_KEY, getLang, resolveLang, type LangPref } from '@/lib/i18n';

export type ThemePref = 'system' | 'light' | 'dark';
const THEME_KEY = 'pqw.theme';

function applyTheme(theme: ThemePref) {
  if (theme === 'light' || theme === 'dark') {
    localStorage.setItem(THEME_KEY, theme);
    document.documentElement.setAttribute('data-theme', theme);
  } else {
    localStorage.removeItem(THEME_KEY);
    document.documentElement.removeAttribute('data-theme');
  }
}

/** 当前生效的主题（沙箱页读不到设置，由父页面传给它） */
export function effectiveTheme(): 'light' | 'dark' {
  const t = document.documentElement.getAttribute('data-theme');
  if (t === 'light' || t === 'dark') return t;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * 按后台设置更新本页。主题立即生效；语言变了要整页重载（模块里的文字在加载时已经取好）。
 * 返回 true 表示正在重载。
 */
export function syncPrefs(s: { language?: LangPref; theme?: ThemePref } | undefined): boolean {
  if (!s) return false;
  applyTheme(s.theme ?? 'system');
  const pref = s.language ?? 'auto';
  if (pref === 'auto') localStorage.removeItem(LANG_KEY);
  else localStorage.setItem(LANG_KEY, pref);
  if (resolveLang(pref) !== getLang()) {
    location.reload();
    return true;
  }
  return false;
}
