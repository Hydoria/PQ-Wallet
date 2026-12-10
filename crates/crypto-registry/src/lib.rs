//! 静态密码注册表（ADR-001 §5–6、架构 §11.1）。
//!
//! - 选择表随应用版本编译进来，不从网络读取。
//! - 实际可用 = 套件层允许 且 实现层允许。
//! - 生成与签名只使用该平台的默认实现（不自动切换，替换须发版，见 ADR-001 §7）；
//!   验证在默认实现被禁止时，由同套件其他允许验证的实现接管历史验证。
use std::collections::BTreeMap;

use crypto_api::*;
use crypto_classic::{K256Provider, SUITE_BIP340, SUITE_BIP341_KEYPATH, SUITE_ECDSA};
use crypto_pq::{
    Fips203MlKem, Fips204MlDsa, Fips205SlhDsa, PorninFnDsa, RustCryptoMlDsa, RustCryptoMlKem,
    RustCryptoSlhDsa, SLH_DSA_SUITES, SUITE_FN_DSA_512, SUITE_FN_DSA_1024, SUITE_ML_DSA_44,
    SUITE_ML_DSA_65, SUITE_ML_DSA_87, SUITE_ML_KEM_512, SUITE_ML_KEM_768, SUITE_ML_KEM_1024,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Experimental,
    Active,
    Deprecated,
    Blocked,
}

/// 与 `schemas/core/suite-lifecycle.schema.json` 对应。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Lifecycle {
    pub status: Status,
    pub generation_allowed: bool,
    pub signing_allowed: bool,
    pub historical_verification_allowed: bool,
}

impl Lifecycle {
    pub const fn all(status: Status) -> Self {
        Self {
            status,
            generation_allowed: true,
            signing_allowed: true,
            historical_verification_allowed: true,
        }
    }
    pub const fn verify_only(status: Status) -> Self {
        Self {
            status,
            generation_allowed: false,
            signing_allowed: false,
            historical_verification_allowed: true,
        }
    }
    /// KEM：封装归入“签名”（产生新保护），解封归入“历史验证”（读取旧数据）。
    fn allows(&self, op: Operation) -> bool {
        match op.lifecycle_class() {
            Operation::Generate => self.generation_allowed,
            Operation::Sign => self.signing_allowed,
            _ => self.historical_verification_allowed,
        }
    }
    /// 与 Schema 的约束一致：blocked 不得生成或签名；允许签名就必须允许验证。
    fn validate(&self) -> Result<(), RegistryError> {
        if self.status == Status::Blocked && (self.generation_allowed || self.signing_allowed) {
            return Err(RegistryError::InconsistentLifecycle);
        }
        if self.signing_allowed && !self.historical_verification_allowed {
            return Err(RegistryError::InconsistentLifecycle);
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RegistryError {
    InconsistentLifecycle,
    UnknownProvider,
    DuplicateProvider,
    /// 默认实现未声明支持该套件。
    DefaultDoesNotSupport,
}

pub struct Registry {
    providers: Vec<Box<dyn SignatureProvider>>,
    kem_providers: Vec<Box<dyn KemProvider>>,
    suites: BTreeMap<SuiteId, Lifecycle>,
    provider_lifecycle: BTreeMap<(&'static str, SuiteId), Lifecycle>,
    defaults: BTreeMap<SuiteId, &'static str>,
}

pub struct RegistryBuilder {
    r: Registry,
}

impl RegistryBuilder {
    pub fn new() -> Self {
        Self {
            r: Registry {
                providers: Vec::new(),
                kem_providers: Vec::new(),
                suites: BTreeMap::new(),
                provider_lifecycle: BTreeMap::new(),
                defaults: BTreeMap::new(),
            },
        }
    }
    pub fn provider(mut self, p: Box<dyn SignatureProvider>) -> Self {
        self.r.providers.push(p);
        self
    }
    pub fn kem_provider(mut self, p: Box<dyn KemProvider>) -> Self {
        self.r.kem_providers.push(p);
        self
    }
    pub fn suite(mut self, suite: &str, lc: Lifecycle) -> Self {
        self.r
            .suites
            .insert(SuiteId::parse(suite).expect("套件标识格式错误"), lc);
        self
    }
    pub fn provider_lifecycle(
        mut self,
        provider_id: &'static str,
        suite: &str,
        lc: Lifecycle,
    ) -> Self {
        self.r.provider_lifecycle.insert(
            (
                provider_id,
                SuiteId::parse(suite).expect("套件标识格式错误"),
            ),
            lc,
        );
        self
    }
    pub fn default_for(mut self, suite: &str, provider_id: &'static str) -> Self {
        self.r.defaults.insert(
            SuiteId::parse(suite).expect("套件标识格式错误"),
            provider_id,
        );
        self
    }
    pub fn build(self) -> Result<Registry, RegistryError> {
        let r = self.r;
        let mut ids: Vec<&str> = r
            .providers
            .iter()
            .map(|p| p.descriptor().provider_id)
            .chain(r.kem_providers.iter().map(|p| p.descriptor().provider_id))
            .collect();
        ids.sort();
        if ids.windows(2).any(|w| w[0] == w[1]) {
            return Err(RegistryError::DuplicateProvider);
        }
        for lc in r.suites.values().chain(r.provider_lifecycle.values()) {
            lc.validate()?;
        }
        for (pid, _) in r.provider_lifecycle.keys() {
            if !ids.contains(pid) {
                return Err(RegistryError::UnknownProvider);
            }
        }
        for (suite, pid) in r.defaults.iter() {
            let ok = if let Some(p) = r
                .providers
                .iter()
                .find(|p| p.descriptor().provider_id == *pid)
            {
                p.supports(suite, Operation::Sign)
            } else if let Some(p) = r
                .kem_providers
                .iter()
                .find(|p| p.descriptor().provider_id == *pid)
            {
                p.supports(suite, Operation::Encapsulate)
            } else {
                return Err(RegistryError::UnknownProvider);
            };
            if !ok {
                return Err(RegistryError::DefaultDoesNotSupport);
            }
        }
        Ok(r)
    }
}

impl Default for RegistryBuilder {
    fn default() -> Self {
        Self::new()
    }
}

impl Registry {
    /// 当前发布的选择表（ADR-001 §8，ADR-009，ADR-010）。
    ///
    /// 每个抗量子套件：默认实现负责生成、签名（封装）与验证（解封）；备用实现只验证（解封），
    /// 用于交叉核对与在默认实现出问题时接管历史验证。FN-DSA 暂无备用实现。
    /// 全部抗量子套件处于“实验”状态：主网资产只由经过审计的路径保护（ADR-006、ADR-009）。
    pub fn release() -> Self {
        let mut b = RegistryBuilder::new()
            // 经典 secp256k1（生产，ADR-009 首发）：与 ML-DSA 同一接口、同一生命周期管理
            .provider(Box::new(K256Provider::default()));
        for s in [SUITE_ECDSA, SUITE_BIP340, SUITE_BIP341_KEYPATH] {
            b = b
                .suite(s, Lifecycle::all(Status::Active))
                .provider_lifecycle("rustcrypto-k256", s, Lifecycle::all(Status::Active))
                .default_for(s, "rustcrypto-k256");
        }
        let exp = Lifecycle::all(Status::Experimental);
        let backup = Lifecycle::verify_only(Status::Experimental);
        let pair = |b: RegistryBuilder, s: &str, main: &'static str, alt: Option<&'static str>| {
            let b = b
                .suite(s, exp)
                .default_for(s, main)
                .provider_lifecycle(main, s, exp);
            match alt {
                Some(alt) => b.provider_lifecycle(alt, s, backup),
                None => b,
            }
        };
        b = b
            .provider(Box::new(RustCryptoMlDsa::default()))
            .provider(Box::new(Fips204MlDsa::default()))
            .provider(Box::new(RustCryptoSlhDsa::default()))
            .provider(Box::new(Fips205SlhDsa::default()))
            .provider(Box::new(PorninFnDsa::default()))
            .kem_provider(Box::new(RustCryptoMlKem::default()))
            .kem_provider(Box::new(Fips203MlKem::default()));
        for s in [SUITE_ML_DSA_44, SUITE_ML_DSA_65, SUITE_ML_DSA_87] {
            b = pair(b, s, "rustcrypto-ml-dsa", Some("fips204"));
        }
        for (s, _) in SLH_DSA_SUITES {
            b = pair(b, s, "rustcrypto-slh-dsa", Some("fips205"));
        }
        for s in [SUITE_FN_DSA_512, SUITE_FN_DSA_1024] {
            b = pair(b, s, "pornin-fn-dsa", None);
        }
        for s in [SUITE_ML_KEM_512, SUITE_ML_KEM_768, SUITE_ML_KEM_1024] {
            b = pair(b, s, "rustcrypto-ml-kem", Some("fips203"));
        }
        b.build().expect("发布选择表必须一致")
    }

    /// 某个实现在选择表中的生命周期（未登记即不可用）。
    pub fn provider_lifecycle(&self, provider_id: &str, suite: &SuiteId) -> Option<&Lifecycle> {
        self.provider_lifecycle
            .iter()
            .find(|((p, s), _)| *p == provider_id && s == suite)
            .map(|(_, lc)| lc)
    }

    /// 签名实现的清单（界面显示、交叉核对用）。
    pub fn signature_providers(&self) -> impl Iterator<Item = &dyn SignatureProvider> {
        self.providers.iter().map(|p| p.as_ref())
    }

    fn kem_provider_allows(&self, p: &dyn KemProvider, suite: &SuiteId, op: Operation) -> bool {
        let id = p.descriptor().provider_id;
        p.supports(suite, op)
            && self
                .provider_lifecycle
                .get(&(id, suite.clone()))
                .is_some_and(|lc| lc.allows(op))
    }

    /// 选出执行某 KEM 操作的实现（生成、封装只用默认实现；解封可由备用实现接管）。
    pub fn resolve_kem(
        &self,
        suite: &SuiteId,
        op: Operation,
    ) -> Result<&dyn KemProvider, CryptoError> {
        if !matches!(
            op,
            Operation::Generate | Operation::Encapsulate | Operation::Decapsulate
        ) {
            return Err(CryptoError::InvalidInput);
        }
        let lc = self
            .suites
            .get(suite)
            .ok_or(CryptoError::UnsupportedSuite)?;
        if !lc.allows(op) {
            return Err(CryptoError::OperationNotAllowed);
        }
        let default = self.defaults.get(suite).and_then(|id| {
            self.kem_providers
                .iter()
                .find(|p| p.descriptor().provider_id == *id)
        });
        if let Some(p) = default
            && self.kem_provider_allows(p.as_ref(), suite, op)
        {
            return Ok(p.as_ref());
        }
        if op == Operation::Decapsulate
            && let Some(p) = self
                .kem_providers
                .iter()
                .find(|p| self.kem_provider_allows(p.as_ref(), suite, op))
        {
            return Ok(p.as_ref());
        }
        if default.is_none() && !self.kem_providers.iter().any(|p| p.supports(suite, op)) {
            return Err(CryptoError::UnsupportedSuite);
        }
        Err(CryptoError::OperationNotAllowed)
    }

    fn provider_allows(&self, p: &dyn SignatureProvider, suite: &SuiteId, op: Operation) -> bool {
        let id = p.descriptor().provider_id;
        p.supports(suite, op)
            && self
                .provider_lifecycle
                .get(&(id, suite.clone()))
                .is_some_and(|lc| lc.allows(op))
    }

    /// 为**已有**密钥重新推导公钥的实现（ADR-010 §5）。
    ///
    /// 与 [`Registry::resolve`] 的 `Generate` 不同：套件停止生成新密钥后，已有密钥仍需推导公钥，
    /// 才能继续签名（若签名仍允许）、核对备份与验证历史签名。只要套件允许签名或验证即可；
    /// 优先默认实现，默认实现被下线时由允许验证且具备密钥生成能力的其他实现接管。
    pub fn resolve_existing_key(
        &self,
        suite: &SuiteId,
    ) -> Result<&dyn SignatureProvider, CryptoError> {
        let lc = self
            .suites
            .get(suite)
            .ok_or(CryptoError::UnsupportedSuite)?;
        if !(lc.signing_allowed || lc.historical_verification_allowed) {
            return Err(CryptoError::OperationNotAllowed);
        }
        let usable = |p: &dyn SignatureProvider| {
            p.supports(suite, Operation::Generate)
                && self
                    .provider_lifecycle
                    .get(&(p.descriptor().provider_id, suite.clone()))
                    .is_some_and(|l| l.signing_allowed || l.historical_verification_allowed)
        };
        let default = self.defaults.get(suite).and_then(|id| {
            self.providers
                .iter()
                .find(|p| p.descriptor().provider_id == *id)
        });
        if let Some(p) = default
            && usable(p.as_ref())
        {
            return Ok(p.as_ref());
        }
        self.providers
            .iter()
            .find(|p| usable(p.as_ref()))
            .map(|p| p.as_ref())
            .ok_or(CryptoError::OperationNotAllowed)
    }

    /// 选出执行某操作的实现。
    pub fn resolve(
        &self,
        suite: &SuiteId,
        op: Operation,
    ) -> Result<&dyn SignatureProvider, CryptoError> {
        if !matches!(
            op,
            Operation::Generate | Operation::Sign | Operation::Verify
        ) {
            return Err(CryptoError::InvalidInput);
        }
        let lc = self
            .suites
            .get(suite)
            .ok_or(CryptoError::UnsupportedSuite)?;
        if !lc.allows(op) {
            return Err(CryptoError::OperationNotAllowed);
        }
        let default = self.defaults.get(suite).and_then(|id| {
            self.providers
                .iter()
                .find(|p| p.descriptor().provider_id == *id)
        });
        if let Some(p) = default
            && self.provider_allows(p.as_ref(), suite, op)
        {
            return Ok(p.as_ref());
        }
        if op == Operation::Verify
            && let Some(p) = self
                .providers
                .iter()
                .find(|p| self.provider_allows(p.as_ref(), suite, op))
        {
            return Ok(p.as_ref());
        }
        Err(CryptoError::OperationNotAllowed)
    }

    pub fn suites(&self) -> impl Iterator<Item = (&SuiteId, &Lifecycle)> {
        self.suites.iter()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s44() -> SuiteId {
        SuiteId::parse(SUITE_ML_DSA_44).unwrap()
    }

    #[test]
    fn release_table_includes_classic_suites() {
        let r = Registry::release();
        for s in [SUITE_ECDSA, SUITE_BIP340, SUITE_BIP341_KEYPATH] {
            let id = SuiteId::parse(s).unwrap();
            for op in [Operation::Generate, Operation::Sign, Operation::Verify] {
                assert_eq!(
                    r.resolve(&id, op).unwrap().descriptor().provider_id,
                    "rustcrypto-k256"
                );
            }
            assert_eq!(
                r.suites().find(|(k, _)| *k == &id).unwrap().1.status,
                Status::Active
            );
        }
    }

    #[test]
    fn release_table_resolves_defaults() {
        let r = Registry::release();
        assert_eq!(
            r.resolve(&s44(), Operation::Sign)
                .unwrap()
                .descriptor()
                .provider_id,
            "rustcrypto-ml-dsa"
        );
        assert_eq!(
            r.resolve(&s44(), Operation::Verify)
                .unwrap()
                .descriptor()
                .provider_id,
            "rustcrypto-ml-dsa"
        );
        let unknown = SuiteId::parse("sig/ml-dsa-44/eip8051-eth/pure-hedged/v1").unwrap();
        assert!(matches!(
            r.resolve(&unknown, Operation::Verify),
            Err(CryptoError::UnsupportedSuite)
        ));
    }

    fn base() -> RegistryBuilder {
        let mut b = RegistryBuilder::new()
            // 经典 secp256k1（生产，ADR-009 首发）：与 ML-DSA 同一接口、同一生命周期管理
            .provider(Box::new(K256Provider::default()));
        for s in [SUITE_ECDSA, SUITE_BIP340, SUITE_BIP341_KEYPATH] {
            b = b
                .suite(s, Lifecycle::all(Status::Active))
                .provider_lifecycle("rustcrypto-k256", s, Lifecycle::all(Status::Active))
                .default_for(s, "rustcrypto-k256");
        }
        b.provider(Box::new(RustCryptoMlDsa::default()))
            .provider(Box::new(Fips204MlDsa::default()))
            .default_for(SUITE_ML_DSA_44, "rustcrypto-ml-dsa")
            .provider_lifecycle(
                "fips204",
                SUITE_ML_DSA_44,
                Lifecycle::verify_only(Status::Active),
            )
    }

    #[test]
    fn default_verify_blocked_falls_back_but_sign_does_not() {
        // 默认实现验签有公告：整体下线；备用接管历史验证；签名不可用，账户需迁移。
        let r = base()
            .suite(SUITE_ML_DSA_44, Lifecycle::all(Status::Active))
            .provider_lifecycle(
                "rustcrypto-ml-dsa",
                SUITE_ML_DSA_44,
                Lifecycle {
                    status: Status::Blocked,
                    generation_allowed: false,
                    signing_allowed: false,
                    historical_verification_allowed: false,
                },
            )
            .build()
            .unwrap();
        assert_eq!(
            r.resolve(&s44(), Operation::Verify)
                .unwrap()
                .descriptor()
                .provider_id,
            "fips204"
        );
        assert!(matches!(
            r.resolve(&s44(), Operation::Sign),
            Err(CryptoError::OperationNotAllowed)
        ));
        assert!(matches!(
            r.resolve(&s44(), Operation::Generate),
            Err(CryptoError::OperationNotAllowed)
        ));
    }

    #[test]
    fn existing_keys_survive_generation_shutdown() {
        // 停止生成新密钥：已有密钥仍能推导公钥（签名仍允许）
        let no_new = Lifecycle {
            status: Status::Deprecated,
            generation_allowed: false,
            signing_allowed: true,
            historical_verification_allowed: true,
        };
        let r = base()
            .suite(SUITE_ML_DSA_44, no_new)
            .provider_lifecycle("rustcrypto-ml-dsa", SUITE_ML_DSA_44, no_new)
            .build()
            .unwrap();
        assert!(r.resolve(&s44(), Operation::Generate).is_err());
        assert_eq!(
            r.resolve_existing_key(&s44())
                .unwrap()
                .descriptor()
                .provider_id,
            "rustcrypto-ml-dsa"
        );
        // 默认实现整体下线：备用实现（只验证）接管公钥推导，签名不可用
        let blocked = Lifecycle {
            status: Status::Blocked,
            generation_allowed: false,
            signing_allowed: false,
            historical_verification_allowed: false,
        };
        let r = base()
            .suite(SUITE_ML_DSA_44, Lifecycle::verify_only(Status::Deprecated))
            .provider_lifecycle("rustcrypto-ml-dsa", SUITE_ML_DSA_44, blocked)
            .build()
            .unwrap();
        assert_eq!(
            r.resolve_existing_key(&s44())
                .unwrap()
                .descriptor()
                .provider_id,
            "fips204"
        );
        // 套件封禁：连推导都不允许
        let r = base().suite(SUITE_ML_DSA_44, blocked).build().unwrap();
        assert!(r.resolve_existing_key(&s44()).is_err());
    }

    #[test]
    fn suite_level_overrides_provider() {
        // 套件被认为不安全：签名、生成关闭，验证保留。
        let r = base()
            .suite(SUITE_ML_DSA_44, Lifecycle::verify_only(Status::Deprecated))
            .provider_lifecycle(
                "rustcrypto-ml-dsa",
                SUITE_ML_DSA_44,
                Lifecycle::all(Status::Active),
            )
            .build()
            .unwrap();
        assert!(matches!(
            r.resolve(&s44(), Operation::Sign),
            Err(CryptoError::OperationNotAllowed)
        ));
        assert!(r.resolve(&s44(), Operation::Verify).is_ok());
    }

    #[test]
    fn inconsistent_tables_rejected() {
        let bad = Lifecycle {
            status: Status::Blocked,
            generation_allowed: false,
            signing_allowed: true,
            historical_verification_allowed: true,
        };
        assert_eq!(
            base().suite(SUITE_ML_DSA_44, bad).build().err(),
            Some(RegistryError::InconsistentLifecycle)
        );
        let bad2 = Lifecycle {
            status: Status::Active,
            generation_allowed: true,
            signing_allowed: true,
            historical_verification_allowed: false,
        };
        assert_eq!(
            base().suite(SUITE_ML_DSA_44, bad2).build().err(),
            Some(RegistryError::InconsistentLifecycle)
        );
        assert_eq!(
            base().default_for(SUITE_ML_DSA_65, "nope").build().err(),
            Some(RegistryError::UnknownProvider)
        );
        assert_eq!(
            base()
                .provider(Box::new(Fips204MlDsa::default()))
                .build()
                .err(),
            Some(RegistryError::DuplicateProvider)
        );
    }

    #[test]
    fn release_table_covers_catalogue() {
        let r = Registry::release();
        for i in crypto_pq::CATALOGUE {
            let s = SuiteId::parse(i.suite_id).unwrap();
            assert_eq!(
                r.suites().find(|(k, _)| *k == &s).unwrap().1.status,
                Status::Experimental,
                "{}",
                i.suite_id
            );
            match i.kind {
                crypto_pq::Kind::Signature => {
                    for op in [Operation::Generate, Operation::Sign, Operation::Verify] {
                        assert!(r.resolve(&s, op).is_ok(), "{} {op:?}", i.suite_id);
                    }
                    assert!(r.resolve_kem(&s, Operation::Generate).is_err());
                }
                crypto_pq::Kind::Kem => {
                    for op in [
                        Operation::Generate,
                        Operation::Encapsulate,
                        Operation::Decapsulate,
                    ] {
                        assert!(r.resolve_kem(&s, op).is_ok(), "{} {op:?}", i.suite_id);
                    }
                    assert!(r.resolve(&s, Operation::Sign).is_err());
                    assert_eq!(
                        r.resolve_kem(&s, Operation::Sign).err(),
                        Some(CryptoError::InvalidInput)
                    );
                }
            }
        }
        // 备用实现只登记为验证
        let s = SuiteId::parse(crypto_pq::slhdsa::SUITE_SLH_DSA_SHAKE_128F).unwrap();
        assert_eq!(
            r.resolve(&s, Operation::Sign)
                .unwrap()
                .descriptor()
                .provider_id,
            "rustcrypto-slh-dsa"
        );
        assert!(!r.provider_lifecycle("fips205", &s).unwrap().signing_allowed);
    }

    #[test]
    fn kem_backup_takes_over_decapsulation_only() {
        let k = SuiteId::parse(SUITE_ML_KEM_768).unwrap();
        let blocked = Lifecycle {
            status: Status::Blocked,
            generation_allowed: false,
            signing_allowed: false,
            historical_verification_allowed: false,
        };
        let r = RegistryBuilder::new()
            .kem_provider(Box::new(RustCryptoMlKem::default()))
            .kem_provider(Box::new(Fips203MlKem::default()))
            .suite(SUITE_ML_KEM_768, Lifecycle::all(Status::Active))
            .default_for(SUITE_ML_KEM_768, "rustcrypto-ml-kem")
            .provider_lifecycle("rustcrypto-ml-kem", SUITE_ML_KEM_768, blocked)
            .provider_lifecycle(
                "fips203",
                SUITE_ML_KEM_768,
                Lifecycle::verify_only(Status::Active),
            )
            .build()
            .unwrap();
        assert_eq!(
            r.resolve_kem(&k, Operation::Decapsulate)
                .unwrap()
                .descriptor()
                .provider_id,
            "fips203"
        );
        assert_eq!(
            r.resolve_kem(&k, Operation::Encapsulate).err(),
            Some(CryptoError::OperationNotAllowed)
        );
        // 套件弃用：不再封装新数据，旧密文仍可解封
        let r = RegistryBuilder::new()
            .kem_provider(Box::new(RustCryptoMlKem::default()))
            .suite(SUITE_ML_KEM_768, Lifecycle::verify_only(Status::Deprecated))
            .default_for(SUITE_ML_KEM_768, "rustcrypto-ml-kem")
            .provider_lifecycle(
                "rustcrypto-ml-kem",
                SUITE_ML_KEM_768,
                Lifecycle::all(Status::Active),
            )
            .build()
            .unwrap();
        assert!(r.resolve_kem(&k, Operation::Encapsulate).is_err());
        assert!(r.resolve_kem(&k, Operation::Decapsulate).is_ok());
    }

    #[test]
    fn every_signature_suite_end_to_end() {
        let r = Registry::release();
        for i in crypto_pq::CATALOGUE
            .iter()
            .filter(|i| i.kind == crypto_pq::Kind::Signature)
        {
            let s = SuiteId::parse(i.suite_id).unwrap();
            let (k, pk) = r
                .resolve(&s, Operation::Generate)
                .unwrap()
                .keygen_from_seed(&s, SecretSeed::from_bytes([4; 32]))
                .unwrap();
            let inp = SignatureInput {
                suite_id: s.clone(),
                mode: "pure".into(),
                message: b"tx".to_vec(),
                context: b"pqw/v1/test".to_vec(),
            };
            let sig = r
                .resolve(&s, Operation::Sign)
                .unwrap()
                .sign(&k, &inp, &SigningRandomness::from_bytes([8; 32]))
                .unwrap();
            assert_eq!(sig.0.len(), i.output_len, "{}", i.suite_id);
            // 默认与备用实现都接受
            for p in r.signature_providers() {
                if p.supports(&s, Operation::Verify) {
                    assert_eq!(
                        p.verify(&s, &pk, &inp, &sig),
                        Ok(VerifyOutcome::Valid),
                        "{}",
                        i.suite_id
                    );
                }
            }
        }
    }

    #[test]
    fn end_to_end_through_registry() {
        let r = Registry::release();
        let s = s44();
        let (k, pk) = r
            .resolve(&s, Operation::Generate)
            .unwrap()
            .keygen_from_seed(&s, SecretSeed::from_bytes([3; 32]))
            .unwrap();
        let inp = SignatureInput {
            suite_id: s.clone(),
            mode: "pure".into(),
            message: b"tx".to_vec(),
            context: b"pqw/v1/test".to_vec(),
        };
        let sig = r
            .resolve(&s, Operation::Sign)
            .unwrap()
            .sign(&k, &inp, &SigningRandomness::from_bytes([9; 32]))
            .unwrap();
        assert_eq!(
            r.resolve(&s, Operation::Verify)
                .unwrap()
                .verify(&s, &pk, &inp, &sig),
            Ok(VerifyOutcome::Valid)
        );
    }
}
