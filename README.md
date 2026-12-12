<p align="center">
  <img src="apps/extension/assets/logo.svg" width="88" alt="PQ Wallet">
</p>

<h1 align="center">PQ Wallet</h1>

<p align="center">Face post-quantum cryptography and AI boldly. Your keys stay in your hands.</p>

<p align="center">
  English · <a href="README.zh-CN.md">中文</a>
</p>

<p align="center">
  <img src="docs/images/banner.png" alt="PQ Wallet" width="760">
</p>

PQ Wallet is a self-custody browser wallet extension (Chrome, Manifest V3) for EVM networks and Bitcoin. It ships NIST-standard post-quantum signature algorithms and an AI assistant that can look and propose, but never approve.

> [!NOTE]
> Post-quantum credentials and the post-quantum vault are experimental. Please do your own security review and judgment before use, and try them on a testnet first. Regular accounts use the existing Ethereum and Bitcoin signature schemes.

## Get it

| Channel | Status |
| --- | --- |
| Chrome Web Store | Coming soon (the link will be added once the listing is approved) |
| GitHub Releases | [Download](https://github.com/Hydoria/PQ-Wallet/releases), with SHA-256 checksums |
| Build from source | See [Build from source](#build-from-source) |

**Whichever channel you use, check the version and hashes** to confirm that what you installed was built from the public source in this repository. See [Verify the package](#verify-the-package). Every Chrome Web Store update is published on GitHub Releases with the same version number and checksums.

## Screenshots

| | |
| --- | --- |
| ![Assets](docs/images/en/1.png) | ![Confirmation window](docs/images/en/2.png) |
| **Your keys stay with you**: the recovery phrase and private keys are encrypted on this device only. Ethereum, Bitcoin, multiple accounts. | **Check every transaction**: a separate confirmation window shows the recipient, amount, maximum fee, simulation result and risk level. |
| ![AI assistant](docs/images/en/3.png) | ![Post-quantum credentials](docs/images/en/4.png) |
| **The AI assistant only looks and proposes**: balances, approvals, dry runs. You always approve. | **Ready for the post-quantum era**: credentials and a multisig vault using NIST post-quantum algorithms such as ML-DSA. |
| ![Popup](docs/images/en/5.png) | |
| **One click away**: send, receive and check history in the popup. Light/dark and Chinese/English at any time. | |

The network in the screenshots is a local test chain; balances are test data.

## Features

**Your keys stay in your hands**
- The recovery phrase and private keys are stored only on your device, encrypted with your password (Argon2id + AES-256-GCM).
- No servers, no sign-up, no data collection.
- Optional system verification (Touch ID, Windows Hello, etc.) for every approval.

**Networks**
- Ethereum, BNB Smart Chain (BNB), Base, Optimism, Arbitrum and their testnets; add any other EVM network yourself.
- Bitcoin, including testnet, with PSBT import and export.
- Hydoria (native ledger and EVM domain). Developer notes (Chinese): [docs/hydoria/接入指南.md](docs/hydoria/接入指南.md).
- Multiple accounts, saved recipients, activity history, token management.

**Check every transaction**
- Transfers, approvals and signature requests from websites are spelled out in a separate confirmation window and simulated before sending.
- First-time recipients, unlimited approvals and look-alike addresses are clearly flagged.
- Review and revoke approvals you have granted (ERC-20, NFT approval-for-all, Permit2).
- A security log records every signature and approval.

**AI assistant (optional, off by default)**
- Works only after you enter your own AI service URL and key.
- Checks balances and approvals, dry-runs transfers, explains transactions, checks addresses and tokens.
- Proposes, never approves: you approve every transfer yourself in the confirmation window.
- Asks before reading any web page. Your recovery phrase, private keys and password are never sent to the AI service.

**Post-quantum (experimental)**
- NIST-standard post-quantum signatures such as ML-DSA (FIPS 204). Derive post-quantum credentials from your recovery phrase and export public keys.
- Post-quantum multisig vault built on Safe: each member signs with ML-DSA and several signatures are needed to move funds. Currently deployed on the Sepolia testnet.
- The signing core is written in Rust and runs as WebAssembly inside the extension; key algorithms are cross-checked against two independent implementations.

**Connecting to websites**
- Provides the standard Ethereum wallet interface (EIP-1193). A site sees your address only after you approve it.

## How to use

1. **Install** from the Chrome Web Store (once listed), or download the zip from GitHub Releases and load it:
   1. Unzip `pq-wallet-x.y.z.zip` into a folder you will keep.
   2. Open `chrome://extensions` and turn on **Developer mode** (top right).
   3. Click **Load unpacked** and choose that folder.
2. **Create or import a wallet**: the welcome page opens on first launch. Set a password, then create a new wallet (write the 12 words down on paper and keep them safe) or import an existing recovery phrase. If you forget the password, only the recovery phrase can restore the wallet.
3. **Send and receive**: click the PQ Wallet icon in the toolbar to open the popup, or open the full wallet page from it. Sending opens the confirmation window; check it before approving.
4. **Connect to websites**: click "Connect wallet" on a site that supports Ethereum wallets and approve in the window that appears. Manage connected sites under **Connected sites**.
5. **AI assistant (optional)**: enter the AI service URL, model and key in **Settings**, then open the AI assistant from the sidebar.
6. **Post-quantum features (optional)**: generate credentials under **Post-quantum credentials**; open the post-quantum vault from the assets page (try it on a testnet first).

## Verify the package

Every GitHub Release includes:

- `pq-wallet-x.y.z.zip`: **the same file** that was submitted to the Chrome Web Store.
- `SHA256SUMS.txt`: the SHA-256 of the zip and of every file inside it.

**1. Check the downloaded zip**

```bash
# macOS / Linux
shasum -a 256 pq-wallet-0.1.0.zip
```

```powershell
# Windows PowerShell
Get-FileHash pq-wallet-0.1.0.zip -Algorithm SHA256
```

The output must match the value on the release page and in `SHA256SUMS.txt`.

**2. Check a copy installed from the Chrome Web Store**

The store repackages extensions, so compare files one by one instead of the zip hash:

1. In `chrome://extensions`, note PQ Wallet's version and ID, and download the zip with **the same version** from GitHub Releases.
2. Find the install folder:
   - macOS: `~/Library/Application Support/Google/Chrome/Default/Extensions/<ID>/<version>_0/`
   - Windows: `%LOCALAPPDATA%\Google\Chrome\User Data\Default\Extensions\<ID>\<version>_0\`
   - Linux: `~/.config/google-chrome/Default/Extensions/<ID>/<version>_0/`
3. From this repository, run (Node.js 18+):

   ```bash
   node tools/verify-extension.mjs "<install folder>" pq-wallet-0.1.0.zip
   ```

   `MATCH` means the store copy is file-for-file identical to the release. The `_metadata/` folder and the `key` / `update_url` fields that the store adds to `manifest.json` are ignored.

If the version is not on GitHub Releases, or the check fails, do not use it and please report it in [Issues](https://github.com/Hydoria/PQ-Wallet/issues).

## Build from source

Requirements:

- Rust (pinned by `rust-toolchain.toml`; rustup installs it automatically) and `wasm-bindgen-cli 0.2.130` (`cargo install wasm-bindgen-cli --version 0.2.130 --locked`)
- Node.js 22 and pnpm 10 (`corepack enable`)

```bash
pnpm install --frozen-lockfile
cd apps/extension
pnpm build:all          # builds the Rust/WASM core, then the extension
# output: apps/extension/.output/chrome-mv3/
```

Builds are reproducible: the same commit and toolchain produce byte-identical files in different directories (`bash tools/repro-build.sh` builds twice in two paths and compares). You can also compare your own build with a release:

```bash
node tools/verify-extension.mjs apps/extension/.output/chrome-mv3 pq-wallet-0.1.0.zip
```

Tests:

```bash
cargo test --workspace                       # Rust
cd contracts && forge test                   # contracts (Foundry; run bash deps.sh first)
cd apps/extension && pnpm vitest run         # extension unit tests
```

## Repository layout

| Path | Contents |
| --- | --- |
| `apps/extension` | Browser extension (WXT, React, Manifest V3) |
| `crates/` | Rust core: canonical encoding, crypto interfaces and implementations (classic and post-quantum), key vault, signer, EVM and Bitcoin, WASM bindings |
| `contracts/` | Solidity: post-quantum vault owner adapter and factory, deploy scripts and tests; `vendor/` holds the pinned third-party ML-DSA verifier |
| `schemas/` | JSON Schemas for core data structures |
| `tests/vectors/` | Test vectors; fetch NIST ACVP vectors with `bash tools/fetch-vectors.sh` |
| `tools/` | Build, reproducible-build check and package verification scripts |
| `docs/` | Public docs and images |

## Security

Please do not open a public issue for security problems. Report them privately through GitHub's [private vulnerability reporting](https://github.com/Hydoria/PQ-Wallet/security/advisories/new).

## Privacy

PQ Wallet collects no data. See the [privacy policy](PRIVACY.md).

## License

[Apache License 2.0](LICENSE). Third-party code keeps its own license, e.g. `contracts/vendor/zknox-ethdilithium` (MIT).

This software is provided "as is", without warranty of any kind.
