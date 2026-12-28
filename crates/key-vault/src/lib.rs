//! 密钥库（架构 §7.3、§8；ADR-001、ADR-008 草案）。
//!
//! - 助记词：BIP-39，24 词（256 位熵）。v1 不使用 BIP-39 口令（第 25 个词）。
//! - 经典密钥：BIP-32 / BIP-44，以太坊路径 `m/44'/60'/0'/0/{index}`，与主流钱包互通。
//! - PQ 种子：HKDF-SHA-512，从同一主种子按套件、账户做域分离派生（ADR-008 草案）。
//! - 保存：Argon2id 派生密钥，AES-256-GCM 加密助记词熵；文件头作为附加认证数据，
//!   篡改任何参数（包括调低 KDF 成本）都会导致解密失败。
//! - 所有秘密在离开作用域时清零；本模块不提供导出私钥的接口。
#![no_std]
extern crate alloc;

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use alloc::{collections::BTreeMap, string::String, vec, vec::Vec};
use crypto_api::{SecretSeed, SuiteId};
use wallet_encoding::{Value, decode_with_limit, encode};
use zeroize::{Zeroize, Zeroizing};

pub use k256;

/// 密钥库文件格式标识与版本。
pub const FORMAT: &str = "pqw-vault";
pub const FORMAT_VERSION: i64 = 1;
pub const KDF_SUITE: &str = "kdf/argon2id/rfc9106/std/v1";
pub const AEAD_SUITE: &str = "aead/aes-256-gcm/sp800-38d/std/v1";
/// PQ 种子派生的 HKDF salt（ADR-008 草案）。
pub const PQ_DERIVATION_SALT: &[u8] = b"pqw/derivation/v1";
const MAX_VAULT_BYTES: usize = 4096;

/// Argon2id 参数。上下限用于拒绝恶意或损坏的文件（架构 §8：防止资源耗尽与参数降级）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct KdfParams {
    /// 内存，单位 KiB
    pub m_kib: u32,
    pub t: u32,
    pub p: u32,
}

impl KdfParams {
    /// 默认参数；最终值由 S06（低端设备实测）确定。
    pub const DEFAULT: Self = Self {
        m_kib: 64 * 1024,
        t: 3,
        p: 1,
    };
    /// 下限：OWASP 对 Argon2id 的最低建议（19 MiB，t=2）。
    pub const MIN: Self = Self {
        m_kib: 19 * 1024,
        t: 2,
        p: 1,
    };
    /// 上限：防止恶意文件耗尽资源。
    pub const MAX: Self = Self {
        m_kib: 1024 * 1024,
        t: 10,
        p: 4,
    };

    pub fn validate(&self) -> Result<(), VaultError> {
        let ok = (Self::MIN.m_kib..=Self::MAX.m_kib).contains(&self.m_kib)
            && (Self::MIN.t..=Self::MAX.t).contains(&self.t)
            && (Self::MIN.p..=Self::MAX.p).contains(&self.p);
        if ok {
            Ok(())
        } else {
            Err(VaultError::KdfParamsOutOfBounds)
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VaultError {
    /// 文件不是有效的规范编码或字段缺失。
    Format,
    /// 不认识的格式版本或套件。
    Unsupported,
    KdfParamsOutOfBounds,
    /// 密码错误或文件被篡改（两者不可区分，避免泄露信息）。
    WrongPasswordOrCorrupted,
    InvalidMnemonic,
    Derivation,
    Internal,
}

/// 宿主提供的安全随机数（架构 §7.1 `SecureEntropy`）。
pub trait EntropySource {
    fn fill(&mut self, buf: &mut [u8]);
}

/// 助记词：只在创建钱包与用户备份时短暂存在。
pub struct Mnemonic(bip39::Mnemonic);

impl Mnemonic {
    /// 生成 24 词助记词。
    pub fn generate(rng: &mut dyn EntropySource) -> Self {
        let mut e = Zeroizing::new([0u8; 32]);
        rng.fill(e.as_mut());
        Self::from_entropy(e.as_ref()).expect("32 字节熵总是有效")
    }

    pub fn from_entropy(entropy: &[u8]) -> Result<Self, VaultError> {
        bip39::Mnemonic::from_entropy(entropy)
            .map(Self)
            .map_err(|_| VaultError::InvalidMnemonic)
    }

    /// 解析用户输入（检查词表与校验和）。只接受 12 或 24 词。
    pub fn parse(words: &str) -> Result<Self, VaultError> {
        let m = bip39::Mnemonic::parse_normalized(words.trim())
            .map_err(|_| VaultError::InvalidMnemonic)?;
        if !matches!(m.word_count(), 12 | 24) {
            return Err(VaultError::InvalidMnemonic);
        }
        Ok(Self(m))
    }

    /// 供用户抄写备份；调用方显示后应尽快丢弃。
    pub fn phrase(&self) -> Zeroizing<String> {
        let mut s = String::new();
        for (i, w) in self.0.words().enumerate() {
            if i > 0 {
                s.push(' ');
            }
            s.push_str(w);
        }
        Zeroizing::new(s)
    }

    fn entropy(&self) -> Zeroizing<Vec<u8>> {
        Zeroizing::new(self.0.to_entropy())
    }

    fn seed(&self) -> Zeroizing<[u8; 64]> {
        Zeroizing::new(self.0.to_seed_normalized(""))
    }
}

/// 加密的密钥库文件（规范编码 v1 字节）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EncryptedVault(pub Vec<u8>);

fn header(params: &KdfParams, salt: &[u8; 16], nonce: &[u8; 12]) -> BTreeMap<String, Value> {
    let mut kdf = BTreeMap::new();
    kdf.insert("alg".into(), Value::Text(KDF_SUITE.into()));
    kdf.insert("m".into(), Value::Int(params.m_kib as i64));
    kdf.insert("t".into(), Value::Int(params.t as i64));
    kdf.insert("p".into(), Value::Int(params.p as i64));
    kdf.insert("salt".into(), Value::Bytes(salt.to_vec()));
    let mut aead = BTreeMap::new();
    aead.insert("alg".into(), Value::Text(AEAD_SUITE.into()));
    aead.insert("nonce".into(), Value::Bytes(nonce.to_vec()));
    let mut h = BTreeMap::new();
    h.insert("format".into(), Value::Text(FORMAT.into()));
    h.insert("formatVersion".into(), Value::Int(FORMAT_VERSION));
    h.insert("kdf".into(), Value::Map(kdf));
    h.insert("aead".into(), Value::Map(aead));
    h
}

fn derive_kek(
    password: &[u8],
    salt: &[u8; 16],
    p: &KdfParams,
) -> Result<Zeroizing<[u8; 32]>, VaultError> {
    p.validate()?;
    let params = argon2::Params::new(p.m_kib, p.t, p.p, Some(32))
        .map_err(|_| VaultError::KdfParamsOutOfBounds)?;
    let a = argon2::Argon2::new(argon2::Algorithm::Argon2id, argon2::Version::V0x13, params);
    let mut out = Zeroizing::new([0u8; 32]);
    a.hash_password_into(password, salt, out.as_mut())
        .map_err(|_| VaultError::Internal)?;
    Ok(out)
}

impl EncryptedVault {
    /// 用密码加密助记词熵。
    pub fn create(
        mnemonic: &Mnemonic,
        password: &[u8],
        params: KdfParams,
        rng: &mut dyn EntropySource,
    ) -> Result<Self, VaultError> {
        let mut salt = [0u8; 16];
        let mut nonce = [0u8; 12];
        rng.fill(&mut salt);
        rng.fill(&mut nonce);
        let kek = derive_kek(password, &salt, &params)?;
        let h = header(&params, &salt, &nonce);
        let aad = encode(&Value::Map(h.clone()));
        let mut secret = BTreeMap::new();
        secret.insert(
            "mnemonicEntropy".into(),
            Value::Bytes(mnemonic.entropy().to_vec()),
        );
        let mut payload = Value::Map(secret);
        let plaintext = Zeroizing::new(encode(&payload));
        if let Value::Map(fields) = &mut payload {
            if let Some(Value::Bytes(bytes)) = fields.get_mut("mnemonicEntropy") {
                bytes.zeroize();
            }
        }
        let cipher = Aes256Gcm::new_from_slice(kek.as_ref()).map_err(|_| VaultError::Internal)?;
        let ct = cipher
            .encrypt(
                &Nonce::from(nonce),
                Payload {
                    msg: plaintext.as_ref(),
                    aad: &aad,
                },
            )
            .map_err(|_| VaultError::Internal)?;
        let mut doc = h;
        doc.insert("ciphertext".into(), Value::Bytes(ct));
        Ok(Self(encode(&Value::Map(doc))))
    }

    /// 读取文件头中的 KDF 参数（不解密）。
    pub fn kdf_params(&self) -> Result<KdfParams, VaultError> {
        Ok(parse(&self.0)?.1)
    }

    /// 解锁。
    pub fn unlock(&self, password: &[u8]) -> Result<UnlockedVault, VaultError> {
        let (h, params, salt, nonce, ct) = parse(&self.0)?;
        let kek = derive_kek(password, &salt, &params)?;
        let aad = encode(&Value::Map(h));
        let cipher = Aes256Gcm::new_from_slice(kek.as_ref()).map_err(|_| VaultError::Internal)?;
        let pt = Zeroizing::new(
            cipher
                .decrypt(
                    &Nonce::from(nonce),
                    Payload {
                        msg: &ct,
                        aad: &aad,
                    },
                )
                .map_err(|_| VaultError::WrongPasswordOrCorrupted)?,
        );
        let v = decode_with_limit(&pt, MAX_VAULT_BYTES).map_err(|_| VaultError::Format)?;
        let Value::Map(mut m) = v else {
            return Err(VaultError::Format);
        };
        let Some(Value::Bytes(mut entropy)) = m.remove("mnemonicEntropy") else {
            return Err(VaultError::Format);
        };
        if !m.is_empty() {
            entropy.zeroize();
            return Err(VaultError::Format);
        }
        let mnemonic = Mnemonic::from_entropy(&entropy);
        entropy.zeroize();
        Ok(UnlockedVault {
            mnemonic: mnemonic?,
        })
    }

    /// 更换密码（或升级 KDF 参数）：用新的盐与 nonce 重新加密。
    pub fn change_password(
        &self,
        old: &[u8],
        new: &[u8],
        params: KdfParams,
        rng: &mut dyn EntropySource,
    ) -> Result<Self, VaultError> {
        let u = self.unlock(old)?;
        Self::create(&u.mnemonic, new, params, rng)
    }
}

type Parsed = (
    BTreeMap<String, Value>,
    KdfParams,
    [u8; 16],
    [u8; 12],
    Vec<u8>,
);

fn parse(bytes: &[u8]) -> Result<Parsed, VaultError> {
    let v = decode_with_limit(bytes, MAX_VAULT_BYTES).map_err(|_| VaultError::Format)?;
    let Value::Map(mut doc) = v else {
        return Err(VaultError::Format);
    };
    let Some(Value::Bytes(ct)) = doc.remove("ciphertext") else {
        return Err(VaultError::Format);
    };
    let h = doc;
    if h.get("format") != Some(&Value::Text(FORMAT.into())) {
        return Err(VaultError::Format);
    }
    if h.get("formatVersion") != Some(&Value::Int(FORMAT_VERSION)) || h.len() != 4 {
        return Err(VaultError::Unsupported);
    }
    let Some(Value::Map(kdf)) = h.get("kdf") else {
        return Err(VaultError::Format);
    };
    let Some(Value::Map(aead)) = h.get("aead") else {
        return Err(VaultError::Format);
    };
    if kdf.get("alg") != Some(&Value::Text(KDF_SUITE.into()))
        || aead.get("alg") != Some(&Value::Text(AEAD_SUITE.into()))
    {
        return Err(VaultError::Unsupported);
    }
    if kdf.len() != 5 || aead.len() != 2 {
        return Err(VaultError::Format);
    }
    let int = |k: &str| match kdf.get(k) {
        Some(Value::Int(i)) => u32::try_from(*i).map_err(|_| VaultError::KdfParamsOutOfBounds),
        _ => Err(VaultError::Format),
    };
    let params = KdfParams {
        m_kib: int("m")?,
        t: int("t")?,
        p: int("p")?,
    };
    params.validate()?;
    let salt: [u8; 16] = match kdf.get("salt") {
        Some(Value::Bytes(b)) => b.as_slice().try_into().map_err(|_| VaultError::Format)?,
        _ => return Err(VaultError::Format),
    };
    let nonce: [u8; 12] = match aead.get("nonce") {
        Some(Value::Bytes(b)) => b.as_slice().try_into().map_err(|_| VaultError::Format)?,
        _ => return Err(VaultError::Format),
    };
    Ok((h, params, salt, nonce, ct))
}

/// 已解锁的密钥库。只提供派生出的签名用密钥句柄，不提供导出接口。
pub struct UnlockedVault {
    mnemonic: Mnemonic,
}

impl UnlockedVault {
    /// 从助记词恢复（导入）。
    pub fn from_mnemonic(m: Mnemonic) -> Self {
        Self { mnemonic: m }
    }

    /// 以太坊账户签名密钥：`m/44'/60'/0'/0/{index}`。
    pub fn evm_signing_key(&self, index: u32) -> Result<k256::ecdsa::SigningKey, VaultError> {
        if index >= 0x8000_0000 {
            return Err(VaultError::Derivation);
        }
        let path: bip32::DerivationPath = alloc::format!("m/44'/60'/0'/0/{index}")
            .parse()
            .map_err(|_| VaultError::Derivation)?;
        let seed = self.mnemonic.seed();
        let xprv = bip32::XPrv::derive_from_path(seed.as_ref(), &path)
            .map_err(|_| VaultError::Derivation)?;
        Ok(xprv.private_key().clone())
    }

    /// Bitcoin 签名密钥：`m/{purpose}'/{coin}'/{account}'/{change}/{index}`（BIP-84 为 84，BIP-86 为 86）。
    pub fn btc_secret_key(
        &self,
        purpose: u32,
        coin: u32,
        account: u32,
        change: u32,
        index: u32,
    ) -> Result<k256::SecretKey, VaultError> {
        if !matches!(purpose, 84 | 86)
            || coin > 1
            || account >= 0x8000_0000
            || change > 1
            || index >= 0x8000_0000
        {
            return Err(VaultError::Derivation);
        }
        let path: bip32::DerivationPath =
            alloc::format!("m/{purpose}'/{coin}'/{account}'/{change}/{index}")
                .parse()
                .map_err(|_| VaultError::Derivation)?;
        let seed = self.mnemonic.seed();
        let xprv = bip32::XPrv::derive_from_path(seed.as_ref(), &path)
            .map_err(|_| VaultError::Derivation)?;
        k256::SecretKey::from_bytes(&xprv.private_key().to_bytes())
            .map_err(|_| VaultError::Derivation)
    }

    /// 按 BIP-32 路径派生 secp256k1 私钥，作为经典签名套件的种子（只供签名器在批准核验后使用）。
    /// 路径须为 BIP-44 形式：前三段（purpose'、coin'、account'）硬化，之后至多两段非硬化。
    pub fn bip32_seed(&self, path: &[u32]) -> Result<SecretSeed, VaultError> {
        const H: u32 = 0x8000_0000;
        if !(3..=5).contains(&path.len())
            || path[..3].iter().any(|p| p & H == 0)
            || path[3..].iter().any(|p| p & H != 0)
        {
            return Err(VaultError::Derivation);
        }
        let mut s = alloc::string::String::from("m");
        for p in path {
            if p & H != 0 {
                s.push_str(&alloc::format!("/{}'", p & !H));
            } else {
                s.push_str(&alloc::format!("/{p}"));
            }
        }
        let dp: bip32::DerivationPath = s.parse().map_err(|_| VaultError::Derivation)?;
        let seed = self.mnemonic.seed();
        let xprv = bip32::XPrv::derive_from_path(seed.as_ref(), &dp)
            .map_err(|_| VaultError::Derivation)?;
        let mut b: [u8; 32] = xprv.private_key().to_bytes().into();
        let out = SecretSeed::from_bytes(b);
        b.zeroize();
        Ok(out)
    }

    /// BIP-32 主公钥（压缩，33 字节）。主密钥指纹 = HASH160(主公钥) 的前 4 字节，用于 PSBT 派生信息。
    pub fn btc_master_pubkey(&self) -> Result<[u8; 33], VaultError> {
        let seed = self.mnemonic.seed();
        let xprv = bip32::XPrv::new(seed.as_ref()).map_err(|_| VaultError::Derivation)?;
        Ok(xprv.public_key().to_bytes())
    }

    /// PQ 套件种子（ADR-008 草案）：
    /// `HKDF-SHA-512(salt = "pqw/derivation/v1", ikm = BIP-39 种子, info = 规范编码(["pqw-pq-seed", suiteId, account]))`，取 32 字节。
    pub fn pq_seed(&self, suite: &SuiteId, account: u32) -> Result<SecretSeed, VaultError> {
        let seed = self.mnemonic.seed();
        let info = encode(&Value::Array(vec![
            Value::Text("pqw-pq-seed".into()),
            Value::Text(suite.as_str().into()),
            Value::Int(account as i64),
        ]));
        let hk = hkdf::Hkdf::<sha2::Sha512>::new(Some(PQ_DERIVATION_SALT), seed.as_ref());
        let mut out = [0u8; 32];
        hk.expand(&info, &mut out)
            .map_err(|_| VaultError::Internal)?;
        let s = SecretSeed::from_bytes(out);
        out.zeroize();
        Ok(s)
    }

    /// 元数据认证码：`HKDF-SHA-256(salt = "pqw/meta-mac/v1", ikm = BIP-39 种子).expand(info = "pqw-meta-mac" ‖ data)`。
    /// 用于保护存放在密钥库之外、但不得被篡改的记录（例如已登记认证器的公钥，ADR-004 §3）。
    pub fn metadata_mac(&self, data: &[u8]) -> [u8; 32] {
        let seed = self.mnemonic.seed();
        let hk = hkdf::Hkdf::<sha2::Sha256>::new(Some(b"pqw/meta-mac/v1"), seed.as_ref());
        let mut info = Vec::with_capacity(12 + data.len());
        info.extend_from_slice(b"pqw-meta-mac");
        info.extend_from_slice(data);
        let mut out = [0u8; 32];
        // 32 字节远小于 HKDF-SHA-256 的输出上限，不会失败
        let _ = hk.expand(&info, &mut out);
        out
    }

    /// 本地小秘密的封装密钥（v2）：
    /// `HKDF-SHA-256(salt = "pqw/seal/v2", ikm = BIP-39 种子).expand(info = 规范编码(["pqw-seal-key", label]))`。
    /// 与 [`Self::metadata_mac`] 使用不同的 salt，密钥与 MAC 不共用同一个 HKDF 实例（审计 L-4）。
    pub fn seal_key(&self, label: &str) -> Zeroizing<[u8; 32]> {
        let seed = self.mnemonic.seed();
        let hk = hkdf::Hkdf::<sha2::Sha256>::new(Some(b"pqw/seal/v2"), seed.as_ref());
        let info = encode(&Value::Array(vec![
            Value::Text("pqw-seal-key".into()),
            Value::Text(label.into()),
        ]));
        let mut out = Zeroizing::new([0u8; 32]);
        // 32 字节远小于 HKDF-SHA-256 的输出上限，不会失败
        let _ = hk.expand(&info, out.as_mut());
        out
    }

    /// 备份文件认证码：`HKDF-SHA-256(salt = "pqw/backup-mac/v1", ikm = BIP-39 种子).expand(info = "pqw-backup-mac" ‖ data)`。
    /// 只有持有同一助记词的人才能算出，替代不带密钥的 SHA-256 校验和（审计 M-2）。
    pub fn backup_mac(&self, data: &[u8]) -> [u8; 32] {
        let seed = self.mnemonic.seed();
        let hk = hkdf::Hkdf::<sha2::Sha256>::new(Some(b"pqw/backup-mac/v1"), seed.as_ref());
        let mut out = [0u8; 32];
        let _ = hk.expand_multi_info(&[b"pqw-backup-mac", data], &mut out);
        out
    }

    /// 重新导出助记词供用户再次备份（需在可信界面、再次验证用户后调用）。
    pub fn mnemonic_for_backup(&self) -> Zeroizing<String> {
        self.mnemonic.phrase()
    }

    /// 助记词熵的位数（12 词 128，24 词 256）。抗量子凭证的实际安全强度不超过它（审计 CORE-05）。
    pub fn entropy_bits(&self) -> u32 {
        (self.mnemonic.0.word_count() as u32) * 32 / 3
    }
}
