// SPDX-License-Identifier: MIT
pragma solidity ^0.8.25;

// 验签合约自审：逐个部件与独立写的参考实现比对。
// 被测代码直接从锁定副本引用（contracts/vendor/zknox-ethdilithium/src，不复制、不修改）；
// 参考实现按 FIPS 204 的算法条文用最朴素的写法写在本文件和 ref.py 里，不借用被测代码的任何常数表。

import {Test} from "forge-std/Test.sol";
import {nttFwMontPackedFusedTb, nttInvMontPackedRawFusedTb, _tablesMont} from "zknox/ZKNOX_NTT_dilithium_mont.sol";
import {
    useHintPacked,
    unpackZPacked,
    _parseHintBytes,
    _matvecRowPacked
} from "zknox/ZKNOX_dilithium_core_packed.sol";
import {shake256Any, sampleInBallFast} from "zknox/ZKNOX_shake_fast.sol";

uint256 constant Q = 8380417;
uint256 constant L64 = 0xffffffffffffffff;

/// 批量入口（输入不是 800 字节）固定返回 136 个 0xff；置换入口（800 字节）转给真正的辅助合约。
/// 用来把 SampleInBall 逼进“第一个块用完”的后备路径。
contract MockHelper {
    address internal immutable REAL;

    constructor(address r) {
        REAL = r;
    }

    fallback(bytes calldata d) external returns (bytes memory out) {
        if (d.length == 800) {
            (bool ok, bytes memory r) = REAL.staticcall(d);
            require(ok, "real");
            return r;
        }
        out = new bytes(136);
        for (uint256 i = 0; i < 136; i++) {
            out[i] = 0xff;
        }
    }
}

contract VerifierPartsTest is Test {
    address internal helper;

    function setUp() public {
        bytes memory runtime =
            vm.parseBytes(string.concat("0x", vm.readFile("../vendor/zknox-ethdilithium/artifact/f1600_170.hex")));
        bytes memory init = abi.encodePacked(hex"61", uint16(runtime.length), hex"8061000b5f395ff3", runtime);
        address h;
        assembly {
            h := create(0, add(init, 32), mload(init))
        }
        require(h != address(0), "helper");
        require(h.codehash == 0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b, "codehash");
        helper = h;
    }

    // ------------------------------------------------------------------
    // 参考实现
    // ------------------------------------------------------------------

    function _rnd(bytes32 tag, uint256 i) internal pure returns (uint256) {
        return uint256(keccak256(abi.encode(tag, i)));
    }

    function _pow(uint256 b, uint256 e) internal pure returns (uint256 r) {
        r = 1;
        while (e != 0) {
            if (e & 1 == 1) r = mulmod(r, b, Q);
            b = mulmod(b, b, Q);
            e >>= 1;
        }
    }

    /// FIPS 204 §7.5：zetas[k] = 1753^BitRev8(k) mod q
    function _zetas() internal pure returns (uint256[] memory z) {
        z = new uint256[](256);
        for (uint256 k = 0; k < 256; k++) {
            uint256 r;
            for (uint256 b = 0; b < 8; b++) {
                if ((k >> b) & 1 == 1) r |= 1 << (7 - b);
            }
            z[k] = _pow(1753, r);
        }
    }

    /// FIPS 204 算法 41
    function _refNtt(uint256[] memory w, uint256[] memory z) internal pure {
        unchecked {
            uint256 m;
            for (uint256 len = 128; len >= 1; len >>= 1) {
                for (uint256 start = 0; start < 256; start += 2 * len) {
                    m++;
                    uint256 zeta = z[m];
                    for (uint256 j = start; j < start + len; j++) {
                        uint256 t = mulmod(zeta, w[j + len], Q);
                        w[j + len] = addmod(w[j], Q - t, Q);
                        w[j] = addmod(w[j], t, Q);
                    }
                }
            }
        }
    }

    /// FIPS 204 算法 42
    function _refInv(uint256[] memory w, uint256[] memory z) internal pure {
        unchecked {
            uint256 m = 256;
            for (uint256 len = 1; len < 256; len <<= 1) {
                for (uint256 start = 0; start < 256; start += 2 * len) {
                    m--;
                    uint256 zeta = Q - z[m];
                    for (uint256 j = start; j < start + len; j++) {
                        uint256 t = w[j];
                        w[j] = addmod(t, w[j + len], Q);
                        w[j + len] = mulmod(addmod(t, Q - w[j + len], Q), zeta, Q);
                    }
                }
            }
            for (uint256 j = 0; j < 256; j++) {
                w[j] = mulmod(w[j], 8347681, Q);
            }
        }
    }

    function _pack(uint256[] memory a) internal pure returns (uint256[] memory p) {
        p = new uint256[](64);
        for (uint256 i = 0; i < 256; i++) {
            p[i >> 2] |= a[i] << (64 * (i & 3));
        }
    }

    function _lane(uint256[] memory p, uint256 i) internal pure returns (uint256) {
        return (p[i >> 2] >> (64 * (i & 3))) & L64;
    }

    // ------------------------------------------------------------------
    // NTT
    // ------------------------------------------------------------------

    function _fwCase(uint256[] memory a, uint256[] memory z, uint256 tb) internal pure {
        uint256[] memory p = _pack(a);
        nttFwMontPackedFusedTb(p, tb);
        _refNtt(a, z);
        for (uint256 i = 0; i < 256; i++) {
            uint256 v = _lane(p, i);
            require(v < 17 * Q, "fw lane bound");
            require(v % Q == a[i], "fw value");
        }
    }

    function fwBatch(uint256 kind, uint256 from, uint256 to) external pure {
        uint256[] memory z = _zetas();
        (uint256 tb,) = _tablesMont();
        for (uint256 c = from; c < to; c++) {
            uint256[] memory a = new uint256[](256);
            if (kind == 0) {
                a[c] = 1; // 基向量
            } else if (kind == 1) {
                a[c] = Q - 1;
            } else if (kind == 2) {
                for (uint256 i = 0; i < 256; i++) {
                    a[i] = _rnd("fw", c * 256 + i) % Q;
                }
            } else {
                // 极值组合：全 q−1、全 0、交替
                for (uint256 i = 0; i < 256; i++) {
                    a[i] = c == 0 ? Q - 1 : c == 1 ? 0 : ((i >> (c - 2)) & 1 == 1 ? Q - 1 : (c & 1 == 1 ? 1 : 0));
                }
            }
            _fwCase(a, z, tb);
        }
    }

    function test_ntt_forward_matches_fips204() public view {
        for (uint256 s = 0; s < 256; s += 32) {
            this.fwBatch(0, s, s + 32);
            this.fwBatch(1, s, s + 32);
        }
        for (uint256 s = 0; s < 96; s += 32) {
            this.fwBatch(2, s, s + 32);
        }
        this.fwBatch(3, 0, 10);
    }

    function _invCase(uint256[] memory raw, uint256[] memory z, uint256 ti) internal pure {
        uint256[] memory p = _pack(raw);
        nttInvMontPackedRawFusedTb(p, ti);
        for (uint256 i = 0; i < 256; i++) {
            raw[i] %= Q;
        }
        _refInv(raw, z);
        for (uint256 i = 0; i < 256; i++) {
            require(_lane(p, i) == raw[i], "inv value (canonical)");
        }
    }

    function invBatch(uint256 kind, uint256 from, uint256 to) external pure {
        uint256[] memory z = _zetas();
        (, uint256 ti) = _tablesMont();
        uint256 bound = Q << 30; // 合约注释声明的输入上界
        for (uint256 c = from; c < to; c++) {
            uint256[] memory a = new uint256[](256);
            if (kind == 0) {
                a[c] = 1;
            } else if (kind == 1) {
                a[c] = bound - 1;
            } else if (kind == 2) {
                for (uint256 i = 0; i < 256; i++) {
                    a[i] = _rnd("inv", c * 256 + i) % bound;
                }
            } else {
                for (uint256 i = 0; i < 256; i++) {
                    a[i] = c == 0
                        ? bound - 1
                        : c == 1 ? 0 : ((i >> (c - 2)) & 1 == 1 ? bound - 1 : (c & 1 == 1 ? Q - 1 : 0));
                }
            }
            _invCase(a, z, ti);
        }
    }

    function test_ntt_inverse_matches_fips204_on_raw_lanes() public view {
        for (uint256 s = 0; s < 256; s += 32) {
            this.invBatch(0, s, s + 32);
            this.invBatch(1, s, s + 32);
        }
        for (uint256 s = 0; s < 96; s += 32) {
            this.invBatch(2, s, s + 32);
        }
        this.invBatch(3, 0, 10);
    }

    // ------------------------------------------------------------------
    // A·z − c·t1（未约减的通道值）
    // ------------------------------------------------------------------

    function matvecCase(uint256 kind, uint256 seed) external pure {
        uint256[][] memory aRow = new uint256[][](4);
        uint256[][] memory zHat = new uint256[][](4);
        uint256[][] memory av = new uint256[][](4);
        uint256[][] memory zv = new uint256[][](4);
        uint256[] memory cv = new uint256[](256);
        uint256[] memory tv = new uint256[](256);
        uint256 zmax = 17 * Q - 1;
        for (uint256 j = 0; j < 4; j++) {
            av[j] = new uint256[](256);
            zv[j] = new uint256[](256);
            aRow[j] = new uint256[](32);
            for (uint256 n = 0; n < 256; n++) {
                uint256 r = _rnd(bytes32(seed), j * 1024 + n);
                av[j][n] = kind == 1 ? Q - 1 : kind == 2 ? 0 : r % Q;
                zv[j][n] = kind == 1 ? zmax : kind == 2 ? 0 : (r >> 64) % (zmax + 1);
                aRow[j][n >> 3] |= av[j][n] << (32 * (n & 7));
            }
            zHat[j] = _pack(zv[j]);
        }
        uint256[] memory t1 = new uint256[](32);
        for (uint256 n = 0; n < 256; n++) {
            uint256 r = _rnd(bytes32(seed), 5000 + n);
            cv[n] = kind == 1 ? 0 : kind == 2 ? zmax : r % (zmax + 1);
            tv[n] = kind == 1 ? 0 : kind == 2 ? Q - 1 : (r >> 64) % Q;
            t1[n >> 3] |= tv[n] << (32 * (n & 7));
        }
        uint256[] memory acc = _matvecRowPacked(aRow, zHat, _pack(cv), t1);
        for (uint256 n = 0; n < 256; n++) {
            uint256 want = (Q << 28) + av[0][n] * zv[0][n] + av[1][n] * zv[1][n] + av[2][n] * zv[2][n]
                + av[3][n] * zv[3][n] - cv[n] * tv[n];
            require(_lane(acc, n) == want, "matvec lane");
            require(want < (Q << 30), "matvec bound");
        }
    }

    function test_matvec_lanes_exact_and_within_bound() public view {
        this.matvecCase(1, 0); // 最大
        this.matvecCase(2, 0); // 最小（不借位）
        for (uint256 s = 1; s <= 24; s++) {
            this.matvecCase(0, s);
        }
    }

    // ------------------------------------------------------------------
    // UseHint + w1Encode：r ∈ [0, q)、h ∈ {0, 1} 全部取值
    // ------------------------------------------------------------------

    /// FIPS 204 算法 36（Decompose）与算法 40（UseHint），γ2 = (q−1)/88
    function _refUseHint(uint256 r, uint256 h) internal pure returns (uint256) {
        int256 g2x2 = 190464;
        int256 rp = int256(r % Q);
        int256 r0 = rp % g2x2;
        if (r0 > g2x2 / 2) r0 -= g2x2; // mod±：(−γ2, γ2]
        int256 r1;
        if (rp - r0 == int256(Q) - 1) {
            r1 = 0;
            r0 = r0 - 1;
        } else {
            r1 = (rp - r0) / g2x2;
        }
        if (h == 0) return uint256(r1);
        if (r0 > 0) return uint256((r1 + 1) % 44);
        return uint256((r1 + 43) % 44);
    }

    function _get6(bytes memory o, uint256 n) internal pure returns (uint256) {
        uint256 bit = 6 * n;
        uint256 v = uint8(o[bit >> 3]);
        if ((bit >> 3) + 1 < o.length) v |= uint256(uint8(o[(bit >> 3) + 1])) << 8;
        return (v >> (bit & 7)) & 63;
    }

    function hintChunk(uint256 from, uint256 chunks) external pure {
        uint256[4] memory m0;
        uint256[4] memory m1 = [type(uint256).max, type(uint256).max, type(uint256).max, type(uint256).max];
        uint256[][] memory w = new uint256[][](4);
        for (uint256 i = 0; i < 4; i++) {
            w[i] = new uint256[](64);
        }
        unchecked {
            for (uint256 c = 0; c < chunks; c++) {
                uint256 base = from + c * 1024;
                for (uint256 n = 0; n < 1024; n += 4) {
                    uint256 word;
                    for (uint256 l = 0; l < 4; l++) {
                        uint256 r = base + n + l;
                        if (r >= Q) r = 0;
                        word |= r << (64 * l);
                    }
                    w[n >> 8][(n & 255) >> 2] = word;
                }
                bytes memory o0 = useHintPacked(m0, w);
                bytes memory o1 = useHintPacked(m1, w);
                require(o0.length == 768 && o1.length == 768, "w1 length");
                for (uint256 n = 0; n < 1024; n++) {
                    uint256 r = base + n;
                    if (r >= Q) r = 0;
                    require(_get6(o0, n) == _refUseHint(r, 0), "usehint h=0");
                    require(_get6(o1, n) == _refUseHint(r, 1), "usehint h=1");
                }
            }
        }
    }

    function test_usehint_exhaustive_all_r_both_hints() public view {
        uint256 step = 64 * 1024;
        for (uint256 from = 0; from < Q; from += step) {
            this.hintChunk(from, 64);
        }
    }

    function hintMixed(uint256 seed) external pure {
        uint256[4] memory m;
        uint256[][] memory w = new uint256[][](4);
        uint256[] memory rs = new uint256[](1024);
        for (uint256 i = 0; i < 4; i++) {
            m[i] = _rnd(bytes32(seed), 9000 + i);
            if (seed % 3 == 0) m[i] &= _rnd(bytes32(seed), 9100 + i) & _rnd(bytes32(seed), 9200 + i); // 稀疏
            uint256[] memory a = new uint256[](256);
            for (uint256 n = 0; n < 256; n++) {
                a[n] = _rnd(bytes32(seed), i * 256 + n) % Q;
                rs[i * 256 + n] = a[n];
            }
            w[i] = _pack(a);
        }
        bytes memory o = useHintPacked(m, w);
        for (uint256 n = 0; n < 1024; n++) {
            uint256 h = (m[n >> 8] >> (n & 255)) & 1;
            require(_get6(o, n) == _refUseHint(rs[n], h), "usehint mixed");
        }
    }

    function test_usehint_each_coefficient_uses_its_own_hint_bit() public view {
        for (uint256 s = 0; s < 48; s++) {
            this.hintMixed(s);
        }
    }

    // ------------------------------------------------------------------
    // z 解码与范数检查
    // ------------------------------------------------------------------

    function _setField(bytes memory zb, uint256 idx, uint256 f) internal pure {
        for (uint256 b = 0; b < 18; b++) {
            uint256 bit = idx * 18 + b;
            uint8 mask = uint8(1 << (bit & 7));
            if ((f >> b) & 1 == 1) zb[bit >> 3] = bytes1(uint8(zb[bit >> 3]) | mask);
            else zb[bit >> 3] = bytes1(uint8(zb[bit >> 3]) & ~mask);
        }
    }

    function _validZ(uint256 seed) internal pure returns (bytes memory zb, uint256[] memory fs) {
        zb = new bytes(2304);
        fs = new uint256[](1024);
        for (uint256 i = 0; i < 1024; i++) {
            fs[i] = 79 + _rnd(bytes32(seed), i) % (262065 - 79 + 1);
            _setField(zb, i, fs[i]);
        }
    }

    function zValid(uint256 seed) external pure {
        (bytes memory zb, uint256[] memory fs) = _validZ(seed);
        (uint256[][] memory zp, bool ok) = unpackZPacked(zb);
        require(ok, "valid z rejected");
        for (uint256 i = 0; i < 1024; i++) {
            require(_lane(zp[i >> 8], i & 255) == (Q + 131072 - fs[i]) % Q, "z value");
        }
    }

    function zBoundary(uint256 seed, uint256 from, uint256 to) external pure {
        (bytes memory zb, uint256[] memory fs) = _validZ(seed);
        uint24[8] memory edge = [uint24(0), 1, 78, 79, 131072, 262065, 262066, 262143];
        for (uint256 i = from; i < to; i++) {
            for (uint256 e = 0; e < 8; e++) {
                _setField(zb, i, edge[e]);
                (uint256[][] memory zp, bool ok) = unpackZPacked(zb);
                bool want = edge[e] >= 79 && edge[e] <= 262065; // ‖z‖∞ < γ1 − β
                require(ok == want, "z norm boundary");
                if (ok) require(_lane(zp[i >> 8], i & 255) == (Q + 131072 - edge[e]) % Q, "z edge value");
            }
            _setField(zb, i, fs[i]);
        }
    }

    function test_z_decode_and_strict_norm_at_every_position() public view {
        for (uint256 s = 0; s < 8; s++) {
            this.zValid(s);
        }
        for (uint256 i = 0; i < 1024; i += 16) {
            this.zBoundary(100, i, i + 16);
        }
    }

    // ------------------------------------------------------------------
    // 提示解码（FIPS 204 算法 21）
    // ------------------------------------------------------------------

    function _refHint(bytes memory y) internal pure returns (bool ok, uint256[4] memory masks) {
        if (y.length != 84) return (false, masks);
        uint256 index;
        for (uint256 i = 0; i < 4; i++) {
            uint256 lim = uint8(y[80 + i]);
            if (lim < index || lim > 80) return (false, masks);
            uint256 first = index;
            while (index < lim) {
                if (index > first && uint8(y[index - 1]) >= uint8(y[index])) return (false, masks);
                masks[i] |= 1 << uint8(y[index]);
                index++;
            }
        }
        for (uint256 i = index; i < 80; i++) {
            if (y[i] != 0) return (false, masks);
        }
        ok = true;
    }

    function _validHint(uint256 seed) internal pure returns (bytes memory y) {
        y = new bytes(84);
        uint256 idx;
        for (uint256 i = 0; i < 4; i++) {
            uint256 want = seed % 7 == 0 ? 20 : _rnd(bytes32(seed), i) % 30;
            uint256 prev = type(uint256).max;
            for (uint256 c = 0; c < want && idx < 80; c++) {
                uint256 gap = _rnd(bytes32(seed), 100 + idx) % (seed % 7 == 0 ? 12 : 9);
                uint256 v = prev == type(uint256).max ? gap : prev + 1 + gap;
                if (v > 255) break;
                y[idx++] = bytes1(uint8(v));
                prev = v;
            }
            y[80 + i] = bytes1(uint8(idx));
        }
    }

    function _cmpHint(bytes memory y) internal pure returns (bool) {
        (bool ok, uint256 count, uint256[4] memory masks) = _parseHintBytes(y);
        (bool rok, uint256[4] memory rmasks) = _refHint(y);
        require(ok == rok, "hint validity");
        if (ok) {
            require(count == uint8(y[83]) && count <= 80, "hint count");
            for (uint256 i = 0; i < 4; i++) {
                require(masks[i] == rmasks[i], "hint mask");
            }
        }
        return ok;
    }

    function hintBatch(uint256 from, uint256 to) external pure returns (uint256 accepted, uint256 rejected) {
        uint8[8] memory vals = [0, 1, 79, 80, 81, 255, 40, 2];
        for (uint256 s = from; s < to; s++) {
            bytes memory y = _validHint(s);
            require(_cmpHint(y), "valid hint rejected");
            accepted++;
            // 单字节改动：每个位置、几个有代表性的值
            for (uint256 k = 0; k < 24; k++) {
                bytes memory t = bytes.concat(y);
                uint256 pos = k < 4 ? 80 + k : _rnd(bytes32(s), 300 + k) % 84;
                uint256 r = _rnd(bytes32(s), 400 + k);
                t[pos] = bytes1(k % 3 == 0 ? vals[r % 8] : uint8(r));
                if (_cmpHint(t)) accepted++;
                else rejected++;
            }
            // 相邻两个下标对调、重复下标
            if (uint8(y[80]) >= 2) {
                bytes memory t2 = bytes.concat(y);
                (t2[0], t2[1]) = (t2[1], t2[0]);
                require(!_cmpHint(t2), "swapped indices accepted");
                t2[1] = t2[0];
                require(!_cmpHint(t2), "duplicate index accepted");
                rejected += 2;
            }
            // 全随机（小值居多）
            bytes memory rb = new bytes(84);
            for (uint256 i = 0; i < 84; i++) {
                rb[i] = bytes1(uint8(_rnd(bytes32(s), 500 + i) % (i >= 80 ? 90 : 4)));
            }
            if (_cmpHint(rb)) accepted++;
            else rejected++;
        }
    }

    function test_hint_decoding_matches_fips204() public {
        uint256 acc;
        uint256 rej;
        for (uint256 s = 0; s < 2000; s += 100) {
            (uint256 a, uint256 r) = this.hintBatch(s, s + 100);
            acc += a;
            rej += r;
        }
        emit log_named_uint("accepted", acc);
        emit log_named_uint("rejected", rej);
        assertGt(acc, 2000);
        assertGt(rej, 2000);
        // 长度不是 84
        (bool ok,,) = _parseHintBytes(new bytes(83));
        assertFalse(ok);
        (ok,,) = _parseHintBytes(new bytes(85));
        assertFalse(ok);
        // 权重恰好 80（上限）
        bytes memory y = new bytes(84);
        for (uint256 i = 0; i < 80; i++) {
            y[i] = bytes1(uint8(i % 20));
        }
        y[80] = bytes1(uint8(20));
        y[81] = bytes1(uint8(40));
        y[82] = bytes1(uint8(60));
        y[83] = bytes1(uint8(80));
        assertTrue(_cmpHint(y));
    }

    // ------------------------------------------------------------------
    // SHAKE256（Keccak 辅助合约是一段没有源码的字节码，只能黑盒比对）
    // ------------------------------------------------------------------

    function _py(string memory a, string memory b, string memory c) internal returns (bytes memory) {
        string[] memory cmd = new string[](bytes(c).length == 0 ? 4 : 5);
        cmd[0] = "python3";
        cmd[1] = "ref.py";
        cmd[2] = a;
        cmd[3] = b;
        if (bytes(c).length != 0) cmd[4] = c;
        return vm.ffi(cmd);
    }

    function shakeOnce(bytes memory input, uint256 outLen) external view returns (bytes memory) {
        return shake256Any(input, outLen, helper);
    }

    function _shakeCase(uint256 len, uint256 outLen) internal {
        bytes memory input = new bytes(len);
        for (uint256 i = 0; i < len; i += 32) {
            uint256 r = _rnd("shake", len * 4096 + i);
            for (uint256 b = 0; b < 32 && i + b < len; b++) {
                input[i + b] = bytes1(uint8(r >> (8 * b)));
            }
        }
        bytes memory got = this.shakeOnce(input, outLen);
        bytes memory want = _py("shake", vm.toString(input), vm.toString(outLen));
        if (len == 0) want = _py("shake", "0x", vm.toString(outLen));
        assertEq(got, want, "shake256");
    }

    function test_shake256_matches_hashlib_over_input_lengths() public {
        uint16[4] memory outs = [uint16(32), 64, 136, 1];
        // 0..300 每个长度（跨过 136、272 两个块边界）
        for (uint256 len = 0; len <= 300; len++) {
            _shakeCase(len, outs[len % 4]);
        }
        // 验签实际用到的长度与更多块边界；800 是辅助合约的“原始置换”入口，必须走逐块路径
        uint16[22] memory lens =
            [uint16(32), 98, 135, 136, 137, 271, 272, 273, 407, 408, 409, 543, 544, 799, 800, 801, 832, 833, 951, 952, 1088, 1500];
        for (uint256 i = 0; i < lens.length; i++) {
            _shakeCase(lens[i], 32);
            _shakeCase(lens[i], 64);
            _shakeCase(lens[i], 136);
            _shakeCase(lens[i], 137); // 逐块路径
            _shakeCase(lens[i], 300);
        }
    }

    // ------------------------------------------------------------------
    // SampleInBall
    // ------------------------------------------------------------------

    function ball(bytes memory ct, address h) external view returns (uint256[] memory) {
        return sampleInBallFast(ct, h);
    }

    function _ballCase(bytes32 ct, address h, string memory mode) internal {
        uint256[] memory c = this.ball(abi.encodePacked(ct), h);
        bytes memory want = _py(mode, vm.toString(ct), "");
        assertEq(want.length, 256);
        uint256 nz;
        for (uint256 i = 0; i < 256; i++) {
            uint256 e = uint8(want[i]);
            uint256 v = _lane(c, i);
            assertEq(v, e == 0 ? 0 : e == 1 ? 1 : Q - 1, "sampleInBall");
            if (v != 0) nz++;
        }
        assertEq(nz, 39);
    }

    function test_sample_in_ball_matches_fips204() public {
        for (uint256 s = 0; s < 200; s++) {
            _ballCase(keccak256(abi.encode("ball", s)), helper, "ball");
        }
    }

    /// 后备路径（第一个 136 字节块不够用）在真实签名里概率可以忽略，这里用假辅助合约把它逼出来。
    function test_sample_in_ball_fallback_path() public {
        address mock = address(new MockHelper(helper));
        for (uint256 s = 0; s < 24; s++) {
            _ballCase(keccak256(abi.encode("fallback", s)), mock, "ballfb");
        }
    }
}
