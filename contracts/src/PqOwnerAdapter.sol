// SPDX-License-Identifier: Apache-2.0 OR MIT
pragma solidity 0.8.30;

/// @dev ZKNOX ML-DSA-44 验签合约（ISigVerifier）：成功返回 verify 选择器，失败返回 0xFFFFFFFF。
interface IMlDsaVerifier {
    function verify(bytes calldata pk, bytes32 m, bytes calldata signature) external view returns (bytes4);
}

/// @title PQ 所有者适配器（ADR-006 修订 2 §2）
/// @notice 作为 Safe 的一个所有者（ERC-1271 合约签名）。对 `h = keccak256(data)`（Safe 交易即 safeTxHash）验证：
///         混合期：ECDSA（裸摘要，低 s）且 ML-DSA-44（FIPS 204 pure，空上下文）同时有效；
///         纯期（ecdsaSigner == 0）：只验 ML-DSA-44。
/// @dev 薄壳：不可升级、无管理员、不转发调用、不读写存储，全部参数为 immutable。
///      签名格式：混合 = r‖s‖v(65) ‖ ML-DSA 签名(2420)；纯 = ML-DSA 签名(2420)。
contract PqOwnerAdapter {
    /// Safe v1.4.1 旧版 ERC-1271：isValidSignature(bytes,bytes)
    bytes4 internal constant LEGACY_MAGIC = 0x20c13b0b;
    /// ERC-1271：isValidSignature(bytes32,bytes)
    bytes4 internal constant MAGIC = 0x1626ba7e;
    bytes4 internal constant FAIL = 0xffffffff;
    uint256 internal constant ECDSA_LEN = 65;
    uint256 internal constant MLDSA_SIG_LEN = 2420;
    /// secp256k1 n/2，拒绝高 s（可塑性）
    uint256 internal constant HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;

    /// ML-DSA-44 验签合约
    address public immutable verifier;
    /// 公钥块（SSTORE2 只读字节码）地址
    address public immutable publicKey;
    /// 混合期的 ECDSA 地址；0 表示纯 ML-DSA
    address public immutable ecdsaSigner;

    error NoCode();

    constructor(address verifier_, address publicKey_, address ecdsaSigner_) {
        if (verifier_.code.length == 0 || publicKey_.code.length == 0) revert NoCode();
        verifier = verifier_;
        publicKey = publicKey_;
        ecdsaSigner = ecdsaSigner_;
    }

    /// Safe v1.4.1 调用此函数（合约签名 v=0）；`data` 为待签数据，摘要为 keccak256(data)。
    function isValidSignature(bytes calldata data, bytes calldata signature) external view returns (bytes4) {
        return _valid(keccak256(data), signature) ? LEGACY_MAGIC : FAIL;
    }

    /// ERC-1271 标准形式。
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        return _valid(hash, signature) ? MAGIC : FAIL;
    }

    /// 混合期为 true。
    function hybrid() external view returns (bool) {
        return ecdsaSigner != address(0);
    }

    function _valid(bytes32 h, bytes calldata sig) internal view returns (bool) {
        bytes calldata pq = sig;
        if (ecdsaSigner != address(0)) {
            if (sig.length != ECDSA_LEN + MLDSA_SIG_LEN) return false;
            bytes32 r = bytes32(sig[0:32]);
            bytes32 s = bytes32(sig[32:64]);
            uint8 v = uint8(sig[64]);
            if (uint256(s) > HALF_N || (v != 27 && v != 28)) return false;
            address rec = ecrecover(h, v, r, s);
            if (rec == address(0) || rec != ecdsaSigner) return false;
            pq = sig[ECDSA_LEN:];
        } else if (sig.length != MLDSA_SIG_LEN) {
            return false;
        }
        (bool ok, bytes memory ret) =
            verifier.staticcall(abi.encodeCall(IMlDsaVerifier.verify, (abi.encodePacked(publicKey), h, pq)));
        // 返回值是 ABI 编码的 bytes4（左对齐），取前 4 字节即可
        // forge-lint: disable-next-line(unsafe-typecast)
        return ok && ret.length == 32 && bytes4(ret) == IMlDsaVerifier.verify.selector;
    }
}
