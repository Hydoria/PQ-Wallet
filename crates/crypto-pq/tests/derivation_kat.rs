//! 派生固定向量（ADR-010 §3）：每个套件从固定种子生成的公钥摘要写死在这里。
//!
//! 作用：升级任何密码库（尤其是 FN-DSA，它的密钥生成依赖库内部如何消费随机数）之前先跑这个测试。
//! 摘要变了 = 同一助记词会恢复出不同的公钥 = 用户资产可能找不回，必须停下来按 ADR-001 §7 处理，
//! 不能直接更新这里的值。
#![allow(clippy::unwrap_used)]
use crypto_api::*;
use crypto_pq::*;
use sha3::Digest;

fn pk_digest(suite: &str, seed: [u8; 32]) -> String {
    let s = SuiteId::parse(suite).unwrap();
    let pk = match info(suite).unwrap().kind {
        Kind::Signature => {
            let p: Box<dyn SignatureProvider> = match suite.split('/').nth(1).unwrap() {
                x if x.starts_with("ml-dsa") => Box::new(RustCryptoMlDsa::default()),
                x if x.starts_with("slh-dsa") => Box::new(RustCryptoSlhDsa::default()),
                _ => Box::new(PorninFnDsa::default()),
            };
            p.keygen_from_seed(&s, SecretSeed::from_bytes(seed))
                .unwrap()
                .1
        }
        Kind::Kem => {
            RustCryptoMlKem::default()
                .keygen_from_seed(&s, SecretSeed::from_bytes(seed))
                .unwrap()
                .1
        }
    };
    assert_eq!(pk.0.len(), info(suite).unwrap().public_key_len, "{suite}");
    hex::encode(sha3::Sha3_256::digest(&pk.0))
}

/// （套件，SHA3-256(公钥)），种子为 32 字节 0x5a。
const PINNED: &[(&str, &str)] = &[
    (
        "sig/ml-dsa-44/fips204/pure-hedged/v1",
        "3dfe4e61ab15f23e7fb0b9ad48960da684edcb4482bc0c6460d7dd1a63ef8c9d",
    ),
    (
        "sig/ml-dsa-65/fips204/pure-hedged/v1",
        "8dad353788c579defcbd3c9c1c4572835f792093fd453c8561cf02fbe2915259",
    ),
    (
        "sig/ml-dsa-87/fips204/pure-hedged/v1",
        "226e84baf24ede73d0b7f621ba4f87602bf178989f02234524ed07c8ae5819cf",
    ),
    (
        "sig/slh-dsa-sha2-128s/fips205/pure-hedged/v1",
        "190005ddf3ee8dcbacfaee278bd0ade1a851815d62e8b201670c882bd5f9253a",
    ),
    (
        "sig/slh-dsa-sha2-128f/fips205/pure-hedged/v1",
        "d8a7bef814a571a4d2cb35748e263c5ce9f90c88a362ff7424445882eeb4ec85",
    ),
    (
        "sig/slh-dsa-sha2-192s/fips205/pure-hedged/v1",
        "92d7f646cae95a6e7a20956a4ab42b713c578efef203731a8da715644e836608",
    ),
    (
        "sig/slh-dsa-sha2-192f/fips205/pure-hedged/v1",
        "2eab1796ffcf2be9c84dd69f13d2ad6f7364020d6144cc6940cf67b9b7bbc25c",
    ),
    (
        "sig/slh-dsa-sha2-256s/fips205/pure-hedged/v1",
        "99cc6ab1eab9932b6f4cf8f41dd4011e827520c711e1aa1ffad30747c4e603a9",
    ),
    (
        "sig/slh-dsa-sha2-256f/fips205/pure-hedged/v1",
        "691621390a03390920d6696384b7ed0c7614bc83be2c5c42cd2fb80774a8529f",
    ),
    (
        "sig/slh-dsa-shake-128s/fips205/pure-hedged/v1",
        "562b0c5895e268f3e109c792bdedcb264525a03e4f2dc7aa2f92b9f3d090add1",
    ),
    (
        "sig/slh-dsa-shake-128f/fips205/pure-hedged/v1",
        "e28d77b7fcc9903dbed2f6b446cca8a768b3e2086e8f00f1c44c023e41b67fd5",
    ),
    (
        "sig/slh-dsa-shake-192s/fips205/pure-hedged/v1",
        "5fbd6bd0d2f12d91c813d285bbb5c91a7d0afff8ca926f48f42e1a9c2425fd98",
    ),
    (
        "sig/slh-dsa-shake-192f/fips205/pure-hedged/v1",
        "b987609cdeab8a02b4a87234cb6edd531e950c9050bd0cf8797c4eabf66ee40e",
    ),
    (
        "sig/slh-dsa-shake-256s/fips205/pure-hedged/v1",
        "99082cac089d1327cae75a1376901a63528cf35499e53f6e131cbf768654ebd0",
    ),
    (
        "sig/slh-dsa-shake-256f/fips205/pure-hedged/v1",
        "01a1c8b8244d3d0a4115db2f5147301e73b9bdd56e2c51d97abc12fc29d72f36",
    ),
    (
        "sig/fn-dsa-512/pre-fips206/pure-hedged/v1",
        "27b30d8737f0c2cf8f8979f1a663fe0e93ba8a3796743a0f2a61c552a1fac008",
    ),
    (
        "sig/fn-dsa-1024/pre-fips206/pure-hedged/v1",
        "8f9b0b5bca468d2ccc3d070fd829c135a3a399d58b2109c0e0d24e00d7f8c9f2",
    ),
    (
        "kem/ml-kem-512/fips203/std/v1",
        "c963af0b99886ea4168d8421c3f223ddfc1f4f74547473133a924e87c16590fc",
    ),
    (
        "kem/ml-kem-768/fips203/std/v1",
        "2fde16c9622990bde73aea72bf0833a7ba1f1e5f1fd9d5276eb46e32f39f7aad",
    ),
    (
        "kem/ml-kem-1024/fips203/std/v1",
        "d19bdee63efb9dcac83878f8e9c4c9f0e1019cc2dd1908f234425d70bbf974aa",
    ),
];

#[test]
fn derivation_is_stable() {
    if std::env::var("PQW_PRINT_KAT").is_ok() {
        for i in CATALOGUE {
            println!(
                "    (\"{}\", \"{}\"),",
                i.suite_id,
                pk_digest(i.suite_id, [0x5a; 32])
            );
        }
        return;
    }
    assert_eq!(PINNED.len(), CATALOGUE.len(), "每个套件都要有固定向量");
    for (suite, want) in PINNED {
        assert_eq!(&pk_digest(suite, [0x5a; 32]), want, "{suite} 派生结果变了");
    }
}
