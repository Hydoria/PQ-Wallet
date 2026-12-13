import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_NETWORKS } from '../../lib/networks';
import { suggestFees, getBalance, rpcAny } from '../../lib/rpc';
import { DEFAULT_SETTINGS, settingsWithPatch, tokens } from '../../background/settings';
import { KV, kvSet } from '../../lib/db';
import 'fake-indexeddb/auto';
import { maxTransfer } from '../../background/assets';
const bnb = BUILTIN_NETWORKS.find(n => n.chainId === 56)!;
afterEach(() => vi.unstubAllGlobals());
function mock(results: Record<string, unknown>) {
  const fetcher = vi.fn(async (_url, options) => {
    const { method } = JSON.parse(options.body);
    const result = results[method];
    if (result instanceof Error) throw result;
    return { ok: true, json: async () => ({ result }) };
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
describe('BNB Smart Chain', () => {
  it('ships mainnet and hidden-by-default testnet with independent identifiers', () => {
    expect(bnb).toMatchObject({ id: 'eip155:56', nativeSymbol: 'BNB', testnet: false, explorerUrl: 'https://bscscan.com' });
    expect(new Set(bnb.rpcUrls).size).toBe(2);
    expect(BUILTIN_NETWORKS.find(n => n.chainId === 97)).toMatchObject({ nativeSymbol: 'tBNB', testnet: true });
    expect(DEFAULT_SETTINGS.showTestnets).toBe(false);
    expect(settingsWithPatch(DEFAULT_SETTINGS, {networkId: bnb.id}, BUILTIN_NETWORKS).networkId).toBe(bnb.id);
  });
  it('quotes type-2 fees with zero base fee without Ethereum minimums', async () => {
    mock({ eth_getBlockByNumber: {baseFeePerGas: '0x0'}, eth_maxPriorityFeePerGas: '0x2faf080' });
    expect(await suggestFees(bnb)).toEqual({baseFee: 0n, maxPriorityFeePerGas: 50000000n, maxFeePerGas: 50000000n});
  });
  it('falls back to gasPrice when the priority fee method is unavailable', async () => {
    mock({ eth_getBlockByNumber: {baseFeePerGas: '0x0'}, eth_maxPriorityFeePerGas: new Error('unsupported'), eth_gasPrice: '0x2faf080' });
    expect((await suggestFees(bnb)).maxFeePerGas).toBe(50000000n);
  });
  it('fails closed for malformed block or unavailable fallback', async () => {
    mock({ eth_getBlockByNumber: {} });
    await expect(suggestFees(bnb)).rejects.toThrow('no baseFee');
    mock({ eth_getBlockByNumber: {baseFeePerGas: '0x0'}, eth_maxPriorityFeePerGas: new Error('offline'), eth_gasPrice: new Error('offline') });
    await expect(suggestFees(bnb)).rejects.toThrow();
  });
  it('retains Ethereum base fee calculation', async () => {
    mock({ eth_getBlockByNumber: {baseFeePerGas: '0x64'}, eth_maxPriorityFeePerGas: '0x3' });
    expect((await suggestFees(BUILTIN_NETWORKS[0]!)).maxFeePerGas).toBe(203n);
  });
  it('uses the second RPC after transport failure and marks single source balances', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === bnb.rpcUrls[0]) throw new Error('offline');
      return {ok: true, json: async () => ({result: '0x38'})};
    }));
    expect(await rpcAny(bnb, 'eth_chainId')).toBe('0x38');
    expect(await getBalance(bnb, '0x'+'1'.repeat(40))).toEqual({value: 56n, crossCheck: 'single-source'});
  });
  it('quotes maximum with precise fee reservation and refuses invalid estimates', async () => {
    const address = '0x'+'1'.repeat(40);
    await kvSet(KV.accounts, [{index: 0, label: 'Account 1', address}]);
    const values = {eth_getBalance: '0xde0b6b3a7640000', eth_getBlockByNumber: {baseFeePerGas: '0x0'}, eth_maxPriorityFeePerGas: '0x2faf080', eth_estimateGas: '0x5208'};
    mock(values);
    expect(await maxTransfer(0, address, bnb.id)).toEqual({amount: '0.99999895'});
    mock({...values, eth_getBalance: '0x1'});
    expect(await maxTransfer(0, address, bnb.id)).toEqual({amount: '0'});
    mock({...values, eth_estimateGas: '0x0'});
    await expect(maxTransfer(0, address, bnb.id)).rejects.toThrow('RPC_MALFORMED');
    await expect(maxTransfer(0, 'bad', bnb.id)).rejects.toThrow('BAD_ADDRESS');
  });
  it('isolates tokens at the same contract address across chains', async () => {
    const address = '0x'+'1'.repeat(40);
    await kvSet(KV.tokens, [{networkId: bnb.id, address, symbol: 'BEP20'}, {networkId: 'eip155:1', address, symbol: 'ERC20'}]);
    expect((await tokens(bnb.id)).map(t => t.symbol)).toEqual(['BEP20']);
    expect((await tokens('eip155:1')).map(t => t.symbol)).toEqual(['ERC20']);
  });
});
