// 中英两种界面语言。源码里写中文原文，英文在 lib/i18n/en.ts 里按原文查表：
//   tr('还差 {n} 个签名', { n })
// 中文界面直接用原文；英文界面查不到译文时退回中文原文（单元测试保证不会缺）。
// 界面页的语言在加载时确定，切换后整页重载；后台在每次处理消息前按设置更新。
import { EN } from './i18n/en';

export type Lang = 'zh' | 'en';
export type LangPref = 'auto' | Lang;
export const LANG_KEY = 'pqw.lang';

function systemLang(): Lang {
  const n = typeof navigator !== 'undefined' && typeof navigator.language === 'string' ? navigator.language : 'zh';
  return n.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export function resolveLang(pref: unknown, browser?: string): Lang {
  if (pref === 'zh' || pref === 'en') return pref;
  return browser === undefined ? systemLang() : /^zh\b/i.test(browser) ? 'zh' : 'en';
}

function initial(): Lang {
  try {
    if (typeof localStorage !== 'undefined') return resolveLang(localStorage.getItem(LANG_KEY));
  } catch {
    /* 后台没有 localStorage */
  }
  return systemLang();
}

let lang: Lang = initial();

export function getLang(): Lang {
  return lang;
}

export function setLang(l: Lang) {
  lang = l;
}

/** 数字与日期格式用的区域代码 */
export function locale(): string {
  return lang === 'zh' ? 'zh-CN' : 'en-US';
}

export type Params = Record<string, string | number | bigint | null | undefined>;

function fill(s: string, p?: Params): string {
  if (!p) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (Object.prototype.hasOwnProperty.call(p, k) ? String(p[k]) : m));
}

/** 同一句中文在不同位置要译成不同英文时，原文后面加“##位置”区分，例如 tr('收款人##nav')；显示中文时去掉。 */
const plain = (zh: string) => { const i = zh.indexOf('##'); return i < 0 ? zh : zh.slice(0, i); };

export function tr(zh: string, params?: Params): string {
  return trIn(lang, zh, params);
}

/** 指定语言取词（备份文件等需要固定语言的地方） */
export function trIn(l: Lang, zh: string, params?: Params): string {
  // 只查语言包自己的条目（不走原型链）
  return fill(l === 'zh' || !Object.prototype.hasOwnProperty.call(EN, zh) ? plain(zh) : EN[zh]!, params);
}

/** 标记一条要翻译的原文但不立即取词（模块加载时语言可能还没确定，例如后台）。 */
export const trKey = (zh: string): string => zh;

/** 原文表 → 每次读取时按当前语言取词的表。表里的值用 trKey 标记。 */
export function lazyTr<K extends string | number>(m: Record<K, string>): Record<K, string> {
  return new Proxy(m, {
    get: (o, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? tr((o as Record<string, string>)[k]!) : undefined),
  });
}
