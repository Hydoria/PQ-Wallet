// 语言与主题端到端：默认跟随浏览器，设置里切换后立即生效并记住，后台生成的文字也跟着换。
// 运行：pnpm build && node --test tests/e2e/prefs.e2e.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MNEMONIC, PASSWORD, launch } from './harness.mjs';

let ctx, extId, wallet;
const profileDir = mkdtempSync(join(tmpdir(), 'pqw-prefs-'));
const ext = (p) => `chrome-extension://${extId}/${p}`;
const tid = (id) => `[data-testid="${id}"]`;
const bg = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const luminance = (rgb) => { const [r, g, b] = rgb.match(/\d+/g).map(Number); return (r * 299 + g * 587 + b * 114) / 1000; };

before(async () => {
  ({ ctx, extId } = await launch(profileDir));
});
after(async () => {
  await ctx?.close();
  rmSync(profileDir, { recursive: true, force: true });
});

test('浏览器是中文时默认中文；导入钱包', async () => {
  wallet = await ctx.newPage();
  await wallet.goto(ext('wallet.html'));
  await wallet.waitForSelector(tid('go-import'));
  assert.match(await wallet.textContent('body'), /欢迎使用 PQ Wallet/);
  assert.equal(await wallet.getAttribute('html', 'lang'), 'zh-CN');
  // 欢迎页右上角就有主题和语言按钮；没有钱包时也能切换
  await wallet.waitForSelector(tid('toggle-lang'));
  const before = luminance(await bg(wallet));
  await wallet.click(tid('toggle-theme'));
  await wallet.waitForFunction((b) => { const [r, g, bl] = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number); return Math.abs((r * 299 + g * 587 + bl * 114) / 1000 - b) > 60; }, before);
  await wallet.click(tid('toggle-theme'));
  await wallet.click(tid('go-import'));
  await wallet.fill(tid('phrase'), MNEMONIC);
  await wallet.fill(tid('pw'), PASSWORD);
  await wallet.fill(tid('pw2'), PASSWORD);
  await wallet.click(tid('import'));
  await wallet.click(tid('skip-auth'));
  await wallet.click(tid('start-testnet'));
  await wallet.waitForSelector(tid('tab-settings'), { timeout: 60_000 });
});

test('设置底部显示 Manifest 版本、本地构建编号和项目链接', async () => {
  await wallet.click(tid('tab-settings'));
  const about = wallet.locator('#set-about');
  assert.equal(await about.locator('h3').innerText(), '关于 PQ Wallet');
  assert.equal(await about.locator(tid('wallet-version')).innerText(), await wallet.evaluate(() => chrome.runtime.getManifest().version));
  await about.locator(tid('wallet-build')).waitFor({ timeout: 5000 });
  assert.match(await about.locator(tid('wallet-build')).innerText(), /^b-[0-9a-f]{16}$/);
  const repo = 'https://github.com/Hydoria/PQ-Wallet';
  assert.deepEqual(await about.locator('a').evaluateAll(links => links.map(a => a.href)), [repo, repo + '/blob/main/PRIVACY.md']);
  assert.match(await about.innerText(), /隐私政策/);
});

test('切到英文：本页立即变英文，刷新后仍是英文，没有残留中文', async () => {
  await wallet.click(tid('tab-settings'));
  await wallet.selectOption(tid('set-language'), 'en');
  await wallet.waitForFunction(() => document.documentElement.lang === 'en' && /Appearance & language/.test(document.body.textContent));
  assert.match(await wallet.locator('#set-about').innerText(), /About PQ Wallet[\s\S]*Version[\s\S]*Build[\s\S]*Privacy Policy/);
  await wallet.reload();
  await wallet.waitForSelector(tid('tab-settings'));
  for (const t of ['assets', 'send', 'receive', 'history', 'recipients', 'connections', 'pq', 'audit', 'settings']) {
    await wallet.click(tid(`tab-${t}`));
    await wallet.waitForTimeout(400);
    // 右上角语言按钮上的“中”是有意用中文写的，去掉它自己那一处再查
    const text = await wallet.evaluate(() => document.body.innerText.replace(document.querySelector('[data-testid="toggle-lang"]')?.innerText ?? '\u0000', ''));
    // 语言选项“中文”用自己的文字写，是有意保留的
    const left = text.replace(/中文/g, '').match(/[\u3000-\u303f\uff00-\uffef\u4e00-\u9fff]+/g); // 汉字和中文标点都算
    assert.equal(left, null, `“${t}”页残留中文：${left?.slice(0, 5).join(' | ')}`);
  }
});

test('英文下弹出页、对话页也是英文；后台生成的文字（AI 能力说明）也是英文', async () => {
  const popup = await ctx.newPage();
  await popup.goto(ext('popup.html'));
  await popup.waitForSelector('[data-testid="popup-app"], [data-testid="unlock-pw"]');
  await popup.waitForTimeout(800);
  assert.doesNotMatch(await popup.evaluate(() => document.body.innerText), /[一-鿿]/);
  await popup.close();
  const chat = await ctx.newPage();
  await chat.goto(ext('chat.html'));
  await chat.waitForFunction(() => /AI assistant/.test(document.body.textContent));
  assert.equal(await chat.title(), 'PQ Wallet · Chat');
  const scope = await chat.evaluate(() => chrome.runtime.sendMessage({ type: 'aiScope' }));
  if (scope?.ok && scope.result?.current) assert.doesNotMatch(scope.result.current.abilities.join(''), /[一-鿿]/);
  await chat.close();
});

test('主题：暗色与亮色立即生效，背景明暗相反，刷新后记住；跟随系统时随系统变', async () => {
  await wallet.click(tid('tab-settings'));
  await wallet.selectOption(tid('set-theme'), 'dark');
  await wallet.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
  assert.ok(luminance(await bg(wallet)) < 60, `暗色背景应该是深色：${await bg(wallet)}`);
  await wallet.reload();
  await wallet.waitForSelector(tid('tab-settings'));
  assert.equal(await wallet.getAttribute('html', 'data-theme'), 'dark');
  // 文字与背景的明暗差足够（正文可读）
  const fg = await wallet.evaluate(() => getComputedStyle(document.body).color);
  assert.ok(luminance(fg) - luminance(await bg(wallet)) > 120, `暗色下正文对比不足：${fg} / ${await bg(wallet)}`);

  await wallet.click(tid('tab-settings'));
  await wallet.selectOption(tid('set-theme'), 'light');
  await wallet.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'light');
  assert.ok(luminance(await bg(wallet)) > 200, `亮色背景应该是浅色：${await bg(wallet)}`);

  await wallet.selectOption(tid('set-theme'), 'system');
  await wallet.waitForFunction(() => !document.documentElement.hasAttribute('data-theme'));
  await wallet.emulateMedia({ colorScheme: 'dark' });
  assert.ok(luminance(await bg(wallet)) < 60);
  await wallet.emulateMedia({ colorScheme: 'light' });
  assert.ok(luminance(await bg(wallet)) > 200);
});

test('切回中文；“跟随浏览器”回到浏览器语言', async () => {
  await wallet.selectOption(tid('set-language'), 'zh');
  await wallet.waitForFunction(() => document.documentElement.lang === 'zh-CN' && /外观与语言/.test(document.body.textContent));
  await wallet.selectOption(tid('set-language'), 'auto');
  await wallet.waitForTimeout(500);
  assert.match(await wallet.textContent('body'), /外观与语言/);
});

test('右上角按钮：钱包页、对话页、解锁页都有；点一下切换主题和语言，和设置里是同一份', async () => {
  const send = (p, m) => p.evaluate((m) => chrome.runtime.sendMessage(m), m);
  await wallet.click(tid('tab-assets'));
  // 主题
  const now = await wallet.getAttribute(tid('toggle-theme'), 'data-theme-now');
  const before = luminance(await bg(wallet));
  await wallet.click(tid('toggle-theme'));
  await wallet.waitForFunction((n) => document.querySelector('[data-testid="toggle-theme"]')?.getAttribute('data-theme-now') !== n, now);
  assert.ok(Math.abs(luminance(await bg(wallet)) - before) > 60, '背景明暗应反转');
  assert.equal((await send(wallet, { type: 'settings' })).result.theme, now === 'dark' ? 'light' : 'dark');
  await wallet.reload();
  await wallet.waitForSelector(tid('toggle-theme'));
  assert.notEqual(await wallet.getAttribute(tid('toggle-theme'), 'data-theme-now'), now, '刷新后记住');
  await wallet.click(tid('tab-settings'));
  assert.equal(await wallet.inputValue(tid('set-theme')), now === 'dark' ? 'light' : 'dark', '设置里显示同一个值');

  // 语言：按钮上写的是会换成的语言
  assert.equal((await wallet.textContent(tid('toggle-lang'))).trim(), 'EN');
  await wallet.click(tid('toggle-lang'));
  await wallet.waitForFunction(() => document.documentElement.lang === 'en' && /Appearance & language/.test(document.body.textContent));
  assert.equal((await wallet.textContent(tid('toggle-lang'))).trim(), '中');
  assert.equal(await wallet.inputValue(tid('set-language')), 'en');

  // 对话页也有，在那里切回中文
  const chat = await ctx.newPage();
  await chat.goto(ext('chat.html'));
  await chat.waitForSelector(tid('toggle-lang'));
  assert.equal(await chat.getAttribute('html', 'lang'), 'en');
  await chat.click(tid('toggle-lang'));
  await chat.waitForFunction(() => document.documentElement.lang === 'zh-CN');
  assert.equal((await send(chat, { type: 'settings' })).error !== undefined, true, '对话页仍然读不了、改不了其他设置');
  assert.ok((await send(chat, { type: 'setSettings', patch: { idleMinutes: 99 } })).error, '对话页不能改其他设置');
  await chat.close();

  // 这个消息只认主题和语言两项
  const idle = (await send(wallet, { type: 'settings' })).result.idleMinutes;
  await send(wallet, { type: 'setUiPrefs', theme: 'dark', idleMinutes: 99, patch: { idleMinutes: 99 }, web: { enabled: false } });
  const after = (await send(wallet, { type: 'settings' })).result;
  assert.equal(after.idleMinutes, idle);
  assert.notEqual(after.web?.enabled, false);
  assert.equal(after.theme, 'dark');
  await send(wallet, { type: 'setUiPrefs', theme: 'purple', language: 'fr' });
  assert.equal((await send(wallet, { type: 'settings' })).result.theme, 'dark', '不认识的值被忽略');
  assert.equal((await send(wallet, { type: 'settings' })).result.language, 'zh');

  // 弹窗没有这两个按钮，也发不了这个消息
  const pop = await ctx.newPage();
  await pop.goto(ext('popup.html'));
  await pop.waitForSelector(tid('popup-app'));
  assert.equal(await pop.$(tid('toggle-theme')), null);
  assert.ok((await send(pop, { type: 'setUiPrefs', theme: 'light' })).error);
  await pop.close();

  // 解锁页
  await wallet.reload();
  await wallet.waitForSelector(tid('lock'));
  await wallet.click(tid('lock'));
  await wallet.waitForSelector(tid('unlock-pw'));
  await wallet.waitForSelector(tid('toggle-theme'));
  await wallet.click(tid('toggle-theme'));
  await wallet.waitForFunction(() => document.querySelector('[data-testid="toggle-theme"]')?.getAttribute('data-theme-now') === 'light');
});
