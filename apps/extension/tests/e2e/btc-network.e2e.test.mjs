import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MNEMONIC, PASSWORD, launch, pickNetwork, startServer, mockEsplora } from './harness.mjs';
let ctx, extId, wallet, server;
const profile = mkdtempSync(join(tmpdir(), 'pqw-btc-network-'));
const mock = mockEsplora({ autoRegister: true });
let down = true;
const send = (p, m) => p.evaluate((m) => chrome.runtime.sendMessage(m), m);
const tid = (s) => `[data-testid="${s}"]`;
before(async () => {
  server = await startServer({ esplora: { handle: (...args) => down ? { status: 429, text: 'rate limited' } : mock.handle(...args) } });
  ({ ctx, extId } = await launch(profile));
  wallet = await ctx.newPage();
  await wallet.goto(`chrome-extension://${extId}/wallet.html`);
  assert.equal((await send(wallet, { type: 'importWallet', phrase: MNEMONIC, password: PASSWORD })).error, undefined);
  await send(wallet, { type: 'addAccount' });
  await send(wallet, { type: 'setBtcConfig', config: { network: 'regtest', esploraUrl: `${server.url}/esplora` } });
  await wallet.reload();
  await pickNetwork(wallet, 'btc:regtest');
});
after(async () => { await ctx?.close(); server?.stop(); rmSync(profile, { recursive: true, force: true }); });

test('比特币索引失败时仍可收款，账户菜单显示各自 BTC 地址而非 EVM 地址', async () => {
  await wallet.waitForSelector(tid('btc-receive-offline'));
  // 限流不是权限问题：钱包已有访问权限时不出现“授权访问”，而是说明原因
  await wallet.waitForSelector(tid('btc-index-hint'));
  assert.equal(await wallet.$(tid('btc-grant')), null, '索引服务有回应（429）时不应要求授权');
  assert.match(await wallet.textContent('body'), /请求过多/);
  assert.match(await wallet.textContent(tid('btc-receive-offline')), /^bcrt1q/);
  await wallet.click(tid('account'));
  const addresses = [];
  for (const i of [0, 1]) {
    const s = `[data-acct="a:${i}"] [data-testid="btc-account-address-${i}"]`;
    await wallet.waitForFunction((s) => document.querySelector(s)?.getAttribute('title')?.startsWith('bcrt1q'), s);
    addresses.push(await wallet.getAttribute(s, 'title'));
    assert.doesNotMatch(await wallet.textContent(`[data-acct="a:${i}"]`), /0x[0-9a-f]/i);
  }
  assert.notEqual(addresses[0], addresses[1]);
  await wallet.click('[data-acct="a:1"]');
  await wallet.waitForFunction((a) => document.querySelector('[data-testid="btc-receive-offline"]')?.textContent === a, addresses[1]);
});

test('索引恢复后可查询余额；发送页账户切换清除旧收款人和金额', async () => {
  down = false;
  await wallet.locator('button[title="刷新"]').click();
  await wallet.waitForSelector(tid('btc-receive-p2wpkh'));
  assert.match(await wallet.textContent(tid('btc-balance')), /^0 BTC$/);
  assert.equal(await wallet.$(tid('btc-grant')), null);
  await wallet.click(tid('tab-send'));
  await wallet.fill(tid('btc-to'), 'bcrt1qtest');
  await wallet.fill(tid('btc-amount'), '1');
  await wallet.click(tid('account'));
  await wallet.click('[data-acct="a:0"]');
  assert.equal(await wallet.inputValue(tid('btc-to')), '');
  assert.equal(await wallet.inputValue(tid('btc-amount')), '');
});

test('主网/测试网及弹窗账户菜单都使用对应的比特币地址', async () => {
  for (const [network, prefix] of [['bitcoin', 'bc1q'], ['testnet', 'tb1q'], ['signet', 'tb1q']]) {
    await pickNetwork(wallet, `btc:${network}`);
    await wallet.waitForFunction((p) => document.querySelector('[data-testid="account"] [data-testid="btc-account-address-0"]')?.getAttribute('title')?.startsWith(p), prefix);
  }
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 380, height: 600 });
  await popup.goto(`chrome-extension://${extId}/popup.html`);
  await popup.click(tid('account'));
  await popup.waitForFunction(() => document.querySelector('[data-acct="a:1"] [data-testid="btc-account-address-1"]')?.getAttribute('title')?.startsWith('tb1q'));
  assert.doesNotMatch(await popup.textContent('[data-acct="a:1"]'), /0x[0-9a-f]/i);
  await popup.close();
  await pickNetwork(wallet, 'eip155:1');
  await wallet.waitForSelector('[data-testid="network"][data-value="eip155:1"]');
  await wallet.click(tid('account'));
  assert.match(await wallet.textContent('[data-acct="a:0"]'), /0x/);
});

test('索引服务连不上（没有任何回应）且钱包没有该地址权限时，才出现“授权访问”；仍给出本机推导的收款地址', async () => {
  await send(wallet, { type: 'setBtcConfig', config: { network: 'regtest', esploraUrl: 'http://127.0.0.1:9/esplora' } });
  await wallet.reload();
  await pickNetwork(wallet, 'btc:regtest');
  await wallet.click(tid('tab-assets'));
  await wallet.waitForSelector(tid('btc-index-hint'));
  await wallet.waitForSelector(tid('btc-receive-offline'));
  await wallet.waitForSelector(tid('btc-grant'));
  assert.match(await wallet.textContent(tid('btc-access')), /127\.0\.0\.1/);
});
