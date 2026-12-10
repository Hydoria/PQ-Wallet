// SPDX-License-Identifier: Apache-2.0 OR MIT
pragma solidity 0.8.30;

import {console2} from "forge-std/Test.sol";
import {VaultBase} from "./utils/VaultBase.sol";
import {PqOwnerAdapter} from "../src/PqOwnerAdapter.sol";

contract PqOwnerAdapterTest is VaultBase {
    bytes4 constant LEGACY = 0x20c13b0b;
    bytes4 constant MAGIC = 0x1626ba7e;
    bytes4 constant FAIL = 0xffffffff;

    function test_hybrid_valid_both_interfaces() public {
        bytes memory data = "pqw safe vault";
        bytes32 h = keccak256(data);
        bytes memory sig = memberSig(m[0], h);
        assertEq(sig.length, 2485);
        uint256 g = gasleft();
        bytes4 r = m[0].adapter.isValidSignature(data, sig);
        console2.log("gas isValidSignature(hybrid)", g - gasleft());
        assertEq(r, LEGACY);
        assertEq(m[0].adapter.isValidSignature(h, sig), MAGIC);
        assertTrue(m[0].adapter.hybrid());
    }

    function test_hybrid_rejects_bad_parts() public {
        bytes32 h = keccak256("x");
        bytes memory sig = memberSig(m[0], h);
        // ML-DSA 部分被改
        bytes memory bad = bytes.concat(sig);
        bad[100] ^= 0x01;
        assertEq(m[0].adapter.isValidSignature(h, bad), FAIL);
        // ECDSA 部分被改
        bad = bytes.concat(sig);
        bad[10] ^= 0x01;
        assertEq(m[0].adapter.isValidSignature(h, bad), FAIL);
        // ECDSA 来自别的成员
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(m[1].ecdsaKey, h);
        bad = bytes.concat(abi.encodePacked(r, s, v), _slice(sig, 65));
        assertEq(m[0].adapter.isValidSignature(h, bad), FAIL);
        // ML-DSA 来自别的成员
        bad = bytes.concat(_head(sig, 65), mldsaSign(m[1].pqSeed, h));
        assertEq(m[0].adapter.isValidSignature(h, bad), FAIL);
        // 只有 ML-DSA（混合期必须两者都有）
        assertEq(m[0].adapter.isValidSignature(h, _slice(sig, 65)), FAIL);
        // 高 s（可塑签名）
        uint256 n = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141;
        bytes32 hs = bytes32(n - uint256(s));
        bad = bytes.concat(abi.encodePacked(r, hs, v == 27 ? uint8(28) : uint8(27)), _slice(sig, 65));
        assertEq(m[0].adapter.isValidSignature(h, bad), FAIL);
        // 另一摘要
        assertEq(m[0].adapter.isValidSignature(keccak256("y"), sig), FAIL);
        // 长度错
        assertEq(m[0].adapter.isValidSignature(h, _head(sig, 2484)), FAIL);
    }

    function test_pure_adapter() public {
        Member memory p = newMember(10, false);
        assertFalse(p.adapter.hybrid());
        bytes32 h = keccak256("pure");
        bytes memory sig = memberSig(p, h);
        assertEq(sig.length, 2420);
        uint256 g = gasleft();
        bytes4 r = p.adapter.isValidSignature(h, sig);
        console2.log("gas isValidSignature(pure)", g - gasleft());
        assertEq(r, MAGIC);
        sig[5] ^= 0x01;
        assertEq(p.adapter.isValidSignature(h, sig), FAIL);
    }

    function test_factory_deterministic_and_idempotent() public {
        address pk = factory.publicKeyAddress(m[0].blob);
        assertEq(m[0].adapter.publicKey(), pk);
        assertEq(m[0].adapter.verifier(), verifier);
        assertEq(m[0].adapter.ecdsaSigner(), m[0].ecdsa);
        assertEq(factory.adapterAddress(m[0].ecdsa, pk), address(m[0].adapter));
        // 再部署返回同一地址
        assertEq(factory.deploy(m[0].ecdsa, m[0].blob), address(m[0].adapter));
        // 公钥块字节码 = 0x00 ‖ blob
        assertEq(pk.code, bytes.concat(hex"00", m[0].blob));
        // 纯适配器与混合适配器共用同一公钥块，地址不同
        address pureA = factory.deploy(address(0), m[0].blob);
        assertTrue(pureA != address(m[0].adapter));
        assertEq(PqOwnerAdapter(pureA).publicKey(), pk);
    }

    function test_deploy_gas() public {
        Member memory p;
        p.pqSeed = keccak256("gas");
        (p.pk, p.blob) = abi.decode(ffi3("keys", vm.toString(p.pqSeed), ""), (bytes, bytes));
        console2.log("blob bytes", p.blob.length);
        uint256 g = gasleft();
        factory.storePublicKey(p.blob);
        console2.log("gas storePublicKey", g - gasleft());
        g = gasleft();
        factory.deploy(address(0xBEEF), p.blob);
        console2.log("gas deploy adapter (key stored)", g - gasleft());
    }

    function test_adapter_has_no_storage_and_rejects_codeless() public {
        address pk = m[0].adapter.publicKey();
        vm.expectRevert(PqOwnerAdapter.NoCode.selector);
        new PqOwnerAdapter(address(0x1234), pk, address(0));
        assertEq(vm.load(address(m[0].adapter), 0), bytes32(0));
    }

    function _slice(bytes memory b, uint256 from) internal pure returns (bytes memory r) {
        r = new bytes(b.length - from);
        for (uint256 i = 0; i < r.length; i++) r[i] = b[from + i];
    }

    function _head(bytes memory b, uint256 n) internal pure returns (bytes memory r) {
        r = new bytes(n);
        for (uint256 i = 0; i < n; i++) r[i] = b[i];
    }
}
