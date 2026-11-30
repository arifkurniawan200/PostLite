use crate::error::Result;
use crate::models::{
    ApiKeyLocation, AuthConfig, HttpMethod, HttpRequestSpec, HttpResponseData, KeyValueItem,
    RequestBodyConfig, ResponseTiming, VariableMap,
};
use chrono::Utc;
use regex::Regex;
use reqwest::multipart;
use std::time::{Duration, Instant};

/// Interpolates `{{var_name}}` placeholders using the provided variable map and built-in dynamic variables.
pub fn resolve_dynamic_variable(name: &str) -> Option<String> {
    match name {
        "$uuid" | "$guid" => Some(uuid::Uuid::new_v4().to_string()),
        "$timestamp" => Some(Utc::now().timestamp().to_string()),
        "$isoTimestamp" => Some(Utc::now().to_rfc3339()),
        "$randomInt" => Some(fastrand::u32(0..1_000_000).to_string()),
        "$randomEmail" => Some(format!(
            "user_{}@example.com",
            fastrand::u32(10000..99999)
        )),
        _ => None,
    }
}

pub fn interpolate_variables(input: &str, vars: &VariableMap) -> String {
    let re = Regex::new(r"\{\{\s*(\$?[a-zA-Z0-9_.\-]+)\s*\}\}").expect("valid regex");
    re.replace_all(input, |caps: &regex::Captures| {
        let key = &caps[1];
        if let Some(dyn_val) = resolve_dynamic_variable(key) {
            return dyn_val;
        }
        vars.get(key)
            .cloned()
            .unwrap_or_else(|| caps[0].to_string())
    })
    .into_owned()
}

/// Replaces `:param` path segments in a URL with enabled `path_params` values.
pub fn apply_path_params(url: &str, path_params: &[KeyValueItem], vars: &VariableMap) -> String {
    let mut out = url.to_string();
    for p in path_params.iter().filter(|p| p.enabled && !p.key.trim().is_empty()) {
        let token = format!(":{}", p.key.trim());
        let val = interpolate_variables(&p.value, vars);
        out = out.replace(&token, &val);
    }
    out
}

pub fn build_resolved_url(spec: &HttpRequestSpec, vars: &VariableMap) -> Result<reqwest::Url> {
    let with_vars = interpolate_variables(&spec.url, vars);
    let with_path = apply_path_params(&with_vars, &spec.path_params, vars);
    let mut parsed = reqwest::Url::parse(&with_path)?;

    {
        let mut pairs = parsed.query_pairs_mut();
        for q in spec
            .query_params
            .iter()
            .filter(|q| q.enabled && !q.key.trim().is_empty())
        {
            let k = interpolate_variables(&q.key, vars);
            let v = interpolate_variables(&q.value, vars);
            pairs.append_pair(&k, &v);
        }
        if let AuthConfig::ApiKey {
            key,
            value,
            add_to: ApiKeyLocation::Query,
        } = &spec.auth
        {
            if !key.trim().is_empty() {
                pairs.append_pair(
                    &interpolate_variables(key, vars),
                    &interpolate_variables(value, vars),
                );
            }
        }
    }

    Ok(parsed)
}

fn to_reqwest_method(method: &HttpMethod) -> reqwest::Method {
    match method {
        HttpMethod::Get => reqwest::Method::GET,
        HttpMethod::Post => reqwest::Method::POST,
        HttpMethod::Put => reqwest::Method::PUT,
        HttpMethod::Patch => reqwest::Method::PATCH,
        HttpMethod::Delete => reqwest::Method::DELETE,
        HttpMethod::Head => reqwest::Method::HEAD,
        HttpMethod::Options => reqwest::Method::OPTIONS,
    }
}

pub async fn execute_request(
    spec: &HttpRequestSpec,
    vars: &VariableMap,
) -> Result<HttpResponseData> {
    let resolved_url = build_resolved_url(spec, vars)?;

    let mut client_builder = reqwest::Client::builder()
        .timeout(Duration::from_millis(spec.settings.timeout_ms.max(100)))
        .danger_accept_invalid_certs(spec.settings.ignore_ssl)
        .redirect(if spec.settings.follow_redirects {
            reqwest::redirect::Policy::limited(10)
        } else {
            reqwest::redirect::Policy::none()
        })
        .cookie_store(true);

    if let Some(proxy_raw) = &spec.settings.proxy_url {
        let proxy_resolved = interpolate_variables(proxy_raw, vars);
        if !proxy_resolved.trim().is_empty() {
            let proxy = reqwest::Proxy::all(proxy_resolved.trim())?;
            client_builder = client_builder.proxy(proxy);
        }
    }

    let client = client_builder.build()?;
    let mut req = client.request(to_reqwest_method(&spec.method), resolved_url);

    // Headers
    for h in spec
        .headers
        .iter()
        .filter(|h| h.enabled && !h.key.trim().is_empty())
    {
        let k = interpolate_variables(&h.key, vars);
        let v = interpolate_variables(&h.value, vars);
        req = req.header(&k, &v);
    }

    // Auth
    match &spec.auth {
        AuthConfig::Bearer { token } => {
            req = req.bearer_auth(interpolate_variables(token, vars));
        }
        AuthConfig::Basic { username, password } => {
            req = req.basic_auth(
                interpolate_variables(username, vars),
                Some(interpolate_variables(password, vars)),
            );
        }
        AuthConfig::ApiKey {
            key,
            value,
            add_to: ApiKeyLocation::Header,
        } => {
            if !key.trim().is_empty() {
                req = req.header(
                    interpolate_variables(key, vars),
                    interpolate_variables(value, vars),
                );
            }
        }
        AuthConfig::OAuth2 {
            access_token,
            token_type,
        } => {
            let prefix = token_type.as_deref().unwrap_or("Bearer");
            let token_val = interpolate_variables(access_token, vars);
            req = req.header("Authorization", format!("{prefix} {token_val}"));
        }
        AuthConfig::None | AuthConfig::Inherit | AuthConfig::ApiKey { .. } => {}
    }

    // Body
    let has_content_type = spec
        .headers
        .iter()
        .any(|h| h.enabled && h.key.eq_ignore_ascii_case("content-type"));

    match &spec.body {
        RequestBodyConfig::None => {}
        RequestBodyConfig::Raw { raw, language } => {
            let interpolated = interpolate_variables(raw, vars);
            let resolved_body = if language == "json" {
                crate::codec::jsonc::strip_jsonc(&interpolated)
            } else {
                interpolated
            };
            if !has_content_type {
                let ct = match language.as_str() {
                    "json" => "application/json",
                    "xml" => "application/xml",
                    "html" => "text/html",
                    _ => "text/plain",
                };
                req = req.header("Content-Type", ct);
            }
            req = req.body(resolved_body);
        }
        RequestBodyConfig::UrlEncoded { items } => {
            let pairs: Vec<(String, String)> = items
                .iter()
                .filter(|i| i.enabled && !i.key.trim().is_empty())
                .map(|i| {
                    (
                        interpolate_variables(&i.key, vars),
                        interpolate_variables(&i.value, vars),
                    )
                })
                .collect();
            req = req.form(&pairs);
        }
        RequestBodyConfig::FormData { items } => {
            let mut form = multipart::Form::new();
            for item in items.iter().filter(|i| i.enabled && !i.key.trim().is_empty()) {
                let key = interpolate_variables(&item.key, vars);
                if item.item_type.as_deref() == Some("file") {
                    let path_str = interpolate_variables(&item.value, vars);
                    let bytes = std::fs::read(&path_str)?;
                    let file_name = std::path::Path::new(&path_str)
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_else(|| "upload.bin".to_string());
                    let part = multipart::Part::bytes(bytes).file_name(file_name);
                    form = form.part(key, part);
                } else {
                    form = form.text(key, interpolate_variables(&item.value, vars));
                }
            }
            req = req.multipart(form);
        }
        RequestBodyConfig::Binary { file_path } => {
            let path_str = interpolate_variables(file_path, vars);
            let bytes = std::fs::read(path_str)?;
            req = req.body(bytes);
        }
    }

    let start = Instant::now();
    let resp = req.send().await?;
    let ttfb_ms = start.elapsed().as_millis() as u64;

    let status = resp.status();
    let status_code = status.as_u16();
    let status_text = status.canonical_reason().unwrap_or("").to_string();

    let mut headers = Vec::new();
    let mut cookies = Vec::new();
    for (name, value) in resp.headers().iter() {
        let val_str = value.to_str().unwrap_or("<binary>").to_string();
        if name.as_str().eq_ignore_ascii_case("set-cookie") {
            if let Some((ck_name, ck_val)) = val_str.split_once('=') {
                let clean_val = ck_val.split(';').next().unwrap_or("").to_string();
                cookies.push(KeyValueItem {
                    key: ck_name.trim().to_string(),
                    value: clean_val,
                    enabled: true,
                    description: None,
                    item_type: None,
                });
            }
        }
        headers.push(KeyValueItem {
            key: name.to_string(),
            value: val_str,
            enabled: true,
            description: None,
            item_type: None,
        });
    }

    let body_bytes = resp.bytes().await?;
    let total_ms = start.elapsed().as_millis() as u64;
    let size_bytes = body_bytes.len();
    let body = String::from_utf8_lossy(&body_bytes).into_owned();

    Ok(HttpResponseData {
        status_code,
        status_text,
        headers,
        cookies,
        body,
        size_bytes,
        timing: ResponseTiming {
            total_ms,
            ttfb_ms: Some(ttfb_ms),
        },
        timestamp_utc: Utc::now().to_rfc3339(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn interpolates_known_variables_and_preserves_unknown() {
        let mut vars = VariableMap::new();
        vars.insert("base_url".to_string(), "https://api.example.com".to_string());
        let out = interpolate_variables("{{base_url}}/v1/users/{{user_id}}", &vars);
        assert_eq!(out, "https://api.example.com/v1/users/{{user_id}}");
    }

    #[test]
    fn resolves_dynamic_variables() {
        let out = interpolate_variables(
            "id={{$uuid}}&ts={{$timestamp}}&iso={{$isoTimestamp}}&n={{$randomInt}}&email={{$randomEmail}}",
            &VariableMap::new(),
        );
        assert!(!out.contains("{{$"));
        assert!(out.contains("@example.com"));
    }

    #[test]
    fn resolves_path_and_query_params() {
        let mut vars = VariableMap::new();
        vars.insert("host".to_string(), "https://api.example.com".to_string());
        vars.insert("uid".to_string(), "42".to_string());
        let spec = HttpRequestSpec {
            url: "{{host}}/users/:id/orders".to_string(),
            path_params: vec![KeyValueItem {
                key: "id".to_string(),
                value: "{{uid}}".to_string(),
                enabled: true,
                ..Default::default()
            }],
            query_params: vec![KeyValueItem {
                key: "limit".to_string(),
                value: "10".to_string(),
                enabled: true,
                ..Default::default()
            }],
            ..Default::default()
        };
        let url = build_resolved_url(&spec, &vars).expect("valid url");
        assert_eq!(url.as_str(), "https://api.example.com/users/42/orders?limit=10");
    }

    #[tokio::test]
    async fn executes_http_post_against_local_server() {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("addr");

        tokio::spawn(async move {
            if let Ok((mut socket, _)) = listener.accept().await {
                let mut buf = [0u8; 2048];
                let _ = socket.read(&mut buf).await;
                let body = r#"{"ok":true,"token":"abc123"}"#;
                let resp = format!(
                    "HTTP/1.1 201 Created\r\nContent-Type: application/json\r\nSet-Cookie: sid=xyz; Path=/\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = socket.write_all(resp.as_bytes()).await;
            }
        });

        let spec = HttpRequestSpec {
            id: "r1".to_string(),
            name: "Create Token".to_string(),
            method: HttpMethod::Post,
            url: format!("http://{addr}/auth"),
            auth: AuthConfig::Bearer {
                token: "my-secret".to_string(),
            },
            body: RequestBodyConfig::Raw {
                raw: r#"{"user":"alice"}"#.to_string(),
                language: "json".to_string(),
            },
            ..Default::default()
        };

        let resp = execute_request(&spec, &VariableMap::new())
            .await
            .expect("http execute");
        assert_eq!(resp.status_code, 201);
        assert!(resp.body.contains("abc123"));
        assert_eq!(resp.cookies.len(), 1);
        assert_eq!(resp.cookies[0].key, "sid");
    }
}
