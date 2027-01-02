import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACC0, ACC1, MNEMONIC, PASSWORD, launch, loadCore, nextConfirm, pickNetwork, rpc, startAnvil, startServer } from './harness.mjs';

test('BSC: popup, receive, maximum, confirmed BNB transfer and chain isolation', {timeout: 120000}, async () => {
  const anvil = await startAnvil(['--chain-id', '56', '--base-fee', '0', '--gas-price', '50000000']);
  let ctx, server;
  try {
    const launched = await launch(); ctx = launched.ctx;
    const page = await ctx.newPage();
    await page.goto(`chrome-extension://${launched.extId}/wallet.html`);
    await page.getByTestId('go-import').click();
    await page.getByTestId('phrase').fill(MNEMONIC);
    await page.getByTestId('pw').fill(PASSWORD);
    await page.getByTestId('pw2').fill(PASSWORD);
    await page.getByTestId('import').click();
    await page.getByTestId('skip-auth').click();
    await page.getByTestId('start-mainnet').click();
    await page.getByTestId('tab-assets').waitFor();
    const bg = (type, args = {}) => page.evaluate(([type,args]) => chrome.runtime.sendMessage({type,...args}), [type,args]);
    const initial = (await bg('state')).result;
    assert.equal(initial.accounts[0].address, ACC0);
    assert.equal(initial.networks.find(n => n.chainId === 56).nativeSymbol, 'BNB');
    const override = await bg('addNetwork', {network: {name: 'BNB Smart Chain', rpcUrl: anvil.url, chainId: 56}});
    assert.equal(override.result.explorerUrl, 'https://bscscan.com');
    assert.equal(override.result.nativeSymbol, 'BNB');
    await pickNetwork(page, 'eip155:56');
    await page.waitForFunction(() => document.querySelector('[data-testid="native-balance"]')?.textContent?.includes('10000'));
    assert.equal((await bg('balances')).result.native.symbol, 'BNB');
    for (const selector of ['[data-testid="network"]', '.hero-top', '.list-row']) {
      assert.equal(await page.getAttribute(selector + ' img', 'src'), '/networks/binance-smart-chain.svg');
    }
    await page.getByTestId('tab-receive').click();
    assert.match(await page.getByTestId('receive-address').innerText(), new RegExp(ACC0));
    await page.getByTestId('tab-send').click();
    await page.getByTestId('send-to').fill(ACC1);
    await page.getByTestId('send-max').click();
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="send-amount"]')?.value) > 0);
    const max = Number(await page.getByTestId('send-amount').inputValue());
    assert.ok(max > 9999 && max < 10000, 'maximum reserves BNB fees');
    await page.getByTestId('send-amount').fill('0.01');
    const confirm = await nextConfirm(ctx, () => page.getByTestId('send-submit').click());
    await confirm.getByTestId('risk-level').waitFor();
    assert.match(await confirm.getByTestId('amount').innerText(), /BNB/);
    for (const cb of await confirm.locator('[data-testid^="ack-"]').all()) await cb.check();
    if (await confirm.getByTestId('tail-input').count()) await confirm.getByTestId('tail-input').fill(ACC1.slice(-4));
    await confirm.getByTestId('approve').click();
    await confirm.getByTestId('confirm-password').fill(PASSWORD);
    await confirm.getByTestId('approve').click();
    await confirm.getByTestId('result').waitFor({timeout:30000});
    await page.bringToFront();
    await page.getByTestId('tab-history').click();
    await page.locator('[data-testid="history-row"][data-status="finalized"]').waitFor({timeout:60000});
    const [execution] = (await bg('history')).result;
    assert.equal(execution.chainId, 56);
    assert.equal(execution.report.nativeSymbol, 'BNB');
    const core = await loadCore();
    assert.equal(JSON.parse(core.evm_decode_signed(execution.raw)).chainId, 56);
    assert.equal((await rpc(anvil.url, 'eth_getTransactionReceipt', [execution.txHash])).status, '0x1');
    // Exercise BEP-20 metadata, precision, signing and execution on chain 56.
    const artifact = JSON.parse(readFileSync(new URL('../../../../contracts/out/PqwTestToken.sol/PqwTestToken.json', import.meta.url)));
    const deployHash = await rpc(anvil.url, 'eth_sendTransaction', [{from: ACC0, data: artifact.bytecode.object, gas: '0x4c4b40'}]);
    await rpc(anvil.url, 'evm_mine');
    const token = (await rpc(anvil.url, 'eth_getTransactionReceipt', [deployHash])).contractAddress;
    const word = x => BigInt(x).toString(16).padStart(64, '0');
    await rpc(anvil.url, 'eth_sendTransaction', [{from: ACC0, to: token, data: '0x40c10f19'+ACC0.slice(2).padStart(64,'0')+word(123456789), gas:'0x30d40'}]);
    await rpc(anvil.url, 'evm_mine');
    const added = await bg('addToken', {address: token});
    assert.equal(added.result.decimals, 6);
    assert.equal(added.result.networkId, 'eip155:56');
    await page.getByTestId('tab-send').click();
    await page.getByTestId('send-asset').selectOption(added.result.address);
    await page.getByTestId('send-to').fill(ACC1);
    await page.getByTestId('send-max').click();
    assert.equal(await page.getByTestId('send-amount').inputValue(), '123.456789');
    await page.getByTestId('send-amount').fill('1.234567');
    const tokenConfirm = await nextConfirm(ctx, () => page.getByTestId('send-submit').click());
    await tokenConfirm.getByTestId('risk-level').waitFor();
    for (const cb of await tokenConfirm.locator('[data-testid^="ack-"]').all()) await cb.check();
    if (await tokenConfirm.getByTestId('tail-input').count()) await tokenConfirm.getByTestId('tail-input').fill(ACC1.slice(-4));
    await tokenConfirm.getByTestId('approve').click();
    await tokenConfirm.getByTestId('confirm-password').fill(PASSWORD);
    await tokenConfirm.getByTestId('approve').click();
    await tokenConfirm.getByTestId('result').waitFor({timeout:30000});
    await rpc(anvil.url, 'evm_mine');
    const received = await rpc(anvil.url, 'eth_call', [{to:token, data:'0x70a08231'+ACC1.slice(2).padStart(64,'0')}, 'latest']);
    assert.equal(BigInt(received), 1234567n);
    await page.bringToFront();
    await page.getByTestId('tab-history').click();
    await pickNetwork(page, 'eip155:1');
    await page.waitForFunction(() => document.body.innerText.includes('还没有交易'));
    assert.equal(await page.getByTestId('history-row').count(), 0);
    await pickNetwork(page, 'eip155:56');
    // DApps discover the wallet and receive BSC's chain ID, not Ethereum's.
    server = await startServer({});
    const dapp = await ctx.newPage();
    await dapp.goto(server.url);
    await dapp.waitForFunction(() => !!window.ethereum);
    const connection = dapp.evaluate(() => window.ethereum.request({method:'eth_requestAccounts'}));
    const connectionWindow = await ctx.waitForEvent('page', {predicate:p => p.url().includes('connect=')});
    await connectionWindow.getByTestId('approve').click();
    assert.deepEqual((await connection).map(a => a.toLowerCase()), [ACC0.toLowerCase()]);
    assert.equal(await dapp.evaluate(() => window.ethereum.request({method:'eth_chainId'})), '0x38');
    for (const chainId of ['0x1', '0x61', '0x38']) {
      await dapp.evaluate(chainId => window.ethereum.request({method:'wallet_switchEthereumChain',params:[{chainId}]}), chainId);
      assert.equal(await dapp.evaluate(() => window.ethereum.request({method:'eth_chainId'})), chainId);
    }
    // Approve and revoke the BEP-20 allowance through the dApp signing path.
    for (const allowance of [2500000n, 0n]) {
      const pendingTx = dapp.evaluate(([from,to,data]) => window.ethereum.request({method:'eth_sendTransaction',params:[{from,to,data}]}), [ACC0,token,'0x095ea7b3'+ACC1.slice(2).padStart(64,'0')+word(allowance)]);
      const approvalWindow = await ctx.waitForEvent('page', {predicate:p => p.url().includes('/confirm.html?plan=')});
      await approvalWindow.getByTestId('risk-level').waitFor();
      for (const cb of await approvalWindow.locator('[data-testid^="ack-"]').all()) await cb.check();
      if (await approvalWindow.getByTestId('tail-input').count()) await approvalWindow.getByTestId('tail-input').fill(ACC1.slice(-4));
      await approvalWindow.getByTestId('approve').click();
      await approvalWindow.getByTestId('confirm-password').fill(PASSWORD);
      await approvalWindow.getByTestId('approve').click();
      assert.match(await pendingTx, /^0x[0-9a-f]{64}$/);
      await rpc(anvil.url, 'evm_mine');
      const currentAllowance = await rpc(anvil.url, 'eth_call', [{to:token, data:'0xdd62ed3e'+ACC0.slice(2).padStart(64,'0')+ACC1.slice(2).padStart(64,'0')}, 'latest']);
      assert.equal(BigInt(currentAllowance), allowance);
    }
    const message = '0x424e42';
    const signature = dapp.evaluate(([message, address]) => window.ethereum.request({method:'personal_sign', params:[message,address]}), [message, ACC0]);
    const signWindow = await ctx.waitForEvent('page', {predicate:p => p.url().includes('/confirm.html?plan=')});
    await signWindow.getByTestId('risk-level').waitFor();
    for (const cb of await signWindow.locator('[data-testid^="ack-"]').all()) await cb.check();
    await signWindow.getByTestId('approve').click();
    await signWindow.getByTestId('confirm-password').fill(PASSWORD);
    await signWindow.getByTestId('approve').click();
    assert.equal(core.evm_recover_message('personal', message, await signature), ACC0);
    const popup = await ctx.newPage();
    await popup.goto(`chrome-extension://${launched.extId}/popup.html`);
    await popup.waitForFunction(() => document.body.innerText.includes('BNB'));
    // A custom symbol is not the built-in native asset, even when the chain ID matches.
    const custom = await bg('addNetwork', {network: {name: 'BNB Smart Chain', rpcUrl: anvil.url, chainId: 56, nativeSymbol: 'DEV'}});
    assert.equal(custom.result.nativeSymbol, 'DEV');
    await popup.reload();
    await popup.getByTestId('tab-assets').click();
    await popup.getByTestId('native-balance').filter({hasText: 'DEV'}).waitFor({timeout: 8000});
    assert.equal(await popup.getAttribute('[data-testid="network"] img', 'src'), '/networks/binance-smart-chain.svg');
    assert.equal(await popup.locator('.list-row .network-mark').count(), 0);
    assert.equal(await popup.locator('.list-row .token-ic').first().innerText(), 'DEV');
  } finally { await ctx?.close(); anvil.stop(); server?.stop(); }
});
