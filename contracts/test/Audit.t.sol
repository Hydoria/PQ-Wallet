// SPDX-License-Identifier: Apache-2.0 OR MIT
pragma solidity 0.8.30;

import {VaultBase, ISafe} from "./utils/VaultBase.sol";
import {PqOwnerAdapter} from "../src/PqOwnerAdapter.sol";
import {PqwTestToken} from "../src/test/PqwTestToken.sol";

/// 外部合约检查 ERC-1271 / NFT 回调时调用的接口（保险箱没有 fallback handler，这些调用都拿不到成功值）
interface ISafeFallback {
    function isValidSignature(bytes32 dataHash, bytes calldata signature) external view returns (bytes4);
}

interface ISafeAdmin {
    function changeThreshold(uint256 threshold) external;
}

/// 审计复现（docs/acceptance/PQ所有者合约审计报告.md）。每个测试对应报告里的一条结论：
/// 测试通过 = 结论成立（问题存在，或防护有效）。
contract AuditTest is VaultBase {
    ISafe safe;
    address payable bob = payable(address(0xB0B));

    function setUp() public override {
        vm.warp(1_765_000_000);
        super.setUp();
        safe = createVault(0);
        vm.deal(address(safe), 10 ether);
    }

    // ---------------------------------------------------------------------
    // 工具
    // ---------------------------------------------------------------------

    /// 两个所有者的合约签名（v=0），按地址升序。
    function twoContractSigs(address o1, bytes memory s1, address o2, bytes memory s2) internal pure returns (bytes memory) {
        if (o2 < o1) (o1, s1, o2, s2) = (o2, s2, o1, s1);
        bytes memory head = abi.encodePacked(uint256(uint160(o1)), uint256(130), uint8(0));
        head = abi.encodePacked(head, uint256(uint160(o2)), uint256(130 + 32 + s1.length), uint8(0));
        return abi.encodePacked(head, uint256(s1.length), s1, uint256(s2.length), s2);
    }

    function prevOwner(address owner) internal view returns (address prev) {
        address[] memory owners = safe.getOwners();
        prev = SENTINEL;
        for (uint256 i = 0; i < owners.length; i++) {
            if (owners[i] == owner) return prev;
            prev = owners[i];
        }
        revert("not owner");
    }

    /// 用成员 0、1 的 2-of-3 签名执行一笔保险箱自调用。
    function selfExec(bytes memory data) internal {
        bytes32 h = txHash(safe, address(safe), 0, data);
        assertTrue(exec(safe, address(safe), 0, data, safeSignatures(pair(0, 1), h)));
    }

    // ---------------------------------------------------------------------
    // PQ-01 链上实际开着 ERC-1271 消息签名（外部意见第 1 条：成立）
    // ---------------------------------------------------------------------

    /// 决定（2026-12-08，越干净越安全）：不设 fallback handler。保险箱对 ERC-1271 消息签名不再给出成功值，
    /// 即使两名成员签了，外部合约（Permit2、链下挂单）也无法把保险箱当签名者。
    function test_PQ01_no_fallback_so_erc1271_is_off() public {
        bytes32 dataHash = keccak256("permit: spend all USDC");
        bytes memory sigs = safeSignatures(pair(0, 2), dataHash);
        (bool ok, bytes memory ret) =
            address(safe).staticcall(abi.encodeCall(ISafeFallback.isValidSignature, (dataHash, sigs)));
        // Safe 1.4.1 没有 handler 时 fallback 直接返回空数据：调用方解码失败，等同于“签名无效”
        assertTrue(ok);
        assertEq(ret.length, 0);
    }

    /// 没有 fallback handler 时，ERC-721 的 safeTransferFrom 回调拿不到 onERC721Received 返回值，转入会被代币合约拒绝；
    /// 普通 ETH 照常可以转入（Safe 自身有 receive）。
    function test_no_fallback_eth_still_received() public {
        (bool ok,) = address(safe).call{value: 1 ether}("");
        assertTrue(ok);
        (bool ok2, bytes memory ret) =
            address(safe).call(abi.encodeWithSelector(0x150b7a02, address(this), address(this), uint256(1), bytes("")));
        assertTrue(ok2);
        assertEq(ret.length, 0, "onERC721Received gives no magic value");
    }

    // ---------------------------------------------------------------------
    // PQ-03 任意一笔过了验签的 2-of-3 交易都能拆掉抗量子结构（外部意见第 3 条：成立）
    // ---------------------------------------------------------------------

    function test_PQ03_2of3_can_replace_owner_with_eoa_and_lower_threshold() public {
        uint256 eoaKey = 0xBEEF;
        address eoa = vm.addr(eoaKey);
        selfExec(abi.encodeCall(ISafe.swapOwner, (prevOwner(address(m[2].adapter)), address(m[2].adapter), eoa)));
        selfExec(abi.encodeCall(ISafeAdmin.changeThreshold, (1)));
        assertEq(safe.getThreshold(), 1);
        // 之后一把普通 ECDSA 密钥就能动用全部资产：抗量子保护消失，链上没有任何拦截
        bytes32 h = txHash(safe, bob, 10 ether, "");
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(eoaKey, h);
        assertTrue(exec(safe, bob, 10 ether, "", abi.encodePacked(r, s, v)));
        assertEq(bob.balance, 10 ether);
    }

    function test_PQ03_2of3_can_enable_arbitrary_module() public {
        address rogue = address(0xD00D);
        selfExec(abi.encodeWithSignature("enableModule(address)", rogue));
        assertTrue(safe.isModuleEnabled(rogue));
        vm.prank(rogue);
        (bool ok,) = address(safe).call(abi.encodeWithSignature("execTransactionFromModule(address,uint256,bytes,uint8)", bob, 10 ether, "", 0));
        assertTrue(ok);
        assertEq(bob.balance, 10 ether);
    }

    // ---------------------------------------------------------------------
    // PQ-04 同一把 ML-DSA 密钥可以同时占混合席和纯席（外部意见第 5 条：成立）
    // ---------------------------------------------------------------------

    function test_PQ04_same_mldsa_key_in_two_slots_lets_one_member_sign_alone() public {
        Member memory pure0 = newMember(0, false); // 成员 0 的 ML-DSA 公钥，纯适配器
        assertTrue(address(pure0.adapter) != address(m[0].adapter));
        selfExec(abi.encodeCall(ISafe.swapOwner, (prevOwner(address(m[2].adapter)), address(m[2].adapter), address(pure0.adapter))));
        // 成员 0 一个人：混合席 + 纯席 = 2 个签名，达到门限
        bytes32 h = txHash(safe, bob, 10 ether, "");
        Member[] memory who = new Member[](2);
        who[0] = m[0];
        who[1] = pure0;
        assertTrue(exec(safe, bob, 10 ether, "", safeSignatures(who, h)));
        assertEq(bob.balance, 10 ether);
    }

    // ---------------------------------------------------------------------
    // PQ-05 退化公钥（t1 = 0）：任何人都能替该成员签名（本次审计新发现）
    // ---------------------------------------------------------------------

    function _forge(bytes32 rho, bytes32 h) internal returns (bytes memory blob, bytes memory sig) {
        bytes memory pk;
        (pk, blob, sig) = abi.decode(ffi3("forge-zero-t1", vm.toString(rho), vm.toString(h)), (bytes, bytes, bytes));
        assertEq(pk.length, 1312);
        assertEq(sig.length, 2420);
    }

    function test_PQ05_degenerate_public_key_signature_forgeable_by_anyone() public {
        bytes32 h = keccak256("any message");
        (bytes memory blob, bytes memory sig) = _forge(keccak256("rho"), h);
        // 工厂不核对公钥块：退化公钥照样能部署成适配器
        PqOwnerAdapter bad = PqOwnerAdapter(factory.deploy(address(0), blob));
        // 没有任何私钥，签名照样通过
        assertEq(bad.isValidSignature(h, sig), bytes4(0x1626ba7e));
    }

    /// 如果用户接受了一个退化的“成员公钥”，那位成员的席位等于对所有人开放：成员 0 加任意第三方就能动用资产。
    function test_PQ05_degenerate_member_lets_single_member_plus_stranger_execute() public {
        bytes32 rho = keccak256("rho2");
        (bytes memory blob,) = _forge(rho, bytes32(0));
        address bad = factory.deploy(address(0), blob);
        selfExec(abi.encodeCall(ISafe.swapOwner, (prevOwner(address(m[2].adapter)), address(m[2].adapter), bad)));
        bytes32 h = txHash(safe, bob, 10 ether, "");
        (, bytes memory forged) = _forge(rho, h);
        bytes memory sigs = twoContractSigs(address(m[0].adapter), memberSig(m[0], h), bad, forged);
        assertTrue(exec(safe, bob, 10 ether, "", sigs));
        assertEq(bob.balance, 10 ether);
    }

    // ---------------------------------------------------------------------
    // 差分测试：链上 ZKNOX 验签与 RustCrypto 参考实现对篡改签名的判定一致
    // ---------------------------------------------------------------------

    function _rustVerify(bytes memory pk, bytes32 h, bytes memory sig) internal returns (bool) {
        string[] memory cmd = new string[](5);
        cmd[0] = FFI;
        cmd[1] = "verify";
        cmd[2] = vm.toString(pk);
        cmd[3] = vm.toString(h);
        cmd[4] = vm.toString(sig);
        return abi.decode(vm.ffi(cmd), (bool));
    }

    /// 把签名里 z 的第 i 个系数（18 位）改成编码值 e（z = γ1 − e）。
    function _setZ(bytes memory sig, uint256 i, uint256 e) internal pure returns (bytes memory out) {
        out = bytes.concat(sig);
        for (uint256 b = 0; b < 18; b++) {
            uint256 bit = 32 * 8 + i * 18 + b;
            uint8 mask = uint8(1 << (bit % 8));
            if ((e >> b) & 1 == 1) out[bit / 8] = bytes1(uint8(out[bit / 8]) | mask);
            else out[bit / 8] = bytes1(uint8(out[bit / 8]) & ~mask);
        }
    }

    function test_differential_mutated_signatures_match_reference() public {
        Member memory p = newMember(0, false);
        bytes32 h = keccak256("differential");
        bytes memory sig = mldsaSign(p.pqSeed, h);
        assertEq(p.adapter.isValidSignature(h, sig), bytes4(0x1626ba7e));
        assertTrue(_rustVerify(p.pk, h, sig));
        uint256 agree;
        // 随机单字节篡改（覆盖 c̃、z、提示）
        for (uint256 k = 0; k < 48; k++) {
            uint256 pos = uint256(keccak256(abi.encode("pos", k))) % sig.length;
            bytes memory t = bytes.concat(sig);
            t[pos] = bytes1(uint8(t[pos]) ^ uint8(1 + (k % 255)));
            bool chain = p.adapter.isValidSignature(h, t) == bytes4(0x1626ba7e);
            assertEq(chain, _rustVerify(p.pk, h, t), "mismatch at random mutation");
            agree++;
        }
        // z 系数越界：恰好等于 γ1 − β（必须拒绝）、等于 γ1（必须拒绝）
        for (uint256 i = 0; i < 4; i++) {
            bytes memory t1 = _setZ(sig, i * 300, 78);
            assertEq(p.adapter.isValidSignature(h, t1) == bytes4(0x1626ba7e), _rustVerify(p.pk, h, t1), "z = gamma1 - beta");
            bytes memory t2 = _setZ(sig, i * 300 + 7, 0);
            assertEq(p.adapter.isValidSignature(h, t2) == bytes4(0x1626ba7e), _rustVerify(p.pk, h, t2), "z = gamma1");
        }
        // 提示区填充字节非 0（严格编码）
        bytes memory t3 = bytes.concat(sig);
        t3[sig.length - 5] = bytes1(uint8(t3[sig.length - 5]) ^ 0x01);
        assertEq(p.adapter.isValidSignature(h, t3) == bytes4(0x1626ba7e), _rustVerify(p.pk, h, t3), "hint padding");
        assertEq(agree, 48);
    }

    // ---------------------------------------------------------------------
    // PQ-08 打进适配器地址的资产（外部意见第 7 条：代币成立；原生币转账会失败）
    // ---------------------------------------------------------------------

    function test_PQ08_native_coin_to_adapter_reverts_but_tokens_get_stuck() public {
        (bool ok,) = address(m[0].adapter).call{value: 1 ether}("");
        assertFalse(ok, "adapter has no receive/fallback");
        PqwTestToken t = new PqwTestToken();
        t.mint(address(m[0].adapter), 1e6);
        assertEq(t.balanceOf(address(m[0].adapter)), 1e6); // 代币进去了，适配器没有任何取出函数
    }
}
