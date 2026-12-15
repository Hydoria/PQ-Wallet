# Hydoria TypeScript SDK（浏览器包，原样内置）

- 来源：Hydoria-Exchange `sdk/typescript/dist/browser/index.js`，分支 codex/market-lifecycle-v2-20261215，提交 0143909e6（文件最后修改于 76493a128，2026-12-15）
- SHA-256：`79cc38e321fafa74fb5ef5ebb7985ec37b830b3bb7de6f37846c1e03d561fd42`
- 包名：@synbo/core-protocol-sdk 0.1.0-dev
- 不修改此文件。更新时用 `node scripts/update-hydoria-sdk.mjs <Hydoria-Exchange 路径>` 重新复制并更新本说明与 `index.d.ts` 引用的导出。

钱包只用其中的编码、签名材料与网关客户端：构造 NUI6 意图、生成 EIP-712 待签数据、把钱包签名组装成 NUP7、读状态与提交。私钥始终在钱包的签名 Worker 中，SDK 不接触密钥。
