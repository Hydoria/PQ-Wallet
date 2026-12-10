// 语言包完整性：代码里每条界面文字都有英文，占位符一致，首尾空格对应。
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { EN } from '@/lib/i18n/en';
import { resolveLang, setLang, tr, trIn } from '@/lib/i18n';

const ROOT = join(__dirname, '../..');
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(name) && !p.startsWith('lib/i18n')) out.push(p);
  }
  return out;
}
function keys(): Map<string, string> {
  const found = new Map<string, string>();
  const pat = /\btr(?:Key|In)?\(\s*(?:[a-zA-Z_.]+,\s*)?'((?:[^'\\]|\\.)*)'/g;
  for (const f of ['entrypoints', 'ui', 'lib', 'background', 'workers'].flatMap((d) => sources(d))) {
    for (const m of readFileSync(join(ROOT, f), 'utf8').matchAll(pat)) {
      const k = m[1]!.replace(/\\'/g, "'").replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
      if (!found.has(k)) found.set(k, f);
    }
  }
  return found;
}
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

afterEach(() => setLang('zh'));

test('每条界面文字都有英文译文', () => {
  const missing = [...keys()].filter(([k]) => !(k in EN)).map(([k, f]) => `${f}: ${k}`);
  expect(missing).toEqual([]);
});

test('译文的占位符与原文一致', () => {
  const bad = Object.entries(EN).filter(([zh, en]) => holes(zh) !== holes(en)).map(([zh]) => zh);
  expect(bad).toEqual([]);
});

test('语言包里没有代码已不再使用的条目', () => {
  const used = keys();
  expect(Object.keys(EN).filter((k) => !used.has(k))).toEqual([]);
});

test('英文译文里不残留中文（文件路径除外）', () => {
  const bad = Object.entries(EN).filter(([zh, en]) => /[一-鿿]/.test(en) && zh !== 'docs/hydoria/接入指南.md').map(([zh]) => zh);
  expect(bad).toEqual([]);
});

test('切换语言、占位符替换、缺译文时回退中文', () => {
  expect(tr('账户 {0}', { 0: 3 })).toBe('账户 3');
  setLang('en');
  expect(tr('账户 {0}', { 0: 3 })).toBe('Account 3');
  expect(tr('没有译文的句子')).toBe('没有译文的句子');
  expect(trIn('zh', '清除')).toBe('清除');
  expect(trIn('en', '清除')).toBe('Clear');
  // 同一句中文两种译法：原文后加 ##位置，中文显示时去掉
  expect(trIn('zh', '收款人##nav')).toBe('收款人');
  expect(trIn('en', '收款人##nav')).toBe('Recipients');
  expect(trIn('en', '收款人')).toBe('Recipient');
});

test('默认语言跟随浏览器：中文环境用中文，其余用英文', () => {
  expect(resolveLang('zh')).toBe('zh');
  expect(resolveLang('en')).toBe('en');
  expect(resolveLang('auto', 'zh-CN')).toBe('zh');
  expect(resolveLang('auto', 'zh-TW')).toBe('zh');
  expect(resolveLang('auto', 'en-US')).toBe('en');
  expect(resolveLang('auto', 'fr')).toBe('en');
});
