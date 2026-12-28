//! 浏览器 WASM 绑定（架构 §3、§4；ADR-004）。
//!
//! 边界约定：
//! - 秘密（助记词熵、派生私钥）只存在于 [`Session`] 内部的 WASM 线性内存中，不返回给 JS。
//!   例外只有两处，且都要求用户在可信界面输入密码：创建钱包时返回一次助记词供抄写，以及 [`Session::export_mnemonic`]。
//! - 所有结构化参数都以 JSON 字符串传入并严格解析（未知字段拒绝）。
//! - 随机数由宿主（`crypto.getRandomValues`）提供，以字节形式传入。
//! - 错误以字符串返回，格式为 `错误码` 或 `错误码:细节`，不包含秘密。

use base64::Engine as _;
use chain_evm::alloy_primitives::{Address, Bytes, U256};
use crypto_api::{Operation, SuiteId};
use key_vault::{EncryptedVault, EntropySource, KdfParams, Mnemonic, UnlockedVault};
use serde::{Deserialize, Serialize};
use signer::{
    Approval, ApprovalProof, EvmMessagePlan, EvmPlan, MessageKind, RegisteredAuthenticator, Signer,
    UserVerification,
};
use std::collections::BTreeMap;
use wallet_encoding::{Value, decode_with_limit, encode};
use wasm_bindgen::prelude::*;
use zeroize::{Zeroize, Zeroizing};

type R<T> = Result<T, JsError>;

mod safe;

fn err(code: &str) -> JsError {
    JsError::new(code)
}

fn err_dbg(code: &str, e: impl core::fmt::Debug) -> JsError {
    JsError::new(&format!("{code}:{e:?}"))
}

/// 宿主提供的随机字节，按顺序消费；不足时报错（不回退到弱随机）。
struct HostEntropy<'a> {
    buf: &'a [u8],
    pos: usize,
    exhausted: bool,
}

impl EntropySource for HostEntropy<'_> {
    fn fill(&mut self, out: &mut [u8]) {
        if self.pos + out.len() > self.buf.len() {
            self.exhausted = true;
            out.fill(0);
            return;
        }
        out.copy_from_slice(&self.buf[self.pos..self.pos + out.len()]);
        self.pos += out.len();
    }
}

fn kdf(m_kib: u32, t: u32, p: u32) -> R<KdfParams> {
    let k = KdfParams { m_kib, t, p };
    k.validate().map_err(|_| err("KDF_PARAMS_OUT_OF_BOUNDS"))?;
    Ok(k)
}

/// 创建新钱包所需的随机字节数：32（助记词熵）+ 16（盐）+ 12（nonce）。
pub const CREATE_ENTROPY_BYTES: usize = 60;
/// 导入或改密码所需的随机字节数：16（盐）+ 12（nonce）。
pub const ENCRYPT_ENTROPY_BYTES: usize = 28;
/// 新密码的最低字节数（审计 M-1）。界面另有按字符数与字符种类的强度检查；这里是核心的兜底。
/// 只约束新设密码：已有钱包用旧密码解锁、签名、导出不受影响。
pub const MIN_NEW_PASSWORD_BYTES: usize = 12;

#[wasm_bindgen]
pub struct Created {
    vault: Vec<u8>,
    mnemonic: Zeroizing<String>,
}

#[wasm_bindgen]
impl Created {
    /// 加密密钥库文件（规范编码 v1）。
    #[wasm_bindgen(getter)]
    pub fn vault(&self) -> Vec<u8> {
        self.vault.clone()
    }
    /// 助记词，只在创建时返回一次，供用户抄写。读取后调用 `free()`（释放时清零）。
    /// 直接从受清零保护的缓冲区生成 JS 字符串，不在 WASM 堆里留下未清零的副本（审计 L-2）。
    #[wasm_bindgen(getter, unchecked_return_type = "string")]
    pub fn mnemonic(&self) -> JsValue {
        JsValue::from_str(&self.mnemonic)
    }
}

/// 创建钱包：生成 24 词助记词并用密码加密。
#[wasm_bindgen]
pub fn vault_create(password: String, entropy: &[u8], m_kib: u32, t: u32, p: u32) -> R<Created> {
    // 取得所有权并在返回时清零（审计 L-2）：JS 传入的字符串复制进 WASM 堆后不留明文
    let password = Zeroizing::new(password);
    if entropy.len() != CREATE_ENTROPY_BYTES {
        return Err(err("ENTROPY_LENGTH"));
    }
    if password.len() < MIN_NEW_PASSWORD_BYTES {
        return Err(err("PASSWORD_TOO_SHORT"));
    }
    let params = kdf(m_kib, t, p)?;
    let mut rng = HostEntropy {
        buf: entropy,
        pos: 0,
        exhausted: false,
    };
    let m = Mnemonic::generate(&mut rng);
    let v = EncryptedVault::create(&m, password.as_bytes(), params, &mut rng)
        .map_err(|e| err_dbg("VAULT", e))?;
    if rng.exhausted {
        return Err(err("ENTROPY_LENGTH"));
    }
    Ok(Created {
        vault: v.0,
        mnemonic: m.phrase(),
    })
}

/// 导入助记词（12 或 24 词）并加密。
#[wasm_bindgen]
pub fn vault_import(
    phrase: String,
    password: String,
    entropy: &[u8],
    m_kib: u32,
    t: u32,
    p: u32,
) -> R<Vec<u8>> {
    let phrase = Zeroizing::new(phrase);
    let password = Zeroizing::new(password);
    if entropy.len() != ENCRYPT_ENTROPY_BYTES {
        return Err(err("ENTROPY_LENGTH"));
    }
    if password.len() < MIN_NEW_PASSWORD_BYTES {
        return Err(err("PASSWORD_TOO_SHORT"));
    }
    let params = kdf(m_kib, t, p)?;
    let m = Mnemonic::parse(&phrase).map_err(|_| err("INVALID_MNEMONIC"))?;
    let mut rng = HostEntropy {
        buf: entropy,
        pos: 0,
        exhausted: false,
    };
    let v = EncryptedVault::create(&m, password.as_bytes(), params, &mut rng)
        .map_err(|e| err_dbg("VAULT", e))?;
    if rng.exhausted {
        return Err(err("ENTROPY_LENGTH"));
    }
    Ok(v.0)
}

/// 检查助记词格式（词表与校验和），不保留任何状态。
#[wasm_bindgen]
pub fn mnemonic_is_valid(phrase: &str) -> bool {
    Mnemonic::parse(phrase).is_ok()
}

/// 修改密码：用旧密码解锁、新密码重新加密。
#[wasm_bindgen]
pub fn vault_change_password(
    vault: &[u8],
    old: String,
    new: String,
    entropy: &[u8],
    m_kib: u32,
    t: u32,
    p: u32,
) -> R<Vec<u8>> {
    if entropy.len() != ENCRYPT_ENTROPY_BYTES {
        return Err(err("ENTROPY_LENGTH"));
    }
    let old = Zeroizing::new(old);
    let new = Zeroizing::new(new);
    if new.len() < MIN_NEW_PASSWORD_BYTES {
        return Err(err("PASSWORD_TOO_SHORT"));
    }
    let params = kdf(m_kib, t, p)?;
    let mut rng = HostEntropy {
        buf: entropy,
        pos: 0,
        exhausted: false,
    };
    let v = EncryptedVault(vault.to_vec())
        .change_password(old.as_bytes(), new.as_bytes(), params, &mut rng)
        .map_err(|e| match e {
            key_vault::VaultError::WrongPasswordOrCorrupted => err("WRONG_PASSWORD"),
            other => err_dbg("VAULT", other),
        })?;
    Ok(v.0)
}

// ---------------------------------------------------------------------------
// 认证器记录（ADR-004 §3）：公钥存放在密钥库之外，用由种子派生的 MAC 保护，防止被替换
// ---------------------------------------------------------------------------

const AUTH_RECORD_FORMAT: &str = "pqw-authenticator";
/// P-256 SubjectPublicKeyInfo 的固定前缀（id-ecPublicKey + prime256v1，未压缩点）。
const P256_SPKI_PREFIX: [u8; 26] = [
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a,
    0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
];

fn auth_body(a: &RegisteredAuthenticator) -> Value {
    let mut m = BTreeMap::new();
    m.insert("format".into(), Value::Text(AUTH_RECORD_FORMAT.into()));
    m.insert("credentialId".into(), Value::Bytes(a.credential_id.clone()));
    m.insert(
        "publicKey".into(),
        Value::Bytes(a.public_key.to_sec1_point(false).as_bytes().to_vec()),
    );
    m.insert("origin".into(), Value::Text(a.origin.clone()));
    m.insert("rpId".into(), Value::Text(a.rp_id.clone()));
    m.insert("signCount".into(), Value::Int(a.sign_count as i64));
    Value::Map(m)
}

fn auth_record(v: &UnlockedVault, a: &RegisteredAuthenticator) -> Vec<u8> {
    let body = encode(&auth_body(a));
    let mac = v.metadata_mac(&body);
    let mut m = BTreeMap::new();
    m.insert("body".into(), Value::Bytes(body));
    m.insert("mac".into(), Value::Bytes(mac.to_vec()));
    encode(&Value::Map(m))
}

fn parse_auth_record(v: &UnlockedVault, rec: &[u8]) -> R<RegisteredAuthenticator> {
    let bad = || err("AUTHENTICATOR_RECORD_INVALID");
    let Value::Map(mut outer) = decode_with_limit(rec, 4096).map_err(|_| bad())? else {
        return Err(bad());
    };
    let (Some(Value::Bytes(body)), Some(Value::Bytes(mac))) =
        (outer.remove("body"), outer.remove("mac"))
    else {
        return Err(bad());
    };
    if !outer.is_empty() || mac.len() != 32 {
        return Err(bad());
    }
    let expect = v.metadata_mac(&body);
    // 常量时间比较
    let diff = expect
        .iter()
        .zip(mac.iter())
        .fold(0u8, |acc, (a, b)| acc | (a ^ b));
    if diff != 0 {
        return Err(bad());
    }
    let Value::Map(m) = decode_with_limit(&body, 4096).map_err(|_| bad())? else {
        return Err(bad());
    };
    if m.get("format") != Some(&Value::Text(AUTH_RECORD_FORMAT.into())) || m.len() != 6 {
        return Err(bad());
    }
    let bytes = |k: &str| match m.get(k) {
        Some(Value::Bytes(b)) => Ok(b.clone()),
        _ => Err(bad()),
    };
    let text = |k: &str| match m.get(k) {
        Some(Value::Text(t)) => Ok(t.clone()),
        _ => Err(bad()),
    };
    let count = match m.get("signCount") {
        Some(Value::Int(i)) => u32::try_from(*i).map_err(|_| bad())?,
        _ => return Err(bad()),
    };
    Ok(RegisteredAuthenticator {
        credential_id: bytes("credentialId")?,
        public_key: p256::ecdsa::VerifyingKey::from_sec1_bytes(&bytes("publicKey")?)
            .map_err(|_| bad())?,
        origin: text("origin")?,
        rp_id: text("rpId")?,
        sign_count: count,
    })
}

// ---------------------------------------------------------------------------
// JSON 结构（与扩展 TS 侧 `shared/core-types.ts` 一致）
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct TxRequestJson {
    chain_id: u64,
    nonce: u64,
    to: Option<String>,
    /// 十进制 wei
    value: String,
    /// 0x 十六进制
    data: String,
    gas_limit: u64,
    /// 十进制 wei
    max_fee_per_gas: String,
    max_priority_fee_per_gas: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct EvmPlanJson {
    plan_id: String,
    revision: u32,
    chain_id: u64,
    account_index: u32,
    unsigned_tx: String,
    expires_at: u64,
    policy_version: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct EvmMessagePlanJson {
    plan_id: String,
    revision: u32,
    chain_id: u64,
    account_index: u32,
    /// "personal" | "typedDataV4"
    kind: String,
    /// 0x 十六进制
    payload: String,
    expires_at: u64,
    policy_version: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all_fields = "camelCase", tag = "kind")]
enum ProofJson {
    #[serde(rename = "webauthn")]
    WebAuthn {
        credential_id: String,
        authenticator_data: String,
        #[serde(rename = "clientDataJSON")]
        client_data_json: String,
        signature: String,
    },
    #[serde(rename = "password")]
    Password { password: String },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ApprovalJson {
    plan_id: String,
    plan_revision: u32,
    plan_digest: String,
    chain_id: u64,
    /// 十进制 wei；消息签名为 "0"
    max_fee_wei: String,
    expires_at: u64,
    proof: ProofJson,
}

fn hex_bytes(s: &str) -> R<Vec<u8>> {
    let t = s.strip_prefix("0x").ok_or_else(|| err("HEX"))?;
    hex::decode(t).map_err(|_| err("HEX"))
}

fn b64(s: &str) -> R<Vec<u8>> {
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(s)
        .map_err(|_| err("BASE64"))
}

fn dec_u256(s: &str) -> R<U256> {
    if s.is_empty()
        || s.len() > 78
        || !s.bytes().all(|b| b.is_ascii_digit())
        || (s.len() > 1 && s.starts_with('0'))
    {
        return Err(err("AMOUNT"));
    }
    U256::from_str_radix(s, 10).map_err(|_| err("AMOUNT"))
}

fn dec_u128(s: &str) -> R<u128> {
    let v = dec_u256(s)?;
    u128::try_from(v).map_err(|_| err("AMOUNT"))
}

fn parse_json<T: for<'de> Deserialize<'de>>(s: &str) -> R<T> {
    if s.len() > 256 * 1024 {
        return Err(err("JSON_TOO_LARGE"));
    }
    serde_json::from_str(s).map_err(|e| err_dbg("JSON", e.to_string()))
}

fn to_plan(p: EvmPlanJson) -> R<EvmPlan> {
    Ok(EvmPlan {
        plan_id: p.plan_id,
        revision: p.revision,
        chain_id: p.chain_id,
        account_index: p.account_index,
        unsigned_tx: hex_bytes(&p.unsigned_tx)?,
        expires_at: p.expires_at,
        policy_version: p.policy_version,
    })
}

fn to_message_plan(p: EvmMessagePlanJson) -> R<EvmMessagePlan> {
    let kind = match p.kind.as_str() {
        "personal" => MessageKind::Personal,
        "typedDataV4" => MessageKind::TypedDataV4,
        _ => return Err(err("MESSAGE_KIND")),
    };
    Ok(EvmMessagePlan {
        plan_id: p.plan_id,
        revision: p.revision,
        chain_id: p.chain_id,
        account_index: p.account_index,
        kind,
        payload: hex_bytes(&p.payload)?,
        expires_at: p.expires_at,
        policy_version: p.policy_version,
    })
}

fn to_approval(a: ApprovalJson) -> R<Approval> {
    let d = hex_bytes(&a.plan_digest)?;
    let plan_digest: [u8; 32] = d.try_into().map_err(|_| err("DIGEST_LENGTH"))?;
    let proof = match a.proof {
        ProofJson::WebAuthn {
            credential_id,
            authenticator_data,
            client_data_json,
            signature,
        } => ApprovalProof::WebAuthn(UserVerification {
            credential_id: b64(&credential_id)?,
            authenticator_data: b64(&authenticator_data)?,
            client_data_json: b64(&client_data_json)?,
            signature: b64(&signature)?,
        }),
        ProofJson::Password { mut password } => {
            let p = ApprovalProof::Password(password.as_bytes().to_vec());
            password.zeroize();
            p
        }
    };
    Ok(Approval {
        plan_id: a.plan_id,
        plan_revision: a.plan_revision,
        plan_digest,
        chain_id: a.chain_id,
        // 上限超过 u128 时等价于不限（实际费用不可能达到）
        max_fee: dec_u256(&a.max_fee_wei)?.saturating_to::<u128>(),
        expires_at: a.expires_at,
        proof,
    })
}

fn signer_err(e: signer::SignerError) -> JsError {
    err_dbg("SIGNER", e)
}

// ---------------------------------------------------------------------------
// 无秘密的纯函数：构建、解码、摘要（后台与确认窗口使用）
// ---------------------------------------------------------------------------

/// 构建 EIP-1559 待签字节（0x 十六进制）。
#[wasm_bindgen]
pub fn evm_build_unsigned(req_json: &str) -> R<String> {
    let r: TxRequestJson = parse_json(req_json)?;
    let to = match r.to {
        Some(a) => Some(a.parse::<Address>().map_err(|_| err("ADDRESS"))?),
        None => None,
    };
    let req = chain_evm::TxRequest {
        chain_id: r.chain_id,
        nonce: r.nonce,
        to,
        value: dec_u256(&r.value)?,
        input: Bytes::from(hex_bytes(&r.data)?),
        gas_limit: r.gas_limit,
        max_fee_per_gas: dec_u128(&r.max_fee_per_gas)?,
        max_priority_fee_per_gas: dec_u128(&r.max_priority_fee_per_gas)?,
    };
    let tx = chain_evm::build_eip1559(&req).map_err(|e| err_dbg("EVM", e))?;
    Ok(format!(
        "0x{}",
        hex::encode(chain_evm::encode_unsigned(&tx))
    ))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DecodedTxJson {
    chain_id: u64,
    nonce: u64,
    /// None 表示合约创建
    to: Option<String>,
    value: String,
    data: String,
    gas_limit: u64,
    max_fee_per_gas: String,
    max_priority_fee_per_gas: String,
    /// gas_limit × max_fee_per_gas
    max_fee_wei: String,
    signing_hash: String,
}

/// 严格解码待签字节（确认窗口显示内容的唯一来源，TM-26）。
#[wasm_bindgen]
pub fn evm_decode_unsigned(unsigned_hex: &str) -> R<String> {
    let bytes = hex_bytes(unsigned_hex)?;
    let tx = chain_evm::decode_unsigned(&bytes).map_err(|e| err_dbg("EVM", e))?;
    let out = DecodedTxJson {
        chain_id: tx.chain_id,
        nonce: tx.nonce,
        to: tx.to.to().map(|a| a.to_checksum(None)),
        value: tx.value.to_string(),
        data: format!("0x{}", hex::encode(&tx.input)),
        gas_limit: tx.gas_limit,
        max_fee_per_gas: tx.max_fee_per_gas.to_string(),
        max_priority_fee_per_gas: tx.max_priority_fee_per_gas.to_string(),
        max_fee_wei: chain_evm::max_fee_wei(&tx).to_string(),
        signing_hash: format!("{:#x}", chain_evm::signing_hash(&tx)),
    };
    serde_json::to_string(&out).map_err(|_| err("JSON"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DecodedSignedJson {
    tx_hash: String,
    from: String,
    nonce: u64,
    chain_id: u64,
}

/// 解码已签交易（执行记录核对）。
#[wasm_bindgen]
pub fn evm_decode_signed(raw_hex: &str) -> R<String> {
    let bytes = hex_bytes(raw_hex)?;
    let d = chain_evm::decode_signed(&bytes).map_err(|e| err_dbg("EVM", e))?;
    serde_json::to_string(&DecodedSignedJson {
        tx_hash: format!("{:#x}", d.tx_hash),
        from: d.from.to_checksum(None),
        nonce: d.tx.nonce,
        chain_id: d.tx.chain_id,
    })
    .map_err(|_| err("JSON"))
}

/// 交易计划摘要（0x 十六进制，32 字节）。
#[wasm_bindgen]
pub fn evm_plan_digest(plan_json: &str) -> R<String> {
    let p = to_plan(parse_json(plan_json)?)?;
    Ok(format!("0x{}", hex::encode(p.digest())))
}

/// 消息计划摘要（0x 十六进制，32 字节）。
#[wasm_bindgen]
pub fn evm_message_plan_digest(plan_json: &str) -> R<String> {
    let p = to_message_plan(parse_json(plan_json)?)?;
    Ok(format!("0x{}", hex::encode(p.digest())))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TypedDataInfoJson {
    signing_hash: String,
    primary_type: String,
    domain_chain_id: Option<u64>,
    verifying_contract: Option<String>,
    domain_name: Option<String>,
}

/// 解析 EIP-712 typed data（JSON 文本）。
#[wasm_bindgen]
pub fn eip712_info(json: &str) -> R<String> {
    let i = chain_evm::eip712_parse(json.as_bytes()).map_err(|e| err_dbg("EIP712", e))?;
    serde_json::to_string(&TypedDataInfoJson {
        signing_hash: format!("{:#x}", i.signing_hash),
        primary_type: i.primary_type,
        domain_chain_id: i.domain_chain_id,
        verifying_contract: i.verifying_contract.map(|a| a.to_checksum(None)),
        domain_name: i.domain_name,
    })
    .map_err(|_| err("JSON"))
}

/// 地址校验和格式（EIP-55）；非法地址报错。
#[wasm_bindgen]
pub fn evm_checksum_address(addr: &str) -> R<String> {
    let a: Address = addr.parse().map_err(|_| err("ADDRESS"))?;
    Ok(a.to_checksum(None))
}

/// keccak256（自检核对合约代码哈希用）：输入、输出都是 0x 十六进制。
#[wasm_bindgen]
pub fn keccak256_hex(data_hex: &str) -> R<String> {
    let b = hex_bytes(data_hex)?;
    Ok(format!(
        "0x{}",
        hex::encode(chain_evm::alloy_primitives::keccak256(&b))
    ))
}

/// 短指纹（ADR-003 §7）：输入 0x 十六进制摘要。
#[wasm_bindgen]
pub fn digest_fingerprint(digest_hex: &str) -> R<String> {
    let b = hex_bytes(digest_hex)?;
    let value: [u8; 32] = b.try_into().map_err(|_| err("DIGEST_LENGTH"))?;
    Ok(wallet_encoding::fingerprint(&wallet_encoding::Digest {
        encoding_version: wallet_encoding::ENCODING_VERSION,
        value,
    }))
}

/// 恢复 EIP-191 / EIP-712 签名者（测试与 DApp 侧核对）。
#[wasm_bindgen]
pub fn evm_recover_message(kind: &str, payload_hex: &str, sig_hex: &str) -> R<String> {
    let payload = hex_bytes(payload_hex)?;
    let hash = match kind {
        "personal" => chain_evm::eip191_hash(&payload).map_err(|e| err_dbg("EVM", e))?,
        "typedDataV4" => {
            chain_evm::eip712_parse(&payload)
                .map_err(|e| err_dbg("EIP712", e))?
                .signing_hash
        }
        _ => return Err(err("MESSAGE_KIND")),
    };
    let sig: [u8; 65] = hex_bytes(sig_hex)?
        .try_into()
        .map_err(|_| err("SIGNATURE_LENGTH"))?;
    let a = chain_evm::recover_hash(&hash, &sig).map_err(|e| err_dbg("EVM", e))?;
    Ok(a.to_checksum(None))
}

// ---------------------------------------------------------------------------
// 解锁会话：只在签名 Worker 中创建
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Bitcoin（X7）
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct BtcInputJson {
    /// 显示顺序的十六进制 txid
    txid: String,
    vout: u32,
    /// 十进制聪
    value: String,
    kind: String,
    change: u32,
    index: u32,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct BtcOutputJson {
    address: String,
    value: String,
    #[serde(default)]
    change_kind: Option<String>,
    #[serde(default)]
    change_index: Option<u32>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct BtcPlanJson {
    plan_id: String,
    revision: u32,
    network: String,
    account_index: u32,
    inputs: Vec<BtcInputJson>,
    outputs: Vec<BtcOutputJson>,
    lock_time: u32,
    expires_at: u64,
    policy_version: String,
}

fn sats(s: &str) -> R<u64> {
    let v = dec_u256(s)?;
    let v: u64 = v.try_into().map_err(|_| err("AMOUNT"))?;
    if v > chain_bitcoin::MAX_MONEY {
        return Err(err("AMOUNT"));
    }
    Ok(v)
}

fn btc_err(e: chain_bitcoin::Error) -> JsError {
    err_dbg("BTC", e)
}

fn to_btc_plan(p: BtcPlanJson) -> R<signer::BtcPlan> {
    let network = chain_bitcoin::Network::parse(&p.network).map_err(btc_err)?;
    if p.inputs.len() > chain_bitcoin::MAX_INPUTS || p.outputs.len() > chain_bitcoin::MAX_OUTPUTS {
        return Err(err("BTC_TOO_LARGE"));
    }
    let mut inputs = Vec::with_capacity(p.inputs.len());
    for i in p.inputs {
        let t = hex::decode(&i.txid).map_err(|_| err("HEX"))?;
        inputs.push(signer::BtcInputRef {
            txid: t.try_into().map_err(|_| err("TXID"))?,
            vout: i.vout,
            value: sats(&i.value)?,
            kind: chain_bitcoin::ScriptKind::parse(&i.kind).map_err(btc_err)?,
            change: i.change,
            index: i.index,
        });
    }
    let mut outputs = Vec::with_capacity(p.outputs.len());
    for o in p.outputs {
        let change = match (o.change_kind, o.change_index) {
            (Some(k), Some(i)) => Some((chain_bitcoin::ScriptKind::parse(&k).map_err(btc_err)?, i)),
            (None, None) => None,
            _ => return Err(err("BTC_CHANGE")),
        };
        outputs.push(signer::BtcOutputPlan {
            address: o.address,
            value: sats(&o.value)?,
            change,
        });
    }
    Ok(signer::BtcPlan {
        plan_id: p.plan_id,
        revision: p.revision,
        network,
        account_index: p.account_index,
        inputs,
        outputs,
        lock_time: p.lock_time,
        expires_at: p.expires_at,
        policy_version: p.policy_version,
    })
}

fn psbt_b64(s: &str) -> R<Vec<u8>> {
    let t: String = s.chars().filter(|c| !c.is_whitespace()).collect();
    if t.len() > 2 * 1024 * 1024 {
        return Err(err("PSBT_TOO_LARGE"));
    }
    base64::engine::general_purpose::STANDARD
        .decode(t.as_bytes())
        .map_err(|_| err("PSBT_BASE64"))
}

/// 用签好的交易终结 PSBT（核对未签部分一致），返回 base64。
#[wasm_bindgen]
pub fn btc_psbt_finalize(psbt_base64: &str, signed_raw_hex: &str) -> R<String> {
    let mut p = chain_bitcoin::psbt::Psbt::parse(&psbt_b64(psbt_base64)?).map_err(btc_err)?;
    let raw = hex::decode(signed_raw_hex.trim_start_matches("0x")).map_err(|_| err("HEX"))?;
    p.finalize_with(&raw).map_err(btc_err)?;
    Ok(base64::engine::general_purpose::STANDARD.encode(p.serialize()))
}

/// Bitcoin 计划摘要（0x 十六进制）。
#[wasm_bindgen]
pub fn btc_plan_digest(plan_json: &str) -> R<String> {
    let p = to_btc_plan(parse_json(plan_json)?)?;
    Ok(format!("0x{}", hex::encode(p.digest())))
}

/// 批准记录中使用的链代码。
#[wasm_bindgen]
pub fn btc_chain_code(network: &str) -> R<f64> {
    let n = chain_bitcoin::Network::parse(network).map_err(btc_err)?;
    Ok(signer::btc_chain_code(n) as f64)
}

/// 地址校验：返回输出脚本（十六进制）；网络不符或格式错误时报错。
#[wasm_bindgen]
pub fn btc_address_script(address: &str, network: &str) -> R<String> {
    let n = chain_bitcoin::Network::parse(network).map_err(btc_err)?;
    Ok(hex::encode(
        chain_bitcoin::script_from_address(address, n).map_err(btc_err)?,
    ))
}

/// 估算虚拟大小：`kinds` 为逗号分隔的输入类型，`output_script_lens` 为各输出脚本长度。
#[wasm_bindgen]
pub fn btc_estimate_vsize(kinds: &str, output_script_lens: &[u32]) -> R<u32> {
    let mut ks = Vec::new();
    for k in kinds.split(',').filter(|s| !s.is_empty()) {
        ks.push(chain_bitcoin::ScriptKind::parse(k).map_err(btc_err)?);
    }
    let lens: Vec<usize> = output_script_lens.iter().map(|&l| l as usize).collect();
    Ok(chain_bitcoin::estimate_vsize(&ks, &lens) as u32)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BtcDescribed {
    network: String,
    outputs: Vec<BtcDescribedOutput>,
    total_in: String,
    fee: String,
    vsize: u64,
    txid: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BtcDescribedOutput {
    address: String,
    value: String,
    is_change: bool,
}

/// 确认窗口用：从计划重新计算每个输出、手续费、虚拟大小与 txid（不信任调用方给出的这些值）。
#[wasm_bindgen]
pub fn btc_describe_plan(plan_json: &str) -> R<String> {
    let p = to_btc_plan(parse_json(plan_json)?)?;
    let tx = chain_bitcoin::UnsignedTx {
        inputs: p
            .inputs
            .iter()
            .map(|i| chain_bitcoin::Input {
                txid: i.txid,
                vout: i.vout,
                value: i.value,
                kind: i.kind,
                change: i.change,
                index: i.index,
                script_pubkey: Vec::new(),
            })
            .collect(),
        outputs: p
            .outputs
            .iter()
            .map(|o| {
                chain_bitcoin::script_from_address(&o.address, p.network).map(|s| {
                    chain_bitcoin::Output {
                        value: o.value,
                        script_pubkey: s,
                    }
                })
            })
            .collect::<Result<_, _>>()
            .map_err(btc_err)?,
        lock_time: p.lock_time,
    };
    let d = chain_bitcoin::describe(&tx, p.network).map_err(btc_err)?;
    let out = BtcDescribed {
        network: p.network.as_str().into(),
        outputs: p
            .outputs
            .iter()
            .zip(d.outputs)
            .map(|(o, (address, value))| BtcDescribedOutput {
                address,
                value: value.to_string(),
                is_change: o.change.is_some(),
            })
            .collect(),
        total_in: p.inputs.iter().map(|i| i.value).sum::<u64>().to_string(),
        fee: d.fee.to_string(),
        vsize: d.vsize,
        txid: hex::encode(d.txid),
    };
    serde_json::to_string(&out).map_err(|_| err("JSON"))
}

#[wasm_bindgen]
pub struct Session {
    vault: UnlockedVault,
    encrypted: EncryptedVault,
    signer: Signer,
    last_open_legacy: bool,
}

/// [`Session::seal`] 的格式版本字节。
const SEAL_V2: u8 = 0x02;
/// 封装明文上限（字节）。
fn seal_limit(label: &str) -> usize {
    match label {
        "wallet-backup-v3" => 4 * 1024 * 1024,
        "btc-held" => 8 * 1024 * 1024,
        _ => 8192,
    }
}

fn seal_aad(label: &str, context: &str) -> Vec<u8> {
    encode(&Value::Array(vec![
        Value::Text("pqw-seal/v2".into()),
        Value::Text(label.into()),
        Value::Text(context.into()),
    ]))
}

fn release_registry() -> crypto_registry::Registry {
    crypto_registry::Registry::release()
}

fn status_name(st: crypto_registry::Status) -> &'static str {
    match st {
        crypto_registry::Status::Experimental => "experimental",
        crypto_registry::Status::Active => "active",
        crypto_registry::Status::Deprecated => "deprecated",
        crypto_registry::Status::Blocked => "blocked",
    }
}

/// 抗量子套件目录（ADR-010）：名称、标准、长度、生命周期与实现。界面只从这里取，不写死。
#[wasm_bindgen]
pub fn pq_suites() -> R<String> {
    let reg = release_registry();
    let mut out = Vec::new();
    for i in crypto_pq::CATALOGUE {
        let id = SuiteId::parse(i.suite_id).map_err(|_| err("SUITE"))?;
        let Some((_, lc)) = reg.suites().find(|(k, _)| **k == id) else {
            continue;
        };
        let kem = i.kind == crypto_pq::Kind::Kem;
        let (gen_op, main_op, read_op) = if kem {
            (
                Operation::Generate,
                Operation::Encapsulate,
                Operation::Decapsulate,
            )
        } else {
            (Operation::Generate, Operation::Sign, Operation::Verify)
        };
        let provider_of = |op: Operation| -> Option<&'static str> {
            if kem {
                reg.resolve_kem(&id, op)
                    .ok()
                    .map(|p| p.descriptor().provider_id)
            } else {
                reg.resolve(&id, op)
                    .ok()
                    .map(|p| p.descriptor().provider_id)
            }
        };
        let verifiers: Vec<&str> = if kem {
            ["rustcrypto-ml-kem", "fips203"]
                .into_iter()
                .filter(|p| {
                    reg.provider_lifecycle(p, &id)
                        .is_some_and(|l| l.historical_verification_allowed)
                })
                .collect()
        } else {
            reg.signature_providers()
                .filter(|p| p.supports(&id, Operation::Verify))
                .map(|p| p.descriptor().provider_id)
                .filter(|p| {
                    reg.provider_lifecycle(p, &id)
                        .is_some_and(|l| l.historical_verification_allowed)
                })
                .collect()
        };
        out.push(serde_json::json!({
            "suite": i.suite_id,
            "kind": if kem { "kem" } else { "signature" },
            "name": i.name,
            "family": i.family,
            "nistLevel": i.nist_level,
            "standard": i.standard,
            "standardFinal": i.standard_final,
            "publicKeyLen": i.public_key_len,
            "outputLen": i.output_len,
            "status": status_name(lc.status),
            "canGenerate": provider_of(gen_op).is_some(),
            "canUse": provider_of(main_op).is_some(),
            "canRead": provider_of(read_op).is_some(),
            "provider": provider_of(gen_op),
            "verifiers": verifiers,
        }));
    }
    serde_json::to_string(&out).map_err(|_| err("JSON"))
}

/// 算法自检：用一次性随机种子（不碰用户密钥）生成、签名（封装），再由每个允许验证的实现逐一核对。
/// `seed_hex`、`rnd_hex` 为宿主安全随机数（各 32 字节，0x 前缀，与其他接口一致）。
#[wasm_bindgen]
pub fn pq_self_test(suite: &str, seed_hex: &str, rnd_hex: &str) -> R<String> {
    let id = SuiteId::parse(suite).map_err(|_| err("SUITE"))?;
    let info = crypto_pq::info(suite).ok_or(err("UNSUPPORTED_SUITE"))?;
    let seed: [u8; 32] = hex_bytes(seed_hex)
        .ok()
        .and_then(|v| v.try_into().ok())
        .ok_or(err("SEED"))?;
    let rnd: [u8; 32] = hex_bytes(rnd_hex)
        .ok()
        .and_then(|v| v.try_into().ok())
        .ok_or(err("RND"))?;
    let reg = release_registry();
    let mut checked = Vec::new();
    let (pk_bytes, out_len) = match info.kind {
        crypto_pq::Kind::Signature => {
            let (k, pk) = reg
                .resolve(&id, Operation::Generate)
                .map_err(|e| err_dbg("CRYPTO", e))?
                .keygen_from_seed(&id, crypto_api::SecretSeed::from_bytes(seed))
                .map_err(|e| err_dbg("CRYPTO", e))?;
            let inp = crypto_api::SignatureInput {
                suite_id: id.clone(),
                mode: "pure".into(),
                message: b"pqw self-test".to_vec(),
                context: b"pqw/self-test/v1".to_vec(),
            };
            let sig = reg
                .resolve(&id, Operation::Sign)
                .map_err(|e| err_dbg("CRYPTO", e))?
                .sign(&k, &inp, &crypto_api::SigningRandomness::from_bytes(rnd))
                .map_err(|e| err_dbg("CRYPTO", e))?;
            let mut bad = sig.clone();
            if let Some(b) = bad.0.last_mut() {
                *b ^= 1;
            }
            for p in reg.signature_providers() {
                let id_p = p.descriptor().provider_id;
                if !p.supports(&id, Operation::Verify)
                    || !reg
                        .provider_lifecycle(id_p, &id)
                        .is_some_and(|l| l.historical_verification_allowed)
                {
                    continue;
                }
                if p.verify(&id, &pk, &inp, &sig) != Ok(crypto_api::VerifyOutcome::Valid) {
                    return Err(err(&format!("SELF_TEST_FAILED:{id_p}:valid")));
                }
                if p.verify(&id, &pk, &inp, &bad) == Ok(crypto_api::VerifyOutcome::Valid) {
                    return Err(err(&format!("SELF_TEST_FAILED:{id_p}:tampered")));
                }
                checked.push(id_p);
            }
            (pk.0, sig.0.len())
        }
        crypto_pq::Kind::Kem => {
            let main = reg
                .resolve_kem(&id, Operation::Generate)
                .map_err(|e| err_dbg("CRYPTO", e))?;
            let (_k, ek) = main
                .keygen_from_seed(&id, crypto_api::SecretSeed::from_bytes(seed))
                .map_err(|e| err_dbg("CRYPTO", e))?;
            let (ct, ss) = reg
                .resolve_kem(&id, Operation::Encapsulate)
                .map_err(|e| err_dbg("CRYPTO", e))?
                .encapsulate(
                    &id,
                    &ek,
                    &crypto_api::EncapsulationRandomness::from_bytes(rnd),
                )
                .map_err(|e| err_dbg("CRYPTO", e))?;
            let impls: [Box<dyn crypto_api::KemProvider>; 2] = [
                Box::new(crypto_pq::RustCryptoMlKem::default()),
                Box::new(crypto_pq::Fips203MlKem::default()),
            ];
            for p in impls.iter() {
                let id_p = p.descriptor().provider_id;
                if !reg
                    .provider_lifecycle(id_p, &id)
                    .is_some_and(|l| l.historical_verification_allowed)
                {
                    continue;
                }
                let (k2, _) = p
                    .keygen_from_seed(&id, crypto_api::SecretSeed::from_bytes(seed))
                    .map_err(|e| err_dbg("CRYPTO", e))?;
                let got = p.decapsulate(&k2, &ct).map_err(|e| err_dbg("CRYPTO", e))?;
                if got.expose() != ss.expose() {
                    return Err(err(&format!("SELF_TEST_FAILED:{id_p}:decaps")));
                }
                checked.push(id_p);
            }
            (ek.0, ct.0.len())
        }
    };
    let pk_len = pk_bytes.len();
    if pk_len != info.public_key_len || out_len != info.output_len {
        return Err(err("SELF_TEST_FAILED:length"));
    }
    serde_json::to_string(&serde_json::json!({
        "suite": suite,
        "ok": true,
        "publicKeyLen": pk_len,
        // 自检用的是一次性种子，公钥可以交给宿主：用于核对 WASM 与原生构建派生出同一把公钥
        "publicKey": format!("0x{}", hex::encode(&pk_bytes)),
        "outputLen": out_len,
        "checkedBy": checked,
    }))
    .map_err(|_| err("JSON"))
}

#[wasm_bindgen]
impl Session {
    /// 解锁。`authenticator_record` 为空数组表示未登记认证器（密码回退）。
    /// 记录的 MAC 不正确时拒绝解锁，避免被替换的认证器静默生效。
    pub fn unlock(vault: &[u8], password: String, authenticator_record: &[u8]) -> R<Session> {
        let password = Zeroizing::new(password);
        let encrypted = EncryptedVault(vault.to_vec());
        let v = encrypted.unlock(password.as_bytes()).map_err(|e| match e {
            key_vault::VaultError::WrongPasswordOrCorrupted => err("WRONG_PASSWORD"),
            other => err_dbg("VAULT", other),
        })?;
        let signer = if authenticator_record.is_empty() {
            Signer::with_password_fallback(encrypted.clone())
        } else {
            Signer::new(parse_auth_record(&v, authenticator_record)?)
        };
        Ok(Session {
            vault: v,
            encrypted,
            signer,
            last_open_legacy: false,
        })
    }

    /// 是否已登记认证器。
    pub fn has_authenticator(&self) -> bool {
        self.signer.authenticator().is_some()
    }

    /// EVM 地址（BIP-44 `m/44'/60'/0'/0/{index}`），EIP-55 格式。
    pub fn evm_address(&self, index: u32) -> R<String> {
        use chain_api::PublicKeys as _;
        let suite = chain_api::suite(chain_api::suites::SECP256K1_ECDSA)
            .map_err(|e| err_dbg("SUITE", e))?;
        let pk = signer::VaultKeys::new(&self.vault)
            .public_key(&chain_evm::plan::account_key(index), &suite)
            .map_err(|e| err_dbg("VAULT", e))?;
        Ok(chain_evm::address_from_pubkey(&pk.0)
            .map_err(|_| err("VAULT"))?
            .to_checksum(None))
    }

    /// Bitcoin 地址（BIP-84 P2WPKH 或 BIP-86 P2TR），返回 JSON 数组 [{index, address, script}]。
    pub fn btc_addresses(
        &self,
        network: &str,
        account: u32,
        kind: &str,
        change: u32,
        start: u32,
        count: u32,
    ) -> R<String> {
        let n = chain_bitcoin::Network::parse(network).map_err(btc_err)?;
        let k = chain_bitcoin::ScriptKind::parse(kind).map_err(btc_err)?;
        if count > 100 {
            return Err(err("COUNT"));
        }
        if change > 1 {
            return Err(err("VAULT"));
        }
        let keys = signer::VaultKeys::new(&self.vault);
        let mut out = Vec::new();
        for i in start..start.saturating_add(count) {
            let pk = chain_bitcoin::plan::pubkey33(
                &keys,
                &chain_bitcoin::plan::key_ref(n, k, account, change, i),
            )
            .map_err(|e| err_dbg("VAULT", e))?;
            let script = chain_bitcoin::script_for_pubkey(k, &pk).map_err(btc_err)?;
            let address = chain_bitcoin::address_from_script(&script, n).map_err(btc_err)?;
            out.push(serde_json::json!({ "index": i, "address": address, "script": hex::encode(&script) }));
        }
        serde_json::to_string(&out).map_err(|_| err("JSON"))
    }

    /// 导出计划的未签 PSBT（base64）。
    pub fn btc_plan_psbt(&self, plan_json: &str) -> R<String> {
        let plan = to_btc_plan(parse_json(plan_json)?)?;
        let p = signer::btc_plan_psbt(&self.vault, &plan).map_err(signer_err)?;
        Ok(base64::engine::general_purpose::STANDARD.encode(p.serialize()))
    }

    /// 导入外部 PSBT（base64），返回计划内容 JSON {accountIndex, inputs, outputs, lockTime}；
    /// 宿主补齐 planId、有效期等字段后走正常的确认与批准流程。
    pub fn btc_psbt_import(&self, psbt_base64: &str, network: &str) -> R<String> {
        let n = chain_bitcoin::Network::parse(network).map_err(btc_err)?;
        let (_, imp) = signer::import_btc_psbt(&self.vault, n, &psbt_b64(psbt_base64)?).map_err(
            |e| match e {
                signer::PsbtImportError::Format(f) => err_dbg("PSBT", f),
                signer::PsbtImportError::ForeignInput(i) => err(&format!("PSBT_FOREIGN_INPUT:{i}")),
                signer::PsbtImportError::AlreadySigned(i) => {
                    err(&format!("PSBT_ALREADY_SIGNED:{i}"))
                }
                signer::PsbtImportError::Unsupported(i) => err(&format!("PSBT_UNSUPPORTED:{i}")),
                signer::PsbtImportError::OutputScript(i) => err(&format!("PSBT_OUTPUT_SCRIPT:{i}")),
                signer::PsbtImportError::AccountMismatch => err("PSBT_ACCOUNT_MISMATCH"),
                signer::PsbtImportError::Key => err("PSBT_KEY"),
            },
        )?;
        let inputs: Vec<_> = imp
            .inputs
            .iter()
            .map(|i| serde_json::json!({ "txid": hex::encode(i.txid), "vout": i.vout, "value": i.value.to_string(), "kind": i.kind.as_str(), "change": i.change, "index": i.index }))
            .collect();
        let outputs: Vec<_> = imp
            .outputs
            .iter()
            .map(|o| match o.change {
                Some((k, idx)) => serde_json::json!({ "address": o.address, "value": o.value.to_string(), "changeKind": k.as_str(), "changeIndex": idx }),
                None => serde_json::json!({ "address": o.address, "value": o.value.to_string() }),
            })
            .collect();
        serde_json::to_string(&serde_json::json!({ "accountIndex": imp.account_index, "inputs": inputs, "outputs": outputs, "lockTime": imp.lock_time })).map_err(|_| err("JSON"))
    }

    /// 核验批准后签名 Bitcoin 交易，返回 JSON {raw, txid}。`aux_rand` 为 32 字节随机数。
    pub fn sign_btc_transaction(
        &mut self,
        plan_json: &str,
        approval_json: &str,
        now: u64,
        aux_rand: &[u8],
    ) -> R<String> {
        let plan = to_btc_plan(parse_json(plan_json)?)?;
        let approval = to_approval(parse_json(approval_json)?)?;
        let aux: [u8; 32] = aux_rand.try_into().map_err(|_| err("AUX_RAND"))?;
        let raw = self
            .signer
            .authorize_and_sign_btc(&self.vault, &plan, &approval, now, &aux)
            .map_err(signer_err)?;
        let txid = signer::btc_build(&self.vault, &plan)
            .map_err(signer_err)?
            .txid();
        serde_json::to_string(
            &serde_json::json!({ "raw": hex::encode(raw), "txid": hex::encode(txid) }),
        )
        .map_err(|_| err("JSON"))
    }

    /// 抗量子凭证公钥（ADR-008 派生）。`existing` 为真表示推导已有凭证（恢复备份、核对），
    /// 套件停止生成新密钥后仍可用；为假表示新建凭证，须套件允许生成（ADR-010 §5）。
    pub fn pq_public_key(&self, suite: &str, account: u32, existing: bool) -> R<Vec<u8>> {
        let s = SuiteId::parse(suite).map_err(|_| err("SUITE"))?;
        let reg = release_registry();
        let p = if existing {
            reg.resolve_existing_key(&s)
        } else {
            reg.resolve(&s, Operation::Generate)
        }
        .map_err(|e| err_dbg("CRYPTO", e))?;
        let seed = self
            .vault
            .pq_seed(&s, account)
            .map_err(|e| err_dbg("VAULT", e))?;
        let (_h, pk) = p
            .keygen_from_seed(&s, seed)
            .map_err(|e| err_dbg("CRYPTO", e))?;
        Ok(pk.0)
    }

    /// 登记平台认证器（需再次输入密码）。`public_key_spki` 为 WebAuthn `getPublicKey()` 返回的 SPKI。
    /// 只允许在未登记时调用；更换认证器需重新导入钱包（ADR-004 §3）。返回受 MAC 保护的记录，由宿主持久化。
    pub fn register_authenticator(
        &mut self,
        password: String,
        credential_id: &[u8],
        public_key_spki: &[u8],
        origin: &str,
    ) -> R<Vec<u8>> {
        let password = Zeroizing::new(password);
        if self.signer.authenticator().is_some() {
            return Err(err("ALREADY_REGISTERED"));
        }
        self.encrypted
            .unlock(password.as_bytes())
            .map_err(|_| err("WRONG_PASSWORD"))?;
        if public_key_spki.len() != 91 || public_key_spki[..26] != P256_SPKI_PREFIX {
            return Err(err("UNSUPPORTED_AUTHENTICATOR_KEY"));
        }
        let pk = p256::ecdsa::VerifyingKey::from_sec1_bytes(&public_key_spki[26..])
            .map_err(|_| err("UNSUPPORTED_AUTHENTICATOR_KEY"))?;
        if credential_id.is_empty() || credential_id.len() > 1023 {
            return Err(err("CREDENTIAL_ID"));
        }
        if !origin.starts_with("chrome-extension://") {
            return Err(err("ORIGIN"));
        }
        let a = RegisteredAuthenticator {
            credential_id: credential_id.to_vec(),
            public_key: pk,
            origin: origin.into(),
            rp_id: origin.into(),
            sign_count: 0,
        };
        let rec = auth_record(&self.vault, &a);
        self.signer = Signer::new(a);
        Ok(rec)
    }

    /// 当前认证器记录（签名计数更新后需重新持久化）；未登记时为空。
    pub fn authenticator_record(&self) -> Vec<u8> {
        self.signer
            .authenticator()
            .map(|a| auth_record(&self.vault, a))
            .unwrap_or_default()
    }

    /// 已签过的计划摘要（从执行记录恢复防重放状态）。
    pub fn mark_used(&mut self, digest_hex: &str) -> R<()> {
        let d: [u8; 32] = hex_bytes(digest_hex)?
            .try_into()
            .map_err(|_| err("DIGEST_LENGTH"))?;
        self.signer.mark_used(d);
        Ok(())
    }

    /// 核验批准后签名交易，返回原始交易（0x 十六进制）。
    pub fn sign_evm_transaction(
        &mut self,
        plan_json: &str,
        approval_json: &str,
        now: u64,
    ) -> R<String> {
        let plan = to_plan(parse_json(plan_json)?)?;
        let approval = to_approval(parse_json(approval_json)?)?;
        let raw = self
            .signer
            .authorize_and_sign_evm(&self.vault, &plan, &approval, now)
            .map_err(signer_err)?;
        Ok(format!("0x{}", hex::encode(raw)))
    }

    /// 核验批准后签名消息，返回 65 字节签名（0x 十六进制）。
    pub fn sign_evm_message(
        &mut self,
        plan_json: &str,
        approval_json: &str,
        now: u64,
    ) -> R<String> {
        let plan = to_message_plan(parse_json(plan_json)?)?;
        let approval = to_approval(parse_json(approval_json)?)?;
        let sig = self
            .signer
            .authorize_and_sign_evm_message(&self.vault, &plan, &approval, now)
            .map_err(signer_err)?;
        Ok(format!("0x{}", hex::encode(sig)))
    }

    /// 用由种子派生的密钥加密本地小秘密（例如 AI 服务的 API 密钥、AI 对话，架构 §10.7）。
    ///
    /// v2 格式：`0x02 ‖ nonce(12) ‖ AES-256-GCM 密文`。
    /// - 密钥：[`UnlockedVault::seal_key`]，与元数据 MAC 分开派生（审计 L-4）；
    /// - 附加认证数据：规范编码 `["pqw-seal/v2", label, context]`。`context` 把密文绑定到具体记录
    ///   （例如对话 ID），对调两条记录的密文会解密失败（审计 L-5）；不需要时传空字符串。
    /// - `plaintext` 取得所有权并在返回时清零（审计 L-2）。`nonce` 为 12 字节随机数（宿主提供）。
    pub fn seal(&self, label: &str, context: &str, plaintext: String, nonce: &[u8]) -> R<Vec<u8>> {
        use aes_gcm::aead::{Aead, KeyInit, Payload};
        let plaintext = Zeroizing::new(plaintext);
        if nonce.len() != 12
            || plaintext.len() > seal_limit(label)
            || label.is_empty()
            || label.len() > 64
            || context.len() > 128
        {
            return Err(err("SEAL_INPUT"));
        }
        let key = self.vault.seal_key(label);
        let c = aes_gcm::Aes256Gcm::new_from_slice(key.as_ref()).map_err(|_| err("SEAL"))?;
        let n: [u8; 12] = nonce.try_into().map_err(|_| err("SEAL_INPUT"))?;
        let ct = c
            .encrypt(
                &aes_gcm::Nonce::from(n),
                Payload {
                    msg: plaintext.as_bytes(),
                    aad: &seal_aad(label, context),
                },
            )
            .map_err(|_| err("SEAL"))?;
        let mut out = Vec::with_capacity(1 + 12 + ct.len());
        out.push(SEAL_V2);
        out.extend_from_slice(&n);
        out.extend_from_slice(&ct);
        Ok(out)
    }

    /// 解密 [`Session::seal`] 的结果，返回 UTF-8 文本。
    /// 兼容旧格式（`nonce ‖ 密文`，密钥来自元数据 MAC，AAD 只有 label）；读到旧格式时
    /// [`Session::last_open_legacy`] 为 true，宿主应立即用 [`Session::seal`] 重新封装。
    /// 明文直接生成 JS 字符串，WASM 堆里的副本随即清零（审计 L-2）。
    #[wasm_bindgen(unchecked_return_type = "string")]
    pub fn open(&mut self, label: &str, context: &str, sealed: &[u8]) -> R<JsValue> {
        use aes_gcm::aead::{Aead, KeyInit, Payload};
        if sealed.len() < 12 + 16 || sealed.len() > seal_limit(label) + 1 + 28 || label.is_empty() {
            return Err(err("OPEN_INPUT"));
        }
        // v2 优先；首字节恰好是 0x02 的旧密文（1/256 概率）会在 v2 认证失败后按旧格式重试
        let mut pt: Option<Zeroizing<Vec<u8>>> = None;
        if sealed[0] == SEAL_V2 && sealed.len() >= 1 + 12 + 16 {
            let key = self.vault.seal_key(label);
            let c = aes_gcm::Aes256Gcm::new_from_slice(key.as_ref()).map_err(|_| err("OPEN"))?;
            let n: [u8; 12] = sealed[1..13].try_into().map_err(|_| err("OPEN_INPUT"))?;
            pt = c
                .decrypt(
                    &aes_gcm::Nonce::from(n),
                    Payload {
                        msg: &sealed[13..],
                        aad: &seal_aad(label, context),
                    },
                )
                .ok()
                .map(Zeroizing::new);
        }
        let legacy = pt.is_none();
        if legacy && !matches!(label, "conversation" | "ai-api-key") {
            return Err(err("OPEN"));
        }
        if legacy {
            let key = Zeroizing::new(
                self.vault
                    .metadata_mac(format!("seal-key:{label}").as_bytes()),
            );
            let c = aes_gcm::Aes256Gcm::new_from_slice(key.as_ref()).map_err(|_| err("OPEN"))?;
            let n: [u8; 12] = sealed[..12].try_into().map_err(|_| err("OPEN_INPUT"))?;
            pt = Some(Zeroizing::new(
                c.decrypt(
                    &aes_gcm::Nonce::from(n),
                    Payload {
                        msg: &sealed[12..],
                        aad: label.as_bytes(),
                    },
                )
                .map_err(|_| err("OPEN"))?,
            ));
        }
        let pt = pt.ok_or_else(|| err("OPEN"))?;
        let text = core::str::from_utf8(&pt).map_err(|_| err("OPEN_UTF8"))?;
        self.last_open_legacy = legacy;
        Ok(JsValue::from_str(text))
    }

    /// 最近一次 [`Session::open`] 是否读到了旧格式（需要重新封装）。
    pub fn last_open_legacy(&self) -> bool {
        self.last_open_legacy
    }

    /// 备份文件认证码（十六进制，审计 M-2）：只有持有同一助记词的人才能算出。
    pub fn backup_mac(&self, data: &[u8]) -> R<String> {
        if data.len() > 1024 * 1024 {
            return Err(err("BACKUP_TOO_LARGE"));
        }
        Ok(hex::encode(self.vault.backup_mac(data)))
    }

    /// 导出助记词供再次备份：需再次输入密码。
    /// 助记词熵的位数（128 或 256），用于提示高安全级别凭证受 12 词助记词限制。
    pub fn entropy_bits(&self) -> u32 {
        self.vault.entropy_bits()
    }

    #[wasm_bindgen(unchecked_return_type = "string")]
    pub fn export_mnemonic(&self, password: String) -> R<JsValue> {
        let password = Zeroizing::new(password);
        self.encrypted
            .unlock(password.as_bytes())
            .map_err(|_| err("WRONG_PASSWORD"))?;
        // 从受清零保护的缓冲区直接生成 JS 字符串（审计 L-2）
        Ok(JsValue::from_str(&self.vault.mnemonic_for_backup()))
    }
}

#[wasm_bindgen]
pub fn backup_inspect(bytes: &[u8]) -> R<String> {
    pqw_backup::inspect(bytes).map_err(err)
}

/// Isolated from the active signer. The only outputs are diagnostics or ciphertext.
#[wasm_bindgen]
pub fn backup_convert(
    bytes: &[u8],
    source: String,
    password: String,
    hint: &str,
    public: bool,
    operation: &str,
    random: Vec<u8>,
) -> R<Vec<u8>> {
    pqw_backup::convert(bytes, source, password, hint, public, operation, random).map_err(err)
}
