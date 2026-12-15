# Hydoria wallet phase 1 — local acceptance

The wallet uses the browser SDK from Hydoria-Exchange 0143909e6. The matching
bundle digest is in apps/extension/vendor/hydoria-sdk/README.md. The node
repository was on codex/market-lifecycle-v2-20261215 at integration time.

## Reproduce

Run from the wallet repository root with the WASM package built.

```sh
pnpm typecheck:ext
pnpm build:ext
pnpm --filter @pqw/extension test
node --test apps/extension/tests/e2e/hydoria.e2e.test.mjs
pnpm test:ext
```

On 2026-12-15 all 16 Hydoria browser cases passed with an isolated browser
profile and an SDK-backed mock gateway. Coverage includes chain identity,
single-key restrictions, receive address, local history isolation, signed
Native transfers, Spot and Perp owner frames, EVM return simulation and
confirmation, and missing gas policy. The mock charges one gas unit per
successful Native control to exercise accounting. It does not measure
real gas usage. The EVM return test rejects the transaction at confirmation.

## Public testnet gate

The planned consensus ID 68796901 and EVM ID 34353456 come from
config/genesis/genesis-68796901.json in Hydoria-Exchange. They are not
sufficient to establish chain identity. The available genesis README
describes the old 68796900 deployment as incompatible with this model.

Before enabling a preset, obtain the published chain domain, protocol
domain, native asset ID, direct HTTPS gateway and follower RPC. Match
the gateway domains, NIR4 and RPC chain ID, check advancing heights and
the active CHR1NGP1 policy. On funded disposable accounts verify the
Native fee cap against a receipt, both sides of each domain move, and
final Native credit after the EVM receipt. Restart with a pending request
and match the recovered action ID. These live checks remain open.
