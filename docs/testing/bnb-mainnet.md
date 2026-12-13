# BNB Smart Chain support

Implemented on `codex/bnb-mainnet`.

## Network behavior

- Mainnet: chain ID 56 (`0x38`), native BNB, BscScan.
- Testnet: chain ID 97 (`0x61`), native tBNB, hidden until test networks are enabled.
- Uses the existing EVM account and derivation path: the same account retains its `0x` address across Ethereum and BSC.
- Separate network IDs isolate balances, token lists, transaction history and AI conversation scopes.
- BEP-20 tokens use the existing ERC-20 metadata, transfer and allowance implementation.
- BSC supports type-2 transactions with zero base fee (BEP-226). If priority-fee discovery is unavailable, query `eth_gasPrice` instead of using Ethereum's fixed fallback.
- Maximum native transfer reserves the estimated gas limit times maximum fee. It is a quote; confirmation recomputes the transaction and can reject insufficient balance if fees or contract behavior change.
- Maximum token transfer preserves the token's full precision.
- Replacing a built-in RPC retains explorer metadata and the built-in mainnet/testnet classification.
- Switching an EVM network/account remounts asset and transfer views so stale data and pending form state cannot carry into the new selection.

## Verification

The BSC end-to-end test runs a local Anvil chain with chain ID 56 and zero base fee. It exercises onboarding, receive address, BNB maximum amount, signing/broadcast/receipt/report, BEP-20 metadata and transfer, dApp chain switching, allowance approval/revocation, personal signatures and popup display. No BNB mainnet transaction is sent.

Public RPC checks confirmed the advertised chain IDs and `Access-Control-Allow-Origin: *` on both configured mainnet and both testnet endpoints. Mainnet returned `baseFeePerGas: 0x0`, with gas price and priority fee of 50,000,000 wei at the time of checking. Public endpoints can change or rate-limit requests.

## Scope

This provides standard EVM account support. It does not deploy post-quantum vault contracts on BSC, add swaps/bridges/staking, or introduce a full-history indexer. Approval discovery retains the existing explicit partial-coverage response when public RPCs reject historical log queries.

## References

- https://docs.bnbchain.org/bnb-smart-chain/developers/json_rpc/json-rpc-endpoint/
- https://docs.bnbchain.org/bnb-smart-chain/developers/wallet-configuration/
- https://github.com/bnb-chain/BEPs/blob/master/BEPs/BEP226.md

## Final validation results

- Extension unit tests: **135 passed** across 15 files (`pnpm --filter @pqw/extension test`).
- Complete local browser suite: **90 passed, 0 failed, 0 skipped** in 433.4 seconds (`pnpm --filter @pqw/extension test:e2e`). Includes the final BSC allowance/revocation and chain-switching checks.
- Rust workspace: **82 passed, 0 failed, 1 ignored** across 36 unit/integration/doc-test result groups (`cargo test --workspace`). The ignored test is the existing timing benchmark.
- Solidity: **22 passed, 0 failed** across 3 suites (`forge test`).
- Python schema regression: **2 passed**. `jsonschema` was installed in a temporary virtual environment; project dependencies were not changed.
- TypeScript typecheck, Rust formatting, Clippy, WASM/extension build, and `git diff --check`: passed.
- The browser suite initially waited indefinitely for the text of a nonexistent error alert in its PQ self-test. The assertion now reads that text only when an alert exists; the complete suite was rerun successfully.

### Optional external tests (not included in the local pass totals)

- Real AI provider suite: 3 tests skipped because provider configuration was not supplied.
- Optional Sepolia live suite: 2 checks passed before the run was interrupted/cancelled; the remaining live vault workflow was not validated. This is not a successful live acceptance run.
- BSC public mainnet/testnet validation was read-only. Actual BNB mainnet or BSC testnet transfers were not performed. The chain-56 local test provides signing, execution and receipt evidence without spending real BNB.

The existing release ZIP and GitHub/Chrome releases were not modified. These changes are recorded on the development branch; publishing is a separate step.
