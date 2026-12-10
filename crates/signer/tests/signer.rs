#![allow(clippy::unwrap_used)]
//! 签名器测试：完整流程（加密密钥库 → 计划 → WebAuthn 批准 → 签名 → 解码核对），以及每一项检查的拒绝用例。
use base64::Engine as _;
use chain_evm::TxRequest;
use chain_evm::alloy_primitives::{Bytes, U256, address};
use key_vault::{EncryptedVault, EntropySource, KdfParams, Mnemonic, UnlockedVault};
use p256::ecdsa::{Signature, SigningKey, signature::Signer as _};
use sha2::{Digest as _, Sha256};
use signer::*;

const ORIGIN: &str = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const NOW: u64 = 1_800_000_000;

struct Fixed(u8);
impl EntropySource for Fixed {
    fn fill(&mut self, buf: &mut [u8]) {
        for b in buf.iter_mut() {
            self.0 = self.0.wrapping_mul(29).wrapping_add(3);
            *b = self.0;
        }
    }
}

fn uv_key() -> SigningKey {
    SigningKey::from_slice(&[7u8; 32]).unwrap()
}

fn authenticator() -> RegisteredAuthenticator {
    RegisteredAuthenticator {
        credential_id: b"cred-1".to_vec(),
        public_key: *uv_key().verifying_key(),
        origin: ORIGIN.into(),
        rp_id: ORIGIN.into(),
        sign_count: 0,
    }
}

struct Assert<'a> {
    challenge: [u8; 32],
    ty: &'a str,
    origin: &'a str,
    rp: &'a str,
    flags: u8,
    count: u32,
    key: SigningKey,
    cred: &'a [u8],
}

impl<'a> Assert<'a> {
    fn ok(challenge: [u8; 32], count: u32) -> Self {
        Self {
            challenge,
            ty: "webauthn.get",
            origin: ORIGIN,
            rp: ORIGIN,
            flags: 0x05,
            count,
            key: uv_key(),
            cred: b"cred-1",
        }
    }
    fn build(&self) -> UserVerification {
        let mut ad = Sha256::digest(self.rp.as_bytes()).to_vec();
        ad.push(self.flags);
        ad.extend_from_slice(&self.count.to_be_bytes());
        let ch = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(self.challenge);
        let cd = format!(
            r#"{{"type":"{}","challenge":"{}","origin":"{}","crossOrigin":false}}"#,
            self.ty, ch, self.origin
        )
        .into_bytes();
        let mut msg = ad.clone();
        msg.extend_from_slice(&Sha256::digest(&cd));
        let sig: Signature = self.key.sign(&msg);
        UserVerification {
            credential_id: self.cred.to_vec(),
            authenticator_data: ad,
            client_data_json: cd,
            signature: sig.to_der().as_bytes().to_vec(),
        }
    }
}

fn plan(value_wei: u64) -> EvmPlan {
    let tx = chain_evm::build_eip1559(&TxRequest {
        chain_id: 11155111,
        nonce: 0,
        to: Some(address!("70997970C51812dc3A010C7d01b50e0d17dc79C8")),
        value: U256::from(value_wei),
        input: Bytes::new(),
        gas_limit: 21_000,
        max_fee_per_gas: 30_000_000_000,
        max_priority_fee_per_gas: 1_000_000_000,
    })
    .unwrap();
    EvmPlan {
        plan_id: "plan-1".into(),
        revision: 1,
        chain_id: 11155111,
        account_index: 0,
        unsigned_tx: chain_evm::encode_unsigned(&tx),
        expires_at: NOW + 600,
        policy_version: "1.0.0".into(),
    }
}

fn approval(p: &EvmPlan, uv: UserVerification) -> Approval {
    Approval {
        plan_id: p.plan_id.clone(),
        plan_revision: p.revision,
        plan_digest: p.digest(),
        chain_id: p.chain_id,
        max_fee: (21_000u64 * 30_000_000_000u64) as u128,
        expires_at: NOW + 300,
        proof: ApprovalProof::WebAuthn(uv),
    }
}

fn vault() -> key_vault::UnlockedVault {
    let m = Mnemonic::parse("test test test test test test test test test test test junk").unwrap();
    EncryptedVault::create(&m, b"pw", KdfParams::MIN, &mut Fixed(1))
        .unwrap()
        .unlock(b"pw")
        .unwrap()
}

#[test]
fn end_to_end_and_replay() {
    let v = vault();
    let mut s = Signer::new(authenticator());
    let p = plan(1_000);
    let a = approval(&p, Assert::ok(p.digest(), 1).build());
    let raw = s.authorize_and_sign_evm(&v, &p, &a, NOW).unwrap();
    let d = chain_evm::decode_signed(&raw).unwrap();
    assert_eq!(d.from, address!("f39Fd6e51aad88F6F4ce6aB8827279cffFb92266"));
    assert_eq!(d.tx.value, U256::from(1_000u64));
    // 同一计划再次提交（即使附上新的有效验证）也被拒绝
    let a2 = approval(&p, Assert::ok(p.digest(), 2).build());
    assert_eq!(
        s.authorize_and_sign_evm(&v, &p, &a2, NOW),
        Err(SignerError::Replay)
    );
}

#[test]
fn approval_bound_to_plan() {
    let v = vault();
    let mut s = Signer::new(authenticator());
    let approved = plan(1_000);
    let a = approval(&approved, Assert::ok(approved.digest(), 1).build());
    // 批准之后计划被替换成更大金额（TOCTOU）
    let swapped = plan(999_999_999);
    assert_eq!(
        s.authorize_and_sign_evm(&v, &swapped, &a, NOW),
        Err(SignerError::DigestMismatch)
    );
    // 攻击者把摘要也改成新计划的，但用户验证仍是为原计划做的
    let mut forged = a.clone();
    forged.plan_digest = swapped.digest();
    assert_eq!(
        s.authorize_and_sign_evm(&v, &swapped, &forged, NOW),
        Err(SignerError::UserVerification(UvError::Challenge))
    );
    // 计划修订号不一致
    let mut r2 = approved.clone();
    r2.revision = 2;
    let mut a_r = approval(&r2, Assert::ok(r2.digest(), 1).build());
    a_r.plan_revision = 1;
    assert_eq!(
        s.authorize_and_sign_evm(&v, &r2, &a_r, NOW),
        Err(SignerError::PlanMismatch)
    );
}

#[test]
fn policy_checks() {
    let v = vault();
    let mut s = Signer::new(authenticator());
    let p = plan(1);
    let a = approval(&p, Assert::ok(p.digest(), 1).build());
    assert_eq!(
        s.authorize_and_sign_evm(&v, &p, &a, NOW + 300),
        Err(SignerError::Expired)
    );
    let mut a_chain = a.clone();
    a_chain.chain_id = 1;
    assert_eq!(
        s.authorize_and_sign_evm(&v, &p, &a_chain, NOW),
        Err(SignerError::ChainMismatch)
    );
    let mut a_fee = a.clone();
    a_fee.max_fee = 1;
    assert_eq!(
        s.authorize_and_sign_evm(&v, &p, &a_fee, NOW),
        Err(SignerError::FeeExceedsApproval)
    );
    let mut bad = p.clone();
    bad.unsigned_tx.push(0);
    let a_bad = approval(&bad, Assert::ok(bad.digest(), 1).build());
    assert_eq!(
        s.authorize_and_sign_evm(&v, &bad, &a_bad, NOW),
        Err(SignerError::MalformedTransaction)
    );
    // 以上失败都没有消耗该计划：随后正常批准仍可签名
    assert!(s.authorize_and_sign_evm(&v, &p, &a, NOW).is_ok());
}

#[test]
fn user_verification_checks() {
    let v = vault();
    let p = plan(5);
    let d = p.digest();
    let cases: Vec<(Assert, UvError)> = vec![
        (
            Assert {
                flags: 0x01,
                ..Assert::ok(d, 1)
            },
            UvError::Flags,
        ), // 只有 UP，没有 UV
        (
            Assert {
                flags: 0x04,
                ..Assert::ok(d, 1)
            },
            UvError::Flags,
        ), // 没有 UP
        (
            Assert {
                origin: "https://evil.example",
                ..Assert::ok(d, 1)
            },
            UvError::Origin,
        ),
        (
            Assert {
                ty: "webauthn.create",
                ..Assert::ok(d, 1)
            },
            UvError::Type,
        ),
        (
            Assert {
                rp: "abcdefghijklmnopabcdefghijklmnop",
                ..Assert::ok(d, 1)
            },
            UvError::RpId,
        ), // 只用扩展 ID 做 RP ID 是错的
        (
            Assert {
                key: SigningKey::from_slice(&[9u8; 32]).unwrap(),
                ..Assert::ok(d, 1)
            },
            UvError::Signature,
        ),
        (
            Assert {
                cred: b"other",
                ..Assert::ok(d, 1)
            },
            UvError::Credential,
        ),
        (Assert::ok([0xaa; 32], 1), UvError::Challenge),
    ];
    for (asrt, want) in cases {
        let mut s = Signer::new(authenticator());
        let a = approval(&p, asrt.build());
        assert_eq!(
            s.authorize_and_sign_evm(&v, &p, &a, NOW),
            Err(SignerError::UserVerification(want))
        );
    }
    // 签名计数回退
    let mut s = Signer::new(authenticator());
    let p1 = plan(1);
    s.authorize_and_sign_evm(
        &v,
        &p1,
        &approval(&p1, Assert::ok(p1.digest(), 5).build()),
        NOW,
    )
    .unwrap();
    let p2 = plan(2);
    assert_eq!(
        s.authorize_and_sign_evm(
            &v,
            &p2,
            &approval(&p2, Assert::ok(p2.digest(), 5).build()),
            NOW
        ),
        Err(SignerError::UserVerification(UvError::SignCount))
    );
    // 签名被篡改的 clientData
    let mut uv = Assert::ok(p2.digest(), 6).build();
    uv.client_data_json = b"{not json".to_vec();
    assert_eq!(
        s.authorize_and_sign_evm(&v, &p2, &approval(&p2, uv), NOW),
        Err(SignerError::UserVerification(UvError::ClientData))
    );
}

#[test]
fn plan_digest_is_stable_and_sensitive() {
    let p = plan(1);
    assert_eq!(p.digest(), plan(1).digest());
    let mut q = p.clone();
    q.account_index = 1;
    assert_ne!(p.digest(), q.digest());
    let mut q = p.clone();
    q.expires_at += 1;
    assert_ne!(p.digest(), q.digest());
    let fp = wallet_encoding::fingerprint(&wallet_encoding::Digest {
        encoding_version: 1,
        value: p.digest(),
    });
    assert_eq!(fp.len(), 19);
}

// ---------------------------------------------------------------------------
// 消息签名（EIP-191 / EIP-712）与密码回退
// ---------------------------------------------------------------------------

fn msg_plan(kind: MessageKind, payload: &[u8]) -> EvmMessagePlan {
    EvmMessagePlan {
        plan_id: "msg-1".into(),
        revision: 1,
        chain_id: 11155111,
        account_index: 0,
        kind,
        payload: payload.to_vec(),
        expires_at: NOW + 600,
        policy_version: "1.0.0".into(),
    }
}

fn msg_approval(p: &EvmMessagePlan, proof: ApprovalProof) -> Approval {
    Approval {
        plan_id: p.plan_id.clone(),
        plan_revision: p.revision,
        plan_digest: p.digest(),
        chain_id: p.chain_id,
        max_fee: 0,
        expires_at: NOW + 300,
        proof,
    }
}

const TYPED: &str = r#"{"types":{"EIP712Domain":[{"name":"name","type":"string"},{"name":"version","type":"string"},{"name":"chainId","type":"uint256"},{"name":"verifyingContract","type":"address"}],"Person":[{"name":"name","type":"string"},{"name":"wallet","type":"address"}],"Mail":[{"name":"from","type":"Person"},{"name":"to","type":"Person"},{"name":"contents","type":"string"}]},"primaryType":"Mail","domain":{"name":"Ether Mail","version":"1","chainId":1,"verifyingContract":"0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC"},"message":{"from":{"name":"Cow","wallet":"0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826"},"to":{"name":"Bob","wallet":"0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB"},"contents":"Hello, Bob!"}}"#;

#[test]
fn eip712_official_example_hash() {
    // EIP-712 规范示例的签名哈希
    let i = chain_evm::eip712_parse(TYPED.as_bytes()).unwrap();
    assert_eq!(
        hex::encode(i.signing_hash),
        "be609aee343fb3c4b28e1df9e632fca64fcfaede20f02e86244efddf30957bd2"
    );
    assert_eq!(i.primary_type, "Mail");
    assert_eq!(i.domain_chain_id, Some(1));
}

#[test]
fn personal_sign_recovers_account() {
    let v = vault();
    let mut s = Signer::new(authenticator());
    let p = msg_plan(MessageKind::Personal, b"hello");
    let a = msg_approval(
        &p,
        ApprovalProof::WebAuthn(Assert::ok(p.digest(), 1).build()),
    );
    let sig = s.authorize_and_sign_evm_message(&v, &p, &a, NOW).unwrap();
    let h = chain_evm::eip191_hash(b"hello").unwrap();
    assert_eq!(
        chain_evm::recover_hash(&h, &sig).unwrap(),
        address!("f39Fd6e51aad88F6F4ce6aB8827279cffFb92266")
    );
    // 重放被拒
    let a2 = msg_approval(
        &p,
        ApprovalProof::WebAuthn(Assert::ok(p.digest(), 2).build()),
    );
    assert_eq!(
        s.authorize_and_sign_evm_message(&v, &p, &a2, NOW),
        Err(SignerError::Replay)
    );
}

#[test]
fn typed_data_chain_must_match_plan() {
    let v = vault();
    let mut s = Signer::new(authenticator());
    // 域 chainId = 1，计划为 Sepolia：拒绝
    let p = msg_plan(MessageKind::TypedDataV4, TYPED.as_bytes());
    let a = msg_approval(
        &p,
        ApprovalProof::WebAuthn(Assert::ok(p.digest(), 1).build()),
    );
    assert_eq!(
        s.authorize_and_sign_evm_message(&v, &p, &a, NOW),
        Err(SignerError::ChainMismatch)
    );
    let mut p1 = msg_plan(MessageKind::TypedDataV4, TYPED.as_bytes());
    p1.chain_id = 1;
    let a1 = msg_approval(
        &p1,
        ApprovalProof::WebAuthn(Assert::ok(p1.digest(), 2).build()),
    );
    let sig = s.authorize_and_sign_evm_message(&v, &p1, &a1, NOW).unwrap();
    let h = chain_evm::eip712_parse(TYPED.as_bytes())
        .unwrap()
        .signing_hash;
    assert_eq!(
        chain_evm::recover_hash(&h, &sig).unwrap(),
        address!("f39Fd6e51aad88F6F4ce6aB8827279cffFb92266")
    );
}

#[test]
fn malformed_typed_data_rejected() {
    let v = vault();
    let mut s = Signer::new(authenticator());
    let p = msg_plan(MessageKind::TypedDataV4, b"{\"types\":{}}");
    let a = msg_approval(
        &p,
        ApprovalProof::WebAuthn(Assert::ok(p.digest(), 1).build()),
    );
    assert_eq!(
        s.authorize_and_sign_evm_message(&v, &p, &a, NOW),
        Err(SignerError::MalformedMessage)
    );
}

#[test]
fn password_fallback_and_no_downgrade() {
    let m = Mnemonic::parse("test test test test test test test test test test test junk").unwrap();
    let enc = EncryptedVault::create(&m, b"correct-pw", KdfParams::MIN, &mut Fixed(9)).unwrap();
    let v = enc.unlock(b"correct-pw").unwrap();
    let mut s = Signer::with_password_fallback(enc.clone());
    let p = plan(5);
    // 错误密码
    let bad = approval_with(&p, ApprovalProof::Password(b"wrong".to_vec()));
    assert_eq!(
        s.authorize_and_sign_evm(&v, &p, &bad, NOW),
        Err(SignerError::Password)
    );
    // 未登记认证器时提交 WebAuthn：拒绝（没有可核验的公钥）
    let wa = approval_with(
        &p,
        ApprovalProof::WebAuthn(Assert::ok(p.digest(), 1).build()),
    );
    assert_eq!(
        s.authorize_and_sign_evm(&v, &p, &wa, NOW),
        Err(SignerError::ProofKindNotAllowed)
    );
    let ok = approval_with(&p, ApprovalProof::Password(b"correct-pw".to_vec()));
    assert!(s.authorize_and_sign_evm(&v, &p, &ok, NOW).is_ok());

    // 已登记认证器：密码回退被拒（防降级）
    let mut s2 = Signer::new(authenticator());
    let p2 = plan(6);
    let pw = approval_with(&p2, ApprovalProof::Password(b"correct-pw".to_vec()));
    assert_eq!(
        s2.authorize_and_sign_evm(&v, &p2, &pw, NOW),
        Err(SignerError::ProofKindNotAllowed)
    );
}

fn approval_with(p: &EvmPlan, proof: ApprovalProof) -> Approval {
    Approval {
        plan_id: p.plan_id.clone(),
        plan_revision: p.revision,
        plan_digest: p.digest(),
        chain_id: p.chain_id,
        max_fee: (21_000u64 * 30_000_000_000u64) as u128,
        expires_at: NOW + 300,
        proof,
    }
}

// ---------------------------------------------------------------------------
// Bitcoin PSBT：导出 → 导入还原同一计划 → 批准签名 → 终结
// ---------------------------------------------------------------------------

fn btc_plan(v: &key_vault::UnlockedVault) -> BtcPlan {
    use chain_bitcoin::{Network, ScriptKind};
    let net = Network::Regtest;
    let pay = {
        let k = v.btc_secret_key(84, 1, 1, 0, 0).unwrap(); // 另一个账户：视为外部地址
        chain_bitcoin::address_from_script(
            &chain_bitcoin::script_for_key(ScriptKind::P2wpkh, &k).unwrap(),
            net,
        )
        .unwrap()
    };
    let change = {
        let k = v.btc_secret_key(84, 1, 0, 1, 2).unwrap();
        chain_bitcoin::address_from_script(
            &chain_bitcoin::script_for_key(ScriptKind::P2wpkh, &k).unwrap(),
            net,
        )
        .unwrap()
    };
    BtcPlan {
        plan_id: "btc-psbt-1".into(),
        revision: 1,
        network: net,
        account_index: 0,
        inputs: vec![
            BtcInputRef {
                txid: [0x11; 32],
                vout: 0,
                value: 150_000,
                kind: ScriptKind::P2wpkh,
                change: 0,
                index: 0,
            },
            BtcInputRef {
                txid: [0x22; 32],
                vout: 3,
                value: 90_000,
                kind: ScriptKind::P2tr,
                change: 0,
                index: 4,
            },
        ],
        outputs: vec![
            BtcOutputPlan {
                address: pay,
                value: 200_000,
                change: None,
            },
            BtcOutputPlan {
                address: change,
                value: 38_000,
                change: Some((ScriptKind::P2wpkh, 2)),
            },
        ],
        lock_time: 0,
        expires_at: NOW + 300,
        policy_version: "policy/v1".into(),
    }
}

#[test]
fn btc_psbt_export_import_sign_finalize() {
    let m = Mnemonic::parse("test test test test test test test test test test test junk").unwrap();
    let enc = EncryptedVault::create(&m, b"correct-pw", KdfParams::MIN, &mut Fixed(9)).unwrap();
    let v = enc.unlock(b"correct-pw").unwrap();
    let plan = btc_plan(&v);
    let psbt = btc_plan_psbt(&v, &plan).unwrap();
    let bytes = psbt.serialize();

    // 导入：还原出与原计划相同的输入、输出（含找零识别）
    let (parsed, imp) = import_btc_psbt(&v, chain_bitcoin::Network::Regtest, &bytes).unwrap();
    assert_eq!(imp.account_index, 0);
    assert_eq!(imp.inputs, plan.inputs);
    assert_eq!(imp.outputs, plan.outputs);
    let plan2 = BtcPlan {
        plan_id: "btc-psbt-2".into(),
        inputs: imp.inputs,
        outputs: imp.outputs,
        lock_time: imp.lock_time,
        ..plan.clone()
    };

    // 正常批准与签名，签名结果可终结原 PSBT
    let mut s = Signer::with_password_fallback(enc.clone());
    let a = Approval {
        plan_id: plan2.plan_id.clone(),
        plan_revision: plan2.revision,
        plan_digest: plan2.digest(),
        chain_id: btc_chain_code(plan2.network),
        max_fee: (2_000u64) as u128,
        expires_at: NOW + 300,
        proof: ApprovalProof::Password(b"correct-pw".to_vec()),
    };
    let raw = s
        .authorize_and_sign_btc(&v, &plan2, &a, NOW, &[5; 32])
        .unwrap();
    let mut fin = parsed.clone();
    fin.finalize_with(&raw).unwrap();
    assert_eq!(fin.extract().unwrap(), raw);

    // 已签名的 PSBT 不能再次导入
    assert_eq!(
        import_btc_psbt(&v, chain_bitcoin::Network::Regtest, &fin.serialize()).unwrap_err(),
        PsbtImportError::AlreadySigned(0)
    );
    // 网络不符：路径中的币种不匹配，视为外部输入
    assert_eq!(
        import_btc_psbt(&v, chain_bitcoin::Network::Bitcoin, &bytes).unwrap_err(),
        PsbtImportError::ForeignInput(0)
    );
    // 其他钱包（指纹不同）的 PSBT
    let other = UnlockedVault::from_mnemonic(Mnemonic::parse("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about").unwrap());
    assert_eq!(
        import_btc_psbt(&other, chain_bitcoin::Network::Regtest, &bytes).unwrap_err(),
        PsbtImportError::ForeignInput(0)
    );
    // 派生路径被改成另一个索引：重新派生的脚本不符，视为外部输入
    let mut forged = psbt.clone();
    for kv in forged.inputs[0].iter_mut() {
        if kv.key[0] == 0x06 {
            let n = kv.value.len();
            kv.value[n - 4] ^= 1;
        }
    }
    assert_eq!(
        import_btc_psbt(&v, chain_bitcoin::Network::Regtest, &forged.serialize()).unwrap_err(),
        PsbtImportError::ForeignInput(0)
    );
    // 找零输出的派生信息被去掉：作为普通收款输出显示（不会被当成找零隐藏）
    let mut nochange = psbt.clone();
    nochange.outputs[1].clear();
    let (_, imp) =
        import_btc_psbt(&v, chain_bitcoin::Network::Regtest, &nochange.serialize()).unwrap();
    assert_eq!(imp.outputs[1].change, None);
}
