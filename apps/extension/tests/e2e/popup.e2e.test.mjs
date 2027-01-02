// 弹窗钱包：在弹窗里解锁、切换网络和账户、看资产、收款、发送（确认仍在独立窗口）、看记录；长流程跳完整页面；权限收窄。
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { ACC0, ACC1, MNEMONIC, PASSWORD, launch, mockAiHandler, nextConfirm, pickNetwork, rpc, startAnvil, startServer } from './harness.mjs';

const tid = (id) => `[data-testid="${id}"]`;
let ctx, extId, anvil, wallet, popup, anvilId, server;
const aiLog = [];
// 设了 PQW_SHOTS 时把关键画面截图存到该目录
const shot = (p, name) => (process.env.PQW_SHOTS ? p.screenshot({ path: join(process.env.PQW_SHOTS, `${name}.png`) }) : null);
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
  server = await startServer({ ai: mockAiHandler(aiLog) });
  ({ ctx, extId } = await launch(mkdtempSync(join(tmpdir(), 'pqw-popup-'))));
});
after(async () => {
  await ctx?.close();
  anvil?.stop?.();
  server?.stop?.();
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
  for (const t of ['assets', 'send', 'receive', 'history', 'ai']) assert.ok(await popup.$(tid(`tab-${t}`)), t);
  // AI 在最后，五个页签等宽
  const tabs = await popup.$$eval('nav.c-tabs button', (b) => b.map((x) => [x.dataset.testid, Math.round(x.getBoundingClientRect().width)]));
  assert.equal(tabs.at(-1)[0], 'tab-ai');
  assert.equal(new Set(tabs.map((x) => x[1])).size, 1, JSON.stringify(tabs));
  for (const t of ['settings', 'pq', 'audit', 'recipients', 'connections']) assert.equal(await popup.$(tid(`tab-${t}`)), null, t);
});

test('网络菜单使用打包的链标志，保留测试网标签和添加入口', async () => {
  await popup.click(tid('network'));
  const icons = {
    'hyd:offline': 'hydoria', 'eip155:1': 'ethereum', 'eip155:11155111': 'ethereum',
    'eip155:56': 'binance-smart-chain', 'eip155:97': 'binance-smart-chain',
    'eip155:8453': 'base', 'eip155:84532': 'base', 'eip155:42161': 'arbitrum-one',
    'eip155:10': 'optimism', 'eip155:31337': 'local',
    'btc:bitcoin': 'bitcoin', 'btc:testnet': 'bitcoin', 'btc:signet': 'bitcoin', 'btc:regtest': 'bitcoin',
  };
  try {
    for (const [id, logo] of Object.entries(icons)) {
      const image = popup.locator(`[data-net="${id}"] img`);
      assert.equal(await image.getAttribute('src'), `/networks/${logo}.svg`);
      await image.evaluate(img => img.decode());
    }
    assert.equal(await popup.locator('[data-net="hyd:add"] .net-dot.add').count(), 1);
    assert.equal(await popup.locator('[data-net="eip155:97"] .badge.test').count(), 1);
    await shot(popup, 'network-logos');
  } finally { await popup.keyboard.press('Escape'); }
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
});

test('P5a 展开和重开弹窗均保留账户 2 的收款地址', async () => {
  await popup.click(tid('popup-more'));
  const [full] = await Promise.all([ctx.waitForEvent('page'), popup.click(tid('popup-expand'))]);
  const checkAddress = async page => {
    await page.waitForSelector('[data-testid="account"][data-value="a:1"]');
    assert.equal(await page.getByTestId('receive-address').textContent(), ACC1);
  };
  await checkAddress(full);
  await full.close();
  if (!popup.isClosed()) await popup.close();
  popup = await openPopup();
  await popup.click(tid('tab-receive'));
  await checkAddress(popup);
  await popup.click(tid('account'));
  await popup.click('[data-acct="a:0"]');
});

test('P5b 地址无效时禁止提交，修改地址或金额后清除原有错误', async () => {
  await popup.click(tid('tab-send'));
  await popup.fill(tid('send-to'), 'bad-address');
  await popup.fill(tid('send-amount'), '1');
  assert.ok(await popup.isDisabled(tid('send-submit')));
  await popup.fill(tid('send-to'), ACC1);
  for (const field of ['send-to', 'send-amount']) {
    await popup.fill(tid('send-amount'), '0');
    await popup.click(tid('send-submit'));
    await popup.waitForSelector('.form-card [role="alert"]');
    await popup.fill(tid(field), field === 'send-to' ? ACC0 : '0.5');
    await popup.waitForSelector('.form-card [role="alert"]', {state:'detached'});
    await popup.fill(tid('send-to'), ACC1);
  }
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

test('P6a 账户 2 不显示账户 1 的转出记录', async () => {
  await popup.click(tid('account'));
  await popup.click('[data-acct="a:1"]');
  await popup.getByText('还没有交易', {exact:true}).waitFor();
  assert.equal(await popup.getByTestId('history-row').count(), 0);
  await popup.click(tid('account'));
  await popup.click('[data-acct="a:0"]');
  await popup.waitForSelector(tid('history-row'));
});

test('P7 权限：弹窗发不出敏感请求', async () => {
  for (const type of ['exportMnemonic', 'exportBackup', 'exportKeystore', 'importKeystore', 'resetWallet', 'changePassword', 'setSettings', 'addAccount', 'addNetwork', 'approve', 'safeSign', 'safePropose', 'safeManage', 'btcImportPsbt', 'audit']) {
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

test('P7b 底栏 AI：在弹窗里直接对话，默认只看当前账户，查看全部钱包要用户点允许', async () => {
  // 未配置 AI 服务：引导去设置
  await popup.click(tid('tab-ai'));
  await popup.waitForSelector(tid('popup-ai-setup'));
  await wallet.click(tid('tab-settings'));
  await wallet.fill(tid('ai-base-url'), `${server.url}/v1`);
  await wallet.fill(tid('ai-model'), 'mock-model');
  await wallet.fill(tid('ai-key'), 'sk-test-123');
  await wallet.check(tid('ai-accept'));
  await wallet.click(tid('ai-save'));
  await wallet.waitForTimeout(500);
  await popup.click(tid('tab-assets'));
  await popup.click(tid('tab-ai'));
  await popup.waitForSelector(tid('popup-ai'));
  // 绑定弹窗当前选中的对象：Anvil 上的账户 1
  assert.match(await popup.getAttribute(tid('popup-ai'), 'data-scope'), new RegExp(`^evm\\|${anvilId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\|a0$`));
  await popup.waitForSelector(tid('chat-empty'));
  await shot(popup, 'popup-ai-empty-zh-light');
  const ask = async (text, wait) => {
    await popup.fill(tid('chat-input'), text);
    await popup.click(tid('chat-send'));
    await popup.waitForSelector(wait, { timeout: 30_000 });
  };
  await ask('我的余额是多少', '[data-testid="ai-msg"]');
  // 默认只开放当前对象的工具；全部钱包是只读工具
  const tools = aiLog.at(-1).body.tools.map((t) => t.function.name);
  assert.ok(tools.includes('listAllWallets') && tools.includes('getBalances'));
  assert.ok(!tools.includes('listAccounts'));
  const calls = aiLog.length;
  await ask('看看我所有钱包', `${tid('tool-listAllWallets')}[data-status="pending"]`);
  assert.equal(aiLog.length, calls + 1, '等用户决定时不再调用模型');
  assert.doesNotMatch(JSON.stringify(aiLog.at(-1).body), /accounts.*accountIndex.*1/, '允许前看不到别的账户');
  await shot(popup, 'popup-ai-consent-zh-light');
  await popup.click(tid('consent-allow'));
  await popup.waitForSelector(tid('consent-granted'));
  for (let i = 0; i < 100 && aiLog.length < calls + 2; i++) await new Promise((r) => setTimeout(r, 100));
  const r = JSON.parse(/<untrusted[^>]*>([\s\S]*?)<\/untrusted/.exec(aiLog.at(-1).body.messages.findLast((m) => m.role === 'tool').content)?.[1] ?? 'null');
  assert.equal(r?.accounts?.length, 2, JSON.stringify(r));
  assert.ok(r.accounts[0].current && !r.accounts[1].current);
  assert.doesNotMatch(JSON.stringify(r), new RegExp(ACC1, 'i'), '只给短地址');
  await popup.waitForTimeout(400);
  await shot(popup, 'popup-ai-chat-zh-light');
  // 允许只对这个对话有效：新对话要重新问
  await popup.click(tid('popup-ai-new'));
  await popup.waitForSelector(tid('chat-empty'));
  await ask('再看看所有钱包', `${tid('tool-listAllWallets')}[data-status="pending"]`);
  await popup.click(tid('consent-deny'));
  await popup.waitForSelector(tid('consent-denied'));
  // 布局：输入框贴底，不溢出
  const box = await popup.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));
  assert.ok(box.w <= 380 && box.h <= 600, JSON.stringify(box));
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
  for (const t of ['assets', 'send', 'receive', 'history', 'ai']) {
    await popup.click(tid(`tab-${t}`));
    // AI 页签：旧对话里有中文消息，开新对话再看界面文字
    if (t === 'ai' && (await popup.waitForSelector(tid('popup-ai-new'))) && (await popup.isEnabled(tid('popup-ai-new')))) await popup.click(tid('popup-ai-new'));
    await popup.waitForTimeout(500);
    const text = await popup.evaluate(() => document.body.innerText);
    assert.doesNotMatch(text, /[一-鿿]/, `${t}: ${text.match(/[一-鿿].{0,20}/)?.[0]}`);
    const w = await popup.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(w <= 380, `${t} 宽度 ${w}`);
  }
  await shot(popup, 'popup-ai-empty-en-dark');
  await popup.click(tid('tab-assets'));
  await popup.waitForTimeout(500);
  await shot(popup, 'popup-assets-en-dark');
});
