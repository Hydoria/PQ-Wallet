#![allow(clippy::unwrap_used, clippy::panic)]
//! 密钥库测试：标准向量（BIP-39 + BIP-32/44）、加密文件往返与篡改、参数边界、PQ 派生隔离。
use crypto_api::{SecretSeed, SuiteId};
use key_vault::*;

struct Fixed(u8);
impl EntropySource for Fixed {
    fn fill(&mut self, buf: &mut [u8]) {
        for b in buf.iter_mut() {
            self.0 = self.0.wrapping_mul(31).wrapping_add(7);
            *b = self.0;
        }
    }
}

const TEST_PHRASE: &str = "test test test test test test test test test test test junk";
const FAST: KdfParams = KdfParams::MIN;

#[test]
fn well_known_evm_vectors() {
    // Hardhat / Foundry 默认测试助记词的前两个账户（公开、广泛使用的向量）
    let v = UnlockedVault::from_mnemonic(Mnemonic::parse(TEST_PHRASE).unwrap());
    let k0 = v.evm_signing_key(0).unwrap();
    assert_eq!(
        hex::encode(k0.to_bytes()),
        "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
    );
    let k1 = v.evm_signing_key(1).unwrap();
    assert_eq!(
        hex::encode(k1.to_bytes()),
        "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
    );
    assert!(v.evm_signing_key(0x8000_0000).is_err());
}

#[test]
fn mnemonic_validation() {
    assert!(Mnemonic::parse(TEST_PHRASE).is_ok());
    // 校验和错误（最后一个词换掉）
    assert_eq!(
        Mnemonic::parse("test test test test test test test test test test test test").err(),
        Some(VaultError::InvalidMnemonic)
    );
    // 不在词表中
    assert!(
        Mnemonic::parse("test test test test test test test test test test test xyzzy").is_err()
    );
    // 词数不对
    assert!(Mnemonic::parse("test test test").is_err());
    // 生成的是 24 词且可解析回来
    let m = Mnemonic::generate(&mut Fixed(1));
    let phrase = m.phrase();
    assert_eq!(phrase.split(' ').count(), 24);
    assert!(Mnemonic::parse(&phrase).is_ok());
}

#[test]
fn vault_roundtrip_and_password() {
    let m = Mnemonic::parse(TEST_PHRASE).unwrap();
    let file = EncryptedVault::create(&m, b"correct horse", FAST, &mut Fixed(2)).unwrap();
    assert_eq!(file.kdf_params().unwrap(), FAST);
    let u = file.unlock(b"correct horse").unwrap();
    assert_eq!(
        hex::encode(u.evm_signing_key(0).unwrap().to_bytes()),
        "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
    );
    assert_eq!(&*u.mnemonic_for_backup(), TEST_PHRASE);
    assert_eq!(
        file.unlock(b"wrong").err(),
        Some(VaultError::WrongPasswordOrCorrupted)
    );
    // 换密码：旧密码失效，新密码可用，盐与 nonce 重新生成
    let file2 = file
        .change_password(b"correct horse", b"new pass", FAST, &mut Fixed(3))
        .unwrap();
    assert_ne!(file2, file);
    assert!(file2.unlock(b"correct horse").is_err());
    assert!(file2.unlock(b"new pass").is_ok());
    // 不同随机数 → 不同密文
    let file3 = EncryptedVault::create(&m, b"correct horse", FAST, &mut Fixed(9)).unwrap();
    assert_ne!(file3, file);
}

fn edit(
    file: &EncryptedVault,
    f: impl FnOnce(&mut std::collections::BTreeMap<String, wallet_encoding::Value>),
) -> EncryptedVault {
    let wallet_encoding::Value::Map(mut m) = wallet_encoding::decode(&file.0).unwrap() else {
        panic!()
    };
    f(&mut m);
    EncryptedVault(wallet_encoding::encode(&wallet_encoding::Value::Map(m)))
}

#[test]
fn tamper_and_bounds() {
    use wallet_encoding::Value;
    let m = Mnemonic::parse(TEST_PHRASE).unwrap();
    let file = EncryptedVault::create(
        &m,
        b"pw",
        KdfParams {
            m_kib: 20 * 1024,
            t: 2,
            p: 1,
        },
        &mut Fixed(4),
    )
    .unwrap();
    // 调低 KDF 成本（仍在下限之上）：文件头受认证，解密失败
    let weaker = edit(&file, |h| {
        if let Some(Value::Map(k)) = h.get_mut("kdf") {
            k.insert("m".into(), Value::Int(19 * 1024));
        }
    });
    assert_eq!(
        weaker.unlock(b"pw").err(),
        Some(VaultError::WrongPasswordOrCorrupted)
    );
    // 低于下限 / 高于上限：在运行 KDF 之前拒绝
    for m in [1024i64, 4 * 1024 * 1024] {
        let bad = edit(&file, |h| {
            if let Some(Value::Map(k)) = h.get_mut("kdf") {
                k.insert("m".into(), Value::Int(m));
            }
        });
        assert_eq!(
            bad.unlock(b"pw").err(),
            Some(VaultError::KdfParamsOutOfBounds)
        );
    }
    // 篡改密文
    let flipped = edit(&file, |h| {
        if let Some(Value::Bytes(c)) = h.get_mut("ciphertext") {
            c[0] ^= 1;
        }
    });
    assert_eq!(
        flipped.unlock(b"pw").err(),
        Some(VaultError::WrongPasswordOrCorrupted)
    );
    // 未知版本、未知套件、多余字段
    let v2 = edit(&file, |h| {
        h.insert("formatVersion".into(), Value::Int(2));
    });
    assert_eq!(v2.unlock(b"pw").err(), Some(VaultError::Unsupported));
    let other_kdf = edit(&file, |h| {
        if let Some(Value::Map(k)) = h.get_mut("kdf") {
            k.insert(
                "alg".into(),
                Value::Text("kdf/scrypt/rfc7914/std/v1".into()),
            );
        }
    });
    assert_eq!(other_kdf.unlock(b"pw").err(), Some(VaultError::Unsupported));
    let extra = edit(&file, |h| {
        h.insert("x".into(), Value::Int(1));
    });
    assert!(extra.unlock(b"pw").is_err());
    // 非规范编码 / 垃圾
    assert_eq!(
        EncryptedVault(vec![0xff, 0x00]).unlock(b"pw").err(),
        Some(VaultError::Format)
    );
    // 创建时也检查参数
    assert_eq!(
        EncryptedVault::create(
            &m,
            b"pw",
            KdfParams {
                m_kib: 8,
                t: 1,
                p: 1
            },
            &mut Fixed(5)
        )
        .err(),
        Some(VaultError::KdfParamsOutOfBounds)
    );
}

#[test]
fn pq_seed_domain_separation() {
    let v = UnlockedVault::from_mnemonic(Mnemonic::parse(TEST_PHRASE).unwrap());
    let s44 = SuiteId::parse("sig/ml-dsa-44/fips204/pure-hedged/v1").unwrap();
    let s65 = SuiteId::parse("sig/ml-dsa-65/fips204/pure-hedged/v1").unwrap();
    let a: SecretSeed = v.pq_seed(&s44, 0).unwrap();
    let b = v.pq_seed(&s44, 0).unwrap();
    assert_eq!(a.expose(), b.expose(), "确定性");
    assert_ne!(
        a.expose(),
        v.pq_seed(&s65, 0).unwrap().expose(),
        "不同套件不同种子"
    );
    assert_ne!(
        a.expose(),
        v.pq_seed(&s44, 1).unwrap().expose(),
        "不同账户不同种子"
    );
    assert_ne!(
        &a.expose()[..],
        &v.evm_signing_key(0).unwrap().to_bytes()[..],
        "与经典密钥无关"
    );
    // 固定向量（已用 Python hashlib 独立复算）：防止派生规则被无意修改
    assert_eq!(
        hex::encode(a.expose()),
        "917eb0ab3aab564b6e6118e8d6ad4ba0781a1735a92381456d454197d32f50a2"
    );
}

#[test]
fn entropy_bits_by_word_count() {
    let twelve = UnlockedVault::from_mnemonic(Mnemonic::parse(TEST_PHRASE).unwrap());
    assert_eq!(twelve.entropy_bits(), 128);
    let generated = UnlockedVault::from_mnemonic(Mnemonic::generate(&mut Fixed(3)));
    assert_eq!(generated.entropy_bits(), 256);
}

#[test]
fn seal_key_and_backup_mac_domain_separation() {
    // 审计 L-4、M-2：封装密钥、元数据 MAC、备份认证码三者互不相同，且只取决于种子与用途
    let v = UnlockedVault::from_mnemonic(Mnemonic::parse(TEST_PHRASE).unwrap());
    let other = UnlockedVault::from_mnemonic(Mnemonic::generate(&mut Fixed(9)));
    let k_ai = v.seal_key("ai-api-key");
    let k_conv = v.seal_key("conversation");
    assert_ne!(*k_ai, *k_conv);
    assert_eq!(*k_ai, *v.seal_key("ai-api-key"));
    assert_ne!(*k_ai, *other.seal_key("ai-api-key"));
    assert_ne!(*k_ai, v.metadata_mac(b"seal-key:ai-api-key"));

    let m = v.backup_mac(b"body");
    assert_eq!(m, v.backup_mac(b"body"));
    assert_ne!(m, v.backup_mac(b"body2"));
    assert_ne!(m, other.backup_mac(b"body"));
    assert_ne!(m, v.metadata_mac(b"body"));
}
