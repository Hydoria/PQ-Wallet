//! ADR-001 §4 准入测试（通过公开 Provider 接口）：
#![allow(clippy::unwrap_used)]
//! ACVP keyGen / sigVer、双实现交叉一致、负面测试、随机化签名。
use crypto_api::*;
use crypto_pq::*;

fn vectors(name: &str) -> serde_json::Value {
    let path = format!(
        "{}/../../tests/vectors/acvp/ml-dsa/{name}.json",
        env!("CARGO_MANIFEST_DIR")
    );
    let txt =
        std::fs::read_to_string(&path).expect("缺少 ACVP 向量，先运行 tools/fetch-vectors.sh");
    serde_json::from_str(&txt).unwrap()
}
fn h(v: &serde_json::Value) -> Vec<u8> {
    hex::decode(v.as_str().unwrap_or("")).unwrap()
}
fn providers() -> Vec<Box<dyn SignatureProvider>> {
    vec![
        Box::new(RustCryptoMlDsa::default()),
        Box::new(Fips204MlDsa::default()),
    ]
}
fn suite_for(ps: &str) -> SuiteId {
    SuiteId::parse(match ps {
        "ML-DSA-44" => SUITE_ML_DSA_44,
        "ML-DSA-65" => SUITE_ML_DSA_65,
        _ => SUITE_ML_DSA_87,
    })
    .unwrap()
}
fn input(suite: &SuiteId, msg: &[u8], ctx: &[u8]) -> SignatureInput {
    SignatureInput {
        suite_id: suite.clone(),
        mode: MODE_PURE.into(),
        message: msg.to_vec(),
        context: ctx.to_vec(),
    }
}

#[test]
fn acvp_keygen() {
    let d = vectors("ML-DSA-keyGen-FIPS204");
    for p in providers() {
        let mut n = 0;
        for g in d["testGroups"].as_array().unwrap() {
            let ps = g["parameterSet"].as_str().unwrap();
            for t in g["tests"].as_array().unwrap() {
                let seed: [u8; 32] = h(&t["seed"]).try_into().unwrap();
                let (_k, pk) = p
                    .keygen_from_seed(&suite_for(ps), SecretSeed::from_bytes(seed))
                    .unwrap();
                assert_eq!(
                    pk.0,
                    h(&t["pk"]),
                    "{} {ps} tcId {}",
                    p.descriptor().provider_id,
                    t["tcId"]
                );
                n += 1;
            }
        }
        assert_eq!(n, 75);
    }
}

#[test]
fn acvp_sigver() {
    let d = vectors("ML-DSA-sigVer-FIPS204");
    for p in providers() {
        let mut n = 0;
        for g in d["testGroups"].as_array().unwrap() {
            let ps = g["parameterSet"].as_str().unwrap();
            if g["signatureInterface"] != "external" || g["preHash"] != "pure" {
                continue;
            }
            for t in g["tests"].as_array().unwrap() {
                let s = suite_for(ps);
                let r = p.verify(
                    &s,
                    &PublicKey(h(&t["pk"])),
                    &input(&s, &h(&t["message"]), &h(&t["context"])),
                    &Signature(h(&t["signature"])),
                );
                let accepted = matches!(r, Ok(VerifyOutcome::Valid));
                assert_eq!(
                    accepted,
                    t["testPassed"].as_bool().unwrap(),
                    "{} {ps} tcId {}",
                    p.descriptor().provider_id,
                    t["tcId"]
                );
                n += 1;
            }
        }
        assert_eq!(n, 45);
    }
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn bytes<const N: usize>(&mut self) -> [u8; N] {
        let mut b = [0u8; N];
        for x in b.iter_mut() {
            *x = self.next() as u8;
        }
        b
    }
    fn vec(&mut self, max: usize) -> Vec<u8> {
        let n = (self.next() % (max as u64 + 1)) as usize;
        (0..n).map(|_| self.next() as u8).collect()
    }
}

#[test]
fn cross_consistency_and_negative() {
    let iters: usize = std::env::var("PQW_CROSS_ITERS")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(500);
    let a = RustCryptoMlDsa::default();
    let b = Fips204MlDsa::default();
    let mut r = Rng(0xdead_beef_cafe_f00d);
    for suite in [SUITE_ML_DSA_44, SUITE_ML_DSA_65, SUITE_ML_DSA_87] {
        let s = SuiteId::parse(suite).unwrap();
        for _ in 0..iters {
            let seed: [u8; 32] = r.bytes();
            let (ka, pka) = a
                .keygen_from_seed(&s, SecretSeed::from_bytes(seed))
                .unwrap();
            let (kb, pkb) = b
                .keygen_from_seed(&s, SecretSeed::from_bytes(seed))
                .unwrap();
            assert_eq!(pka, pkb, "公钥一致");
            let inp = input(&s, &r.vec(256), &r.vec(64));
            let sa = a
                .sign(&ka, &inp, &SigningRandomness::deterministic())
                .unwrap();
            let sb = b
                .sign(&kb, &inp, &SigningRandomness::deterministic())
                .unwrap();
            assert_eq!(sa, sb, "确定性签名一致");
            assert_eq!(b.verify(&s, &pka, &inp, &sa), Ok(VerifyOutcome::Valid));
            assert_eq!(a.verify(&s, &pkb, &inp, &sb), Ok(VerifyOutcome::Valid));
            // 随机化签名：不同 rnd 产生不同签名，且都能验证
            let h1 = a
                .sign(&ka, &inp, &SigningRandomness::from_bytes(r.bytes()))
                .unwrap();
            let h2 = a
                .sign(&ka, &inp, &SigningRandomness::from_bytes(r.bytes()))
                .unwrap();
            assert_ne!(h1, h2);
            assert_eq!(b.verify(&s, &pka, &inp, &h1), Ok(VerifyOutcome::Valid));
            // 篡改一位
            let mut t = sa.clone();
            let pos = (r.next() as usize) % t.0.len();
            t.0[pos] ^= 1 << (r.next() % 8);
            for p in [&a as &dyn SignatureProvider, &b] {
                assert_ne!(
                    p.verify(&s, &pka, &inp, &t),
                    Ok(VerifyOutcome::Valid),
                    "篡改签名必须拒绝"
                );
            }
            // 错误上下文
            let mut wrong = inp.clone();
            wrong.context.push(1);
            assert_eq!(a.verify(&s, &pka, &wrong, &sa), Ok(VerifyOutcome::Invalid));
            assert_eq!(b.verify(&s, &pka, &wrong, &sa), Ok(VerifyOutcome::Invalid));
            // 截断、填充
            let mut short = sa.clone();
            short.0.pop();
            let mut long = sa.clone();
            long.0.push(0);
            for p in [&a as &dyn SignatureProvider, &b] {
                assert_eq!(
                    p.verify(&s, &pka, &inp, &short),
                    Err(CryptoError::MalformedEncoding)
                );
                assert_eq!(
                    p.verify(&s, &pka, &inp, &long),
                    Err(CryptoError::MalformedEncoding)
                );
            }
        }
    }
}

#[test]
fn input_validation() {
    let a = RustCryptoMlDsa::default();
    let b = Fips204MlDsa::default();
    let s44 = SuiteId::parse(SUITE_ML_DSA_44).unwrap();
    let s65 = SuiteId::parse(SUITE_ML_DSA_65).unwrap();
    for p in [&a as &dyn SignatureProvider, &b] {
        let (k44, pk44) = p
            .keygen_from_seed(&s44, SecretSeed::from_bytes([7; 32]))
            .unwrap();
        let (_k65, pk65) = p
            .keygen_from_seed(&s65, SecretSeed::from_bytes([7; 32]))
            .unwrap();
        // 上下文超过 255 字节
        assert_eq!(
            p.sign(
                &k44,
                &input(&s44, b"m", &[0; 256]),
                &SigningRandomness::deterministic()
            ),
            Err(CryptoError::InvalidInput)
        );
        // 输入套件与密钥套件不一致
        assert_eq!(
            p.sign(
                &k44,
                &input(&s65, b"m", b""),
                &SigningRandomness::deterministic()
            ),
            Err(CryptoError::InvalidInput)
        );
        // 模式不是 pure
        let mut i = input(&s44, b"m", b"");
        i.mode = "prehash".into();
        assert_eq!(
            p.sign(&k44, &i, &SigningRandomness::deterministic()),
            Err(CryptoError::InvalidInput)
        );
        // 用 65 的公钥按 44 验证：编码长度不符
        let sig = p
            .sign(
                &k44,
                &input(&s44, b"m", b""),
                &SigningRandomness::deterministic(),
            )
            .unwrap();
        assert_eq!(
            p.verify(&s44, &pk65, &input(&s44, b"m", b""), &sig),
            Err(CryptoError::MalformedEncoding)
        );
        assert_eq!(
            p.verify(&s44, &pk44, &input(&s44, b"m", b""), &sig),
            Ok(VerifyOutcome::Valid)
        );
        // 不支持的套件
        let other = SuiteId::parse("sig/ml-dsa-128/fips204/pure-hedged/v1").unwrap();
        assert!(matches!(
            p.keygen_from_seed(&other, SecretSeed::from_bytes([0; 32])),
            Err(CryptoError::UnsupportedSuite)
        ));
        // 套件声明
        assert!(
            p.supports(&s44, Operation::Sign)
                && p.supports(&s65, Operation::Verify)
                && !p.supports(&other, Operation::Verify)
        );
    }
    // 句柄的 Debug 不泄露种子
    let (k, _) = a
        .keygen_from_seed(&s44, SecretSeed::from_bytes([0xab; 32]))
        .unwrap();
    let dbg = format!("{k:?}");
    assert!(dbg.contains("redacted") && !dbg.contains("ab, ab") && !dbg.contains("171"));
}
