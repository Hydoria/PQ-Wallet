// AI 助手的 Hydoria 账户管理：模型只能查询和发起，签名都在确认窗口；代理私钥不进对话；多签成员必须是用户亲手写的地址。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ACC0, ACC1, MNEMONIC, PASSWORD, launch, nextConfirm, startServer } from './harness.mjs';
import { startHydoriaMock } from './hydoria-mock.mjs';
import * as sdk from '../../vendor/hydoria-sdk/index.js';

const E18 = 10n ** 18n;
const tid = (id) => `[data-testid="${id}"]`;
const M = ACC0.toLowerCase();
const OTHER = '0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc';
const log = [];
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
let gw, server, ctx, extId, wallet, chat;

before(async () => {
  gw = await startHydoriaMock({ funded: { [M]: 100n * E18 } });
  // 用户消息里的 {"tool","args"} 原样变成模型的工具调用
  server = await startServer({ ai: (body) => {
    log.push(body);
    const last = body.messages.at(-1);
    if (last.role === 'tool') return { choices: [{ message: { role: 'assistant', content: '好的' } }] };
    const { tool, args } = JSON.parse(/\{.*\}/s.exec(last.content)[0]);
    return { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: `c-${Date.now()}`, type: 'function', function: { name: tool, arguments: JSON.stringify(args) } }] } }] };
  } });
  ({ ctx, extId } = await launch());
  wallet = await ctx.newPage();
  await wallet.goto(`chrome-extension://${extId}/wallet.html`);
  await wallet.click(tid('go-import'));
  await wallet.fill(tid('phrase'), MNEMONIC);
  await wallet.fill(tid('pw'), PASSWORD);
  await wallet.fill(tid('pw2'), PASSWORD);
  await wallet.click(tid('import'));
  await wallet.click(tid('skip-auth'));
  await wallet.click(tid('start-testnet'));
  await wallet.waitForSelector(tid('tab-assets'));
  const send = (m) => wallet.evaluate((x) => chrome.runtime.sendMessage(x), m);
  for (const m of [{ type: 'hydoriaAddNetwork', config: gw.config({ evmRpc: undefined }) }, { type: 'addAccount' },
    { type: 'setAiConfig', config: { baseUrl: `${server.url}/v1`, model: 'test', disclosureAccepted: true } }]) assert.equal((await send(m)).error, undefined);
  await wallet.reload();
  await wallet.click(tid('network'));
  await wallet.click(`[data-net="hyd:hydoria:${gw.pins.evmChainId}"]`);
  await wallet.click(tid('tab-haccounts'));
  await wallet.waitForSelector(tid('hydoria-accounts'));
  chat = await ctx.newPage();
  await chat.goto(`chrome-extension://${extId}/chat.html`);
  await chat.waitForFunction(() => /^hyd\|/.test(document.querySelector('[data-testid="scope-bar"]')?.getAttribute('data-scope') ?? ''));
});
after(async () => { await ctx?.close(); gw?.stop(); server?.stop(); });

const waitFor = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 200)); } throw new Error('等待超时'); };
/** 在对话里说一句话，返回模型收到的工具结果 */
async function ask(tool, args, extra = '') {
  const n = log.length;
  await chat.bringToFront();
  await chat.fill(tid('chat-input'), `${extra} ${JSON.stringify({ tool, args })}`);
  await chat.click(tid('chat-send'));
  await waitFor(() => log.length >= n + 2);
  return log.at(-1).messages.at(-1).content;
}

test('AI1 开子账户：确认窗口批准后才上链；查询结果只含短地址', async () => {
  const page = await nextConfirm(ctx, () => ask('createHydoriaManageIntent', { op: 'create-sub-account', name: 'Alpha' }), chat);
  const tools = log[0].tools.map((t) => t.function);
  assert.ok(tools.some((t) => t.name === 'createHydoriaManageIntent'));
  assert.equal(JSON.stringify(tools).includes('accountIndex'), false);
  assert.equal((gw.state.subs?.get?.(M)?.size ?? 0), 0);
  await approveWithPassword(page);
  const sub = sdk.subAccountAddressV1(M, 0);
  await waitFor(async () => (await ask('getHydoriaAccounts', {})).includes('Alpha'));
  const r = log.at(-1).messages.at(-1).content;
  assert.ok(!r.includes(sub) && !r.toLowerCase().includes(M), r);
  if (process.env.SHOTS) await chat.screenshot({ path: `${process.env.SHOTS}/ai.png` });
});

test('AI2 新建代理：打开管理页填好表单，私钥只在页面，不进对话；撤销走确认窗口', async () => {
  const [page] = await Promise.all([ctx.waitForEvent('page', { predicate: (p) => p.url().includes('#haccounts') }), ask('createHydoriaManageIntent', { op: 'new-agent', name: 'bot', days: 30 })]);
  await page.waitForSelector(tid('agent-dialog'));
  assert.equal(await page.inputValue(tid('agent-name')), 'bot');
  assert.equal(await page.inputValue(tid('agent-days')), '30');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ai-agent.png` });
  await page.click(tid('agent-generate'));
  const secret = (await page.textContent(tid('agent-secret'))).slice(2);
  await page.check(tid('agent-saved'));
  await approveWithPassword(await nextConfirm(ctx, () => page.click(tid('agent-submit')), page));
  await waitFor(() => gw.state.agents.get(M)?.size === 1);
  const seen = await ask('getHydoriaAccounts', {});
  assert.match(seen, /"slot":0,"name":"bot"/);
  assert.ok(!JSON.stringify(log).includes(secret));
  await page.close();
  await approveWithPassword(await nextConfirm(ctx, () => ask('createHydoriaManageIntent', { op: 'revoke-agent', slot: 0 }), chat));
  await waitFor(() => gw.state.agents.get(M).get(0).revokedMs > 0n);
});

test('AI3 多签：成员不是用户亲手写的就拒绝；有子账户时不能改；参数不全被拒绝', async () => {
  // 工具参数写在用户消息里会被当作用户亲手写的，所以这里让模型换一个地址
  const err = async (args) => /ERROR: .*/.exec(await ask('createHydoriaManageIntent', args))?.[0] ?? '';
  assert.match(await err({ op: 'rename-sub-account', name: 'x' }), /AI_OUTPUT_INVALID/);
  assert.match(await err({ op: 'set-multisig', threshold: 1, members: [ACC1] }), /HYDORIA_HAS_SUBS/);
  assert.match(await err({ op: 'sign-request', requestId: 'ab'.repeat(8) }), /HYDORIA_COSIGN_GONE/);
  // 换到没有子账户的账户 2
  await wallet.bringToFront();
  await wallet.evaluate(() => chrome.runtime.sendMessage({ type: 'state' }));
  const scope = { chain: 'hydoria', networkId: `hydoria:${gw.pins.evmChainId}`, accountIndex: 1 };
  gw.state.balances?.native?.set?.(ACC1.toLowerCase(), 5n * E18);
  const say = (text) => chat.evaluate(([t, s]) => chrome.runtime.sendMessage({ type: 'chatSend', text: t, scope: s }), [text, scope]);
  const payload = (m) => JSON.stringify({ tool: 'createHydoriaManageIntent', args: { op: 'set-multisig', threshold: 1, members: [m] } });
  // 转义后的地址不是用户写出的原样地址，模型解析后得到真地址
  const hidden = await say(payload(OTHER).replace('0x3c44', '0\\u00783c44'));
  assert.match(JSON.stringify(hidden), /MEMBERS_NOT_FROM_USER/);
  const ok = await nextConfirm(ctx, () => say(payload(M)), chat);
  assert.match(await ok.textContent(tid('action')), /同意成为多签成员/);
  assert.equal(gw.state.multisigs.size, 0);
  await approveWithPassword(ok);
  await wallet.click(tid('ha-multisig'));
  await wallet.waitForSelector('[data-kind="policy"][data-signed="1"]');
});
