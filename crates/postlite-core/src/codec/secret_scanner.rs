use crate::codec::postman::{PostmanCollection, PostmanItem};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecretFinding {
    pub location: String,
    pub key: String,
    pub preview: String,
}

const SENSITIVE_KEY_TERMS: &[&str] = &[
    "authorization",
    "x-api-key",
    "api-key",
    "apikey",
    "secret",
    "password",
    "token",
    "access_token",
    "refresh_token",
    "private_key",
];

fn looks_like_variable(val: &str) -> bool {
    let trimmed = val.trim();
    trimmed.starts_with("{{") && trimmed.ends_with("}}")
}

fn mask_preview(val: &str) -> String {
    if val.len() <= 8 {
        "***".to_string()
    } else {
        format!("{}...{}", &val[..4], &val[val.len() - 4..])
    }
}

fn scan_item(item: &PostmanItem, prefix: &str, out: &mut Vec<SecretFinding>) {
    let path = if prefix.is_empty() {
        item.name.clone()
    } else {
        format!("{prefix} / {}", item.name)
    };

    if let Some(children) = &item.item {
        for child in children {
            scan_item(child, &path, out);
        }
    }

    if let Some(req) = &item.request {
        if let Some(headers) = req.get("header").and_then(|v| v.as_array()) {
            for h in headers {
                let key = h.get("key").and_then(|v| v.as_str()).unwrap_or("");
                let val = h.get("value").and_then(|v| v.as_str()).unwrap_or("");
                if !val.trim().is_empty()
                    && !looks_like_variable(val)
                    && SENSITIVE_KEY_TERMS
                        .iter()
                        .any(|t| key.to_ascii_lowercase().contains(t))
                {
                    out.push(SecretFinding {
                        location: format!("{path} (Header)"),
                        key: key.to_string(),
                        preview: mask_preview(val),
                    });
                }
            }
        }
        if let Some(auth) = req.get("auth") {
            let auth_type = auth.get("type").and_then(|v| v.as_str()).unwrap_or("");
            if let Some(arr) = auth.get(auth_type).and_then(|v| v.as_array()) {
                for entry in arr {
                    let key = entry.get("key").and_then(|v| v.as_str()).unwrap_or("");
                    let val = entry.get("value").and_then(|v| v.as_str()).unwrap_or("");
                    if !val.trim().is_empty()
                        && !looks_like_variable(val)
                        && SENSITIVE_KEY_TERMS
                            .iter()
                            .any(|t| key.to_ascii_lowercase().contains(t) || auth_type == "bearer")
                    {
                        out.push(SecretFinding {
                            location: format!("{path} (Auth:{auth_type})"),
                            key: key.to_string(),
                            preview: mask_preview(val),
                        });
                    }
                }
            }
        }
    }
}

pub fn scan_collection_secrets(col: &PostmanCollection) -> Vec<SecretFinding> {
    let mut findings = Vec::new();
    for item in &col.item {
        scan_item(item, "", &mut findings);
    }
    findings
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::codec::postman::parse_postman_collection;

    #[test]
    fn detects_hardcoded_bearer_but_allows_variables() {
        let json = r#"{
          "info": { "name": "SecTest" },
          "item": [
            {
              "name": "Hardcoded",
              "request": {
                "method": "GET",
                "header": [{ "key": "Authorization", "value": "Bearer sk_live_1234567890" }],
                "url": "https://api.example.com"
              }
            },
            {
              "name": "SafeVar",
              "request": {
                "method": "GET",
                "header": [{ "key": "Authorization", "value": "{{auth_token}}" }],
                "url": "https://api.example.com"
              }
            }
          ]
        }"#;
        let col = parse_postman_collection(json).unwrap();
        let findings = scan_collection_secrets(&col);
        assert_eq!(findings.len(), 1);
        assert!(findings[0].location.contains("Hardcoded"));
    }
}
