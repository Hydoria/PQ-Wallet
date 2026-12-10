//! ML-DSA（FIPS 204）：RustCrypto ml-dsa（默认）与 fips204（备用）。
//!
//! 纯模式（非 HashML-DSA），外部接口：M' = 0x00 ‖ len(ctx) ‖ ctx ‖ M（FIPS 204 算法 2）。
//! 随机化签名的 rnd 由调用方从宿主安全随机数提供；全零 rnd 即确定性签名（仅用于测试向量）。
use alloc::vec::Vec;
use crypto_api::*;

use crate::{MODE_PURE, PLATFORM, external_prefix};

pub const SUITE_ML_DSA_44: &str = "sig/ml-dsa-44/fips204/pure-hedged/v1";
pub const SUITE_ML_DSA_65: &str = "sig/ml-dsa-65/fips204/pure-hedged/v1";
pub const SUITE_ML_DSA_87: &str = "sig/ml-dsa-87/fips204/pure-hedged/v1";

#[derive(Clone, Copy, PartialEq, Eq)]
enum Param {
    P44,
    P65,
    P87,
}

fn param_of(suite: &SuiteId) -> Result<Param, CryptoError> {
    match suite.as_str() {
        SUITE_ML_DSA_44 => Ok(Param::P44),
        SUITE_ML_DSA_65 => Ok(Param::P65),
        SUITE_ML_DSA_87 => Ok(Param::P87),
        _ => Err(CryptoError::UnsupportedSuite),
    }
}

fn check_input(suite: &SuiteId, input: &SignatureInput) -> Result<Param, CryptoError> {
    let p = param_of(suite)?;
    if &input.suite_id != suite || input.mode != MODE_PURE || input.context.len() > MAX_CONTEXT_LEN
    {
        return Err(CryptoError::InvalidInput);
    }
    Ok(p)
}

// ---------------------------------------------------------------------------
// RustCrypto ml-dsa（默认实现）

const RC_SUITES: &[SuiteSupport] = &[
    SuiteSupport {
        suite_id: SUITE_ML_DSA_44,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
    SuiteSupport {
        suite_id: SUITE_ML_DSA_65,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
    SuiteSupport {
        suite_id: SUITE_ML_DSA_87,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
];

pub struct RustCryptoMlDsa {
    desc: ProviderDescriptor,
}

impl Default for RustCryptoMlDsa {
    fn default() -> Self {
        Self {
            desc: ProviderDescriptor {
                provider_id: "rustcrypto-ml-dsa",
                implementation_version: "0.1.2",
                platform: PLATFORM,
                suites: RC_SUITES,
            },
        }
    }
}

mod rc {
    use super::*;
    use ml_dsa::{
        B32, EncodedSignature, EncodedVerifyingKey, MlDsaParams, Signature as RcSig, SigningKey,
        VerifyingKey,
    };

    pub fn keygen<P: MlDsaParams>(seed: &[u8; 32]) -> Vec<u8> {
        let sk = SigningKey::<P>::from_seed(&B32::from(*seed));
        sk.expanded_key()
            .verifying_key()
            .encode()
            .as_slice()
            .to_vec()
    }

    pub fn sign<P: MlDsaParams>(
        seed: &[u8; 32],
        msg: &[u8],
        ctx: &[u8],
        rnd: &[u8; 32],
    ) -> Result<Vec<u8>, CryptoError> {
        let prefix = external_prefix(ctx)?;
        let sk = SigningKey::<P>::from_seed(&B32::from(*seed));
        let sig = sk
            .expanded_key()
            .sign_internal(&[&prefix, msg], &B32::from(*rnd));
        Ok(sig.encode().as_slice().to_vec())
    }

    pub fn verify<P: MlDsaParams>(
        pk: &[u8],
        msg: &[u8],
        ctx: &[u8],
        sig: &[u8],
    ) -> Result<VerifyOutcome, CryptoError> {
        let pk: &EncodedVerifyingKey<P> =
            pk.try_into().map_err(|_| CryptoError::MalformedEncoding)?;
        let sig: &EncodedSignature<P> =
            sig.try_into().map_err(|_| CryptoError::MalformedEncoding)?;
        let Some(sig) = RcSig::<P>::decode(sig) else {
            return Ok(VerifyOutcome::Invalid);
        };
        let vk = VerifyingKey::<P>::decode(pk);
        Ok(if vk.verify_with_context(msg, ctx, &sig) {
            VerifyOutcome::Valid
        } else {
            VerifyOutcome::Invalid
        })
    }
}

impl SignatureProvider for RustCryptoMlDsa {
    fn descriptor(&self) -> &ProviderDescriptor {
        &self.desc
    }

    fn keygen_from_seed(
        &self,
        suite: &SuiteId,
        seed: SecretSeed,
    ) -> Result<(KeyHandle, PublicKey), CryptoError> {
        let pk = match param_of(suite)? {
            Param::P44 => rc::keygen::<ml_dsa::MlDsa44>(seed.expose()),
            Param::P65 => rc::keygen::<ml_dsa::MlDsa65>(seed.expose()),
            Param::P87 => rc::keygen::<ml_dsa::MlDsa87>(seed.expose()),
        };
        Ok((KeyHandle::new(suite.clone(), seed), PublicKey(pk)))
    }

    fn sign(
        &self,
        key: &KeyHandle,
        input: &SignatureInput,
        rnd: &SigningRandomness,
    ) -> Result<Signature, CryptoError> {
        let p = check_input(key.suite(), input)?;
        let s = key.seed().expose();
        let sig = match p {
            Param::P44 => {
                rc::sign::<ml_dsa::MlDsa44>(s, &input.message, &input.context, rnd.expose())?
            }
            Param::P65 => {
                rc::sign::<ml_dsa::MlDsa65>(s, &input.message, &input.context, rnd.expose())?
            }
            Param::P87 => {
                rc::sign::<ml_dsa::MlDsa87>(s, &input.message, &input.context, rnd.expose())?
            }
        };
        Ok(Signature(sig))
    }

    fn verify(
        &self,
        suite: &SuiteId,
        pk: &PublicKey,
        input: &SignatureInput,
        sig: &Signature,
    ) -> Result<VerifyOutcome, CryptoError> {
        match check_input(suite, input)? {
            Param::P44 => {
                rc::verify::<ml_dsa::MlDsa44>(&pk.0, &input.message, &input.context, &sig.0)
            }
            Param::P65 => {
                rc::verify::<ml_dsa::MlDsa65>(&pk.0, &input.message, &input.context, &sig.0)
            }
            Param::P87 => {
                rc::verify::<ml_dsa::MlDsa87>(&pk.0, &input.message, &input.context, &sig.0)
            }
        }
    }
}

// ---------------------------------------------------------------------------
// fips204（备用实现）

const F_SUITES: &[SuiteSupport] = &[
    SuiteSupport {
        suite_id: SUITE_ML_DSA_44,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
    SuiteSupport {
        suite_id: SUITE_ML_DSA_65,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
    SuiteSupport {
        suite_id: SUITE_ML_DSA_87,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
];

pub struct Fips204MlDsa {
    desc: ProviderDescriptor,
}

impl Default for Fips204MlDsa {
    fn default() -> Self {
        Self {
            desc: ProviderDescriptor {
                provider_id: "fips204",
                implementation_version: "0.5.0",
                platform: PLATFORM,
                suites: F_SUITES,
            },
        }
    }
}

macro_rules! fips_impl {
    ($m:ident) => {
        mod $m {
            use super::*;
            use fips204::traits::{KeyGen, SerDes, Signer, Verifier};
            use fips204::$m as F;

            pub fn keygen(seed: &[u8; 32]) -> Vec<u8> {
                let (pk, _sk) = F::KG::keygen_from_seed(seed);
                pk.into_bytes().to_vec()
            }
            pub fn sign(
                seed: &[u8; 32],
                msg: &[u8],
                ctx: &[u8],
                rnd: &[u8; 32],
            ) -> Result<Vec<u8>, CryptoError> {
                if ctx.len() > MAX_CONTEXT_LEN {
                    return Err(CryptoError::InvalidInput);
                }
                let (_pk, sk) = F::KG::keygen_from_seed(seed);
                sk.try_sign_with_seed(rnd, msg, ctx)
                    .map(|s| s.to_vec())
                    .map_err(|_| CryptoError::Internal)
            }
            pub fn verify(
                pk: &[u8],
                msg: &[u8],
                ctx: &[u8],
                sig: &[u8],
            ) -> Result<VerifyOutcome, CryptoError> {
                let pk: [u8; F::PK_LEN] =
                    pk.try_into().map_err(|_| CryptoError::MalformedEncoding)?;
                let sig: [u8; F::SIG_LEN] =
                    sig.try_into().map_err(|_| CryptoError::MalformedEncoding)?;
                let pk =
                    F::PublicKey::try_from_bytes(pk).map_err(|_| CryptoError::MalformedEncoding)?;
                Ok(if pk.verify(msg, &sig, ctx) {
                    VerifyOutcome::Valid
                } else {
                    VerifyOutcome::Invalid
                })
            }
        }
    };
}
fips_impl!(ml_dsa_44);
fips_impl!(ml_dsa_65);
fips_impl!(ml_dsa_87);

impl SignatureProvider for Fips204MlDsa {
    fn descriptor(&self) -> &ProviderDescriptor {
        &self.desc
    }

    fn keygen_from_seed(
        &self,
        suite: &SuiteId,
        seed: SecretSeed,
    ) -> Result<(KeyHandle, PublicKey), CryptoError> {
        let pk = match param_of(suite)? {
            Param::P44 => ml_dsa_44::keygen(seed.expose()),
            Param::P65 => ml_dsa_65::keygen(seed.expose()),
            Param::P87 => ml_dsa_87::keygen(seed.expose()),
        };
        Ok((KeyHandle::new(suite.clone(), seed), PublicKey(pk)))
    }

    fn sign(
        &self,
        key: &KeyHandle,
        input: &SignatureInput,
        rnd: &SigningRandomness,
    ) -> Result<Signature, CryptoError> {
        let p = check_input(key.suite(), input)?;
        let s = key.seed().expose();
        let sig = match p {
            Param::P44 => ml_dsa_44::sign(s, &input.message, &input.context, rnd.expose())?,
            Param::P65 => ml_dsa_65::sign(s, &input.message, &input.context, rnd.expose())?,
            Param::P87 => ml_dsa_87::sign(s, &input.message, &input.context, rnd.expose())?,
        };
        Ok(Signature(sig))
    }

    fn verify(
        &self,
        suite: &SuiteId,
        pk: &PublicKey,
        input: &SignatureInput,
        sig: &Signature,
    ) -> Result<VerifyOutcome, CryptoError> {
        match check_input(suite, input)? {
            Param::P44 => ml_dsa_44::verify(&pk.0, &input.message, &input.context, &sig.0),
            Param::P65 => ml_dsa_65::verify(&pk.0, &input.message, &input.context, &sig.0),
            Param::P87 => ml_dsa_87::verify(&pk.0, &input.message, &input.context, &sig.0),
        }
    }
}

#[cfg(test)]
mod acvp_siggen {
    //! ACVP sigGen 向量只提供展开后的私钥，不提供种子，无法走公开接口；
    //! 这里用同一个 `external_prefix` 直接驱动底层库，验证前缀构造与签名正确。
    extern crate std;
    use super::*;
    use ml_dsa::{B32, ExpandedSigningKey};
    use std::format;

    fn h(v: &serde_json::Value) -> Vec<u8> {
        hex::decode(v.as_str().unwrap_or("")).unwrap()
    }

    fn run<P: ml_dsa::MlDsaParams>(ps: &str) -> usize {
        let path = format!(
            "{}/../../tests/vectors/acvp/ml-dsa/ML-DSA-sigGen-FIPS204.json",
            env!("CARGO_MANIFEST_DIR")
        );
        let txt =
            std::fs::read_to_string(&path).expect("缺少 ACVP 向量，先运行 tools/fetch-vectors.sh");
        let d: serde_json::Value = serde_json::from_str(&txt).unwrap();
        let mut n = 0;
        for g in d["testGroups"].as_array().unwrap() {
            if g["parameterSet"] != ps
                || g["signatureInterface"] != "external"
                || g["preHash"] != "pure"
            {
                continue;
            }
            for t in g["tests"].as_array().unwrap() {
                let sk = h(&t["sk"]);
                let rnd: [u8; 32] = if t.get("rnd").is_some() {
                    h(&t["rnd"]).try_into().unwrap()
                } else {
                    [0u8; 32]
                };
                #[allow(deprecated)]
                let ek = ExpandedSigningKey::<P>::from_expanded(sk.as_slice().try_into().unwrap());
                let prefix = external_prefix(&h(&t["context"])).unwrap();
                let sig = ek
                    .sign_internal(&[&prefix, &h(&t["message"])], &B32::from(rnd))
                    .encode();
                assert_eq!(
                    sig.as_slice(),
                    h(&t["signature"]).as_slice(),
                    "{ps} tcId {}",
                    t["tcId"]
                );
                n += 1;
            }
        }
        n
    }

    #[test]
    fn siggen_44() {
        assert_eq!(run::<ml_dsa::MlDsa44>("ML-DSA-44"), 30);
    }
    #[test]
    fn siggen_65() {
        assert_eq!(run::<ml_dsa::MlDsa65>("ML-DSA-65"), 30);
    }
    #[test]
    fn siggen_87() {
        assert_eq!(run::<ml_dsa::MlDsa87>("ML-DSA-87"), 30);
    }
}
