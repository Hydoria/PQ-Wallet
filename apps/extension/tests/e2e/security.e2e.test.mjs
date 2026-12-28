import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch, MNEMONIC, PASSWORD } from './harness.mjs';

test('隔离 Chrome 验收：跨页锁定、服务密钥隔离、501 个收款人加密下载与恢复', async () => {
  const { ctx, extId } = await launch();
  try {
    const w = await ctx.newPage();
    const url = `chrome-extension://${extId}/wallet.html`;
    await w.goto(url);
    const send = async (type, args = {}) => {
      const r = await w.evaluate(msg => chrome.runtime.sendMessage(msg), { type, ...args });
      assert.ok(!r.error, r.error?.message);
      return r.result;
    };
    await send('importWallet', { phrase: MNEMONIC, password: PASSWORD });
    await w.reload();
    await w.getByTestId('tab-settings').click();
    const peer = await ctx.newPage();
    await peer.goto(url);
    await w.bringToFront();
    await w.getByTestId('export-pw').fill(PASSWORD);
    await w.getByTestId('export-mnemonic').click();
    await w.locator('ol.words').waitFor();
    await peer.evaluate(() => chrome.runtime.sendMessage({ type: 'lock' }));
    await w.getByTestId('unlock-pw').waitFor({ timeout: 1500 });
    assert.equal(await w.locator('ol.words').count(), 0);
    await peer.close();
    await w.getByTestId('unlock-pw').fill(PASSWORD);
    await w.getByTestId('unlock').click();
    await w.getByTestId('tab-settings').click();

    const cfg = { provider: 'openai', model: 'test', disclosureAccepted: true };
    await send('setAiConfig', { config: { ...cfg, baseUrl: 'https://one.invalid/v1', apiKey: 'synthetic-marker' } });
    assert.equal((await send('aiConfig')).config.hasKey, true);
    await send('setAiConfig', { config: { ...cfg, baseUrl: 'https://two.invalid/v1' } });
    assert.equal((await send('aiConfig')).config.hasKey, false);
    const patch = { safeServiceSync: false, language: 'en', theme: 'dark', idleMinutes: 7 };
    await send('setSettings', { patch });
    await send('setBtcConfig', { config: { network: 'signet', esploraUrl: 'https://index.invalid/synthetic-marker' } });
    assert.doesNotMatch(JSON.stringify(await send('audit')), /synthetic-marker/);
    for (let start = 1; start <= 501; start += 25) {
      await Promise.all(Array.from({ length: Math.min(25, 502 - start) }, (_, i) => send('addRecipient', {
        address: '0x' + (start + i).toString(16).padStart(40, '0'), label: 'synthetic-marker-' + (start + i),
      })));
    }
    const before = await send('recipients');
    assert.equal(before.length, 501);
    const [download] = await Promise.all([w.waitForEvent('download'), w.getByTestId('export-backup').click()]);
    const text = readFileSync(await download.path(), 'utf8');
    assert.doesNotMatch(text, /synthetic-marker/);
    assert.equal(JSON.parse(text).formatVersion, 3);
    await send('resetWallet', { confirm: 'RESET' });
    await send('importBackup', { text, password: PASSWORD });
    const settings = (await send('state')).settings;
    for (const [key, value] of Object.entries(patch)) assert.equal(settings[key], value, key);
    assert.deepEqual(await send('btcConfig'), { network: 'signet', esploraUrl: 'https://index.invalid/synthetic-marker' });
    const pairs = rows => rows.map(({ address, label }) => [address, label]);
    assert.deepEqual(pairs(await send('recipients')), pairs(before));
  } finally {
    await ctx.close();
  }
});
