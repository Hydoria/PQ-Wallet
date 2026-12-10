//! 抗量子密码 Provider（ADR-001、ADR-010）。
//!
//! | 族 | 标准 | 默认实现 | 备用实现 | 模块 |
//! | --- | --- | --- | --- | --- |
//! | ML-DSA-44/65/87 | FIPS 204 | RustCrypto `ml-dsa` | `fips204` | [`mldsa`] |
//! | SLH-DSA（12 个参数集） | FIPS 205 | RustCrypto `slh-dsa` | `fips205` | [`slhdsa`] |
//! | FN-DSA-512/1024 | FIPS 206（尚未发布） | `fn-dsa`（Pornin） | 无 | [`fndsa`] |
//! | ML-KEM-512/768/1024 | FIPS 203 | RustCrypto `ml-kem` | `fips203` | [`mlkem`] |
//!
//! 共同约定：
//! - 私钥一律以 32 字节种子保存（密钥库按 ADR-008 派生，每个套件一个域）；需要更长种子的算法
//!   用 [`expand_seed`] 以套件标识做域分离展开，默认与备用实现共用同一展开，才能交叉核对。
//! - 签名一律“纯”模式加 FIPS 上下文（外部接口 `0x00 ‖ len(ctx) ‖ ctx ‖ M`），不做预哈希。
//! - 随机数一律由宿主提供（不启用任何库的 getrandom），全零签名随机数即确定性签名。
//! - 任何畸形输入返回错误，不得 panic。
#![no_std]
extern crate alloc;

use alloc::vec::Vec;
use crypto_api::*;
use sha3::digest::{ExtendableOutput, Update, XofReader};

pub mod fndsa;
pub mod mldsa;
pub mod mlkem;
pub mod slhdsa;

pub use fndsa::{PorninFnDsa, SUITE_FN_DSA_512, SUITE_FN_DSA_1024};
pub use mldsa::{Fips204MlDsa, RustCryptoMlDsa, SUITE_ML_DSA_44, SUITE_ML_DSA_65, SUITE_ML_DSA_87};
pub use mlkem::{
    Fips203MlKem, RustCryptoMlKem, SUITE_ML_KEM_512, SUITE_ML_KEM_768, SUITE_ML_KEM_1024,
};
pub use slhdsa::{Fips205SlhDsa, RustCryptoSlhDsa, SLH_DSA_SUITES};

pub const MODE_PURE: &str = "pure";

pub(crate) const PLATFORM: Platform = if cfg!(target_arch = "wasm32") {
    Platform::Wasm
} else {
    Platform::Native
};

/// 外部接口的消息前缀 0x00 ‖ len(ctx) ‖ ctx（FIPS 204 算法 2 / FIPS 205 算法 22）。
pub(crate) fn external_prefix(ctx: &[u8]) -> Result<Vec<u8>, CryptoError> {
    if ctx.len() > MAX_CONTEXT_LEN {
        return Err(CryptoError::InvalidInput);
    }
    let mut p = Vec::with_capacity(2 + ctx.len());
    p.push(0u8);
    p.push(ctx.len() as u8);
    p.extend_from_slice(ctx);
    Ok(p)
}

/// 种子展开（ADR-010 §3）：
/// `SHAKE256("pqw/seed-expand/v1" ‖ u8(len(suiteId)) ‖ suiteId ‖ u8(len(label)) ‖ label ‖ seed)`，
/// 读出 `out.len()` 字节。只用于算法要求的种子比 32 字节长（SLH-DSA 的 3n 字节、ML-KEM 的 d‖z）
/// 或需要确定性随机源（FN-DSA 密钥生成）的场合。
pub fn expand_seed(suite: &str, label: &[u8], seed: &[u8; 32], out: &mut [u8]) {
    let mut h = sha3::Shake256::default();
    h.update(b"pqw/seed-expand/v1");
    h.update(&[suite.len() as u8]);
    h.update(suite.as_bytes());
    h.update(&[label.len() as u8]);
    h.update(label);
    h.update(seed);
    h.finalize_xof().read(out);
}

/// 用途：签名或密钥封装。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Signature,
    Kem,
}

/// 套件目录：界面、文档与测试共用的唯一来源。长度均为字节。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SuiteInfo {
    pub suite_id: &'static str,
    pub kind: Kind,
    /// 显示名，如 `ML-DSA-44`。
    pub name: &'static str,
    pub family: &'static str,
    /// NIST 安全类别 1–5。
    pub nist_level: u8,
    /// 规范来源，如 `FIPS 204`；尚未成为标准的写明。
    pub standard: &'static str,
    /// 标准是否已正式发布。
    pub standard_final: bool,
    pub public_key_len: usize,
    /// 签名长度（KEM 为密文长度）。
    pub output_len: usize,
}

#[allow(clippy::too_many_arguments)]
const fn sig(
    suite_id: &'static str,
    name: &'static str,
    family: &'static str,
    nist_level: u8,
    standard: &'static str,
    standard_final: bool,
    public_key_len: usize,
    output_len: usize,
) -> SuiteInfo {
    SuiteInfo {
        suite_id,
        kind: Kind::Signature,
        name,
        family,
        nist_level,
        standard,
        standard_final,
        public_key_len,
        output_len,
    }
}

const fn kem(
    suite_id: &'static str,
    name: &'static str,
    nist_level: u8,
    public_key_len: usize,
    output_len: usize,
) -> SuiteInfo {
    SuiteInfo {
        suite_id,
        kind: Kind::Kem,
        name,
        family: "ML-KEM",
        nist_level,
        standard: "FIPS 203",
        standard_final: true,
        public_key_len,
        output_len,
    }
}

pub const CATALOGUE: &[SuiteInfo] = &[
    sig(
        SUITE_ML_DSA_44,
        "ML-DSA-44",
        "ML-DSA",
        2,
        "FIPS 204",
        true,
        1312,
        2420,
    ),
    sig(
        SUITE_ML_DSA_65,
        "ML-DSA-65",
        "ML-DSA",
        3,
        "FIPS 204",
        true,
        1952,
        3309,
    ),
    sig(
        SUITE_ML_DSA_87,
        "ML-DSA-87",
        "ML-DSA",
        5,
        "FIPS 204",
        true,
        2592,
        4627,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHA2_128S,
        "SLH-DSA-SHA2-128s",
        "SLH-DSA",
        1,
        "FIPS 205",
        true,
        32,
        7856,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHA2_128F,
        "SLH-DSA-SHA2-128f",
        "SLH-DSA",
        1,
        "FIPS 205",
        true,
        32,
        17088,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHA2_192S,
        "SLH-DSA-SHA2-192s",
        "SLH-DSA",
        3,
        "FIPS 205",
        true,
        48,
        16224,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHA2_192F,
        "SLH-DSA-SHA2-192f",
        "SLH-DSA",
        3,
        "FIPS 205",
        true,
        48,
        35664,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHA2_256S,
        "SLH-DSA-SHA2-256s",
        "SLH-DSA",
        5,
        "FIPS 205",
        true,
        64,
        29792,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHA2_256F,
        "SLH-DSA-SHA2-256f",
        "SLH-DSA",
        5,
        "FIPS 205",
        true,
        64,
        49856,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHAKE_128S,
        "SLH-DSA-SHAKE-128s",
        "SLH-DSA",
        1,
        "FIPS 205",
        true,
        32,
        7856,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHAKE_128F,
        "SLH-DSA-SHAKE-128f",
        "SLH-DSA",
        1,
        "FIPS 205",
        true,
        32,
        17088,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHAKE_192S,
        "SLH-DSA-SHAKE-192s",
        "SLH-DSA",
        3,
        "FIPS 205",
        true,
        48,
        16224,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHAKE_192F,
        "SLH-DSA-SHAKE-192f",
        "SLH-DSA",
        3,
        "FIPS 205",
        true,
        48,
        35664,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHAKE_256S,
        "SLH-DSA-SHAKE-256s",
        "SLH-DSA",
        5,
        "FIPS 205",
        true,
        64,
        29792,
    ),
    sig(
        slhdsa::SUITE_SLH_DSA_SHAKE_256F,
        "SLH-DSA-SHAKE-256f",
        "SLH-DSA",
        5,
        "FIPS 205",
        true,
        64,
        49856,
    ),
    sig(
        SUITE_FN_DSA_512,
        "FN-DSA-512",
        "FN-DSA",
        1,
        "FIPS 206（尚未发布）",
        false,
        897,
        666,
    ),
    sig(
        SUITE_FN_DSA_1024,
        "FN-DSA-1024",
        "FN-DSA",
        5,
        "FIPS 206（尚未发布）",
        false,
        1793,
        1280,
    ),
    kem(SUITE_ML_KEM_512, "ML-KEM-512", 1, 800, 768),
    kem(SUITE_ML_KEM_768, "ML-KEM-768", 3, 1184, 1088),
    kem(SUITE_ML_KEM_1024, "ML-KEM-1024", 5, 1568, 1568),
];

pub fn info(suite: &str) -> Option<&'static SuiteInfo> {
    CATALOGUE.iter().find(|i| i.suite_id == suite)
}

/// 签名套件共用的输入检查：套件一致、纯模式、上下文不超过 255 字节。
pub(crate) fn check_sig_input(suite: &SuiteId, input: &SignatureInput) -> Result<(), CryptoError> {
    if &input.suite_id != suite || input.mode != MODE_PURE || input.context.len() > MAX_CONTEXT_LEN
    {
        return Err(CryptoError::InvalidInput);
    }
    Ok(())
}

/// 由给定字节流驱动的确定性随机源（rand_core 0.6），供 fips203/fips205/fn-dsa 的接口使用。
pub(crate) struct ShakeRng(sha3::Shake256Reader);

impl ShakeRng {
    pub(crate) fn new(parts: &[&[u8]]) -> Self {
        let mut h = sha3::Shake256::default();
        for p in parts {
            h.update(&(p.len() as u64).to_le_bytes());
            h.update(p);
        }
        Self(h.finalize_xof())
    }
}

impl rand_core::RngCore for ShakeRng {
    fn next_u32(&mut self) -> u32 {
        let mut b = [0u8; 4];
        self.0.read(&mut b);
        u32::from_le_bytes(b)
    }
    fn next_u64(&mut self) -> u64 {
        let mut b = [0u8; 8];
        self.0.read(&mut b);
        u64::from_le_bytes(b)
    }
    fn fill_bytes(&mut self, dest: &mut [u8]) {
        self.0.read(dest);
    }
    fn try_fill_bytes(&mut self, dest: &mut [u8]) -> Result<(), rand_core::Error> {
        self.0.read(dest);
        Ok(())
    }
}

impl rand_core::CryptoRng for ShakeRng {}

/// 依次输出给定字节块的随机源（fips205 签名时注入 FIPS 205 的 opt_rand，用于与默认实现逐字节对照）。
pub(crate) struct FixedRng<'a> {
    blocks: &'a [&'a [u8]],
    i: usize,
}

impl<'a> FixedRng<'a> {
    pub(crate) fn new(blocks: &'a [&'a [u8]]) -> Self {
        Self { blocks, i: 0 }
    }
}

impl rand_core::RngCore for FixedRng<'_> {
    fn next_u32(&mut self) -> u32 {
        0
    }
    fn next_u64(&mut self) -> u64 {
        0
    }
    fn fill_bytes(&mut self, dest: &mut [u8]) {
        let _ = self.try_fill_bytes(dest);
    }
    fn try_fill_bytes(&mut self, dest: &mut [u8]) -> Result<(), rand_core::Error> {
        match self.blocks.get(self.i) {
            Some(b) if b.len() == dest.len() => {
                dest.copy_from_slice(b);
                self.i += 1;
                Ok(())
            }
            _ => Err(rand_core::Error::from(core::num::NonZeroU32::MIN)),
        }
    }
}

impl rand_core::CryptoRng for FixedRng<'_> {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalogue_ids_parse_and_are_unique() {
        let mut ids: Vec<&str> = CATALOGUE.iter().map(|i| i.suite_id).collect();
        for id in &ids {
            assert!(SuiteId::parse(id).is_ok(), "{id}");
        }
        ids.sort();
        let n = ids.len();
        ids.dedup();
        assert_eq!(ids.len(), n);
        assert_eq!(n, 3 + 12 + 2 + 3);
    }

    #[test]
    fn expand_seed_is_domain_separated() {
        let seed = [7u8; 32];
        let mut a = [0u8; 48];
        let mut b = [0u8; 48];
        let mut c = [0u8; 48];
        expand_seed(SUITE_ML_DSA_44, b"x", &seed, &mut a);
        expand_seed(SUITE_ML_DSA_65, b"x", &seed, &mut b);
        expand_seed(SUITE_ML_DSA_44, b"y", &seed, &mut c);
        assert_ne!(a, b);
        assert_ne!(a, c);
    }
}
