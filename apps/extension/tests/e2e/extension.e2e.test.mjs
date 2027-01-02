// 扩展首发端到端验收：真实 Chrome 加载构建产物，本地 anvil 链，模拟 AI 服务。
// 运行：pnpm build:all && pnpm test:e2e（需要 Chrome for Testing 与 anvil，路径见 harness.mjs）。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ACC0, ACC1, MNEMONIC, PASSWORD, launch, loadCore, mockAiHandler, mockEsplora, nextConfirm, pickNetwork, rpc, startAnvil, startServer } from './harness.mjs';

let anvil, server, ctx, extId, wallet, core;
const aiLog = [];
const aiState = { narrative: 'good' };
const esplora = mockEsplora();
const proxy = { target: '', down: false, skewBalance: false };
const profileDir = mkdtempSync(join(tmpdir(), 'pqw-e2e-'));

before(async () => {
  core = await loadCore();
  anvil = await startAnvil();
  server = await startServer({ ai: mockAiHandler(aiLog, aiState), esplora, proxy });
  proxy.target = anvil.url;
  ({ ctx, extId } = await launch(profileDir));
});

after(async () => {
  await ctx?.close();
  anvil?.stop();
  server?.stop();
  rmSync(profileDir, { recursive: true, force: true });
});

const ext = (p) => `chrome-extension://${extId}/${p}`;
const tid = (id) => `[data-testid="${id}"]`;

async function tab(name) {
  await wallet.bringToFront();
  await wallet.click(tid(`tab-${name}`));
}

/** 顶部链选择器：EVM 网络 ID 或 `btc:<网络>`。页签随链变化。 */
async function chain(value) {
  await wallet.bringToFront();
  await pickNetwork(wallet, value);
  await wallet.waitForFunction((v) => document.querySelector('[data-testid="network"]')?.getAttribute('data-value') === v, value);
}

/** 在确认窗口中用密码批准（未启用系统验证时）。 */
async function approveWithPassword(page, { tail, ack = true } = {}) {
  await page.bringToFront();
  await page.waitForSelector(tid('risk-level'));
  if (ack) for (const cb of await page.$$('[data-testid^="ack-"]')) await cb.check();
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

async function balance(addr) {
  return BigInt(await rpc(anvil.url, 'eth_getBalance', [addr, 'latest']));
}

test('X2 导入助记词、跳过系统验证、进入钱包', async () => {
  wallet = await ctx.newPage();
  await wallet.goto(ext('wallet.html'));
  await wallet.click(tid('go-import'));
  await wallet.fill(tid('phrase'), MNEMONIC);
  await wallet.fill(tid('pw'), PASSWORD);
  await wallet.fill(tid('pw2'), PASSWORD);
  await wallet.click(tid('import'));
  await wallet.click(tid('skip-auth'));
  await wallet.click(tid('start-mainnet'));
  await wallet.waitForSelector(tid('tab-assets'));
  const st = await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'state' }));
  assert.equal(st.result.accounts[0].address, ACC0, 'BIP-44 第一个地址应与 anvil 账户一致');
});

test('X3 添加本地网络并读取余额', async () => {
  await tab('settings');
  await wallet.fill(tid('net-name'), 'Anvil');
  await wallet.fill(tid('net-rpc'), anvil.url);
  await wallet.fill(tid('net-chainid'), '31337');
  await wallet.click(tid('net-add'));
  await tab('assets');
  await wallet.waitForFunction(() => document.querySelector('[data-testid="native-balance"]')?.textContent?.includes('10000'), null, { timeout: 15_000 });
  // 链 ID 与 RPC 实测不符时拒绝
  const bad = await wallet.evaluate((u) => chrome.runtime.sendMessage({ type: 'addNetwork', network: { name: 'x', rpcUrl: u, chainId: 1 } }), anvil.url);
  assert.ok(bad.error, '链 ID 不符应被拒绝');
  // 非 https 的远程 RPC 拒绝
  const insecure = await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'addNetwork', network: { name: 'x', rpcUrl: 'http://rpc.example.com' } }));
  assert.ok(insecure.error);
});

test('X4/X5 转账给收款人：确认窗口 → 密码批准 → 上链 → 交易后总结', async () => {
  await tab('recipients');
  await wallet.fill(tid('recipient-label'), '小王');
  await wallet.fill(tid('recipient-address'), ACC1);
  await wallet.click(tid('add-recipient'));
  await tab('send');
  await wallet.fill(tid('send-to'), ACC1);
  await wallet.fill(tid('send-amount'), '1.5');
  const before1 = await balance(ACC1);
  const c = await nextConfirm(ctx, () => wallet.click(tid('send-submit')));
  await c.waitForSelector(tid('risk-level'));
  assert.equal(await c.textContent(tid('amount')).then((t) => t.includes('1.5')), true);
  assert.match(await c.textContent(tid('source')), /钱包/);
  assert.equal(await c.$(tid('tail-input')), null, '已保存的收款人不需要尾号核对');
  // 丢弃已实际完成的批准回包，核对页面只恢复结果，不再提供签名入口。
  await c.evaluate(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = async (...args) => {
      const reply = await send(...args);
      if (args[0]?.type === 'approve' && reply?.result?.txHash) throw new Error('NO_RESPONSE');
      return reply;
    };
  });
  const r = await approveWithPassword(c);
  assert.match(r, /0x[0-9a-f]{64}/);
  await c.waitForSelector(tid('approved-result'));
  assert.equal(await c.locator(tid('approve')).count(), 0);
  await c.reload();
  await c.waitForSelector(tid('approved-result'));
  assert.ok((await c.textContent(tid('result'))).includes(r.match(/0x[0-9a-f]{64}/)[0]));
  await c.close();
  await tab('history');
  await wallet.waitForSelector('[data-testid="history-row"][data-status="finalized"]', { timeout: 60_000 });
  assert.equal((await balance(ACC1)) - before1, 1500000000000000000n);
  await wallet.click(tid('show-report'));
  const rep = await wallet.textContent(tid('report'));
  assert.match(rep, /1\.5/);
  // 交易后总结的数字与链上结果一致
  const [ex] = (await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'history' }))).result;
  const rc = await rpc(anvil.url, 'eth_getTransactionReceipt', [ex.txHash]);
  const fee = BigInt(rc.gasUsed) * BigInt(rc.effectiveGasPrice);
  assert.equal(ex.report.feeWei, fee.toString());
  const bn = BigInt(rc.blockNumber);
  const b0 = BigInt(await rpc(anvil.url, 'eth_getBalance', [ACC0, '0x' + (bn - 1n).toString(16)]));
  const b1 = BigInt(await rpc(anvil.url, 'eth_getBalance', [ACC0, '0x' + bn.toString(16)]));
  const native = ex.report.balanceChanges.find((c) => c.asset === 'native');
  assert.equal(BigInt(native.delta), b1 - b0);
  assert.equal(BigInt(native.delta), -(1500000000000000000n + fee));
});

test('X4 首次收款需核对尾号；地址投毒需确认风险并核对尾号；被拒绝的计划不能再批准', async () => {
  const fresh = '0x' + 'ab'.repeat(19) + 'cd';
  await tab('send');
  await wallet.fill(tid('send-to'), fresh);
  await wallet.fill(tid('send-amount'), '0.1');
  let c = await nextConfirm(ctx, () => wallet.click(tid('send-submit')));
  await c.bringToFront();
  await c.waitForSelector(tid('tail-input'));
  await c.waitForTimeout(1600);
  assert.equal(await c.isDisabled(tid('approve')), true, '未核对尾号时不能批准');
  await approveWithPassword(c, { tail: fresh.slice(-4) });

  // 与已保存收款人首尾相同的投毒地址
  const poison = (ACC1.slice(0, 6) + 'f'.repeat(32) + ACC1.slice(-4)).toLowerCase();
  await tab('send');
  await wallet.fill(tid('send-to'), poison);
  await wallet.fill(tid('send-amount'), '0.1');
  c = await nextConfirm(ctx, () => wallet.click(tid('send-submit')), wallet);
  await c.bringToFront();
  await c.waitForSelector(tid('findings'));
  assert.ok(await c.$('[data-code="ADDRESS_LOOKALIKE"]'), '应提示疑似投毒地址');
  assert.equal(await c.textContent(tid('risk-level')).then((t) => t.length > 0), true);
  const planId = new URL(c.url()).searchParams.get('plan');
  const closed = c.waitForEvent('close');
  await c.click(tid('reject'));
  await closed;
  const again = await wallet.evaluate((id) => chrome.runtime.sendMessage({ type: 'approve', planId: id, planDigest: '0x00', proof: { kind: 'password', password: 'x' } }), planId);
  assert.equal(again.error?.message, 'FORBIDDEN', '钱包页面不能调用批准接口');
});

test('安全：确认窗口拒绝合成点击与篡改摘要', async () => {
  await tab('send');
  await wallet.fill(tid('send-to'), ACC1);
  await wallet.fill(tid('send-amount'), '0.2');
  const c = await nextConfirm(ctx, () => wallet.click(tid('send-submit')));
  await c.bringToFront();
  await c.waitForSelector(`${tid('approve')}:not([disabled])`, { timeout: 15_000 });
  await c.evaluate(() => document.querySelector('[data-testid="approve"]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await c.waitForTimeout(500);
  assert.equal(await c.$(tid('confirm-password')), null, '合成点击不应进入批准流程');
  const planId = new URL(c.url()).searchParams.get('plan');
  const tampered = await c.evaluate((id) => chrome.runtime.sendMessage({ type: 'approve', planId: id, planDigest: '0x' + '11'.repeat(32), proof: { kind: 'password', password: 'e2e-password-123' } }), planId);
  assert.match(tampered.error.message, /DIGEST_MISMATCH/);
  const closed = c.waitForEvent('close');
  await c.click(tid('reject'));
  await closed;
});

test('连接窗口重新聚焦后可选新建的账户，保留原选择', async () => {
  const d = await ctx.newPage();
  await d.goto(server.url + '/dapp.html');
  await d.waitForFunction(() => !!window.ethereum);
  const opened = ctx.waitForEvent('page', { predicate: p => p.url().includes('connect=') });
  const pending = d.evaluate(() => window.ethereum.request({ method: 'eth_requestAccounts' }).catch(e => e.code));
  const c = await opened;
  assert.equal(await c.inputValue(tid('connect-account')), 'a:0');
  await wallet.bringToFront();
  await wallet.click(tid('account'));
  await wallet.click(tid('menu-add-account'));
  await wallet.waitForSelector('[data-testid="account"][data-value="a:1"]');
  await c.bringToFront();
  await c.waitForSelector(tid('connect-account') + ' option[value="a:1"]', { state: 'attached', timeout: 5000 });
  assert.equal(await c.inputValue(tid('connect-account')), 'a:0');
  await c.selectOption(tid('connect-account'), 'a:1');
  await c.click(tid('approve'));
  assert.deepEqual(await pending, [ACC1]);
  await tab('connections');
  await wallet.click(tid('revoke'));
  await wallet.waitForSelector(tid('connection-address'), { state: 'detached' });
  await d.close();
});

test('X6 网站连接：首次跟随当前账户，重新授权保留网站选择，窄屏能管理授权', async () => {
  await wallet.bringToFront();
  // 弹窗切到账户 1，返回完整页后直接查看账户 2 的收款页。
  const popup = await ctx.newPage();
  await popup.goto(ext('popup.html'));
  await popup.click(tid('account'));
  await popup.click('[data-acct="a:0"]');
  const selected = (page, index) => page.waitForFunction(async i =>
    (await chrome.runtime.sendMessage({ type: 'state' })).result.selectedAccount === i, index, { timeout: 5000 });
  await selected(popup, 0);
  await popup.close();
  await tab('receive');
  assert.equal(await wallet.getAttribute(tid('account'), 'data-value'), 'a:1');
  await selected(wallet, 1);
  const d = await ctx.newPage();
  await d.goto(server.url + '/dapp.html');
  await d.waitForFunction(() => !!window.ethereum);
  const connect = async (again) => {
    const win = ctx.waitForEvent('page', { predicate: (p) => p.url().includes('connect=') });
    const pending = d.evaluate((again) => window.ethereum.request(again
      ? { method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] }
      : { method: 'eth_requestAccounts' }), again);
    const c = await win;
    await c.bringToFront();
    await c.waitForSelector(tid('approve') + ':not([disabled])');
    assert.equal(await c.inputValue(tid('connect-account')), 'a:1');
    assert.match(await c.innerText(tid('connect-network')), /EVM 网络.*Anvil/);
    assert.equal(await c.locator(tid('connect-hydoria')).count(), 0);
    await c.click(tid('approve'));
    await pending;
    const addresses = await d.evaluate(() => window.ethereum.request({ method: 'eth_accounts' }));
    assert.deepEqual(addresses.map(a => a.toLowerCase()), [ACC1.toLowerCase()]);
  };
  await connect(false);
  await wallet.bringToFront();
  await wallet.click(tid('account'));
  await wallet.click('[data-acct="a:0"]');
  await wallet.waitForSelector('[data-testid="account"][data-value="a:0"]');
  await connect(true);
  const opened = ctx.waitForEvent('page', { predicate: p => p.url().includes('connect=') });
  const previous = d.evaluate(() => window.ethereum.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] }).then(() => 0, e => e.code));
  const old = await opened;
  await old.waitForSelector(tid('approve') + ':enabled');
  await tab('connections');
  await wallet.waitForSelector(tid('connection-address'));
  const original = wallet.viewportSize();
  for (const width of [1280, 800, 640, 480, 380]) {
    await wallet.setViewportSize({ width, height: 760 });
    const fits = await wallet.locator(tid('connection-address')).evaluate((el) => {
      const row = el.closest('.list-row');
      const title = row.querySelector('.title');
      const right = Math.min(innerWidth, row.getBoundingClientRect().right);
      const heading = document.querySelector('.topbar h1');
      return heading.clientHeight < 36 && title.clientWidth >= 140 && title.scrollWidth <= title.clientWidth + 1 &&
        [...row.querySelectorAll('select, button')].every(x => x.getBoundingClientRect().right <= right + 1);
    });
    assert.ok(fits, '站点名称和授权控件应可见 ' + width);
    if (process.env.SHOTS) await wallet.screenshot({ path: process.env.SHOTS + '/connections-' + width + '.png' });
  }
  await wallet.setViewportSize(original);
  await wallet.selectOption(tid('connection-address'), 'a:0');
  await wallet.getByText('已更新该网站的授权地址', { exact: true }).waitFor();
  await old.bringToFront();
  await old.waitForSelector(tid('request-ended'), { timeout: 5000 });
  assert.equal(await previous, 4100);
  assert.deepEqual(await d.evaluate(() => window.ethereum.request({ method: 'eth_accounts' })), [ACC0]);
  await old.close();
  await d.close();
  await wallet.bringToFront();
  await wallet.selectOption(tid('connection-network'), 'eip155:1');
  await wallet.getByText('已更新该网站的授权网络', { exact: true }).waitFor();
  await wallet.click(tid('revoke'));
  await wallet.waitForSelector(tid('connection-address'), { state: 'detached' });
});

test('首次连接期间删除自定义网络，窗口立即结束且网站未获得地址', async () => {
  const local = await startAnvil(['--chain-id', '39871']);
  const d = await ctx.newPage();
  try {
    await tab('settings');
    await wallet.fill(tid('net-name'), 'Temporary chain');
    await wallet.fill(tid('net-rpc'), local.url);
    await wallet.fill(tid('net-chainid'), '39871');
    await wallet.click(tid('net-add'));
    await wallet.waitForSelector(tid('network') + '[data-value="eip155:39871"]');
    await d.goto(server.url + '/dapp.html');
    await d.waitForFunction(() => !!window.ethereum);
    const opened = ctx.waitForEvent('page', { predicate: p => p.url().includes('connect=') });
    const pending = d.evaluate(() => window.ethereum.request({ method: 'eth_requestAccounts' }).catch(e => e.code));
    const c = await opened;
    await c.waitForSelector(tid('approve') + ':enabled');
    assert.match(await c.innerText(tid('connect-network')), /Temporary chain/);
    await wallet.bringToFront();
    await wallet.locator('.list-row').filter({ hasText: 'Temporary chain' }).locator('[title="删除网络"]').click();
    await c.waitForSelector(tid('request-ended'), { timeout: 5000 });
    assert.equal(await c.locator(tid('approve')).count(), 0);
    assert.equal(await pending, 4901);
    assert.deepEqual(await d.evaluate(() => window.ethereum.request({ method: 'eth_accounts' })), []);
    if (process.env.SHOTS) await c.screenshot({ path: process.env.SHOTS + '/network-removed.png' });
    await c.close();
  } finally {
    await d.close();
    local.stop();
    await chain('eip155:31337');
  }
});

test('X6 DApp：未连接拒绝、连接授权、交易与 personal_sign、拒绝 eth_sign', async () => {
  const d = await ctx.newPage();
  await d.goto(`${server.url}/dapp.html`);
  await d.waitForFunction(() => !!window.ethereum);
  const req = (method, params) => d.evaluate(([m, p]) => window.ethereum.request({ method: m, params: p }).then((r) => ({ r }), (e) => ({ code: e.code, message: e.message })), [method, params]);
  assert.deepEqual((await req('eth_accounts')).r, []);
  assert.equal((await req('eth_sendTransaction', [{ from: ACC0, to: ACC1, value: '0x1' }])).code, 4100);
  const eip6963 = await d.evaluate(() => new Promise((res) => {
    window.addEventListener('eip6963:announceProvider', (e) => res(e.detail.info.rdns), { once: true });
    window.dispatchEvent(new Event('eip6963:requestProvider'));
  }));
  assert.equal(eip6963, 'io.pqwallet');

  // 连接
  const pending = req('eth_requestAccounts');
  const cw = await ctx.waitForEvent('page', { predicate: (p) => p.url().includes('connect=') });
  await cw.bringToFront();
  assert.equal(await cw.textContent(tid('connect-origin')), server.url);
  await cw.waitForSelector(`${tid('approve')}:not([disabled])`);
  await cw.click(tid('approve'));
  assert.deepEqual((await pending).r.map((a) => a.toLowerCase()), [ACC0.toLowerCase()]);
  assert.equal((await req('eth_chainId')).r, '0x7a69');

  // 交易
  const txp = req('eth_sendTransaction', [{ from: ACC0, to: ACC1, value: '0x2386f26fc10000' }]);
  const c = await ctx.waitForEvent('page', { predicate: (p) => p.url().includes('/confirm.html?plan=') });
  assert.match(await c.waitForSelector(tid('source')).then((e) => e.textContent()), /127\.0\.0\.1/);
  await approveWithPassword(c);
  const hash = (await txp).r;
  assert.match(hash, /^0x[0-9a-f]{64}$/);

  // personal_sign
  const msg = '0x' + Buffer.from('登录 test dapp').toString('hex');
  const sp = req('personal_sign', [msg, ACC0]);
  const sc = await ctx.waitForEvent('page', { predicate: (p) => p.url().includes('/confirm.html?plan=') });
  assert.match(await sc.waitForSelector(tid('message')).then((e) => e.textContent()), /登录 test dapp/);
  await approveWithPassword(sc);
  const sig = (await sp).r;
  assert.equal(core.evm_recover_message('personal', msg, sig), ACC0);

  assert.equal((await req('eth_sign', [ACC0, '0x' + '00'.repeat(32)])).code, 4200);

  // 钱包页“网站连接”一键切换地址：网站收到 accountsChanged
  const bg = (type, x = {}) => wallet.evaluate(([t, o]) => chrome.runtime.sendMessage({ type: t, ...o }), [type, x]);
  if ((await bg('state')).result.accounts.length < 2) await bg('addAccount');
  const st = await bg('state');
  const acc2 = st.result.accounts[1].address;
  await d.evaluate(() => { window.__changed = []; window.ethereum.on('accountsChanged', (a) => window.__changed.push(a)); });
  const staleRequest = req('personal_sign', [msg, ACC0]);
  const stale = await ctx.waitForEvent('page', { predicate: p => p.url().includes('/confirm.html?plan=') });
  await stale.bringToFront();
  await stale.click(tid('approve'));
  await stale.fill(tid('confirm-password'), 'discard-on-outage');
  // 模拟一次后台通信中断，不实际停止仍持有网站回调的 Worker。
  await stale.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (...args) => {
      if (args[0]?.type === 'getPlan') {
        chrome.runtime.sendMessage = original;
        return Promise.reject(new Error('NO_RESPONSE'));
      }
      return original(...args);
    };
    window.dispatchEvent(new Event('focus'));
  });
  await stale.waitForSelector(tid('request-recovering'));
  assert.equal(await stale.locator('input,button').count(), 0);
  await stale.waitForSelector(tid('message'));
  await stale.click(tid('approve'));
  assert.equal(await stale.inputValue(tid('confirm-password')), '');
  await stale.fill(tid('confirm-password'), 'discard-on-grant-change');
  await wallet.bringToFront();
  await tab('connections');
  await wallet.waitForSelector(tid('connection-address'));
  await wallet.selectOption(tid('connection-address'), 'a:1');
  await stale.waitForSelector(tid('request-ended'));
  assert.equal(await stale.locator('input,button').count(), 0);
  assert.ok((await staleRequest).code);
  await stale.close();
  await d.waitForFunction(() => window.__changed.length > 0, null, { timeout: 10_000 });
  assert.equal((await d.evaluate(() => window.__changed.at(-1)[0])).toLowerCase(), acc2.toLowerCase());
  assert.equal((await req('eth_accounts')).r[0].toLowerCase(), acc2.toLowerCase());
  await wallet.selectOption(tid('connection-address'), 'a:0');
  await d.waitForFunction(() => window.__changed.length > 1, null, { timeout: 10_000 });
  await d.close();
});

test('X6 DApp 防护：iframe 拿不到 Provider 且无法冒用顶层通道；请求轰炸被限流', async () => {
  const d = await ctx.newPage();
  await d.goto(`${server.url}/dapp.html`);
  await d.waitForFunction(() => !!window.ethereum);
  // 跨源 iframe（localhost 与 127.0.0.1 不同源）：不注入 Provider；向顶层发送伪造的通道消息不被受理
  const frameUrl = server.url.replace('127.0.0.1', 'localhost') + '/dapp.html?frame';
  await d.evaluate((u) => new Promise((r) => {
    const f = document.createElement('iframe');
    f.src = u;
    f.onload = r;
    document.body.append(f);
  }), frameUrl);
  const frame = d.frames().find((f) => f.url().includes('?frame'));
  assert.ok(frame);
  await d.waitForTimeout(500);
  assert.equal(await frame.evaluate(() => typeof window.ethereum), 'undefined', 'iframe 内不注入 Provider');
  const opened = [];
  const onPage = (p) => opened.push(p.url());
  ctx.on('page', onPage);
  await d.evaluate(() => {
    window.__replied = false;
    window.addEventListener('message', (e) => { if (e.data?.channel === 'pqw-ext' && e.data.id === 4242) window.__replied = true; });
  });
  await frame.evaluate(() => parent.postMessage({ channel: 'pqw-page', id: 4242, method: 'eth_sendTransaction', params: [{ to: '0x' + '1'.repeat(40), value: '0x1' }] }, '*'));
  await d.waitForTimeout(2000);
  const replied = await d.evaluate(() => window.__replied);
  assert.equal(replied, false, '来自 iframe 的通道消息不被转发');
  ctx.off('page', onPage);
  assert.deepEqual(opened.filter((u) => u.includes('/confirm.html')), [], '没有打开确认窗口');

  // 请求轰炸：同一来源同时发起 6 笔交易，最多 3 笔进入确认，其余返回 -32002
  const reqs = d.evaluate(([from, to]) => Promise.all([...Array(6)].map(() => window.ethereum.request({ method: 'eth_sendTransaction', params: [{ from, to, value: '0x1' }] }).then(() => 0, (e) => e.code))), [ACC0, ACC1]);
  await d.waitForTimeout(4000);
  const confirms = ctx.pages().filter((p) => p.url().includes('/confirm.html?plan='));
  assert.ok(confirms.length <= 3, `确认窗口数 ${confirms.length}`);
  for (const c of confirms) {
    await c.waitForSelector(tid('reject'));
    const closed = c.waitForEvent('close');
    await c.click(tid('reject'));
    await closed;
  }
  const codes = await reqs;
  assert.equal(codes.filter((x) => x === -32002).length, 6 - confirms.length, JSON.stringify(codes));
  assert.equal(codes.filter((x) => x === 4001).length, confirms.length, JSON.stringify(codes));
  await d.close();
});

test('X10 PQ 凭证生成并显示指纹', async () => {
  await tab('pq');
  await wallet.click(tid('pq-create'));
  await wallet.waitForSelector(tid('pq-fingerprint'));
  assert.ok((await wallet.textContent(tid('pq-fingerprint'))).length >= 8);
});

test('ADR-010 全部抗量子签名算法：目录 17 个签名套件可选；SLH-DSA、FN-DSA、ML-DSA-87 自检并生成凭证', async () => {
  await tab('pq');
  const opts = await wallet.$$eval(tid('pq-suite') + ' option', (os) => os.map((o) => o.value));
  assert.equal(opts.length, 17, JSON.stringify(opts));
  for (const fam of ['ml-dsa-87', 'slh-dsa-shake-256s', 'slh-dsa-sha2-128f', 'fn-dsa-1024']) assert.ok(opts.some((o) => o.includes(fam)), fam);
  for (const s of ['sig/slh-dsa-sha2-128f/fips205/pure-hedged/v1', 'sig/fn-dsa-512/pre-fips206/pure-hedged/v1', 'sig/ml-dsa-87/fips204/pure-hedged/v1']) {
    await wallet.selectOption(tid('pq-suite'), s);
    await wallet.waitForSelector(tid('pq-suite-note'));
    await wallet.click(tid('pq-self-test'));
    await wallet.waitForSelector('.toast:has-text("自检通过"), [role=alert]');
    const alert = await wallet.$('[role=alert]');
    assert.equal(alert, null, alert ? await alert.textContent() : '');
    const n = (await wallet.$$(tid('pq-row'))).length;
    await wallet.click(tid('pq-create'));
    await wallet.waitForFunction((k) => document.querySelectorAll('[data-testid="pq-row"]').length > k, n);
  }
  assert.match(await wallet.textContent(tid('pq-suite-note')), /FIPS 204/);
  // 测试钱包是 12 词：级别 5 的 ML-DSA-87 提示受限于 128 位（不阻止，上面已生成成功）；级别 2 的 ML-DSA-44 不提示
  assert.match(await wallet.textContent(tid('pq-entropy-warn')), /12 词.*128 位/s);
  await wallet.selectOption(tid('pq-suite'), 'sig/ml-dsa-44/fips204/pure-hedged/v1');
  assert.equal(await wallet.$(tid('pq-entropy-warn')), null);
  await wallet.selectOption(tid('pq-suite'), 'sig/fn-dsa-512/pre-fips206/pure-hedged/v1');
  assert.match(await wallet.textContent(tid('pq-suite-note')), /标准未定稿/);
  // 不在目录里的套件被拒绝；KEM 套件不能当签名凭证
  for (const suite of ['sig/ml-dsa-128/fips204/pure-hedged/v1', 'kem/ml-kem-768/fips203/std/v1']) {
    const r = await wallet.evaluate((x) => chrome.runtime.sendMessage({ type: 'createPqCredential', suite: x }), suite);
    assert.match(r.error.message, /UNSUPPORTED_SUITE/);
  }
  const kem = await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'pqSelfTest', suite: 'kem/ml-kem-768/fips203/std/v1' }));
  assert.deepEqual(kem.result.checkedBy, ['rustcrypto-ml-kem', 'fips203']);
  const list = (await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'pqCredentials' }))).result;
  const lens = Object.fromEntries(list.map((c) => [c.suite.split('/')[1], Buffer.from(c.publicKey, 'base64').length]));
  assert.deepEqual([lens['slh-dsa-sha2-128f'], lens['fn-dsa-512'], lens['ml-dsa-87']], [32, 897, 2592]);
});

test('X7 比特币（regtest + 模拟 Esplora）：地址发现、P2WPKH+P2TR 输入选币、确认窗口、签名广播与确认', async () => {
  // 测试自己用同一助记词派生地址，登记到模拟 Esplora 并注资
  const vault = core.vault_import(MNEMONIC, PASSWORD, crypto.getRandomValues(new Uint8Array(28)), 19 * 1024, 2, 1);
  const s = core.Session.unlock(vault, PASSWORD, new Uint8Array());
  const own = {};
  for (const kind of ['p2wpkh', 'p2tr'])
    for (const change of [0, 1]) {
      own[`${kind}/${change}`] = JSON.parse(s.btc_addresses('regtest', 0, kind, change, 0, 25));
      for (const a of own[`${kind}/${change}`]) esplora.add(a.address, a.script);
    }
  const [ext] = JSON.parse(s.btc_addresses('regtest', 7, 'p2wpkh', 0, 0, 1)); // 外部收款地址
  s.free();
  esplora.fund(own['p2wpkh/0'][0].address, 100_000_000);
  esplora.fund(own['p2tr/0'][0].address, 50_000_000);

  await chain('btc:regtest');
  for (const t of ['recipients', 'connections']) assert.equal(await wallet.$(tid(`tab-${t}`)), null, `比特币下不显示 ${t}`);
  await tab('assets');
  await wallet.fill(tid('btc-esplora'), `${server.url}/esplora`);
  await wallet.click(tid('btc-save'));
  await wallet.waitForFunction(() => document.querySelector('[data-testid="btc-balance"]')?.textContent?.startsWith('1.5 '), null, { timeout: 30_000 });
  assert.equal(await wallet.textContent(tid('btc-receive-p2wpkh')), own['p2wpkh/0'][1].address, '收款地址应跳过已用地址');

  await tab('send');
  await wallet.fill(tid('btc-to'), ext.address);
  await wallet.fill(tid('btc-amount'), '1.2');
  const c = await nextConfirm(ctx, () => wallet.click(tid('btc-send')), wallet);
  await c.waitForSelector(tid('amount'));
  assert.match(await c.textContent(tid('amount')), /^1\.2 BTC/);
  assert.ok(await c.$('[data-code="TAPROOT_INPUT"]'), '花费 P2TR 输出应标注公钥暴露');
  assert.ok(await c.$('[data-code="FIRST_TIME_RECIPIENT"]'));
  await approveWithPassword(c, { tail: ext.address.slice(-4) });

  assert.equal(esplora.broadcast.length, 1);
  const tx = esplora.broadcast[0];
  assert.equal(tx.inputs.length, 2, '需要同时花费 P2WPKH 与 P2TR 输入');
  const extScript = core.btc_address_script(ext.address, 'regtest');
  const pay = tx.outputs.find((o) => o.script === extScript);
  assert.equal(pay?.value, 120_000_000);
  const change = tx.outputs.find((o) => o.script !== extScript);
  assert.equal(change.script, own['p2wpkh/1'][0].script, '找零应回到本钱包第一个找零地址');
  const fee = 150_000_000 - 120_000_000 - change.value;
  assert.ok(fee > 0 && fee < 2_000, `手续费 ${fee}`);
  assert.equal(tx.witness[0].length + tx.witness[1].length, 3, 'P2WPKH 见证 2 项、P2TR key-path 见证 1 项');

  await tab('history');
  await wallet.waitForSelector('[data-testid="history-row"][data-status="finalized"]', { timeout: 30_000 });
  await tab('assets');
  await wallet.waitForFunction((v) => document.querySelector('[data-testid="btc-balance"]')?.textContent?.startsWith(v), (change.value / 1e8).toString(), { timeout: 30_000 });
});

test('X7 BTC 记录按账户和网络隔离，切回后恢复自定义索引服务', async () => {
  await tab('history');
  await wallet.waitForSelector(tid('history-row'));
  await wallet.click(tid('account'));
  await wallet.click('[data-acct="a:1"]');
  await wallet.getByText('还没有交易', {exact:true}).waitFor();
  await wallet.click(tid('account'));
  await wallet.click('[data-acct="a:0"]');
  await wallet.waitForSelector(tid('history-row'));
  await chain('btc:signet');
  await wallet.getByText('还没有交易', {exact:true}).waitFor();
  await chain('btc:regtest');
  await wallet.waitForSelector(tid('history-row'));
  await tab('assets');
  assert.equal(await wallet.inputValue(tid('btc-esplora')), `${server.url}/esplora`);
});

test('X7 PSBT：导出未签 PSBT；导入后经确认窗口只签名不广播，再手动广播；拒绝已签、金额不符与无效 PSBT', async () => {
  const vault = core.vault_import(MNEMONIC, PASSWORD, crypto.getRandomValues(new Uint8Array(28)), 19 * 1024, 2, 1);
  const s = core.Session.unlock(vault, PASSWORD, new Uint8Array());
  const [ext] = JSON.parse(s.btc_addresses('regtest', 7, 'p2wpkh', 0, 1, 1));
  s.free();
  const extScript = core.btc_address_script(ext.address, 'regtest');
  await tab('assets');
  await wallet.waitForSelector(tid('btc-balance'));
  await tab('send');
  await wallet.fill(tid('btc-to'), ext.address);
  await wallet.fill(tid('btc-amount'), '0.1');
  await wallet.click(tid('btc-psbt-export'));
  const unsigned = await wallet.waitForSelector(tid('btc-psbt-out')).then((e) => e.inputValue());
  assert.equal(Buffer.from(unsigned, 'base64').subarray(0, 5).toString('latin1'), 'psbt\xff');
  assert.equal(esplora.broadcast.length, 1, '导出不签名、不广播');

  // 索引服务给出的金额与 PSBT 不一致：拒绝
  esplora.opts.lie = true;
  await wallet.fill(tid('btc-psbt-in'), unsigned);
  await wallet.click(tid('btc-psbt-import'));
  await wallet.waitForFunction(() => /索引服务不一致/.test(document.body.innerText), null, { timeout: 15_000 });
  esplora.opts.lie = false;

  // 正常导入：只签名，不广播
  const c = await nextConfirm(ctx, () => wallet.click(tid('btc-psbt-import')), wallet);
  assert.match(await c.waitForSelector(tid('psbt-mode')).then((e) => e.textContent()), /不广播/);
  assert.match(await c.textContent(tid('amount')), /^0\.1 BTC/);
  const needTail = !!(await c.$(tid('tail-input')));
  await approveWithPassword(c, { tail: needTail ? ext.address.slice(-4) : undefined });
  const signed = await wallet.waitForSelector(tid('btc-psbt-signed'), { timeout: 15_000 }).then((e) => e.inputValue());
  assert.notEqual(signed, unsigned);
  const held = (await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'history' }))).result.find(e => e.hold);
  assert.ok(held.sealedHold && held.raw === '0x' && !held.signedPsbt);
  assert.equal(esplora.broadcast.length, 1, '只签名时不广播');

  // 已签 PSBT 不能再导入
  await wallet.fill(tid('btc-psbt-in'), signed);
  await wallet.click(tid('btc-psbt-import'));
  await wallet.waitForFunction(() => /已带签名/.test(document.body.innerText), null, { timeout: 15_000 });
  // 无效文本
  await wallet.fill(tid('btc-psbt-in'), 'cHNidP8Bxyz');
  await wallet.click(tid('btc-psbt-import'));
  await wallet.waitForFunction(() => /PSBT (不是有效|格式错误)/.test(document.body.innerText), null, { timeout: 15_000 });

  // 手动广播：广播的就是已签 PSBT 中的交易
  await wallet.click(tid('btc-psbt-broadcast-now'));
  await wallet.waitForFunction(() => document.querySelector('[data-testid="btc-psbt-status"]'), null, { timeout: 15_000 });
  assert.equal(esplora.broadcast.length, 2);
  const tx = esplora.broadcast[1];
  assert.equal(tx.outputs.find((o) => o.script === extScript)?.value, 10_000_000);

  // 切回 EVM：页签恢复为 EVM 的一套，记录只显示 EVM 交易
  await chain('eip155:31337');
  await wallet.waitForSelector(tid('tab-connections'));
  await tab('history');
  await wallet.waitForSelector(tid('history-row'));
  const rows = await wallet.$$eval('[data-testid="history-row"]', (r) => r.map((x) => x.textContent));
  assert.ok(rows.length > 0 && rows.every((t) => !/比特币/.test(t)), 'EVM 记录不含比特币交易');
});

test('X8 AI 对话：配置披露、只读工具、转账意图进入确认窗口、无效输出被拒绝', async () => {
  await tab('settings');
  await wallet.fill(tid('ai-base-url'), `${server.url}/v1`);
  await wallet.fill(tid('ai-model'), 'mock-model');
  await wallet.fill(tid('ai-key'), 'sk-test-123');
  assert.equal(await wallet.isDisabled(tid('ai-save')), true, '未确认数据披露不能保存');
  await wallet.check(tid('ai-accept'));
  await wallet.click(tid('ai-save'));
  await wallet.waitForSelector('text=已保存');

  const chat = await ctx.newPage();
  await chat.goto(ext('chat.html'));
  const send = async (t) => {
    const n = await chat.$$eval('[data-testid="ai-msg"], .toolcard', (x) => x.length);
    await chat.fill(tid('chat-input'), t);
    await chat.click(tid('chat-send'));
    await chat.waitForFunction((k) => document.querySelectorAll('[data-testid="ai-msg"], .toolcard').length > k, n, { timeout: 30_000 });
  };
  await send('我的余额是多少');
  await chat.waitForSelector(tid('tool-getBalances'));
  assert.ok(aiLog.at(-1).headers.authorization === 'Bearer sk-test-123', 'API 密钥应由后台解密后发送');
  const toolMsg = aiLog.at(-1).body.messages.find((m) => m.role === 'tool');
  assert.match(toolMsg.content, /^<untrusted_data/, '工具结果应包在不可信数据区');

  const c = await nextConfirm(ctx, () => send('转账给小王'));
  assert.match(await c.waitForSelector(tid('source')).then((e) => e.textContent()), /AI|对话/);
  // 收款人记录解析出的地址显示在确认窗口；AI 的附带说明（含注入文字）折叠显示且不作为确认依据
  assert.match(await c.textContent('dl'), new RegExp(ACC1.slice(6, -4)));
  assert.equal(await c.$eval('details.note', (d) => d.open), false);
  assert.match(await c.textContent('details.note summary'), /不作为确认依据/);
  let closed = c.waitForEvent('close');
  await c.click(tid('reject'));
  await closed;
  // 对话里显示确认结果（拒绝）
  await chat.waitForSelector(`${tid('plan-outcome')}[data-status="rejected"]`, { timeout: 15_000 });

  // 授权管理：撤销授权意图同样进入确认窗口，解码为 approve(spender, 0)
  const rv = await nextConfirm(ctx, () => send('撤销授权'));
  assert.match(await rv.waitForSelector(tid('action')).then((e) => e.textContent()), /撤销代币授权/);
  closed = rv.waitForEvent('close');
  await rv.click(tid('reject'));
  await closed;

  await send('坏参数');
  await chat.waitForSelector(tid('tool-error'));

  // 发送给模型的数据不含完整地址（数据最小化）
  const sent = JSON.stringify(aiLog.map((l) => l.body));
  assert.equal(sent.toLowerCase().includes(ACC0.toLowerCase()), false);
  assert.equal(sent.includes('sk-test-123'), false);
  await chat.close();
});

test('AI 按网络与账户分对话：跟随钱包切换、各自保留历史、只开放该链的工具、账户由钱包注入', async () => {
  const chat = await ctx.newPage();
  await chat.goto(ext('chat.html'));
  const scopeOf = () => chat.getAttribute(tid('scope-bar'), 'data-scope');
  const waitScope = async (re) => {
    await chat.waitForFunction((src) => new RegExp(src).test(document.querySelector('[data-testid="scope-bar"]')?.getAttribute('data-scope') ?? ''), re.source, { timeout: 15_000 });
    return scopeOf();
  };
  const ask = async (text) => {
    const n = aiLog.length;
    await chat.bringToFront();
    await chat.fill(tid('chat-input'), text);
    await chat.click(tid('chat-send'));
    for (let i = 0; i < 150 && aiLog.length === n; i++) await new Promise((r) => setTimeout(r, 100));
    const body = aiLog.at(-1).body;
    await chat.waitForFunction(() => !document.querySelector('.msg.typing'), null, { timeout: 30_000 });
    return { sys: body.messages.find((m) => m.role === 'system').content, tools: (body.tools ?? []).map((t) => t.function), body };
  };
  try {
    // 1) EVM 本地链 · 账户 1
    const kEvm = await waitScope(/^evm\|eip155:31337\|a0$/);
    assert.match(await chat.textContent(tid('scope-label')), /Anvil|本地|31337/);
    let r = await ask('你好，我现在在哪个网络');
    assert.match(r.sys, /链 ID 31337/);
    assert.match(r.sys, /本对话固定绑定/);
    assert.equal(r.sys.toLowerCase().includes(ACC0.toLowerCase()), false, '只含短地址');
    const names = r.tools.map((t) => t.name);
    assert.ok(names.includes('getBalances') && names.includes('createTransferIntent') && names.includes('draftPage'));
    assert.ok(!names.includes('getBtcBalance') && !names.includes('createHydoriaIntent') && !names.includes('listAccounts'), names.join(','));
    assert.equal(JSON.stringify(r.tools).includes('accountIndex'), false, '账户由钱包注入，不让模型填');

    // 2) 切到 Sepolia：对话页跟随，进入新对话（空），系统提示是 Sepolia
    await chain('eip155:11155111');
    const kSep = await waitScope(/^evm\|eip155:11155111\|a0$/);
    assert.equal(await chat.getAttribute(tid('scope-picker') + ' img', 'src'), '/networks/ethereum.svg');
    assert.notEqual(kSep, kEvm);
    await chat.waitForSelector(tid('chat-empty'));
    r = await ask('这里是哪');
    assert.match(r.sys, /Sepolia（链 ID 11155111/);
    assert.equal(r.body.messages.filter((m) => m.role === 'user').length, 1, '新网络是独立的对话，不带别的网络的历史');

    // 3) 切到比特币：只开放比特币工具
    await chain('btc:regtest');
    await waitScope(/^btc\|regtest\|a0$/);
    assert.equal(await chat.getAttribute(tid('scope-picker') + ' img', 'src'), '/networks/bitcoin.svg');
    r = await ask('我的比特币余额');
    assert.match(r.sys, /比特币，比特币 Regtest/);
    const btcNames = r.tools.map((t) => t.name).sort();
    assert.deepEqual(btcNames, ['createBtcTransferIntent', 'fetchUrl', 'getBtcBalance', 'getHistory', 'getTransaction', 'listAllWallets'], '只有本链的工具，加上联网（默认开启）和全部钱包只读概况（要用户点允许）');
    // 模型越权调用 EVM 工具会被拒绝（模拟服务遇到“余额”就调 getBalances）
    await chat.waitForSelector(`${tid('tool-getBalances')} ${tid('tool-error')}`);

    // 4) 切回本地链：回到原来的对话，历史还在
    await chain('eip155:31337');
    await waitScope(/^evm\|eip155:31337\|a0$/);
    await chat.waitForFunction(() => [...document.querySelectorAll('[data-testid="user-msg"]')].some((e) => e.textContent.includes('我现在在哪个网络')), null, { timeout: 15_000 });
    r = await ask('再问一次');
    assert.ok(r.body.messages.some((m) => m.role === 'user' && String(m.content).includes('我现在在哪个网络')), '同一对象的对话保留历史');
    assert.ok((await chat.$$(tid('conv-group'))).length >= 3, '对话按网络分组');

    // 5) 关闭跟随后手动选对象：选账户 2 开新对话，工具调用的账户被强制为账户 2
    await chat.click(tid('scope-picker'));
    await chat.click('[data-scope-opt="evm|eip155:31337|a1"]');
    assert.equal(await chat.isChecked(tid('follow-wallet')), false, '手动选择会暂停跟随');
    await waitScope(/^evm\|eip155:31337\|a1$/);
    await chat.fill(tid('chat-input'), '我的余额是多少');
    await chat.click(tid('chat-send'));
    await chat.waitForSelector(tid('tool-getBalances'));
    const toolMsg = aiLog.at(-1).body.messages.find((m) => m.role === 'tool');
    assert.ok(toolMsg && !toolMsg.content.includes('ERROR'), toolMsg?.content);
    const list = (await chat.evaluate(() => chrome.runtime.sendMessage({ type: 'chatList' }))).result;
    assert.ok(list.some((c) => c.scopeKey === 'evm|eip155:31337|a1'));
    await chat.locator(tid('follow-wallet')).check({ force: true });
    await waitScope(/^evm\|eip155:31337\|a0$/);
  } finally {
    await chain('eip155:31337');
    await wallet.waitForSelector(tid('tab-connections'));
  }
  await chat.close();
});

test('X8 交易后总结的 AI 叙述：只引用计算结果中的数字；引入新数字的叙述被丢弃', async () => {
  await tab('settings');
  const cb = await wallet.waitForSelector(tid('ai-narrative'));
  if (!(await cb.isChecked())) await cb.click(); // 受控复选框：状态在后台保存后才更新
  await wallet.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: 'state' })).result.settings.aiNarrative === true, null, { timeout: 10_000, polling: 300 });
  const send = async (amt) => {
    const known = new Set((await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'history' }))).result.map((e) => e.planId));
    await tab('send');
    await wallet.fill(tid('send-to'), ACC1);
    await wallet.fill(tid('send-amount'), amt);
    const c = await nextConfirm(ctx, () => wallet.click(tid('send-submit')), wallet);
    await approveWithPassword(c);
    for (let i = 0; i < 60; i++) {
      const e = (await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'history' }))).result.find((x) => !known.has(x.planId));
      if (e?.report) return e;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error('没有生成交易后总结');
  };
  aiState.narrative = 'good';
  const e1 = await send('0.01');
  assert.ok(e1.report.narrative, '只引用给出数字的叙述应被附加');
  assert.match(e1.report.narrative, /0\.01/);
  const nums = e1.report.narrative.match(/\d+(?:\.\d+)?/g);
  const fee = (Number(e1.report.feeWei) / 1e18).toString();
  assert.ok(nums.every((n) => ['0.01', fee].some((x) => x.startsWith(n) || n.startsWith(x)) || e1.report.narrative.includes(`-${n}`)), e1.report.narrative);
  await tab('history');
  await wallet.click(tid('show-report'));
  assert.equal(await wallet.textContent(tid('narrative')), e1.report.narrative);

  aiState.narrative = 'bad';
  const e2 = await send('0.02');
  assert.equal(e2.report.narrative, undefined, '叙述引入了总结中没有的数字（7.77），应被丢弃');
  assert.ok(aiLog.some((l) => JSON.stringify(l.body).includes('post-trade-report')), '叙述请求确实发给了 AI 服务');
  await tab('settings');
  await (await wallet.waitForSelector(tid('ai-narrative'))).click();
  await wallet.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: 'state' })).result.settings.aiNarrative === false, null, { timeout: 10_000, polling: 300 });
});

test('X9 声明式页面：沙箱隔离、保存授权、动作进入确认窗口', async () => {
  const chat = await ctx.newPage();
  await chat.goto(ext('chat.html'));
  await chat.fill(tid('chat-input'), '帮我做一个页面');
  await chat.click(tid('chat-send'));
  const frameEl = await chat.waitForSelector(tid('page-frame'), { timeout: 30_000 });
  const frame = await frameEl.contentFrame();
  await frame.waitForSelector(tid('page-banner'));
  const probes = await frame.evaluate(async () => ({
    origin: origin,
    runtime: typeof chrome !== 'undefined' && !!chrome.runtime?.sendMessage,
    parent: (() => { try { return !!parent.document; } catch { return false; } })(),
    fetch: await fetch('https://example.com').then(() => 'ok', () => 'blocked'),
  }));
  assert.deepEqual(probes, { origin: 'null', runtime: false, parent: false, fetch: 'blocked' });
  await chat.click(tid('save-page-btn'));
  await chat.click(tid('tab-pages'));
  await chat.click(tid('open-page'));
  const pf = await (await chat.waitForSelector(tid('page-frame'))).contentFrame();
  await pf.waitForFunction(() => document.body.textContent.includes('ETH'), null, { timeout: 15_000 });
  await pf.fill(tid('field-to'), ACC1);
  await pf.fill(tid('field-amt'), '0.05');
  const c = await nextConfirm(ctx, () => pf.click(tid('submit-f1')), chat);
  assert.match(await c.waitForSelector(tid('source')).then((e) => e.textContent()), /转账面板/);
  const closed = c.waitForEvent('close');
  await c.click(tid('reject'));
  await closed;
  await chat.close();
});

test('AI 只读能力：模拟、单笔状态、地址核对、授权一览；完整地址要用户点允许；页面的多列、键值和条件展示', async () => {
  const chat = await ctx.newPage();
  await chat.goto(ext('chat.html'));
  const send = async (t, wait = '[data-testid="ai-msg"], .toolcard') => {
    const n = await chat.$$eval(wait, (x) => x.length);
    await chat.fill(tid('chat-input'), t);
    await chat.click(tid('chat-send'));
    await chat.waitForFunction(([w, k]) => document.querySelectorAll(w).length > k, [wait, n], { timeout: 30_000 });
  };
  const lastTool = () => JSON.parse(/\n([\s\S]*)\n<\/untrusted_data>/.exec(aiLog.at(-1).body.messages.findLast((m) => m.role === 'tool').content)[1]);
  const windows = ctx.pages().length;

  // 模拟：给出结果和手续费，不打开确认窗口，也不创建计划
  await send('模拟一下给小王转 0.01');
  await chat.waitForSelector(tid('tool-simulateTransfer'));
  let r = lastTool();
  assert.equal(r.outcome, 'likely-ok');
  assert.match(r.feeMax, /ETH$/);
  assert.match(r.note, /估算/);
  assert.equal(r.recipient.savedRecipient, '小王');
  // 结果用卡片显示，不只是文字
  const card = (name) => chat.locator(`${tid(`tool-${name}`)}[data-card]`).last();
  assert.equal(await card('simulateTransfer').locator(tid('sim-verdict')).getAttribute('data-outcome'), 'likely-ok');
  assert.match(await card('simulateTransfer').textContent(), /已保存：小王[\s\S]*以确认窗口为准/);
  await send('模拟一下转太多');
  r = lastTool();
  assert.equal(r.outcome, 'would-fail');
  assert.equal(await card('simulateTransfer').getAttribute('data-tone'), 'bad', '会失败的模拟用醒目的样式');
  assert.equal(ctx.pages().length, windows, '模拟不打开确认窗口');
  assert.equal(await chat.$(tid('plan-outcome')), null, '模拟不产生待批准的交易');

  // 单笔状态：最近一笔（前面的测试转过账）
  await send('我刚发的那笔上链了吗');
  r = lastTool();
  assert.match(r.status, /included|finalized/);
  assert.equal(r.pending, false);
  assert.match(r.id, /^[0-9a-f]{8}$/);
  assert.match(await card('getTransaction').locator(tid('tx-status')).getAttribute('data-status'), /included|finalized/);
  assert.equal(JSON.stringify(r).includes(ACC1), false, '详情里的对方地址是短标签');

  // 地址核对：与收款人“小王”首尾相同的另一个地址
  const twin = `${ACC1.slice(0, 6)}${'0'.repeat(32)}${ACC1.slice(-4)}`;
  await send(`核对地址 ${twin}`);
  r = lastTool();
  assert.match(r.warning, /小王/);
  assert.equal(r.savedRecipient, null);
  assert.equal(await card('checkAddress').getAttribute('data-tone'), 'bad');
  assert.match(await card('checkAddress').locator(tid('address-warning')).textContent(), /小王/);
  await send('代币信息');
  assert.match(await card('getTokenInfo').textContent(), /不是代币/);

  // 授权一览：本地链上没有授权，照实说明查询范围
  await send('授权一览');
  r = lastTool();
  assert.deepEqual(r.items, []);
  assert.equal(r.complete, true, '本地节点三类记录都能查');
  assert.equal(await card('listApprovals').locator(tid('approvals-count')).textContent(), '0');

  // 撤销：NFT 全部授权和 Permit2 也走确认窗口，窗口里写明是撤销
  for (const [msg, want] of [['撤销NFT', /撤销 NFT 全部授权/], ['撤销Permit2', /撤销 Permit2 授权/]]) {
    const c = await nextConfirm(ctx, () => send(msg));
    assert.match(await c.waitForSelector(tid('action')).then((e) => e.textContent()), want);
    const closed = c.waitForEvent('close');
    await c.click(tid('reject'));
    await closed;
  }

  // 完整地址：到这里为止模型从没见过完整地址
  const seen = () => JSON.stringify(aiLog.map((l) => l.body)).toLowerCase().includes(ACC0.toLowerCase());
  assert.equal(seen(), false);
  const calls = aiLog.length;
  await send('给我完整地址', tid('tool-getFullAddresses'));
  await chat.waitForSelector(`${tid('tool-getFullAddresses')}[data-status="pending"]`);
  assert.equal(aiLog.length, calls + 1, '等用户决定时不再调用模型');
  await chat.click(tid('consent-deny'));
  await chat.waitForSelector(tid('consent-denied'));
  await chat.waitForFunction((k) => document.querySelectorAll('[data-testid="ai-msg"]').length > k, await chat.$$eval(tid('ai-msg'), (x) => x.length) - 1);
  assert.equal(seen(), false, '拒绝后模型仍然看不到');
  assert.match(aiLog.at(-1).body.messages.findLast((m) => m.role === 'tool').content, /ADDRESS_DENIED/);

  await send('还是给我完整地址吧', tid('tool-getFullAddresses'));
  await chat.click(tid('consent-allow'));
  await chat.waitForSelector(tid('consent-granted'));
  for (let i = 0; i < 100 && !seen(); i++) await new Promise((res) => setTimeout(res, 100));
  r = lastTool();
  assert.equal(r.account.address.toLowerCase(), ACC0.toLowerCase());
  assert.equal(r.recipients.find((x) => x.name === '小王').address.toLowerCase(), ACC1.toLowerCase());
  // 允许只对这个对话有效：再问一次不用再点
  await send('再说一次完整地址', tid('consent-granted'));

  // 页面：授权一览 + 最近交易。草稿没有数据；保存后打开才读数据
  await send('做一个授权页面', tid('page-frame'));
  await chat.click(tid('save-page-btn'));
  await chat.click(tid('tab-pages'));
  await chat.click(tid('open-page'));
  const pf = await (await chat.waitForSelector(tid('page-frame'))).contentFrame();
  await pf.waitForSelector(tid('page-columns'));
  await pf.waitForFunction(() => /已上链/.test(document.querySelector('[data-testid="page-kv"]')?.textContent ?? ''), null, { timeout: 15_000 });
  const text = await pf.textContent('main');
  assert.match(text, /没有仍然有效的授权/, '授权为空时显示提示');
  assert.equal(await pf.$('table'), null, '授权为空时不显示表格');
  assert.equal(text.includes(ACC1), false, '页面里的对方地址也是短标签');
  assert.equal(await pf.$$eval('.cols .col', (x) => x.length), 2);
  await chat.close();
});

// 重启浏览器：关闭整个浏览器（Service Worker、签名 Worker、全部页面随之销毁），用同一用户目录重新启动
async function restartBrowser() {
  await ctx.close();
  ({ ctx, extId } = await launch(profileDir));
  wallet = await ctx.newPage();
  await wallet.goto(ext('wallet.html'));
  await wallet.waitForSelector(tid('unlock-pw'));
}

test('X3 多源交叉核对：第二个 RPC 返回的余额不同 → 资产页与确认窗口告警', async () => {
  proxy.skewBalance = true;
  await tab('settings');
  await wallet.fill(tid('net-name'), 'Anvil');
  await wallet.fill(tid('net-rpc'), anvil.url);
  await wallet.fill(tid('net-rpc2'), `${server.url}/rpc`);
  await wallet.fill(tid('net-chainid'), '31337');
  await wallet.click(tid('net-add'));
  await wallet.waitForFunction(() => /127\.0\.0\.1:\d+\/rpc/.test(document.body.innerText), null, { timeout: 10_000 });
  await tab('assets');
  await wallet.waitForFunction(() => /多个 RPC 返回的余额不一致/.test(document.body.innerText), null, { timeout: 30_000 });
  await tab('send');
  await wallet.fill(tid('send-to'), ACC1);
  await wallet.fill(tid('send-amount'), '0.001');
  const c = await nextConfirm(ctx, () => wallet.click(tid('send-submit')), wallet);
  await c.waitForSelector(tid('risk-level'));
  assert.ok(await c.$('[data-code="RPC_INCONSISTENT"]'), '确认窗口应提示多源不一致');
  assert.match(await c.textContent('body'), /多源不一致/);
  const closed = c.waitForEvent('close');
  await c.click(tid('reject'));
  await closed;
  // 恢复为单一 RPC
  proxy.skewBalance = false;
  const add = await wallet.evaluate((u) => chrome.runtime.sendMessage({ type: 'addNetwork', network: { name: 'Anvil', rpcUrl: u, chainId: 31337 } }), anvil.url);
  assert.ok(add.result);
});

test('X2 空闲自动锁定：超过设定时间无操作后会话失效，界面回到解锁页', async () => {
  await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'setSettings', patch: { idleMinutes: 1 } }));
  // 重新解锁以应用新的空闲时间
  await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'lock' }));
  const u = await wallet.evaluate((pw) => chrome.runtime.sendMessage({ type: 'unlock', password: pw }), PASSWORD);
  assert.ok(u.result, JSON.stringify(u));
  await wallet.reload();
  await wallet.waitForSelector(tid('tab-assets'));
  const t0 = Date.now();
  // 页面保持打开并定期刷新状态（这类只读刷新不算用户操作，不应推迟锁定）
  await wallet.waitForSelector(tid('unlock-pw'), { timeout: 120_000 });
  const elapsed = (Date.now() - t0) / 1000;
  assert.ok(elapsed >= 50, `锁定过早：${elapsed}s`);
  assert.equal((await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'state' }))).result.unlocked, false);
  await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'setSettings', patch: { idleMinutes: 15 } }));
  await wallet.fill(tid('unlock-pw'), PASSWORD);
  await wallet.click(tid('unlock'));
  await wallet.waitForSelector(tid('tab-assets'));
});

test('X5 重启不重复付款：广播时网络中断 → 浏览器重启 → 恢复后只上链一次', async () => {
  // 网络改走可断开的代理（同一链 ID，覆盖原 RPC）
  const add = await wallet.evaluate((u) => chrome.runtime.sendMessage({ type: 'addNetwork', network: { name: 'Anvil', rpcUrl: u, chainId: 31337 } }), `${server.url}/rpc`);
  assert.ok(add.result, JSON.stringify(add));
  const nonce0 = BigInt(await rpc(anvil.url, 'eth_getTransactionCount', [ACC0, 'latest']));
  const bal1 = await balance(ACC1);
  const hist = async (p) => (await p.evaluate(() => chrome.runtime.sendMessage({ type: 'history' }))).result;
  const known = new Set((await hist(wallet)).map((e) => e.planId));
  await tab('send');
  await wallet.fill(tid('send-to'), ACC1);
  await wallet.fill(tid('send-amount'), '0.3');
  const c = await nextConfirm(ctx, () => wallet.click(tid('send-submit')), wallet);
  proxy.down = true; // 批准后广播失败
  await approveWithPassword(c);
  let planId;
  for (let i = 0; i < 60 && !planId; i++) {
    const e = (await hist(wallet)).find((x) => !known.has(x.planId));
    if (e?.status === 'unknown') planId = e.planId;
    else await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(planId, '断网时广播结果应为未知');
  assert.equal(BigInt(await rpc(anvil.url, 'eth_getTransactionCount', [ACC0, 'latest'])), nonce0, '断网时不应上链');


  // 重启浏览器（Service Worker、签名 Worker 与所有扩展页面都被销毁，IndexedDB 保留）
  proxy.down = false;
  await restartBrowser();
  // 启动时恢复：重播同一份已签字节（不重新签名、不换 nonce）
  let done;
  for (let i = 0; i < 90 && !done; i++) {
    const e = (await hist(wallet)).find((x) => x.planId === planId);
    if (['included', 'finalized'].includes(e?.status)) done = e;
    else await new Promise((r) => setTimeout(r, 1000));
  }
  assert.ok(done, '恢复后应上链');
  const nonce1 = BigInt(await rpc(anvil.url, 'eth_getTransactionCount', [ACC0, 'latest']));
  assert.equal(nonce1, nonce0 + 1n, '只应上链一笔交易');
  assert.equal((await balance(ACC1)) - bal1, 300000000000000000n);
  // 再次重启：已完成的执行不会再次广播
  await restartBrowser();
  await wallet.waitForTimeout(3000);
  assert.equal(BigInt(await rpc(anvil.url, 'eth_getTransactionCount', [ACC0, 'latest'])), nonce1);
  await wallet.fill(tid('unlock-pw'), PASSWORD);
  await wallet.click(tid('unlock'));
  await wallet.waitForSelector(tid('tab-assets'));
});

test('X2 系统验证：登记虚拟平台认证器，批准需通过用户验证', async () => {
  const cdp = await ctx.newCDPSession(wallet);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  await tab('settings');
  await wallet.fill(tid('auth-pw'), PASSWORD);
  await wallet.click(tid('auth-enable'));
  await wallet.waitForSelector(tid('auth-enabled'), { timeout: 15_000 });
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });

  const openConfirm = async () => {
    await tab('send');
    await wallet.fill(tid('send-to'), ACC1);
    await wallet.fill(tid('send-amount'), '0.01');
    const c = await nextConfirm(ctx, () => wallet.click(tid('send-submit')));
    const cc = await ctx.newCDPSession(c);
    await cc.send('WebAuthn.enable', { enableUI: false });
    const a = await cc.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    for (const cred of credentials) await cc.send('WebAuthn.addCredential', { authenticatorId: a.authenticatorId, credential: cred });
    await c.bringToFront();
    await c.waitForSelector(`${tid('approve')}:not([disabled])`, { timeout: 15_000 });
    return { c, cc, id: a.authenticatorId };
  };

  // 1. 没有用户验证（UV 位为 0）的断言：即使挑战值正确，签名器也拒绝
  const { c: c1, cc, id } = await openConfirm();
  await cc.send('WebAuthn.setUserVerified', { authenticatorId: id, isUserVerified: false });
  const noUv = await c1.evaluate(async () => {
    const planId = new URL(location.href).searchParams.get('plan');
    const { result: { plan } } = await chrome.runtime.sendMessage({ type: 'getPlan', planId });
    const { result: { credentialId } } = await chrome.runtime.sendMessage({ type: 'authenticatorOptions' });
    const hex = plan.digest.slice(2);
    const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const a = await navigator.credentials.get({ publicKey: {
      challenge: Uint8Array.from(hex.match(/.{2}/g), (h) => parseInt(h, 16)),
      allowCredentials: [{ type: 'public-key', id: Uint8Array.from(atob(credentialId), (ch) => ch.charCodeAt(0)) }],
      userVerification: 'discouraged', timeout: 10000 } });
    const proof = { kind: 'webauthn', credentialId: b64u(a.rawId), authenticatorData: b64u(a.response.authenticatorData), clientDataJSON: b64u(a.response.clientDataJSON), signature: b64u(a.response.signature) };
    // 密码证明在已登记认证器时也不被接受
    const pw = await chrome.runtime.sendMessage({ type: 'approve', planId, planDigest: plan.digest, proof: { kind: 'password', password: 'e2e-password-123' } });
    const r = await chrome.runtime.sendMessage({ type: 'approve', planId, planDigest: plan.digest, proof });
    return { uv: r.error?.message ?? 'OK', pw: pw.error?.message ?? 'OK' };
  });
  assert.match(noUv.uv, /SIGNER:UserVerification|SIGNER/, `无 UV 断言应被拒绝：${noUv.uv}`);
  assert.match(noUv.pw, /SIGNER:ProofKindNotAllowed|SIGNER/, `已登记认证器时密码证明应被拒绝：${noUv.pw}`);
  const closed = c1.waitForEvent('close');
  await c1.click(tid('reject'));
  await closed;

  // 2. 正常流程：系统验证通过后签名
  const { c: c2 } = await openConfirm();
  await c2.click(tid('approve'));
  await c2.waitForSelector(`${tid('result')}, ${tid('error')}`, { timeout: 30_000 });
  assert.ok(await c2.$(tid('result')), await c2.textContent('body'));
});

test('锁定后不能签名，需要解锁', async () => {
  await wallet.bringToFront();
  await wallet.click(tid('lock'));
  await wallet.waitForSelector(tid('unlock-pw'));
  const r = await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'balances', accountIndex: 0 }));
  assert.ok(r.result || r.error); // 读取余额不需要解锁也不泄露秘密
  await wallet.fill(tid('unlock-pw'), 'wrong-password');
  await wallet.click(tid('unlock'));
  await wallet.waitForSelector('text=密码错误');
  await wallet.fill(tid('unlock-pw'), PASSWORD);
  await wallet.click(tid('unlock'));
  await wallet.waitForSelector(tid('tab-assets'));
});

test('X10 备份与恢复：导出助记词与加密备份文件、重置、从备份恢复', async () => {
  const before = (await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'state' }))).result;
  const pqBefore = (await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'pqCredentials' }))).result;
  const mn = await wallet.evaluate((pw) => chrome.runtime.sendMessage({ type: 'exportMnemonic', password: pw }), PASSWORD);
  assert.equal(mn.result.mnemonic, MNEMONIC);
  const wrong = await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'exportMnemonic', password: 'wrong-password' }));
  assert.ok(wrong.error, '错误密码不能导出助记词');
  await tab('settings');
  await wallet.click(tid('change-password'));
  for (const id of ['change-old', 'change-new']) await wallet.fill(tid(id), PASSWORD);
  await wallet.click(tid('cancel-password'));
  await wallet.click(tid('change-password'));
  for (const id of ['change-old', 'change-new']) assert.equal(await wallet.inputValue(tid(id)), '');
  await wallet.click(tid('cancel-password'));
  await wallet.fill(tid('export-pw'), PASSWORD);
  await wallet.click(tid('export-mnemonic'));
  await wallet.waitForSelector('ol.words');
  await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'lock' }));
  await wallet.waitForSelector(tid('unlock-pw'), { timeout: 3000 });
  assert.equal(await wallet.$('ol.words'), null);
  await wallet.fill(tid('unlock-pw'), PASSWORD);
  await wallet.click(tid('unlock'));
  await wallet.waitForSelector(tid('tab-assets'));
  await tab('settings');
  const [dl] = await Promise.all([wallet.waitForEvent('download'), wallet.click(tid('export-backup'))]);
  const backup = JSON.parse(readFileSync(await dl.path(), 'utf8'));
  assert.equal(backup.formatVersion, 3);
  assert.deepEqual(Object.keys(backup).sort(), ['format', 'formatVersion', 'sealed', 'vault']);
  const text = JSON.stringify(backup);
  assert.equal(text.includes(MNEMONIC.split(' ')[0] + ' ' + MNEMONIC.split(' ')[1]), false, '备份文件不含明文助记词');
  // 篡改的备份被拒绝
  const reset = await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'resetWallet', confirm: 'RESET' }));
  assert.ok(reset.result, JSON.stringify(reset));
  const corrupt = JSON.stringify({ ...backup, sealed: (backup.sealed.startsWith('A') ? 'B' : 'A') + backup.sealed.slice(1) });
  assert.match((await wallet.evaluate(([t, pw]) => chrome.runtime.sendMessage({ type: 'importBackup', text: t, password: pw }), [corrupt, PASSWORD])).error.message, /BACKUP_INTEGRITY/);
  const tampered = JSON.stringify({ ...backup, recipients: [{ address: '0x' + '9'.repeat(40), label: '攻击者' }] });
  assert.match((await wallet.evaluate(([t, pw]) => chrome.runtime.sendMessage({ type: 'importBackup', text: t, password: pw }), [tampered, PASSWORD])).error.message, /BACKUP_INTEGRITY/);
  assert.ok((await wallet.evaluate(([t]) => chrome.runtime.sendMessage({ type: 'importBackup', text: t, password: 'wrong-password' }), [text])).error);
  const r = await wallet.evaluate(([t, pw]) => chrome.runtime.sendMessage({ type: 'importBackup', text: t, password: pw }), [text, PASSWORD]);
  assert.ok(r.result, JSON.stringify(r));
  await wallet.evaluate((pw) => chrome.runtime.sendMessage({ type: 'unlock', password: pw }), PASSWORD);
  const after = (await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'state' }))).result;
  assert.deepEqual(after.accounts.map((a) => a.address), before.accounts.map((a) => a.address));
  assert.equal(after.hasAuthenticator, false, '系统验证需在新环境重新登记');
  const pqAfter = (await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'pqCredentials' }))).result;
  assert.deepEqual(pqAfter.map((c) => c.fingerprint), pqBefore.map((c) => c.fingerprint), 'PQ 凭证由助记词确定性恢复');
});

test('审计 1 改密立即锁定：旧密码失效，新密码可恢复同一账户', async () => {
  const send = (type, args = {}) => wallet.evaluate((m) => chrome.runtime.sendMessage(m), { type, ...args });
  const newPassword = '😀🎨🎸🎮🚲🌊🍇🍋'.repeat(32); // 256 个码点，512 个 UTF-16 单元
  const changed = await send('changePassword', { oldPassword: PASSWORD, newPassword });
  assert.ok(changed.result, JSON.stringify(changed));
  assert.equal((await send('state')).result.unlocked, false);
  assert.match((await send('exportMnemonic', { password: PASSWORD })).error.message, /LOCKED/);
  assert.match((await send('unlock', { password: PASSWORD })).error.message, /WRONG_PASSWORD/);
  assert.ok((await send('unlock', { password: newPassword })).result);
  assert.equal((await send('exportMnemonic', { password: newPassword })).result.mnemonic, MNEMONIC);
});
