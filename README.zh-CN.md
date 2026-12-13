<p align="center">
  <img src="apps/extension/assets/logo.svg" width="88" alt="PQ Wallet">
</p>

<h1 align="center">PQ Wallet</h1>

<p align="center">勇敢面对后量子加密和 AI，钥匙只在你手里。</p>

<p align="center">
  <a href="README.md">English</a> · 中文
</p>

<p align="center">
  <img src="docs/images/banner.png" alt="PQ Wallet" width="760">
</p>

PQ Wallet 是一个自己保管钥匙的浏览器钱包插件（Chrome，Manifest V3），支持以太坊系网络和比特币，内置 NIST 标准的抗量子签名算法，并提供一个只能看、只能提议的 AI 助手。

> [!NOTE]
> 抗量子凭证和抗量子保险箱目前是实验功能，使用前请自行做好安全评估与判断，建议先在测试网体验。普通账户使用以太坊和比特币现有的签名算法。

## 获取方式

| 渠道 | 状态 |
| --- | --- |
| Chrome 网上应用店 | 即将上架（审核通过后在此补链接） |
| GitHub Releases | [下载安装包](https://github.com/Hydoria/PQ-Wallet/releases)，附 SHA-256 校验值 |
| 从源码构建 | 见下文[从源码构建](#从源码构建) |

**无论从哪个渠道安装，都建议核对版本和哈希**，确认你装的就是本仓库公开源码构建出来的那一份，方法见[核对安装包](#核对安装包)。应用商店每次更新，都会在 GitHub Releases 发布同一版本号的安装包和校验值。

## 界面

| | |
| --- | --- |
| ![资产首页](docs/images/zh-CN/1.png) | ![确认窗口](docs/images/zh-CN/2.png) |
| **钥匙只在你手里**：助记词和私钥只存在本机并加密，以太坊、比特币、多账户。 | **每笔交易单独核对**：独立的确认窗口列出收款地址、金额、手续费上限、模拟结果和风险等级。 |
| ![AI 助手](docs/images/zh-CN/3.png) | ![后量子凭证](docs/images/zh-CN/4.png) |
| **AI 助手只能看和提议**：查余额、查授权、转账前模拟，批准永远是你。 | **为后量子时代做准备**：ML-DSA 等 NIST 标准抗量子算法的凭证和多签保险箱。 |
| ![弹窗](docs/images/zh-CN/5.png) | |
| **点一下图标就能用**：弹窗里收发和查记录，亮色暗色、中文英文随时切换。 | |

截图中的网络是本地测试链，余额为测试数据。

## 功能特色

**钥匙只在你手里**
- 助记词和私钥只保存在你的设备上，用你的密码加密（Argon2id + AES-256-GCM）。
- 没有服务器、没有账号注册，不收集任何数据。
- 可开启系统验证（Touch ID、Windows Hello 等），每次确认都要本人验证。

**支持的网络**
- 以太坊、BNB Smart Chain（BNB）、Base、Optimism、Arbitrum 及其测试网，可自行添加其他 EVM 兼容网络。
- 比特币（含测试网），支持 PSBT 导入导出。
- Hydoria 网络（原生账本与 EVM 域），开发者说明见 [docs/hydoria/接入指南.md](docs/hydoria/接入指南.md)。
- 多账户、收款人名单、交易记录、代币管理。

**每笔交易单独核对**
- 转账、授权、网站发来的签名请求，都在独立的确认窗口里逐项列出，并在发送前模拟执行。
- 首次付款的地址、无限额度授权、仿冒地址会醒目标出。
- 可以查看并撤销已经给出的代币授权（ERC-20、NFT 全部授权、Permit2）。
- 安全日志记录每一次签名与批准。

**AI 助手（可选，默认关闭）**
- 填入你自己的 AI 服务地址和密钥后才会启用。
- 可以查余额、查授权、转账前模拟、解释交易、核对地址和代币。
- 只能提议，不能批准：每一笔转账都要你在确认窗口里亲自批准。
- 要联网读网页时会先问你；助记词、私钥和密码永远不会发给 AI 服务。

**抗量子（实验性）**
- 内置 ML-DSA（FIPS 204）等 NIST 标准抗量子签名算法，可从助记词派生抗量子凭证并导出公钥。
- 抗量子多签保险箱：基于 Safe 合约，每个成员用 ML-DSA 签名，需多人签名才能动用资金；目前部署在 Sepolia 测试网。
- 签名核心用 Rust 编写，编译为 WebAssembly 在插件内运行，关键算法有两套独立实现交叉核对。

**连接网站**
- 向网页提供标准以太坊钱包接口（EIP-1193），网站需要经过你的同意才能看到你的地址。

## 使用方法

1. **安装**：从 Chrome 网上应用店安装（上架后），或从 GitHub Releases 下载 zip 后按下面的步骤加载：
   1. 解压 `pq-wallet-x.y.z.zip` 到一个固定的文件夹。
   2. 打开 `chrome://extensions`，打开右上角的“开发者模式”。
   3. 点“加载已解压的扩展程序”，选择刚才解压的文件夹。
2. **创建或导入钱包**：首次打开会进入引导页。设置密码，然后新建钱包（请把 12 个助记词抄在纸上妥善保存）或导入已有助记词。忘记密码时只能用助记词恢复。
3. **收款与发送**：点浏览器工具栏里的 PQ Wallet 图标打开弹窗，或在弹窗里打开完整钱包页。发送时会弹出确认窗口，核对无误后再批准。
4. **连接网站**：在支持以太坊钱包的网站上点“连接钱包”，在弹出的窗口里同意即可。已连接的网站可在“网站连接”里管理。
5. **AI 助手（可选）**：在“设置”里填入 AI 服务地址、模型和密钥，然后从侧边栏打开 AI 助手。
6. **抗量子功能（可选）**：在“后量子凭证”里生成凭证；在资产页点“了解并创建”进入抗量子保险箱（建议先在测试网试用）。

## 核对安装包

每个 GitHub Release 都附带：

- `pq-wallet-x.y.z.zip`：与提交到 Chrome 网上应用店的安装包是**同一个文件**。
- `SHA256SUMS.txt`：zip 的 SHA-256，以及包内每个文件的 SHA-256。

**1. 核对下载的 zip**

```bash
# macOS / Linux
shasum -a 256 pq-wallet-0.1.0.zip
```

```powershell
# Windows PowerShell
Get-FileHash pq-wallet-0.1.0.zip -Algorithm SHA256
```

输出应与 Release 页面和 `SHA256SUMS.txt` 里的值完全一致。

**2. 核对从应用商店安装的版本**

应用商店会重新打包，所以商店安装后的文件夹不能直接比 zip 的哈希，要逐个文件比：

1. 在 `chrome://extensions` 里看 PQ Wallet 的版本号和 ID，到 GitHub Releases 下载**同一版本号**的 zip。
2. 找到插件的安装目录：
   - macOS：`~/Library/Application Support/Google/Chrome/Default/Extensions/<ID>/<版本号>_0/`
   - Windows：`%LOCALAPPDATA%\Google\Chrome\User Data\Default\Extensions\<ID>\<版本号>_0\`
   - Linux：`~/.config/google-chrome/Default/Extensions/<ID>/<版本号>_0/`
3. 在本仓库目录运行（需要 Node.js 18+）：

   ```bash
   node tools/verify-extension.mjs "<安装目录>" pq-wallet-0.1.0.zip
   ```

   显示“一致 / MATCH”即说明商店版本与发布包逐文件相同。商店额外加入的 `_metadata/` 目录和 `manifest.json` 里的 `key`、`update_url` 两项会被忽略。

如果版本号在 GitHub Releases 里找不到，或核对结果不一致，请不要使用，并在 [Issues](https://github.com/Hydoria/PQ-Wallet/issues) 里反馈。

## 从源码构建

需要：

- Rust（版本由 `rust-toolchain.toml` 固定，rustup 会自动安装）和 `wasm-bindgen-cli 0.2.130`（`cargo install wasm-bindgen-cli --version 0.2.130 --locked`）
- Node.js 22 和 pnpm 10（`corepack enable`）

```bash
pnpm install --frozen-lockfile
cd apps/extension
pnpm build:all          # 先构建 Rust/WASM 核心，再构建插件
# 产物在 apps/extension/.output/chrome-mv3/
```

构建是可复现的：同一提交、同样的工具链，在不同目录下构建出的文件逐字节相同（`bash tools/repro-build.sh` 会在两个不同路径各构建一次并比较）。用自己构建的产物也可以和发布包核对：

```bash
node tools/verify-extension.mjs apps/extension/.output/chrome-mv3 pq-wallet-0.1.0.zip
```

测试：

```bash
cargo test --workspace                       # Rust
cd contracts && forge test                   # 合约（需要 Foundry，先运行 bash deps.sh）
cd apps/extension && pnpm vitest run         # 插件单元测试
```

## 仓库结构

| 路径 | 内容 |
| --- | --- |
| `apps/extension` | 浏览器插件（WXT、React、Manifest V3） |
| `crates/` | Rust 核心：规范编码、密码算法接口与实现（经典与抗量子）、密钥库、签名器、EVM 与比特币、WASM 绑定 |
| `contracts/` | Solidity 合约：抗量子保险箱成员适配器与工厂、部署脚本与测试；`vendor/` 为第三方 ML-DSA 验签合约（固定版本） |
| `schemas/` | 核心数据结构的 JSON Schema |
| `tests/vectors/` | 测试向量；NIST ACVP 向量用 `bash tools/fetch-vectors.sh` 下载 |
| `tools/` | 构建、可复现构建核对、安装包核对等脚本 |
| `docs/` | 对外文档与图片 |

## 安全问题

发现安全问题时，请不要公开提交 Issue，请通过 GitHub 的 [私密漏洞报告](https://github.com/Hydoria/PQ-Wallet/security/advisories/new) 告诉我们。

## 隐私

PQ Wallet 不收集任何数据，详见[隐私政策](PRIVACY.md)。

## 许可证

[Apache License 2.0](LICENSE)。第三方代码保留各自的许可证，例如 `contracts/vendor/zknox-ethdilithium`（MIT）。

本软件按现状提供，不附带任何明示或暗示的担保。
