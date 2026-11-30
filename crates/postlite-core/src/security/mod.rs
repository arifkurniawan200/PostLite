use crate::error::{PostLiteError, Result};

const SERVICE_NAME: &str = "PostLite";

pub fn set_secret(scope_key: &str, secret_value: &str) -> Result<()> {
    let entry = keyring::Entry::new(SERVICE_NAME, scope_key)
        .map_err(|e| PostLiteError::Keyring(e.to_string()))?;
    entry
        .set_password(secret_value)
        .map_err(|e| PostLiteError::Keyring(e.to_string()))?;
    Ok(())
}

pub fn get_secret(scope_key: &str) -> Result<Option<String>> {
    let entry = keyring::Entry::new(SERVICE_NAME, scope_key)
        .map_err(|e| PostLiteError::Keyring(e.to_string()))?;
    match entry.get_password() {
        Ok(val) => Ok(Some(val)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(PostLiteError::Keyring(e.to_string())),
    }
}

pub fn delete_secret(scope_key: &str) -> Result<()> {
    let entry = keyring::Entry::new(SERVICE_NAME, scope_key)
        .map_err(|e| PostLiteError::Keyring(e.to_string()))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(PostLiteError::Keyring(e.to_string())),
    }
}
