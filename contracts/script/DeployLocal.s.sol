// SPDX-License-Identifier: Apache-2.0 OR MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {PqOwnerFactory} from "../src/PqOwnerFactory.sol";

/// 保险箱基础合约一键部署（只有验签合约、适配器工厂、Safe 单例与代理工厂；保险箱不启用任何模块）（本地 anvil / 测试网）。全部经 CREATE2 确定性部署器（0x4e59…956C），
/// 地址只取决于字节码与 salt，重复运行跳过已部署的合约。结果写入 deployments/<chainId>.json。
///
///   forge script script/DeployLocal.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --private-key <测试私钥>
/// 公共网络（Safe 官方合约已部署，只部署抗量子验签合约与适配器工厂）：
///   PQW_CANONICAL_SAFE=true forge script script/DeployLocal.s.sol --rpc-url <RPC> --broadcast --private-key "$(cat ~/.pqw/sepolia-deployer.key)" --slow
contract DeployLocal is Script {
    address constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    bytes32 constant SALT = keccak256("pqw-safe-vault/v1");

    function run() external {
        vm.startBroadcast();
        bytes memory runtime = vm.parseBytes(string.concat("0x", vm.readFile("vendor/zknox-ethdilithium/artifact/f1600_170.hex")));
        address helper = _deploy(abi.encodePacked(hex"61", uint16(runtime.length), hex"8061000b5f395ff3", runtime));
        address verifier = _deploy(
            abi.encodePacked(
                vm.getCode("vendor/zknox-ethdilithium/artifact/ZKNOX_dilithium.json"), abi.encode(helper)
            )
        );
        address ownerFactory = _deploy(abi.encodePacked(type(PqOwnerFactory).creationCode, abi.encode(verifier)));
        address singleton;
        address proxyFactory;
        if (vm.envOr("PQW_CANONICAL_SAFE", false)) {
            // 公共测试网 / 主网：用 Safe 官方部署（Safe 网页与交易服务只认官方工厂与主合约）
            singleton = _canonical(0x29fcB43b46531BcA003ddC8FCB67FFE91900C762); // SafeL2 1.4.1
            proxyFactory = _canonical(0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67); // SafeProxyFactory 1.4.1
        } else {
            singleton = _deploy(vm.getCode("SafeL2.sol:SafeL2"));
            proxyFactory = _deploy(vm.getCode("SafeProxyFactory.sol:SafeProxyFactory"));
        }
        vm.stopBroadcast();

        string memory o = "d";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "f1600Helper", helper);
        vm.serializeAddress(o, "verifier", verifier);
        vm.serializeBytes32(o, "verifierCodeHash", verifier.codehash);
        vm.serializeAddress(o, "ownerFactory", ownerFactory);
        vm.serializeAddress(o, "singleton", singleton);
        vm.serializeBytes32(o, "singletonCodeHash", singleton.codehash);
        string memory json = vm.serializeAddress(o, "proxyFactory", proxyFactory);
        string memory path = string.concat("deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(json, path);
        console2.log(json);
    }

    function _canonical(address a) internal view returns (address) {
        require(a.code.length != 0, "canonical Safe contract missing on this chain");
        return a;
    }

    function _deploy(bytes memory init) internal returns (address a) {
        a = address(
            uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), CREATE2_DEPLOYER, SALT, keccak256(init)))))
        );
        if (a.code.length == 0) {
            (bool ok,) = CREATE2_DEPLOYER.call(abi.encodePacked(SALT, init));
            require(ok && a.code.length != 0, "create2");
        }
    }
}
