# PQ Wallet Backup 3.1

[Chinese design and recovery model](../docs/PQ-WALLET-BACKUP-V3.zh-CN.md) · [Deterministic CBOR schema](format.cddl)

## Offline use

Use a trusted offline device and a verified copy of the tool. Open the single
`PQ-Wallet-Offline.html` file locally. No server, wallet, extension or CDN is
required. Select a backup or choose mnemonic input. Check the scope, choose a
new backup password, confirm it, and optionally add a **public** hint. Select
the new download and enter its password again to verify the exact saved bytes.
Keep the original until a separate restore succeeds. Store multiple copies on
separate media. Password loss cannot be repaired by parity.

For a damaged file, inspect the gaps before saving. A keys-only source cannot
recover unknown accounts or independent multisig secrets. Data-only archives
cannot sign. To see recovery words offline, verify a file, acknowledge its
scope, re-enter its original password and confirm privacy. The words disappear
after 60 seconds or on hiding the page. JavaScript strings and browser memory
cannot be reliably wiped. Do not use a shared machine.

In the extension, expand **PQ Wallet Backup V3.1** under settings or under
file recovery during onboarding. Only an empty wallet can be initialized.
Recovery creates a fresh local vault. Endpoints, sessions, pending transactions,
AI data and external keys are excluded. Public network identities, token
descriptors, recipients, multisig packages and derivation history are kept
in an encrypted archive and carried into subsequent V3.1 exports. No
automatic activation, balance discovery, or on-chain verification is performed.
Both export formats use the same snapshot. Encrypted JSON separates inactive
records under `quarantine` inside the sealed payload. Older readers can ignore
this field. Retain the original and use an updated reader. Reconfigure services
and independently verify recipients and signers.

## Build from repository root

Install the repository Rust toolchain, wasm32-unknown-unknown, the matching
wasm-bindgen CLI, Node and pnpm. With dependencies cached, use offline mode
for both package managers. The HTML builder compiles the recovery library
alone. The extension does not include the offline reveal binding.

```sh
pnpm install --frozen-lockfile
cargo build --locked --release -p pqw-backup
target/release/pqw-recovery self-test
node recovery/build.mjs
(cd dist/recovery && shasum -a 256 -c SHA256SUMS.txt)
pnpm --filter @pqw/extension build:all
```

The checksum detects changed bytes only if the checksum itself is trusted.
Local builds are unsigned. Keep the source, lockfiles and a known-good
binary with the backup. Do not download tools suggested by a password hint.

### Terminal

Passwords, the optional hint and mnemonic are prompted privately. Supply only
paths as arguments. Type `yes` after checking the scope. The CLI keeps
addresses private by default. Save into a directory controlled by you.

```sh
target/release/pqw-recovery encrypt - new.pqwbackup
target/release/pqw-recovery inspect new.pqwbackup
target/release/pqw-recovery verify new.pqwbackup
target/release/pqw-recovery recover damaged.pqwbackup recovered.pqwbackup
target/release/pqw-recovery migrate old.json migrated.pqwbackup
```

Exit codes are 0 for verified scope, 2 for partial/data-only, 3 for authentication
or password/hint failure, 4 for unsupported input, 5 for I/O, 6 for cancellation,
7 for limits and 8 for conflict. Inspect only examines unverified public fields
on binary backups. File writes use a private temporary file, fsync, closed-file
readback, exact byte comparison, reauthentication and no-clobber persistence.

## Recovery granularity and provenance

New backups normally store accounts and safes individually. Address books
with at most 128 contacts also get one record per contact.
For larger address books, batch size is ceil(contact count / 128), capped at
32. If finer grouping exceeds the size limits, the writer retries with
legacy batches of 64. A lost record affects its entire batch. Existing files
keep their original layout until re-encrypted. Smaller records cost space.
The two-account, 65-contact regression fixture grows from 432 to 1,872 KiB.

The encrypted wallet handoff and quarantine retain the original scope in
`recoveryScope`. The extension carries it into binary and encrypted JSON
exports. Adding settings to a keys-only restore does not recover missing
history. If an older extension already discarded the original scope,
restore from the original file to preserve it.

Direct mnemonic, V1 and new or replacement keystore imports retain keys-only
provenance. A same-wallet keystore password change preserves the existing scope.
BTC paths keep the largest observed count. Safe paths use chain, address and
member index. Conflicting Hydoria identities for one chain ID block export.

New passwords follow the wallet policy, including checks for common passwords,
sequences and repeated characters. Existing passwords remain readable. Both
the CLI and browser reject public hints containing the original or new password.
Avoid all sensitive information in hints.

## Interoperability

The registered suite is 1. Revision 1 stores the library version in `app`.
File ID and salt are arrays of unsigned octets. Empty hint/address means hidden.
The core uses a 16 or 32 byte BIP-39 entropy string, or zero bytes for
data-only. Manifest offsets start immediately **after** the manifest. IDs
are 1-based. Each row includes the batch length. Dependency rules are fixed
by record kind. Types 1–8 follow the design document. Type 9 carries BTC
network/account/script/change ranges, Hydoria identity pins and Safe member
indices. EVM uses the wallet's existing derivation version 1, account range
0–19. BTC uses BIP-84 or BIP-86 with p2wpkh or p2tr. Chain pins remain
untrusted until checked against independent chain configuration. All JSON
migration and wallet handoff limits also apply (6 MiB envelope, 4 MiB
sealed plaintext, 1 MiB legacy MAC input). No silent trimming to capacity.

```sh
cargo test --locked -p pqw-backup
PQW_TEST_CLI=1 node --test recovery/offline.test.mjs recovery/roundtrip.test.mjs
node recovery/vector.mjs
python3 -B recovery/reference.py
```

The Python checker needs argon2-cffi, cbor2, cryptography and eth-account.
It is scoped to the public fixture and rejects any other file. The fixture
uses eleven copies of the word abandon followed by about, public test
password `backup-密码-123456`, hint `家庭保险箱`, and input octets 0 through 79.
Never store funds on this account. Rust and WASM must match the SHA3-512
in the checker. Python independently verifies all three wrapped keys and
cores, the EVM address, manifest, data frames, slot tags and all parity bytes.
It uses row reduction, independent of the Rust interpolation implementation.

For a local macOS or Linux archive run `bash recovery/package.sh`. It places
the host CLI, portable HTML, license, notes and checksums under `dist/recovery`
and creates a tarball in `dist`. Rebuild with the same locked toolchain for
another host. The package script does not sign or upload anything. Run it
last because the HTML-only builder emits a checksum for the HTML alone.

The POSIX terminal test needs pexpect. After generating the public vector,
run `python3 -B recovery/terminal_test.py` from the repository root.
