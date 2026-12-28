use super::*;
const WORDS: &str =
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const PW: &str = "backup-密码-123456";
fn sample() -> R<Backup> {
    let mut b = Backup::phrase(WORDS)?;
    b.meta["scope"] = json!("wallet");
    b.data["accounts"] = json!([{"index":0,"label":"test","address":b.meta["addresses"][0]}]);
    b.data["recipients"] = json!([{"label":"secret name".repeat(400),"address":"sample"}]);
    Ok(b)
}
#[test]
fn roundtrip() -> R<()> {
    let b = sample()?;
    let raw = b.encrypt(PW, "家庭保险箱", false, &[1; 80])?;
    assert_eq!(raw.len(), 442368);
    assert!(
        !raw.windows(7)
            .any(|s| s == b"abandon" || s == b"0x9858E" || s == b"secret ")
    );
    assert!(inspect(&raw)?.contains("家庭保险箱"));
    assert_eq!(Backup::open(&raw, "wrong").err(), Some(AUTH));
    assert_ne!(raw, b.encrypt(PW, "", true, &[2; 80])?);
    let j = b.wallet(PW, &[2; 40])?;
    let old = Backup::open(j.as_bytes(), PW)?;
    assert_eq!(old.data["accounts"], b.data["accounts"]);
    let migrated = old.encrypt("fresh secret 4321", "", false, &[3; 80])?;
    assert!(Backup::open(&migrated, PW).is_err());
    for h in ["  ", PW, WORDS, "\u{202e}text", "line\n"] {
        assert!(b.encrypt(PW, h, false, &[1; 80]).is_err())
    }
    Ok(())
}
#[test]
fn salvage() -> R<()> {
    let b = sample()?;
    let raw = b.encrypt(PW, "", false, &[1; 80])?;
    let mut x = raw.clone();
    for s in 0..5 {
        x[65536 + 16384 * s + 36] ^= 1
    }
    assert_eq!(Backup::open(&x, PW)?.report()["status"], "repaired");
    x[65536 + 16384 * 5 + 36] ^= 1;
    let partial = Backup::open(&x, PW)?;
    assert!(partial.partial());
    let saved = partial.encrypt(PW, "", false, &[3; 80])?;
    assert!(Backup::open(&saved, PW)?.partial());
    let mut x = raw.clone();
    let n = records::num(&raw[9..]);
    let offsets = [0, 65536 + 7 * 16384, raw.len() - 65536];
    for o in offsets {
        x[o + 65 + n] ^= 1
    }
    let d = Backup::open(&x, PW)?;
    assert_eq!(d.report()["status"], "data-only");
    assert!(d.wallet(PW, &[0; 40]).is_err());
    d.encrypt(PW, "", false, &[4; 80])?;
    for o in offsets {
        x[o + 13 + n] ^= 1
    }
    assert!(Backup::open(&x, PW).is_err());
    x[65 + n] ^= 1;
    x[offsets[1] + 13 + n] ^= 1;
    assert_eq!(Backup::open(&x, PW)?.data, b.data);
    for o in offsets {
        assert!(Backup::open(&raw[o..o + 65536], PW)?.partial())
    }
    let mut x = raw.clone();
    x.splice(0..65536, [9, 8, 7]);
    x.truncate(x.len() - 65536);
    assert_eq!(Backup::open(&x, PW)?.data, b.data);
    Ok(())
}
#[test]
fn erasure_patterns() -> R<()> {
    let mut v = (0..15).map(|i| vec![i, 255 - i, i * 3]).collect::<Vec<_>>();
    stripe::encode(&mut v)?;
    let mut count = 0;
    for mask in 0u32..32768 {
        if mask.count_ones() > 5 {
            continue;
        }
        let mut c = v
            .iter()
            .enumerate()
            .map(|(i, x)| (mask & (1 << i) == 0).then(|| x.clone()))
            .collect::<Vec<_>>();
        stripe::repair(&mut c, 15)?;
        assert!(c.iter().flatten().eq(&v));
        count += 1;
    }
    assert_eq!(count, 4944);
    Ok(())
}
#[test]
fn batches() -> R<()> {
    let mut b = sample()?;
    for (k, n) in [
        ("networks", 51),
        ("tokens", 501),
        ("safeVaults", 21),
        ("recipients", 501),
    ] {
        b.data[k] = J::Array(vec![json!("x".repeat(350)); n]);
    }
    let raw = b.encrypt(&"🐋海豚ab123".repeat(32), "", false, &[9; 80])?;
    assert!(raw.len() > 442368);
    assert!(password(&("🐋海豚ab123".repeat(32) + "x")).is_err());
    Ok(())
}

#[test]
fn public_vector() -> R<()> {
    let r: [u8; 80] = std::array::from_fn(|i| i as u8);
    let bytes = Backup::phrase(WORDS)?.encrypt(PW, "家庭保险箱", false, &r)?;
    assert_eq!(
        hex::encode(hash(&bytes)),
        concat!(
            "6effbfae3a1552cbea2cb003ab6c85b3bced63a3397825efe22f722aa79c103b",
            "522fb59bd233dc684c8da2d15d110f88121a712fbd6621182307ff122d7d0f10"
        )
    );
    Ok(())
}

#[test]
fn legacy_versions_and_keystore() -> R<()> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    use key_vault::{EncryptedVault, EntropySource, KdfParams};
    use sha2::Digest;
    struct TestSource;
    impl EntropySource for TestSource {
        fn fill(&mut self, b: &mut [u8]) {
            b.fill(7)
        }
    }
    let m = Mnemonic::from_entropy(&[42; 32]).map_err(|_| BAD)?;
    let vault = STANDARD.encode(
        EncryptedVault::create(&m, b"old", KdfParams::DEFAULT, &mut TestSource)
            .map_err(|_| BAD)?
            .0,
    );
    let u = UnlockedVault::from_mnemonic(m);
    let a = address(&u, 0)?;
    let mut j =
        json!({"format":"pqw-keystore","formatVersion":1,"wordCount":24,"address":a,"vault":vault});
    j["mac"] = json!({"alg":"hmac-sha-256","digest":hex::encode(u.backup_mac(format!("pqw-keystore-v1|{j}").as_bytes()))});
    let ks = Backup::open(j.to_string().as_bytes(), "old")?;
    assert_eq!(ks.report()["status"], "keys-only");
    j["address"] = json!("invalid");
    assert!(Backup::open(j.to_string().as_bytes(), "old").is_err());
    for version in 1..=2 {
        let mut j = json!({"format":"pqw-backup","formatVersion":version,"vault":vault,"accounts":[{"index":0,"address":a,"label":"test"}],"networks":[{"chainId":1,"rpcUrls":["private-marker"]}]});
        j["integrity"] = if version == 1 {
            json!({"alg":"sha-256","digest":format!("0x{}",hex::encode(sha2::Sha256::digest(format!("pqw-backup-v1|{j}").as_bytes())))})
        } else {
            json!({"alg":"hmac-sha-256","digest":hex::encode(u.backup_mac(format!("pqw-backup-v2|{j}").as_bytes()))})
        };
        let old = Backup::open(j.to_string().as_bytes(), "old")?;
        assert_eq!(
            old.data["networks"].as_array().ok_or(BAD)?.len(),
            version - 1
        );
        assert!(!old.data.to_string().contains("private-marker"));
        let raw = old.encrypt(PW, "", false, &[2; 80])?;
        assert_eq!(Backup::open(&raw, PW)?.meta["addresses"][0], a);
        j["accounts"][0]["label"] = json!("modified");
        assert!(Backup::open(j.to_string().as_bytes(), "old").is_err());
    }
    Ok(())
}

#[test]
fn malformed_and_splicing() -> R<()> {
    let b = sample()?;
    let mut x = b.encrypt(PW, "abc", false, &[1; 80])?;
    let y = b.encrypt(PW, "", false, &[2; 80])?;
    for n in [0, 1, 8, 12, 13, 100, 200] {
        assert!(Backup::open(&x[..n], PW).is_err())
    }
    let mut mixed = x.clone();
    mixed[..65536].copy_from_slice(&y[..65536]);
    assert_eq!(Backup::open(&mixed, PW).err(), Some(CONFLICT));
    x[65536..65536 + 16384].copy_from_slice(&y[65536..65536 + 16384]);
    assert_eq!(Backup::open(&x, PW)?.report()["status"], "repaired");
    let pos = x.windows(3).position(|w| w == b"abc").ok_or(BAD)?;
    for o in [0, 65536 + 16384 * 7, x.len() - 65536] {
        x[o + pos] = b'z'
    }
    assert_eq!(Backup::open(&x, PW).err(), Some(AUTH));
    Ok(())
}

#[test]
fn capacity_hints_and_versions() -> R<()> {
    let mut b = Backup::phrase(WORDS)?;
    b.data["recipients"] = J::Array(vec![json!({"label":"a"}); 65536]);
    b.validate()?;
    b.data["recipients"]
        .as_array_mut()
        .ok_or(BAD)?
        .push(json!({"label":"b"}));
    assert_eq!(b.validate(), Err(BIG));
    assert!(hint_ok(&"界".repeat(80)));
    assert!(!hint_ok(&"界".repeat(81)));
    assert!(!hint_ok(&"🐋".repeat(61)));
    assert!(!hint_ok("\u{2066}label"));
    assert!(hint_ok(""));
    let mut raw = Backup::phrase(WORDS)?.encrypt(PW, "", false, &[11; 80])?;
    let len = records::num(&raw[9..]);
    let mut header = unpack(&raw[13..13 + len])?;
    for key in ["suite", "revision"] {
        header[key] = json!(2);
        let changed = pack(&header)?;
        assert_eq!(changed.len(), len);
        for o in [0, 65536 + 7 * 16384, raw.len() - 65536] {
            raw[o + 13..o + 13 + len].copy_from_slice(&changed);
        }
        assert_eq!(Backup::open(&raw, PW).err(), Some(BAD));
        header[key] = json!(1);
    }
    Ok(())
}

#[test]
fn multi_stripe_loss_keeps_only_whole_records() -> R<()> {
    let mut b = sample()?;
    b.data["recipients"] = J::Array(
        (0..640)
            .map(|i| json!({"label":format!("{}-{i}", "a".repeat(300))}))
            .collect(),
    );
    b.data["recipients"][0]["label"] = json!("x".repeat(18000));
    let mut x = b.encrypt(PW, "", false, &[14; 80])?;
    let groups = (x.len() - 3 * 65536) / (15 * 16384);
    assert!(groups >= 2);
    // A large contact spans two frames. Lose its second frame and all parity.
    let header = unpack(&x[13..13 + records::num(&x[9..])])?;
    let part = header["m"].as_u64().ok_or(BAD)? as usize + 2;
    for s in [part % 10, 10, 11, 12, 13, 14] {
        let physical = s * groups + part / 10;
        let offset = 65536
            + physical * 16384
            + if physical >= groups * 15 / 2 {
                65536
            } else {
                0
            };
        x[offset + 33] ^= 1;
    }
    let p = Backup::open(&x, PW)?;
    assert_eq!(p.data["accounts"], b.data["accounts"]);
    assert_eq!(p.report()["counts"]["recipients"], 635);
    assert_eq!(p.report()["gaps"][0]["missing"], 5);
    assert!(p.partial());
    let roundtrip = Backup::open(&p.encrypt(PW, "", false, &[15; 80])?, PW)?;
    assert_eq!(roundtrip.data, p.data);
    Ok(())
}

#[test]
fn recovery_scope_survives_wallet_and_rekey() -> R<()> {
    for (mut b, expected) in [
        (Backup::phrase(WORDS)?, "keys-only"),
        (sample()?, "complete"),
    ] {
        for i in 1..=2 {
            let json = b.wallet(PW, &[i; 40])?;
            assert!(!json.contains("recoveryScope"));
            let restored = Backup::open(json.as_bytes(), PW)?;
            assert_eq!(restored.report()["status"], expected);
            let bytes = restored.encrypt(PW, "", false, &[i + 10; 80])?;
            b = Backup::open(&bytes, PW)?;
            assert_eq!(b.report()["status"], expected);
        }
    }
    Ok(())
}

#[test]
fn independent_recipient_account_and_safe_records() -> R<()> {
    let mut data = empty();
    data["accounts"] = json!([{"index":0},{"index":1}]);
    data["safeVaults"] = json!(["a", "b"]);
    data["recipients"] = J::Array((0..65).map(|n| json!({"label":n.to_string()})).collect());
    let (frames, m, _) = records::build(&data)?;
    assert_eq!(frames.len() - m, 69);
    let mut parts: Vec<_> = frames.into_iter().map(Some).collect();
    parts[m + 2] = None;
    let mut b = Backup::phrase(WORDS)?;
    records::recover(&mut b, parts, m, &J::Null)?;
    assert_eq!(
        b.data["recipients"],
        J::Array(data["recipients"].as_array().ok_or(BAD)?[1..].to_vec())
    );
    assert_eq!(b.data["gaps"][0]["missing"], 1);
    Ok(())
}

#[test]
fn new_password_and_source_hint_policy() -> R<()> {
    let b = Backup::phrase(WORDS)?;
    for pw in [
        "aaaaaaaaaaaa",
        "121212121212",
        "Password1234!",
        "abcdefghijkl",
        "🐋🐋🐋🐋🐋🐋🐋🐋🐋🐋🐋🐋",
    ] {
        assert_eq!(b.wallet(pw, &[0; 40]).err(), Some("PASSWORD_WEAK"));
        assert_eq!(
            b.encrypt(pw, "", false, &[0; 80]).err(),
            Some("PASSWORD_WEAK")
        );
    }
    assert_eq!(
        b.encrypt_from(
            PW,
            "another-pw-6789",
            &format!("note {PW}"),
            false,
            &[1; 80]
        )
        .err(),
        Some("HINT")
    );
    Ok(())
}
