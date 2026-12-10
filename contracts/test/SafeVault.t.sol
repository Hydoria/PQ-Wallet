// SPDX-License-Identifier: Apache-2.0 OR MIT
pragma solidity 0.8.30;

import {console2} from "forge-std/Test.sol";
import {VaultBase, ISafe} from "./utils/VaultBase.sol";

/// Safe v1.4.1 + 三个 PQ 所有者适配器（2-of-3），无模块、无 fallback、无守卫，端到端。
contract SafeVaultTest is VaultBase {
    ISafe safe;
    address payable bob = payable(address(0xB0B));

    function setUp() public override {
        vm.warp(1_765_000_000);
        super.setUp();
        safe = createVault(0);
        vm.deal(address(safe), 10 ether);
    }

    function test_setup_matches_policy() public view {
        address[] memory owners = safe.getOwners();
        assertEq(owners.length, 3);
        assertEq(safe.getThreshold(), 2);
        (address[] memory mods,) = safe.getModulesPaginated(SENTINEL, 10);
        assertEq(mods.length, 0, "no modules");
        assertEq(bytes32(safe.getStorageAt(GUARD_SLOT, 1)), bytes32(0));
        assertEq(bytes32(safe.getStorageAt(FALLBACK_SLOT, 1)), bytes32(0), "no fallback handler");
        assertEq(address(uint160(uint256(bytes32(safe.getStorageAt(0, 1))))), singleton);
    }

    function test_exec_2of3_each_pair() public {
        uint256[2][3] memory pairs = [[uint256(0), 1], [uint256(0), 2], [uint256(1), 2]];
        for (uint256 i = 0; i < 3; i++) {
            bytes32 h = txHash(safe, bob, 1 ether, "");
            bytes memory sigs = safeSignatures(pair(pairs[i][0], pairs[i][1]), h);
            uint256 g = gasleft();
            assertTrue(exec(safe, bob, 1 ether, "", sigs));
            if (i == 0) console2.log("gas execTransaction 2-of-3 hybrid", g - gasleft());
        }
        assertEq(bob.balance, 3 ether);
        assertEq(safe.nonce(), 3);
    }

    function test_exec_rejects_one_signature() public {
        bytes32 h = txHash(safe, bob, 1 ether, "");
        Member[] memory one = new Member[](1);
        one[0] = m[0];
        bytes memory sigs = safeSignatures(one, h);
        // 签名区不够两个静态槽：偏移指向静态区内部
        vm.expectRevert(bytes("GS021"));
        exec(safe, bob, 1 ether, "", sigs);
    }

    function test_exec_rejects_signature_for_other_tx() public {
        bytes32 h = txHash(safe, bob, 2 ether, "");
        bytes memory sigs = safeSignatures(pair(0, 1), h);
        vm.expectRevert(bytes("GS024"));
        exec(safe, bob, 1 ether, "", sigs);
    }

    function test_exec_rejects_same_owner_twice() public {
        bytes32 h = txHash(safe, bob, 1 ether, "");
        bytes memory sigs = safeSignatures(pair(0, 0), h);
        vm.expectRevert(bytes("GS026"));
        exec(safe, bob, 1 ether, "", sigs);
    }

    function test_exec_rejects_unknown_adapter() public {
        Member memory x = newMember(20, true);
        Member[] memory who = new Member[](2);
        who[0] = m[0];
        who[1] = x;
        bytes32 h = txHash(safe, bob, 1 ether, "");
        bytes memory sigs = safeSignatures(who, h);
        vm.expectRevert(bytes("GS026"));
        exec(safe, bob, 1 ether, "", sigs);
    }

    /// 混合 → 纯：保险箱自己发起 swapOwner，地址与资产不变，之后用纯适配器签名。
    function test_swap_owner_to_pure_then_exec() public {
        Member memory p = newMember(0, false); // 同一把 ML-DSA 密钥，纯适配器
        assertEq(p.adapter.publicKey(), m[0].adapter.publicKey());
        address[] memory owners = safe.getOwners();
        address prev = SENTINEL;
        for (uint256 i = 0; i < owners.length; i++) {
            if (owners[i] == address(m[0].adapter)) break;
            prev = owners[i];
        }
        bytes memory data = abi.encodeCall(ISafe.swapOwner, (prev, address(m[0].adapter), address(p.adapter)));
        bytes32 h = txHash(safe, address(safe), 0, data);
        bytes memory sigs = safeSignatures(pair(1, 2), h);
        uint256 g = gasleft();
        assertTrue(exec(safe, address(safe), 0, data, sigs));
        console2.log("gas swapOwner via 2-of-3", g - gasleft());
        m[0] = p;

        h = txHash(safe, bob, 1 ether, "");
        sigs = safeSignatures(pair(0, 1), h);
        g = gasleft();
        assertTrue(exec(safe, bob, 1 ether, "", sigs));
        console2.log("gas execTransaction pure+hybrid", g - gasleft());
        assertEq(bob.balance, 1 ether);
    }
}
