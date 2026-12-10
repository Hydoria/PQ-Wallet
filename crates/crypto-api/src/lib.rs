//! 密码 Provider 接口（ADR-001）。
//!
//! Provider 只做密码运算，不知道链、账户、策略或授权；这些由签名器层处理
//! （架构约束：密码层不依赖公链，AI/DApp 不能直接调用底层签名接口）。
#![no_std]
extern crate alloc;

use alloc::{string::String, vec::Vec};
use core::fmt;
use zeroize::{Zeroize, ZeroizeOnDrop};

/// 套件标识，格式 `<原语>/<算法与参数集>/<规格来源>/<模式>/v<版本>`（ADR-001 §2）。
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct SuiteId(String);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SuiteIdError {
    BadFormat,
}

impl SuiteId {
    pub fn parse(s: &str) -> Result<Self, SuiteIdError> {
        let parts: Vec<&str> = s.split('/').collect();
        if parts.len() != 5 {
            return Err(SuiteIdError::BadFormat);
        }
        if !matches!(parts[0], "sig" | "kem" | "aead" | "kdf" | "hash") {
            return Err(SuiteIdError::BadFormat);
        }
        let seg_ok = |p: &str| {
            !p.is_empty()
                && p.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"+.-".contains(&b))
        };
        if !parts[1..4].iter().all(|p| seg_ok(p)) {
            return Err(SuiteIdError::BadFormat);
        }
        let ver = parts[4].strip_prefix('v').ok_or(SuiteIdError::BadFormat)?;
        if ver.is_empty() || ver.starts_with('0') || !ver.bytes().all(|b| b.is_ascii_digit()) {
            return Err(SuiteIdError::BadFormat);
        }
        Ok(Self(String::from(s)))
    }
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for SuiteId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "SuiteId({})", self.0)
    }
}

impl fmt::Display for SuiteId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Platform {
    Wasm,
    Native,
    Hardware,
}

/// 能力（ADR-001 §6）。读取能力永不关闭，不在此列。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Operation {
    Generate,
    Sign,
    Verify,
    /// KEM：向对方公钥封装新的共享密钥。与“签名”同属“产生新的保护”，套件弃用后关闭。
    Encapsulate,
    /// KEM：用私钥解封已有密文。与“历史验证”同属“读取旧数据”，套件弃用后仍保留。
    Decapsulate,
}

impl Operation {
    /// 生命周期表只有三类开关：生成、产生新保护（签名/封装）、读取旧数据（验证/解封）。
    pub fn lifecycle_class(self) -> Operation {
        match self {
            Operation::Encapsulate => Operation::Sign,
            Operation::Decapsulate => Operation::Verify,
            op => op,
        }
    }
}

/// Provider 对某套件声明的能力。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SuiteSupport {
    pub suite_id: &'static str,
    pub can_generate: bool,
    pub can_sign: bool,
    pub can_verify: bool,
}

impl SuiteSupport {
    /// KEM 套件：`can_sign` 表示能封装，`can_verify` 表示能解封。
    pub fn allows(&self, op: Operation) -> bool {
        match op.lifecycle_class() {
            Operation::Generate => self.can_generate,
            Operation::Sign => self.can_sign,
            _ => self.can_verify,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ProviderDescriptor {
    pub provider_id: &'static str,
    /// 依赖库的精确版本。
    pub implementation_version: &'static str,
    pub platform: Platform,
    pub suites: &'static [SuiteSupport],
}

/// 32 字节密钥种子；离开作用域即清零；不实现 Debug/Clone/序列化。
#[derive(Zeroize, ZeroizeOnDrop)]
pub struct SecretSeed([u8; 32]);

impl SecretSeed {
    /// 由密钥库按 DerivationProfile 派生后传入（ADR-008）。调用后请清零来源缓冲区。
    pub fn from_bytes(b: [u8; 32]) -> Self {
        Self(b)
    }
    pub fn expose(&self) -> &[u8; 32] {
        &self.0
    }
}

/// 签名随机数（FIPS 204 的 rnd）。生产中由宿主安全随机数提供；全零即确定性签名（仅测试向量使用）。
#[derive(Zeroize, ZeroizeOnDrop)]
pub struct SigningRandomness([u8; 32]);

impl SigningRandomness {
    pub fn from_bytes(b: [u8; 32]) -> Self {
        Self(b)
    }
    pub fn deterministic() -> Self {
        Self([0u8; 32])
    }
    pub fn expose(&self) -> &[u8; 32] {
        &self.0
    }
}

/// 不透明的私钥句柄。ML-DSA 以种子形式保存，签名时再展开（架构 §4）。
pub struct KeyHandle {
    suite: SuiteId,
    seed: SecretSeed,
}

impl KeyHandle {
    pub fn new(suite: SuiteId, seed: SecretSeed) -> Self {
        Self { suite, seed }
    }
    pub fn suite(&self) -> &SuiteId {
        &self.suite
    }
    pub fn seed(&self) -> &SecretSeed {
        &self.seed
    }
}

impl fmt::Debug for KeyHandle {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "KeyHandle({}, <redacted>)", self.suite)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PublicKey(pub Vec<u8>);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Signature(pub Vec<u8>);

/// 待签输入（架构 §7.2）。`context` 为 FIPS 204 上下文，最多 255 字节。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SignatureInput {
    pub suite_id: SuiteId,
    pub mode: String,
    pub message: Vec<u8>,
    pub context: Vec<u8>,
}

pub const MAX_CONTEXT_LEN: usize = 255;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VerifyOutcome {
    Valid,
    Invalid,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CryptoError {
    /// Provider 不支持该套件。
    UnsupportedSuite,
    /// 套件或实现的生命周期不允许该操作。
    OperationNotAllowed,
    /// 输入与套件不匹配（模式、上下文过长、密钥与套件不一致等）。
    InvalidInput,
    /// 公钥或签名编码错误。
    MalformedEncoding,
    /// 内部错误（不应发生）。
    Internal,
}

/// 签名 Provider（ADR-001 §3）。任何畸形输入返回错误，不得 panic。
pub trait SignatureProvider: Send + Sync {
    fn descriptor(&self) -> &ProviderDescriptor;

    fn supports(&self, suite: &SuiteId, op: Operation) -> bool {
        self.descriptor()
            .suites
            .iter()
            .any(|s| s.suite_id == suite.as_str() && s.allows(op))
    }

    /// 从 32 字节种子确定性生成密钥。
    fn keygen_from_seed(
        &self,
        suite: &SuiteId,
        seed: SecretSeed,
    ) -> Result<(KeyHandle, PublicKey), CryptoError>;

    fn sign(
        &self,
        key: &KeyHandle,
        input: &SignatureInput,
        rnd: &SigningRandomness,
    ) -> Result<Signature, CryptoError>;

    fn verify(
        &self,
        suite: &SuiteId,
        pk: &PublicKey,
        input: &SignatureInput,
        sig: &Signature,
    ) -> Result<VerifyOutcome, CryptoError>;
}

/// KEM 共享密钥（32 字节）；离开作用域即清零；不实现 Debug/Clone。
#[derive(Zeroize, ZeroizeOnDrop)]
pub struct SharedSecret([u8; 32]);

impl SharedSecret {
    pub fn from_bytes(b: [u8; 32]) -> Self {
        Self(b)
    }
    pub fn expose(&self) -> &[u8; 32] {
        &self.0
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KemCiphertext(pub Vec<u8>);

/// 封装随机数（FIPS 203 的 m）。必须来自宿主安全随机数；全零视为调用错误并拒绝。
#[derive(Zeroize, ZeroizeOnDrop)]
pub struct EncapsulationRandomness([u8; 32]);

impl EncapsulationRandomness {
    pub fn from_bytes(b: [u8; 32]) -> Self {
        Self(b)
    }
    pub fn expose(&self) -> &[u8; 32] {
        &self.0
    }
}

/// 密钥封装 Provider（ADR-010）。与签名 Provider 共用套件标识、生命周期与替换流程。
pub trait KemProvider: Send + Sync {
    fn descriptor(&self) -> &ProviderDescriptor;

    fn supports(&self, suite: &SuiteId, op: Operation) -> bool {
        self.descriptor()
            .suites
            .iter()
            .any(|s| s.suite_id == suite.as_str() && s.allows(op))
    }

    /// 从 32 字节种子确定性生成密钥对；返回封装公钥。
    fn keygen_from_seed(
        &self,
        suite: &SuiteId,
        seed: SecretSeed,
    ) -> Result<(KeyHandle, PublicKey), CryptoError>;

    fn encapsulate(
        &self,
        suite: &SuiteId,
        ek: &PublicKey,
        m: &EncapsulationRandomness,
    ) -> Result<(KemCiphertext, SharedSecret), CryptoError>;

    fn decapsulate(&self, key: &KeyHandle, ct: &KemCiphertext)
    -> Result<SharedSecret, CryptoError>;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn suite_id_format() {
        for ok in [
            "sig/ml-dsa-44/fips204/pure-hedged/v1",
            "sig/secp256k1/ecdsa-evm/rsv/v1",
            "kdf/argon2id/rfc9106/std/v1",
            "hash/sha3-256/fips202/std/v12",
        ] {
            assert!(SuiteId::parse(ok).is_ok(), "{ok}");
        }
        for bad in [
            "ML-DSA-44",
            "sig/ml-dsa-44/fips204/v1",
            "sig/ml-dsa-44/fips204/pure/v0",
            "sig/ml-dsa-44/fips204/pure/v01",
            "xyz/a/b/c/v1",
            "sig/ML-DSA/fips204/pure/v1",
            "sig//fips204/pure/v1",
        ] {
            assert!(SuiteId::parse(bad).is_err(), "{bad}");
        }
    }
}
