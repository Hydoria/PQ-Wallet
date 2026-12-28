// Rust 核心（WASM）在 Node 中的集成测试：与扩展加载的是同一个 core.wasm。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as core from '../../wasm-pkg/bindings_wasm.js';
import { newPasswordProblem } from '../../lib/password';
import { assessPersonal } from '../../lib/risk';
import { utf8ToHex } from '../../lib/hex';

const KDF = [19 * 1024, 2, 1] as const; // 测试用最低允许参数
const rnd = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const PW = 'correct horse 1';
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const ANVIL0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';

let vault: Uint8Array;
const LEGACY_SEALED_HEX = '000102030405060708090a0b75d41be5352051e92a5831837480a5f5b8177d9d4d3b6148b0';

beforeAll(() => {
  core.initSync({ module: readFileSync(new URL('../../public/core.wasm', import.meta.url)) });
  vault = core.vault_import(TEST_MNEMONIC, PW, rnd(28), ...KDF);
});

function plan(now: number, over: Partial<any> = {}) {
  const unsignedTx = core.evm_build_unsigned(JSON.stringify({ chainId: 31337, nonce: 0, to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', value: '1000', data: '0x', gasLimit: 21000, maxFeePerGas: '2000000000', maxPriorityFeePerGas: '1000000000' }));
  const p = { planId: 'p-1', revision: 1, chainId: 31337, accountIndex: 0, unsignedTx, expiresAt: now + 600, policyVersion: '1.0.0', ...over };
  const digest = core.evm_plan_digest(JSON.stringify(p));
  const d = JSON.parse(core.evm_decode_unsigned(unsignedTx));
  const approval = (proof: unknown, o: Partial<any> = {}) => ({ planId: p.planId, planRevision: 1, planDigest: digest, chainId: 31337, maxFeeWei: d.maxFeeWei, expiresAt: p.expiresAt, proof, ...o });
  return { p, digest, d, approval };
}

describe('WASM 核心', () => {
  it('导入助记词得到标准 BIP-44 地址', () => {
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    expect(s.evm_address(0)).toBe(ANVIL0);
    expect(s.has_authenticator()).toBe(false);
    s.free();
  });
  it('错误密码拒绝解锁', () => {
    expect(() => core.Session.unlock(vault, 'wrong password', new Uint8Array())).toThrow();
  });
  it('新建钱包返回 24 词助记词且可校验', () => {
    const c = core.vault_create(PW, rnd(60), ...KDF);
    expect(c.mnemonic.split(' ').length).toBe(24);
    expect(core.mnemonic_is_valid(c.mnemonic)).toBe(true);
    expect(core.mnemonic_is_valid(c.mnemonic.replace(/^\S+/, 'zoo'))).toBe(false);
  });
  it('密码批准签名交易，签名者与计划一致，计划不可重放', () => {
    const now = Math.floor(Date.now() / 1000);
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    const { p, approval } = plan(now);
    const raw = s.sign_evm_transaction(JSON.stringify(p), JSON.stringify(approval({ kind: 'password', password: PW })), BigInt(now));
    const dec = JSON.parse(core.evm_decode_signed(raw));
    expect(dec.from).toBe(ANVIL0);
    expect(dec.chainId).toBe(31337);
    expect(() => s.sign_evm_transaction(JSON.stringify(p), JSON.stringify(approval({ kind: 'password', password: PW })), BigInt(now))).toThrow();
    s.free();
  });
  it('摘要不符、密码错误、过期、链 ID 不符都拒绝签名', () => {
    const now = Math.floor(Date.now() / 1000);
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    const { p, approval } = plan(now, { planId: 'p-2' });
    const pw = { kind: 'password', password: PW };
    expect(() => s.sign_evm_transaction(JSON.stringify(p), JSON.stringify(approval(pw, { planDigest: '0x' + '00'.repeat(32) })), BigInt(now))).toThrow();
    expect(() => s.sign_evm_transaction(JSON.stringify(p), JSON.stringify(approval({ kind: 'password', password: 'nope nope' })), BigInt(now))).toThrow();
    expect(() => s.sign_evm_transaction(JSON.stringify(p), JSON.stringify(approval(pw)), BigInt(now + 601))).toThrow();
    expect(() => s.sign_evm_transaction(JSON.stringify(p), JSON.stringify(approval(pw, { chainId: 1 })), BigInt(now))).toThrow();
    // 未知字段拒绝（deny_unknown_fields）
    expect(() => s.sign_evm_transaction(JSON.stringify({ ...p, extra: 1 }), JSON.stringify(approval(pw)), BigInt(now))).toThrow();
    s.free();
  });
  it('WebAuthn 证明字段按 camelCase 解析；未登记认证器时拒绝 WebAuthn 证明', () => {
    const now = Math.floor(Date.now() / 1000);
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    const { p, approval } = plan(now, { planId: 'p-3' });
    const proof = { kind: 'webauthn', credentialId: 'AA', authenticatorData: 'AA', clientDataJSON: 'AA', signature: 'AA' };
    let msg = '';
    try {
      s.sign_evm_transaction(JSON.stringify(p), JSON.stringify(approval(proof)), BigInt(now));
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).not.toMatch(/^JSON/);
    expect(msg).toMatch(/SIGNER/);
    s.free();
  });
  it('personal_sign 可恢复出签名地址', () => {
    const now = Math.floor(Date.now() / 1000);
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    const payload = utf8ToHex('hello pq wallet');
    expect(assessPersonal(payload).text).toBe('hello pq wallet');
    const mp = { planId: 'm-1', revision: 1, chainId: 31337, accountIndex: 0, kind: 'personal', payload, expiresAt: now + 600, policyVersion: '1.0.0' };
    const digest = core.evm_message_plan_digest(JSON.stringify(mp));
    const sig = s.sign_evm_message(JSON.stringify(mp), JSON.stringify({ planId: 'm-1', planRevision: 1, planDigest: digest, chainId: 31337, maxFeeWei: '0', expiresAt: mp.expiresAt, proof: { kind: 'password', password: PW } }), BigInt(now));
    expect(core.evm_recover_message('personal', payload, sig)).toBe(ANVIL0);
    s.free();
  });
  it('seal/open 按标签域分离，并绑定记录（审计 L-4、L-5）', () => {
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    const sealed = s.seal('ai-api-key', '', 'sk-test', rnd(12));
    expect(sealed[0]).toBe(2); // v2 格式
    expect(s.open('ai-api-key', '', sealed)).toBe('sk-test');
    expect(s.last_open_legacy()).toBe(false);
    expect(() => s.open('conversation', '', sealed)).toThrow();
    const conv = s.seal('conversation', 'conv-a', '{"id":"conv-a"}', rnd(12));
    expect(s.open('conversation', 'conv-a', conv)).toBe('{"id":"conv-a"}');
    expect(() => s.open('conversation', 'conv-b', conv)).toThrow(); // 搬到另一条记录下解密失败
    const tampered = conv.slice();
    tampered[tampered.length - 1] ^= 1;
    expect(() => s.open('conversation', 'conv-a', tampered)).toThrow();
    s.free();
  });
  it('新用途单独限长，待广播交易和 AI 密钥不能跨计划或服务解密', () => {
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    try {
      const large = 'x'.repeat(512 * 1024 + 1);
      for (const label of ['btc-held', 'wallet-backup-v3']) {
        const sealed = s.seal(label, 'a', large, rnd(12));
        expect(s.open(label, 'a', sealed)).toBe(large);
        expect(() => s.open(label, 'b', sealed)).toThrow();
      }
      const key = s.seal('ai-api-key', 'service-a', 'fixture', rnd(12));
      expect(() => s.open('ai-api-key', 'service-b', key)).toThrow();
      expect(() => s.seal('ai-api-key', 'service-a', 'x'.repeat(8193), rnd(12))).toThrow();
      expect(() => s.seal('wallet-backup-v3', '', 'x'.repeat(4 * 1024 * 1024 + 1), rnd(12))).toThrow();
    } finally { s.free(); }
  });
  it('旧格式封装（v1：nonce ‖ 密文，元数据 MAC 派生的密钥）仍能读出，并标记需要重新封装', () => {
    // 固定向量：按旧格式用 Node crypto 独立算出（BIP-39 种子 → HKDF-SHA-256 salt "pqw/meta-mac/v1"、
    // info "pqw-meta-mac" ‖ "seal-key:ai-api-key" → AES-256-GCM，nonce 00..0b，AAD "ai-api-key"，明文 "sk-legacy"）
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    const legacy = Uint8Array.from(Buffer.from(LEGACY_SEALED_HEX, 'hex'));
    expect(s.open('ai-api-key', '', legacy)).toBe('sk-legacy');
    expect(s.last_open_legacy()).toBe(true);
    s.free();
  });
  it('备份认证码只取决于助记词与内容', () => {
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    const m = s.backup_mac(new TextEncoder().encode('body'));
    expect(m).toMatch(/^[0-9a-f]{64}$/);
    expect(s.backup_mac(new TextEncoder().encode('body'))).toBe(m);
    expect(s.backup_mac(new TextEncoder().encode('body2'))).not.toBe(m);
    const other = core.Session.unlock(core.vault_create(PW, rnd(60), ...KDF).vault, PW, new Uint8Array());
    expect(other.backup_mac(new TextEncoder().encode('body'))).not.toBe(m);
    other.free();
    s.free();
  });
  it('新密码少于 12 字节时核心拒绝创建、导入、改密（审计 M-1）', () => {
    expect(() => core.vault_create('short-pw-11', rnd(60), ...KDF)).toThrow('PASSWORD_TOO_SHORT');
    expect(() => core.vault_import(TEST_MNEMONIC, 'short-pw-11', rnd(28), ...KDF)).toThrow('PASSWORD_TOO_SHORT');
    expect(() => core.vault_change_password(vault, PW, 'short-pw-11', rnd(28), ...KDF)).toThrow('PASSWORD_TOO_SHORT');
  });
  it('全部抗量子套件在 WASM 中自检通过（默认与备用实现交叉核对）', () => {
    const list = JSON.parse(core.pq_suites());
    expect(list.length).toBe(20);
    const bare = (n: number) => Array.from(rnd(n)).map((b) => b.toString(16).padStart(2, '0')).join('');
    const hex = (n: number) => '0x' + bare(n);
    for (const i of list) {
      const r = JSON.parse(core.pq_self_test(i.suite, hex(32), hex(32)));
      expect(r.ok).toBe(true);
      expect(r.outputLen).toBe(i.outputLen);
      expect(r.checkedBy.length).toBe(i.family === 'FN-DSA' ? 1 : 2);
    }
    expect(() => core.pq_self_test('sig/ml-dsa-128/fips204/pure-hedged/v1', hex(32), hex(32))).toThrow();
    expect(() => core.pq_self_test(list[0].suite, bare(32), hex(32))).toThrow(); // 与其他接口一致：要求 0x 前缀
  }, 120_000);
  it('WASM 派生的公钥与原生构建钉住的固定向量一致（20 个套件，跨平台）', () => {
    // 固定向量只在 Rust 测试里维护一份：crates/crypto-pq/tests/derivation_kat.rs
    const src = readFileSync(new URL('../../../../crates/crypto-pq/tests/derivation_kat.rs', import.meta.url), 'utf8');
    const pinned = [...src.matchAll(/"((?:sig|kem)\/[^"]+)",\s*"([0-9a-f]{64})"/g)].map((m) => [m[1]!, m[2]!] as const);
    expect(pinned.length).toBe(20);
    const seed = '0x' + '5a'.repeat(32);
    for (const [suite, digest] of pinned) {
      const r = JSON.parse(core.pq_self_test(suite, seed, '0x' + '01'.repeat(32)));
      expect(createHash('sha3-256').update(Buffer.from(r.publicKey.slice(2), 'hex')).digest('hex'), suite).toBe(digest);
    }
  }, 120_000);
  it('ML-DSA 公钥长度符合 FIPS 204', () => {
    const s = core.Session.unlock(vault, PW, new Uint8Array());
    expect(s.pq_public_key('sig/ml-dsa-44/fips204/pure-hedged/v1', 0, false).length).toBe(1312);
    expect(s.pq_public_key('sig/ml-dsa-65/fips204/pure-hedged/v1', 0, true).length).toBe(1952);
    // 目录里每个签名套件都能生成凭证，长度与目录一致
    for (const i of JSON.parse(core.pq_suites())) {
      if (i.kind !== 'signature') continue;
      expect(s.pq_public_key(i.suite, 0, false).length).toBe(i.publicKeyLen);
    }
    s.free();
  });
  it('指纹稳定', () => {
    const f = core.digest_fingerprint('0x' + 'ab'.repeat(32));
    expect(f).toBe(core.digest_fingerprint('0x' + 'ab'.repeat(32)));
    expect(f.length).toBeGreaterThan(8);
  });
});

it('V3.1 checks new passwords against wallet policy but still migrates old weak JSON', () => {
  const weak = 'a'.repeat(12);
  for (const pw of [weak, 'Password1234!', 'abcdefghijkl', '🐋'.repeat(12), '123abc']) {
    expect(newPasswordProblem(pw)).not.toBeNull();
    expect(() => core.backup_convert([], TEST_MNEMONIC, pw, '', false, 'phrase', rnd(80))).toThrow(/PASSWORD/);
  }
  const v = core.vault_import(TEST_MNEMONIC, weak, rnd(28), ...KDF);
  const session = core.Session.unlock(v, weak, new Uint8Array());
  try {
    const encoded = Buffer.from(v).toString('base64');
    const payload = { format: 'pqw-backup', formatVersion: 2, vault: encoded, accounts: [{ index: 0, address: ANVIL0 }] };
    const sealed = session.seal('wallet-backup-v3', '', JSON.stringify(payload), rnd(12));
    const file = Buffer.from(JSON.stringify({ format: payload.format, formatVersion: 3, vault: encoded, sealed: Buffer.from(sealed).toString('base64') }));
    const next = '🐋海豚ab123'.repeat(32);
    expect(newPasswordProblem(next)).toBeNull();
    expect(() => core.backup_convert(file, weak, next, 'note ' + weak, false, 'encrypt', rnd(80))).toThrow(/HINT/);
    const raw = core.backup_convert(file, weak, next, '', false, 'encrypt', rnd(80));
    expect(() => core.backup_convert(raw, next, weak, '', false, 'wallet', rnd(40))).toThrow(/PASSWORD_WEAK/);
    expect(core.backup_convert(raw, next, PW, '', false, 'wallet', rnd(40)).length).toBeGreaterThan(0);
  } finally { session.free(); }
}, 30000);
