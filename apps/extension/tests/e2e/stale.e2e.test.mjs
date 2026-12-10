// 后台是旧版本、页面文件是新版本：页面要明说并给出重新加载按钮，不能点了没反应。
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { CHROME, EXT } from './harness.mjs';

const tid = (id) => `[data-testid="${id}"]`;
const start = async (patch) => {
  const ext = mkdtempSync(join(tmpdir(), 'pqw-stale-ext-'));
  cpSync(EXT, ext, { recursive: true });
  const file = join(ext, 'background.js');
  writeFileSync(file, patch(readFileSync(file, 'utf8')));
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'pqw-stale-')), { executablePath: CHROME, headless: false, locale: 'zh-CN', args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-first-run', '--lang=zh-CN'] });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  return { ctx, url: (p) => `chrome-extension://${new URL(sw.url()).host}/${p}` };
};

test('后台版本与页面一致：不提示，按钮可用', async () => {
  const { ctx, url } = await start((s) => s);
  const w = await ctx.newPage();
  await w.goto(url('wallet.html'));
  await w.waitForSelector(tid('toggle-theme'));
  await w.waitForTimeout(800);
  assert.equal(await w.$(tid('stale-banner')), null);
  const before = await w.getAttribute(tid('toggle-theme'), 'data-theme-now');
  await w.click(tid('toggle-theme'));
  await w.waitForFunction((b) => document.querySelector('[data-testid="toggle-theme"]')?.getAttribute('data-theme-now') !== b, before);
  await ctx.close();
});

test('后台是旧版本：钱包页、对话页、弹窗都提示重新加载；点主题按钮不再悄悄失败', async () => {
  // 旧后台：构建编号不同，也不认识后来才加的 setUiPrefs
  const { ctx, url } = await start((s) => {
    assert.match(s, /b-[0-9a-f]{16}/, '后台里应带有构建编号');
    return s.replace(/b-[0-9a-f]{16}/g, 'b-0000000000000000').replaceAll('setUiPrefs', 'setUiPrefsOLD');
  });
  for (const page of ['wallet.html', 'chat.html', 'popup.html']) {
    const p = await ctx.newPage();
    await p.goto(url(page));
    await p.waitForSelector(tid('stale-banner'));
    assert.ok(await p.isVisible(tid('stale-reload')), page);
    await p.close();
  }
  const w = await ctx.newPage();
  await w.goto(url('wallet.html'));
  await w.waitForSelector(tid('toggle-theme'));
  await w.click(tid('toggle-theme'), { force: true });
  await w.waitForSelector(tid('stale-banner'));
  await ctx.close();
});
