import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACC0, ACC1, MNEMONIC, PASSWORD, launch, nextConfirm, pickNetwork, rpc, startAnvil } from './harness.mjs';
import { startHydoriaMock } from './hydoria-mock.mjs';

test('Hydoria EVM sends HYDO and ERC-20 on the linked chain without switching the global network', {timeout: 120000}, async () => {
  const gw = await startHydoriaMock({funded: {[ACC0]: 10n ** 19n}});
  const chain = gw.pins.evmChainId;
  const anvil = await startAnvil(['--chain-id', String(chain)]);
  const {ctx, extId} = await launch();
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(9000);
    const ui = id => page.getByTestId(id);
    const bg = (type, args = {}) => page.evaluate(([type,args]) => chrome.runtime.sendMessage({type,...args}), [type,args]);
    await page.goto('chrome-extension://' + extId + '/wallet.html');
    await ui('go-import').click();
    await ui('phrase').fill(MNEMONIC);
    await ui('pw').fill(PASSWORD);
    await ui('pw2').fill(PASSWORD);
    await ui('import').click();
    await ui('skip-auth').click();
    await ui('start-mainnet').click();
    await ui('tab-assets').waitFor();
    const before = (await bg('state')).result.settings.networkId;
    const network = (await bg('hydoriaAddNetwork', {config: gw.config({evmRpc: anvil.url})})).result;
    const networkId = network.evmNetworkId;
    assert.notEqual(networkId, before);
    const wrong = await bg('balances', {networkId: before, hydoriaId: network.id});
    assert.match(wrong.error.message, /HYDORIA_BAD_DOMAIN/);
    // Add an existing test token on the linked EVM network, then leave it.
    await bg('setNetwork', {networkId});
    const artifact = JSON.parse(readFileSync(new URL('../../../../contracts/out/PqwTestToken.sol/PqwTestToken.json', import.meta.url)));
    const deployHash = await rpc(anvil.url, 'eth_sendTransaction', [{from: ACC0, data: artifact.bytecode.object, gas: '0x4c4b40'}]);
    await rpc(anvil.url, 'evm_mine');
    const token = (await rpc(anvil.url, 'eth_getTransactionReceipt', [deployHash])).contractAddress;
    const word = x => BigInt(x).toString(16).padStart(64, '0');
    await rpc(anvil.url, 'eth_sendTransaction', [{from: ACC0, to: token, data: '0x40c10f19'+ACC0.slice(2).padStart(64,'0')+word(123456789), gas:'0x30d40'}]);
    await rpc(anvil.url, 'evm_mine');
    const added = await bg('addToken', {address: token});
    assert.equal(added.result.decimals, 6);
    assert.equal(added.result.networkId, networkId);
    await bg('setNetwork', {networkId: before});
    await page.reload();
    await pickNetwork(page, 'hyd:' + network.id);
    await ui('tab-hsend').click();
    await ui('hydoria-op-move').click();
    await ui('hydoria-from').selectOption('spot');
    assert.equal(await ui('hydoria-domain').inputValue(), 'native');
    assert.ok(await ui('hydoria-domain').isDisabled());
    await ui('hydoria-op-transfer').click();
    assert.equal(await ui('hydoria-from').inputValue(), 'native');
    await ui('hydoria-to').fill(ACC1);
    await ui('hydoria-amount').fill('2');
    await ui('hydoria-from').selectOption('evm');
    assert.equal(await ui('send-to').inputValue(), '');
    await ui('send-to').fill(ACC1);
    await ui('send-max').click();
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="send-amount"]').value) > 0);
    const max = Number(await ui('send-amount').inputValue());
    assert.ok(max > 9999 && max < 10000);
    async function send(amount) {
      await ui('send-amount').fill(amount);
      let resume;
      gw.state.pause = new Promise(resolve => { resume = resolve; });
      const c = await nextConfirm(ctx, async () => {
        try {
          await ui('send-submit').click();
          assert.ok(await ui('hydoria-from').isDisabled());
          assert.ok(await ui('hydoria-op-move').isDisabled());
        } finally {
          resume();
          delete gw.state.pause;
        }
      });
      assert.ok(await ui('hydoria-from').isEnabled());
      await c.getByTestId('risk-level').waitFor();
      assert.match(await c.getByTestId('action').innerText(), /EVM → EVM/);
      assert.match(await c.getByTestId('max-fee').innerText(), /HYDO/);
      const total = c.getByTestId('hydoria-total-debit');
      if (amount === '0.25') assert.ok(parseFloat(await total.innerText()) > 0.25);
      else assert.equal(await total.count(), 0);
      await approve(c, ACC1);
    }
    async function approve(c, dest) {
      for (const cb of await c.locator('[data-testid^="ack-"]').all()) await cb.check();
      if (await c.getByTestId('tail-input').count()) await c.getByTestId('tail-input').fill(dest.slice(-4));
      await c.getByTestId('approve').click();
      await c.getByTestId('confirm-password').fill(PASSWORD);
      await c.getByTestId('approve').click();
      await c.getByTestId('result').waitFor({timeout:30000});
      await rpc(anvil.url,'evm_mine');
      await page.bringToFront();
    }
    await send('0.25');
    assert.equal(BigInt(await rpc(anvil.url, 'eth_getBalance',[ACC1,'latest'])), 1000025n * 10n ** 16n);
    await ui('hydoria-op-move').click();
    await ui('hydoria-amount').fill('1');
    const native = await nextConfirm(ctx, () => ui('hydoria-submit').click());
    await native.getByTestId('action').waitFor();
    await approve(native, ACC0);
    await ui('hydoria-op-transfer').click();
    await ui('hydoria-from').selectOption('evm');
    await ui('send-to').fill(ACC1);
    await ui('send-asset').selectOption(added.result.address);
    assert.equal(await ui('send-amount').inputValue(), '');
    await ui('send-max').click();
    assert.equal(await ui('send-amount').inputValue(), '123.456789');
    await send('1.234567');
    const received = await rpc(anvil.url, 'eth_call', [{to:token, data:'0x70a08231'+ACC1.slice(2).padStart(64,'0')}, 'latest']);
    assert.equal(BigInt(received), 1234567n);
    assert.equal((await bg('state')).result.settings.networkId, before);
    // Test facility accepts nonzero value and reverts for zero. No Native settlement is simulated.
    const facility = '0xabfc0195fdc60c91e008278708f717e6b5803afc';
    await rpc(anvil.url, 'anvil_setCode', [facility, '0x346007575f5ffd5b00']);
    await ui('hydoria-op-move').click();
    await ui('hydoria-from').selectOption('evm');
    await ui('hydoria-amount').fill('0.1');
    const back = await nextConfirm(ctx, () => ui('hydoria-submit').click());
    await back.getByTestId('risk-level').waitFor();
    await approve(back, facility);
    await ui('tab-hhistory').click();
    const rows = ui('hydoria-history').locator('tr');
    await rows.nth(3).waitFor();
    assert.match(await rows.first().innerText(), /EVM → Native/);
    assert.equal(await rows.nth(2).locator('[data-testid="hydoria-state"]').count(), 1);
    await ui('hydoria-filter').selectOption('move');
    assert.equal(await rows.count(), 2);
    assert.match(await rows.first().innerText(), /EVM → Native/);
    await ui('hydoria-filter').selectOption('evm');
    await ui('history-row').nth(1).waitFor();
    const sent = (await bg('history')).result;
    assert.equal(sent.length, 3);
    assert.equal(await rows.count(), 2);
    const tokenRow = ui('history-row').first();
    await tokenRow.getByTestId('show-report').waitFor({timeout: 45000});
    assert.equal(await tokenRow.locator('.end .title').innerText(), '-1.234567 tUSD');
    assert.match(await ui('history-row').nth(1).locator('.end .title').innerText(), / HYDO$/);
    await tokenRow.click();
    assert.match(await ui('report-fee').innerText(), / HYDO$/);
    assert.ok(parseFloat(await ui('report-fee').innerText()) > 0);
    await tokenRow.click();
    assert.doesNotMatch(await ui('hydoria-history').innerText(), /EVM → Native/);
    assert.ok(sent.every(e => e.chainId === chain && e.networkId === networkId));
    await ui('hydoria-filter').selectOption('transfer');
    assert.equal(await ui('history-row').count(), 0);
    await rpc(anvil.url, 'anvil_setBalance', [ACC0, '0x1']);
    await ui('tab-hsend').click();
    await ui('hydoria-op-transfer').click();
    await ui('hydoria-from').selectOption('evm');
    await ui('send-max').waitFor();
    assert.match(await ui('send-max').locator('..').innerText(), /<0\.000001 HYDO/);
  } finally {
    await ctx.close();
    gw.stop();
    anvil.stop();
  }
});
