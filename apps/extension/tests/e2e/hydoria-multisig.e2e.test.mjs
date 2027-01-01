// Hydoria 多签端到端：三个独立浏览器配置（三个钱包），成员之间只靠复制文本交换签名；模拟网关按节点规则核对。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ACC0, ACC1, MNEMONIC, PASSWORD, launch, nextConfirm } from './harness.mjs';
import { startHydoriaMock } from './hydoria-mock.mjs';
import * as sdk from '../../vendor/hydoria-sdk/index.js';

const E18 = 10n ** 18n;
const tid = (id) => `[data-testid="${id}"]`;
const M = ACC0.toLowerCase(); // 改为多签的账户
const A = ACC1.toLowerCase();
const PHRASES = [MNEMONIC, 'legal winner thank year wave sausage worth useful legal winner thank yellow', 'letter advice cage absurd amount doctor acoustic avoid letter advice cage above'];
const wallets = [];
let gw;

before(async () => { gw = await startHydoriaMock({ funded: { [M]: 100n * E18 } }); });
after(async () => {
  for (const w of wallets) { await w.ctx.close(); rmSync(w.dir, { recursive: true, force: true }); }
  gw?.stop();
});

async function waitFor(fn, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('等待超时');
}

async function open(phrase) {
  const dir = mkdtempSync(join(tmpdir(), 'pqw-ms-'));
  const { ctx, extId } = await launch(dir);
  const page = await ctx.newPage();
  const w = { dir, ctx, extId, page };
  wallets.push(w);
  await page.goto(`chrome-extension://${extId}/wallet.html`);
  await page.click(tid('go-import'));
  await page.fill(tid('phrase'), phrase);
  await page.fill(tid('pw'), PASSWORD);
  await page.fill(tid('pw2'), PASSWORD);
  await page.click(tid('import'));
  await page.click(tid('skip-auth'));
  await page.click(tid('start-testnet'));
  await page.waitForSelector(tid('tab-assets'));
  const r = await page.evaluate((config) => chrome.runtime.sendMessage({ type: 'hydoriaAddNetwork', config }), gw.config({ evmRpc: undefined }));
  assert.equal(r.error, undefined);
  if (phrase === MNEMONIC) await page.evaluate(() => chrome.runtime.sendMessage({ type: 'addAccount' }));
  await page.reload();
  await page.click(tid('network'));
  await page.click(`[data-net="hyd:hydoria:${gw.pins.evmChainId}"]`);
  await page.click(tid('tab-hreceive'));
  w.address = (await page.textContent(tid('receive-address'))).toLowerCase();
  await page.click(tid('tab-haccounts'));
  await page.click(tid('ha-multisig'));
  await page.waitForSelector(tid('hydoria-multisig'));
  return w;
}

async function approve(page, check, to = ACC1) {
  await page.bringToFront();
  await page.waitForSelector(tid('risk-level'));
  if (check) await check(page);
  for (const cb of await page.$$('[data-testid^="ack-"]')) await cb.check();
  const tail = await page.$(tid('tail-input'));
  if (tail) await tail.fill(to.slice(-4));
  await page.waitForSelector(`${tid('approve')}:not([disabled])`, { timeout: 15_000 });
  await page.click(tid('approve'));
  const pw = await page.waitForSelector(tid('confirm-password'), { timeout: 4_000 }).catch(() => null);
  if (pw) {
    await pw.fill(PASSWORD);
    await page.click(tid('approve'));
  }
  await page.waitForSelector(`${tid('result')}, ${tid('error')}`, { timeout: 30_000 });
  const err = await page.$(tid('error'));
  if (err) throw new Error(`确认失败：${await err.textContent()}`);
}

const send = (w, m) => w.page.evaluate((x) => chrome.runtime.sendMessage({ type: 'hydoriaCosign', ...x }), m);
async function click(w, sel) { await w.page.bringToFront(); await w.page.click(sel); }
async function sign(w, check, to) {
  await w.page.bringToFront();
  await w.page.waitForSelector(tid('cs-sign'));
  await approve(await nextConfirm(w.ctx, () => w.page.click(tid('cs-sign')), w.page), check, to);
  await w.page.bringToFront();
}
/** from 的最新请求文本 → to 用界面导入 */
async function pass(from, to) {
  await from.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await click(from, tid('cs-copy'));
  const text = await from.page.evaluate(() => navigator.clipboard.readText());
  await importText(to, text);
  await to.page.waitForSelector(tid('ms-dialog'), { state: 'detached' });
  return text;
}
async function importText(w, text) {
  await click(w, tid('cs-import'));
  await w.page.fill(tid('ms-text'), text);
  await w.page.click(tid('ms-ok'));
}
async function refused(w, text, re) {
  await importText(w, text);
  const alert = await w.page.waitForSelector(`${tid('ms-dialog')} [role="alert"]`);
  assert.match(await alert.textContent(), re);
  await w.page.keyboard.press('Escape');
}
const signedCount = (w, n) => w.page.waitForSelector(`[data-cs][data-signed="${n}"]`, { timeout: 15_000 }).catch(async (e) => { throw new Error(`${e.message}\n${await w.page.innerText(tid('hydoria-multisig'))}\n${JSON.stringify(await send(w, { action: 'list' })).slice(0, 900)}`); });

let O, B, C;
test('M1 单钥账户改为 2/3 多签：新成员同意后才能提交，高风险须勾选', async () => {
  [O, B, C] = [await open(PHRASES[0]), await open(PHRASES[1]), await open(PHRASES[2])];
  assert.equal(O.address, M);
  await click(O, tid('ms-setup'));
  assert.match(await O.page.innerText(tid('ms-evm-unknown')), /未能完整核实 EVM 余额/);
  await O.page.fill(tid('ms-members'), [A, B.address, C.address].join('\n'));
  await O.page.fill(tid('ms-threshold'), '2');
  assert.ok(await O.page.isDisabled(tid('ms-ok')));
  await O.page.check(tid('ms-ack'));
  if (process.env.SHOTS) await O.page.screenshot({ path: `${process.env.SHOTS}/ms-setup.png` });
  await O.page.click(tid('ms-ok'));
  const members = O.page.locator(tid('cs-members'));
  assert.match(await members.locator('summary').innerText(), /拟议多签 2\/3/);
  for (const a of [A, B.address, C.address]) assert.ok((await members.innerText()).includes(a.slice(0, 6)));
  await members.locator('summary').click();
  for (const a of [A, B.address, C.address]) assert.ok((await members.innerText()).includes(a));
  if (process.env.SHOTS) await O.page.screenshot({ path: `${process.env.SHOTS}/ms-members.png` });
  await sign(O, async (p) => assert.match(await p.textContent(tid('hydoria-manage')), /2\/3/));
  await signedCount(O, 1);
  assert.equal(await O.page.locator(tid('cs-submit')).count(), 0);
  await pass(O, B);
  await sign(B, async (p) => {
    assert.match(await p.textContent(tid('action')), /同意成为多签成员/);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/ms-accept.png` });
  });
  await signedCount(B, 2);
  assert.equal(await B.page.locator(tid('cs-submit')).count(), 0); // B 不控制这个账户，不能代为提交
  assert.match(await B.page.innerText('[data-cs]'), /签名已齐，请复制请求交给当前控制者/);
  assert.doesNotMatch(await B.page.innerText('[data-cs]'), /还差 0/);
  if (process.env.SHOTS) await B.page.screenshot({ path: `${process.env.SHOTS}/ms-return.png` });
  await pass(B, O);
  await signedCount(O, 2);
  assert.match(await O.page.innerText('[data-cs]'), /签名已够/);
  assert.equal(gw.state.multisigs.size, 0);
  await approve(await nextConfirm(O.ctx, () => O.page.click(tid('cs-submit')), O.page), async (p) => {
    assert.ok(await p.locator('[data-testid^="ack-"]').count());
    if (process.env.SHOTS) { await p.setViewportSize({ width: 440, height: 760 }); await p.screenshot({ path: `${process.env.SHOTS}/ms-convert.png` }); }
  });
  await waitFor(() => gw.state.multisigs.get(M)?.revision === 1);
  assert.deepEqual(gw.state.multisigs.get(M).members, [A, B.address, C.address].sort());
  await O.page.bringToFront();
  await O.page.waitForSelector(`[data-ms="${M}"]`);
  await waitFor(async () => (await O.page.locator('[data-cs]').count()) === 0); // 序号已用，请求自动清除
});

let transfer;
test('M2 2/3 转账：O 发起，C 导入后签名并提交；一个签名不能提交', async () => {
  // 账户自己改成了多签，默认就按多签操作
  await click(O, tid('tab-hsend'));
  await O.page.fill(tid('hydoria-to'), ACC1);
  await O.page.fill(tid('hydoria-amount'), '2');
  await approve(await nextConfirm(O.ctx, () => O.page.click(tid('hydoria-submit')), O.page), async (p) => assert.match(await p.textContent(tid('hydoria-sub')), /多签账户/));
  await click(O, tid('tab-haccounts'));
  await signedCount(O, 1);
  assert.equal(await O.page.locator(tid('cs-submit')).count(), 0);
  const early = await send(O, { action: 'submit', id: await O.page.getAttribute('[data-cs]', 'data-cs') });
  assert.match(JSON.stringify(early), /HYDORIA_COSIGN_MORE/);
  transfer = await pass(O, C);
  await sign(C);
  await signedCount(C, 2);
  if (process.env.SHOTS) {
    await C.page.setViewportSize({ width: 1280, height: 960 });
    await C.page.screenshot({ path: `${process.env.SHOTS}/ms-requests.png` });
    await C.page.click(tid('ha-agents'));
    await C.page.selectOption(tid('hydoria-picker'), M);
    await C.page.waitForTimeout(500);
    await C.page.screenshot({ path: `${process.env.SHOTS}/ms-agents.png` });
    await C.page.click(tid('ha-multisig'));
    await C.page.setViewportSize({ width: 480, height: 900 });
    await C.page.screenshot({ path: `${process.env.SHOTS}/ms-narrow.png` });
    await C.page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await C.page.setViewportSize({ width: 1280, height: 960 });
    await C.page.waitForTimeout(400);
    await C.page.screenshot({ path: `${process.env.SHOTS}/ms-dark.png` });
    await C.page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await C.page.click(tid('ha-agents'));
    await C.page.selectOption(tid('hydoria-picker'), 'main');
    await C.page.click(tid('agent-new'));
    await C.page.waitForTimeout(300);
    await C.page.screenshot({ path: `${process.env.SHOTS}/agent-dialog.png` });
    await C.page.keyboard.press('Escape');
    await C.page.click(tid('ha-multisig'));
  }
  assert.equal(gw.balance('native', A), 0n);
  await C.page.click(tid('cs-submit'));
  await waitFor(() => gw.balance('native', A) === 2n * E18);
  const { inspected } = gw.state.submissions.at(-1);
  assert.equal(inspected.signer, M);
  assert.equal(inspected.proof.proofs.length, 2);
  await waitFor(async () => (await C.page.locator('[data-cs]').count()) === 0);
});

test('M3 导入时拒绝重复成员、非成员、改动、错链和过期请求', async () => {
  await refused(B, transfer, /不能再用/); // 已执行，账本版本已变
  await refused(B, 'hello', /不是有效/);
  // 新请求作为改动的底稿
  await O.page.click(tid('tab-hsend'));
  await O.page.fill(tid('hydoria-to'), ACC1);
  await O.page.fill(tid('hydoria-amount'), '1');
  await approve(await nextConfirm(O.ctx, () => O.page.click(tid('hydoria-submit')), O.page));
  await click(O, tid('tab-haccounts'));
  await signedCount(O, 1);
  await O.page.click(tid('cs-copy'));
  const good = JSON.parse(await O.page.evaluate(() => navigator.clipboard.readText()));
  const domain = { evmChainId: BigInt(gw.pins.evmChainId), chainDomain: gw.pins.chainDomain };
  const i = sdk.inspectNativeIntentV2(good.intent, 4096);
  const digest = sdk.actionDigestV1(domain, { ...i, payload: Buffer.from(good.intent, 'hex') });
  const outsider = sdk.secp256k1SignerV1(new Uint8Array(32).fill(9));
  const proof = Buffer.from(sdk.encodeKeyProofV1(await sdk.keyProofV1(outsider, digest))).toString('hex');
  await refused(B, JSON.stringify({ ...good, proofs: [proof] }), /不是成员/);
  await refused(B, JSON.stringify({ ...good, proofs: [good.proofs[0].slice(0, -2) + (good.proofs[0].endsWith('00') ? '01' : '00')] }), /无效签名/);
  await refused(B, JSON.stringify({ ...good, intent: good.intent.slice(0, -2) + (good.intent.endsWith('00') ? '01' : '00') }), /./);
  await refused(B, JSON.stringify({ ...good, chainDomain: 'ab'.repeat(32) }), /另一条链/);
  const policy = { account: M, nonce: String(Date.now() - 3 * 86_400_000), revision: '1', threshold: 1, members: [B.address] };
  await refused(B, JSON.stringify({ hydoriaCosign: 1, chainDomain: gw.pins.chainDomain, account: M, policy, proofs: [] }), /已过期/);
  await refused(B, JSON.stringify({ hydoriaCosign: 1, chainDomain: gw.pins.chainDomain, account: M, policy: { ...policy, nonce: String(Date.now()), members: [B.address, B.address] }, proofs: [] }), /1 到 16 个不同的地址/);
  await waitFor(async () => (await B.page.locator('[data-cs]').count()) === 0);
  // 同一签名重复导入只算一个
  await importText(B, JSON.stringify({ ...good, proofs: [good.proofs[0], good.proofs[0]] }));
  await signedCount(B, 1);
  await importText(B, JSON.stringify(good));
  await B.page.waitForSelector(tid('ms-dialog'), { state: 'detached' });
  await signedCount(B, 1);
  // 链上只留最近 100 个序号：都比请求新时，请求已不能执行，自动清除
  const kept = gw.state.nonces.get(M);
  gw.state.nonces.set(M, Array.from({ length: 100 }, (_, k) => i.nonce + 1n + BigInt(k)));
  await waitFor(async () => (await send(O, { action: 'list' })).result.length === 0);
  gw.state.nonces.set(M, kept);
  for (const w of [O, B]) for (let k = await w.page.locator(tid('cs-remove')).count(); k > 0; k--) { await click(w, tid('cs-remove')); await waitFor(async () => (await w.page.locator(tid('cs-remove')).count()) < k); }
});

test('M4 多签账户划到 Spot 再划回、撤销代理', async () => {
  const joint = async (start, check) => {
    await start();
    await click(O, tid('tab-haccounts'));
    await signedCount(O, 1);
    if (check) await check(O);
    await pass(O, B);
    await sign(B);
    await signedCount(B, 2);
    if (check) await check(B);
    await B.page.click(tid('cs-submit'));
  };
  const move = (from, amount) => joint(async () => {
    await click(O, tid('tab-hsend'));
    await O.page.click(tid('hydoria-op-move'));
    assert.equal(await O.page.locator(`${tid('hydoria-from')} option[value="evm"]`).count(), 0);
    if (from !== 'native') await O.page.selectOption(tid('hydoria-from'), from);
    await O.page.fill(tid('hydoria-amount'), amount);
    await approve(await nextConfirm(O.ctx, () => O.page.click(tid('hydoria-submit')), O.page));
  });
  const gone = () => Promise.all([O, B].map((w) => waitFor(async () => (await w.page.locator('[data-cs]').count()) === 0)));
  await move('native', '3');
  await waitFor(() => gw.balance('spot', M) === 3n * E18);
  await gone();
  await move('spot', '1');
  await waitFor(() => gw.balance('spot', M) === 2n * E18);
  await gone();
  const bot = sdk.secp256k1SignerV1(new Uint8Array(32).fill(5));
  gw.state.agents.set(M, new Map([[0, { name: 'bot', key: bot.key.key, approvedMs: 1n, expiresMs: BigInt(Date.now() + 86_400_000), revokedMs: 0n }]]));
  await joint(async () => {
    await O.page.click(tid('ha-agents'));
    assert.equal(await O.page.locator(tid('agent-new')).count(), 1); // 多签账户也能新建代理
    await O.page.waitForSelector(tid('agent-revoke'));
    await approve(await nextConfirm(O.ctx, () => O.page.click(tid('agent-revoke')), O.page), async p => {
      assert.match(await p.innerText(tid('hydoria-manage')), /bot.*槽位 0.*\s0x[0-9a-f]{40}/i);
    });
    await click(O, tid('ha-multisig'));
  }, async w => {
    assert.match(await w.page.innerText('[data-cs]'), /撤销代理（槽位 0）/);
    assert.equal((await w.page.innerText(tid('cs-agent'))).toLowerCase(), 'bot · ' + bot.address.toLowerCase());
    if (w === B && process.env.SHOTS) await w.page.screenshot({ path: process.env.SHOTS + '/revoke-ready.png', animations: 'disabled' });
  });
  await waitFor(() => gw.state.agents.get(M).get(0).revokedMs > 0n);
  await gone();
});

test('M5 修改成员：新成员同意，再由现任成员联合签名', async () => {
  await click(O, tid('ms-setup'));
  await O.page.fill(tid('ms-members'), [A, B.address].join('\n'));
  await O.page.fill(tid('ms-threshold'), '1');
  await O.page.click(tid('ms-ok'));
  await sign(O);
  // 达到新门限后生成更改请求，并由现任成员先签
  await O.page.waitForSelector('[data-kind="policy"][data-signed="1"]');
  await approve(await nextConfirm(O.ctx, () => O.page.click(tid('cs-submit')), O.page), async (p) => assert.match(await p.textContent(tid('hydoria-manage')), /1\/2/));
  await O.page.bringToFront();
  await O.page.waitForSelector('[data-kind="action"][data-signed="1"]');
  assert.equal(await O.page.locator(tid('cs-submit')).count(), 0); // 旧门限 2
  const checkProposal = async (w, signed) => {
    const row = w.page.locator('[data-kind="action"]');
    assert.equal(await row.locator('.ic-circle').innerText(), signed + '/2');
    const details = row.locator(tid('cs-members'));
    assert.match(await details.locator('summary').innerText(), /拟议多签 1\/2/);
    await details.locator('summary').click();
    assert.deepEqual(await details.locator('.mono').allInnerTexts(), [A, B.address].sort());
  };
  await checkProposal(O, 1);
  await pass(O, C);
  await sign(C, async (p) => assert.ok(await p.locator('[data-testid^="ack-"]').count())); // C 被移出，提示本钱包不再是成员
  await signedCount(C, 2);
  await checkProposal(C, 2);
  if (process.env.SHOTS) await C.page.screenshot({ path: process.env.SHOTS + '/members-ready.png', animations: 'disabled' });
  await C.page.click(tid('cs-submit'));
  await waitFor(() => gw.state.multisigs.get(M).revision === 2);
  assert.equal(gw.state.multisigs.get(M).threshold, 1);
  // C 签过这笔操作，生效后已不是成员。重新加载也不应留下“不是成员”的错误行。
  await C.page.reload();
  await click(C, tid('tab-haccounts'));
  await click(C, tid('ha-multisig'));
  assert.deepEqual((await send(C, { action: 'list' })).result, []);
  await C.page.waitForSelector('[data-cs]', { state: 'detached', timeout: 5000 });
  if (process.env.SHOTS) await C.page.screenshot({ path: process.env.SHOTS + '/removed-member.png' });
});

test('M7 已有子账户和代理的账户改为多签（原钥匙也是成员），之后由成员联合管理子账户', async () => {
  const key = sdk.secp256k1SignerV1(new Uint8Array(32).fill(6)).key.key;
  const S0 = sdk.subAccountAddressV1(A, 0);
  const S1 = sdk.subAccountAddressV1(A, 1);
  gw.state.balances.set(`native:${A}`, 50n * E18);
  gw.state.balances.set(`native:${S0}`, 10n * E18);
  gw.state.balances.set(`spot:${S0}`, 4n * E18);
  gw.state.subs.set(A, new Map([[0, 'grid']]));
  gw.state.agents.set(A, new Map([[0, { name: 'old', key, approvedMs: 1n, expiresMs: BigInt(Date.now() + 86_400_000), revokedMs: 0n }]]));
  // O 切到账户 2
  await click(O, tid('account'));
  await O.page.click('[data-acct="a:1"]');
  await click(O, tid('tab-haccounts'));
  assert.match(await O.page.innerText(tid('ha-main')), /单钥/);
  await click(O, tid('ha-multisig'));
  await click(O, tid('ms-setup'));
  assert.equal((await O.page.inputValue(tid('ms-members'))).trim().toLowerCase(), A); // 预填自己的地址
  await O.page.fill(tid('ms-members'), [A, B.address].join('\n'));
  await O.page.fill(tid('ms-threshold'), '2');
  await O.page.check(tid('ms-ack'));
  await O.page.click(tid('ms-ok'));
  await sign(O);
  await signedCount(O, 1);
  await pass(O, B);
  await sign(B);
  await signedCount(B, 2);
  await pass(B, O);
  await signedCount(O, 2);
  await approve(await nextConfirm(O.ctx, () => O.page.click(tid('cs-submit')), O.page));
  await waitFor(() => gw.state.multisigs.get(A)?.revision === 1);
  await O.page.bringToFront();
  await O.page.waitForSelector(`${tid('ha-main')} :text("2/2")`);
  assert.equal(gw.state.agents.get(A).get(0).revokedMs, 0n); // 原代理不受影响
  await click(O, tid('ha-multisig'));
  assert.equal(await O.page.locator(`[data-ms="${M}"] ${tid('ms-forget')}`).count(), 0); // 本钱包自己的账户不能移除
  await Promise.all([O, B].map((w) => waitFor(async () => (await w.page.locator('[data-cs]').count()) === 0)));

  const finish = async (check, to) => {
    await click(O, tid('tab-haccounts'));
    await click(O, tid('ha-multisig'));
    await signedCount(O, 1);
    await pass(O, B);
    await sign(B, check, to);
    await signedCount(B, 2);
    await B.page.click(tid('cs-submit'));
  };
  const gone = () => Promise.all([O, B].map((w) => waitFor(async () => (await w.page.locator('[data-cs]').count()) === 0)));

  // 新建子账户：一个签名不会生效；待签期间再建一个不会撞序号
  await click(O, tid('ha-subs'));
  await click(O, tid('sub-new'));
  await O.page.fill(tid('sub-name'), 'mm');
  await approve(await nextConfirm(O.ctx, () => O.page.click(tid('sub-submit')), O.page));
  await O.page.bringToFront();
  await O.page.waitForSelector('[data-cs]'); // 自动切到多签页
  assert.equal(gw.state.subs.get(A).size, 1);
  const second = await nextConfirm(O.ctx, () => O.page.evaluate(() => { chrome.runtime.sendMessage({ type: 'hydoriaManage', accountIndex: 1, op: { kind: 'set-sub-account', name: 'next' } }); }), O.page);
  assert.match(await second.textContent(tid('hydoria-manage')), /子账户 2/);
  assert.match(await second.textContent(tid('action')), /^开立子账户$/);
  await second.click(tid('reject'));
  await waitFor(async () => JSON.stringify(await send(O, { action: 'list' })).split('"id"').length === 2); // 拒绝后不留空请求
  await finish();
  await waitFor(() => gw.state.subs.get(A).get(1) === 'mm');
  await gone();

  // 子账户转账：主账户的多签成员签名
  await click(O, tid('tab-hsend'));
  await O.page.selectOption(tid('hydoria-picker'), '0');
  await O.page.fill(tid('hydoria-to'), C.address);
  await O.page.fill(tid('hydoria-amount'), '3');
  await approve(await nextConfirm(O.ctx, () => O.page.click(tid('hydoria-submit')), O.page), async (p) => {
    assert.match((await p.textContent(tid('hydoria-joint'))).toLowerCase(), new RegExp(A));
    assert.match((await p.textContent(tid('hydoria-sub'))).toLowerCase(), new RegExp(S0));
    assert.match(await p.textContent(tid('tech')), /多签成员签名/);
    assert.equal(await p.getByTestId('hydoria-request').count(), 1);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/ms-sub-confirm.png` });
  }, C.address);
  const before = gw.balance('native', C.address);
  await finish(async (p) => assert.match((await p.textContent(tid('hydoria-joint'))).toLowerCase(), new RegExp(A)), C.address);
  await waitFor(() => gw.balance('native', C.address) === before + 3n * E18);
  const { inspected } = gw.state.submissions.at(-1);
  assert.deepEqual([inspected.account, inspected.signer, inspected.proof.proofs.length], [S0, A, 2]);
  await gone();

  // 子账户从 Spot 划回：走 Spot 帧
  await click(O, tid('tab-hsend'));
  await O.page.click(tid('hydoria-op-move'));
  await O.page.selectOption(tid('hydoria-from'), 'spot');
  await O.page.fill(tid('hydoria-amount'), '1');
  await approve(await nextConfirm(O.ctx, () => O.page.click(tid('hydoria-submit')), O.page));
  await finish();
  await waitFor(() => gw.balance('spot', S0) === 3n * E18);
  await gone();

  // 给多签账户的子账户新建代理
  await click(O, tid('ha-agents'));
  await O.page.selectOption(tid('hydoria-picker'), '0');
  await click(O, tid('agent-new'));
  await O.page.fill(tid('agent-name'), 'bot');
  await O.page.click(tid('agent-generate'));
  await O.page.check(tid('agent-saved'));
  await approve(await nextConfirm(O.ctx, () => O.page.click(tid('agent-submit')), O.page));
  await O.page.bringToFront();
  await O.page.waitForSelector('[data-cs]');
  await finish();
  await waitFor(() => gw.state.agents.get(S0)?.size === 1);
  await gone();
  assert.equal(gw.balance('native', S1), 0n);
  if (process.env.SHOTS) for (const t of ['subs', 'agents', 'multisig']) { await click(O, tid(`ha-${t}`)); await O.page.waitForTimeout(400); await O.page.screenshot({ path: `${process.env.SHOTS}/joint-${t}.png` }); }
});

test('M8 弹窗不能发起多签操作，英文界面没有遗漏', async () => {
  const popup = await O.ctx.newPage();
  await popup.goto(`chrome-extension://${O.extId}/popup.html`);
  for (const type of ['hydoriaCosign', 'hydoriaMultisigs']) {
    const r = await popup.evaluate((t) => chrome.runtime.sendMessage({ type: t, action: 'list' }), type);
    assert.ok(r.error, JSON.stringify(r));
  }
  await popup.close();
  await O.page.evaluate(() => chrome.runtime.sendMessage({ type: 'setSettings', patch: { language: 'en' } }));
  await O.page.reload();
  await O.page.click(tid('tab-haccounts'));
  await O.page.click(tid('ha-multisig'));
  await O.page.waitForSelector(`[data-ms="${A}"]`);
  if (process.env.SHOTS) await O.page.screenshot({ path: `${process.env.SHOTS}/ms-en.png` });
  assert.doesNotMatch(await O.page.innerText(tid('hydoria-accounts')), /[一-鿿]/);
  // 确认窗口：用户起的名字（账户、网络）除外，不能有中文
  const own = (x) => x.replaceAll(/账户 \d+/g, '').replaceAll('模拟', '');
  const manage = (accountIndex, op) => () => O.page.evaluate((m) => { chrome.runtime.sendMessage({ type: 'hydoriaManage', ...m }); }, { accountIndex, op });
  const check = async (name, open) => {
    const p = await nextConfirm(O.ctx, open, O.page);
    await p.waitForSelector(tid('risk-level'));
    const text = own(await p.innerText('body'));
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/en-${name}.png`, fullPage: true });
    await p.click(tid('reject'));
    assert.doesNotMatch(text, /[一-鿿]/, name);
  };
  await check('create', manage(1, { kind: 'set-sub-account', name: 'en' }));
  await check('rename', manage(1, { kind: 'set-sub-account', index: 0, name: 'en' }));
  await check('revoke', manage(1, { kind: 'revoke-all-agents' }));
  await click(O, tid('ha-agents'));
  await click(O, tid('agent-new'));
  await O.page.fill(tid('agent-name'), 'en');
  await O.page.click(tid('agent-generate'));
  await O.page.check(tid('agent-saved'));
  await check('agent', () => O.page.click(tid('agent-submit')));
});
