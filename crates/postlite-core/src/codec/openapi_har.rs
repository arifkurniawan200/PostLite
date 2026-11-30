use crate::codec::postman::{
    PostmanCollection, PostmanHeader, PostmanInfo, PostmanItem, PostmanResponse, PostmanVariable,
    POSTMAN_V21_SCHEMA,
};
use crate::error::{PostLiteError, Result};
use serde_json::Value;
use std::collections::BTreeMap;
use uuid::Uuid;

fn parse_json_or_yaml(input: &str) -> Result<Value> {
    let trimmed = input.trim();
    if trimmed.starts_with('{') || trimmed.starts_with('[') {
        Ok(serde_json::from_str(trimmed)?)
    } else {
        serde_yml::from_str(trimmed)
            .map_err(|e| PostLiteError::Validation(format!("Invalid YAML/JSON: {e}")))
    }
}

fn sample_from_schema(root: &Value, schema: &Value, depth: usize) -> Value {
    if depth > 4 {
        return Value::Null;
    }
    if let Some(ex) = schema.get("example") {
        return ex.clone();
    }
    if let Some(ref_path) = schema.get("$ref").and_then(|v| v.as_str()) {
        if let Some(name) = ref_path.strip_prefix("#/components/schemas/").or_else(|| ref_path.strip_prefix("#/definitions/")) {
            let target = root
                .get("components")
                .and_then(|c| c.get("schemas"))
                .and_then(|s| s.get(name))
                .or_else(|| root.get("definitions").and_then(|d| d.get(name)));
            if let Some(t) = target {
                return sample_from_schema(root, t, depth + 1);
            }
        }
        return Value::Object(serde_json::Map::new());
    }

    let t = schema.get("type").and_then(|v| v.as_str()).unwrap_or("object");
    match t {
        "string" => {
            let fmt = schema.get("format").and_then(|v| v.as_str()).unwrap_or("");
            match fmt {
                "uuid" => Value::String("550e8400-e29b-41d4-a716-446655440000".to_string()),
                "date-time" => Value::String("2026-11-29T12:00:00Z".to_string()),
                "date" => Value::String("2026-11-29".to_string()),
                "email" => Value::String("dev@example.com".to_string()),
                _ => Value::String("string".to_string()),
            }
        }
        "integer" => Value::Number(0.into()),
        "number" => serde_json::json!(0.0),
        "boolean" => Value::Bool(true),
        "array" => {
            let item = schema
                .get("items")
                .map(|s| sample_from_schema(root, s, depth + 1))
                .unwrap_or(Value::Null);
            Value::Array(vec![item])
        }
        _ => {
            let mut map = serde_json::Map::new();
            if let Some(props) = schema.get("properties").and_then(|v| v.as_object()) {
                for (k, prop) in props {
                    map.insert(k.clone(), sample_from_schema(root, prop, depth + 1));
                }
            }
            Value::Object(map)
        }
    }
}

pub fn import_openapi_to_postman(input: &str) -> Result<PostmanCollection> {
    let root = parse_json_or_yaml(input)?;
    if root.get("openapi").is_none() && root.get("swagger").is_none() {
        return Err(PostLiteError::Validation(
            "Not a valid OpenAPI 3.x or Swagger 2.0 specification".to_string(),
        ));
    }

    let title = root
        .get("info")
        .and_then(|i| i.get("title"))
        .and_then(|t| t.as_str())
        .unwrap_or("Imported OpenAPI")
        .to_string();

    let base_url = root
        .get("servers")
        .and_then(|s| s.as_array())
        .and_then(|arr| arr.first())
        .and_then(|s| s.get("url"))
        .and_then(|u| u.as_str())
        .map(String::from)
        .unwrap_or_else(|| {
            let host = root.get("host").and_then(|v| v.as_str()).unwrap_or("api.example.com");
            let base_path = root.get("basePath").and_then(|v| v.as_str()).unwrap_or("");
            format!("https://{host}{base_path}")
        });

    let mut folders: BTreeMap<String, Vec<PostmanItem>> = BTreeMap::new();
    let http_methods = ["get", "post", "put", "patch", "delete", "head", "options"];

    if let Some(paths) = root.get("paths").and_then(|p| p.as_object()) {
        for (path_key, path_item) in paths {
            let Some(path_obj) = path_item.as_object() else { continue };
            for method in http_methods {
                let Some(op) = path_obj.get(method) else { continue };
                let op_name = op
                    .get("summary")
                    .or_else(|| op.get("operationId"))
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| format!("{} {}", method.to_uppercase(), path_key));

                let tag = op
                    .get("tags")
                    .and_then(|t| t.as_array())
                    .and_then(|a| a.first())
                    .and_then(|v| v.as_str())
                    .unwrap_or("General")
                    .to_string();

                let postman_path = path_key.replace('{', ":").replace('}', "");
                let mut query_arr = Vec::new();
                let mut header_arr = Vec::new();
                let mut path_var_arr = Vec::new();

                if let Some(params) = op.get("parameters").and_then(|p| p.as_array()) {
                    for p in params {
                        let name = p.get("name").and_then(|v| v.as_str()).unwrap_or("");
                        let loc = p.get("in").and_then(|v| v.as_str()).unwrap_or("");
                        let ex_val = p
                            .get("example")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        match loc {
                            "query" => query_arr.push(serde_json::json!({ "key": name, "value": ex_val })),
                            "header" => header_arr.push(serde_json::json!({ "key": name, "value": ex_val })),
                            "path" => path_var_arr.push(serde_json::json!({ "key": name, "value": ex_val })),
                            _ => {}
                        }
                    }
                }

                // Request body (OpenAPI 3)
                let mut body_val = Value::Null;
                if let Some(json_media) = op
                    .get("requestBody")
                    .and_then(|rb| rb.get("content"))
                    .and_then(|c| c.get("application/json"))
                {
                    let sample = json_media
                        .get("example")
                        .cloned()
                        .or_else(|| {
                            json_media
                                .get("schema")
                                .map(|s| sample_from_schema(&root, s, 0))
                        })
                        .unwrap_or_else(|| serde_json::json!({}));
                    body_val = serde_json::json!({
                        "mode": "raw",
                        "raw": serde_json::to_string_pretty(&sample).unwrap_or_default(),
                        "options": { "raw": { "language": "json" } }
                    });
                    header_arr.push(serde_json::json!({
                        "key": "Content-Type",
                        "value": "application/json"
                    }));
                }

                let mut req_obj = serde_json::json!({
                    "method": method.to_uppercase(),
                    "header": header_arr,
                    "url": {
                        "raw": format!("{{{{base_url}}}}{postman_path}"),
                        "query": query_arr,
                        "variable": path_var_arr
                    }
                });
                if !body_val.is_null() {
                    req_obj["body"] = body_val;
                }

                // Saved Example Responses from OpenAPI `responses`
                let mut saved_examples = Vec::new();
                if let Some(responses) = op.get("responses").and_then(|r| r.as_object()) {
                    for (code_str, resp_def) in responses {
                        let code = code_str.parse::<u16>().unwrap_or(200);
                        let resp_desc = resp_def
                            .get("description")
                            .and_then(|v| v.as_str())
                            .unwrap_or("Example");
                        let sample_body = resp_def
                            .get("content")
                            .and_then(|c| c.get("application/json"))
                            .and_then(|m| {
                                m.get("example")
                                    .cloned()
                                    .or_else(|| m.get("schema").map(|s| sample_from_schema(&root, s, 0)))
                            })
                            .or_else(|| {
                                resp_def
                                    .get("schema")
                                    .map(|s| sample_from_schema(&root, s, 0))
                            });
                        if let Some(sb) = sample_body {
                            saved_examples.push(PostmanResponse {
                                id: Some(Uuid::new_v4().to_string()),
                                name: format!("{code_str} - {resp_desc}"),
                                original_request: Some(req_obj.clone()),
                                status: Some(resp_desc.to_string()),
                                code: Some(code),
                                _postman_previewlanguage: Some("json".to_string()),
                                header: vec![PostmanHeader {
                                    key: "Content-Type".to_string(),
                                    value: "application/json".to_string(),
                                    disabled: None,
                                    description: None,
                                    header_type: None,
                                }],
                                cookie: vec![],
                                body: Some(serde_json::to_string_pretty(&sb).unwrap_or_default()),
                                response_time: None,
                            });
                        }
                    }
                }

                folders.entry(tag).or_default().push(PostmanItem {
                    id: Some(Uuid::new_v4().to_string()),
                    name: op_name,
                    description: None,
                    item: None,
                    request: Some(req_obj),
                    response: saved_examples,
                    event: vec![],
                    auth: None,
                });
            }
        }
    }

    let items = folders
        .into_iter()
        .map(|(tag, children)| PostmanItem {
            id: Some(Uuid::new_v4().to_string()),
            name: tag,
            description: None,
            item: Some(children),
            request: None,
            response: vec![],
            event: vec![],
            auth: None,
        })
        .collect();

    Ok(PostmanCollection {
        info: PostmanInfo {
            _postman_id: Uuid::new_v4().to_string(),
            name: title,
            description: None,
            schema: POSTMAN_V21_SCHEMA.to_string(),
        },
        item: items,
        variable: vec![PostmanVariable {
            id: Some(Uuid::new_v4().to_string()),
            key: "base_url".to_string(),
            value: base_url,
            var_type: Some("string".to_string()),
            disabled: None,
        }],
        auth: None,
        event: vec![],
    })
}

pub fn import_har_to_postman(input: &str) -> Result<PostmanCollection> {
    let root: Value = serde_json::from_str(input)?;
    let entries = root
        .get("log")
        .and_then(|l| l.get("entries"))
        .and_then(|e| e.as_array())
        .ok_or_else(|| PostLiteError::Validation("Invalid HAR file: missing log.entries".to_string()))?;

    let mut items = Vec::new();
    for (idx, entry) in entries.iter().enumerate() {
        let Some(req) = entry.get("request") else { continue };
        let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("GET");
        let full_url = req.get("url").and_then(|v| v.as_str()).unwrap_or("");
        if full_url.is_empty() {
            continue;
        }
        let base_url = full_url.split('?').next().unwrap_or(full_url);

        let headers: Vec<Value> = req
            .get("headers")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|h| {
                        let k = h.get("name")?.as_str()?;
                        if k.starts_with(':') {
                            return None;
                        }
                        let v = h.get("value").and_then(|v| v.as_str()).unwrap_or("");
                        Some(serde_json::json!({ "key": k, "value": v }))
                    })
                    .collect()
            })
            .unwrap_or_default();

        let query: Vec<Value> = req
            .get("queryString")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|q| {
                        Some(serde_json::json!({
                            "key": q.get("name")?.as_str()?,
                            "value": q.get("value").and_then(|v| v.as_str()).unwrap_or("")
                        }))
                    })
                    .collect()
            })
            .unwrap_or_default();

        let post_text = req
            .get("postData")
            .and_then(|p| p.get("text"))
            .and_then(|t| t.as_str());

        let mut req_obj = serde_json::json!({
            "method": method.to_uppercase(),
            "header": headers,
            "url": {
                "raw": base_url,
                "query": query
            }
        });
        if let Some(txt) = post_text {
            req_obj["body"] = serde_json::json!({
                "mode": "raw",
                "raw": txt,
                "options": { "raw": { "language": "json" } }
            });
        }

        let mut saved = Vec::new();
        if let Some(resp) = entry.get("response") {
            let status_code = resp.get("status").and_then(|v| v.as_u64()).unwrap_or(200) as u16;
            let status_text = resp.get("statusText").and_then(|v| v.as_str()).unwrap_or("OK");
            let resp_body = resp
                .get("content")
                .and_then(|c| c.get("text"))
                .and_then(|t| t.as_str())
                .unwrap_or("")
                .to_string();
            let resp_headers: Vec<PostmanHeader> = resp
                .get("headers")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|h| {
                            let k = h.get("name")?.as_str()?;
                            if k.starts_with(':') {
                                return None;
                            }
                            Some(PostmanHeader {
                                key: k.to_string(),
                                value: h.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                                disabled: None,
                                description: None,
                                header_type: None,
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            let time_ms = entry.get("time").and_then(|v| v.as_f64()).map(|f| f as u64);

            saved.push(PostmanResponse {
                id: Some(Uuid::new_v4().to_string()),
                name: format!("Captured {status_code} {status_text}"),
                original_request: Some(req_obj.clone()),
                status: Some(status_text.to_string()),
                code: Some(status_code),
                _postman_previewlanguage: Some("json".to_string()),
                header: resp_headers,
                cookie: vec![],
                body: Some(resp_body),
                response_time: time_ms.map(Value::from),
            });
        }

        let short_path = url::Url::parse(full_url)
            .map(|u| u.path().to_string())
            .unwrap_or_else(|_| format!("Request #{}", idx + 1));

        items.push(PostmanItem {
            id: Some(Uuid::new_v4().to_string()),
            name: format!("{method} {short_path}"),
            description: None,
            item: None,
            request: Some(req_obj),
            response: saved,
            event: vec![],
            auth: None,
        });
    }

    Ok(PostmanCollection {
        info: PostmanInfo {
            _postman_id: Uuid::new_v4().to_string(),
            name: "Imported HAR Capture".to_string(),
            description: None,
            schema: POSTMAN_V21_SCHEMA.to_string(),
        },
        item: items,
        variable: vec![],
        auth: None,
        event: vec![],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_openapi_yaml_with_tags_and_examples() {
        let yaml = r#"
openapi: 3.0.3
info:
  title: Artamu Wallet
  version: 1.0.0
servers:
  - url: https://api.artamu.id
paths:
  /v1/wallet/balance:
    get:
      tags: [Wallet]
      summary: Get Balance
      responses:
        "200":
          description: Success
          content:
            application/json:
              schema:
                type: object
                properties:
                  balance:
                    type: integer
"#;
        let col = import_openapi_to_postman(yaml).expect("import openapi yaml");
        assert_eq!(col.info.name, "Artamu Wallet");
        assert_eq!(col.item.len(), 1);
        assert_eq!(col.item[0].name, "Wallet");
        let req_item = &col.item[0].item.as_ref().unwrap()[0];
        assert_eq!(req_item.response.len(), 1);
    }

    #[test]
    fn imports_har_capture_with_saved_example() {
        let har = r#"{
          "log": {
            "entries": [
              {
                "time": 55.2,
                "request": {
                  "method": "POST",
                  "url": "https://api.example.com/v1/login",
                  "headers": [{"name": "Content-Type", "value": "application/json"}],
                  "postData": { "text": "{\"user\":\"dev\"}" }
                },
                "response": {
                  "status": 200,
                  "statusText": "OK",
                  "headers": [{"name": "Content-Type", "value": "application/json"}],
                  "content": { "text": "{\"token\":\"abc\"}" }
                }
              }
            ]
          }
        }"#;
        let col = import_har_to_postman(har).expect("import har");
        assert_eq!(col.item.len(), 1);
        assert_eq!(col.item[0].response.len(), 1);
        assert_eq!(col.item[0].response[0].code, Some(200));
    }
}
