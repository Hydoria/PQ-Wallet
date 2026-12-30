import { describe, expect, it } from 'vitest';
import { formatBalance } from '../../lib/units';
import { isCoreReturn, CORE_TRANSFER, coreTransferData, prepareReturn, decodeIntent, parseHydoriaNetwork, sumDomains } from '../../lib/hydoria';
import { prepareNativeLedgerRequestV3, nextNativeNonceV1 } from '../../vendor/hydoria-sdk/index.js';

const pins = { chainDomain: '11'.repeat(32), protocolDomain: '22'.repeat(32), nativeAsset: '33'.repeat(32) };
const domain = { evmChainId: 68796901n, chainDomain: pins.chainDomain };
const A = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266';
const B = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8';
const base = { domain, account: A, nonce: nextNativeNonceV1(0n), ledgerRevision: 4n, fundsDomain: 'native' as const };

it('shows tiny positive balances without rounding them to zero', () => {
  expect(formatBalance('800000000000', 18)).toBe('<0.000001');
  expect(formatBalance('1', 8)).toBe('<0.000001');
  expect(formatBalance('1', 6)).toBe('0.000001');
  expect(formatBalance('0')).toBe('0');
});

it('only classifies the matching EVM return as a move', () => {
  const tx = { to: CORE_TRANSFER, data: coreTransferData(A, 42n), value: 42n };
  expect(isCoreReturn(A, tx)).toBe(true);
  expect(isCoreReturn(B, tx)).toBe(false);
  expect(isCoreReturn(A, { ...tx, value: 41n })).toBe(false);
  expect(isCoreReturn(A, { ...tx, to: B })).toBe(false);
});

describe('parseHydoriaNetwork', () => {
  it('接受钱包格式，规范化钉与地址', () => {
    const n = parseHydoriaNetwork({ name: 'T', gateway: 'https://gw.example/', evmChainId: 7, chainDomain: '0x' + pins.chainDomain.toUpperCase(), protocolDomain: pins.protocolDomain, nativeAsset: pins.nativeAsset });
    expect(n).toMatchObject({ id: 'hydoria:7', gateway: 'https://gw.example', chainDomain: pins.chainDomain, kind: 'testnet' });
  });
  it('接受 Portal 网络项，并可覆盖网关', () => {
    const n = parseHydoriaNetwork({ id: 'x', name: 'Portal', kind: 'mainnet', chain: { ...pins, gateways: ['/api/gw'], evm: { chainId: 9, rpc: 'https://rpc.example' } } }, { gateway: 'https://gw.example' });
    expect(n).toMatchObject({ id: 'hydoria:9', kind: 'mainnet', evmRpc: 'https://rpc.example', gateway: 'https://gw.example' });
  });
  it('拒绝公网 http、全零或长度不对的钉', () => {
    expect(() => parseHydoriaNetwork({ gateway: 'http://gw.example', evmChainId: 1, ...pins })).toThrow('HYDORIA_CONFIG:gateway');
    expect(() => parseHydoriaNetwork({ gateway: 'http://127.0.0.1:1', evmChainId: 1, ...pins, nativeAsset: '00'.repeat(32) })).toThrow('HYDORIA_CONFIG:nativeAsset');
    expect(() => parseHydoriaNetwork({ gateway: 'http://127.0.0.1:1', evmChainId: 1, ...pins, chainDomain: 'ab' })).toThrow('HYDORIA_CONFIG:chainDomain');
    expect(() => parseHydoriaNetwork({ gateway: 'https://u:p@gw.example', evmChainId: 1, ...pins })).toThrow('HYDORIA_CONFIG:gateway');
  });
});

describe('sumDomains', () => {
  it('四个域精确相加', () => {
    expect(sumDomains({ native: '95499999999999999997', spot: '2000000000000000001', perp: '0', evm: '1' })).toBe(97499999999999999999n);
  });
  it('没读到的域按 0 计', () => {
    expect(sumDomains({ native: '5', spot: '2', perp: '0', evm: null })).toBe(7n);
    expect(sumDomains({ native: null, spot: null })).toBe(0n);
  });
});

describe('decodeIntent', () => {
  it('解码 HYDO 转账', () => {
    const p = prepareNativeLedgerRequestV3({ ...base, nativeAsset: pins.nativeAsset, control: { kind: 'ledger_transfer', assetId: pins.nativeAsset, recipient: B, amount: 123n } });
    const d = decodeIntent(p.canonicalIntent);
    expect(d).toMatchObject({ requestId: p.requestId, account: A, signer: A, chainDomain: pins.chainDomain, expectedRevision: '4', op: { kind: 'ledger-transfer', asset: pins.nativeAsset, recipient: B, amount: '123' } });
  });
  it('解码移到 Spot / Perp / EVM', () => {
    for (const to of ['spot', 'perp'] as const) {
      const p = prepareNativeLedgerRequestV3({ ...base, control: { kind: 'hydo_domain_transfer', to, amount: 5n } });
      expect(decodeIntent(p.canonicalIntent).op).toEqual({ kind: 'domain-move', to, amount: '5' });
    }
    const p = prepareNativeLedgerRequestV3({ ...base, control: { kind: 'hydo_domain_transfer', to: 'evm', destination: B, amount: 9n } });
    expect(decodeIntent(p.canonicalIntent).op).toEqual({ kind: 'domain-move', to: 'evm', destination: B, amount: '9' });
  });
  it('改动金额会改变请求 ID（签名绑定由摘要核对保证）；不认识的控制拒绝解码', () => {
    const p = prepareNativeLedgerRequestV3({ ...base, control: { kind: 'hydo_domain_transfer', to: 'spot', amount: 5n } });
    const tampered = p.canonicalIntent.slice(0, -2) + 'ff';
    expect(decodeIntent(tampered).requestId).not.toBe(p.requestId);
    const tag = Buffer.from('HDT3').toString('hex');
    expect(() => decodeIntent(p.canonicalIntent.replace(tag, Buffer.from('HDT9').toString('hex')))).toThrow();
    expect(() => decodeIntent('00')).toThrow();
  });
});

it.each(['spot', 'perp'] as const)('核对 %s 回转的完整意图，拒绝错域、错资产、错金额及盲签', from => {
  const move = { from, amount: '1000000000000000001', asset: pins.nativeAsset, evmChainId: Number(domain.evmChainId) };
  const { canonicalIntent } = prepareReturn(move, domain, A, 7n);
  expect(decodeIntent(canonicalIntent, move).op).toMatchObject({ from, to: 'native', amount: move.amount });
  expect(() => decodeIntent(canonicalIntent)).toThrow();
  expect(() => decodeIntent(canonicalIntent, { ...move, amount: '1' })).toThrow();
  expect(() => decodeIntent(canonicalIntent, { ...move, asset: pins.protocolDomain })).toThrow();
  expect(() => decodeIntent(canonicalIntent, { ...move, from: from === 'spot' ? 'perp' : 'spot' })).toThrow();
});
