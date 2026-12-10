//! ADR-010 准入测试：SLH-DSA（FIPS 205）、FN-DSA（FIPS 206 草案前）、ML-KEM（FIPS 203）。
//! NIST ACVP 向量（keyGen / sigVer / encapDecap）、双实现交叉一致、负面测试。
#![allow(clippy::unwrap_used)]
use crypto_api::*;
use crypto_pq::*;

fn vectors(dir: &str, name: &str) -> serde_json::Value {
    let path = format!(
        "{}/../../tests/vectors/acvp/{dir}/{name}.json",
        env!("CARGO_MANIFEST_DIR")
    );
    let txt =
        std::fs::read_to_string(&path).expect("缺少 ACVP 向量，先运行 tools/fetch-vectors.sh");
    serde_json::from_str(&txt).unwrap()
}
fn h(v: &serde_json::Value) -> Vec<u8> {
    hex::decode(v.as_str().unwrap_or("")).unwrap()
}
fn sid(s: &str) -> SuiteId {
    SuiteId::parse(s).unwrap()
}
fn input(suite: &SuiteId, msg: &[u8], ctx: &[u8]) -> SignatureInput {
    SignatureInput {
        suite_id: suite.clone(),
        mode: MODE_PURE.into(),
        message: msg.to_vec(),
        context: ctx.to_vec(),
    }
}
fn slh_suite(ps: &str) -> &'static str {
    SLH_DSA_SUITES.iter().find(|(_, n)| *n == ps).unwrap().0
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

// ---------------------------------------------------------------------------
// SLH-DSA

#[test]
fn slh_acvp_keygen() {
    let d = vectors("slh-dsa", "SLH-DSA-keyGen-FIPS205");
    for backup in [false, true] {
        let mut n = 0;
        for g in d["testGroups"].as_array().unwrap() {
            let s = slh_suite(g["parameterSet"].as_str().unwrap());
            for t in g["tests"].as_array().unwrap() {
                let pk = slhdsa::pk_from_seeds(
                    s,
                    &h(&t["skSeed"]),
                    &h(&t["skPrf"]),
                    &h(&t["pkSeed"]),
                    backup,
                )
                .unwrap();
                assert_eq!(pk, h(&t["pk"]), "{s} tcId {} backup={backup}", t["tcId"]);
                n += 1;
            }
        }
        assert!(n >= 12 * 5, "{n}");
    }
}

#[test]
fn slh_acvp_sigver() {
    let d = vectors("slh-dsa", "SLH-DSA-sigVer-FIPS205");
    let ps: [Box<dyn SignatureProvider>; 2] = [
        Box::new(RustCryptoSlhDsa::default()),
        Box::new(Fips205SlhDsa::default()),
    ];
    for p in ps {
        let (mut n, mut rejected) = (0, 0);
        for g in d["testGroups"].as_array().unwrap() {
            if g["signatureInterface"] != "external" || g["preHash"] != "pure" {
                continue;
            }
            let s = sid(slh_suite(g["parameterSet"].as_str().unwrap()));
            for t in g["tests"].as_array().unwrap() {
                let r = p.verify(
                    &s,
                    &PublicKey(h(&t["pk"])),
                    &input(&s, &h(&t["message"]), &h(&t["context"])),
                    &Signature(h(&t["signature"])),
                );
                let accepted = matches!(r, Ok(VerifyOutcome::Valid));
                let expect = t["testPassed"].as_bool().unwrap();
                assert_eq!(
                    accepted,
                    expect,
                    "{} {s} tcId {} ({})",
                    p.descriptor().provider_id,
                    t["tcId"],
                    t["reason"]
                );
                n += 1;
                rejected += usize::from(!expect);
            }
        }
        assert!(n >= 12 && rejected > 0, "{n} {rejected}");
    }
}

#[test]
fn slh_cross_consistency_and_negative() {
    let a = RustCryptoSlhDsa::default();
    let b = Fips205SlhDsa::default();
    let mut r = Rng(0x005e_ed0f_51a5);
    for (suite, _) in SLH_DSA_SUITES {
        let s = sid(suite);
        let info = info(suite).unwrap();
        let seed: [u8; 32] = r.bytes();
        let (ka, pka) = a
            .keygen_from_seed(&s, SecretSeed::from_bytes(seed))
            .unwrap();
        let (kb, pkb) = b
            .keygen_from_seed(&s, SecretSeed::from_bytes(seed))
            .unwrap();
        assert_eq!(pka, pkb, "{suite} 公钥一致");
        assert_eq!(pka.0.len(), info.public_key_len);
        let inp = input(&s, &r.vec(200), &r.vec(40));
        // 确定性签名与 hedged 签名（同一 opt_rand）两个实现逐字节一致
        for rnd in [[0u8; 32], r.bytes()] {
            let sa = a
                .sign(&ka, &inp, &SigningRandomness::from_bytes(rnd))
                .unwrap();
            let sb = b
                .sign(&kb, &inp, &SigningRandomness::from_bytes(rnd))
                .unwrap();
            assert_eq!(sa, sb, "{suite} 签名一致");
            assert_eq!(sa.0.len(), info.output_len);
            assert_eq!(b.verify(&s, &pka, &inp, &sa), Ok(VerifyOutcome::Valid));
            assert_eq!(a.verify(&s, &pkb, &inp, &sb), Ok(VerifyOutcome::Valid));
        }
        let sa = a
            .sign(&ka, &inp, &SigningRandomness::from_bytes(r.bytes()))
            .unwrap();
        // 篡改一位
        let mut t = sa.clone();
        let pos = (r.next() as usize) % t.0.len();
        t.0[pos] ^= 1 << (r.next() % 8);
        for p in [&a as &dyn SignatureProvider, &b] {
            assert_eq!(
                p.verify(&s, &pka, &inp, &t),
                Ok(VerifyOutcome::Invalid),
                "{suite}"
            );
            // 错误上下文
            let mut wrong = inp.clone();
            wrong.context.push(1);
            assert_eq!(p.verify(&s, &pka, &wrong, &sa), Ok(VerifyOutcome::Invalid));
            // 长度错误
            let mut short = sa.clone();
            short.0.pop();
            assert_eq!(
                p.verify(&s, &pka, &inp, &short),
                Err(CryptoError::MalformedEncoding)
            );
            let mut pk_long = pka.clone();
            pk_long.0.push(0);
            assert_eq!(
                p.verify(&s, &pk_long, &inp, &sa),
                Err(CryptoError::MalformedEncoding)
            );
            // 上下文过长
            assert_eq!(
                p.sign(
                    &ka,
                    &input(&s, b"m", &[0; 256]),
                    &SigningRandomness::deterministic()
                ),
                Err(CryptoError::InvalidInput)
            );
        }
    }
}

// ---------------------------------------------------------------------------
// FN-DSA

#[test]
fn fn_dsa_sign_verify_and_negative() {
    let p = PorninFnDsa::default();
    let mut r = Rng(0xfa1c_0000_1234);
    for suite in [SUITE_FN_DSA_512, SUITE_FN_DSA_1024] {
        let s = sid(suite);
        let info = info(suite).unwrap();
        for _ in 0..20 {
            let seed: [u8; 32] = r.bytes();
            let (k, pk) = p
                .keygen_from_seed(&s, SecretSeed::from_bytes(seed))
                .unwrap();
            assert_eq!(pk.0.len(), info.public_key_len);
            // 同一种子 → 同一公钥（助记词恢复）
            let (_k2, pk2) = p
                .keygen_from_seed(&s, SecretSeed::from_bytes(seed))
                .unwrap();
            assert_eq!(pk, pk2);
            let inp = input(&s, &r.vec(300), &r.vec(30));
            let s1 = p
                .sign(&k, &inp, &SigningRandomness::from_bytes(r.bytes()))
                .unwrap();
            let s2 = p
                .sign(&k, &inp, &SigningRandomness::from_bytes(r.bytes()))
                .unwrap();
            assert_eq!(s1.0.len(), info.output_len);
            assert_ne!(s1, s2, "随机化签名");
            assert_eq!(p.verify(&s, &pk, &inp, &s1), Ok(VerifyOutcome::Valid));
            assert_eq!(p.verify(&s, &pk, &inp, &s2), Ok(VerifyOutcome::Valid));
            // 宿主随机数失效（全零）：按消息确定，不同消息仍不同签名
            let d1 = p
                .sign(&k, &inp, &SigningRandomness::deterministic())
                .unwrap();
            let d2 = p
                .sign(&k, &inp, &SigningRandomness::deterministic())
                .unwrap();
            assert_eq!(d1, d2);
            let mut other = inp.clone();
            other.message.push(9);
            let d3 = p
                .sign(&k, &other, &SigningRandomness::deterministic())
                .unwrap();
            assert_ne!(d1.0[1..41], d3.0[1..41], "盐（nonce）随消息变化");
            // 篡改、错误上下文、错误消息
            let mut t = s1.clone();
            let pos = 1 + (r.next() as usize) % (t.0.len() - 1);
            t.0[pos] ^= 1 << (r.next() % 8);
            assert_ne!(p.verify(&s, &pk, &inp, &t), Ok(VerifyOutcome::Valid));
            let mut wrong = inp.clone();
            wrong.context.push(1);
            assert_eq!(p.verify(&s, &pk, &wrong, &s1), Ok(VerifyOutcome::Invalid));
            assert_eq!(p.verify(&s, &pk, &other, &s1), Ok(VerifyOutcome::Invalid));
            // 长度错误
            let mut short = s1.clone();
            short.0.pop();
            assert_eq!(
                p.verify(&s, &pk, &inp, &short),
                Err(CryptoError::MalformedEncoding)
            );
        }
    }
    // 512 的公钥不能按 1024 验证
    let s512 = sid(SUITE_FN_DSA_512);
    let s1024 = sid(SUITE_FN_DSA_1024);
    let (k, pk) = p
        .keygen_from_seed(&s512, SecretSeed::from_bytes([1; 32]))
        .unwrap();
    let sig = p
        .sign(
            &k,
            &input(&s512, b"m", b""),
            &SigningRandomness::deterministic(),
        )
        .unwrap();
    assert_eq!(
        p.verify(&s1024, &pk, &input(&s1024, b"m", b""), &sig),
        Err(CryptoError::MalformedEncoding)
    );
    assert_eq!(
        p.sign(
            &k,
            &input(&s1024, b"m", b""),
            &SigningRandomness::deterministic()
        ),
        Err(CryptoError::InvalidInput)
    );
}

// ---------------------------------------------------------------------------
// ML-KEM

fn kem_suite(ps: &str) -> SuiteId {
    sid(match ps {
        "ML-KEM-512" => SUITE_ML_KEM_512,
        "ML-KEM-768" => SUITE_ML_KEM_768,
        _ => SUITE_ML_KEM_1024,
    })
}

#[test]
fn kem_acvp_keygen_and_encaps() {
    let d = vectors("ml-kem", "ML-KEM-keyGen-FIPS203");
    for backup in [false, true] {
        let mut n = 0;
        for g in d["testGroups"].as_array().unwrap() {
            let s = kem_suite(g["parameterSet"].as_str().unwrap());
            for t in g["tests"].as_array().unwrap() {
                let dd: [u8; 32] = h(&t["d"]).try_into().unwrap();
                let z: [u8; 32] = h(&t["z"]).try_into().unwrap();
                let ek = mlkem::ek_from_dz(&s, &dd, &z, backup).unwrap();
                assert_eq!(ek, h(&t["ek"]), "{s} tcId {} backup={backup}", t["tcId"]);
                n += 1;
            }
        }
        assert_eq!(n, 75);
    }
    let d = vectors("ml-kem", "ML-KEM-encapDecap-FIPS203");
    for backup in [false, true] {
        let mut n = 0;
        for g in d["testGroups"].as_array().unwrap() {
            if g["function"] != "encapsulation" {
                continue;
            }
            let s = kem_suite(g["parameterSet"].as_str().unwrap());
            for t in g["tests"].as_array().unwrap() {
                let m: [u8; 32] = h(&t["m"]).try_into().unwrap();
                let (c, k) = mlkem::encaps_raw(&s, &h(&t["ek"]), &m, backup).unwrap();
                assert_eq!(c, h(&t["c"]), "{s} tcId {}", t["tcId"]);
                assert_eq!(k.to_vec(), h(&t["k"]), "{s} tcId {}", t["tcId"]);
                n += 1;
            }
        }
        assert_eq!(n, 75);
    }
}

#[test]
fn kem_cross_consistency_and_negative() {
    let a = RustCryptoMlKem::default();
    let b = Fips203MlKem::default();
    let mut r = Rng(0x0c0f_fee0);
    for suite in [SUITE_ML_KEM_512, SUITE_ML_KEM_768, SUITE_ML_KEM_1024] {
        let s = sid(suite);
        let info = info(suite).unwrap();
        for _ in 0..50 {
            let seed: [u8; 32] = r.bytes();
            let (ka, eka) = a
                .keygen_from_seed(&s, SecretSeed::from_bytes(seed))
                .unwrap();
            let (kb, ekb) = b
                .keygen_from_seed(&s, SecretSeed::from_bytes(seed))
                .unwrap();
            assert_eq!(eka, ekb);
            assert_eq!(eka.0.len(), info.public_key_len);
            let m = r.bytes();
            let (ct, ss) = a
                .encapsulate(&s, &eka, &EncapsulationRandomness::from_bytes(m))
                .unwrap();
            let (ct2, ss2) = b
                .encapsulate(&s, &ekb, &EncapsulationRandomness::from_bytes(m))
                .unwrap();
            assert_eq!(ct, ct2);
            assert_eq!(ss.expose(), ss2.expose());
            assert_eq!(ct.0.len(), info.output_len);
            assert_eq!(b.decapsulate(&kb, &ct).unwrap().expose(), ss.expose());
            assert_eq!(a.decapsulate(&ka, &ct).unwrap().expose(), ss.expose());
            // 篡改密文：隐式拒绝，两边得到同一个“错误”的共享密钥
            let mut bad = ct.clone();
            let i = (r.next() as usize) % bad.0.len();
            bad.0[i] ^= 1;
            let x = a.decapsulate(&ka, &bad).unwrap();
            let y = b.decapsulate(&kb, &bad).unwrap();
            assert_ne!(x.expose(), ss.expose());
            assert_eq!(x.expose(), y.expose());
            // 长度错误
            let mut short = ct.clone();
            short.0.pop();
            assert_eq!(
                a.decapsulate(&ka, &short).err(),
                Some(CryptoError::MalformedEncoding)
            );
            assert_eq!(
                b.decapsulate(&kb, &short).err(),
                Some(CryptoError::MalformedEncoding)
            );
        }
        // 全零封装随机数拒绝
        let (_k, ek) = a
            .keygen_from_seed(&s, SecretSeed::from_bytes([3; 32]))
            .unwrap();
        for p in [&a as &dyn KemProvider, &b] {
            assert_eq!(
                p.encapsulate(&s, &ek, &EncapsulationRandomness::from_bytes([0; 32]))
                    .err(),
                Some(CryptoError::InvalidInput)
            );
        }
        // 系数超出范围的公钥拒绝（FIPS 203 §7.2 输入检查）
        let mut bad_ek = ek.clone();
        bad_ek.0[0] = 0xff;
        bad_ek.0[1] |= 0x0f;
        for p in [&a as &dyn KemProvider, &b] {
            assert_eq!(
                p.encapsulate(&s, &bad_ek, &EncapsulationRandomness::from_bytes([5; 32]))
                    .err(),
                Some(CryptoError::MalformedEncoding)
            );
        }
    }
}
