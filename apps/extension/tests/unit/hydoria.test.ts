import { describe, expect, it } from 'vitest';
import { formatBalance } from '../../lib/units';
import { assembleJointFrame, isCoreReturn, CORE_TRANSFER, coreTransferData, prepareReturn, decodeIntent, parseHydoriaNetwork, sumDomains } from '../../lib/hydoria';
import { assembleSignedNativeIntentV2, assembleSpotOwnerFrameV1, assemblePerpLanePolicyV2, inspectSignedNativeIntentV2, agentPossessionV1, nextNativeNonceV1, prepareNativeAccountControlV1, prepareNativeLedgerRequestV3, secp256k1SignerV1, subAccountAddressV1, keyProofV1, prepareAccountMigrationV2, preparePolicyAcceptanceV2 } from '../../vendor/hydoria-sdk/index.js';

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

describe('账户管理意图', () => {
  const header = { domain, account: A, nonce: 1n };
  const agent = secp256k1SignerV1(new Uint8Array(32).fill(7));
  const sub = subAccountAddressV1(A, 3);
  const approve = async (account: string) => {
    const approval = { slot: 2, name: '做市', key: agent.key, expiresMs: 1_900_000_000_000n };
    return { kind: 'approve_agent' as const, approval, possession: await agentPossessionV1(agent, pins.chainDomain, account, approval) };
  };
  it('解码开立子账户、授权和撤销代理', async () => {
    const op = (c: Parameters<typeof prepareNativeAccountControlV1>[1]) => decodeIntent(prepareNativeAccountControlV1(header, c).canonicalIntent).op;
    expect(op({ kind: 'set_sub_account', index: 3, name: '策略一' })).toEqual({ kind: 'set-sub-account', index: 3, name: '策略一' });
    expect(op(await approve(A))).toEqual({ kind: 'approve-agent', slot: 2, name: '做市', agent: agent.address, expiresMs: '1900000000000' });
    expect(op({ kind: 'revoke_agent', slot: 2 })).toEqual({ kind: 'revoke-agent', slot: 2 });
    expect(op({ kind: 'revoke_all_agents' })).toEqual({ kind: 'revoke-all-agents' });
  });
  it('名称里夹带字节、非零填充时拒绝', () => {
    const hex = prepareNativeAccountControlV1(header, { kind: 'set_sub_account', index: 3, name: 'ab' }).canonicalIntent;
    const at = hex.indexOf('53554231036162') + 14;
    expect(at).toBeGreaterThan(14);
    expect(() => decodeIntent(hex.slice(0, at + 4) + '63' + hex.slice(at + 6))).toThrow('HYDORIA_UNSUPPORTED_INTENT');
  });
  it('子账户请求由主账户签名，并识别出序号；与签名者无关的账户拒绝', async () => {
    const link = { master: A, index: 3 };
    const agentIntent = prepareNativeAccountControlV1({ ...header, account: sub, subAccount: link }, await approve(sub));
    expect(decodeIntent(agentIntent.canonicalIntent)).toMatchObject({ account: sub, signer: A, sub: link, op: { kind: 'approve-agent' } });
    const pay = prepareNativeLedgerRequestV3({ ...base, account: sub, subAccount: link, nativeAsset: pins.nativeAsset, control: { kind: 'ledger_transfer', assetId: pins.nativeAsset, recipient: B, amount: 5n } });
    expect(decodeIntent(pay.canonicalIntent)).toMatchObject({ account: sub, signer: A, sub: link });
    const other = prepareNativeLedgerRequestV3({ ...base, account: sub, signer: undefined, subAccount: link, nativeAsset: pins.nativeAsset, control: { kind: 'ledger_transfer', assetId: pins.nativeAsset, recipient: B, amount: 5n } }).canonicalIntent.replaceAll(A.slice(2), B.slice(2));
    expect(() => decodeIntent(other)).toThrow('HYDORIA_UNSUPPORTED_INTENT');
  });
  it('子账户从 Spot、Perp 划回时逐字节核对', () => {
    for (const from of ['spot', 'perp'] as const) {
      const move = { from, asset: pins.nativeAsset, amount: '9', evmChainId: 68796901 };
      const p = prepareReturn(move, domain, sub, 5n, { master: A, index: 3 });
      expect(decodeIntent(p.canonicalIntent, move)).toMatchObject({ account: sub, signer: A, sub: { index: 3 } });
    }
  });
  it('多签只接受带新成员同意签名的 MSG2，且逐字节规范', async () => {
    const signers = [8, 9].map((x) => secp256k1SignerV1(new Uint8Array(32).fill(x))).sort((a, b) => (a.address < b.address ? -1 : 1));
    const multisig = { threshold: 2, members: signers.map((x) => x.address) };
    const digest = Buffer.from(preparePolicyAcceptanceV2(header, 0n, multisig).signingDigest, 'hex');
    const proofs = await Promise.all(signers.map((x) => keyProofV1(x, digest)));
    const v2 = prepareAccountMigrationV2(header, 0n, multisig, proofs, { keys: { account: { allowed: [1] } } }).canonicalIntent;
    expect(decodeIntent(v2)).toMatchObject({ account: A, signer: A, op: { kind: 'set-multisig', revision: '0', ...multisig } });
    const at = v2.indexOf(Buffer.from('MSG2').toString('hex'));
    const put = (byte: number, x: string) => v2.slice(0, at + byte * 2) + x + v2.slice(at + byte * 2 + 2);
    for (const bad of [put(3, '31'), put(4, '01'), put(13, '03'), put(14, '01'), v2 + '00', v2.slice(0, -2)]) expect(() => decodeIntent(bad)).toThrow();
    const v1 = prepareNativeAccountControlV1(header, { kind: 'set_multisig', expectedRevision: 0n, multisig } as never).canonicalIntent;
    expect(() => decodeIntent(v1)).toThrow('HYDORIA_UNSUPPORTED_INTENT');
  });
});

describe('assembleJointFrame', () => {
  const signers = [1, 2, 3].map((n) => secp256k1SignerV1(new Uint8Array(32).fill(n))).sort((a, b) => (a.address < b.address ? -1 : 1));
  const digest = (h: string) => Uint8Array.from(h.match(/../g)!, (x) => parseInt(x, 16));
  const sign = (h: string) => Promise.all(signers.map((s) => keyProofV1(s, digest(h))));
  it('账户自己的多签：与 SDK 组装的 Native、Spot、Perp 帧逐字节一致', async () => {
    const p = prepareNativeLedgerRequestV3({ ...base, nativeAsset: pins.nativeAsset, control: { kind: 'ledger_transfer', assetId: pins.nativeAsset, recipient: B, amount: 123n } });
    const proofs = await sign(p.signingDigest);
    expect(assembleJointFrame(p, proofs)).toBe(assembleSignedNativeIntentV2(p, { kind: 'multisig', proofs }).canonicalFrame);
    for (const from of ['spot', 'perp'] as const) {
      const r = prepareReturn({ from, amount: '7', asset: pins.nativeAsset, evmChainId: Number(domain.evmChainId) }, domain, A, base.nonce);
      const ps = await sign(r.signingDigest);
      const want = from === 'spot' ? assembleSpotOwnerFrameV1(r as never, { kind: 'multisig', proofs: ps }) : assemblePerpLanePolicyV2(r as never, { kind: 'multisig', proofs: ps });
      expect(assembleJointFrame(r, ps)).toBe(want.canonicalTransaction);
    }
  });
  it('替子账户签名：SDK 能解出子账户、主账户和全部签名', async () => {
    const sub = subAccountAddressV1(A, 3);
    const p = prepareNativeLedgerRequestV3({ ...base, account: sub, subAccount: { master: A, index: 3 }, nativeAsset: pins.nativeAsset, control: { kind: 'ledger_transfer', assetId: pins.nativeAsset, recipient: B, amount: 1n } });
    const proofs = await sign(p.signingDigest);
    expect(inspectSignedNativeIntentV2(assembleJointFrame(p, proofs), 16384)).toMatchObject({ account: sub, signer: A, proof: { kind: 'multisig', proofs } });
  });
});
