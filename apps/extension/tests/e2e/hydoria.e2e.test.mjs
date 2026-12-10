// Hydoria 公链端到端：真实 Chrome 加载构建产物，模拟网关用官方 SDK 核对钱包提交的每个签名帧。
// 运行：pnpm build && node --test tests/e2e/hydoria.e2e.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ACC0, ACC1, MNEMONIC, PASSWORD, launch, networkOptions, nextConfirm, pickNetwork } from './harness.mjs';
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

test('H1 导入钱包后从网络选择器进入“添加 Hydoria 网络”', async () => {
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

test('H4 添加网络：核对通过，显示四个资金域余额，EVM 域自动加为 EVM 网络', async () => {
  await wallet.fill(tid('hydoria-config'), JSON.stringify(gw.config()));
  await wallet.click(tid('hydoria-save'));
  await wallet.waitForSelector(tid('hydoria-balances'), { timeout: 15_000 });
  assert.match(await wallet.textContent(tid('hydoria-bal-native')), /^100 HYDO/);
  assert.match(await wallet.textContent(tid('hydoria-bal-spot')), /^0 HYDO/);
  assert.match(await wallet.textContent(tid('hydoria-bal-evm')), /^0 HYDO/);
  assert.match((await wallet.textContent(tid('hydoria-address'))).toLowerCase(), new RegExp(a0.slice(2)));
  const opts = await networkOptions(wallet);
  assert.ok(opts.some(([v, t]) => v === `eip155:${gw.pins.evmChainId}` && /EVM/.test(t)), JSON.stringify(opts));
  assert.equal(await wallet.getAttribute(tid('network'), 'data-value'), `hyd:hydoria:${gw.pins.evmChainId}`);
});

test('H5 Native 转账：确认窗口独立解码并显示金额、收款人、请求 ID；网关核对签名后执行', async () => {
  const page = await propose(async () => {
    await wallet.click(tid('hydoria-op-transfer'));
    await wallet.fill(tid('hydoria-to'), ACC1);
    await wallet.fill(tid('hydoria-amount'), '1.5');
  });
  await page.waitForSelector(tid('action'));
  assert.match(await page.textContent(tid('action')), /Native 账本转账\s*1\.5 HYDO/);
  assert.match(await page.textContent(tid('network')), /Hydoria · 模拟 Hydoria/);
  const reqId = (await page.textContent(tid('hydoria-request'))).trim();
  assert.match(reqId, /^[0-9a-f]{64}$/);
  const codes = await page.$$eval('[data-code]', (xs) => xs.map((x) => x.getAttribute('data-code')));
  assert.ok(!codes.some((c) => ['DIGEST_MISMATCH', 'HYDORIA_BINDING', 'UNDECODABLE', 'ACCOUNT_MISMATCH'].includes(c)), codes.join());
  const r = await approveWithPassword(page, { tail: ACC1.slice(-4) });
  assert.match(r, /Hydoria 网关/);
  await waitFor(() => gw.balance('native', a1) === 15n * E18 / 10n);
  assert.equal(gw.balance('native', a0), 100n * E18 - 15n * E18 / 10n);
  const s = gw.state.submissions.at(-1);
  assert.equal(s.inspected.requestId, reqId);
  assert.equal(s.inspected.signer, a0);
  await tab('hhistory');
  await wallet.waitForSelector(`${tid('hydoria-history')} tr[data-state="executed"]`, { timeout: 15_000 });
  assert.match(await wallet.textContent(tid('hydoria-history')), /转账 1\.5 HYDO/);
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
  await waitFor(async () => /^1 HYDO/.test(await wallet.textContent(tid('hydoria-bal-evm'))));
  assert.match(await wallet.textContent(tid('hydoria-bal-spot')), /^2 HYDO/);
  assert.match(await wallet.textContent(tid('hydoria-bal-native')), /^95\.5 HYDO/);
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
  await wallet.waitForSelector(`${tid('hydoria-history')} tr[data-state="refused"]`, { timeout: 15_000 });
  assert.match(await wallet.textContent(`${tid('hydoria-history')} tr[data-state="refused"]`), /账户正在处理上一笔请求/);
  assert.equal(gw.balance('perp', a0), 0n);
});

test('H8 网关改报另一条链的身份时，钱包拒绝读写', async () => {
  gw.state.report.chainDomain = hydoriaPins(7).chainDomain;
  await tab('hassets');
  await wallet.waitForSelector('[role="alert"]', { timeout: 15_000 });
  assert.match(await wallet.textContent('[role="alert"]'), /链身份/);
  await tab('hsend');
  await wallet.click(tid('hydoria-op-transfer'));
  await wallet.fill(tid('hydoria-to'), ACC1);
  await wallet.fill(tid('hydoria-amount'), '1');
  await wallet.click(tid('hydoria-submit'));
  await wallet.waitForSelector('[role="alert"]');
  assert.match(await wallet.textContent('[role="alert"]'), /链身份/);
  gw.state.report.chainDomain = gw.pins.chainDomain;
});

test('H9 网络与开发页显示链身份并可切换到 EVM 域', async () => {
  await tab('hdev');
  await wallet.waitForSelector(tid('hydoria-network'));
  assert.equal((await wallet.textContent(tid('pin-chainDomain'))).trim(), gw.pins.chainDomain);
  await pickNetwork(wallet, `eip155:${gw.pins.evmChainId}`);
  await wallet.waitForSelector(tid('tab-send'));
});

test('H10 DApp：hydoria_signNativeIntent 解码显示后签名，已签帧通过网关核对；hydoria_sendNativeIntent 由钱包提交；盲签 Action 标为高危', async () => {
  const d = await ctx.newPage();
  await d.goto(`${gw.url}/dapp.html`);
  await d.waitForFunction(() => !!window.ethereum);
  const req = (method, params) => d.evaluate(([m, p]) => window.ethereum.request({ method: m, params: p }).then((r) => ({ r }), (e) => ({ code: e.code, message: e.message })), [method, params]);
  assert.equal((await req('hydoria_getNetwork')).code, 4100);
  const pending = req('eth_requestAccounts');
  const cw = await ctx.waitForEvent('page', { predicate: (p) => p.url().includes('connect=') });
  await cw.bringToFront();
  await cw.waitForSelector(`${tid('approve')}:not([disabled])`);
  await cw.click(tid('approve'));
  assert.deepEqual((await pending).r.map((a) => a.toLowerCase()), [a0]);
  const info = (await req('hydoria_getNetwork')).r;
  assert.equal(info.chainDomain, gw.pins.chainDomain);
  assert.equal(info.nativeAsset, gw.pins.nativeAsset);

  const domain = { evmChainId: BigInt(info.evmChainId), chainDomain: info.chainDomain };
  const intent = (control) => {
    const used = gw.state.nonces.get(a0) ?? [];
    return sdk.prepareNativeLedgerRequestV3({ domain, account: a0, nonce: sdk.nextNativeNonceV1(used.reduce((m, x) => (x > m ? x : m), 0n)), ledgerRevision: gw.state.revisions.get(a0) ?? 0n, fundsDomain: 'native', nativeAsset: info.nativeAsset, control });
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

  // 通过 eth_signTypedData_v4 盲签 Action：高危提示
  const td = JSON.stringify(sdk.nativeIntentTypedDataV2(intent({ kind: 'hydo_domain_transfer', to: 'spot', amount: 1n })));
  const blind = req('eth_signTypedData_v4', [ACC0, td]);
  c = await ctx.waitForEvent('page', { predicate: (p) => p.url().includes('/confirm.html?plan=') });
  await c.waitForSelector(tid('risk-level'));
  assert.ok(await c.$('[data-code="HYDORIA_BLIND_ACTION"]'));
  assert.equal(await c.textContent(tid('risk-level')), '高危');
  await c.click(tid('reject'));
  assert.equal((await blind).code, 4001);
});
