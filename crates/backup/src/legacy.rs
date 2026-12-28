//! Adapter to the existing encrypted JSON envelope. Never store the old vault in a binary backup.
use super::*;
use base64::{Engine, engine::general_purpose::STANDARD as B64};
use key_vault::{EncryptedVault, EntropySource, KdfParams};
use subtle::ConstantTimeEq;
const LABEL: &str = "wallet-backup-v3";
fn decode(s: &J) -> R<Vec<u8>> {
    B64.decode(s.as_str().ok_or(BAD)?).map_err(|_| BAD)
}
fn cipher(u: &UnlockedVault) -> R<Aes256Gcm> {
    Aes256Gcm::new_from_slice(u.seal_key(LABEL).as_ref()).map_err(|_| BAD)
}
fn aad() -> R<Vec<u8>> {
    pack(&json!(["pqw-seal/v2", LABEL, ""]))
}
fn parse(bytes: &[u8]) -> R<J> {
    serde_json::from_slice(bytes).map_err(|_| BAD)
}
fn allowed(x: &mut J, fields: &[&str]) -> R<()> {
    x.as_object_mut()
        .ok_or(BAD)?
        .retain(|k, _| fields.contains(&k.as_str()));
    Ok(())
}
pub fn read(raw: &[u8], p: &str) -> R<Backup> {
    size(raw.len() <= 6 << 20)?;
    let mut j = parse(raw)?;
    let ks = j["format"] == "pqw-keystore";
    let v = j["formatVersion"].as_u64().ok_or(BAD)?;
    check(if ks {
        v == 1 && raw.len() <= 16384
    } else {
        j["format"] == "pqw-backup" && (1..=3).contains(&v)
    })?;
    size(j["vault"].as_str().ok_or(BAD)?.len() <= 16384)?;
    let vault = EncryptedVault(decode(&j["vault"])?);
    let u = vault.unlock(p.as_bytes()).map_err(|_| AUTH)?;
    if v == 3 {
        check(j.as_object().ok_or(BAD)?.len() == 4)?;
        let s = decode(&j["sealed"])?;
        check(s.len() >= 29 && s[0] == 2)?;
        let nonce: [u8; 12] = s[1..13].try_into().map_err(|_| BAD)?;
        let text = Zeroizing::new(
            cipher(&u)?
                .decrypt(
                    &Nonce::from(nonce),
                    Payload {
                        msg: &s[13..],
                        aad: &aad()?,
                    },
                )
                .map_err(|_| AUTH)?,
        );
        size(text.len() <= 4 << 20)?;
        let body = parse(&text)?;
        check(
            body["format"] == j["format"]
                && body["formatVersion"] == 2
                && body["vault"] == j["vault"],
        )?;
        j = body;
    } else {
        let sig = j
            .as_object_mut()
            .ok_or(BAD)?
            .remove(if ks { "mac" } else { "integrity" })
            .ok_or(BAD)?;
        let domain = if ks {
            "pqw-keystore-v1"
        } else if v == 1 {
            "pqw-backup-v1"
        } else {
            "pqw-backup-v2"
        };
        let msg = format!("{domain}|{j}");
        let legacy = v == 1 && !ks;
        size(legacy || msg.len() <= 1024 * 1024)?;
        let digest = if legacy {
            use sha2::Digest;
            format!("0x{}", hex::encode(sha2::Sha256::digest(msg.as_bytes())))
        } else {
            hex::encode(u.backup_mac(msg.as_bytes()))
        };
        if sig["alg"] != if legacy { "sha-256" } else { "hmac-sha-256" }
            || !bool::from(
                sig["digest"]
                    .as_str()
                    .ok_or(AUTH)?
                    .as_bytes()
                    .ct_eq(digest.as_bytes()),
            )
        {
            return Err(AUTH);
        }
        if ks {
            check(
                j["address"]
                    .as_str()
                    .ok_or(BAD)?
                    .eq_ignore_ascii_case(&address(&u, 0)?)
                    && j["wordCount"] == u.entropy_bits() / 32 * 3,
            )?;
            return Backup::new(u, empty(), 1, "keys");
        }
    }
    let n = j["accounts"].as_array().ok_or(BAD)?.len().max(1);
    if v == 1 {
        return Backup::new(u, empty(), n, "keys");
    }
    let mut d = empty();
    for k in &TYPES[1..] {
        if let Some(x) = j.get_mut(*k) {
            d[k] = if *k == "settings" {
                json!([x.take()])
            } else {
                check(x.is_array())?;
                x.take()
            };
        }
    }
    // Native JSON keeps inactive records separate from active wallet data.
    // Binary recovery always quarantines both sets on wallet import.
    if v == 3
        && let Some(archive) = j.get("quarantine")
    {
        for (key, rows) in archive.as_object().ok_or(BAD)? {
            check(matches!(
                key.as_str(),
                "networks" | "recipients" | "tokens" | "safeVaults"
            ))?;
            d[key]
                .as_array_mut()
                .ok_or(BAD)?
                .extend(rows.as_array().ok_or(BAD)?.iter().cloned());
        }
    }
    for (k, fields) in [
        ("accounts", &["index", "label", "address"][..]),
        (
            "networks",
            &["id", "chainId", "name", "nativeSymbol", "testnet", "custom"],
        ),
        (
            "tokens",
            &["networkId", "address", "symbol", "decimals", "addedAt"],
        ),
        (
            "paths",
            &[
                "family",
                "path",
                "count",
                "id",
                "kind",
                "evmChainId",
                "chainDomain",
                "protocolDomain",
                "nativeAsset",
                "chainId",
                "address",
                "index",
            ],
        ),
        ("recipients", &["address", "label"]),
        (
            "settings",
            &[
                "idleMinutes",
                "networkId",
                "showTestnets",
                "language",
                "theme",
            ],
        ),
        ("pqCredentials", &["account", "suite", "fingerprint"]),
    ] {
        for x in d[k].as_array_mut().ok_or(BAD)? {
            allowed(x, fields)?
        }
    }
    // Only legacy files produced by the wallet may contain vault packages.
    // A package with a transaction or signatures is not a backup.
    for text in d["safeVaults"].as_array().ok_or(BAD)? {
        let package = parse(text.as_str().ok_or(BAD)?.as_bytes())?;
        check(
            package["type"] == "pqw-safe-tx"
                && package["v"] == 1
                && package["tx"].is_null()
                && package["signatures"] == json!([])
                && package["vault"].is_object(),
        )?;
    }
    // Provenance is authenticated inside the sealed payload. A restored
    // keys-only wallet also has accounts and preferences, so never infer it.
    let scope = match j.get("recoveryScope") {
        None => "wallet",
        Some(value) => match value.as_str() {
            Some(scope @ ("keys" | "wallet")) => scope,
            _ => return Err(BAD),
        },
    };
    Backup::new(u, d, n, scope)
}
struct Random<'a>(&'a [u8]);
impl EntropySource for Random<'_> {
    fn fill(&mut self, out: &mut [u8]) {
        let (a, b) = self.0.split_at(out.len());
        out.copy_from_slice(a);
        self.0 = b
    }
}
pub fn wallet(b: &Backup, p: &str, r: &[u8]) -> R<String> {
    password(p)?;
    check(r.len() == 40)?;
    let u = b.vault.as_ref().ok_or("NO_KEYS")?;
    let m = Mnemonic::parse(&u.mnemonic_for_backup()).map_err(|_| BAD)?;
    let vault = B64.encode(
        EncryptedVault::create(&m, p.as_bytes(), KdfParams::DEFAULT, &mut Random(&r[..28]))
            .map_err(|_| BAD)?
            .0,
    );
    let mut body = b.data.clone();
    let accounts = b.meta["addresses"]
        .as_array()
        .ok_or(BAD)?
        .iter()
        .enumerate()
        .map(|(i, a)| {
            body["accounts"]
                .as_array()
                .and_then(|xs| xs.iter().find(|x| x["index"] == i))
                .cloned()
                .unwrap_or_else(|| json!({"index":i,"address":a,"label":""}))
        })
        .collect::<Vec<_>>();
    body["accounts"] = J::Array(accounts);
    body["paths"] = b.meta["paths"].clone();
    body["pqCredentials"] = b.meta["pq"].clone();
    body["settings"] = body["settings"].get(0).cloned().unwrap_or(json!({}));
    body["vault"] = json!(vault);
    body["format"] = json!("pqw-backup");
    body["formatVersion"] = json!(2);
    body["recoveryScope"] = b.meta["scope"].clone();
    body["offlineRecovery"] = json!(true);
    let text = body.to_string();
    size(text.len() <= 4 << 20)?;
    let nonce: [u8; 12] = r[28..].try_into().map_err(|_| BAD)?;
    let mut sealed = vec![2];
    sealed.extend(nonce);
    sealed.extend(
        cipher(u)?
            .encrypt(
                &Nonce::from(nonce),
                Payload {
                    msg: text.as_bytes(),
                    aad: &aad()?,
                },
            )
            .map_err(|_| BAD)?,
    );
    Ok(
        json!({"format":"pqw-backup","formatVersion":3,"vault":vault,"sealed":B64.encode(sealed)})
            .to_string(),
    )
}
