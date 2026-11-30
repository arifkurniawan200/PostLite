use crate::error::Result;
use crate::models::{
    ApiKeyLocation, AuthConfig, EnvironmentSpec, EnvironmentVariable, HttpMethod, HttpRequestSpec,
    HttpResponseData, KeyValueItem, RequestBodyConfig, RequestSettings, ResponseTiming,
    SavedExample,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

pub const POSTMAN_V21_SCHEMA: &str =
    "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";

fn deserialize_null_default<'de, D, T>(deserializer: D) -> std::result::Result<T, D::Error>
where
    T: Default + serde::Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    let opt = Option::deserialize(deserializer)?;
    Ok(opt.unwrap_or_default())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostmanCollection {
    pub info: PostmanInfo,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub item: Vec<PostmanItem>,
    #[serde(default, deserialize_with = "deserialize_null_default", skip_serializing_if = "Vec::is_empty")]
    pub variable: Vec<PostmanVariable>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth: Option<Value>,
    #[serde(default, deserialize_with = "deserialize_null_default", skip_serializing_if = "Vec::is_empty")]
    pub event: Vec<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostmanInfo {
    #[serde(default = "new_uuid", deserialize_with = "deserialize_null_default")]
    pub _postman_id: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<Value>,
    #[serde(default = "default_schema", deserialize_with = "deserialize_null_default")]
    pub schema: String,
}

fn new_uuid() -> String {
    Uuid::new_v4().to_string()
}

fn default_schema() -> String {
    POSTMAN_V21_SCHEMA.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostmanVariable {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub key: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub value: String,
    #[serde(default, rename = "type", skip_serializing_if = "Option::is_none")]
    pub var_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostmanItem {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<Value>,
    /// Folder children (if present, this item is a folder)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub item: Option<Vec<PostmanItem>>,
    /// Request definition (if present, this item is a request)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request: Option<Value>,
    /// Saved Examples (Postman `response[]`)
    #[serde(default, deserialize_with = "deserialize_null_default", skip_serializing_if = "Vec::is_empty")]
    pub response: Vec<PostmanResponse>,
    #[serde(default, deserialize_with = "deserialize_null_default", skip_serializing_if = "Vec::is_empty")]
    pub event: Vec<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostmanResponse {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    #[serde(rename = "originalRequest", default, skip_serializing_if = "Option::is_none")]
    pub original_request: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub _postman_previewlanguage: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default", skip_serializing_if = "Vec::is_empty")]
    pub header: Vec<PostmanHeader>,
    #[serde(default, deserialize_with = "deserialize_null_default", skip_serializing_if = "Vec::is_empty")]
    pub cookie: Vec<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    #[serde(rename = "responseTime", default, skip_serializing_if = "Option::is_none")]
    pub response_time: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostmanHeader {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub key: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub value: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disabled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(rename = "type", default, skip_serializing_if = "Option::is_none")]
    pub header_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostmanEnvironmentFile {
    #[serde(default = "new_uuid", deserialize_with = "deserialize_null_default")]
    pub id: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub values: Vec<PostmanEnvValue>,
    #[serde(default = "default_env_scope", deserialize_with = "deserialize_null_default")]
    pub _postman_variable_scope: String,
}

fn default_env_scope() -> String {
    "environment".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostmanEnvValue {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub key: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub value: String,
    #[serde(default = "default_env_type", rename = "type")]
    pub var_type: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

fn default_env_type() -> String {
    "default".to_string()
}

fn default_true() -> bool {
    true
}

pub fn parse_postman_collection(json_str: &str) -> Result<PostmanCollection> {
    let col: PostmanCollection = serde_json::from_str(json_str)?;
    Ok(col)
}

pub fn serialize_postman_collection(col: &PostmanCollection) -> Result<String> {
    Ok(serde_json::to_string_pretty(col)?)
}

pub fn parse_postman_environment(json_str: &str) -> Result<EnvironmentSpec> {
    let file: PostmanEnvironmentFile = serde_json::from_str(json_str)?;
    Ok(EnvironmentSpec {
        id: file.id,
        name: file.name,
        values: file
            .values
            .into_iter()
            .map(|v| EnvironmentVariable {
                key: v.key,
                value: v.value,
                var_type: v.var_type,
                enabled: v.enabled,
            })
            .collect(),
    })
}

pub fn serialize_postman_environment(env: &EnvironmentSpec, mask_secrets: bool) -> Result<String> {
    let file = PostmanEnvironmentFile {
        id: env.id.clone(),
        name: env.name.clone(),
        values: env
            .values
            .iter()
            .map(|v| PostmanEnvValue {
                key: v.key.clone(),
                value: if mask_secrets && v.var_type == "secret" {
                    String::new()
                } else {
                    v.value.clone()
                },
                var_type: v.var_type.clone(),
                enabled: v.enabled,
            })
            .collect(),
        _postman_variable_scope: "environment".to_string(),
    };
    Ok(serde_json::to_string_pretty(&file)?)
}

fn parse_method(s: &str) -> HttpMethod {
    match s.trim().to_uppercase().as_str() {
        "POST" => HttpMethod::Post,
        "PUT" => HttpMethod::Put,
        "PATCH" => HttpMethod::Patch,
        "DELETE" => HttpMethod::Delete,
        "HEAD" => HttpMethod::Head,
        "OPTIONS" => HttpMethod::Options,
        _ => HttpMethod::Get,
    }
}

fn method_to_str(m: &HttpMethod) -> &'static str {
    match m {
        HttpMethod::Get => "GET",
        HttpMethod::Post => "POST",
        HttpMethod::Put => "PUT",
        HttpMethod::Patch => "PATCH",
        HttpMethod::Delete => "DELETE",
        HttpMethod::Head => "HEAD",
        HttpMethod::Options => "OPTIONS",
    }
}

fn parse_postman_auth(auth_val: Option<&Value>) -> AuthConfig {
    let Some(auth) = auth_val else {
        return AuthConfig::Inherit;
    };
    let auth_type = auth.get("type").and_then(|v| v.as_str()).unwrap_or("");
    let get_kv = |section: &str, key: &str| -> String {
        auth.get(section)
            .and_then(|v| v.as_array())
            .and_then(|arr| {
                arr.iter()
                    .find(|item| item.get("key").and_then(|k| k.as_str()) == Some(key))
                    .and_then(|item| item.get("value").and_then(|val| val.as_str()))
            })
            .unwrap_or("")
            .to_string()
    };

    match auth_type {
        "noauth" => AuthConfig::None,
        "bearer" => AuthConfig::Bearer {
            token: get_kv("bearer", "token"),
        },
        "basic" => AuthConfig::Basic {
            username: get_kv("basic", "username"),
            password: get_kv("basic", "password"),
        },
        "apikey" => {
            let loc = if get_kv("apikey", "in") == "query" {
                ApiKeyLocation::Query
            } else {
                ApiKeyLocation::Header
            };
            AuthConfig::ApiKey {
                key: get_kv("apikey", "key"),
                value: get_kv("apikey", "value"),
                add_to: loc,
            }
        }
        "oauth2" => AuthConfig::OAuth2 {
            access_token: get_kv("oauth2", "accessToken"),
            token_type: Some("Bearer".to_string()),
        },
        _ => AuthConfig::Inherit,
    }
}

fn auth_to_postman(auth: &AuthConfig) -> Option<Value> {
    match auth {
        AuthConfig::Inherit => None,
        AuthConfig::None => Some(serde_json::json!({ "type": "noauth" })),
        AuthConfig::Bearer { token } => Some(serde_json::json!({
            "type": "bearer",
            "bearer": [{ "key": "token", "value": token, "type": "string" }]
        })),
        AuthConfig::Basic { username, password } => Some(serde_json::json!({
            "type": "basic",
            "basic": [
                { "key": "username", "value": username, "type": "string" },
                { "key": "password", "value": password, "type": "string" }
            ]
        })),
        AuthConfig::ApiKey { key, value, add_to } => Some(serde_json::json!({
            "type": "apikey",
            "apikey": [
                { "key": "key", "value": key, "type": "string" },
                { "key": "value", "value": value, "type": "string" },
                { "key": "in", "value": if *add_to == ApiKeyLocation::Query { "query" } else { "header" }, "type": "string" }
            ]
        })),
        AuthConfig::OAuth2 { access_token, .. } => Some(serde_json::json!({
            "type": "oauth2",
            "oauth2": [{ "key": "accessToken", "value": access_token, "type": "string" }]
        })),
    }
}

pub fn postman_request_to_spec(id: &str, name: &str, req_val: &Value) -> HttpRequestSpec {
    if let Some(raw_url) = req_val.as_str() {
        return HttpRequestSpec {
            id: id.to_string(),
            name: name.to_string(),
            method: HttpMethod::Get,
            url: raw_url.to_string(),
            ..Default::default()
        };
    }

    let method = req_val
        .get("method")
        .and_then(|v| v.as_str())
        .map(parse_method)
        .unwrap_or(HttpMethod::Get);

    let mut url_str = String::new();
    let mut query_params = Vec::new();
    let mut path_params = Vec::new();

    if let Some(u) = req_val.get("url") {
        if let Some(s) = u.as_str() {
            url_str = s.to_string();
        } else {
            let raw = u.get("raw").and_then(|v| v.as_str()).unwrap_or("");
            // Strip query string from raw if query array is provided, to avoid duplicating query params
            url_str = raw.split('?').next().unwrap_or(raw).to_string();
            if let Some(q_arr) = u.get("query").and_then(|v| v.as_array()) {
                for q in q_arr {
                    query_params.push(KeyValueItem {
                        key: q.get("key").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                        value: q.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                        enabled: !q.get("disabled").and_then(|v| v.as_bool()).unwrap_or(false),
                        description: q.get("description").and_then(|v| v.as_str()).map(String::from),
                        item_type: None,
                    });
                }
            }
            if let Some(v_arr) = u.get("variable").and_then(|v| v.as_array()) {
                for var in v_arr {
                    path_params.push(KeyValueItem {
                        key: var.get("key").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                        value: var.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                        enabled: true,
                        description: var.get("description").and_then(|v| v.as_str()).map(String::from),
                        item_type: None,
                    });
                }
            }
        }
    }

    let mut headers = Vec::new();
    if let Some(h_arr) = req_val.get("header").and_then(|v| v.as_array()) {
        for h in h_arr {
            headers.push(KeyValueItem {
                key: h.get("key").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                value: h.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                enabled: !h.get("disabled").and_then(|v| v.as_bool()).unwrap_or(false),
                description: h.get("description").and_then(|v| v.as_str()).map(String::from),
                item_type: None,
            });
        }
    }

    let body = if let Some(b) = req_val.get("body") {
        let mode = b.get("mode").and_then(|v| v.as_str()).unwrap_or("none");
        match mode {
            "raw" => {
                let raw = b.get("raw").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let lang = b
                    .get("options")
                    .and_then(|o| o.get("raw"))
                    .and_then(|r| r.get("language"))
                    .and_then(|l| l.as_str())
                    .unwrap_or("json")
                    .to_string();
                RequestBodyConfig::Raw { raw, language: lang }
            }
            "urlencoded" => {
                let items = b
                    .get("urlencoded")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .map(|i| KeyValueItem {
                                key: i.get("key").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                                value: i.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                                enabled: !i.get("disabled").and_then(|v| v.as_bool()).unwrap_or(false),
                                description: None,
                                item_type: None,
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                RequestBodyConfig::UrlEncoded { items }
            }
            "formdata" => {
                let items = b
                    .get("formdata")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .map(|i| {
                                let item_type = i.get("type").and_then(|v| v.as_str()).map(String::from);
                                let value = if item_type.as_deref() == Some("file") {
                                    i.get("src")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("")
                                        .to_string()
                                } else {
                                    i.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string()
                                };
                                KeyValueItem {
                                    key: i.get("key").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                                    value,
                                    enabled: !i.get("disabled").and_then(|v| v.as_bool()).unwrap_or(false),
                                    description: None,
                                    item_type,
                                }
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                RequestBodyConfig::FormData { items }
            }
            "file" => {
                let file_path = b
                    .get("file")
                    .and_then(|f| f.get("src"))
                    .and_then(|s| s.as_str())
                    .unwrap_or("")
                    .to_string();
                RequestBodyConfig::Binary { file_path }
            }
            _ => RequestBodyConfig::None,
        }
    } else {
        RequestBodyConfig::None
    };

    let auth = parse_postman_auth(req_val.get("auth"));

    HttpRequestSpec {
        id: id.to_string(),
        name: name.to_string(),
        method,
        url: url_str,
        query_params,
        path_params,
        headers,
        body,
        auth,
        settings: RequestSettings::default(),
    }
}

pub fn spec_to_postman_request(spec: &HttpRequestSpec) -> Value {
    let query: Vec<Value> = spec
        .query_params
        .iter()
        .map(|q| {
            serde_json::json!({
                "key": q.key,
                "value": q.value,
                "disabled": !q.enabled,
            })
        })
        .collect();

    let variables: Vec<Value> = spec
        .path_params
        .iter()
        .map(|p| {
            serde_json::json!({
                "key": p.key,
                "value": p.value,
            })
        })
        .collect();

    let raw_url = if query.is_empty() {
        spec.url.clone()
    } else {
        let qs: Vec<String> = spec
            .query_params
            .iter()
            .filter(|q| q.enabled)
            .map(|q| format!("{}={}", q.key, q.value))
            .collect();
        if qs.is_empty() {
            spec.url.clone()
        } else {
            format!("{}?{}", spec.url, qs.join("&"))
        }
    };

    let headers: Vec<Value> = spec
        .headers
        .iter()
        .map(|h| {
            serde_json::json!({
                "key": h.key,
                "value": h.value,
                "disabled": !h.enabled,
            })
        })
        .collect();

    let body = match &spec.body {
        RequestBodyConfig::None => Value::Null,
        RequestBodyConfig::Raw { raw, language } => serde_json::json!({
            "mode": "raw",
            "raw": raw,
            "options": { "raw": { "language": language } }
        }),
        RequestBodyConfig::UrlEncoded { items } => serde_json::json!({
            "mode": "urlencoded",
            "urlencoded": items.iter().map(|i| serde_json::json!({
                "key": i.key,
                "value": i.value,
                "disabled": !i.enabled,
                "type": "text"
            })).collect::<Vec<_>>()
        }),
        RequestBodyConfig::FormData { items } => serde_json::json!({
            "mode": "formdata",
            "formdata": items.iter().map(|i| {
                if i.item_type.as_deref() == Some("file") {
                    serde_json::json!({
                        "key": i.key,
                        "src": i.value,
                        "disabled": !i.enabled,
                        "type": "file"
                    })
                } else {
                    serde_json::json!({
                        "key": i.key,
                        "value": i.value,
                        "disabled": !i.enabled,
                        "type": "text"
                    })
                }
            }).collect::<Vec<_>>()
        }),
        RequestBodyConfig::Binary { file_path } => serde_json::json!({
            "mode": "file",
            "file": { "src": file_path }
        }),
    };

    let mut obj = serde_json::json!({
        "method": method_to_str(&spec.method),
        "header": headers,
        "url": {
            "raw": raw_url,
            "query": query,
            "variable": variables
        }
    });

    if !body.is_null() {
        obj["body"] = body;
    }
    if let Some(auth_val) = auth_to_postman(&spec.auth) {
        obj["auth"] = auth_val;
    }
    obj
}

pub fn postman_response_to_saved_example(resp: &PostmanResponse) -> SavedExample {
    let id = resp.id.clone().unwrap_or_else(new_uuid);
    let original_request = resp
        .original_request
        .as_ref()
        .map(|req| postman_request_to_spec(&id, &resp.name, req))
        .unwrap_or_default();

    let headers: Vec<KeyValueItem> = resp
        .header
        .iter()
        .map(|h| KeyValueItem {
            key: h.key.clone(),
            value: h.value.clone(),
            enabled: !h.disabled.unwrap_or(false),
            description: h.description.clone(),
            item_type: None,
        })
        .collect();

    let body = resp.body.clone().unwrap_or_default();
    let total_ms = resp
        .response_time
        .as_ref()
        .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
        .unwrap_or(0);

    SavedExample {
        id,
        name: resp.name.clone(),
        original_request,
        response: HttpResponseData {
            status_code: resp.code.unwrap_or(200),
            status_text: resp.status.clone().unwrap_or_else(|| "OK".to_string()),
            headers,
            cookies: vec![],
            size_bytes: body.len(),
            body,
            timing: ResponseTiming {
                total_ms,
                ttfb_ms: None,
            },
            timestamp_utc: String::new(),
        },
        preview_language: resp
            ._postman_previewlanguage
            .clone()
            .unwrap_or_else(|| "json".to_string()),
        created_at_utc: String::new(),
    }
}

pub fn saved_example_to_postman_response(ex: &SavedExample) -> PostmanResponse {
    PostmanResponse {
        id: Some(ex.id.clone()),
        name: ex.name.clone(),
        original_request: Some(spec_to_postman_request(&ex.original_request)),
        status: Some(ex.response.status_text.clone()),
        code: Some(ex.response.status_code),
        _postman_previewlanguage: Some(ex.preview_language.clone()),
        header: ex
            .response
            .headers
            .iter()
            .map(|h| PostmanHeader {
                key: h.key.clone(),
                value: h.value.clone(),
                disabled: if h.enabled { None } else { Some(true) },
                description: h.description.clone(),
                header_type: None,
            })
            .collect(),
        cookie: vec![],
        body: Some(ex.response.body.clone()),
        response_time: Some(Value::from(ex.response.timing.total_ms)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn postman_v21_round_trip_preserves_examples_and_events() {
        let sample = r#"{
          "info": {
            "_postman_id": "col-123",
            "name": "Payment API",
            "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
          },
          "item": [
            {
              "name": "Orders",
              "item": [
                {
                  "name": "Create Order",
                  "event": [{ "listen": "test", "script": { "exec": ["pm.test('ok', () => {});"] } }],
                  "request": {
                    "method": "POST",
                    "header": [{ "key": "Content-Type", "value": "application/json" }],
                    "body": { "mode": "raw", "raw": "{\"amount\":150000}", "options": { "raw": { "language": "json" } } },
                    "url": { "raw": "{{base_url}}/v1/orders?dry_run=false", "query": [{ "key": "dry_run", "value": "false" }] }
                  },
                  "response": [
                    {
                      "name": "201 Created",
                      "originalRequest": {
                        "method": "POST",
                        "header": [],
                        "body": { "mode": "raw", "raw": "{\"amount\":150000}" },
                        "url": { "raw": "{{base_url}}/v1/orders" }
                      },
                      "status": "Created",
                      "code": 201,
                      "_postman_previewlanguage": "json",
                      "header": [{ "key": "Content-Type", "value": "application/json" }],
                      "body": "{\"id\":\"ord_1\",\"status\":\"CREATED\"}",
                      "responseTime": 48
                    }
                  ]
                }
              ]
            }
          ]
        }"#;

        let col = parse_postman_collection(sample).expect("parse postman v2.1");
        assert_eq!(col.info.name, "Payment API");
        let folder = &col.item[0];
        let req_item = &folder.item.as_ref().unwrap()[0];
        assert_eq!(req_item.event.len(), 1);
        assert_eq!(req_item.response.len(), 1);

        let ex = postman_response_to_saved_example(&req_item.response[0]);
        assert_eq!(ex.response.status_code, 201);
        assert_eq!(ex.response.timing.total_ms, 48);

        let exported = serialize_postman_collection(&col).expect("serialize");
        let reparsed = parse_postman_collection(&exported).expect("reparse");
        assert_eq!(reparsed.item[0].item.as_ref().unwrap()[0].event.len(), 1);
    }

    #[test]
    fn postman_environment_masks_secrets_on_export() {
        let env = EnvironmentSpec {
            id: "env-1".to_string(),
            name: "Staging".to_string(),
            values: vec![
                EnvironmentVariable {
                    key: "base_url".to_string(),
                    value: "https://stg.api.local".to_string(),
                    var_type: "default".to_string(),
                    enabled: true,
                },
                EnvironmentVariable {
                    key: "api_secret".to_string(),
                    value: "super-secret-value".to_string(),
                    var_type: "secret".to_string(),
                    enabled: true,
                },
            ],
        };
        let json = serialize_postman_environment(&env, true).expect("serialize env");
        assert!(!json.contains("super-secret-value"));
        let parsed = parse_postman_environment(&json).expect("parse env");
        assert_eq!(parsed.values[0].value, "https://stg.api.local");
        assert_eq!(parsed.values[1].value, "");
    }

    #[test]
    fn postman_handles_explicit_null_arrays() {
        let json = r#"{
          "info": { "name": "NullArrays", "schema": null },
          "variable": null,
          "event": null,
          "item": [
            {
              "name": "Endpoint",
              "event": null,
              "request": { "method": "GET", "url": "https://api.example.com" },
              "response": [
                {
                  "name": "200 OK",
                  "code": 200,
                  "header": null,
                  "cookie": null,
                  "body": "{}"
                }
              ]
            }
          ]
        }"#;
        let col = parse_postman_collection(json).expect("parse with nulls");
        assert_eq!(col.item.len(), 1);
        assert!(col.item[0].response[0].header.is_empty());
        assert!(col.item[0].response[0].cookie.is_empty());
    }
}
