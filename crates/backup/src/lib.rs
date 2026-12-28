//! PQ Wallet binary backup revision 1. No network or wallet storage access.
use aes_gcm::{
    Aes256Gcm, KeyInit, Nonce,
    aead::{Aead, Payload},
};
use key_vault::{Mnemonic, UnlockedVault};
use serde_json::{Value as J, json};
use sha3::{Digest, Sha3_512};
use wallet_encoding::{Value as V, decode_with_limit, encode};
use zeroize::Zeroizing;
mod container;
mod legacy;
mod records;
mod stripe;
pub use container::inspect;
pub type R<T> = Result<T, &'static str>;
pub const LIMIT: usize = 64 << 20;
const AUTH: &str = "AUTH_OR_DAMAGE";
const BAD: &str = "UNSUPPORTED";
const BIG: &str = "LIMIT";
const CONFLICT: &str = "CONFLICT";
const MAGIC: &str = "PQWBK3R1";
const TYPES: [&str; 10] = [
    "manifest",
    "accounts",
    "networks",
    "recipients",
    "tokens",
    "settings",
    "pqCredentials",
    "safeVaults",
    "gaps",
    "paths",
];
fn check(ok: bool) -> R<()> {
    if ok { Ok(()) } else { Err(BAD) }
}
fn size(ok: bool) -> R<()> {
    if ok { Ok(()) } else { Err(BIG) }
}
fn hash(b: &[u8]) -> Vec<u8> {
    Sha3_512::digest(b).to_vec()
}
fn val(j: &J, d: u8) -> R<V> {
    size(d <= 16)?;
    Ok(match j {
        J::String(s) => V::Text(s.clone()),
        J::Bool(b) => V::Bool(*b),
        J::Number(n) => V::Int(n.as_i64().ok_or(BAD)?),
        J::Array(a) => V::Array(a.iter().map(|x| val(x, d + 1)).collect::<R<_>>()?),
        J::Object(m) => V::Map(
            m.iter()
                .map(|(k, x)| Ok((k.clone(), val(x, d + 1)?)))
                .collect::<R<_>>()?,
        ),
        _ => return Err(BAD),
    })
}
fn pack(j: &J) -> R<Vec<u8>> {
    Ok(encode(&val(j, 0)?))
}
fn unpack(b: &[u8]) -> R<J> {
    fn conv(v: V, d: u8) -> R<J> {
        size(d <= 16)?;
        Ok(match v {
            V::Text(s) => s.into(),
            V::Int(i) => i.into(),
            V::Bool(b) => b.into(),
            V::Array(a) => J::Array(a.into_iter().map(|x| conv(x, d + 1)).collect::<R<_>>()?),
            V::Map(m) => J::Object(
                m.into_iter()
                    .map(|(k, x)| Ok((k, conv(x, d + 1)?)))
                    .collect::<R<_>>()?,
            ),
            _ => return Err(BAD),
        })
    }
    conv(decode_with_limit(b, b.len()).map_err(|_| BAD)?, 0)
}
fn address(u: &UnlockedVault, i: u32) -> R<String> {
    let k = u.evm_signing_key(i).map_err(|_| BAD)?;
    Ok(
        chain_evm::address_from_pubkey(&k.verifying_key().to_sec1_bytes())
            .map_err(|_| BAD)?
            .to_checksum(None),
    )
}
fn password(p: &str) -> R<()> {
    // Mirror apps/extension/lib/password.ts for new secrets only.
    let chars: Vec<_> = p.chars().collect();
    if !(12..=256).contains(&chars.len()) {
        return Err("PASSWORD");
    }
    let distinct = chars
        .iter()
        .map(|c| c.to_lowercase().to_string())
        .collect::<std::collections::BTreeSet<_>>();
    if distinct.len() < 6 {
        return Err("PASSWORD_WEAK");
    }
    let mut run = 1;
    let mut prev = None;
    for pair in chars.windows(2) {
        let delta = pair[1] as i32 - pair[0] as i32;
        run = if delta.abs() == 1 && (prev.is_none_or(|d| d == delta)) {
            run + 1
        } else {
            1
        };
        if run * 2 > chars.len() {
            return Err("PASSWORD_WEAK");
        }
        prev = Some(delta);
    }
    let core: String = p
        .to_lowercase()
        .chars()
        .filter(char::is_ascii_lowercase)
        .collect();
    const COMMON: &[&str] = &[
        "password",
        "passw0rd",
        "qwerty",
        "qwertyuiop",
        "asdfghjkl",
        "zxcvbnm",
        "iloveyou",
        "admin",
        "welcome",
        "letmein",
        "abc123",
        "abcdef",
        "abcdefg",
        "abcdefgh",
        "monkey",
        "dragon",
        "football",
        "baseball",
        "sunshine",
        "princess",
        "starwars",
        "whatever",
        "trustno1",
        "bitcoin",
        "ethereum",
        "crypto",
        "wallet",
        "metamask",
    ];
    if COMMON.iter().any(|x| core == *x || core == x.repeat(2)) {
        return Err("PASSWORD_WEAK");
    }
    Ok(())
}
fn hint_ok(s: &str) -> bool {
    s.is_empty()||(!s.trim().is_empty() && s.len()<=240 && s.chars().count()<=80 && !s.chars().any(|c|c.is_control()||matches!(c,'\u{061c}'|'\u{200e}'..='\u{200f}'|'\u{2028}'..='\u{202e}'|'\u{2066}'..='\u{2069}')))
}
fn empty() -> J {
    json!({"accounts":[],"networks":[],"recipients":[],"tokens":[],"settings":[],"pqCredentials":[],"safeVaults":[],"gaps":[],"paths":[]})
}
pub struct Backup {
    vault: Option<UnlockedVault>,
    meta: J,
    data: J,
    repaired: usize,
}
impl Backup {
    pub fn phrase(words: &str) -> R<Self> {
        let u = UnlockedVault::from_mnemonic(Mnemonic::parse(words).map_err(|_| BAD)?);
        Self::new(u, empty(), 1, "keys")
    }
    fn new(u: UnlockedVault, data: J, n: usize, scope: &str) -> R<Self> {
        size((1..=20).contains(&n))?;
        let addresses = (0..n)
            .map(|i| address(&u, i as u32))
            .collect::<R<Vec<_>>>()?;
        let meta = json!({"derivation":1,"language":"en","scope":scope,"addresses":addresses,"pq":data["pqCredentials"],"paths":data["paths"]});
        let b = Self {
            vault: Some(u),
            meta,
            data,
            repaired: 0,
        };
        b.validate()?;
        Ok(b)
    }
    fn validate(&self) -> R<()> {
        size(
            TYPES[1..]
                .iter()
                .filter_map(|k| self.data[k].as_array())
                .map(Vec::len)
                .sum::<usize>()
                <= 65536,
        )?;
        if !self.partial()
            && (self.meta["pq"] != self.data["pqCredentials"]
                || self.meta["paths"] != self.data["paths"])
        {
            return Err(CONFLICT);
        }
        if let Some(u) = &self.vault {
            let paths = self.meta["paths"].as_array().ok_or(BAD)?;
            for row in paths {
                match row["family"].as_str() {
                    Some("btc") => {
                        let fields: Vec<_> = row["path"].as_str().ok_or(BAD)?.split('/').collect();
                        check(
                            fields.len() == 4
                                && matches!(
                                    fields[0],
                                    "bitcoin" | "testnet" | "signet" | "regtest"
                                )
                                && fields[1].parse::<u32>().is_ok_and(|i| i < 20)
                                && matches!(fields[2], "p2wpkh" | "p2tr")
                                && matches!(fields[3], "0" | "1")
                                && row["count"].as_u64().is_some_and(|i| i <= 0x80000000),
                        )?;
                    }
                    Some("hydoria") => check(
                        row["evmChainId"].is_u64()
                            && row["chainDomain"].is_string()
                            && row["protocolDomain"].is_string(),
                    )?,
                    Some("safe") => check(row["index"].as_u64().is_some_and(|i| i < 256))?,
                    _ => return Err(BAD),
                }
            }
            check(
                self.meta["derivation"] == 1
                    && self.meta["language"] == "en"
                    && matches!(self.meta["scope"].as_str(), Some("keys" | "wallet")),
            )?;
            let a = self.meta["addresses"].as_array().ok_or(BAD)?;
            size((1..=20).contains(&a.len()))?;
            for (i, x) in a.iter().enumerate() {
                if *x != address(u, i as u32)? {
                    return Err(CONFLICT);
                }
            }
            let mut seen = std::collections::BTreeSet::new();
            for x in self.data["accounts"].as_array().ok_or(BAD)? {
                let i = x["index"].as_u64().ok_or(BAD)?;
                if i >= a.len() as u64
                    || !seen.insert(i)
                    || !x["address"]
                        .as_str()
                        .ok_or(BAD)?
                        .eq_ignore_ascii_case(a[i as usize].as_str().ok_or(BAD)?)
                {
                    return Err(CONFLICT);
                }
            }
        }
        Ok(())
    }
    pub fn open(raw: &[u8], p: &str) -> R<Self> {
        size(raw.len() <= LIMIT)?;
        if raw.iter().find(|b| !b.is_ascii_whitespace()) == Some(&b'{')
            && !raw.windows(8).any(|b| b == MAGIC.as_bytes())
        {
            legacy::read(raw, p)
        } else {
            container::read(raw, p)
        }
    }
    pub fn partial(&self) -> bool {
        self.vault.is_none() || self.data["gaps"].as_array().is_none_or(|x| !x.is_empty())
    }
    pub fn report(&self) -> J {
        let mut counts = json!({});
        for k in &TYPES[1..] {
            counts[k] = json!(self.data[k].as_array().map(Vec::len))
        }
        let status = if self.vault.is_none() {
            "data-only"
        } else if self.partial() {
            "partial"
        } else if self.meta["scope"] == "keys" {
            "keys-only"
        } else if self.repaired > 0 {
            "repaired"
        } else {
            "complete"
        };
        json!({
            "status":status, "damaged":self.repaired,
            "derived":self.meta["addresses"].as_array().map_or(0,Vec::len),
            "counts":counts, "gaps":self.data["gaps"], "scope":self.meta["scope"],
            "excluded":["rpc","explorer","sessions","externalKeys","history","apiKeys"]
        })
    }
    pub fn encrypt_from(
        &self,
        source: &str,
        p: &str,
        hint: &str,
        public: bool,
        random: &[u8],
    ) -> R<Vec<u8>> {
        if !source.is_empty() && hint.contains(source) {
            return Err("HINT");
        }
        self.encrypt(p, hint, public, random)
    }
    pub fn encrypt(&self, p: &str, hint: &str, public: bool, random: &[u8]) -> R<Vec<u8>> {
        password(p)?;
        if !hint_ok(hint)
            || hint
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .parse::<bip39::Mnemonic>()
                .is_ok()
            || hint.contains(p)
            || self
                .vault
                .as_ref()
                .is_some_and(|u| hint.contains(u.mnemonic_for_backup().as_str()))
        {
            return Err("HINT");
        }
        check(random.len() == 80)?;
        let raw = container::write(self, p, hint, public, random)?;
        let again = Self::open(&raw, p)?;
        if again.repaired != 0
            || again.meta != self.meta
            || again.data != self.data
            || again.vault.is_some() != self.vault.is_some()
        {
            return Err(CONFLICT);
        }
        Ok(raw)
    }
    pub fn wallet(&self, p: &str, random: &[u8]) -> R<String> {
        legacy::wallet(self, p, random)
    }
}
#[cfg(test)]
mod tests;

/// The caller supplies fresh entropy from the operating system for every write.
pub fn convert(
    bytes: &[u8],
    source: String,
    password: String,
    hint: &str,
    public: bool,
    operation: &str,
    random: Vec<u8>,
) -> R<Vec<u8>> {
    let source = Zeroizing::new(source);
    let password = Zeroizing::new(password);
    let random = Zeroizing::new(random);
    let b = if operation == "phrase" || operation == "check-phrase" {
        Backup::phrase(&source)
    } else {
        Backup::open(bytes, &source)
    }?;
    match operation {
        "verify" | "check-phrase" => Ok(b.report().to_string().into_bytes()),
        "wallet" => b.wallet(&password, &random).map(String::into_bytes),
        "phrase" | "encrypt" => b.encrypt_from(&source, &password, hint, public, &random),
        _ => Err(BAD),
    }
}

#[cfg(all(feature = "offline", target_arch = "wasm32"))]
mod offline;
