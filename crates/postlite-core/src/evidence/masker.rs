use crate::models::KeyValueItem;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MaskingConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_partial_keys")]
    pub partial_keys: Vec<String>,
    #[serde(default = "default_full_keys")]
    pub full_keys: Vec<String>,
}

fn default_true() -> bool {
    true
}

fn default_partial_keys() -> Vec<String> {
    vec![
        "authorization".to_string(),
        "x-api-key".to_string(),
        "api-key".to_string(),
        "apikey".to_string(),
        "cookie".to_string(),
        "set-cookie".to_string(),
    ]
}

fn default_full_keys() -> Vec<String> {
    vec![
        "password".to_string(),
        "pin".to_string(),
        "otp".to_string(),
        "secret".to_string(),
        "token".to_string(),
        "access_token".to_string(),
        "refresh_token".to_string(),
        "cvv".to_string(),
        "card_number".to_string(),
    ]
}

impl Default for MaskingConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            partial_keys: default_partial_keys(),
            full_keys: default_full_keys(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MaskKind {
    None,
    Partial,
    Full,
}

pub fn classify_key(key: &str, cfg: &MaskingConfig) -> MaskKind {
    if !cfg.enabled {
        return MaskKind::None;
    }
    let lower = key.to_ascii_lowercase();
    if cfg.partial_keys.iter().any(|p| lower == p.to_ascii_lowercase() || lower.contains(&p.to_ascii_lowercase())) {
        // Check if full key is more specific (e.g. access_token vs api-key)
        if cfg.full_keys.iter().any(|f| lower.contains(&f.to_ascii_lowercase())) && !lower.contains("authorization") {
            return MaskKind::Full;
        }
        return MaskKind::Partial;
    }
    if cfg.full_keys.iter().any(|f| lower.contains(&f.to_ascii_lowercase())) {
        return MaskKind::Full;
    }
    MaskKind::None
}

pub fn mask_string_value(val: &str, kind: MaskKind) -> String {
    match kind {
        MaskKind::None => val.to_string(),
        MaskKind::Full => "***REDACTED***".to_string(),
        MaskKind::Partial => {
            let trimmed = val.trim();
            if trimmed.len() <= 10 {
                return "***REDACTED***".to_string();
            }
            if let Some((prefix, rest)) = trimmed.split_once(' ') {
                if rest.len() > 10 {
                    return format!("{prefix} {}...{}", &rest[..6], &rest[rest.len() - 4..]);
                }
            }
            format!("{}...{}", &trimmed[..6], &trimmed[trimmed.len() - 4..])
        }
    }
}

pub fn mask_kv_items(items: &[KeyValueItem], cfg: &MaskingConfig) -> Vec<KeyValueItem> {
    items
        .iter()
        .map(|item| {
            let kind = classify_key(&item.key, cfg);
            KeyValueItem {
                key: item.key.clone(),
                value: mask_string_value(&item.value, kind),
                enabled: item.enabled,
                description: item.description.clone(),
                item_type: item.item_type.clone(),
            }
        })
        .collect()
}

pub fn mask_json_value(val: &Value, cfg: &MaskingConfig) -> Value {
    if !cfg.enabled {
        return val.clone();
    }
    match val {
        Value::Object(map) => {
            let mut new_map = serde_json::Map::new();
            for (k, v) in map {
                let kind = classify_key(k, cfg);
                if kind != MaskKind::None && !v.is_object() && !v.is_array() && !v.is_null() {
                    let s = match v {
                        Value::String(s) => s.clone(),
                        other => other.to_string(),
                    };
                    new_map.insert(k.clone(), Value::String(mask_string_value(&s, kind)));
                } else {
                    new_map.insert(k.clone(), mask_json_value(v, cfg));
                }
            }
            Value::Object(new_map)
        }
        Value::Array(arr) => Value::Array(arr.iter().map(|v| mask_json_value(v, cfg)).collect()),
        other => other.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_sensitive_headers_and_json_fields() {
        let cfg = MaskingConfig::default();
        let headers = vec![
            KeyValueItem {
                key: "Authorization".to_string(),
                value: "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.xyz9xK2".to_string(),
                enabled: true,
                ..Default::default()
            },
            KeyValueItem {
                key: "Content-Type".to_string(),
                value: "application/json".to_string(),
                enabled: true,
                ..Default::default()
            },
        ];
        let masked_h = mask_kv_items(&headers, &cfg);
        assert_eq!(masked_h[0].value, "Bearer eyJhbG...9xK2");
        assert_eq!(masked_h[1].value, "application/json");

        let payload = serde_json::json!({
            "username": "alice",
            "password": "my-password-123",
            "data": { "access_token": "tok_secret_99999" }
        });
        let masked_p = mask_json_value(&payload, &cfg);
        assert_eq!(masked_p["username"], "alice");
        assert_eq!(masked_p["password"], "***REDACTED***");
        assert_eq!(masked_p["data"]["access_token"], "***REDACTED***");
    }
}
