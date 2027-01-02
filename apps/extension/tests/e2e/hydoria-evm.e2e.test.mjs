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
    const artifact = JSON.parse(readFileSync(new URL('../../../../contracts/out/PqwTestToken.sol/PqwTestToken.json', import.meta.url)));
    const deployHash = await rpc(anvil.url, 'eth_sendTransaction', [{from: ACC0, data: artifact.bytecode.object, gas: '0x4c4b40'}]);
    await rpc(anvil.url, 'evm_mine');
    const token = (await rpc(anvil.url, 'eth_getTransactionReceipt', [deployHash])).contractAddress;
    const word = x => BigInt(x).toString(16).padStart(64, '0');
    await rpc(anvil.url, 'eth_sendTransaction', [{from: ACC0, to: token, data: '0x40c10f19'+ACC0.slice(2).padStart(64,'0')+word(123456789), gas:'0x30d40'}]);
    await rpc(anvil.url, 'evm_mine');
    await page.reload();
    await ui('network').click();
    assert.equal(await page.getAttribute(`[data-net="${networkId}"] img`, 'src'), '/networks/hydoria.svg');
    await page.keyboard.press('Escape');
    await pickNetwork(page, 'hyd:' + network.id);
    // Import from Hydoria while a different global EVM network remains selected.
    await ui('tab-hassets').click();
    await ui('hydoria-add-token').click();
    await ui('token-address').fill(token);
    await ui('add-token').click();
    const tokenAsset = page.locator('[data-asset^="0x"]');
    await tokenAsset.waitFor();
    assert.equal(await tokenAsset.locator('img.network-mark').count(), 0);
    const tokenAddress = await tokenAsset.getAttribute('data-asset');
    assert.equal(tokenAddress.toLowerCase(), token.toLowerCase());
    assert.match(await tokenAsset.innerText(), /123\.456789/);
    assert.equal((await bg('state')).result.settings.networkId, before);
    const linkedTokens = async () => (await bg('balances', {accountIndex: 0, networkId, hydoriaId: network.id})).result.tokens;
    const [added] = await linkedTokens();
    assert.equal(added.networkId, networkId);
    assert.equal(added.decimals, 6);
    await ui('tab-hsend').click();
    await ui('hydoria-op-move').click();
    await ui('hydoria-from').selectOption('spot');
    assert.equal(await ui('hydoria-domain').inputValue(), 'native');
    assert.ok(await ui('hydoria-domain').isDisabled());
    await ui('hydoria-op-transfer').click();
    assert.equal(await ui('hydoria-src-native').getAttribute('aria-checked'), 'true');
    await ui('hydoria-to').fill(ACC1);
    await ui('hydoria-amount').fill('2');
    await ui('hydoria-src-evm').click();
    assert.equal(await ui('hydoria-amount').inputValue(), '');
    await ui('hydoria-max').click();
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="hydoria-amount"]').value) > 0);
    const max = Number(await ui('hydoria-amount').inputValue());
    assert.ok(max > 9999 && max < 10000);
    async function send(amount) {
      await ui('hydoria-amount').fill(amount);
      let resume;
      gw.state.pause = new Promise(resolve => { resume = resolve; });
      const c = await nextConfirm(ctx, async () => {
        try {
          await ui('hydoria-submit').click();
          assert.ok(await ui('hydoria-asset').isDisabled());
          assert.ok(await ui('hydoria-op-move').isDisabled());
        } finally {
          resume();
          delete gw.state.pause;
        }
      });
      assert.ok(await ui('hydoria-asset').isEnabled());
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
    await ui('hydoria-to').fill(ACC1);
    await ui('hydoria-amount').fill('9');
    await ui('hydoria-asset').selectOption(tokenAddress);
    assert.equal(await ui('hydoria-amount').inputValue(), '');
    await ui('hydoria-max').click();
    assert.equal(await ui('hydoria-amount').inputValue(), '123.456789');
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
    const rows = ui('hydoria-history').locator(':scope > .list-row');
    await rows.nth(3).waitFor();
    assert.match(await rows.first().innerText(), /EVM → Native/);
    assert.equal(await rows.nth(2).getAttribute('data-testid'), 'hydoria-row');
    assert.equal(await rows.count(), 4);
    const sent = (await bg('history')).result;
    assert.equal(sent.length, 3);
    const tokenRow = ui('history-row').nth(1); // 第一行是划回 Native
    await tokenRow.getByTestId('show-report').waitFor({timeout: 45000});
    assert.equal(await tokenRow.locator('.end .title').innerText(), '-1.234567 tUSD');
    assert.match(await ui('history-row').nth(2).locator('.end .title').innerText(), / HYDO$/);
    await tokenRow.click();
    assert.match(await ui('report-fee').innerText(), / HYDO$/);
    assert.ok(parseFloat(await ui('report-fee').innerText()) > 0);
    await tokenRow.click();
    assert.ok(sent.every(e => e.chainId === chain && e.networkId === networkId));
    await ui('tab-hassets').click();
    await tokenAsset.getByRole('button').click();
    await tokenAsset.waitFor({ state: 'detached' });
    assert.equal((await linkedTokens()).length, 0);
    assert.equal((await bg('state')).result.settings.networkId, before);
    await rpc(anvil.url, 'anvil_setBalance', [ACC0, '0x1']);
    await ui('tab-hsend').click();
    await ui('hydoria-op-transfer').click();
    await ui('hydoria-src-evm').click();
    await page.waitForFunction(() => /<0\.000001 HYDO/.test(document.querySelector('[data-testid="hydoria-available"]').textContent));

    // 钱包与对话菜单都应识别关联的 EVM 域；同链 ID 的另一条 RPC 不沿用标志。
    await bg('setAiConfig', {config: {baseUrl: 'https://model.invalid/v1', model: 'test', disclosureAccepted: true}});
    const chat = await ctx.newPage();
    await chat.goto('chrome-extension://' + extId + '/chat.html');
    const checkLogos = async (linked) => {
      await page.bringToFront();
      await ui('network').click();
      const walletRow = page.locator(`[data-net="${networkId}"]`);
      await walletRow.waitFor();
      await chat.bringToFront();
      await chat.getByTestId('scope-picker').click();
      const chatRow = chat.locator(`[data-scope-opt="evm|${networkId}|a0"]`);
      await chatRow.waitFor();
      for (const row of [walletRow, chatRow]) {
        assert.deepEqual(await row.locator('img').evaluateAll(images => images.map(i => i.getAttribute('src'))), linked ? ['/networks/hydoria.svg'] : []);
      }
    };
    await checkLogos(true);
    const other = await startAnvil(['--chain-id', String(chain)]);
    try {
      const override = await bg('addNetwork', {network: {name: 'Hydoria EVM', nativeSymbol: 'HYDO', chainId: chain, rpcUrl: other.url}});
      assert.equal(override.result.id, networkId);
      await page.reload();
      await chat.reload();
      await checkLogos(false);
    } finally { other.stop(); }
  } finally {
    await ctx.close();
    gw.stop();
    anvil.stop();
  }
});
