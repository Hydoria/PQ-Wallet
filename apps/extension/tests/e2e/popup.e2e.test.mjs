// 弹窗钱包：在弹窗里解锁、切换网络和账户、看资产、收款、发送（确认仍在独立窗口）、看记录；长流程跳完整页面；权限收窄。
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { ACC0, ACC1, MNEMONIC, PASSWORD, launch, nextConfirm, pickNetwork, rpc, startAnvil } from './harness.mjs';

const tid = (id) => `[data-testid="${id}"]`;
let ctx, extId, anvil, wallet, popup, anvilId;
const ext = (p) => `chrome-extension://${extId}/${p}`;
const send = (page, msg) => page.evaluate((m) => chrome.runtime.sendMessage(m), msg);
const openPopup = async () => {
  const p = await ctx.newPage();
  await p.setViewportSize({ width: 380, height: 600 });
  await p.goto(ext('popup.html'));
  return p;
};

before(async () => {
  anvil = await startAnvil();
  ({ ctx, extId } = await launch(mkdtempSync(join(tmpdir(), 'pqw-popup-'))));
});
after(async () => {
  await ctx?.close();
  anvil?.stop?.();
});

test('P1 没有钱包：弹窗只给“创建或导入”，跳到完整页面', async () => {
  const first = await openPopup();
  const [full] = await Promise.all([ctx.waitForEvent('page'), first.click(tid('popup-setup'))]);
  await full.waitForLoadState('domcontentloaded');
  assert.match(full.url(), /\/wallet\.html/);
  wallet = full;
  await wallet.click(tid('go-import'));
  await wallet.fill(tid('phrase'), MNEMONIC);
  await wallet.fill(tid('pw'), PASSWORD);
  await wallet.fill(tid('pw2'), PASSWORD);
  await wallet.click(tid('import'));
  await wallet.click(tid('skip-auth'));
  await wallet.click(tid('start-testnet'));
  await wallet.waitForSelector(tid('tab-settings'));
  await wallet.click(tid('tab-settings'));
  await wallet.fill(tid('net-name'), 'Anvil');
  await wallet.fill(tid('net-rpc'), anvil.url);
  await wallet.fill(tid('net-chainid'), '31337');
  await wallet.click(tid('net-add'));
  await wallet.waitForFunction(() => document.querySelector('[data-testid="network"]')?.textContent?.includes('Anvil'));
  anvilId = await wallet.getAttribute(tid('network'), 'data-value');
  await send(wallet, { type: 'lock' });
});

test('P2 在弹窗里解锁，错误密码进不去', async () => {
  popup = await openPopup();
  await popup.fill(tid('unlock-pw'), 'wrong-password');
  await popup.click(tid('unlock'));
  await popup.waitForFunction(() => !document.querySelector('[data-testid="unlock"]')?.textContent?.includes('…'));
  await popup.waitForTimeout(500);
  assert.equal(await popup.$(tid('popup-app')), null);
  await popup.fill(tid('unlock-pw'), PASSWORD);
  await popup.click(tid('unlock'));
  await popup.waitForSelector(tid('popup-app'));
  await popup.waitForFunction(() => document.querySelector('[data-testid="native-balance"]')?.textContent?.includes('10000'), null, { timeout: 15_000 });
});

test('P3 布局不溢出 380×600，只有日常页签', async () => {
  const box = await popup.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));
  assert.ok(box.w <= 380 && box.h <= 600, JSON.stringify(box));
  for (const t of ['assets', 'send', 'receive', 'history']) assert.ok(await popup.$(tid(`tab-${t}`)), t);
  for (const t of ['settings', 'pq', 'audit', 'recipients', 'connections']) assert.equal(await popup.$(tid(`tab-${t}`)), null, t);
});

test('P4 收款：显示完整地址', async () => {
  await popup.click(tid('tab-receive'));
  await popup.waitForFunction((a) => document.body.innerText.replace(/\s/g, '').includes(a), ACC0);
});

test('P5 切换网络和账户', async () => {
  await pickNetwork(popup, 'btc:testnet');
  await popup.waitForFunction(() => document.querySelector('[data-testid="network"]')?.getAttribute('data-value') === 'btc:testnet');
  assert.equal(await popup.$(tid('btc-esplora')), null, '弹窗里不能改索引服务');
  await pickNetwork(popup, anvilId);
  await popup.waitForFunction((v) => document.querySelector('[data-testid="network"]')?.getAttribute('data-value') === v, anvilId);
  await send(wallet, { type: 'addAccount' });
  await popup.reload();
  await popup.waitForSelector(tid('popup-app'));
  await popup.click(tid('account'));
  assert.equal(await popup.$(tid('menu-add-account')), null, '弹窗里不能加账户');
  await popup.click('[data-acct="a:1"]');
  await popup.click(tid('tab-receive'));
  await popup.waitForFunction((a) => document.body.innerText.replace(/\s/g, '').includes(a), ACC1);
  await popup.click(tid('account'));
  await popup.click('[data-acct="a:0"]');
});

test('P6 发送：弹窗发起，独立确认窗口批准，上链后记录里能看到', async () => {
  await popup.click(tid('tab-send'));
  await popup.fill(tid('send-to'), ACC1);
  await popup.fill(tid('send-amount'), '1.25');
  const c = await nextConfirm(ctx, () => popup.click(tid('send-submit')), popup);
  await c.waitForSelector(tid('risk-level'));
  for (const cb of await c.$$('[data-testid^="ack-"]')) await cb.check();
  if (await c.$(tid('tail-input'))) await c.fill(tid('tail-input'), ACC1.slice(-4));
  await c.waitForSelector(`${tid('approve')}:not([disabled])`, { timeout: 15_000 });
  await c.click(tid('approve'));
  const pw = await c.waitForSelector(tid('confirm-password'), { timeout: 5_000 }).catch(() => null);
  if (pw) {
    await pw.fill(PASSWORD);
    await c.click(tid('approve'));
  }
  await c.waitForSelector(`${tid('result')}, ${tid('error')}`, { timeout: 30_000 });
  assert.ok(await c.$(tid('result')), await c.evaluate(() => document.body.innerText));
  // 真实弹窗在确认窗口出现时会关掉：重新打开后记录还在
  await popup.close();
  popup = await openPopup();
  await popup.waitForSelector(tid('popup-app'));
  await popup.click(tid('tab-history'));
  await popup.waitForSelector('[data-testid="history-row"][data-status="finalized"]', { timeout: 60_000 });
  assert.match(await popup.evaluate(() => document.body.innerText), /1\.25/);
  const bal = BigInt(await rpc(anvil.url, 'eth_getBalance', [ACC1, 'latest']));
  assert.equal(bal, 10000n * 10n ** 18n + 125n * 10n ** 16n);
});

test('P7 权限：弹窗发不出敏感请求', async () => {
  for (const type of ['exportMnemonic', 'exportBackup', 'resetWallet', 'changePassword', 'setSettings', 'addAccount', 'addNetwork', 'approve', 'safeSign', 'safePropose', 'safeManage', 'btcImportPsbt', 'audit']) {
    const r = await send(popup, { type, password: PASSWORD, confirm: 'RESET' });
    assert.ok(r?.error, `${type} 应被拒绝`);
  }
  const st = await send(wallet, { type: 'state' });
  assert.match(JSON.stringify(st), /"exists":true/, '钱包仍在');
  // 弹窗切比特币网络时带的索引服务地址被忽略
  await send(popup, { type: 'setBtcConfig', config: { network: 'testnet', esploraUrl: 'https://evil.example.com' } });
  const cfg = await send(popup, { type: 'btcConfig' });
  assert.match(JSON.stringify(cfg), /testnet/);
  assert.doesNotMatch(JSON.stringify(cfg), /evil\.example\.com/);
});

test('P8 更多菜单：锁定后回到解锁页；英文暗色下无中文残留、不溢出', async () => {
  await popup.click(tid('popup-more'));
  await popup.click(tid('lock'));
  await popup.waitForSelector(tid('unlock-pw'));
  await popup.fill(tid('unlock-pw'), PASSWORD);
  await popup.click(tid('unlock'));
  await popup.waitForSelector(tid('popup-app'));
  await send(wallet, { type: 'setSettings', patch: { language: 'en', theme: 'dark' } });
  await popup.reload();
  await popup.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark' && document.documentElement.lang.startsWith('en') && !!document.querySelector('[data-testid="popup-app"]'), null, { timeout: 15_000 });
  for (const t of ['assets', 'send', 'receive', 'history']) {
    await popup.click(tid(`tab-${t}`));
    await popup.waitForTimeout(500);
    const text = await popup.evaluate(() => document.body.innerText);
    assert.doesNotMatch(text, /[一-鿿]/, `${t}: ${text.match(/[一-鿿].{0,20}/)?.[0]}`);
    const w = await popup.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(w <= 380, `${t} 宽度 ${w}`);
  }
});
