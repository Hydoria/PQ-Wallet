# PQ Wallet Privacy Policy


Effective date: 2026-12-10
Developer: SynboTech
Contact: tech@synbo.io

### In short

The developer of PQ Wallet does not collect, store or sell any of your data. We run no servers, have no account system, and ship no analytics or advertising code.

### Data that stays on your device

- Recovery phrase and private keys: encrypted with your password and stored locally in the browser. They are not transmitted to external services by the wallet. Protect any recovery phrase or backup you explicitly export.
- Wallet password: never stored in plain text and never transmitted.
- Account addresses, saved recipients, activity history, network settings, interface settings.
- Conversations with the AI assistant, pages it composes, and the AI service address and key you enter.

Uninstalling the extension or clearing browser data deletes all of the above.

### Data sent to third parties so the wallet can work

To show balances and send transactions the wallet must talk to blockchain networks. These requests go directly from your browser and do not pass through us.

| Recipient | What is sent | When |
| --- | --- | --- |
| Blockchain nodes (public nodes by default, such as publicnode.com, llamarpc.com and each network's official endpoints; you can replace them with your own) | Your account addresses, contract addresses being queried, transactions you have signed | When checking balances or activity, or sending a transaction |
| Bitcoin indexer (mempool.space by default, replaceable) | Your Bitcoin addresses, transactions you have signed | When using Bitcoin features |
| Safe Transaction Service (api.safe.global) | Vault address, pending transactions and signatures | Only when using the multisig vault |
| The AI service you configure | What you type to the assistant; wallet data it looks up, such as balances, activity and shortened addresses; full addresses only after you allow it; text of web pages you allow it to read | Only when you enable and use the assistant |
| Websites you allow the assistant to read | An ordinary web request | When you approve access, or read from an origin you previously trusted |

These third parties see your IP address, as any website would, and handle data under their own privacy policies. Transactions on a blockchain are public and cannot be deleted.

Your recovery phrase, private keys and password are never sent to any of the parties above.

### Websites you visit

The extension exposes a standard wallet interface to web pages so that sites can ask to connect. The wallet provider script does not read page content or record browsing history. The optional assistant can retrieve web content you authorize and send it to your configured AI provider. A site can see your account address only after you explicitly approve it.

Your configured AI API key is sent to your chosen AI provider to authenticate requests. If you enable assistant HTTP submissions, POST request content is sent to the selected endpoint after confirmation. Connected websites receive account addresses after connection approval, and signatures or signed transactions only after the required wallet confirmation. Third-party retention follows their own policies. Exported backups and public blockchain records remain after uninstalling.

### What we do not do

- We do not sell user data. Data is shared only to provide the user-requested features described above.
- We do not use data for advertising, profiling, credit-worthiness or lending.
- We do not run usage analytics or crash reporting.
- No human can read your data on our side, because we never receive it.

### Limited Use statement

PQ Wallet's use of user data adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements. Data is used only to provide the extension's single purpose as a wallet.

### Children

This product is not directed at children under 13.

### Changes

We will update this page and its effective date when the policy changes. Material changes to data handling will be prominently disclosed inside the extension.

---

## 中文

生效日期：2026-12-10
开发者：SynboTech
联系方式：tech@synbo.io

### 一句话

PQ Wallet 的开发者不收集、不保存、不出售你的任何数据。我们没有服务器，没有账号系统，没有统计和广告代码。

### 只存在你设备上的数据

- 助记词、私钥：用你的密码加密后存在浏览器本地。钱包不会将它们发送给外部服务。你主动导出的助记词或备份需要自行保护。
- 钱包密码：不保存明文，不传出。
- 账户地址、收款人名单、交易记录、网络设置、界面设置。
- 与 AI 助手的对话、AI 生成的页面、你填的 AI 服务地址和密钥。

卸载插件或清除浏览器数据会删除以上全部内容。

### 钱包工作时会发给第三方的数据

钱包要查余额、发交易，就必须和区块链网络通信。这些请求从你的浏览器直接发出，不经过我们。

| 发给谁 | 发什么 | 什么时候 |
| --- | --- | --- |
| 区块链节点（默认使用公共节点，例如 publicnode.com、llamarpc.com、各网络官方节点；你可以换成自己的） | 你的账户地址、要查询的合约地址、你签好名的交易 | 查余额、查记录、发交易时 |
| 比特币查询服务（默认 mempool.space，可更换） | 你的比特币地址、你签好名的交易 | 使用比特币功能时 |
| Safe 交易服务（api.safe.global） | 保险箱地址、待签名的交易及签名 | 只有使用多签保险箱时 |
| 你自己配置的 AI 服务 | 你发给助手的话；助手查到的钱包数据，例如余额、交易记录、缩写的地址；你允许后才发完整地址；你允许读取的网页文字 | 只有你启用并使用 AI 助手时 |
| 你允许 AI 读取的网站 | 一次普通的网页请求 | 经你允许，或读取你此前已信任的来源时 |

上述第三方会像任何网站一样看到你的 IP 地址，并按它们各自的隐私政策处理数据。区块链上的交易是公开的，无法删除。

助记词、私钥、密码在任何情况下都不会发给上面任何一方。

### 你访问的网站

插件会在网页里提供一个标准的钱包接口，让网站能请求连接钱包。钱包接口脚本不读取网页内容或记录浏览历史。可选助手可以获取你授权的网页内容，并发送给你配置的 AI 服务。网站只有在你明确同意后才能看到你的账户地址。

你配置的 AI API 密钥会发送给所选 AI 服务以认证请求。启用助手 HTTP 提交后，POST 内容在确认后发送给指定接口。连接网站经批准后可获得账户地址，签名和交易仍需相应确认。第三方按自己的政策保留数据；卸载不会删除导出的备份或公开链上记录。

### 我们不做的事

- 不出售用户数据，仅为上述用户请求的功能传输数据。
- 不把数据用于广告、画像、信用评估或放贷。
- 不做使用统计，不做崩溃上报。
- 没有任何人工查看用户数据的途径，因为我们收不到数据。

### 有限使用声明

PQ Wallet 对用户数据的使用遵守 Chrome 应用商店用户数据政策，包括其中的“有限使用”要求。数据只用于提供钱包这一单一用途。

### 儿童

本产品不面向 13 岁以下儿童。

### 变更

本政策有变化时会更新本页面和生效日期。数据处理方式有实质变化时，会在插件内醒目提示。
