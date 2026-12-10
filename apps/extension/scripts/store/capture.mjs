// 商店截图的原始画面：钱包资产页、确认窗口、AI 对话、抗量子凭证、弹窗。
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MNEMONIC, PASSWORD, ACC0, ACC1, launch, startAnvil, startServer, nextConfirm, rpc } from '../../tests/e2e/harness.mjs';
const [out, lang = 'zh'] = process.argv.slice(2);
const zh = lang === 'zh';
const tid = (id) => `[data-testid="${id}"]`;
const NEW = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
let n = 0;
const ai = (body) => {
  n++;
  const say = (t) => ({ choices: [{ message: { role: 'assistant', content: t } }] });
  const call = (name, args) => ({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: `c-${n}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] });
  const last = body.messages[body.messages.length - 1];
  const t = String(last.content);
  if (last.role === 'tool') {
    if (t.includes('likely-ok')) return say(zh ? '这笔预计能成功，手续费很低。收款人是你保存的 Alice。要发起的话告诉我，最后以确认窗口为准。' : 'This transfer should go through and the fee is low. The recipient is your saved contact Alice. Tell me if you want to start it; the confirmation window has the final word.');
    return say(zh ? '最近那笔已经上链并确认了。' : 'Your latest transaction is included and confirmed.');
  }
  if (/0\.25/.test(t)) return call('simulateTransfer', { to: 'recipient:Alice', amount: '0.25', asset: 'native' });
  return call('getTransaction', {});
};
const anvil = await startAnvil();
await rpc(anvil.url, 'anvil_setBalance', [ACC0, '0x' + (24831n * 10n ** 14n).toString(16)]);
const server = await startServer({ ai });
const { ctx, extId } = await launch(mkdtempSync(join(tmpdir(), 'pqw-store-')));
const ext = (p) => `chrome-extension://${extId}/${p}`;
const shot = (page, name) => page.screenshot({ path: join(out, `${lang}-${name}.png`) });
const w = await ctx.newPage();
await w.setViewportSize({ width: 1180, height: 740 });
await w.goto(ext('wallet.html'));
await w.click(tid('go-import')); await w.fill(tid('phrase'), MNEMONIC); await w.fill(tid('pw'), PASSWORD); await w.fill(tid('pw2'), PASSWORD);
await w.click(tid('import')); await w.click(tid('skip-auth')); await w.click(tid('start-testnet'));
await w.waitForSelector(tid('tab-settings')); await w.click(tid('tab-settings'));
await w.fill(tid('net-name'), 'Devnet'); await w.fill(tid('net-rpc'), anvil.url); await w.fill(tid('net-chainid'), '31337'); await w.click(tid('net-add'));
await w.waitForFunction(() => document.querySelector('[data-testid="network"]')?.textContent?.includes('Devnet'));
await w.fill(tid('ai-base-url'), `${server.url}/v1`); await w.fill(tid('ai-model'), 'm'); await w.fill(tid('ai-key'), 'k'); await w.check(tid('ai-accept')); await w.click(tid('ai-save'));
await w.waitForTimeout(600);
await w.evaluate((p) => chrome.runtime.sendMessage({ type: 'setSettings', patch: p }), { language: lang, theme: 'light' });
await w.evaluate((a) => chrome.runtime.sendMessage({ type: 'addRecipient', label: 'Alice', address: a }), ACC1);
await w.reload(); await w.waitForSelector(tid('tab-assets'));

// 先给 Alice 转一笔，留下交易记录
await w.click(tid('tab-send')); await w.fill(tid('send-to'), ACC1); await w.fill(tid('send-amount'), '0.1');
const c0 = await nextConfirm(ctx, () => w.click(tid('send-submit')));
await c0.waitForSelector(tid('risk-level'));
for (const cb of await c0.$$('[data-testid^="ack-"]')) await cb.check();
if (await c0.$(tid('tail-input'))) await c0.fill(tid('tail-input'), ACC1.slice(-4));
await c0.click(tid('approve')); await c0.waitForSelector(tid('confirm-password')); await c0.fill(tid('confirm-password'), PASSWORD); await c0.click(tid('approve'));
await c0.waitForSelector(tid('result')); await c0.close().catch(() => {});
await w.waitForTimeout(4000);

// 1 资产页
await w.click(tid('tab-assets')); await w.waitForTimeout(2500); await shot(w, '1-assets');

// 2 确认窗口：第一次付款的新地址
await w.click(tid('tab-send')); await w.fill(tid('send-to'), NEW); await w.fill(tid('send-amount'), '1.25'); await w.waitForTimeout(300);
await shot(w, '2-send');
const c1 = await nextConfirm(ctx, () => w.click(tid('send-submit')));
await c1.setViewportSize({ width: 460, height: 740 });
await c1.waitForSelector(tid('risk-level')); await c1.waitForTimeout(2500); await shot(c1, '2-confirm');
await c1.click(tid('reject')).catch(() => {});

// 3 抗量子凭证
await w.click(tid('tab-pq')); await w.click(tid('pq-create')); await w.waitForSelector(tid('pq-fingerprint')); await w.waitForTimeout(500); await shot(w, '3-pq');

// 4 AI 对话
const chat = await ctx.newPage(); await chat.setViewportSize({ width: 1180, height: 740 });
await chat.goto(ext('chat.html')); await chat.waitForSelector(tid('chat-input'));
const send = async (t) => {
  const k = await chat.$$eval('[data-testid="ai-msg"]', (x) => x.length);
  await chat.fill(tid('chat-input'), t); await chat.click(tid('chat-send'));
  await chat.waitForFunction((q) => document.querySelectorAll('[data-testid="ai-msg"]').length > q, k, { timeout: 30000 });
};
await send(zh ? '给 Alice 转 0.25 ETH 会成功吗？手续费多少' : 'Will sending 0.25 ETH to Alice succeed? What is the fee?');
await chat.waitForTimeout(500); await shot(chat, '4-chat');
await send(zh ? '我刚发的那笔上链了吗' : 'Has my last transaction been included?');
await chat.waitForTimeout(500); await shot(chat, '4-chat2');

// 5 弹窗（暗色）
await w.evaluate((p) => chrome.runtime.sendMessage({ type: 'setSettings', patch: p }), { theme: 'dark' });
const p = await ctx.newPage(); await p.setViewportSize({ width: 380, height: 600 });
await p.goto(ext('popup.html')); await p.waitForSelector(tid('popup-app')); await p.waitForTimeout(2000); await shot(p, '5-popup');
await p.click(tid('tab-history')); await p.waitForTimeout(1500); await shot(p, '5-popup-history');
await ctx.close(); server.stop(); anvil.stop?.(); process.exit(0);
