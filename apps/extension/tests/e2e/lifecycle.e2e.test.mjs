import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { launch, MNEMONIC, PASSWORD } from './harness.mjs';

const other = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

async function walletFixture() {
  const { ctx, extId } = await launch();
  const wallet = await ctx.newPage();
  await wallet.goto(`chrome-extension://${extId}/wallet.html`);
  const send = async (type, args = {}, page = wallet) => {
    const r = await page.evaluate(m => chrome.runtime.sendMessage(m), { type, ...args });
    if (r.error) throw new Error(r.error.message);
    return r.result;
  };
  await send('importWallet', { phrase: MNEMONIC, password: PASSWORD });
  return { ctx, extId, send };
}

test('切换钱包时丢弃旧 RPC 配置和 AI 对话，旧请求不影响新钱包', async () => {
  const { ctx, extId, send } = await walletFixture();
  const responses = new Map();
  let notify;
  const ready = new Promise(resolve => { notify = resolve; });
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    if (req.method === 'OPTIONS') return res.end();
    let data = '';
    req.on('data', chunk => { data += chunk; });
    req.on('end', () => {
      const body = JSON.parse(data);
      responses.set(body.method ?? 'chat', { res, body });
      if (responses.has('eth_chainId') && responses.has('chat')) notify();
    });
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port;
    const address = (await send('state')).accounts[0].address;
    await send('setAiConfig', { config: { baseUrl: url + '/v1', model: 'test', disclosureAccepted: true } });
    const chat = await ctx.newPage();
    await chat.goto(`chrome-extension://${extId}/chat.html`);
    const pending = Promise.allSettled([
      send('addNetwork', { network: { name: 'old', rpcUrl: url, chainId: 1 } }),
      send('chatSend', { text: 'old-wallet-marker', scope: { chain: 'evm', networkId: 'eip155:1', accountIndex: 0 } }, chat),
    ]);
    await Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(new Error('request timeout')), 10000).unref())]);
    await send('resetWallet', { confirm: 'RESET' });
    await send('importWallet', { phrase: other, password: PASSWORD });
    assert.notEqual((await send('state')).accounts[0].address, address);
    const rpc = responses.get('eth_chainId');
    rpc.res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.body.id, result: '0x1' }));
    responses.get('chat').res.end(JSON.stringify({ choices: [{ message: { content: 'fixture' } }] }));
    for (const result of await pending) {
      assert.equal(result.status, 'rejected');
      assert.match(result.reason.message, /WALLET_CHANGED/);
    }
    assert.ok(!(await send('state')).networks.find(n => n.chainId === 1).rpcUrls.includes(url));
    assert.deepEqual(await send('chatList', {}, chat), []);
  } finally {
    server.closeAllConnections();
    server.close();
    await ctx.close();
  }
});

test('设置与恢复后无需再次解锁，当前 Worker 均按一分钟锁定', { timeout: 120000 }, async () => {
  await Promise.all([false, true].map(async restore => {
    const { ctx, send } = await walletFixture();
    try {
      await send('setSettings', { patch: { idleMinutes: 1 } });
      if (restore) {
        const text = JSON.stringify(await send('exportBackup'));
        await send('resetWallet', { confirm: 'RESET' });
        await send('importBackup', { text, password: PASSWORD });
      }
      const initial = await send('state');
      assert.equal(initial.settings.idleMinutes, 1);
      assert.equal(initial.unlocked, true);
      await new Promise(resolve => setTimeout(resolve, 68000));
      assert.equal((await send('state')).unlocked, false, restore ? '恢复' : '修改');
    } finally { await ctx.close(); }
  }));
});

test('锁定打断无密钥 AI 请求，重新解锁不能恢复旧轮次', { timeout: 30000 }, async () => {
  const { ctx, extId, send } = await walletFixture();
  let notify;
  const received = new Promise(resolve => { notify = resolve; });
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    if (req.method === 'OPTIONS') return res.end();
    req.resume();
    req.on('end', () => notify(res));
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1';
    await send('setAiConfig', { config: { baseUrl, model: 'test', disclosureAccepted: true } });
    const chat = await ctx.newPage();
    await chat.goto(`chrome-extension://${extId}/chat.html`);
    const ask = () => send('chatSend', { text: 'session fixture', scope: { chain: 'evm', networkId: 'eip155:1', accountIndex: 0 } }, chat);
    const pending = assert.rejects(ask(), /LOCKED/);
    const res = await received;
    await send('lock');
    await pending;
    assert.equal((await send('state')).unlocked, false);
    await assert.rejects(ask(), /LOCKED/);
    await send('unlock', { password: PASSWORD });
    res.end(JSON.stringify({ choices: [{ message: { content: 'late' } }] }));
    assert.equal((await send('state')).unlocked, true);
    assert.deepEqual(await send('chatList', {}, chat), []);
  } finally {
    server.closeAllConnections();
    server.close();
    await ctx.close();
  }
});
