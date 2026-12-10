//! 各套件耗时（原生，release）：`cargo test -p crypto-pq --release --test timing -- --ignored --nocapture`
#![allow(clippy::unwrap_used)]
use crypto_api::*;
use crypto_pq::*;
use std::time::Instant;

#[test]
#[ignore]
fn timing() {
    for i in CATALOGUE.iter().filter(|i| i.kind == Kind::Signature) {
        let s = SuiteId::parse(i.suite_id).unwrap();
        let p: Box<dyn SignatureProvider> = match i.family {
            "ML-DSA" => Box::new(RustCryptoMlDsa::default()),
            "SLH-DSA" => Box::new(RustCryptoSlhDsa::default()),
            _ => Box::new(PorninFnDsa::default()),
        };
        let t = Instant::now();
        let (k, pk) = p
            .keygen_from_seed(&s, SecretSeed::from_bytes([1; 32]))
            .unwrap();
        let kg = t.elapsed();
        let inp = SignatureInput {
            suite_id: s.clone(),
            mode: "pure".into(),
            message: vec![7; 32],
            context: vec![],
        };
        let t = Instant::now();
        let sig = p
            .sign(&k, &inp, &SigningRandomness::from_bytes([2; 32]))
            .unwrap();
        let sg = t.elapsed();
        let t = Instant::now();
        assert_eq!(p.verify(&s, &pk, &inp, &sig), Ok(VerifyOutcome::Valid));
        let vf = t.elapsed();
        println!(
            "| {} | {:.1} | {:.1} | {:.2} |",
            i.name,
            kg.as_secs_f64() * 1e3,
            sg.as_secs_f64() * 1e3,
            vf.as_secs_f64() * 1e3
        );
    }
}
