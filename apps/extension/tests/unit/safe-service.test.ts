import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as core from '../../wasm-pkg/bindings_wasm.js';
import { decodeContractSignature, encodeContractSignature, safeWebUrl } from '../../background/safe-service';

beforeAll(() => {
  core.initSync({ module: readFileSync(new URL('../../public/core.wasm', import.meta.url)) });
});

describe('Safe 交易服务：合约签名编码', () => {
  const owner = '0x' + '12'.repeat(20);
  const sig = ('0x' + 'ab'.repeat(65 + 2420)) as `0x${string}`;

  it('单个合约签名的编码与核心库一致，并能还原', () => {
    const mine = encodeContractSignature(owner, sig);
    expect(mine).toBe(core.safe_encode_signatures(JSON.stringify([{ owner, signature: sig }])).toLowerCase());
    expect(decodeContractSignature(mine)).toEqual({ owner, signature: sig });
  });

  it('拒绝 ECDSA 签名、截断与越界偏移', () => {
    const enc = encodeContractSignature(owner, sig);
    expect(decodeContractSignature(enc.slice(0, 200))).toBeNull();
    expect(decodeContractSignature('0x' + '11'.repeat(64) + '1b')).toBeNull();
    const badOff = enc.slice(0, 66) + 'f'.repeat(64) + enc.slice(130);
    expect(decodeContractSignature(badOff)).toBeNull();
    expect(decodeContractSignature('zz')).toBeNull();
  });

  it('Safe 网页链接', () => {
    expect(safeWebUrl(11155111, owner)).toBe(`https://app.safe.global/home?safe=sep:${owner}`);
    expect(safeWebUrl(31337, owner)).toBeNull();
  });
});
