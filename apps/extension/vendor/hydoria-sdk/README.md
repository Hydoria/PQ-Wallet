# Hydoria TypeScript SDK（浏览器包，原样内置）

- 来源：Hydoria-Exchange `sdk/typescript/dist/browser/index.js`，分支 hydoria-main，提交 38bc7dc79（文件最后修改于 fb23ac088，2026-12-06）
- SHA-256：`85c59246815961bf83723f28c19a1fba7e504ee9f66710157f75e11f77942efd`
- 包名：@synbo/core-protocol-sdk 0.1.0-dev
- 不修改此文件。更新时用 `node scripts/update-hydoria-sdk.mjs <Hydoria-Exchange 路径>` 重新复制并更新本说明与 `index.d.ts` 引用的导出。

钱包只用其中的编码、签名材料与网关客户端：构造 NUI6 意图、生成 EIP-712 待签数据、把钱包签名组装成 NUP7、读状态与提交。私钥始终在钱包的签名 Worker 中，SDK 不接触密钥。
