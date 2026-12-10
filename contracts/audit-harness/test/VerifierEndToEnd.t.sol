// SPDX-License-Identifier: MIT
pragma solidity ^0.8.25;

// 验签合约自审：对“实际部署的那份字节码”（锁定产物 artifact/ZKNOX_dilithium.json + Keccak 辅助合约）做端到端测试。
//   ① NIST ACVP ML-DSA-44 sigVer 向量（external / pure，带上下文，走四参数入口）；
//   ② 钱包同一套实现签出的大量签名都要通过；
//   ③ 系统性的畸形签名，逐个与钱包的参考实现（RustCrypto ml-dsa，经 pq-ffi）比对判定；
//   ④ 畸形公钥块。

import {Test} from "forge-std/Test.sol";

interface IVerifier {
    function verify(bytes calldata pk, bytes32 m, bytes calldata sig) external view returns (bytes4);
    function verify(bytes memory pk, bytes memory m, bytes memory sig, bytes memory ctx) external view returns (bool);
    function setKey(bytes memory blob) external returns (bytes memory);
}

contract VerifierEndToEndTest is Test {
    string internal constant FFI = "../../target/release/pq-ffi";
    string internal constant ACVP = "../../tests/vectors/acvp/ml-dsa/ML-DSA-sigVer-FIPS204.json";
    bytes4 internal constant OK = 0x024ad318; // ISigVerifier.verify.selector
    IVerifier internal verifier;

    function setUp() public {
        bytes memory runtime =
            vm.parseBytes(string.concat("0x", vm.readFile("../vendor/zknox-ethdilithium/artifact/f1600_170.hex")));
        bytes memory init = abi.encodePacked(hex"61", uint16(runtime.length), hex"8061000b5f395ff3", runtime);
        address helper;
        assembly {
            helper := create(0, add(init, 32), mload(init))
        }
        require(helper != address(0), "helper");
        string memory art = vm.readFile("../vendor/zknox-ethdilithium/artifact/ZKNOX_dilithium.json");
        bytes memory vcode = abi.encodePacked(vm.parseJsonBytes(art, ".bytecode.object"), abi.encode(helper));
        address v;
        assembly {
            v := create(0, add(vcode, 32), mload(vcode))
        }
        require(v != address(0), "verifier");
        verifier = IVerifier(v);
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    function _ffi(string memory a, string memory b, string memory c, string memory d) internal returns (bytes memory) {
        uint256 n = bytes(d).length != 0 ? 5 : bytes(c).length != 0 ? 4 : 3;
        string[] memory cmd = new string[](n);
        cmd[0] = FFI;
        cmd[1] = a;
        cmd[2] = b;
        if (n > 3) cmd[3] = c;
        if (n > 4) cmd[4] = d;
        return vm.ffi(cmd);
    }

    struct Key {
        bytes32 seed;
        bytes pk;
        bytes blob;
        bytes ptr;
    }

    function _key(uint256 i) internal returns (Key memory k) {
        k.seed = keccak256(abi.encode("verifier-audit", i));
        (k.pk, k.blob) = abi.decode(_ffi("keys", vm.toString(k.seed), "", ""), (bytes, bytes));
        k.ptr = verifier.setKey(k.blob);
    }

    function _sign(bytes32 seed, bytes32 h) internal returns (bytes memory) {
        return abi.decode(_ffi("sign", vm.toString(seed), vm.toString(h), ""), (bytes));
    }

    function _rust(bytes memory pk, bytes32 h, bytes memory sig) internal returns (bool) {
        return abi.decode(_ffi("verify", vm.toString(pk), vm.toString(h), vm.toString(sig)), (bool));
    }

    function _chain(bytes memory ptr, bytes32 h, bytes memory sig) internal view returns (bool) {
        return verifier.verify(ptr, h, sig) == OK;
    }

    uint256 internal compared;
    uint256 internal bothAccepted;

    function _same(Key memory k, bytes32 h, bytes memory sig, string memory what) internal {
        bool c = _chain(k.ptr, h, sig);
        bool r = _rust(k.pk, h, sig);
        assertEq(c, r, what);
        compared++;
        if (c) bothAccepted++;
    }

    /// 把 z 的第 i 个系数（18 位）改成编码值 e（z = γ1 − e）
    function _setZ(bytes memory sig, uint256 i, uint256 e) internal pure returns (bytes memory out) {
        out = bytes.concat(sig);
        for (uint256 b = 0; b < 18; b++) {
            uint256 bit = 32 * 8 + i * 18 + b;
            uint8 mask = uint8(1 << (bit & 7));
            if ((e >> b) & 1 == 1) out[bit >> 3] = bytes1(uint8(out[bit >> 3]) | mask);
            else out[bit >> 3] = bytes1(uint8(out[bit >> 3]) & ~mask);
        }
    }

    function _hex(string memory s) internal pure returns (bytes memory) {
        return vm.parseBytes(string.concat("0x", s));
    }

    // ------------------------------------------------------------------
    // ① NIST ACVP 向量
    // ------------------------------------------------------------------

    function test_nist_acvp_sigver_vectors_ml_dsa_44() public {
        if (!vm.exists(ACVP)) {
            emit log("ACVP vectors not present (run the vector fetch script); skipped");
            vm.skip(true);
        }
        string memory json = vm.readFile(ACVP);
        assertEq(vm.parseJsonString(json, ".testGroups[0].parameterSet"), "ML-DSA-44");
        assertEq(vm.parseJsonString(json, ".testGroups[0].signatureInterface"), "external");
        assertEq(vm.parseJsonString(json, ".testGroups[0].preHash"), "pure");
        uint256 pass;
        uint256 fail;
        for (uint256 i = 0; i < 15; i++) {
            string memory t = string.concat(".testGroups[0].tests[", vm.toString(i), "]");
            bytes memory pk = _hex(vm.parseJsonString(json, string.concat(t, ".pk")));
            bytes memory blob = abi.decode(_ffi("blob", vm.toString(pk), "", ""), (bytes));
            bytes memory ptr = verifier.setKey(blob);
            bool expected = vm.parseJsonBool(json, string.concat(t, ".testPassed"));
            bool got;
            try verifier.verify(
                ptr,
                _hex(vm.parseJsonString(json, string.concat(t, ".message"))),
                _hex(vm.parseJsonString(json, string.concat(t, ".signature"))),
                _hex(vm.parseJsonString(json, string.concat(t, ".context")))
            ) returns (bool ok) {
                got = ok;
            } catch {
                got = false;
            }
            assertEq(got, expected, vm.parseJsonString(json, string.concat(t, ".reason")));
            if (expected) pass++;
            else fail++;
        }
        assertEq(pass, 3);
        assertEq(fail, 12);
    }

    // ------------------------------------------------------------------
    // ② 有效签名不能被拒绝（锁死方向）
    // ------------------------------------------------------------------

    function test_honest_signatures_always_accepted() public {
        bytes32[6] memory fixedMsgs = [
            bytes32(0),
            bytes32(type(uint256).max),
            bytes32(uint256(1)),
            bytes32(uint256(1) << 255),
            keccak256("a"),
            keccak256("b")
        ];
        uint256 n;
        Key memory prev;
        for (uint256 i = 0; i < 24; i++) {
            Key memory k = _key(i);
            for (uint256 j = 0; j < 8; j++) {
                bytes32 h = j < 6 ? fixedMsgs[j] : keccak256(abi.encode(i, j));
                bytes memory sig = _sign(k.seed, h);
                assertTrue(_chain(k.ptr, h, sig), "honest signature rejected");
                n++;
                if (j == 0 && i > 0) {
                    assertFalse(_chain(prev.ptr, h, sig), "accepted under another key");
                    assertFalse(_chain(k.ptr, bytes32(uint256(h) ^ 1), sig), "accepted for another message");
                }
            }
            prev = k;
        }
        assertEq(n, 192);
    }

    // ------------------------------------------------------------------
    // ③ 畸形签名：链上判定与参考实现一致
    // ------------------------------------------------------------------

    function test_malformed_signatures_agree_with_reference() public {
        for (uint256 kI = 0; kI < 2; kI++) {
            Key memory k = _key(100 + kI);
            bytes32 h = keccak256(abi.encode("malformed", kI));
            bytes memory sig = _sign(k.seed, h);
            _same(k, h, sig, "identity");
            assertEq(bothAccepted, kI + 1);

            // c̃：32 字节里每个字节翻一位
            for (uint256 b = 0; b < 32; b++) {
                bytes memory t = bytes.concat(sig);
                t[b] = bytes1(uint8(t[b]) ^ uint8(1 << (b % 8)));
                _same(k, h, t, "c~ bit flip");
            }
            // z：边界编码值，分布在四个多项式和四个通道位置上
            uint24[6] memory edges = [uint24(0), 78, 79, 262065, 262066, 262143];
            for (uint256 p = 0; p < 20; p++) {
                uint256 idx = (p * 53 + (p % 4)) % 1024;
                for (uint256 e = 0; e < 6; e++) {
                    _same(k, h, _setZ(sig, idx, edges[e]), "z boundary");
                }
            }
            // z：随机单字节改动
            for (uint256 r = 0; r < 48; r++) {
                bytes memory t = bytes.concat(sig);
                uint256 pos = 32 + uint256(keccak256(abi.encode("z", kI, r))) % 2304;
                t[pos] = bytes1(uint8(t[pos]) ^ uint8(1 + (r % 255)));
                _same(k, h, t, "z byte");
            }
            // 提示区
            uint256 hb = 2336;
            uint256 total = uint8(sig[hb + 83]);
            for (uint256 c = 0; c < 4; c++) {
                bytes memory t = bytes.concat(sig);
                t[hb + 80 + c] = bytes1(uint8(t[hb + 80 + c]) + 1); // 计数加一
                _same(k, h, t, "hint count +1");
                t = bytes.concat(sig);
                if (uint8(t[hb + 80 + c]) > 0) {
                    t[hb + 80 + c] = bytes1(uint8(t[hb + 80 + c]) - 1); // 计数减一
                    _same(k, h, t, "hint count -1");
                }
                t = bytes.concat(sig);
                t[hb + 80 + c] = bytes1(uint8(81)); // 超过 ω
                _same(k, h, t, "hint count > omega");
                t = bytes.concat(sig);
                t[hb + 80 + c] = bytes1(uint8(255));
                _same(k, h, t, "hint count 255");
            }
            for (uint256 j = 0; j + 1 < total && j < 40; j += 3) {
                bytes memory t = bytes.concat(sig);
                (t[hb + j], t[hb + j + 1]) = (t[hb + j + 1], t[hb + j]); // 对调相邻下标
                _same(k, h, t, "hint swap");
                t = bytes.concat(sig);
                t[hb + j + 1] = t[hb + j]; // 重复下标
                _same(k, h, t, "hint duplicate");
                t = bytes.concat(sig);
                t[hb + j] = bytes1(uint8(t[hb + j]) ^ 0x80); // 换一个系数位置
                _same(k, h, t, "hint moved");
            }
            for (uint256 j = total; j < 80; j += 2) {
                bytes memory t = bytes.concat(sig);
                t[hb + j] = bytes1(uint8(1 + j)); // 填充区非 0
                _same(k, h, t, "hint padding");
            }
            {
                // 去掉最后一个提示（编码合法，内容不同）
                bytes memory t = bytes.concat(sig);
                if (total > 0 && uint8(t[hb + 83]) > uint8(t[hb + 82])) {
                    t[hb + total - 1] = 0;
                    t[hb + 83] = bytes1(uint8(total - 1));
                    _same(k, h, t, "hint dropped");
                }
            }
            // 长度不对
            bytes memory short = new bytes(2419);
            bytes memory long = bytes.concat(sig, hex"00");
            for (uint256 i = 0; i < 2419; i++) {
                short[i] = sig[i];
            }
            _same(k, h, short, "short");
            _same(k, h, long, "long");
            _same(k, h, "", "empty");
        }
        emit log_named_uint("compared", compared);
        emit log_named_uint("accepted by both", bothAccepted);
        // 除了原样的两条，没有任何改动过的签名被任何一方接受
        assertEq(bothAccepted, 2);
    }

    // ------------------------------------------------------------------
    // ④ 畸形公钥块
    // ------------------------------------------------------------------

    function _tryVerify(bytes memory ptr, bytes32 h, bytes memory sig) internal view returns (uint256) {
        try verifier.verify(ptr, h, sig) returns (bytes4 r) {
            return r == OK ? 1 : 0;
        } catch {
            return 2; // 回滚
        }
    }

    function test_malformed_public_key_blobs() public {
        Key memory k = _key(200);
        Key memory k2 = _key(201);
        bytes32 h = keccak256("blob");
        bytes memory sig = _sign(k.seed, h);
        assertEq(_tryVerify(k.ptr, h, sig), 1);

        // 指向没有代码的地址、指向不是公钥块的合约：回滚（不会当成通过）
        assertEq(_tryVerify(abi.encodePacked(address(0xdead)), h, sig), 2, "no code");
        assertEq(_tryVerify(abi.encodePacked(address(this)), h, sig), 2, "not a blob");
        assertEq(_tryVerify(verifier.setKey(hex"00"), h, sig), 2, "1-byte blob");
        assertEq(_tryVerify(verifier.setKey(""), h, sig), 2, "empty blob");

        // 截断
        bytes memory cut = new bytes(k.blob.length - 32);
        for (uint256 i = 0; i < cut.length; i++) {
            cut[i] = k.blob[i];
        }
        assertEq(_tryVerify(verifier.setKey(cut), h, sig), 2, "truncated");

        (bytes memory aEnc, bytes memory tr, bytes memory tEnc) = abi.decode(k.blob, (bytes, bytes, bytes));
        (bytes memory aEnc2, bytes memory tr2, bytes memory tEnc2) = abi.decode(k2.blob, (bytes, bytes, bytes));
        assertEq(tr.length, 64);
        // 钱包生成的公钥块就是规范 ABI 编码
        assertEq(keccak256(abi.encode(aEnc, tr, tEnc)), keccak256(k.blob));

        // tr 长度不是 64：回滚
        assertEq(_tryVerify(verifier.setKey(abi.encode(aEnc, bytes.concat(tr, hex"00"), tEnc)), h, sig), 2, "tr 65");
        // 多项式个数不对：回滚
        {
            uint256[][][] memory A = abi.decode(aEnc, (uint256[][][]));
            uint256[][][] memory A3 = new uint256[][][](3);
            for (uint256 i = 0; i < 3; i++) {
                A3[i] = A[i];
            }
            assertEq(_tryVerify(verifier.setKey(abi.encode(abi.encode(A3), tr, tEnc)), h, sig), 2, "3 rows");
            uint256[] memory short = new uint256[](31);
            uint256[] memory keep = A[2][1];
            A[2][1] = short;
            assertEq(_tryVerify(verifier.setKey(abi.encode(abi.encode(A), tr, tEnc)), h, sig), 2, "31 words");
            A[2][1] = keep;
        }
        // 把别人的 A、t1 或 tr 拼进来：这个座位自己的签名验不过（只影响这一把钥匙）
        assertEq(_tryVerify(verifier.setKey(abi.encode(aEnc, tr2, tEnc)), h, sig), 0, "foreign tr");
        assertEq(_tryVerify(verifier.setKey(abi.encode(aEnc2, tr, tEnc)), h, sig), 0, "foreign A");
        assertEq(_tryVerify(verifier.setKey(abi.encode(aEnc, tr, tEnc2)), h, sig), 0, "foreign t1");

        // 系数不是规范值（< q）：合约不检查范围。记录实际表现。
        {
            uint256[][][] memory A = abi.decode(aEnc, (uint256[][][]));
            A[0][0][0] += 8380417; // 第 0 个系数加 q，同余但不规范
            uint256 one = _tryVerify(verifier.setKey(abi.encode(abi.encode(A), tr, tEnc)), h, sig);
            emit log_named_uint("A coefficient + q (1 = still accepted)", one);
            for (uint256 i = 0; i < 4; i++) {
                for (uint256 j = 0; j < 4; j++) {
                    for (uint256 w = 0; w < 32; w++) {
                        A[i][j][w] |= 0xff800000ff800000ff800000ff800000ff800000ff800000ff800000ff800000;
                    }
                }
            }
            uint256 all = _tryVerify(verifier.setKey(abi.encode(abi.encode(A), tr, tEnc)), h, sig);
            emit log_named_uint("A all high bits set (0 = rejected)", all);
            assertTrue(all != 2);
        }
    }

    function test_gas_of_one_verification() public {
        Key memory k = _key(300);
        bytes32 h = keccak256("gas");
        bytes memory sig = _sign(k.seed, h);
        uint256 g = gasleft();
        bool ok = _chain(k.ptr, h, sig);
        g -= gasleft();
        assertTrue(ok);
        emit log_named_uint("verify gas", g);
    }
}
