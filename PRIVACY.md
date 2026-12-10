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
