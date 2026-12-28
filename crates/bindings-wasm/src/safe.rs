//! Safe 抗量子保险箱的 WASM 接口（ADR-006 修订 2）。地址与字节均为 0x 十六进制，金额为十进制字符串。
use super::{
    ApprovalJson, R, Session, dec_u256, err, err_dbg, hex_bytes, parse_json, signer_err,
    to_approval,
};
use chain_evm::alloy_primitives::{Address, B256};
use chain_evm::safe::{self, Deployment, OwnerPublic, OwnerSignature, SafeOwnerPlan, SafeTx};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

fn addr(s: &str) -> R<Address> {
    s.parse::<Address>().map_err(|_| err("ADDRESS"))
}

fn hx(b: &[u8]) -> String {
    format!("0x{}", hex::encode(b))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct SafeTxJson {
    to: String,
    /// 十进制 wei
    value: String,
    data: String,
    operation: u8,
    /// 十进制
    nonce: String,
}

fn to_tx(t: SafeTxJson) -> R<SafeTx> {
    if t.operation > 1 {
        return Err(err("OPERATION"));
    }
    Ok(SafeTx {
        operation: t.operation,
        ..SafeTx::call(
            addr(&t.to)?,
            dec_u256(&t.value)?,
            hex_bytes(&t.data)?,
            dec_u256(&t.nonce)?,
        )
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct SafeOwnerPlanJson {
    plan_id: String,
    revision: u32,
    chain_id: u64,
    safe: String,
    owner_index: u32,
    hybrid: bool,
    tx: SafeTxJson,
    expires_at: u64,
    policy_version: String,
}

fn to_owner_plan(p: SafeOwnerPlanJson) -> R<SafeOwnerPlan> {
    Ok(SafeOwnerPlan {
        plan_id: p.plan_id,
        revision: p.revision,
        chain_id: p.chain_id,
        safe: addr(&p.safe)?,
        owner_index: p.owner_index,
        hybrid: p.hybrid,
        tx: to_tx(p.tx)?,
        expires_at: p.expires_at,
        policy_version: p.policy_version,
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct DeploymentJson {
    singleton: String,
    proxy_factory: String,
    owner_factory: String,
}

fn to_deployment(d: DeploymentJson) -> R<Deployment> {
    Ok(Deployment {
        singleton: addr(&d.singleton)?,
        proxy_factory: addr(&d.proxy_factory)?,
        owner_factory: addr(&d.owner_factory)?,
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct OwnerSigJson {
    owner: String,
    signature: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OwnerPublicJson {
    ecdsa: String,
    mldsa_pk: String,
    fingerprint: String,
}

fn owner_json(o: &OwnerPublic) -> OwnerPublicJson {
    OwnerPublicJson {
        ecdsa: o.ecdsa.to_checksum(None),
        mldsa_pk: hx(&o.mldsa_pk),
        fingerprint: safe::owner_fingerprint(o),
    }
}

/// `safeTxHash`。
#[wasm_bindgen]
pub fn safe_tx_hash(chain_id: u64, safe_addr: &str, tx_json: &str) -> R<String> {
    let tx = to_tx(parse_json(tx_json)?)?;
    Ok(hx(
        safe::safe_tx_hash(chain_id, addr(safe_addr)?, &tx).as_slice()
    ))
}

/// 成员签名计划摘要（用户验证挑战值）。
#[wasm_bindgen]
pub fn safe_owner_plan_digest(plan_json: &str) -> R<String> {
    Ok(hx(&to_owner_plan(parse_json(plan_json)?)?.digest()))
}

/// 成员公钥指纹（16 位十六进制）；同时校验 ML-DSA 公钥长度。
#[wasm_bindgen]
pub fn safe_owner_fingerprint(ecdsa: &str, mldsa_pk: &str) -> R<String> {
    let pk = hex_bytes(mldsa_pk)?;
    if pk.len() != chain_evm::mldsa::PUBLIC_KEY_LEN {
        return Err(err("MLDSA_PK"));
    }
    Ok(safe::owner_fingerprint(&OwnerPublic {
        ecdsa: addr(ecdsa)?,
        mldsa_pk: pk,
    }))
}

/// Safe 合约签名编码（按所有者升序）。输入 JSON 数组 `[{owner, signature}]`。
#[wasm_bindgen]
pub fn safe_encode_signatures(sigs_json: &str) -> R<String> {
    let v: Vec<OwnerSigJson> = parse_json(sigs_json)?;
    let sigs = v
        .into_iter()
        .map(|s| {
            Ok(OwnerSignature {
                owner: addr(&s.owner)?,
                signature: hex_bytes(&s.signature)?,
            })
        })
        .collect::<R<Vec<_>>>()?;
    Ok(hx(
        &safe::encode_signatures(&sigs).map_err(|e| err_dbg("SAFE", e))?
    ))
}

/// `execTransaction` 调用数据。
#[wasm_bindgen]
pub fn safe_exec_calldata(tx_json: &str, signatures: &str) -> R<String> {
    let tx = to_tx(parse_json(tx_json)?)?;
    Ok(hx(&safe::exec_transaction_calldata(
        &tx,
        hex_bytes(signatures)?,
    )))
}

/// 创建保险箱：`createProxyWithNonce` 调用数据（发往 proxyFactory）。
#[wasm_bindgen]
pub fn safe_create_calldata(
    deployment_json: &str,
    owners_json: &str,
    threshold: u32,
    salt_nonce: &str,
) -> R<String> {
    let d = to_deployment(parse_json(deployment_json)?)?;
    let owners: Vec<String> = parse_json(owners_json)?;
    let owners = owners.iter().map(|o| addr(o)).collect::<R<Vec<_>>>()?;
    let init =
        safe::setup_initializer(&owners, u64::from(threshold)).map_err(|e| err_dbg("SAFE", e))?;
    Ok(hx(&safe::create_proxy_calldata(
        &d,
        init,
        dec_u256(salt_nonce)?,
    )))
}

/// `PqOwnerFactory.deploy` 调用数据。`ecdsa` 为空字符串即纯 ML-DSA 适配器。
#[wasm_bindgen]
pub fn safe_deploy_adapter_calldata(ecdsa: &str, mldsa_pk: &str) -> R<String> {
    let e = if ecdsa.is_empty() {
        None
    } else {
        Some(addr(ecdsa)?)
    };
    Ok(hx(
        &safe::deploy_adapter_calldata(e, &hex_bytes(mldsa_pk)?).map_err(|e| err_dbg("SAFE", e))?
    ))
}

/// 确认窗口：识别发往内置保险箱工厂的部署调用。返回 JSON 或 `null`（不是这类调用）：
/// `{kind:"adapter", ecdsa: 地址|null, blobLen}` 或 `{kind:"create", owners, threshold, clean}`。
#[wasm_bindgen]
pub fn safe_decode_deploy_call(deployment_json: &str, to: &str, data: &str) -> R<String> {
    let d = to_deployment(parse_json(deployment_json)?)?;
    let v = match safe::decode_vault_deploy_call(&d, addr(to)?, &hex_bytes(data)?) {
        None => serde_json::Value::Null,
        Some(safe::VaultDeployCall::Adapter { ecdsa, blob_len }) => serde_json::json!({
            "kind": "adapter",
            "ecdsa": ecdsa.map(|a| a.to_checksum(None)),
            "blobLen": blob_len,
        }),
        Some(safe::VaultDeployCall::Create {
            owners,
            threshold,
            clean,
        }) => serde_json::json!({
            "kind": "create",
            "owners": owners.iter().map(|a| a.to_checksum(None)).collect::<Vec<_>>(),
            "threshold": threshold.to_string(),
            "clean": clean,
        }),
    };
    Ok(v.to_string())
}

/// 验活：`isValidSignature(bytes32,bytes)` 调用数据。
#[wasm_bindgen]
pub fn safe_is_valid_signature_calldata(hash: &str, signature: &str) -> R<String> {
    let h: [u8; 32] = hex_bytes(hash)?.try_into().map_err(|_| err("HASH"))?;
    Ok(hx(&safe::is_valid_signature_calldata(
        B256::from(h),
        hex_bytes(signature)?,
    )))
}

/// 识别保险箱交易：JSON `{name, risk}`，risk ∈ normal | sensitive | critical。
#[wasm_bindgen]
pub fn safe_classify(safe_addr: &str, tx_json: &str) -> R<String> {
    let tx = to_tx(parse_json(tx_json)?)?;
    let (name, risk) = safe::classify(addr(safe_addr)?, &tx);
    Ok(serde_json::json!({ "name": name, "risk": risk.as_str() }).to_string())
}

/// 保险箱调用数据。`kind` ∈ swapOwner(prev, old, new)。
#[wasm_bindgen]
pub fn safe_call_data(kind: &str, args_json: &str) -> R<String> {
    let a: Vec<String> = parse_json(args_json)?;
    let g = |i: usize| a.get(i).map(String::as_str).ok_or_else(|| err("ARGS"));
    let out = match kind {
        "swapOwner" => safe::swap_owner_calldata(addr(g(0)?)?, addr(g(1)?)?, addr(g(2)?)?),
        _ => return Err(err("KIND")),
    };
    Ok(hx(&out))
}

#[wasm_bindgen]
impl Session {
    /// 本钱包作为第 `index` 个保险箱成员的公钥：JSON `{ecdsa, mldsaPk, fingerprint}`。
    pub fn safe_owner_public(&self, index: u32) -> R<String> {
        let o = safe::owner_public(&signer::VaultKeys::new(&self.vault), index)
            .map_err(|e| err_dbg("VAULT", e))?;
        serde_json::to_string(&owner_json(&o)).map_err(|_| err("JSON"))
    }

    /// 核验批准后以保险箱成员身份签名，返回适配器签名（0x 十六进制）。`rnd` 为 32 字节随机数。
    pub fn sign_safe_owner(
        &mut self,
        plan_json: &str,
        approval_json: &str,
        now: u64,
        rnd: &[u8],
    ) -> R<String> {
        let plan = to_owner_plan(parse_json(plan_json)?)?;
        let approval = to_approval(parse_json::<ApprovalJson>(approval_json)?)?;
        let r: [u8; 32] = rnd.try_into().map_err(|_| err("RND"))?;
        let sig = self
            .signer
            .authorize_and_sign_safe(&self.vault, &plan, &approval, now, &r)
            .map_err(signer_err)?;
        Ok(hx(&sig))
    }
}

/// 创建保险箱时为成员 C 生成恢复助记词（24 词，32 字节熵）并派生其成员公钥（序号 0）。
/// 助记词只返回这一次，由钱包页显示给用户抄写后丢弃；本机不保存。
/// 返回 JSON `{mnemonic, ecdsa, mldsaPk, fingerprint}`。
#[wasm_bindgen(unchecked_return_type = "string")]
pub fn safe_recovery_member(entropy: &[u8]) -> R<JsValue> {
    if entropy.len() != 32 {
        return Err(err("ENTROPY_LENGTH"));
    }
    let m = key_vault::Mnemonic::from_entropy(entropy).map_err(|e| err_dbg("VAULT", e))?;
    let phrase = m.phrase();
    let v = key_vault::UnlockedVault::from_mnemonic(m);
    let o = safe::owner_public(&signer::VaultKeys::new(&v), 0).map_err(|e| err_dbg("VAULT", e))?;
    let j = owner_json(&o);
    // JSON 含助记词：放进受清零保护的缓冲区，直接生成 JS 字符串（审计 L-2）
    #[derive(Serialize)]
    struct Recovery<'a> {
        mnemonic: &'a str,
        #[serde(flatten)]
        owner: OwnerPublicJson,
    }
    let mut bytes =
        zeroize::Zeroizing::new(Vec::with_capacity(phrase.len() + j.mldsa_pk.len() + 512));
    serde_json::to_writer(
        &mut *bytes,
        &Recovery {
            mnemonic: &phrase,
            owner: j,
        },
    )
    .map_err(|_| err("JSON"))?;
    Ok(JsValue::from_str(
        core::str::from_utf8(&bytes).map_err(|_| err("JSON"))?,
    ))
}
