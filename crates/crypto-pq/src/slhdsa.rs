//! SLH-DSA（FIPS 205，无状态哈希签名）：RustCrypto slh-dsa（默认）与 fips205（备用）。
//!
//! - 12 个参数集（SHA2/SHAKE × 128/192/256 × s/f）全部支持。安全性只依赖哈希函数，
//!   是格密码（ML-DSA、FN-DSA）之外的“第二条腿”；代价是签名大（7.8–49 KB）、`s` 参数集签名慢。
//! - 密钥：FIPS 205 需要 SK.seed、SK.prf、PK.seed 各 n 字节（n = 16/24/32），由 32 字节种子
//!   经 [`crate::expand_seed`]（标签 `slh-keygen`）展开为 3n 字节，依次取用。两个实现共用此展开。
//! - 签名：纯模式加上下文（FIPS 205 算法 22）。签名随机数取前 n 字节作为 opt_rand（hedged）；
//!   全零签名随机数表示确定性签名（opt_rand = PK.seed，FIPS 205 §9.2）。
use alloc::vec::Vec;
use crypto_api::*;

use crate::{FixedRng, PLATFORM, check_sig_input, expand_seed};

pub const SUITE_SLH_DSA_SHA2_128S: &str = "sig/slh-dsa-sha2-128s/fips205/pure-hedged/v1";
pub const SUITE_SLH_DSA_SHA2_128F: &str = "sig/slh-dsa-sha2-128f/fips205/pure-hedged/v1";
pub const SUITE_SLH_DSA_SHA2_192S: &str = "sig/slh-dsa-sha2-192s/fips205/pure-hedged/v1";
pub const SUITE_SLH_DSA_SHA2_192F: &str = "sig/slh-dsa-sha2-192f/fips205/pure-hedged/v1";
pub const SUITE_SLH_DSA_SHA2_256S: &str = "sig/slh-dsa-sha2-256s/fips205/pure-hedged/v1";
pub const SUITE_SLH_DSA_SHA2_256F: &str = "sig/slh-dsa-sha2-256f/fips205/pure-hedged/v1";
pub const SUITE_SLH_DSA_SHAKE_128S: &str = "sig/slh-dsa-shake-128s/fips205/pure-hedged/v1";
pub const SUITE_SLH_DSA_SHAKE_128F: &str = "sig/slh-dsa-shake-128f/fips205/pure-hedged/v1";
pub const SUITE_SLH_DSA_SHAKE_192S: &str = "sig/slh-dsa-shake-192s/fips205/pure-hedged/v1";
pub const SUITE_SLH_DSA_SHAKE_192F: &str = "sig/slh-dsa-shake-192f/fips205/pure-hedged/v1";
pub const SUITE_SLH_DSA_SHAKE_256S: &str = "sig/slh-dsa-shake-256s/fips205/pure-hedged/v1";
pub const SUITE_SLH_DSA_SHAKE_256F: &str = "sig/slh-dsa-shake-256f/fips205/pure-hedged/v1";

/// 全部 SLH-DSA 套件，以及对应的 ACVP 参数集名。
pub const SLH_DSA_SUITES: &[(&str, &str)] = &[
    (SUITE_SLH_DSA_SHA2_128S, "SLH-DSA-SHA2-128s"),
    (SUITE_SLH_DSA_SHA2_128F, "SLH-DSA-SHA2-128f"),
    (SUITE_SLH_DSA_SHA2_192S, "SLH-DSA-SHA2-192s"),
    (SUITE_SLH_DSA_SHA2_192F, "SLH-DSA-SHA2-192f"),
    (SUITE_SLH_DSA_SHA2_256S, "SLH-DSA-SHA2-256s"),
    (SUITE_SLH_DSA_SHA2_256F, "SLH-DSA-SHA2-256f"),
    (SUITE_SLH_DSA_SHAKE_128S, "SLH-DSA-SHAKE-128s"),
    (SUITE_SLH_DSA_SHAKE_128F, "SLH-DSA-SHAKE-128f"),
    (SUITE_SLH_DSA_SHAKE_192S, "SLH-DSA-SHAKE-192s"),
    (SUITE_SLH_DSA_SHAKE_192F, "SLH-DSA-SHAKE-192f"),
    (SUITE_SLH_DSA_SHAKE_256S, "SLH-DSA-SHAKE-256s"),
    (SUITE_SLH_DSA_SHAKE_256F, "SLH-DSA-SHAKE-256f"),
];

const KEYGEN_LABEL: &[u8] = b"slh-keygen";

const fn all_ops(suite_id: &'static str) -> SuiteSupport {
    SuiteSupport {
        suite_id,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    }
}

const SUITES: &[SuiteSupport] = &[
    all_ops(SUITE_SLH_DSA_SHA2_128S),
    all_ops(SUITE_SLH_DSA_SHA2_128F),
    all_ops(SUITE_SLH_DSA_SHA2_192S),
    all_ops(SUITE_SLH_DSA_SHA2_192F),
    all_ops(SUITE_SLH_DSA_SHA2_256S),
    all_ops(SUITE_SLH_DSA_SHA2_256F),
    all_ops(SUITE_SLH_DSA_SHAKE_128S),
    all_ops(SUITE_SLH_DSA_SHAKE_128F),
    all_ops(SUITE_SLH_DSA_SHAKE_192S),
    all_ops(SUITE_SLH_DSA_SHAKE_192F),
    all_ops(SUITE_SLH_DSA_SHAKE_256S),
    all_ops(SUITE_SLH_DSA_SHAKE_256F),
];

/// 按套件分派到两个库的对应参数集：`$f!(RustCrypto 类型, fips205 模块)`。
macro_rules! dispatch {
    ($suite:expr, $f:ident) => {
        match $suite {
            SUITE_SLH_DSA_SHA2_128S => $f!(slh_dsa::Sha2_128s, slh_dsa_sha2_128s),
            SUITE_SLH_DSA_SHA2_128F => $f!(slh_dsa::Sha2_128f, slh_dsa_sha2_128f),
            SUITE_SLH_DSA_SHA2_192S => $f!(slh_dsa::Sha2_192s, slh_dsa_sha2_192s),
            SUITE_SLH_DSA_SHA2_192F => $f!(slh_dsa::Sha2_192f, slh_dsa_sha2_192f),
            SUITE_SLH_DSA_SHA2_256S => $f!(slh_dsa::Sha2_256s, slh_dsa_sha2_256s),
            SUITE_SLH_DSA_SHA2_256F => $f!(slh_dsa::Sha2_256f, slh_dsa_sha2_256f),
            SUITE_SLH_DSA_SHAKE_128S => $f!(slh_dsa::Shake128s, slh_dsa_shake_128s),
            SUITE_SLH_DSA_SHAKE_128F => $f!(slh_dsa::Shake128f, slh_dsa_shake_128f),
            SUITE_SLH_DSA_SHAKE_192S => $f!(slh_dsa::Shake192s, slh_dsa_shake_192s),
            SUITE_SLH_DSA_SHAKE_192F => $f!(slh_dsa::Shake192f, slh_dsa_shake_192f),
            SUITE_SLH_DSA_SHAKE_256S => $f!(slh_dsa::Shake256s, slh_dsa_shake_256s),
            SUITE_SLH_DSA_SHAKE_256F => $f!(slh_dsa::Shake256f, slh_dsa_shake_256f),
            _ => Err(CryptoError::UnsupportedSuite),
        }
    };
}

fn is_zero(b: &[u8]) -> bool {
    b.iter().all(|x| *x == 0)
}

// ---------------------------------------------------------------------------
// RustCrypto slh-dsa（默认实现）

mod rc {
    use super::*;
    use slh_dsa::{ParameterSet, Signature as RcSig, SigningKey, VerifyingKey};
    use zeroize::Zeroizing;

    /// 参数集的 n（16/24/32）= 公钥长度 / 2。
    fn n_of(suite: &str) -> Result<usize, CryptoError> {
        crate::info(suite)
            .map(|i| i.public_key_len / 2)
            .ok_or(CryptoError::UnsupportedSuite)
    }

    fn signing_key<P: ParameterSet>(
        suite: &str,
        seed: &[u8; 32],
    ) -> Result<SigningKey<P>, CryptoError> {
        let n = n_of(suite)?;
        let mut buf = Zeroizing::new([0u8; 96]);
        expand_seed(suite, KEYGEN_LABEL, seed, &mut buf[..3 * n]);
        Ok(SigningKey::<P>::slh_keygen_internal(
            &buf[..n],
            &buf[n..2 * n],
            &buf[2 * n..3 * n],
        ))
    }

    pub fn keygen<P: ParameterSet>(suite: &str, seed: &[u8; 32]) -> Result<Vec<u8>, CryptoError> {
        let sk = signing_key::<P>(suite, seed)?;
        let vk: &VerifyingKey<P> = sk.as_ref();
        Ok(vk.to_vec())
    }

    pub fn sign<P: ParameterSet>(
        suite: &str,
        seed: &[u8; 32],
        msg: &[u8],
        ctx: &[u8],
        rnd: &[u8; 32],
    ) -> Result<Vec<u8>, CryptoError> {
        let n = n_of(suite)?;
        let sk = signing_key::<P>(suite, seed)?;
        let opt_rand = if is_zero(rnd) { None } else { Some(&rnd[..n]) };
        sk.try_sign_with_context(msg, ctx, opt_rand)
            .map(|s| s.to_vec())
            .map_err(|_| CryptoError::InvalidInput)
    }

    pub fn verify<P: ParameterSet>(
        pk: &[u8],
        msg: &[u8],
        ctx: &[u8],
        sig: &[u8],
    ) -> Result<VerifyOutcome, CryptoError> {
        let vk = VerifyingKey::<P>::try_from(pk).map_err(|_| CryptoError::MalformedEncoding)?;
        let sig = RcSig::<P>::try_from(sig).map_err(|_| CryptoError::MalformedEncoding)?;
        Ok(match vk.try_verify_with_context(msg, ctx, &sig) {
            Ok(()) => VerifyOutcome::Valid,
            Err(_) => VerifyOutcome::Invalid,
        })
    }
}

pub struct RustCryptoSlhDsa {
    desc: ProviderDescriptor,
}

impl Default for RustCryptoSlhDsa {
    fn default() -> Self {
        Self {
            desc: ProviderDescriptor {
                provider_id: "rustcrypto-slh-dsa",
                implementation_version: "0.2.0",
                platform: PLATFORM,
                suites: SUITES,
            },
        }
    }
}

impl SignatureProvider for RustCryptoSlhDsa {
    fn descriptor(&self) -> &ProviderDescriptor {
        &self.desc
    }

    fn keygen_from_seed(
        &self,
        suite: &SuiteId,
        seed: SecretSeed,
    ) -> Result<(KeyHandle, PublicKey), CryptoError> {
        let s = suite.as_str();
        let e = seed.expose();
        macro_rules! go {
            ($p:ty, $m:ident) => {
                rc::keygen::<$p>(s, e)
            };
        }
        let pk = dispatch!(s, go)?;
        Ok((KeyHandle::new(suite.clone(), seed), PublicKey(pk)))
    }

    fn sign(
        &self,
        key: &KeyHandle,
        input: &SignatureInput,
        rnd: &SigningRandomness,
    ) -> Result<Signature, CryptoError> {
        check_sig_input(key.suite(), input)?;
        let s = key.suite().as_str();
        let e = key.seed().expose();
        let (m, c, r) = (&input.message[..], &input.context[..], rnd.expose());
        macro_rules! go {
            ($p:ty, $m:ident) => {
                rc::sign::<$p>(s, e, m, c, r)
            };
        }
        dispatch!(s, go).map(Signature)
    }

    fn verify(
        &self,
        suite: &SuiteId,
        pk: &PublicKey,
        input: &SignatureInput,
        sig: &Signature,
    ) -> Result<VerifyOutcome, CryptoError> {
        check_sig_input(suite, input)?;
        let (m, c) = (&input.message[..], &input.context[..]);
        macro_rules! go {
            ($p:ty, $m:ident) => {
                rc::verify::<$p>(&pk.0, m, c, &sig.0)
            };
        }
        dispatch!(suite.as_str(), go)
    }
}

// ---------------------------------------------------------------------------
// fips205（备用实现）

pub struct Fips205SlhDsa {
    desc: ProviderDescriptor,
}

impl Default for Fips205SlhDsa {
    fn default() -> Self {
        Self {
            desc: ProviderDescriptor {
                provider_id: "fips205",
                implementation_version: "0.5.0",
                platform: PLATFORM,
                suites: SUITES,
            },
        }
    }
}

macro_rules! f205_keygen {
    ($s:expr, $seed:expr, $m:ident) => {{
        use fips205::traits::{KeyGen, SerDes};
        use fips205::$m as F;
        const N: usize = F::N;
        let mut buf = zeroize::Zeroizing::new([0u8; 3 * N]);
        expand_seed($s, KEYGEN_LABEL, $seed, &mut buf[..]);
        let mut a = zeroize::Zeroizing::new([0u8; N]);
        let mut b = zeroize::Zeroizing::new([0u8; N]);
        let mut c = [0u8; N];
        a.copy_from_slice(&buf[..N]);
        b.copy_from_slice(&buf[N..2 * N]);
        c.copy_from_slice(&buf[2 * N..]);
        let (pk, _sk) = F::KG::keygen_from_seed(&a, &b, &c);
        Ok::<(Vec<u8>, F::PrivateKey), CryptoError>((pk.into_bytes().to_vec(), _sk))
    }};
}

impl SignatureProvider for Fips205SlhDsa {
    fn descriptor(&self) -> &ProviderDescriptor {
        &self.desc
    }

    fn keygen_from_seed(
        &self,
        suite: &SuiteId,
        seed: SecretSeed,
    ) -> Result<(KeyHandle, PublicKey), CryptoError> {
        let s = suite.as_str();
        let e = seed.expose();
        macro_rules! go {
            ($p:ty, $m:ident) => {
                f205_keygen!(s, e, $m).map(|(pk, _)| pk)
            };
        }
        let pk = dispatch!(s, go)?;
        Ok((KeyHandle::new(suite.clone(), seed), PublicKey(pk)))
    }

    fn sign(
        &self,
        key: &KeyHandle,
        input: &SignatureInput,
        rnd: &SigningRandomness,
    ) -> Result<Signature, CryptoError> {
        check_sig_input(key.suite(), input)?;
        let s = key.suite().as_str();
        let e = key.seed().expose();
        let r = rnd.expose();
        macro_rules! go {
            ($p:ty, $m:ident) => {{
                use fips205::traits::Signer;
                use fips205::$m as F;
                let (_pk, sk) = f205_keygen!(s, e, $m)?;
                let hedged = !is_zero(r);
                let blocks: [&[u8]; 1] = [&r[..F::N]];
                let mut rng = FixedRng::new(&blocks);
                sk.try_sign_with_rng(&mut rng, &input.message, &input.context, hedged)
                    .map(|sig| sig.to_vec())
                    .map_err(|_| CryptoError::InvalidInput)
            }};
        }
        dispatch!(s, go).map(Signature)
    }

    fn verify(
        &self,
        suite: &SuiteId,
        pk: &PublicKey,
        input: &SignatureInput,
        sig: &Signature,
    ) -> Result<VerifyOutcome, CryptoError> {
        check_sig_input(suite, input)?;
        macro_rules! go {
            ($p:ty, $m:ident) => {{
                use fips205::traits::{SerDes, Verifier};
                use fips205::$m as F;
                let pkb: [u8; F::PK_LEN] =
                    pk.0.as_slice()
                        .try_into()
                        .map_err(|_| CryptoError::MalformedEncoding)?;
                let sigb: [u8; F::SIG_LEN] = sig
                    .0
                    .as_slice()
                    .try_into()
                    .map_err(|_| CryptoError::MalformedEncoding)?;
                let pk = F::PublicKey::try_from_bytes(pkb)
                    .map_err(|_| CryptoError::MalformedEncoding)?;
                Ok(if pk.verify(&input.message, &sigb, &input.context) {
                    VerifyOutcome::Valid
                } else {
                    VerifyOutcome::Invalid
                })
            }};
        }
        dispatch!(suite.as_str(), go)
    }
}

/// 测试用：直接按 FIPS 205 的 SK.seed、SK.prf、PK.seed 生成公钥（ACVP keyGen 向量）。
#[doc(hidden)]
pub fn pk_from_seeds(
    suite: &str,
    sk_seed: &[u8],
    sk_prf: &[u8],
    pk_seed: &[u8],
    backup: bool,
) -> Result<Vec<u8>, CryptoError> {
    macro_rules! go {
        ($p:ty, $m:ident) => {{
            if backup {
                use fips205::traits::{KeyGen, SerDes};
                use fips205::$m as F;
                let a: [u8; F::N] = sk_seed.try_into().map_err(|_| CryptoError::InvalidInput)?;
                let b: [u8; F::N] = sk_prf.try_into().map_err(|_| CryptoError::InvalidInput)?;
                let c: [u8; F::N] = pk_seed.try_into().map_err(|_| CryptoError::InvalidInput)?;
                let (pk, _sk) = F::KG::keygen_from_seed(&a, &b, &c);
                Ok(pk.into_bytes().to_vec())
            } else {
                let n = crate::info(suite)
                    .map(|i| i.public_key_len / 2)
                    .unwrap_or(0);
                if sk_seed.len() != n || sk_prf.len() != n || pk_seed.len() != n {
                    return Err(CryptoError::InvalidInput);
                }
                let sk = slh_dsa::SigningKey::<$p>::slh_keygen_internal(sk_seed, sk_prf, pk_seed);
                let vk: &slh_dsa::VerifyingKey<$p> = sk.as_ref();
                Ok(vk.to_vec())
            }
        }};
    }
    dispatch!(suite, go)
}
