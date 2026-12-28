import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch, MNEMONIC, PASSWORD } from './harness.mjs';

test('V3.1 · independent password, readback, restore and quarantine', async () => {
  const { ctx, extId } = await launch();
  try {
    const w = await ctx.newPage();
    w.setDefaultTimeout(12000);
    const id = k => w.getByTestId('v31-' + k);
    const send = async (type, args = {}) => {
      const result = await w.evaluate(msg => chrome.runtime.sendMessage(msg), { type, ...args });
      assert.ok(!result.error, result.error?.message);
      return result.result;
    };
    await w.goto('chrome-extension://' + extId + '/wallet.html');
    await send('importWallet', { phrase: MNEMONIC, password: PASSWORD });
    await send('setSettings', {patch: {language: 'zh', theme: 'dark', safeServiceSync: true}});
    await send('addRecipient', { address:'0x' + '1'.repeat(40), label:'private-marker' });
    await w.reload();
    await w.getByTestId('tab-settings').click();
    const pw = 'new-密碼-test-3123';
    const preview = async (source, dest) => {
      await id('source').fill(source);
      await id('verify').click();
      await w.locator('details pre').filter({hasText:'收款人 · 1'}).waitFor();
      await id('new').fill(dest);
      await id('repeat').fill(dest);
      await id('agree').check();
    };
    const open = () => w.getByText('PQ Wallet Backup V3.1',{exact:true}).click();
    await open();
    assert.equal(await id('phrase').isVisible(),false);
    assert.equal(await id('file').isVisible(),false);
    await preview(PASSWORD,pw);
    await id('hint').fill('保险柜');
    const [dl] = await Promise.all([w.waitForEvent('download'),id('save').click()]);
    const bytes = readFileSync(await dl.path());
    assert.equal(bytes.subarray(0,8).toString(),'PQWBK3R1');
    assert.ok(bytes.includes(Buffer.from('保险柜')) && !bytes.includes(Buffer.from('private-marker')));
    await id('readback').setInputFiles(await dl.path());
    await id('confirm').fill(pw);
    await id('check').click();
    await w.getByText('已回读验证。',{exact:true}).waitFor();
    await send('resetWallet',{ confirm:'RESET' });
    await send('setSettings', {patch: {language: 'auto', theme: 'light'}});
    await w.reload();
    await w.getByTestId('go-restore').click();
    await open();
    await id('file').setInputFiles(await dl.path());
    await id('show').click();
    await w.getByText(/尚未认证.*保险柜/).waitFor();
    await preview(pw, PASSWORD);
    await id('save').click();
    await w.getByTestId('tab-settings').click();
    const prefs = await send('settings');
    assert.equal(prefs.language, 'zh');
    assert.equal(prefs.theme, 'dark');
    assert.equal(prefs.safeServiceSync, false);
    assert.deepEqual(await send('recipients'),[]);
    await open();
    await preview(PASSWORD,pw);
  } finally { await ctx.close(); }
});
