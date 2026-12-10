# ZKNOX ML-DSA-44 验签合约（锁定副本）

- 上游：ZKNoxHQ/ETHDILITHIUM，提交 `f85ca80c446c2d59fcd68b5efe565275599bb1f9`（2026-09-09，分支 exp/packed-verifier），MIT 许可证（见 LICENSE）。
- Keccak-f[1600] 辅助合约：只有运行时字节码 `artifact/f1600_170.hex`（21,622 字节），来自 fireblocks-labs/evm-ml-dsa-verifier@cca262b，代码哈希 `0x4afb4435…817b`，验签合约在构造时和**每次验签**时都核对这个哈希。
- 本目录只放验签合约实际编译用到的 8 个源文件（与产物元数据里的 sources 一一对应）和上游编译产物 `artifact/ZKNOX_dilithium.json`。
- 编译配置与上游相同（solc 0.8.30、via-IR、runs=1e6、osaka、remappings 逐字相同），重新编译得到的初始化代码与随附产物逐字节相同。

为什么锁定：已部署的合约不可变，但如果上游仓库改写历史或删除，我们就无法重新编译、审计或在新链上部署同一份字节码。保存副本后，部署脚本和测试只读本目录，不再从网上拉取。

核对：`./verify.sh`（重新编译比对产物；用 CREATE2 推出地址，与 `deployments/*.json` 中的验签合约和辅助合约一致）。

不要修改这里的文件。任何改动都会产生新的字节码和新的地址，等于换了一个验签合约，必须重新审计并用 `swapOwner` 迁移所有成员。
