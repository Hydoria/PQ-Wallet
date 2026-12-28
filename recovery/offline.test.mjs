import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { CHROME, MNEMONIC, PASSWORD, loadCore } from '../apps/extension/tests/e2e/harness.mjs';
const { chromium } = createRequire(new URL('../apps/extension/package.json',import.meta.url))('playwright-core');
test('Offline file only · mnemonic → encrypt → verify → repair → rekey', async () => {
  const browser = await chromium.launch({executablePath: CHROME});
  try {
    const w = await browser.newPage({locale:'en-US',offline:true});
    const requests = [], errors = [];
    w.on('request',r=>{ if(!r.url().startsWith('file:')) requests.push(r.url().split(':')[0]); });
    w.on('pageerror',e=>errors.push(e.message));
    w.setDefaultTimeout(8000);
    await w.goto(new URL('../dist/recovery/PQ-Wallet-Offline.html',import.meta.url).href);
    assert.deepEqual(errors,[]);
    const id = x => w.getByTestId('v31-'+x);
    const save = async (source, dest) => {
      await id('source').fill(source);
      await id('verify').click();
      await w.locator('pre').filter({hasText:'keys-only'}).waitFor();
      await id('new').fill(dest);
      await id('repeat').fill(dest);
      await id('agree').check();
      const [dl] = await Promise.all([w.waitForEvent('download'),id('save').click()]);
      return dl.path();
    };
    await id('phrase').check();
    const path = await save(MNEMONIC,PASSWORD);
    const bytes = readFileSync(path);
    assert.equal(bytes.length,442368);
    await id('readback').setInputFiles(path);
    await id('confirm').fill(PASSWORD);
    await id('check').click();
    await w.getByText('Saved copy verified.').waitFor();
    await id('from-file').check();
    bytes[65588]^=1;
    await id('file').setInputFiles({name:'damaged',mimeType:'application/octet-stream',buffer:bytes});
    await id('source').fill(PASSWORD);
    await id('verify').click();
    await id('agree').check();
    await id('reauth').fill(PASSWORD);
    w.once('dialog',d => d.accept());
    await id('words').click();
    await w.getByText(MNEMONIC,{exact:true}).waitFor();
    await id('source').fill('');
    assert.equal(await w.getByText(MNEMONIC,{exact:true}).count(),0);
    const other = await save(PASSWORD,'second-secret-123');
    assert.notDeepEqual(readFileSync(other),bytes);
    assert.deepEqual(requests,[]);
    assert.deepEqual(errors,[]);
  } finally {await browser.close()}
});

test('Offline steps, language reset, narrow screens and immediate concealment', async () => {
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const page = await browser.newPage({ offline: true, locale: 'en-US', viewport: { width: 320, height: 640 }, colorScheme: 'dark' });
    page.setDefaultTimeout(8000);
    await page.goto(new URL('../dist/recovery/PQ-Wallet-Offline.html', import.meta.url).href);
    const id = x => page.getByTestId('v31-' + x);
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    assert(await fits());
    assert(await id('save').isHidden());
    await page.getByText('简体中文', { exact: true }).click();
    assert(await page.getByText('选择文件', { exact: true }).first().isVisible());
    const core = await loadCore();
    const bytes = core.backup_convert([], MNEMONIC, PASSWORD, '', false, 'phrase', crypto.getRandomValues(new Uint8Array(80)));
    await id('file').setInputFiles({
      name: 'long-name-'.repeat(12) + '.pqwbackup',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(bytes),
    });
    await id('source').fill(PASSWORD);
    page.once('dialog', d => d.dismiss());
    await page.locator('header button').click();
    assert(await id('source').evaluate(el => el.value.length > 0));
    await id('verify').click();
    await page.locator('pre').filter({ hasText: '仅密钥' }).waitFor();
    assert(await page.locator('pre').evaluate(el => el.getBoundingClientRect().top < innerHeight / 2));
    assert(await fits());
    await id('agree').check();
    await id('reauth').fill(PASSWORD);
    page.once('dialog', d => d.accept());
    await id('words').click();
    await id('hide').waitFor();
    page.once('dialog', d => d.dismiss());
    await page.locator('header button').click();
    assert.equal(await page.locator('.secret').textContent(), '');
    assert(await id('hide').isHidden());
    await id('reauth').fill(PASSWORD);
    page.once('dialog', d => d.accept());
    await id('words').click();
    await id('hide').click();
    assert.equal(await page.locator('.secret').textContent(), '');
    await id('new').fill(PASSWORD);
    await id('repeat').fill('different');
    await id('save').click();
    await page.getByText('两次输入的密码不一致。').waitFor();
    await id('source').fill('');
    assert(await id('save').isHidden());
    assert.equal(await id('new').inputValue(), '');
    await id('phrase').check();
    assert(await id('file').isHidden());
    assert.equal(await id('file').inputValue(), '');
  } finally { await browser.close(); }
});
