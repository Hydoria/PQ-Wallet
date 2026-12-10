// SPDX-License-Identifier: Apache-2.0 OR MIT
pragma solidity 0.8.30;

import {PqOwnerAdapter} from "./PqOwnerAdapter.sol";

/// @title PQ 所有者适配器工厂（ADR-006 修订 2 §3）
/// @notice 公钥块用 CREATE2 写成 SSTORE2 只读字节码（salt = keccak256(blob)），
///         适配器用 CREATE2 部署（salt = keccak256(ecdsaSigner, 公钥块地址)）。地址可预测，重复部署返回已有地址。
/// @dev 无状态、无管理员。公钥块不在链上核对，钱包部署后必须用真实签名验活。
contract PqOwnerFactory {
    /// EIP-170 合约大小上限，公钥块加 1 字节 STOP 前缀
    uint256 internal constant MAX_BLOB = 24575;

    address public immutable verifier;

    event PublicKeyStored(address indexed publicKey);
    event AdapterDeployed(address indexed adapter, address indexed publicKey, address indexed ecdsaSigner);

    error BlobSize();
    error Create2Failed();

    constructor(address verifier_) {
        verifier = verifier_;
    }

    /// 部署（或返回已有的）适配器。`ecdsaSigner` 为 0 即纯 ML-DSA。
    function deploy(address ecdsaSigner, bytes calldata blob) external returns (address adapter) {
        address pk = storePublicKey(blob);
        adapter = adapterAddress(ecdsaSigner, pk);
        if (adapter.code.length == 0) {
            new PqOwnerAdapter{salt: _adapterSalt(ecdsaSigner, pk)}(verifier, pk, ecdsaSigner);
            emit AdapterDeployed(adapter, pk, ecdsaSigner);
        }
    }

    /// 写入（或返回已有的）公钥块。
    function storePublicKey(bytes calldata blob) public returns (address pk) {
        bytes memory init = _blobInitCode(blob);
        pk = _create2Address(keccak256(blob), keccak256(init));
        if (pk.code.length == 0) {
            bytes32 salt = keccak256(blob);
            address got;
            assembly ("memory-safe") {
                got := create2(0, add(init, 32), mload(init), salt)
            }
            if (got != pk) revert Create2Failed();
            emit PublicKeyStored(pk);
        }
    }

    function publicKeyAddress(bytes calldata blob) external view returns (address) {
        return _create2Address(keccak256(blob), keccak256(_blobInitCode(blob)));
    }

    function adapterAddress(address ecdsaSigner, address pk) public view returns (address) {
        bytes32 initHash =
            keccak256(abi.encodePacked(type(PqOwnerAdapter).creationCode, abi.encode(verifier, pk, ecdsaSigner)));
        return _create2Address(_adapterSalt(ecdsaSigner, pk), initHash);
    }

    function _adapterSalt(address ecdsaSigner, address pk) internal pure returns (bytes32) {
        return keccak256(abi.encode(ecdsaSigner, pk));
    }

    function _create2Address(bytes32 salt, bytes32 initHash) internal view returns (address) {
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), salt, initHash)))));
    }

    /// SSTORE2 创建代码：PUSH2 n DUP1 PUSH1 0x0a RETURNDATASIZE CODECOPY RETURNDATASIZE RETURN ‖ 0x00 ‖ blob
    function _blobInitCode(bytes calldata blob) internal pure returns (bytes memory) {
        if (blob.length == 0 || blob.length > MAX_BLOB) revert BlobSize();
        return abi.encodePacked(hex"61", uint16(blob.length + 1), hex"80600a3d393df300", blob);
    }
}
