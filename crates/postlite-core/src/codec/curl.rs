use crate::error::{PostLiteError, Result};
use crate::http::interpolate_variables;
use crate::models::{
    AuthConfig, HttpMethod, HttpRequestSpec, KeyValueItem, RequestBodyConfig, RequestSettings,
    VariableMap,
};
use base64::Engine;
use uuid::Uuid;

fn tokenize_curl(input: &str) -> Vec<String> {
    // Normalize Bash `\<newline>` and Windows CMD `^<newline>` line continuations
    let normalized = input
        .replace("\\\r\n", " ")
        .replace("\\\n", " ")
        .replace("^\r\n", " ")
        .replace("^\n", " ");

    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut in_single = false;
    let mut in_double = false;
    let mut escape = false;

    for ch in normalized.chars() {
        if escape {
            current.push(ch);
            escape = false;
            continue;
        }
        if ch == '\\' && !in_single {
            escape = true;
            continue;
        }
        if ch == '\'' && !in_double {
            in_single = !in_single;
            continue;
        }
        if ch == '"' && !in_single {
            in_double = !in_double;
            continue;
        }
        if ch.is_whitespace() && !in_single && !in_double {
            if !current.is_empty() {
                tokens.push(std::mem::take(&mut current));
            }
        } else {
            current.push(ch);
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens
}

pub fn parse_curl(input: &str) -> Result<HttpRequestSpec> {
    let tokens = tokenize_curl(input.trim());
    if tokens.is_empty() {
        return Err(PostLiteError::Validation("Empty cURL command".to_string()));
    }

    let mut idx = 0;
    if tokens[0].eq_ignore_ascii_case("curl") || tokens[0].eq_ignore_ascii_case("curl.exe") {
        idx = 1;
    }

    let mut method: Option<HttpMethod> = None;
    let mut url = String::new();
    let mut headers = Vec::new();
    let mut data_parts = Vec::new();
    let mut auth = AuthConfig::Inherit;
    let mut ignore_ssl = false;

    while idx < tokens.len() {
        let tok = &tokens[idx];
        match tok.as_str() {
            "-X" | "--request" => {
                if let Some(m) = tokens.get(idx + 1) {
                    method = Some(match m.to_uppercase().as_str() {
                        "POST" => HttpMethod::Post,
                        "PUT" => HttpMethod::Put,
                        "PATCH" => HttpMethod::Patch,
                        "DELETE" => HttpMethod::Delete,
                        "HEAD" => HttpMethod::Head,
                        "OPTIONS" => HttpMethod::Options,
                        _ => HttpMethod::Get,
                    });
                    idx += 2;
                    continue;
                }
            }
            "-H" | "--header" => {
                if let Some(h) = tokens.get(idx + 1) {
                    if let Some((k, v)) = h.split_once(':') {
                        let key = k.trim().to_string();
                        let val = v.trim().to_string();
                        if key.eq_ignore_ascii_case("authorization") {
                            if let Some(token) = val.strip_prefix("Bearer ").or_else(|| val.strip_prefix("bearer ")) {
                                auth = AuthConfig::Bearer {
                                    token: token.trim().to_string(),
                                };
                                idx += 2;
                                continue;
                            }
                        }
                        headers.push(KeyValueItem {
                            key,
                            value: val,
                            enabled: true,
                            description: None,
                            item_type: None,
                        });
                    }
                    idx += 2;
                    continue;
                }
            }
            "-d" | "--data" | "--data-raw" | "--data-binary" | "--data-urlencode" => {
                if let Some(d) = tokens.get(idx + 1) {
                    data_parts.push(d.clone());
                    idx += 2;
                    continue;
                }
            }
            "-u" | "--user" => {
                if let Some(u) = tokens.get(idx + 1) {
                    if let Some((user, pass)) = u.split_once(':') {
                        auth = AuthConfig::Basic {
                            username: user.to_string(),
                            password: pass.to_string(),
                        };
                    }
                    idx += 2;
                    continue;
                }
            }
            "-k" | "--insecure" => {
                ignore_ssl = true;
                idx += 1;
                continue;
            }
            "--url" => {
                if let Some(u) = tokens.get(idx + 1) {
                    url = u.clone();
                    idx += 2;
                    continue;
                }
            }
            _ => {
                if !tok.starts_with('-') && url.is_empty() {
                    url = tok.clone();
                }
            }
        }
        idx += 1;
    }

    if url.is_empty() {
        return Err(PostLiteError::Validation(
            "No URL found in cURL command".to_string(),
        ));
    }

    let body = if data_parts.is_empty() {
        RequestBodyConfig::None
    } else {
        let joined = data_parts.join("&");
        let is_json = joined.trim_start().starts_with('{') || joined.trim_start().starts_with('[');
        RequestBodyConfig::Raw {
            raw: joined,
            language: if is_json { "json" } else { "text" }.to_string(),
        }
    };

    let final_method = method.unwrap_or_else(|| {
        if matches!(body, RequestBodyConfig::None) {
            HttpMethod::Get
        } else {
            HttpMethod::Post
        }
    });

    Ok(HttpRequestSpec {
        id: Uuid::new_v4().to_string(),
        name: url.clone(),
        method: final_method,
        url,
        query_params: vec![],
        path_params: vec![],
        headers,
        body,
        auth,
        settings: RequestSettings {
            ignore_ssl,
            ..Default::default()
        },
    })
}

pub fn to_curl(spec: &HttpRequestSpec, vars: Option<&VariableMap>) -> String {
    let empty = VariableMap::new();
    let v = vars.unwrap_or(&empty);

    let method = match spec.method {
        HttpMethod::Get => "GET",
        HttpMethod::Post => "POST",
        HttpMethod::Put => "PUT",
        HttpMethod::Patch => "PATCH",
        HttpMethod::Delete => "DELETE",
        HttpMethod::Head => "HEAD",
        HttpMethod::Options => "OPTIONS",
    };

    let mut url = interpolate_variables(&spec.url, v);
    let active_q: Vec<String> = spec
        .query_params
        .iter()
        .filter(|q| q.enabled && !q.key.trim().is_empty())
        .map(|q| {
            format!(
                "{}={}",
                interpolate_variables(&q.key, v),
                interpolate_variables(&q.value, v)
            )
        })
        .collect();
    if !active_q.is_empty() {
        let sep = if url.contains('?') { '&' } else { '?' };
        url = format!("{url}{sep}{}", active_q.join("&"));
    }

    let mut lines = vec![format!("curl --request {method} \\"), format!("  --url '{url}' \\")];

    for h in spec.headers.iter().filter(|h| h.enabled && !h.key.trim().is_empty()) {
        let k = interpolate_variables(&h.key, v);
        let val = interpolate_variables(&h.value, v).replace('\'', "'\\''");
        lines.push(format!("  --header '{k}: {val}' \\"));
    }

    match &spec.auth {
        AuthConfig::Bearer { token } => {
            let tok = interpolate_variables(token, v);
            lines.push(format!("  --header 'Authorization: Bearer {tok}' \\"));
        }
        AuthConfig::Basic { username, password } => {
            let u = interpolate_variables(username, v);
            let p = interpolate_variables(password, v);
            let encoded = base64::engine::general_purpose::STANDARD.encode(format!("{u}:{p}"));
            lines.push(format!("  --header 'Authorization: Basic {encoded}' \\"));
        }
        _ => {}
    }

    if let RequestBodyConfig::Raw { raw, language } = &spec.body {
        let interpolated = interpolate_variables(raw, v);
        let cleaned = if language == "json" {
            crate::codec::jsonc::strip_jsonc(&interpolated)
        } else {
            interpolated
        };
        let resolved = cleaned.replace('\'', "'\\''");
        lines.push(format!("  --data '{resolved}' \\"));
    }

    if spec.settings.ignore_ssl {
        lines.push("  --insecure \\".to_string());
    }

    if let Some(last) = lines.last_mut() {
        if last.ends_with(" \\") {
            last.truncate(last.len() - 2);
        }
    }

    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_multiline_bash_and_cmd_curl() {
        let cmd = r#"curl -X POST "https://api.example.com/v1/login" ^
          -H "Content-Type: application/json" ^
          -H "Authorization: Bearer tok_abc" ^
          -d '{"email":"dev@example.com"}' -k"#;

        let spec = parse_curl(cmd).expect("parse curl");
        assert_eq!(spec.method, HttpMethod::Post);
        assert_eq!(spec.url, "https://api.example.com/v1/login");
        assert!(spec.settings.ignore_ssl);
        assert!(matches!(spec.auth, AuthConfig::Bearer { ref token } if token == "tok_abc"));
        assert!(matches!(spec.body, RequestBodyConfig::Raw { .. }));

        let regenerated = to_curl(&spec, None);
        assert!(regenerated.contains("--request POST"));
        assert!(regenerated.contains("--insecure"));
    }
}
