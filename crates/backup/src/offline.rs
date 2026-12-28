// Compiled only for the standalone tool. No signer or Chrome dependencies.
use wasm_bindgen::prelude::*;
use zeroize::Zeroizing;
#[wasm_bindgen]
pub fn backup_inspect(bytes: &[u8]) -> Result<String, JsError> {
    super::inspect(bytes).map_err(JsError::new)
}
#[wasm_bindgen]
pub fn backup_convert(
    bytes: &[u8],
    source: String,
    password: String,
    hint: &str,
    public: bool,
    operation: &str,
    random: Vec<u8>,
) -> Result<Vec<u8>, JsError> {
    super::convert(bytes, source, password, hint, public, operation, random).map_err(JsError::new)
}
#[wasm_bindgen]
pub fn offline_reveal(bytes: &[u8], password: String) -> Result<String, JsError> {
    let password = Zeroizing::new(password);
    let b = super::Backup::open(bytes, &password).map_err(JsError::new)?;
    let v = b.vault.ok_or_else(|| JsError::new("NO_KEYS"))?;
    Ok(v.mnemonic_for_backup().to_string())
}
