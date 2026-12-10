#![allow(clippy::unwrap_used, clippy::expect_used)]
//! 统一签名路径：签名器只认 `SigningAdapter`，新链只需实现适配器；套件经注册表解析。
use chain_api::{
    ChainError, KeyRef, Prepared, PublicKeys, SignRequest, SignedPart, SigningAdapter, SigningPlan,
    suite, suites,
};
use chain_evm::TxRequest;
use chain_evm::alloy_primitives::{Bytes, U256, address};
use crypto_api::{SignatureInput, SuiteId, VerifyOutcome};
use key_vault::{EncryptedVault, EntropySource, KdfParams, Mnemonic, UnlockedVault};
use signer::*;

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

fn setup() -> (UnlockedVault, Signer) {
    let m = Mnemonic::parse("test test test test test test test test test test test junk").unwrap();
    let enc = EncryptedVault::create(&m, b"pw", KdfParams::MIN, &mut Fixed(1)).unwrap();
    (
        enc.unlock(b"pw").unwrap(),
        Signer::with_password_fallback(enc),
    )
}

fn approval(p: &dyn SigningPlan, max_fee: u128) -> Approval {
    Approval {
        plan_id: p.plan_id().into(),
        plan_revision: p.revision(),
        plan_digest: p.digest(),
        chain_id: p.chain_code(),
        max_fee,
        expires_at: NOW + 300,
        proof: ApprovalProof::Password(b"pw".to_vec()),
    }
}

#[test]
fn suite_ids_match_classic_provider() {
    assert_eq!(suites::SECP256K1_ECDSA, crypto_classic::SUITE_ECDSA);
    assert_eq!(suites::SECP256K1_BIP340, crypto_classic::SUITE_BIP340);
    assert_eq!(
        suites::SECP256K1_BIP341_KEYPATH,
        crypto_classic::SUITE_BIP341_KEYPATH
    );
}

/// 经注册表签出的 EVM 交易，与直接用 k256（RFC 6979）签名的结果逐字节一致；地址与 BIP-44 首地址一致。
#[test]
fn evm_registry_path_matches_direct_signing() {
    let (v, mut s) = setup();
    let tx = chain_evm::build_eip1559(&TxRequest {
        chain_id: 1,
        nonce: 3,
        to: Some(address!("70997970C51812dc3A010C7d01b50e0d17dc79C8")),
        value: U256::from(12345u64),
        input: Bytes::new(),
        gas_limit: 21_000,
        max_fee_per_gas: 2_000_000_000,
        max_priority_fee_per_gas: 1_000_000_000,
    })
    .unwrap();
    let plan = EvmPlan {
        plan_id: "p".into(),
        revision: 1,
        chain_id: 1,
        account_index: 0,
        unsigned_tx: chain_evm::encode_unsigned(&tx),
        expires_at: NOW + 600,
        policy_version: "1".into(),
    };
    let raw = s
        .authorize_and_sign_evm(&v, &plan, &approval(&plan, 42_000_000_000_000), NOW)
        .unwrap();
    let direct = chain_evm::sign(tx, &v.evm_signing_key(0).unwrap()).unwrap();
    assert_eq!(raw, direct);
    assert_eq!(
        chain_evm::decode_signed(&raw).unwrap().from,
        address!("f39Fd6e51aad88F6F4ce6aB8827279cffFb92266")
    );
}

// --- 一条“新链”：只实现适配器，签名器与密码层不改动 ---

struct ToyPlan {
    id: String,
    payload: Vec<u8>,
}

impl SigningPlan for ToyPlan {
    fn plan_id(&self) -> &str {
        &self.id
    }
    fn revision(&self) -> u32 {
        1
    }
    fn chain_code(&self) -> u64 {
        9_000_000_001
    }
    fn expires_at(&self) -> u64 {
        NOW + 600
    }
    fn digest(&self) -> [u8; 32] {
        chain_bitcoin::sha256(&self.payload)
    }
}

/// 以 BIP-340 Schnorr 签名 SHA-256(payload)，路径 m/44'/9999'/0'/0/0；输出 x-only 公钥 ‖ 签名。
struct ToyAdapter;

fn toy_key() -> KeyRef {
    KeyRef::bip44(44, 9999, 0, 0, 0)
}

impl SigningAdapter for ToyAdapter {
    type Plan = ToyPlan;
    type Unsigned = Vec<u8>;
    fn prepare(
        &self,
        plan: &ToyPlan,
        keys: &dyn PublicKeys,
    ) -> Result<Prepared<Vec<u8>>, ChainError> {
        let s = suite(suites::SECP256K1_BIP340)?;
        let pk = keys.public_key(&toy_key(), &s)?;
        Ok(Prepared {
            unsigned: pk.0,
            requests: vec![SignRequest {
                key: toy_key(),
                mode: suites::MODE_PREHASH.into(),
                suite: s,
                message: chain_bitcoin::sha256(&plan.payload).to_vec(),
                context: Vec::new(),
            }],
            max_fee: 7,
        })
    }
    fn assemble(
        &self,
        _plan: &ToyPlan,
        pk: Vec<u8>,
        parts: Vec<SignedPart>,
    ) -> Result<Vec<u8>, ChainError> {
        let p = parts.into_iter().next().ok_or(ChainError::SelfCheck)?;
        if p.public_key.0 != pk {
            return Err(ChainError::SelfCheck);
        }
        Ok([pk, p.signature.0].concat())
    }
}

#[test]
fn new_chain_via_adapter_only() {
    let (v, mut s) = setup();
    let plan = ToyPlan {
        id: "toy".into(),
        payload: b"hello".to_vec(),
    };
    let rnd = crypto_api::SigningRandomness::from_bytes([5; 32]);
    // 费用超过批准上限被拒（通用检查对新链同样生效）
    assert_eq!(
        s.authorize_and_sign(&v, &ToyAdapter, &plan, &approval(&plan, 6), NOW, &rnd),
        Err(SignerError::FeeExceedsApproval)
    );
    let mut bad = approval(&plan, 7);
    bad.chain_id = 1;
    assert_eq!(
        s.authorize_and_sign(&v, &ToyAdapter, &plan, &bad, NOW, &rnd),
        Err(SignerError::ChainMismatch)
    );
    let out = s
        .authorize_and_sign(&v, &ToyAdapter, &plan, &approval(&plan, 7), NOW, &rnd)
        .unwrap();
    assert_eq!(out.len(), 32 + 64);
    // 用注册表的验证实现独立核对
    let reg = crypto_registry::Registry::release();
    let sid = SuiteId::parse(suites::SECP256K1_BIP340).unwrap();
    let input = SignatureInput {
        suite_id: sid.clone(),
        mode: suites::MODE_PREHASH.into(),
        message: chain_bitcoin::sha256(b"hello").to_vec(),
        context: vec![],
    };
    let ok = reg
        .resolve(&sid, crypto_api::Operation::Verify)
        .unwrap()
        .verify(
            &sid,
            &crypto_api::PublicKey(out[..32].to_vec()),
            &input,
            &crypto_api::Signature(out[32..].to_vec()),
        )
        .unwrap();
    assert_eq!(ok, VerifyOutcome::Valid);
    // 防重放
    assert_eq!(
        s.authorize_and_sign(&v, &ToyAdapter, &plan, &approval(&plan, 7), NOW, &rnd),
        Err(SignerError::Replay)
    );
}

/// Safe 保险箱成员签名：混合 = ECDSA(裸 safeTxHash，v=27/28) ‖ ML-DSA-44(pure)；纯 = 只有 ML-DSA。
#[test]
fn safe_owner_signature_hybrid_and_pure() {
    use chain_evm::safe::*;
    let (v, mut s) = setup();
    let owner = owner_public(&VaultKeys::new(&v), 0).unwrap();
    assert_eq!(owner.mldsa_pk.len(), 1312);
    // 成员 ECDSA 与普通账户不同
    let normal = chain_evm::address_from_pubkey(
        &VaultKeys::new(&v)
            .public_key(
                &chain_evm::plan::account_key(0),
                &suite(suites::SECP256K1_ECDSA).unwrap(),
            )
            .unwrap()
            .0,
    )
    .unwrap();
    assert_ne!(owner.ecdsa, normal);

    let safe = address!("00000000000000000000000000000000000005af");
    let tx = SafeTx::call(
        address!("0000000000000000000000000000000000000b0b"),
        U256::from(7),
        vec![],
        U256::ZERO,
    );
    for hybrid in [true, false] {
        let plan = SafeOwnerPlan {
            plan_id: format!("safe-{hybrid}"),
            revision: 1,
            chain_id: 31337,
            safe,
            owner_index: 0,
            hybrid,
            tx: tx.clone(),
            expires_at: NOW + 600,
            policy_version: "test".into(),
        };
        let sig = s
            .authorize_and_sign_safe(&v, &plan, &approval(&plan, 0), NOW, &[9u8; 32])
            .unwrap();
        let h = plan.safe_tx_hash();
        let pq = if hybrid {
            assert_eq!(sig.len(), 2485);
            let e: [u8; 65] = sig[..65].try_into().unwrap();
            assert_eq!(chain_evm::recover_hash(&h, &e).unwrap(), owner.ecdsa);
            &sig[65..]
        } else {
            assert_eq!(sig.len(), 2420);
            &sig[..]
        };
        let reg = crypto_registry::Registry::release();
        let id = SuiteId::parse(suites::ML_DSA_44).unwrap();
        let out = reg
            .resolve(&id, crypto_api::Operation::Verify)
            .unwrap()
            .verify(
                &id,
                &crypto_api::PublicKey(owner.mldsa_pk.clone()),
                &SignatureInput {
                    suite_id: id.clone(),
                    mode: "pure".into(),
                    message: h.to_vec(),
                    context: vec![],
                },
                &crypto_api::Signature(pq.to_vec()),
            )
            .unwrap();
        assert_eq!(out, VerifyOutcome::Valid);
    }
}
