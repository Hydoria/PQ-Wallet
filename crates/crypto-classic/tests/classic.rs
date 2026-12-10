#![allow(clippy::unwrap_used)]
//! 经典 Provider：BIP-340 官方向量、ECDSA 自恢复与低 s、篡改拒绝。
use crypto_api::*;
use crypto_classic::*;

fn h(s: &str) -> Vec<u8> {
    hex::decode(s).unwrap()
}
fn suite(s: &str) -> SuiteId {
    SuiteId::parse(s).unwrap()
}
fn input(s: &str, m: &[u8]) -> SignatureInput {
    SignatureInput {
        suite_id: suite(s),
        mode: MODE_PREHASH.into(),
        message: m.to_vec(),
        context: vec![],
    }
}
fn seed(b: &[u8]) -> SecretSeed {
    SecretSeed::from_bytes(b.try_into().unwrap())
}

#[test]
fn bip340_official_vectors() {
    let p = K256Provider::default();
    // BIP-340 test-vectors.csv 第 0、1 行
    for (sk, pk, aux, msg, sig) in [
        (
            "0000000000000000000000000000000000000000000000000000000000000003",
            "F9308A019258C31049344F85F89D5229B531C845836F99B08601F113BCE036F9",
            "0000000000000000000000000000000000000000000000000000000000000000",
            "0000000000000000000000000000000000000000000000000000000000000000",
            "E907831F80848D1069A5371B402410364BDF1C5F8307B0084C55F1CE2DCA821525F66A4A85EA8B71E482A74F382D2CE5EBEEE8FDB2172F477DF4900D310536C0",
        ),
        (
            "B7E151628AED2A6ABF7158809CF4F3C762E7160F38B4DA56A784D9045190CFEF",
            "DFF1D77F2A671C5F36183726DB2341BE58FEAE1DA2DECED843240F7B502BA659",
            "0000000000000000000000000000000000000000000000000000000000000001",
            "243F6A8885A308D313198A2E03707344A4093822299F31D0082EFA98EC4E6C89",
            "6896BD60EEAE296DB48A229FF71DFE071BDE413E6D43F917DC8DCF8C78DE33418906D11AC976ABCCB20B091292BFF4EA897EFCB639EA871CFA95F6DE339E4B0A",
        ),
    ] {
        let (k, pubk) = p
            .keygen_from_seed(&suite(SUITE_BIP340), seed(&h(sk)))
            .unwrap();
        assert_eq!(pubk.0, h(pk));
        let rnd = SigningRandomness::from_bytes(h(aux).try_into().unwrap());
        let s = p.sign(&k, &input(SUITE_BIP340, &h(msg)), &rnd).unwrap();
        assert_eq!(s.0, h(sig));
        assert_eq!(
            p.verify(
                &suite(SUITE_BIP340),
                &pubk,
                &input(SUITE_BIP340, &h(msg)),
                &s
            )
            .unwrap(),
            VerifyOutcome::Valid
        );
    }
}

#[test]
fn ecdsa_low_s_recoverable_and_tamper_rejected() {
    let p = K256Provider::default();
    let su = suite(SUITE_ECDSA);
    for i in 1u8..=40 {
        let mut sk = [0u8; 32];
        sk[0] = 0x11;
        sk[31] = i;
        let (k, pk) = p.keygen_from_seed(&su, seed(&sk)).unwrap();
        assert_eq!(pk.0.len(), 33);
        let msg = [i.wrapping_mul(7); 32];
        let s = p
            .sign(
                &k,
                &input(SUITE_ECDSA, &msg),
                &SigningRandomness::deterministic(),
            )
            .unwrap();
        assert_eq!(s.0.len(), 65);
        assert!(s.0[64] <= 1);
        assert_eq!(
            p.verify(&su, &pk, &input(SUITE_ECDSA, &msg), &s).unwrap(),
            VerifyOutcome::Valid
        );
        // 用 recid 恢复出同一公钥
        let sig = k256::ecdsa::Signature::from_slice(&s.0[..64]).unwrap();
        assert_eq!(sig.normalize_s(), sig, "低 s");
        let vk = k256::ecdsa::VerifyingKey::recover_from_prehash(
            &msg,
            &sig,
            k256::ecdsa::RecoveryId::from_byte(s.0[64]).unwrap(),
        )
        .unwrap();
        assert_eq!(
            vk.to_sec1_bytes().as_ref(),
            &k256::ecdsa::VerifyingKey::from_sec1_bytes(&pk.0)
                .unwrap()
                .to_sec1_bytes()[..]
        );
        // 篡改消息或签名
        let mut bad = s.clone();
        bad.0[10] ^= 1;
        assert_ne!(
            p.verify(&su, &pk, &input(SUITE_ECDSA, &msg), &bad),
            Ok(VerifyOutcome::Valid)
        );
        let mut m2 = msg;
        m2[0] ^= 1;
        assert_eq!(
            p.verify(&su, &pk, &input(SUITE_ECDSA, &m2), &s).unwrap(),
            VerifyOutcome::Invalid
        );
        // 高 s 形式视为无效
        let high = k256::ecdsa::Signature::from_scalars(sig.r().to_bytes(), (-*sig.s()).to_bytes())
            .unwrap();
        let mut hs = high.to_bytes().to_vec();
        hs.push(s.0[64] ^ 1);
        assert_eq!(
            p.verify(&su, &pk, &input(SUITE_ECDSA, &msg), &Signature(hs))
                .unwrap(),
            VerifyOutcome::Invalid
        );
    }
}

#[test]
fn keypath_output_key_and_input_checks() {
    let p = K256Provider::default();
    let su = suite(SUITE_BIP341_KEYPATH);
    let sk = [0x42u8; 32];
    let (k, out) = p.keygen_from_seed(&su, seed(&sk)).unwrap();
    let (_, internal) = p.keygen_from_seed(&suite(SUITE_BIP340), seed(&sk)).unwrap();
    assert_ne!(out.0, internal.0, "输出密钥为调整后的密钥");
    let msg = [9u8; 32];
    let s = p
        .sign(
            &k,
            &input(SUITE_BIP341_KEYPATH, &msg),
            &SigningRandomness::from_bytes([3; 32]),
        )
        .unwrap();
    assert_eq!(
        p.verify(&su, &out, &input(SUITE_BIP341_KEYPATH, &msg), &s)
            .unwrap(),
        VerifyOutcome::Valid
    );
    assert_eq!(
        p.verify(&su, &internal, &input(SUITE_BIP341_KEYPATH, &msg), &s)
            .unwrap(),
        VerifyOutcome::Invalid
    );
    // 模式、长度、上下文、套件不符
    let mut i = input(SUITE_BIP341_KEYPATH, &msg);
    i.mode = "pure".into();
    assert_eq!(
        p.sign(&k, &i, &SigningRandomness::deterministic()),
        Err(CryptoError::InvalidInput)
    );
    assert_eq!(
        p.sign(
            &k,
            &input(SUITE_BIP341_KEYPATH, &[1; 31]),
            &SigningRandomness::deterministic()
        ),
        Err(CryptoError::InvalidInput)
    );
    let mut i = input(SUITE_BIP341_KEYPATH, &msg);
    i.context = vec![1];
    assert_eq!(
        p.sign(&k, &i, &SigningRandomness::deterministic()),
        Err(CryptoError::InvalidInput)
    );
    assert_eq!(
        p.sign(
            &k,
            &input(SUITE_ECDSA, &msg),
            &SigningRandomness::deterministic()
        ),
        Err(CryptoError::InvalidInput)
    );
    // 零私钥
    assert!(p.keygen_from_seed(&su, seed(&[0; 32])).is_err());
}
