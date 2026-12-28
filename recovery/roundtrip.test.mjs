// Public fixtures only. Every restore gets a fresh, offline Chrome for Testing profile.
import { launch, ACC0, ACC1, MNEMONIC, PASSWORD, CHROME } from '../apps/extension/tests/e2e/harness.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(process.cwd() + '/apps/extension/package.json')('playwright-core');
process.env.PQW_LOCALE = 'en-US';
const A = 'fixture-加密-123456',
  B = 'offline-rekey-98765',
  C = 'new-local-12345';
const hash = (x) => createHash('sha256').update(x).digest('hex');
const id = (p, k) => p.getByTestId('v31-' + k);
const msg = async (p, type, args = {}) => {
  let r = await p.evaluate((m) => chrome.runtime.sendMessage(m), { type, ...args });
  assert(!r.error, r.error?.message);
  return r.result;
};
const report = (p) => p.locator('.backup31 pre');
const status = (p) => p.locator('.backup31 [role=status]');
async function preview(p, pw, bytes, fail = false) {
  if (bytes)
    await id(p, 'file').setInputFiles({
      name: 'fixture.pqwbackup',
      mimeType: 'application/octet-stream',
      buffer: bytes,
    });
  await id(p, 'source').fill(pw);
  await id(p, 'verify').click();
  await p.waitForFunction(() => {
    let s = document.querySelector('.backup31 [role=status]').textContent;
    return document.querySelector('.backup31 pre').textContent || (s && !s.startsWith('Working'));
  });
  let r = await report(p).textContent();
  if (fail) {
    assert(!r);
    assert(await id(p, 'save').isDisabled());
    console.log('blocked', await status(p).textContent());
    return;
  }
  assert(r, await status(p).textContent());
  return r;
}
async function save(p, pw, restore = false) {
  await id(p, 'new').fill(pw);
  await id(p, 'repeat').fill(pw);
  await id(p, 'agree').check();
  if (restore) {
    await id(p, 'save').click();
    await p.getByTestId('tab-settings').waitFor();
    return;
  }
  await id(p, 'hint').fill('fixture drawer');
  const [d] = await Promise.all([p.waitForEvent('download'), id(p, 'save').click()]);
  let path = await d.path(),
    b = readFileSync(path);
  await id(p, 'readback').setInputFiles(path);
  await id(p, 'confirm').fill(pw);
  await id(p, 'check').click();
  await p.getByText('Saved copy verified.', { exact: true }).waitFor();
  assert(
    !b.includes(Buffer.from(MNEMONIC)) &&
      !b.includes(Buffer.from('contact-fixture')) &&
      !b.includes(Buffer.from(pw)),
  );
  console.log('verified download', b.length, hash(b));
  return b;
}
async function words(p, pw) {
  await id(p, 'agree').check();
  await id(p, 'reauth').fill(pw);
  p.once('dialog', (d) => d.accept());
  await id(p, 'words').click();
  await p.getByText(MNEMONIC, { exact: true }).waitFor();
  console.log('mnemonic matched');
}
const open = (p) => p.getByText('PQ Wallet Backup V3.1', { exact: true }).click();
async function wallet(fn) {
  let { ctx, extId } = await launch();
  try {
    await ctx.setOffline(true);
    let p = await ctx.newPage();
    p.setDefaultTimeout(30000);
    await p.goto('chrome-extension://' + extId + '/wallet.html');
    return await fn(p);
  } finally {
    await ctx.close();
  }
}
const addresses = async (p) => (await msg(p, 'state')).accounts.map((a) => a.address);
async function restore(bytes, pw, n = 2, counts = 65) {
  return wallet(async (p) => {
    await p.getByTestId('go-restore').click();
    await open(p);
    let r = await preview(p, pw, bytes);
    console.log('import', r.split('\n')[0]);
    await save(p, C, true);
    assert.deepEqual(await addresses(p), [ACC0, ACC1].slice(0, n));
    assert.deepEqual(await msg(p, 'recipients'), []);
    await msg(p, 'lock');
    await p.getByTestId('unlock-pw').fill(C);
    await p.getByTestId('unlock').click();
    await p.getByTestId('tab-settings').click();
    await open(p);
    let again = await preview(p, C);
    assert(again.includes('recipients · ' + counts + '\n'), again);
    const expected = n === 1 ? 'keys-only' : counts === 65 ? 'complete' : 'partial';
    assert.equal(r.split('\n')[0], expected);
    assert.equal(again.split('\n')[0], expected);
    console.log('restored and unlocked', n, 'accounts; archived recipients', counts, again.split('\n')[0]);
    if (n === 1) {
      const legacy = Buffer.from(JSON.stringify(await msg(p, 'exportBackup')));
      const binary = await save(p, A);
      return { legacy, binary };
    }
  });
}
let raw = await wallet(async (p) => {
  await msg(p, 'importWallet', { phrase: MNEMONIC, password: PASSWORD });
  await msg(p, 'addAccount');
  for (let i = 1; i <= 65; i++)
    await msg(p, 'addRecipient', {
      address: '0x' + i.toString(16).padStart(40, '0'),
      label: 'contact-fixture-' + i,
    });
  assert.deepEqual(await addresses(p), [ACC0, ACC1]);
  await p.reload();
  await p.getByTestId('tab-settings').click();
  await open(p);
  console.log('source', await preview(p, PASSWORD));
  return save(p, A);
});
const groups = (raw.length - 3 * 65536) / (15 * 16384);
assert.equal(groups, 7);
const orig = hash(raw),
  browser = await chromium.launch({ executablePath: CHROME });
try {
  const p = await browser.newPage({ offline: true, locale: 'en-US' });
  p.setDefaultTimeout(30000);
  let network = 0;
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) network++;
  });
  await p.goto(pathToFileURL(process.cwd() + '/dist/recovery/PQ-Wallet-Offline.html').href);
  await preview(p, PASSWORD, raw, true);
  let base = await preview(p, A, raw);
  assert(base.includes('recipients · 65'));
  await words(p, A);
  let rekey = await save(p, B);
  assert.notEqual(hash(rekey), orig);
  await preview(p, A, rekey, true);
  assert.equal(await preview(p, B, rekey), base);
  await restore(rekey, B);
  await id(p, 'phrase').check();
  await preview(p, MNEMONIC);
  let fromWords = await save(p, B);
  const round1 = await restore(fromWords, B, 1, 0);
  await id(p, 'phrase').uncheck();
  assert((await preview(p, C, round1.legacy)).startsWith('keys-only'));
  assert((await preview(p, A, round1.binary)).startsWith('keys-only'));
  const round2 = await restore(round1.binary, A, 1, 0);
  assert((await preview(p, A, round2.binary)).startsWith('keys-only'));
  await words(p, A);
  const areas = [0, 65536 + Math.floor((groups * 15) / 2) * 16384, raw.length - 65536],
    h = raw.readUInt32BE(9);
  // Slots are interleaved. Corrupt stripe zero at each requested shard index,
  // skipping the middle recovery area. The first contact follows the manifest
  // and two independently stored accounts (slot 3).
  const damage = (slots = [], offsets = []) => {
    let b = Buffer.from(raw);
    for (let i of slots)
      b[65536 + i * groups * 16384 + (i * groups >= Math.floor((groups * 15) / 2) ? 65536 : 0) + 77] ^= 1;
    for (let o of offsets) b[o] ^= 1;
    return b;
  };
  const parity = [10, 11, 12, 13, 14];
  for (const [name, b, expected, count] of [
    ['two areas gone', damage([], [0, areas[1]]), 'repaired', 65],
    ['five data slots', damage([0, 1, 2, 3, 4]), 'repaired', 65],
    ['byte deleted', Buffer.concat([raw.subarray(0, 70000), raw.subarray(70001)]), 'repaired', 65],
    ['six losses', damage([3, ...parity]), 'partial', 64],
    ['manifest lost', damage([0, ...parity]), 'partial', 65],
    ['only first area', raw.subarray(0, 65536), 'partial', 0],
    [
      'all cores damaged',
      damage(
        [],
        areas.map((o) => o + 65 + h),
      ),
      'data-only',
      65,
    ],
    [
      'all wraps damaged',
      damage(
        [],
        areas.map((o) => o + 13 + h),
      ),
      'blocked',
      0,
    ],
    ['all headers missing', damage([], areas), 'blocked', 0],
  ]) {
    console.log('case', name);
    let r = await preview(p, A, b, expected === 'blocked');
    if (expected === 'blocked') continue;
    if (name === 'six losses') {
      const gap = JSON.parse(r.split('\n').at(-1));
      assert.deepEqual(gap, { id: 3, type: 3, missing: 1 });
    }
    console.log(r.replaceAll('\n', ' / '));
    assert(r.startsWith(expected));
    assert(r.includes('recipients · ' + count + '\n'));
    if (expected !== 'data-only') await words(p, A);
    else assert(!(await id(p, 'words').isVisible()));
    if (['six losses', 'five data slots', 'only first area', 'all cores damaged'].includes(name)) {
      let fixed = await save(p, B);
      let rr = await preview(p, B, fixed);
      assert(rr.startsWith(expected === 'repaired' ? 'complete' : expected));
      if (expected !== 'data-only') await restore(fixed, B, 2, count);
      else
        await wallet(async (q) => {
          await q.getByTestId('go-restore').click();
          await open(q);
          await preview(q, B, fixed);
          assert(await id(q, 'save').isDisabled());
          assert.equal((await msg(q, 'state')).exists, false);
          console.log('data-only import denied');
        });
    }
  }
  assert.equal(hash(raw), orig);
  assert.equal(network, 0);
  console.log('PASS; original intact; zero offline HTTP requests');
} finally {
  await browser.close();
}
