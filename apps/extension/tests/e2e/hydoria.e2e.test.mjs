import { roundTripPayload } from './harness.mjs';
// Hydoria 公链端到端：真实 Chrome 加载构建产物，模拟网关用官方 SDK 核对钱包提交的每个签名帧。
// 运行：pnpm build && node --test tests/e2e/hydoria.e2e.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ACC0, ACC1, MNEMONIC, PASSWORD, launch, loadCore, networkOptions, nextConfirm, pickAccount, pickNetwork } from './harness.mjs';
import { hydoriaPins, startHydoriaMock } from './hydoria-mock.mjs';
import * as sdk from '../../vendor/hydoria-sdk/index.js';

const E18 = 10n ** 18n;
let ctx, extId, wallet, gw;
const profileDir = mkdtempSync(join(tmpdir(), 'pqw-hyd-'));
const a0 = ACC0.toLowerCase();
const a1 = ACC1.toLowerCase();

before(async () => {
  gw = await startHydoriaMock({ funded: { [a0]: 100n * E18 } });
  ({ ctx, extId } = await launch(profileDir));
});

after(async () => {
  await ctx?.close();
  gw?.stop();
  rmSync(profileDir, { recursive: true, force: true });
});

const ext = (p) => `chrome-extension://${extId}/${p}`;
const tid = (id) => `[data-testid="${id}"]`;

async function tab(name) {
  await wallet.bringToFront();
  await wallet.click(tid(`tab-${name}`));
}

async function approveWithPassword(page, { tail } = {}) {
  await page.bringToFront();
  await page.waitForSelector(tid('risk-level'));
  for (const cb of await page.$$('[data-testid^="ack-"]')) await cb.check();
  if (tail) await page.fill(tid('tail-input'), tail);
  await page.waitForSelector(`${tid('approve')}:not([disabled])`, { timeout: 15_000 });
  await page.click(tid('approve'));
  const pw = await page.waitForSelector(tid('confirm-password'), { timeout: 5_000 }).catch(() => null);
  if (pw) {
    await pw.fill(PASSWORD);
    await page.click(tid('approve'));
  }
  await page.waitForSelector(`${tid('result')}, ${tid('error')}`, { timeout: 30_000 });
  const err = await page.$(tid('error'));
  if (err) throw new Error(`确认失败：${await err.textContent()}`);
  return page.textContent(tid('result'));
}

async function waitFor(fn, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('等待超时');
}

async function propose(fill) {
  await tab('hsend');
  await fill();
  return nextConfirm(ctx, () => wallet.click(tid('hydoria-submit')), wallet);
}

async function assertSendLayout(page) {
  const [tabs, form] = await Promise.all([
    page.locator('.hyd-send > [role="radiogroup"]').boundingBox(),
    page.locator('.hyd-send > .card').boundingBox(),
  ]);
  assert.ok(tabs && form);
  assert.equal(tabs.x, form.x);
  assert.equal(tabs.width, form.width);
}

test('H1 网络搜索过滤、离线草稿交接、切链清空及配置页往返', async () => {
  wallet = await ctx.newPage();
  await wallet.goto(ext('wallet.html'));
  await wallet.click(tid('go-import'));
  await wallet.fill(tid('phrase'), MNEMONIC);
  await wallet.fill(tid('pw'), PASSWORD);
  await wallet.fill(tid('pw2'), PASSWORD);
  await wallet.click(tid('import'));
  await wallet.click(tid('skip-auth'));
  await wallet.click(tid('start-testnet'));
  await wallet.waitForSelector(tid('tab-assets'));
  assert.equal((await networkOptions(wallet))[0][0], 'hyd:offline');
  await pickNetwork(wallet, 'hyd:offline');
  const popup = await ctx.newPage();
  await popup.setViewportSize({width: 380, height: 600});
  await popup.goto(ext('popup.html'));
  for (const page of [wallet, popup]) {
    await page.click(tid('tab-hassets'));
    await page.waitForSelector(tid('hydoria-balances'), {timeout: 5000});
    for (const selector of [tid('network'), '.hero-top', '[data-asset="HYDO"]']) {
      assert.equal(await page.getAttribute(selector + ' img', 'src'), '/networks/hydoria.svg');
    }
    assert.equal(await page.locator(tid('hydoria-config')).count(), 0);
    assert.equal(await page.textContent(tid('hydoria-total-HYDO')), '0');
    assert.equal(await page.textContent(tid('hydoria-total')), '0 HYDO');
    assert.equal(await page.getByText('未连接网络', {exact: true}).count(), 1);
    assert.ok(await page.isVisible(tid('hydoria-configure')));
    assert.equal(await page.locator('.hero .icon-btn').count(), 0);
    assert.equal(await page.locator('[data-domain]').count(), 0);
    assert.equal((await networkOptions(page))[0][0], 'hyd:offline');
    await page.click(tid('network'));
    for (const query of ['ethereum', '比特币', 'hYdOrIa']) {
      await page.fill('.menu-search', query);
      assert.ok(await page.locator('[data-net]').count());
      assert.equal(await page.locator('[data-net="hyd:add"]').count(), query === 'hYdOrIa' ? 1 : 0);
    }
    await page.keyboard.press('Escape');
    await page.click(tid('tab-hreceive'));
    assert.ok(await page.isVisible(tid('receive-copy')));
    assert.equal((await page.textContent(tid('receive-address'))).toLowerCase(), a0);
    if (page === wallet) {
      await page.click(tid('tab-hassets'));
      await page.click(tid('hydoria-move'));
      assert.ok(await page.isChecked(tid('hydoria-op-move')));
      await page.click(tid('tab-hassets'));
      await page.click(tid('tab-hsend'));
      assert.ok(await page.isChecked(tid('hydoria-op-transfer')));
    } else await page.click(tid('tab-hsend'));
    await assertSendLayout(page);
    await page.fill(tid('hydoria-to'), ACC1);
    await page.fill(tid('hydoria-amount'), '1');
    assert.ok(await page.isDisabled(tid('hydoria-submit')));
    await page.click(tid('hydoria-op-move'));
    await assertSendLayout(page);
    await page.selectOption(tid('hydoria-from'), 'perp');
    assert.ok(await page.isDisabled(tid('hydoria-submit')));
    await page.click(tid('tab-hhistory'));
    await page.getByText('还没有交易', {exact: true}).waitFor({timeout: 5000});
  }
  await popup.click(tid('tab-hsend'));
  await popup.click(tid('hydoria-op-move'));
  await popup.selectOption(tid('hydoria-from'), 'perp');
  await popup.fill(tid('hydoria-amount'), '2.75');
  const opened = ctx.waitForEvent('page', {timeout: 5000});
  await popup.click(tid('hydoria-configure'));
  const full = await opened;
  await full.waitForSelector(tid('hydoria-add'), {timeout: 8000});
  assert.equal(full.url(), ext('wallet.html#hdev'));
  await full.click(tid('tab-hsend'));
  assert.equal(await full.inputValue(tid('hydoria-amount')), '2.75');
  assert.equal(await full.inputValue(tid('hydoria-from')), 'perp');
  assert.ok(await full.isDisabled(tid('hydoria-submit')));
  await pickNetwork(full, 'eip155:1');
  await full.waitForSelector(tid('tab-assets'), {timeout: 5000});
  await pickNetwork(full, 'hyd:offline');
  await full.click(tid('tab-hsend'));
  assert.equal(await full.inputValue(tid('hydoria-amount')), '');
  assert.ok(await full.isChecked(tid('hydoria-op-transfer')));
  await full.close();
  await popup.close();
  await tab('hsend');
  await wallet.fill(tid('hydoria-to'), ACC1);
  await wallet.fill(tid('hydoria-amount'), '1.25');
  await tab('hdev');
  await tab('hsend');
  assert.equal(await wallet.inputValue(tid('hydoria-to')), ACC1);
  await pickNetwork(wallet, 'hyd:add');
  await wallet.waitForSelector(tid('hydoria-add'));
  assert.ok(await wallet.isVisible(tid('tab-hdev')));
});

test('H2 链身份与网关不一致时拒绝添加', async () => {
  await wallet.fill(tid('hydoria-config'), JSON.stringify(gw.config({ chainDomain: hydoriaPins(9).chainDomain })));
  await wallet.click(tid('hydoria-save'));
  await wallet.waitForSelector('[data-testid="hydoria-add"] [role="alert"]');
  assert.match(await wallet.textContent('[data-testid="hydoria-add"] [role="alert"]'), /链身份/);
});

test('首次连接服务未启动时不提示授权，修改配置后清除重试入口', async () => {
  const offline = await startHydoriaMock();
  offline.stop();
  await wallet.fill(tid('hydoria-config'), JSON.stringify(offline.config()));
  await wallet.click(tid('hydoria-save'));
  const message = await wallet.innerText(tid('hydoria-down'), { timeout: 6000 });
  assert.match(message, /服务未响应/);
  assert.ok(message.includes(offline.url));
  assert.equal(await wallet.locator(tid('hydoria-grant-btn')).count(), 0);
  await wallet.fill(tid('hydoria-config'), JSON.stringify(gw.config()));
  assert.equal(await wallet.locator(tid('hydoria-retry')).count(), 0);
});

test('H3 “从网关读取”只填写网关报告的值，nativeAsset 仍需官方配置', async () => {
  await wallet.fill(tid('hydoria-config'), JSON.stringify({ name: '探测', gateway: gw.url }));
  await wallet.click(tid('hydoria-probe'));
  await wallet.waitForSelector(tid('hydoria-probe-result'));
  const cfg = JSON.parse(await wallet.inputValue(tid('hydoria-config')));
  assert.equal(cfg.chainDomain, gw.pins.chainDomain);
  assert.equal(cfg.evmChainId, gw.pins.evmChainId);
  assert.equal(cfg.nativeAsset, undefined);
  assert.match(await wallet.textContent(tid('hydoria-probe-result')), /nativeAsset/);
});

test('H4 配置失败重试后恢复草稿，显示有余额的资金域并添加 EVM 网络', async () => {
  await wallet.fill(tid('hydoria-config'), JSON.stringify(gw.config({ name: 'Test Hydoria' })));
  await wallet.click(tid('hydoria-save'));
  await wallet.waitForSelector(tid('hydoria-amount'), {timeout: 5000});
  assert.equal(await wallet.inputValue(tid('hydoria-amount')), '1.25');
  assert.equal(await wallet.inputValue(tid('hydoria-to')), ACC1);
  await tab('hassets');
  await tab('hsend');
  assert.equal(await wallet.inputValue(tid('hydoria-amount')), '');
  await tab('hassets');
  await wallet.waitForSelector(tid('hydoria-balances'), { timeout: 15_000 });
  assert.match(await wallet.textContent(tid('hydoria-bal-native')), /^100$/);
  assert.equal(await wallet.locator('.hero-body .label').innerText(), '总余额');
  assert.equal(await wallet.locator(tid('hydoria-configure')).count(), 0);
  assert.ok(await wallet.locator('.hero .icon-btn').isVisible());
  assert.equal(await wallet.locator('[data-domain]').count(), 1, '余额为 0 的资金域不显示');
  assert.match((await wallet.textContent(tid('hydoria-address'))).toLowerCase(), new RegExp(a0.slice(2)));
  assert.equal(await wallet.locator(tid('hydoria-mode')).count(), 0, '普通账户不显示状态说明');
  await wallet.click(tid('hydoria-receive'));
  assert.equal((await wallet.textContent(tid('receive-address'))).toLowerCase(), a0);
  const opts = await networkOptions(wallet);
  assert.equal(opts[0][0], 'hyd:hydoria:' + gw.pins.evmChainId);
  assert.ok(opts.some(([v, t]) => v === `eip155:${gw.pins.evmChainId}` && /EVM/.test(t)), JSON.stringify(opts));
  assert.equal(await wallet.getAttribute(tid('network'), 'data-value'), `hyd:hydoria:${gw.pins.evmChainId}`);
});

test('Hydoria identity survives binary recovery without the gateway', async () => {
  const file = await wallet.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'exportBackup' })).result);
  const restored = await roundTripPayload(file);
  const pins = restored.paths.filter(x => x.family === 'hydoria');
  assert.equal(pins.length, 1);
  for (const field of ['evmChainId','chainDomain','protocolDomain','nativeAsset']) assert.deepEqual(pins[0][field], gw.pins[field]);
  assert(!JSON.stringify(restored).includes(gw.url));
});

test('H5 Native 转账：确认窗口独立解码并显示金额、收款人、请求 ID；网关核对签名后执行', async () => {
  const page = await propose(async () => {
    await wallet.click(tid('hydoria-op-transfer'));
    await wallet.fill(tid('hydoria-to'), ACC1);
    await wallet.fill(tid('hydoria-amount'), '1.5');
  });
  await page.waitForSelector(tid('action'));
  assert.match(await page.textContent(tid('action')), /Native 账本转账\s*1\.5 HYDO/);
  assert.match(await page.textContent(tid('network')), /Hydoria · Test Hydoria/);
  assert.ok(parseFloat(await page.textContent(tid('hydoria-total-debit'))) > 1.5);
  assert.equal(await page.getByTestId('hydoria-request').count(), 1);
  assert.equal(await page.getByTestId('hydoria-request').isVisible(), false);
  await page.locator('details.tech > summary').click();
  assert.ok(await page.getByTestId('hydoria-request').isVisible());
  assert.match(await page.innerText(tid('tech')), /账户 = 签名者/);
  const reqId = (await page.textContent(tid('hydoria-request'))).trim();
  assert.match(reqId, /^[0-9a-f]{64}$/);
  const codes = await page.$$eval('[data-code]', (xs) => xs.map((x) => x.getAttribute('data-code')));
  assert.ok(!codes.some((c) => ['DIGEST_MISMATCH', 'HYDORIA_BINDING', 'UNDECODABLE', 'ACCOUNT_MISMATCH'].includes(c)), codes.join());
  const r = await approveWithPassword(page, { tail: ACC1.slice(-4) });
  assert.match(r, /Hydoria 网关/);
  await waitFor(() => gw.balance('native', a1) === 15n * E18 / 10n);
  assert.equal(gw.balance('native', a0), 100n * E18 - 15n * E18 / 10n - 1000n);
  const s = gw.state.submissions.at(-1);
  assert.deepEqual(s.inspected.gas, { policyRevision: 4n, maximumUnits: 200000n });
  assert.equal(s.inspected.requestId, reqId);
  assert.equal(s.inspected.signer, a0);
  await tab('hhistory');
  await wallet.waitForSelector(`${tid('hydoria-history')} [data-state="executed"]`, { timeout: 15_000 });
  assert.match(await wallet.textContent(tid('hydoria-history')), /发送 至 0x7099…79c8.*Native-1\.5 HYDO已执行/i);
  await wallet.click(tid('hydoria-row'));
  assert.match((await wallet.textContent(tid('hydoria-detail'))).toLowerCase(), new RegExp(a1));
});

test('H6 移到 Spot、移到自己的 EVM 地址（账本版本递增，nonce 不重复）', async () => {
  let page = await propose(async () => {
    await wallet.click(tid('hydoria-op-move'));
    await wallet.selectOption(tid('hydoria-domain'), 'spot');
    await wallet.fill(tid('hydoria-amount'), '2');
  });
  assert.match(await page.textContent(tid('action')), /2 HYDO.*Spot/);
  await approveWithPassword(page);
  await waitFor(() => gw.balance('spot', a0) === 2n * E18);

  page = await propose(async () => {
    await wallet.click(tid('hydoria-op-move'));
    await wallet.selectOption(tid('hydoria-domain'), 'evm');
    await wallet.fill(tid('hydoria-amount'), '1');
  });
  assert.match(await page.textContent(tid('action')), /1 HYDO.*EVM/);
  assert.equal(await page.$(tid('tail-input')), null, '移到自己的 EVM 地址不需要尾号核对');
  await approveWithPassword(page);
  await waitFor(() => gw.balance('evm', a0) === E18);
  const subs = gw.state.submissions.filter((x) => x.inspected);
  assert.equal(subs.length, 3);
  assert.deepEqual(subs.map((x) => x.inspected.body.expectedRevision), [0n, 1n, 2n]);
  assert.equal(new Set(subs.map((x) => x.inspected.nonce)).size, 3);
  await tab('hassets');
  await waitFor(async () => /^1$/.test(await wallet.textContent(tid('hydoria-bal-evm'))));
  assert.match(await wallet.textContent(tid('hydoria-bal-spot')), /^2$/);
  assert.equal(gw.balance('native', a0), 955n * E18 / 10n - 3000n);
  assert.match(await wallet.textContent(tid('hydoria-bal-native')), /^95\.499999$/);
  assert.match(await wallet.textContent(tid('hydoria-total-HYDO')), /^98\.499999$/);
  assert.match(await wallet.textContent(tid('hydoria-total')), /^98\.499999 HYDO/);
  // 读取失败的域按 0 处理，不额外标记
  gw.state.failBalance = 'spot';
  try {
    await tab('hsend');
    await tab('hassets');
    await waitFor(async () => /^96\.499999$/.test(await wallet.textContent(tid('hydoria-total-HYDO'))));
    assert.deepEqual(await wallet.locator('[data-domain]').evaluateAll((els) => els.map((e) => e.dataset.domain)), ['native', 'evm']);
  } finally {
    delete gw.state.failBalance;
  }
});

test('H7 网关拒绝时记录显示中文原因，资产不变', async () => {
  gw.state.refuseNext = 'account_busy';
  const page = await propose(async () => {
    await wallet.click(tid('hydoria-op-move'));
    await wallet.selectOption(tid('hydoria-domain'), 'perp');
    await wallet.fill(tid('hydoria-amount'), '1');
  });
  await approveWithPassword(page);
  await tab('hhistory');
  await wallet.waitForSelector(`${tid('hydoria-history')} [data-state="refused"]`, { timeout: 15_000 });
  assert.match(await wallet.textContent(`${tid('hydoria-history')} [data-state="refused"]`), /账户正在处理上一笔请求/);
  assert.equal(gw.balance('perp', a0), 0n);
});

test('H8 网关改报另一条链的身份时，钱包拒绝读写', async () => {
  await tab('hassets');
  await wallet.waitForSelector(tid('hydoria-total-HYDO'));
  gw.state.report.chainDomain = hydoriaPins(7).chainDomain;
  await wallet.click('.hero.hyd button[title="刷新"]');
  await wallet.waitForSelector('[role="alert"]', { timeout: 15_000 });
  assert.match(await wallet.textContent('[role="alert"]'), /链身份/);
  assert.equal(await wallet.innerText(tid('hydoria-total')), '0 HYDO', '出错后不沿用旧余额');
  assert.equal(await wallet.innerText(tid('hydoria-total-HYDO')), '0');
  assert.ok(await wallet.isDisabled(tid('hydoria-go-transfer')));
  assert.ok(await wallet.isDisabled(tid('hydoria-move')));
  await tab('hsend');
  await wallet.click(tid('hydoria-op-transfer'));
  await wallet.fill(tid('hydoria-to'), ACC1);
  await wallet.fill(tid('hydoria-amount'), '1');
  await wallet.waitForSelector('[role="alert"]');
  assert.match(await wallet.textContent('[role="alert"]'), /链身份/);
  assert.equal(await wallet.isDisabled(tid('hydoria-submit')), true);
  const result = await wallet.evaluate(to => chrome.runtime.sendMessage({ type: 'hydoriaPropose', accountIndex: 0, op: 'transfer', to, amount: '1' }), ACC1);
  assert.match(JSON.stringify(result), /HYDORIA_PIN_MISMATCH/);
  gw.state.report.chainDomain = gw.pins.chainDomain;
});

test('H9 网络与开发页显示链身份并可切换到 EVM 域', async () => {
  await tab('hdev');
  await wallet.waitForSelector(tid('hydoria-network'));
  assert.equal((await wallet.textContent(tid('pin-chainDomain'))).trim(), gw.pins.chainDomain);
  // 已有网络时添加表单收起，点开才显示
  assert.equal(await wallet.locator(tid('hydoria-config')).count(), 0);
  await wallet.click(tid('hydoria-add-toggle'));
  await wallet.waitForSelector(tid('hydoria-config'));
  await pickNetwork(wallet, `eip155:${gw.pins.evmChainId}`);
  await wallet.waitForSelector(tid('tab-send'));
});

test('H10 DApp：hydoria_signNativeIntent 解码显示后签名，已签帧通过网关核对；hydoria_sendNativeIntent 由钱包提交；盲签 Action 提示看不到内容', async () => {
  await pickNetwork(wallet, 'hyd:hydoria:' + gw.pins.evmChainId);
  await wallet.waitForSelector(tid('tab-hassets'));
  const d = await ctx.newPage();
  await d.goto(`${gw.url}/dapp.html`);
  await d.waitForFunction(() => !!window.ethereum);
  const req = (method, params) => d.evaluate(([m, p]) => window.ethereum.request({ method: m, params: p }).then((r) => ({ r }), (e) => ({ code: e.code, message: e.message })), [method, params]);
  assert.equal((await req('hydoria_getNetwork')).code, 4100);
  const pending = req('eth_requestAccounts');
  const cw = await ctx.waitForEvent('page', { predicate: (p) => p.url().includes('connect=') });
  await cw.bringToFront();
  await cw.waitForSelector(`${tid('approve')}:not([disabled])`);
  assert.match(await cw.innerText(tid('connect-network')), /EVM 网络/);
  assert.match(await cw.innerText(tid('connect-hydoria')), /Hydoria 网络.*Test Hydoria/);
  if (process.env.SHOTS) await cw.screenshot({ path: `${process.env.SHOTS}/connect-hydoria.png` });
  await cw.click(tid('approve'));
  assert.deepEqual((await pending).r.map((a) => a.toLowerCase()), [a0]);
  const info = (await req('hydoria_getNetwork')).r;
  assert.equal(info.chainDomain, gw.pins.chainDomain);
  assert.equal(info.nativeAsset, gw.pins.nativeAsset);

  const domain = { evmChainId: BigInt(info.evmChainId), chainDomain: info.chainDomain };
  const intent = (control) => {
    const used = gw.state.nonces.get(a0) ?? [];
    return sdk.prepareNativeLedgerRequestV3({ domain, account: a0, nonce: sdk.nextNativeNonceV1(used.reduce((m, x) => (x > m ? x : m), 0n)), ledgerRevision: gw.state.revisions.get(a0) ?? 0n, fundsDomain: 'native', preconditions: {gas: {policyRevision: 4n, maximumUnits: 200000n}}, nativeAsset: info.nativeAsset, control });
  };

  // 只签名：网站拿回已签帧，自己提交
  const p1 = intent({ kind: 'ledger_transfer', assetId: info.nativeAsset, recipient: a1, amount: 3n * E18 });
  const sp = req('hydoria_signNativeIntent', [{ canonicalIntent: p1.canonicalIntent }]);
  let c = await ctx.waitForEvent('page', { predicate: (p) => p.url().includes('/confirm.html?plan=') });
  await c.waitForSelector(tid('action'));
  assert.match(await c.textContent(tid('action')), /Native 账本转账\s*3 HYDO/);
  assert.match(await c.textContent(tid('source')), /127\.0\.0\.1/);
  assert.match(await c.textContent(tid('hydoria-mode')), /只签名/);
  assert.equal((await c.textContent(tid('hydoria-request'))).trim(), p1.requestId);
  await approveWithPassword(c, { tail: ACC1.slice(-4) });
  const signed = (await sp).r;
  assert.equal(signed.requestId, p1.requestId);
  const checked = sdk.inspectSignedNativeIntentV2(signed.canonicalFrame, 2048, domain);
  assert.equal(checked.signer, a0);
  const before = gw.balance('native', a1);
  const res = await fetch(`${gw.url}/v3/lanes/native/actions`, { method: 'POST', body: Buffer.from(signed.canonicalFrame, 'hex') });
  assert.equal(res.status, 200);
  assert.equal(gw.balance('native', a1) - before, 3n * E18);

  // 钱包提交
  const p2 = intent({ kind: 'hydo_domain_transfer', to: 'perp', amount: E18 });
  const sendp = req('hydoria_sendNativeIntent', [p2.canonicalIntent]);
  c = await ctx.waitForEvent('page', { predicate: (p) => p.url().includes('/confirm.html?plan=') });
  await c.waitForSelector(tid('action'));
  assert.match(await c.textContent(tid('action')), /1 HYDO.*Perp/);
  await approveWithPassword(c);
  assert.match((await sendp).r.actionId, /^[0-9a-f]{64}$/);
  await waitFor(() => gw.balance('perp', a0) === E18);

  // 其他账户的意图：拒绝
  const other = sdk.prepareNativeLedgerRequestV3({ domain, account: a1, nonce: sdk.nextNativeNonceV1(0n), ledgerRevision: 0n, fundsDomain: 'native', control: { kind: 'hydo_domain_transfer', to: 'spot', amount: 1n } });
  assert.equal((await req('hydoria_signNativeIntent', [other.canonicalIntent])).code, 4100);

  // 通过 eth_signTypedData_v4 盲签 Action：提示看不到内容，不标高危
  const td = JSON.stringify(sdk.nativeIntentTypedDataV2(intent({ kind: 'hydo_domain_transfer', to: 'spot', amount: 1n })));
  const blind = req('eth_signTypedData_v4', [ACC0, td]);
  c = await ctx.waitForEvent('page', { predicate: (p) => p.url().includes('/confirm.html?plan=') });
  await c.waitForSelector(tid('risk-level'));
  assert.ok(await c.$('[data-code="HYDORIA_BLIND_ACTION"]'));
  assert.equal(await c.textContent(tid('risk-level')), '升高');
  await c.click(tid('reject'));
  assert.equal((await blind).code, 4001);
});

test('跨窗口切换 Hydoria 网络后，完整页和连接确认与网站读取结果一致', async () => {
  const other = await startHydoriaMock({ pins: { ...hydoriaPins(2), evmChainId: gw.pins.evmChainId + 1 } });
  const popup = await ctx.newPage();
  const d = await ctx.newPage();
  try {
    const config = other.config({ name: 'Second Hydoria', evmRpc: undefined });
    const add = await wallet.evaluate(config => chrome.runtime.sendMessage({ type: 'hydoriaAddNetwork', config }), config);
    assert.equal(add.error, undefined);
    await wallet.reload();
    await wallet.waitForSelector(`[data-value="hyd:hydoria:${other.pins.evmChainId}"]`);
    await d.goto(other.url + '/dapp.html');
    await d.waitForFunction(() => !!window.ethereum);
    const win = ctx.waitForEvent('page', { predicate: p => p.url().includes('connect=') });
    const pending = d.evaluate(() => window.ethereum.request({ method: 'eth_requestAccounts' }).catch(() => []));
    const c = await win;
    assert.match(await c.innerText(tid('connect-hydoria')), /Second Hydoria/);
    await popup.goto(ext('popup.html'));
    await popup.bringToFront();
    await pickNetwork(popup, 'hyd:hydoria:' + gw.pins.evmChainId);
    const selected = `[data-value="hyd:hydoria:${gw.pins.evmChainId}"]`;
    await popup.waitForSelector(selected);
    await tab('hreceive');
    await wallet.waitForSelector(selected, { timeout: 5000 });
    await c.bringToFront();
    await c.locator(tid('connect-hydoria')).filter({ hasText: 'Test Hydoria' }).waitFor({ timeout: 5000 });
    if (process.env.SHOTS) await c.screenshot({ path: process.env.SHOTS + '/network-refresh.png' });
    await c.click(tid('approve'));
    assert.deepEqual(await pending, [ACC0]);
    assert.equal((await d.evaluate(() => window.ethereum.request({ method: 'hydoria_getNetwork' }))).chainDomain, gw.pins.chainDomain);
  } finally {
    await popup.close();
    await d.close();
    await wallet.evaluate(id => chrome.runtime.sendMessage({ type: 'hydoriaRemoveNetwork', id }), 'hydoria:' + other.pins.evmChainId);
    other.stop();
  }
});

const sub0 = sdk.subAccountAddressV1(a0, 0);
const pick = (sub) => wallet.selectOption(tid('hydoria-picker'), String(sub));

test('A1 开立子账户、改名、转入 HYDO，再由主账户签名从子账户转出', async () => {
  await pickNetwork(wallet, 'hyd:hydoria:' + gw.pins.evmChainId);
  await tab('haccounts');
  if (process.env.SHOTS) { await wallet.waitForTimeout(500); await wallet.screenshot({ path: `${process.env.SHOTS}/accounts-empty.png` }); }
  // H6 移过去的 1 HYDO 还在 EVM 域，改为多签前要提醒
  await wallet.click(tid('ha-multisig'));
  await wallet.click(tid('ms-setup'));
  assert.match(await wallet.textContent(tid('ms-evm')), /1 HYDO/);
  assert.equal(await wallet.locator(tid('ms-evm-unknown')).count(), 0);
  if (process.env.SHOTS) await wallet.screenshot({ path: `${process.env.SHOTS}/setup-evm.png` });
  await wallet.keyboard.press('Escape');
  gw.state.failBalance = 'evm';
  try {
    await wallet.click(tid('ms-setup'));
    assert.match(await wallet.innerText(tid('ms-evm-unknown')), /未能完整核实 EVM 余额/);
    assert.equal(await wallet.locator(tid('ms-evm')).count(), 0);
    if (process.env.SHOTS) await wallet.screenshot({ path: `${process.env.SHOTS}/setup-evm-unknown.png` });
    await wallet.keyboard.press('Escape');
  } finally {
    delete gw.state.failBalance;
  }
  await wallet.click(tid('ha-subs'));
  await wallet.click(tid('sub-new'));
  await wallet.fill(tid('sub-name'), '超过三十二个字节的名称一定不能提交');
  assert.ok(await wallet.isDisabled(tid('sub-submit')));
  await wallet.fill(tid('sub-name'), 'First');
  let page = await nextConfirm(ctx, () => wallet.click(tid('sub-submit')), wallet);
  assert.match(await page.textContent(tid('hydoria-manage')), /First.*子账户 0/);
  assert.match(await page.innerText(tid('hydoria-total-debit')), /^0(\.\d+)? HYDO$/);
  await approveWithPassword(page);
  await waitFor(() => gw.state.subs.get(a0)?.get(0) === 'First');
  await wallet.bringToFront();
  await wallet.waitForSelector('[data-sub-row="0"]');

  await wallet.click(tid('sub-rename'));
  await wallet.fill(tid('sub-name'), 'Alpha');
  page = await nextConfirm(ctx, () => wallet.click(tid('sub-submit')), wallet);
  assert.match(await page.textContent(tid('hydoria-manage')), /First → Alpha/);
  await approveWithPassword(page);
  await waitFor(() => gw.state.subs.get(a0).get(0) === 'Alpha');
  assert.equal(gw.state.subs.get(a0).size, 1);

  await wallet.bringToFront();
  await tab('hsend');
  await wallet.fill(tid('hydoria-to'), sub0);
  await wallet.fill(tid('hydoria-amount'), '3');
  page = await nextConfirm(ctx, () => wallet.click(tid('hydoria-submit')), wallet);
  await approveWithPassword(page, { tail: sub0.slice(-4) });
  await waitFor(() => gw.balance('native', sub0) === 3n * E18);

  await tab('haccounts');
  await wallet.click(tid('sub-agents'));
  await wallet.waitForSelector(tid('agent-new'));
  await tab('hassets');
  await wallet.waitForSelector(tid('hydoria-balances'));
  await waitFor(async () => (await wallet.textContent(tid('hydoria-total'))) === '3 HYDO');
  await tab('hreceive');
  assert.equal((await wallet.textContent(tid('receive-address'))).toLowerCase(), sub0);
  assert.equal(await wallet.getByText('不要从其他链向子账户地址转账', { exact: false }).count(), 1);
  await tab('hsend');
  await wallet.click(tid('hydoria-op-move'));
  assert.equal(await wallet.locator(`${tid('hydoria-from')} option[value="evm"]`).count(), 0);
  await wallet.fill(tid('hydoria-amount'), '1');
  page = await nextConfirm(ctx, () => wallet.click(tid('hydoria-submit')), wallet);
  assert.match(await page.textContent(tid('hydoria-sub')), /子账户 0/);
  assert.match(await page.textContent(tid('tech')), /主账户签名/);
  await approveWithPassword(page);
  await waitFor(() => gw.balance('spot', sub0) === E18);
  await wallet.bringToFront();
  await wallet.click(tid('hydoria-op-move'));
  await wallet.selectOption(tid('hydoria-from'), 'spot');
  await wallet.fill(tid('hydoria-amount'), '0.5');
  await approveWithPassword(await nextConfirm(ctx, () => wallet.click(tid('hydoria-submit')), wallet));
  await waitFor(() => gw.balance('spot', sub0) === E18 / 2n);
  await wallet.bringToFront();
  await wallet.click(tid('hydoria-op-transfer'));
  await wallet.fill(tid('hydoria-to'), ACC0);
  await wallet.fill(tid('hydoria-amount'), '1');
  const before = gw.balance('native', a0);
  await approveWithPassword(await nextConfirm(ctx, () => wallet.click(tid('hydoria-submit')), wallet));
  await waitFor(() => gw.balance('native', a0) === before + E18);
  const last = gw.state.submissions.at(-1).inspected;
  assert.equal(last.account, sub0);
  assert.equal(last.signer, a0);
  await tab('hhistory');
  await waitFor(async () => (await wallet.locator(tid('hydoria-row')).count()) === 3);
});

test('A2 给子账户新建代理：私钥只在页面显示，链上授权地址一致；单个与全部撤销', async () => {
  await tab('haccounts');
  const seen = [];
  const create = async (name) => {
    await wallet.click(tid('agent-new'));
    await wallet.fill(tid('agent-name'), name);
    await wallet.click(tid('agent-generate'));
    const secret = await wallet.textContent(tid('agent-secret'));
    seen.push(secret);
    assert.ok(await wallet.isDisabled(tid('agent-submit')));
    await wallet.check(tid('agent-saved'));
    const page = await nextConfirm(ctx, () => wallet.click(tid('agent-submit')), wallet);
    const key = sdk.secp256k1SignerV1(Buffer.from(secret.slice(2), 'hex'));
    assert.ok((await page.textContent(tid('hydoria-manage'))).toLowerCase().includes(key.address));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/confirm.png`, fullPage: true });
    assert.ok(!(await page.content()).includes(secret.slice(2)));
    const count = gw.state.agents.get(sub0)?.size ?? 0;
    await approveWithPassword(page);
    await waitFor(() => (gw.state.agents.get(sub0)?.size ?? 0) === count + 1);
    assert.equal([...gw.state.agents.get(sub0).values()].at(-1).key, key.key.key);
    await wallet.bringToFront();
    await wallet.waitForSelector(`[data-agent="${count}"][data-state="live"]`);
  };
  await create('做市');
  await create('套利');
  if (process.env.SHOTS) await wallet.screenshot({ path: `${process.env.SHOTS}/accounts.png`, fullPage: true });
  assert.equal(gw.state.agents.get(a0), undefined);
  let page = await nextConfirm(ctx, () => wallet.click(`[data-agent="0"] ${tid('agent-revoke')}`), wallet);
  const target = await page.innerText(tid('hydoria-manage'));
  assert.match(target, /做市.*槽位 0/);
  assert.ok(target.toLowerCase().includes(sdk.secp256k1SignerV1(Buffer.from(seen[0].slice(2), 'hex')).address.toLowerCase()));
  assert.doesNotMatch(target, /套利/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/revoke-agent.png` });
  await approveWithPassword(page);
  await wallet.bringToFront();
  await wallet.waitForSelector('[data-agent="0"][data-state="revoked"]');
  // 撤销的槽位未满 3 天，新代理用下一个槽位
  await create('备用');
  page = await nextConfirm(ctx, () => wallet.click(tid('agent-revoke-all')), wallet);
  await approveWithPassword(page);
  await wallet.bringToFront();
  await waitFor(async () => (await wallet.locator('[data-agent][data-state="revoked"]').count()) === 3);
  // 私钥没有落进扩展存储
  const stored = await wallet.evaluate(async () => {
    const out = [JSON.stringify({ ...localStorage })];
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise((r, j) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); q.onerror = j; });
      for (const s of db.objectStoreNames) out.push(await new Promise((r) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(JSON.stringify(q.result)); }));
      db.close();
    }
    return out.join('');
  });
  for (const s of seen) assert.ok(!stored.includes(s.slice(2)));
});

test('A3 切换账户与弹窗：弹窗没有账户管理，后台拒绝弹窗和网站的管理请求', async () => {
  await pick('main');
  await tab('hreceive');
  assert.equal((await wallet.textContent(tid('receive-address'))).toLowerCase(), a0);
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 380, height: 600 });
  await popup.goto(ext('popup.html'));
  await popup.click(tid('tab-hassets'));
  await popup.waitForSelector(tid('hydoria-picker'));
  assert.equal(await popup.locator(tid('tab-haccounts')).count(), 0);
  if (process.env.SHOTS) await popup.screenshot({ path: `${process.env.SHOTS}/popup.png` });
  const r = await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'hydoriaManage', accountIndex: 0, op: { kind: 'revoke-all-agents' } }));
  assert.ok(r.error, JSON.stringify(r));
  await popup.close();
  const dapp = await ctx.newPage();
  await dapp.goto(gw.url + '/dapp.html');
  const intent = sdk.prepareNativeAccountControlV1({ domain: { evmChainId: BigInt(gw.pins.evmChainId), chainDomain: gw.pins.chainDomain }, account: a0, nonce: BigInt(Date.now()) }, { kind: 'set_sub_account', index: 1, name: 'x' });
  const count = gw.state.submissions.length;
  const msg = await dapp.evaluate((hex) => window.ethereum.request({ method: 'hydoria_sendNativeIntent', params: [hex] }).then(() => 'ok', (e) => e.message), intent.canonicalIntent);
  assert.match(msg, /not supported by the wallet/);
  assert.equal(gw.state.submissions.length, count);
  await dapp.close();
  await pickNetwork(wallet, 'hyd:hydoria:' + gw.pins.evmChainId);
});

test('H11 冻结、多签、子账户及损坏的账户状态不得使用单钥发送', async () => {
  await pickNetwork(wallet, 'hyd:hydoria:' + gw.pins.evmChainId);
  try {
    for (const [body, label] of [
      ['01' + '00'.repeat(29), '已冻结'],
      ['00'.repeat(8) + '01' + '00'.repeat(21), '多签账户'],
      ['00'.repeat(9) + '01' + a1.slice(2), '子账户'],
      ['ff', '无法核实'],
    ]) {
      gw.state.mode = '41435131' + body;
      await tab('hsend');
      await tab('hassets');
      await wallet.waitForFunction(label => document.querySelector('[data-testid="hydoria-mode"]')?.textContent.includes(label), label, {timeout: 5000});
      assert.ok(await wallet.isDisabled(tid('hydoria-go-transfer')));
      assert.ok(await wallet.isEnabled(tid('hydoria-receive')));
      await tab('hsend');
      await wallet.fill(tid('hydoria-to'), ACC1);
      await wallet.fill(tid('hydoria-amount'), '1');
      await wallet.waitForSelector('[role="alert"]');
      assert.equal(await wallet.isDisabled(tid('hydoria-submit')), true);
    }
  } finally {
    delete gw.state.mode;
  }
});

test('H12 Spot、Perp 各划回 0.5 HYDO，确认来源、验签并核对两端余额', async () => {
  for (const lane of ['spot', 'perp']) {
    await tab('hassets');
    const before = gw.balance(lane, a0);
    const native = gw.balance('native', a0);
    const page = await propose(async () => {
      await wallet.click(tid('hydoria-op-move'));
      await wallet.selectOption(tid('hydoria-from'), lane);
      await wallet.fill(tid('hydoria-amount'), '0.5');
    });
    assert.match(await page.textContent(tid('action')), new RegExp('0[.]5 HYDO.*' + lane + '.*Native', 'i'));
    await approveWithPassword(page);
    await waitFor(() => gw.balance(lane, a0) === before - E18 / 2n);
    assert.equal(gw.balance('native', a0), native + E18 / 2n);
    await tab('hhistory');
    await wallet.waitForSelector(tid('hydoria-history') + ' > :first-child[data-state="executed"]', {timeout: 5000});
  }
});

test('H13 EVM 回转拒绝空地址，核对 sendToCore 的收款人、金额及 gas 后取消', async () => {
  await tab('hsend');
  await wallet.click(tid('hydoria-op-move'));
  await wallet.selectOption(tid('hydoria-from'), 'evm');
  await wallet.fill(tid('hydoria-amount'), '0.25');
  await wallet.click(tid('hydoria-submit'));
  await wallet.waitForSelector('[role="alert"]', {timeout: 5000});
  assert.match(await wallet.textContent('[role="alert"]'), /回转接口/);
  gw.state.facility = true;
  const page = await nextConfirm(ctx, () => wallet.click(tid('hydoria-submit')), wallet);
  await page.waitForSelector(tid('action'), {timeout: 5000});
  assert.match(await page.textContent(tid('action')), /EVM → Native/);
  assert.equal(gw.state.lastCall.to, '0xabfc0195fdc60c91e008278708f717e6b5803afc');
  assert.equal(gw.state.lastCall.data, '0x132bd1ac' + a0.slice(2).padStart(64, '0') + (E18 / 4n).toString(16).padStart(64, '0'));
  assert.equal(BigInt(gw.state.lastCall.value), E18 / 4n);
  assert.match(await page.textContent(tid('max-fee')), /HYDO/);
  await page.click(tid('reject'));
});

test('H14 Native 全额发送预留 Gas，策略缺失时不能创建计划', async () => {
  await tab('hassets');
  await tab('hsend');
  await wallet.click(tid('hydoria-op-transfer'));
  await wallet.fill(tid('hydoria-to'), ACC1);
  await wallet.waitForSelector(tid('native-gas'));
  await wallet.getByRole('button', {name: '全部', exact: true}).click();
  const amount = await wallet.inputValue(tid('hydoria-amount'));
  const [whole, frac = ''] = amount.split('.');
  assert.equal(BigInt(whole) * E18 + BigInt(frac.padEnd(18, '0')), gw.balance('native', a0) - 200000000n);
  gw.state.noGas = true;
  try {
    await wallet.click(tid('hydoria-submit'));
    await wallet.waitForSelector('[role="alert"]', {timeout: 5000});
    assert.match(await wallet.textContent('[role="alert"]'), /Gas 策略/);
  } finally { gw.state.noGas = false; }
});

test('H14b EVM 域：添加代币、HYDO 与代币转给别人，记录与 Native 合并', async () => {
  const core = await loadCore();
  gw.state.decodeSigned = (raw) => JSON.parse(core.evm_decode_signed(raw));
  const token = '0x1c7d4b196cb0c7b01d743fbc6116a902379c7238';
  gw.state.token = { address: token, symbol: 'USDC', decimals: 6, balances: { [a0]: 120_500_000n } };
  await tab('hassets');
  await wallet.click(tid('hydoria-add-token'));
  await wallet.fill(tid('token-address'), '0x00000000000000000000000000000000000000aa');
  await wallet.click(tid('add-token'));
  await wallet.getByText('这个地址上没有合约，请核对代币地址和网络').waitFor({ timeout: 5000 });
  await wallet.fill(tid('token-address'), token);
  await wallet.click(tid('add-token'));
  const row = wallet.locator('[data-asset^="0x"]');
  await row.waitFor({ timeout: 5000 });
  assert.match(await row.textContent(), /USDC120\.5EVM 120\.5/);

  let page = await propose(async () => {
    await wallet.click(tid('hydoria-op-transfer'));
    await wallet.click(tid('hydoria-src-evm'));
    assert.match(await wallet.textContent(tid('hydoria-available')), /^1 HYDO$/);
    await wallet.focus(tid('hydoria-src-evm'));
    await wallet.keyboard.press('ArrowLeft');
    assert.equal(await wallet.getAttribute(tid('hydoria-src-native'), 'aria-checked'), 'true', '方向键切换');
    await wallet.keyboard.press('ArrowRight');
    assert.equal(await wallet.getAttribute(tid('hydoria-src-evm'), 'aria-checked'), 'true');
    assert.equal(await wallet.getByLabel('收款地址').count(), 1, '输入框有关联标签');
    await wallet.fill(tid('hydoria-to'), ACC1);
    const windows = ctx.pages().length;
    await wallet.fill(tid('hydoria-amount'), '99999');
    await wallet.click(tid('hydoria-submit'));
    await wallet.getByText('余额不足', { exact: true }).waitFor({ timeout: 5000 });
    assert.equal(ctx.pages().length, windows, '余额不足不打开确认窗口');
    await wallet.fill(tid('hydoria-amount'), '0.25');
  });
  await approveWithPassword(page, { tail: ACC1.slice(-4) });
  await waitFor(() => gw.state.evmSent.length === 1);
  // 已签交易的 RLP：收款人与金额
  assert.ok(gw.state.evmSent[0].includes('94' + a1.slice(2) + '88' + (E18 / 4n).toString(16).padStart(16, '0')));

  page = await propose(async () => {
    await wallet.selectOption(tid('hydoria-asset'), { index: 1 });
    assert.equal(await wallet.locator(tid('hydoria-src-evm')).count(), 0, '代币只在 EVM 上');
    await wallet.fill(tid('hydoria-to'), ACC1);
    await wallet.click(tid('hydoria-max'));
    assert.equal(await wallet.inputValue(tid('hydoria-amount')), '120.5');
    await wallet.fill(tid('hydoria-amount'), '50');
  });
  assert.equal(await page.textContent(tid('action')), 'EVM → EVM · 代币转账');
  assert.match(await page.textContent(tid('amount')), /^50 USDC/);
  await approveWithPassword(page, { tail: ACC1.slice(-4) });
  await waitFor(() => gw.state.evmSent.length === 2);
  assert.ok(gw.state.evmSent[1].includes('94' + token.slice(2) + '80b844a9059cbb' + a1.slice(2).padStart(64, '0') + 50_000_000n.toString(16).padStart(64, '0')));

  await tab('hhistory');
  const list = wallet.locator(tid('hydoria-history'));
  await list.waitFor();
  assert.equal(await list.locator(tid('history-row')).count(), 2);
  // 链上确认前也能看到金额，点开看收款人与交易哈希
  assert.deepEqual(await list.locator(tid('pending-amount')).allInnerTexts(), ['-50 USDC', '-0.25 HYDO']);
  const first = list.locator(tid('history-row')).first();
  assert.equal(await first.getAttribute('aria-expanded'), 'false');
  await first.click();
  assert.equal(await first.getAttribute('aria-expanded'), 'true');
  assert.match(await wallet.innerText(tid('pending-detail')), /交易哈希\s*0x[0-9a-f]+…[0-9a-f]+/);
  assert.ok((await wallet.innerText(tid('pending-detail'))).toLowerCase().includes(a1));
  await first.click();
  assert.ok(await list.locator(tid('hydoria-row')).count() >= 3);
  // 新的在前：两笔 EVM 转账排在之前的 Native 记录前面
  assert.deepEqual(await list.locator('.list-row').evaluateAll((els) => els.slice(0, 3).map((e) => e.dataset.testid)), ['history-row', 'history-row', 'hydoria-row']);
});

test('H15 切换账户后收款地址与本地记录隔离，冻结账户不能绕过页面发起请求', async () => {
  const added = await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'addAccount' }));
  assert.equal(added.error, undefined);
  await wallet.reload();
  await tab('hhistory');
  await wallet.waitForSelector(tid('hydoria-history'));
  await tab('hreceive');
  await pick(0);
  assert.equal((await wallet.textContent(tid('receive-address'))).toLowerCase(), sub0);
  // 账户 2 查询失败时，不能继续使用账户 1 的子账户或收款地址。
  const reads = gw.url + '/v3/state/native/read/**';
  const offline = route => route.abort('failed');
  await ctx.route(reads, offline);
  try {
    await pickAccount(wallet, 'a:1');
    await tab('haccounts');
    await wallet.click(tid('ha-subs'));
    await wallet.waitForSelector(tid('hydoria-accounts') + ' [role="alert"]', { timeout: 6000 });
    assert.equal(await wallet.locator('[data-sub-row]').count(), 0);
    await tab('hreceive');
    assert.equal(await wallet.locator(tid('hydoria-picker')).count(), 0);
    assert.equal((await wallet.innerText(tid('receive-address'))).toLowerCase(), a1);
    if (process.env.SHOTS) await wallet.screenshot({ path: process.env.SHOTS + '/offline-owner.png' });
  } finally { await ctx.unroute(reads, offline); }
  await tab('hhistory');
  await wallet.getByText('还没有交易', { exact: true }).waitFor({timeout: 5000});
  assert.equal(await wallet.locator(tid('hydoria-history')).count(), 0);
  await tab('hassets');
  await wallet.click(tid('hydoria-receive'));
  assert.equal((await wallet.textContent(tid('receive-address'))).toLowerCase(), a1);
  gw.state.mode = '4143513101' + '00'.repeat(29);
  try {
    const response = await wallet.evaluate(to => chrome.runtime.sendMessage({
      type: 'hydoriaPropose', accountIndex: 0, op: 'transfer', to, amount: '1',
    }), ACC1);
    assert.match(JSON.stringify(response), /HYDORIA_OWNER_REQUIRED/);
  } finally { delete gw.state.mode; }
});

test('网关恢复时刷新资产即可重新选择子账户，无需进入账户管理', async () => {
  const pins = { ...hydoriaPins(3), evmChainId: gw.pins.evmChainId + 3 };
  const mock = await startHydoriaMock({ pins });
  const id = 'hydoria:' + pins.evmChainId;
  mock.state.subs.set(a0, new Map([[0, 'Alpha']]));
  let live;
  try {
    await tab('hassets');
    await pickAccount(wallet, 'a:0');
    const add = await wallet.evaluate(config => chrome.runtime.sendMessage({ type: 'hydoriaAddNetwork', config }), mock.config({ evmRpc: undefined }));
    assert.equal(add.error, undefined);
    await wallet.waitForSelector('[data-value="hyd:' + id + '"]');
    await pick(0);
    await pickAccount(wallet, 'a:1');
    await wallet.waitForSelector(tid('hydoria-balances'));
    mock.stop();
    await pickAccount(wallet, 'a:0');
    await wallet.waitForSelector(tid('hydoria-down'), { timeout: 6000, state: 'attached' });
    assert.equal(await wallet.locator(tid('hydoria-picker')).count(), 0);
    live = await startHydoriaMock({ pins, port: Number(new URL(mock.url).port), funded: { [a0]: 10n * E18 } });
    live.state.subs = mock.state.subs;
    await wallet.click('.hero button[aria-label="刷新"]');
    await wallet.locator(tid('hydoria-total-HYDO')).filter({ hasText: /^10$/ }).waitFor({ timeout: 5000 });
    await wallet.waitForSelector(tid('hydoria-picker'), { timeout: 5000 });
    assert.equal(await wallet.inputValue(tid('hydoria-picker')), 'main');
    await tab('hreceive');
    assert.equal((await wallet.innerText(tid('receive-address'))).toLowerCase(), a0);
    await pick(0);
    assert.equal((await wallet.innerText(tid('receive-address'))).toLowerCase(), sub0);
    if (process.env.SHOTS) await wallet.screenshot({ path: process.env.SHOTS + '/recovered-sub.png' });
  } finally {
    await pickNetwork(wallet, 'hyd:hydoria:' + gw.pins.evmChainId);
    await wallet.evaluate(id => chrome.runtime.sendMessage({ type: 'hydoriaRemoveNetwork', id }), id);
    live?.stop();
    mock.stop();
  }
});

test('切链后网关恢复，收款地址和二维码保持主账户，同时恢复多签列表和提示', async () => {
  const pins = { ...hydoriaPins(4), evmChainId: gw.pins.evmChainId + 4 };
  const mock = await startHydoriaMock({ pins });
  const id = 'hydoria:' + pins.evmChainId;
  const joint = '0x' + '56'.repeat(20);
  mock.state.subs.set(a0, new Map([[0, 'Alpha']]));
  for (const addr of [a0, joint]) mock.state.multisigs.set(addr, { revision: 1, threshold: 2, members: [a0, a1].sort() });
  let live;
  const restore = async () => {
    live = await startHydoriaMock({ pins, port: Number(new URL(mock.url).port) });
    live.state.subs = mock.state.subs;
    live.state.multisigs = mock.state.multisigs;
  };
  try {
    const add = await wallet.evaluate(config => chrome.runtime.sendMessage({ type: 'hydoriaAddNetwork', config }), mock.config({ evmRpc: undefined }));
    assert.equal(add.error, undefined);
    await wallet.waitForSelector('[data-value="hyd:' + id + '"]');
    await tab('haccounts');
    await wallet.click(tid('ha-multisig'));
    await wallet.click(tid('ms-add'));
    await wallet.fill(tid('ms-text'), joint);
    await wallet.click(tid('ms-ok'));
    await wallet.waitForSelector('[data-ms="' + joint + '"]');
    await tab('hreceive');
    await pick(0);
    const address = async () => (await wallet.innerText(tid('receive-address'))).toLowerCase();
    const qr = () => wallet.getAttribute(tid('qr') + ' path', 'd');
    assert.equal(await address(), sub0);
    const subQr = await qr();
    await pickNetwork(wallet, 'eip155:1');
    await wallet.waitForSelector(tid('tab-receive'));
    mock.stop();
    await pickNetwork(wallet, 'hyd:' + id);
    await wallet.waitForSelector(tid('hydoria-down'), { timeout: 8000 });
    await tab('hreceive');
    assert.equal(await address(), a0);
    const mainQr = await qr();
    assert.notEqual(mainQr, subQr);
    await wallet.locator('.hyd-receive p.small').filter({ hasText: '无法核实账户状态' }).waitFor({ timeout: 5000 });
    await restore();
    // 停留在收款页，让定时刷新自行恢复两类账户。
    const picker = tid('hydoria-picker');
    for (const value of ['0', joint]) await wallet.waitForSelector(picker + ' option[value="' + value + '"]', { state: 'attached', timeout: 21000 });
    assert.equal(await wallet.inputValue(picker), 'main');
    assert.equal(await address(), a0);
    assert.equal(await qr(), mainQr);
    assert.match(await wallet.innerText('.hyd-receive p.small'), /多签/);
    if (process.env.SHOTS) await wallet.screenshot({ path: process.env.SHOTS + '/recovered-multisig.png' });
    await tab('haccounts');
    assert.match(await wallet.innerText(tid('ha-main')), /2\/2 多签/);

    // 离线重开后，资产页重试也要恢复多签，无需再进账户管理触发刷新。
    live.stop();
    await wallet.reload();
    await tab('haccounts');
    await wallet.locator(tid('ha-main')).filter({ hasText: '无法核实账户状态' }).waitFor({ timeout: 6000 });
    await tab('hassets');
    await wallet.waitForSelector(tid('hydoria-down'), { timeout: 6000 });
    await restore();
    await wallet.click(tid('hydoria-retry'));
    await wallet.waitForSelector(picker + ' option[value="' + joint + '"]', { state: 'attached', timeout: 6000 });
    await tab('hreceive');
    assert.match(await wallet.innerText('.hyd-receive p.small'), /多签/);
  } finally {
    await pickNetwork(wallet, 'hyd:hydoria:' + gw.pins.evmChainId);
    await wallet.evaluate(id => chrome.runtime.sendMessage({ type: 'hydoriaRemoveNetwork', id }), id);
    live?.stop();
    mock.stop();
  }
});

test('H16 English compact wallet translates existing activity, clears recipients and fits 380px', async () => {
  await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'setSettings', patch: { language: 'en', theme: 'dark' } }));
  const pop = await ctx.newPage();
  await pop.setViewportSize({ width: 380, height: 600 });
  await pop.goto(ext('popup.html'));
  await pop.waitForSelector(tid('network'));
  if (await pop.getAttribute(tid('network'), 'data-value') !== 'hyd:hydoria:' + gw.pins.evmChainId)
    await pickNetwork(pop, 'hyd:hydoria:' + gw.pins.evmChainId);
  if (await pop.getAttribute(tid('account'), 'data-value') !== 'a:0') await pickAccount(pop, 'a:0');
  for (const [tab, ready] of [['hassets','hydoria-balances'], ['hreceive','receive-address'], ['hsend','native-gas'], ['hhistory','hydoria-history']]) {
    await pop.click(tid('tab-' + tab));
    await pop.waitForSelector(tid(ready), {timeout: 5000});
    if (tab === 'hreceive') assert.equal((await pop.textContent(tid('receive-address'))).toLowerCase(), a0);
    if (tab === 'hsend') {
      await pop.fill(tid('hydoria-to'), ACC1);
      await pop.fill(tid('hydoria-amount'), '2');
      await pop.click(tid('hydoria-op-move'));
      await pop.selectOption(tid('hydoria-domain'), 'evm');
      assert.equal(await pop.locator(tid('hydoria-to')).count(), 0);
      assert.equal(await pop.inputValue(tid('hydoria-amount')), '');
    }
    const text = await pop.innerText('body');
    assert.doesNotMatch(text, /[一-鿿]/);
    assert.ok(await pop.evaluate(() => document.documentElement.scrollWidth <= 380), tab);
  }
  await pop.close();
});

test('380px 弹窗：单行资产、四域合计、长金额及全零余额', async () => {
  const pop = await ctx.newPage();
  const saved = new Map(gw.state.balances);
  const domains = ['native', 'spot', 'perp', 'evm'];
  const fund = values => domains.forEach((d, i) => gw.state.balances.set(d + ':' + a0, values[i]));
  try {
    fund([850n, 250n, 100n, 50n].map(v => v * E18));
    await pop.setViewportSize({ width: 380, height: 600 });
    await pop.goto(ext('popup.html'));
    await pop.click(tid('tab-hassets'));
    const row = pop.locator(tid('hydoria-total-HYDO'));
    await row.waitFor({ timeout: 5000 });
    assert.equal(await pop.locator('[data-asset="HYDO"]').count(), 1);
    assert.equal(await row.innerText(), '1250');
    assert.equal(await pop.innerText(tid('hydoria-total')), '1250 HYDO');
    assert.deepEqual(await pop.locator('[data-asset="HYDO"] [data-domain]').evaluateAll(els => els.map(el => el.innerText.trim().replace(/\s+/g, ' '))),
      ['Native 850', 'Spot 250', 'Perp 100', 'EVM 50']);
    const refresh = () => pop.click('.hero.hyd button[title="Refresh"]');
    fund([0n, 0n, 0n, 10n ** 58n]);
    await refresh();
    await waitFor(async () => await row.innerText() === '1' + '0'.repeat(40));
    assert.ok(await pop.evaluate(() => document.documentElement.scrollWidth <= 380 &&
      [...document.querySelectorAll('.hero.hyd .amount, .asset-line .title, .domain-note, [data-domain]')]
        .every(el => el.scrollWidth <= el.clientWidth + 1)));
    fund([0n, 0n, 0n, 0n]);
    await refresh();
    await waitFor(async () => await row.innerText() === '0');
    assert.equal(await pop.innerText(tid('hydoria-total')), '0 HYDO');
    assert.equal(await pop.locator('[data-asset="HYDO"] [data-domain]').count(), 0);
  } finally {
    gw.state.balances = saved;
    await pop.close();
  }
});

test('H17 已授权但网关停机时显示完整地址，服务启动后 Retry 完成添加', async () => {
  const page = await ctx.newPage();
  const mock = await startHydoriaMock();
  const config = mock.config({ name: 'Gateway retry' });
  mock.stop();
  let live;
  try {
    await page.goto(ext('wallet.html'));
    await pickNetwork(page, 'hyd:add');
    await page.fill(tid('hydoria-config'), JSON.stringify(config));
    await page.evaluate(() => {
      chrome.permissions.contains = async ({ origins }) => {
        window.checkedOrigins = origins;
        return true;
      };
    });
    await page.click(tid('hydoria-save'));
    const down = await page.innerText(tid('hydoria-down'), { timeout: 6000 });
    assert.match(down, /Service not responding/);
    assert.ok(down.includes(mock.url));
    assert.equal(await page.locator(tid('hydoria-grant-btn')).count(), 0);
    assert.deepEqual(await page.evaluate(() => window.checkedOrigins), [mock.url + '/*']);
    live = await startHydoriaMock({ port: Number(new URL(mock.url).port) });
    await page.click(tid('hydoria-retry'));
    await page.waitForSelector(tid('hydoria-balances'), { timeout: 8000 });
    assert.match(await page.innerText(tid('network')), /Gateway retry/);
  } finally {
    await page.close();
    live?.stop();
  }
});

test('H18 缺权限时显示端口，点击同步申请，授权后自动重新核对并添加', async () => {
  const page = await ctx.newPage();
  const mock = await startHydoriaMock({ cors: false });
  // Chrome for Testing can read loopback responses without CORS. Simulate blocked
  // reads until consent, leaving the opaque reachability probe on the real server.
  const pattern = mock.url + '/**';
  const block = route => route.request().method() === 'HEAD' ? route.continue() : route.abort('failed');
  await ctx.route(pattern, block);
  try {
    await page.goto(ext('wallet.html'));
    await pickNetwork(page, 'hyd:add');
    await page.fill(tid('hydoria-config'), JSON.stringify(mock.config({ name: 'Gateway granted' })));
    await page.click(tid('hydoria-save'));
    const hint = await page.innerText(tid('hydoria-grant'), { timeout: 6000 });
    assert.ok(hint.includes('Access permission needed ' + mock.url), hint);
    // Simulate accepting the native prompt. Chrome still performs real cross-origin requests.
    await page.evaluate(() => {
      chrome.permissions.request = async ({ origins }) => {
        window.requested = { origins, clicking: window.event?.type === 'click' };
        return true;
      };
    });
    await ctx.unroute(pattern, block);
    await page.click(tid('hydoria-grant-btn'));
    assert.deepEqual(await page.evaluate(() => window.requested), { origins: [mock.url + '/*'], clicking: true });
    await page.waitForSelector(tid('hydoria-balances'), { timeout: 8000 });
    assert.match(await page.innerText(tid('network')), /Gateway granted/);
  } finally {
    await ctx.unroute(pattern, block);
    await page.close();
    mock.stop();
  }
});

test('H19 Without EVM RPC show the readable balance without extra marks', async () => {
  const page = await ctx.newPage();
  const mock = await startHydoriaMock({ funded: { [ACC0]: 3n * E18 } });
  try {
    await page.goto(ext('wallet.html'));
    await pickNetwork(page, 'hyd:add');
    await page.fill(tid('hydoria-config'), JSON.stringify(mock.config({ evmRpc: undefined })));
    await page.click(tid('hydoria-save'));
    await page.waitForSelector(tid('hydoria-balances'), { timeout: 8000 });
    assert.equal(await page.locator('.hero-body .label').innerText(), 'Total balance');
    assert.equal(await page.innerText(tid('hydoria-total-HYDO')), '3');
    assert.equal(await page.locator(tid('hydoria-add-token')).count(), 0);
    assert.equal(await page.locator(tid('hydoria-bal-evm')).count(), 0);
  } finally {
    await page.close();
    mock.stop();
  }
});
