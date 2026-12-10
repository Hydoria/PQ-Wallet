// SPDX-License-Identifier: Apache-2.0 OR MIT
pragma solidity 0.8.30;

import {Test, console2} from "forge-std/Test.sol";
import {PqOwnerAdapter} from "../../src/PqOwnerAdapter.sol";
import {PqOwnerFactory} from "../../src/PqOwnerFactory.sol";

interface ISafe {
    function setup(
        address[] calldata owners,
        uint256 threshold,
        address to,
        bytes calldata data,
        address fallbackHandler,
        address paymentToken,
        uint256 payment,
        address payable paymentReceiver
    ) external;
    function execTransaction(
        address to,
        uint256 value,
        bytes calldata data,
        uint8 operation,
        uint256 safeTxGas,
        uint256 baseGas,
        uint256 gasPrice,
        address gasToken,
        address payable refundReceiver,
        bytes memory signatures
    ) external payable returns (bool);
    function getTransactionHash(
        address to,
        uint256 value,
        bytes calldata data,
        uint8 operation,
        uint256 safeTxGas,
        uint256 baseGas,
        uint256 gasPrice,
        address gasToken,
        address refundReceiver,
        uint256 _nonce
    ) external view returns (bytes32);
    function nonce() external view returns (uint256);
    function getOwners() external view returns (address[] memory);
    function getThreshold() external view returns (uint256);
    function isOwner(address owner) external view returns (bool);
    function swapOwner(address prevOwner, address oldOwner, address newOwner) external;
    function isModuleEnabled(address module) external view returns (bool);
    function getModulesPaginated(address start, uint256 pageSize)
        external
        view
        returns (address[] memory array, address next);
    function getStorageAt(uint256 offset, uint256 length) external view returns (bytes memory);
}

interface IProxyFactory {
    function createProxyWithNonce(address singleton, bytes memory initializer, uint256 saltNonce)
        external
        returns (address proxy);
}

/// 保险箱测试公共部分：部署验签合约、工厂、Safe 全家桶，生成三名成员（ECDSA + ML-DSA-44）。
abstract contract VaultBase is Test {
    address internal constant SENTINEL = address(0x1);
    /// Safe 守卫存储槽 keccak256("guard_manager.guard.address")
    uint256 internal constant GUARD_SLOT = 0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8;
    /// Safe fallback handler 存储槽 keccak256("fallback_manager.handler.address")
    uint256 internal constant FALLBACK_SLOT = 0x6c9a6c4a39284e37ed1cf53d337577d14212a4870fb976a4366c693b939918d5;

    address internal verifier;
    PqOwnerFactory internal factory;
    address internal singleton;
    IProxyFactory internal proxyFactory;

    struct Member {
        uint256 ecdsaKey;
        address ecdsa;
        bytes32 pqSeed;
        bytes pk;
        bytes blob;
        PqOwnerAdapter adapter;
    }

    Member[3] internal m;

    string internal constant FFI = "../target/release/pq-ffi";

    function setUp() public virtual {
        // Keccak-f[1600] 辅助合约（原始运行时代码）与 ML-DSA 验签合约（上游配置单独编译的产物）
        bytes memory runtime = vm.parseBytes(string.concat("0x", vm.readFile("vendor/zknox-ethdilithium/artifact/f1600_170.hex")));
        bytes memory init = abi.encodePacked(hex"61", uint16(runtime.length), hex"8061000b5f395ff3", runtime);
        address helper;
        assembly {
            helper := create(0, add(init, 32), mload(init))
        }
        require(helper != address(0), "helper");
        bytes memory vcode = abi.encodePacked(
            vm.getCode("vendor/zknox-ethdilithium/artifact/ZKNOX_dilithium.json"), abi.encode(helper)
        );
        address v;
        assembly {
            v := create(0, add(vcode, 32), mload(vcode))
        }
        require(v != address(0), "verifier");
        verifier = v;
        factory = new PqOwnerFactory(verifier);

        singleton = deployCode("SafeL2.sol:SafeL2");
        proxyFactory = IProxyFactory(deployCode("SafeProxyFactory.sol:SafeProxyFactory"));

        for (uint256 i = 0; i < 3; i++) {
            m[i] = newMember(i, true);
        }
    }

    function newMember(uint256 i, bool hybrid) internal returns (Member memory r) {
        r.ecdsaKey = uint256(keccak256(abi.encode("ecdsa", i)))
            % 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141;
        r.ecdsa = vm.addr(r.ecdsaKey);
        r.pqSeed = keccak256(abi.encode("mldsa", i));
        (r.pk, r.blob) = abi.decode(ffi3("keys", vm.toString(r.pqSeed), ""), (bytes, bytes));
        r.adapter = PqOwnerAdapter(factory.deploy(hybrid ? r.ecdsa : address(0), r.blob));
    }

    function ffi3(string memory a, string memory b, string memory c) internal returns (bytes memory) {
        string[] memory cmd = new string[](bytes(c).length == 0 ? 3 : 4);
        cmd[0] = FFI;
        cmd[1] = a;
        cmd[2] = b;
        if (bytes(c).length != 0) cmd[3] = c;
        return vm.ffi(cmd);
    }

    function mldsaSign(bytes32 seed, bytes32 h) internal returns (bytes memory) {
        return abi.decode(ffi3("sign", vm.toString(seed), vm.toString(h)), (bytes));
    }

    /// 成员对 32 字节摘要的适配器签名（混合 = ECDSA ‖ ML-DSA；纯 = ML-DSA）
    function memberSig(Member memory who, bytes32 h) internal returns (bytes memory) {
        bytes memory pq = mldsaSign(who.pqSeed, h);
        if (who.adapter.ecdsaSigner() == address(0)) return pq;
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(who.ecdsaKey, h);
        return abi.encodePacked(r, s, v, pq);
    }

    /// Safe 合约签名编码：按所有者地址升序，静态部分 r=所有者、s=偏移、v=0，动态部分 长度‖签名。
    function safeSignatures(Member[] memory who, bytes32 h) internal returns (bytes memory) {
        uint256 n = who.length;
        for (uint256 i = 0; i < n; i++) {
            for (uint256 j = i + 1; j < n; j++) {
                if (address(who[j].adapter) < address(who[i].adapter)) (who[i], who[j]) = (who[j], who[i]);
            }
        }
        bytes memory head;
        bytes memory tail;
        for (uint256 i = 0; i < n; i++) {
            bytes memory sig = memberSig(who[i], h);
            head = abi.encodePacked(
                head, uint256(uint160(address(who[i].adapter))), uint256(65 * n + tail.length), uint8(0)
            );
            tail = abi.encodePacked(tail, uint256(sig.length), sig);
        }
        return abi.encodePacked(head, tail);
    }

    function pair(uint256 a, uint256 b) internal view returns (Member[] memory who) {
        who = new Member[](2);
        who[0] = m[a];
        who[1] = m[b];
    }

    /// 2-of-3 保险箱：没有模块、没有 fallback handler、没有守卫（用户决定：越干净越安全，只有 2-of-3 抗量子签名）。
    function createVault(uint256 salt) internal returns (ISafe safe) {
        address[] memory owners = new address[](3);
        for (uint256 i = 0; i < 3; i++) {
            owners[i] = address(m[i].adapter);
        }
        bytes memory init = abi.encodeCall(
            ISafe.setup, (owners, 2, address(0), "", address(0), address(0), 0, payable(address(0)))
        );
        safe = ISafe(proxyFactory.createProxyWithNonce(singleton, init, salt));
    }

    function txHash(ISafe safe, address to, uint256 value, bytes memory data) internal view returns (bytes32) {
        return safe.getTransactionHash(to, value, data, 0, 0, 0, 0, address(0), address(0), safe.nonce());
    }

    function exec(ISafe safe, address to, uint256 value, bytes memory data, bytes memory sigs) internal returns (bool) {
        return safe.execTransaction(to, value, data, 0, 0, 0, 0, address(0), payable(address(0)), sigs);
    }
}
