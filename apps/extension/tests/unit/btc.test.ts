import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as core from '../../wasm-pkg/bindings_wasm.js';
import { selectCoins } from '../../background/btc';

const PW = 'correct horse 1';
const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
let vault: Uint8Array;

beforeAll(() => {
  core.initSync({ module: readFileSync(new URL('../../public/core.wasm', import.meta.url)) });
  vault = core.vault_import(ABANDON, PW, crypto.getRandomValues(new Uint8Array(28)), 19 * 1024, 2, 1);
});

describe('比特币选币', () => {
  const vs = (k: string[], c: boolean) => 11 + k.length * 68 + 31 + (c ? 31 : 0);
  it('金额降序累加，找零高于粉尘', () => {
    const r = selectCoins([{ value: 10_000n, kind: 'p2wpkh' }, { value: 100_000n, kind: 'p2wpkh' }], 50_000n, 2, vs);
    expect(r.picked).toEqual([1]);
    expect(r.change + r.fee + 50_000n).toBe(100_000n);
  });
  it('找零低于粉尘并入手续费', () => {
    const r = selectCoins([{ value: 50_500n, kind: 'p2wpkh' }], 50_000n, 1, vs);
    expect(r.change).toBe(0n);
    expect(r.fee).toBe(500n);
  });
  it('余额不足报错', () => {
    expect(() => selectCoins([{ value: 1000n, kind: 'p2wpkh' }], 50_000n, 1, vs)).toThrow('INSUFFICIENT_FUNDS');
  });
});

describe('比特币 WASM 绑定', () => {
  it('BIP-84/86 地址与官方向量一致', () => {
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    expect(JSON.parse(s.btc_addresses('bitcoin', 0, 'p2wpkh', 0, 0, 1))[0].address).toBe('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu');
    expect(JSON.parse(s.btc_addresses('bitcoin', 0, 'p2tr', 0, 0, 1))[0].address).toBe('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr');
    s.free();
  });
  it('地址网络校验', () => {
    expect(core.btc_address_script('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', 'bitcoin')).toMatch(/^0014/);
    expect(() => core.btc_address_script('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', 'regtest')).toThrow(/AddressNetwork/);
  });
  it('计划签名：摘要绑定、找零必须属于本钱包、手续费不超过批准', () => {
    const now = Math.floor(Date.now() / 1000);
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    const [recv] = JSON.parse(s.btc_addresses('regtest', 0, 'p2wpkh', 0, 0, 1));
    const [chg] = JSON.parse(s.btc_addresses('regtest', 0, 'p2wpkh', 1, 0, 1));
    const [ext] = JSON.parse(s.btc_addresses('regtest', 5, 'p2tr', 0, 0, 1)); // 当作外部地址
    const plan = {
      planId: 'b-1', revision: 1, network: 'regtest', accountIndex: 0,
      inputs: [{ txid: 'aa'.repeat(32), vout: 1, value: '100000', kind: 'p2wpkh', change: 0, index: 0 }],
      outputs: [{ address: ext.address, value: '60000' }, { address: chg.address, value: '39000', changeKind: 'p2wpkh', changeIndex: 0 }],
      lockTime: 0, expiresAt: now + 600, policyVersion: '1.0.0',
    };
    void recv;
    const digest = core.btc_plan_digest(JSON.stringify(plan));
    const d = JSON.parse(core.btc_describe_plan(JSON.stringify(plan)));
    expect(d.fee).toBe('1000');
    expect(d.outputs[1].isChange).toBe(true);
    const chain = core.btc_chain_code('regtest');
    const ap = (o: object = {}) => JSON.stringify({ planId: 'b-1', planRevision: 1, planDigest: digest, chainId: chain, maxFeeWei: '1000', expiresAt: plan.expiresAt, proof: { kind: 'password', password: PW }, ...o });
    expect(() => s.sign_btc_transaction(JSON.stringify(plan), ap({ maxFeeWei: '999' }), BigInt(now), new Uint8Array(32))).toThrow(/FeeExceeds/);
    // 找零地址换成外部地址但仍标记为找零 → 拒绝
    const bad = { ...plan, outputs: [plan.outputs[0], { ...plan.outputs[1], address: ext.address }] };
    const badDigest = core.btc_plan_digest(JSON.stringify(bad));
    expect(() => s.sign_btc_transaction(JSON.stringify(bad), ap({ planDigest: badDigest }), BigInt(now), new Uint8Array(32))).toThrow(/Ownership/);
    const r = JSON.parse(s.sign_btc_transaction(JSON.stringify(plan), ap(), BigInt(now), crypto.getRandomValues(new Uint8Array(32))));
    expect(r.raw).toMatch(/^020000000001/);
    expect(r.txid).toBe(d.txid);
    s.free();
  });
});
