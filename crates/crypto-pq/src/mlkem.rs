//! ML-KEM（FIPS 203，密钥封装）：RustCrypto ml-kem（默认）与 fips203（备用）。
//!
//! 钱包目前没有用到密钥封装；先接入密码层，供以后“设备间加密传递待签提案”“加密备份”等使用。
//! - 密钥：FIPS 203 的 d‖z（64 字节）由 32 字节种子经 [`crate::expand_seed`]（标签 `kem-keygen`）展开。
//! - 封装：m 必须来自宿主安全随机数；全零 m 视为调用错误（否则同一公钥每次得到同一共享密钥）。
use alloc::vec::Vec;
use crypto_api::*;
use zeroize::Zeroizing;

use crate::{PLATFORM, expand_seed};

pub const SUITE_ML_KEM_512: &str = "kem/ml-kem-512/fips203/std/v1";
pub const SUITE_ML_KEM_768: &str = "kem/ml-kem-768/fips203/std/v1";
pub const SUITE_ML_KEM_1024: &str = "kem/ml-kem-1024/fips203/std/v1";

const SUITES: &[SuiteSupport] = &[
    SuiteSupport {
        suite_id: SUITE_ML_KEM_512,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
    SuiteSupport {
        suite_id: SUITE_ML_KEM_768,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
    SuiteSupport {
        suite_id: SUITE_ML_KEM_1024,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
];

#[derive(Clone, Copy)]
enum Param {
    P512,
    P768,
    P1024,
}

fn param_of(suite: &SuiteId) -> Result<Param, CryptoError> {
    match suite.as_str() {
        SUITE_ML_KEM_512 => Ok(Param::P512),
        SUITE_ML_KEM_768 => Ok(Param::P768),
        SUITE_ML_KEM_1024 => Ok(Param::P1024),
        _ => Err(CryptoError::UnsupportedSuite),
    }
}

/// d‖z
fn dz(suite: &SuiteId, seed: &[u8; 32]) -> Zeroizing<[u8; 64]> {
    let mut b = Zeroizing::new([0u8; 64]);
    expand_seed(suite.as_str(), b"kem-keygen", seed, &mut b[..]);
    b
}

fn check_m(m: &EncapsulationRandomness) -> Result<(), CryptoError> {
    if m.expose().iter().all(|b| *b == 0) {
        return Err(CryptoError::InvalidInput);
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// RustCrypto ml-kem（默认实现）

pub struct RustCryptoMlKem {
    desc: ProviderDescriptor,
}

impl Default for RustCryptoMlKem {
    fn default() -> Self {
        Self {
            desc: ProviderDescriptor {
                provider_id: "rustcrypto-ml-kem",
                implementation_version: "0.3.4",
                platform: PLATFORM,
                suites: SUITES,
            },
        }
    }
}

macro_rules! rc_ops {
    ($p:ty) => {{
        use ml_kem::{
            B32, Ciphertext, Decapsulate, DecapsulationKey, EncapsulationKey, Key, KeyExport, Seed,
        };
        fn keygen(dz: &[u8; 64]) -> Vec<u8> {
            let dk = DecapsulationKey::<$p>::from_seed(Seed::from(*dz));
            dk.encapsulation_key().to_bytes().to_vec()
        }
        fn encaps(ek: &[u8], m: &[u8; 32]) -> Result<(Vec<u8>, [u8; 32]), CryptoError> {
            let k = Key::<EncapsulationKey<$p>>::try_from(ek)
                .map_err(|_| CryptoError::MalformedEncoding)?;
            let ek = EncapsulationKey::<$p>::new(&k).map_err(|_| CryptoError::MalformedEncoding)?;
            let (ct, ss) = ek.encapsulate_deterministic(&B32::from(*m));
            Ok((ct.to_vec(), ss.into()))
        }
        fn decaps(dz: &[u8; 64], ct: &[u8]) -> Result<[u8; 32], CryptoError> {
            let dk = DecapsulationKey::<$p>::from_seed(Seed::from(*dz));
            let ct = Ciphertext::<$p>::try_from(ct).map_err(|_| CryptoError::MalformedEncoding)?;
            Ok(dk.decapsulate(&ct).into())
        }
        (
            keygen as fn(&[u8; 64]) -> Vec<u8>,
            encaps as fn(&[u8], &[u8; 32]) -> Result<(Vec<u8>, [u8; 32]), CryptoError>,
            decaps as fn(&[u8; 64], &[u8]) -> Result<[u8; 32], CryptoError>,
        )
    }};
}

type Ops = (
    fn(&[u8; 64]) -> Vec<u8>,
    fn(&[u8], &[u8; 32]) -> Result<(Vec<u8>, [u8; 32]), CryptoError>,
    fn(&[u8; 64], &[u8]) -> Result<[u8; 32], CryptoError>,
);

fn rc_ops(p: Param) -> Ops {
    match p {
        Param::P512 => rc_ops!(ml_kem::MlKem512),
        Param::P768 => rc_ops!(ml_kem::MlKem768),
        Param::P1024 => rc_ops!(ml_kem::MlKem1024),
    }
}

macro_rules! f203_ops {
    ($m:ident) => {{
        use fips203::traits::{Decaps, Encaps, KeyGen, SerDes};
        use fips203::$m as F;
        fn keygen(dz: &[u8; 64]) -> Vec<u8> {
            let mut d = Zeroizing::new([0u8; 32]);
            let mut z = Zeroizing::new([0u8; 32]);
            d.copy_from_slice(&dz[..32]);
            z.copy_from_slice(&dz[32..]);
            let (ek, _dk) = F::KG::keygen_from_seed(*d, *z);
            ek.into_bytes().to_vec()
        }
        fn encaps(ek: &[u8], m: &[u8; 32]) -> Result<(Vec<u8>, [u8; 32]), CryptoError> {
            let b: [u8; F::EK_LEN] = ek.try_into().map_err(|_| CryptoError::MalformedEncoding)?;
            let ek = F::EncapsKey::try_from_bytes(b).map_err(|_| CryptoError::MalformedEncoding)?;
            let (ss, ct) = ek.encaps_from_seed(m);
            Ok((ct.into_bytes().to_vec(), ss.into_bytes()))
        }
        fn decaps(dz: &[u8; 64], ct: &[u8]) -> Result<[u8; 32], CryptoError> {
            let mut d = Zeroizing::new([0u8; 32]);
            let mut z = Zeroizing::new([0u8; 32]);
            d.copy_from_slice(&dz[..32]);
            z.copy_from_slice(&dz[32..]);
            let (_ek, dk) = F::KG::keygen_from_seed(*d, *z);
            let b: [u8; F::CT_LEN] = ct.try_into().map_err(|_| CryptoError::MalformedEncoding)?;
            let ct =
                F::CipherText::try_from_bytes(b).map_err(|_| CryptoError::MalformedEncoding)?;
            dk.try_decaps(&ct)
                .map(|ss| ss.into_bytes())
                .map_err(|_| CryptoError::Internal)
        }
        (
            keygen as fn(&[u8; 64]) -> Vec<u8>,
            encaps as fn(&[u8], &[u8; 32]) -> Result<(Vec<u8>, [u8; 32]), CryptoError>,
            decaps as fn(&[u8; 64], &[u8]) -> Result<[u8; 32], CryptoError>,
        )
    }};
}

fn f203_ops(p: Param) -> Ops {
    match p {
        Param::P512 => f203_ops!(ml_kem_512),
        Param::P768 => f203_ops!(ml_kem_768),
        Param::P1024 => f203_ops!(ml_kem_1024),
    }
}

/// 两个实现共用的 Provider 逻辑，只有底层函数表不同。
fn keygen_with(
    ops: fn(Param) -> Ops,
    suite: &SuiteId,
    seed: SecretSeed,
) -> Result<(KeyHandle, PublicKey), CryptoError> {
    let p = param_of(suite)?;
    let ek = (ops(p).0)(&dz(suite, seed.expose()));
    Ok((KeyHandle::new(suite.clone(), seed), PublicKey(ek)))
}

fn encaps_with(
    ops: fn(Param) -> Ops,
    suite: &SuiteId,
    ek: &PublicKey,
    m: &EncapsulationRandomness,
) -> Result<(KemCiphertext, SharedSecret), CryptoError> {
    check_m(m)?;
    let p = param_of(suite)?;
    let (ct, mut ss) = (ops(p).1)(&ek.0, m.expose())?;
    let out = SharedSecret::from_bytes(ss);
    zeroize::Zeroize::zeroize(&mut ss);
    Ok((KemCiphertext(ct), out))
}

fn decaps_with(
    ops: fn(Param) -> Ops,
    key: &KeyHandle,
    ct: &KemCiphertext,
) -> Result<SharedSecret, CryptoError> {
    let p = param_of(key.suite())?;
    let mut ss = (ops(p).2)(&dz(key.suite(), key.seed().expose()), &ct.0)?;
    let out = SharedSecret::from_bytes(ss);
    zeroize::Zeroize::zeroize(&mut ss);
    Ok(out)
}

impl KemProvider for RustCryptoMlKem {
    fn descriptor(&self) -> &ProviderDescriptor {
        &self.desc
    }
    fn keygen_from_seed(
        &self,
        suite: &SuiteId,
        seed: SecretSeed,
    ) -> Result<(KeyHandle, PublicKey), CryptoError> {
        keygen_with(rc_ops, suite, seed)
    }
    fn encapsulate(
        &self,
        suite: &SuiteId,
        ek: &PublicKey,
        m: &EncapsulationRandomness,
    ) -> Result<(KemCiphertext, SharedSecret), CryptoError> {
        encaps_with(rc_ops, suite, ek, m)
    }
    fn decapsulate(
        &self,
        key: &KeyHandle,
        ct: &KemCiphertext,
    ) -> Result<SharedSecret, CryptoError> {
        decaps_with(rc_ops, key, ct)
    }
}

// ---------------------------------------------------------------------------
// fips203（备用实现）

pub struct Fips203MlKem {
    desc: ProviderDescriptor,
}

impl Default for Fips203MlKem {
    fn default() -> Self {
        Self {
            desc: ProviderDescriptor {
                provider_id: "fips203",
                implementation_version: "0.5.0",
                platform: PLATFORM,
                suites: SUITES,
            },
        }
    }
}

impl KemProvider for Fips203MlKem {
    fn descriptor(&self) -> &ProviderDescriptor {
        &self.desc
    }
    fn keygen_from_seed(
        &self,
        suite: &SuiteId,
        seed: SecretSeed,
    ) -> Result<(KeyHandle, PublicKey), CryptoError> {
        keygen_with(f203_ops, suite, seed)
    }
    fn encapsulate(
        &self,
        suite: &SuiteId,
        ek: &PublicKey,
        m: &EncapsulationRandomness,
    ) -> Result<(KemCiphertext, SharedSecret), CryptoError> {
        encaps_with(f203_ops, suite, ek, m)
    }
    fn decapsulate(
        &self,
        key: &KeyHandle,
        ct: &KemCiphertext,
    ) -> Result<SharedSecret, CryptoError> {
        decaps_with(f203_ops, key, ct)
    }
}

/// 测试用：直接按 FIPS 203 的 d、z 生成封装公钥（ACVP keyGen 向量）。
#[doc(hidden)]
pub fn ek_from_dz(
    suite: &SuiteId,
    d: &[u8; 32],
    z: &[u8; 32],
    backup: bool,
) -> Result<Vec<u8>, CryptoError> {
    let mut b = [0u8; 64];
    b[..32].copy_from_slice(d);
    b[32..].copy_from_slice(z);
    let p = param_of(suite)?;
    Ok(if backup {
        (f203_ops(p).0)(&b)
    } else {
        (rc_ops(p).0)(&b)
    })
}

/// 测试用：按给定 m 封装（ACVP encapDecap 向量）。
#[doc(hidden)]
pub fn encaps_raw(
    suite: &SuiteId,
    ek: &[u8],
    m: &[u8; 32],
    backup: bool,
) -> Result<(Vec<u8>, [u8; 32]), CryptoError> {
    let p = param_of(suite)?;
    if backup {
        (f203_ops(p).1)(ek, m)
    } else {
        (rc_ops(p).1)(ek, m)
    }
}
