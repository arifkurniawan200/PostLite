use crate::evidence::masker::{classify_key, mask_string_value, MaskingConfig};
use crate::models::{KeyValueItem, RequestBodyConfig};
use crate::storage::workspace::FieldDescriptionsMap;
use quick_xml::events::Event;
use quick_xml::Reader;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeSet, HashMap};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DataDictionaryRow {
    pub index: usize,
    pub field_path: String,
    pub key: String,
    pub parent_path: String,
    pub depth: usize,
    pub data_type: String,
    pub detected_format: String,
    pub nullable_info: String,
    pub sample_value: String,
    pub description: String,
}

fn detect_string_format(s: &str) -> &'static str {
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return "empty";
    }
    let uuid_re = Regex::new(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$").unwrap();
    if uuid_re.is_match(trimmed) {
        return "uuid";
    }
    let iso_dt_re = Regex::new(r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$").unwrap();
    if iso_dt_re.is_match(trimmed) {
        return "iso-datetime";
    }
    let date_re = Regex::new(r"^\d{4}-\d{2}-\d{2}$").unwrap();
    if date_re.is_match(trimmed) {
        return "date";
    }
    let email_re = Regex::new(r"^[^\s@]+@[^\s@]+\.[^\s@]+$").unwrap();
    if email_re.is_match(trimmed) {
        return "email";
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return "url";
    }
    let jwt_re = Regex::new(r"^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$").unwrap();
    if jwt_re.is_match(trimmed) {
        return "jwt";
    }
    let ipv4_re = Regex::new(r"^\d{1,3}(\.\d{1,3}){3}$").unwrap();
    if ipv4_re.is_match(trimmed) {
        return "ipv4";
    }
    if trimmed.chars().all(|c| c.is_ascii_digit()) {
        return "numeric-string";
    }
    "text"
}

fn truncate_sample(s: &str, max_len: usize) -> String {
    if s.chars().count() <= max_len {
        s.to_string()
    } else {
        let taken: String = s.chars().take(max_len).collect();
        format!("{taken}...")
    }
}

fn scalar_type_and_format(v: &Value, key: &str, mask_cfg: &MaskingConfig) -> (String, String, String) {
    let kind = classify_key(key, mask_cfg);
    match v {
        Value::Null => ("null".to_string(), "nullable".to_string(), "null".to_string()),
        Value::Bool(b) => ("boolean".to_string(), "boolean".to_string(), b.to_string()),
        Value::Number(n) => {
            let dt = if n.is_i64() || n.is_u64() {
                "integer"
            } else {
                "float"
            };
            let raw = n.to_string();
            let sample = mask_string_value(&raw, kind);
            (dt.to_string(), "number".to_string(), sample)
        }
        Value::String(s) => {
            let masked = mask_string_value(s, kind);
            let fmt = detect_string_format(s).to_string();
            ("string".to_string(), fmt, format!("\"{}\"", truncate_sample(&masked, 48)))
        }
        Value::Array(arr) => (
            "array".to_string(),
            "array".to_string(),
            format!("[{} items]", arr.len()),
        ),
        Value::Object(_) => ("object".to_string(), "object".to_string(), "{...}".to_string()),
    }
}

struct NodeStats {
    types: BTreeSet<String>,
    formats: BTreeSet<String>,
    sample: Option<String>,
    total_seen: usize,
    null_count: usize,
    array_len_sample: Option<usize>,
    key: String,
    parent_path: String,
    depth: usize,
}

fn collect_json_stats(
    val: &Value,
    field_path: &str,
    key: &str,
    parent_path: &str,
    depth: usize,
    order: &mut Vec<String>,
    stats: &mut HashMap<String, NodeStats>,
    mask_cfg: &MaskingConfig,
) {
    match val {
        Value::Object(map) => {
            if !field_path.is_empty() {
                record_stat(
                    field_path,
                    key,
                    parent_path,
                    depth,
                    "object".to_string(),
                    "object".to_string(),
                    "{...}".to_string(),
                    false,
                    None,
                    order,
                    stats,
                );
            }
            for (k, child) in map {
                let child_path = if field_path.is_empty() {
                    k.clone()
                } else {
                    format!("{field_path}.{k}")
                };
                collect_json_stats(
                    child,
                    &child_path,
                    k,
                    field_path,
                    if field_path.is_empty() { 0 } else { depth + 1 },
                    order,
                    stats,
                    mask_cfg,
                );
            }
        }
        Value::Array(arr) => {
            let item_type = infer_array_element_type(arr);
            record_stat(
                field_path,
                key,
                parent_path,
                depth,
                format!("array<{item_type}>"),
                "array".to_string(),
                format!("[{} items]", arr.len()),
                false,
                Some(arr.len()),
                order,
                stats,
            );
            let elem_path = format!("{field_path}[]");
            for elem in arr {
                match elem {
                    Value::Object(map) => {
                        for (k, child) in map {
                            let child_path = format!("{elem_path}.{k}");
                            collect_json_stats(
                                child,
                                &child_path,
                                k,
                                &elem_path,
                                depth + 1,
                                order,
                                stats,
                                mask_cfg,
                            );
                        }
                    }
                    Value::Array(_) => {
                        collect_json_stats(
                            elem,
                            &elem_path,
                            "[]",
                            field_path,
                            depth + 1,
                            order,
                            stats,
                            mask_cfg,
                        );
                    }
                    scalar => {
                        let (dt, fmt, sample) = scalar_type_and_format(scalar, key, mask_cfg);
                        record_stat(
                            &elem_path,
                            "[]",
                            field_path,
                            depth + 1,
                            dt,
                            fmt,
                            sample,
                            scalar.is_null(),
                            None,
                            order,
                            stats,
                        );
                    }
                }
            }
        }
        scalar => {
            let (dt, fmt, sample) = scalar_type_and_format(scalar, key, mask_cfg);
            record_stat(
                field_path,
                key,
                parent_path,
                depth,
                dt,
                fmt,
                sample,
                scalar.is_null(),
                None,
                order,
                stats,
            );
        }
    }
}

fn infer_array_element_type(arr: &[Value]) -> &'static str {
    let mut has_obj = false;
    let mut has_str = false;
    let mut has_int = false;
    let mut has_float = false;
    let mut has_bool = false;
    for v in arr {
        match v {
            Value::Object(_) => has_obj = true,
            Value::String(_) => has_str = true,
            Value::Number(n) => {
                if n.is_i64() || n.is_u64() {
                    has_int = true;
                } else {
                    has_float = true;
                }
            }
            Value::Bool(_) => has_bool = true,
            _ => {}
        }
    }
    if has_obj {
        "object"
    } else if has_str {
        "string"
    } else if has_float {
        "float"
    } else if has_int {
        "integer"
    } else if has_bool {
        "boolean"
    } else {
        "any"
    }
}

#[allow(clippy::too_many_arguments)]
fn record_stat(
    field_path: &str,
    key: &str,
    parent_path: &str,
    depth: usize,
    dt: String,
    fmt: String,
    sample: String,
    is_null: bool,
    array_len: Option<usize>,
    order: &mut Vec<String>,
    stats: &mut HashMap<String, NodeStats>,
) {
    if !stats.contains_key(field_path) {
        order.push(field_path.to_string());
        stats.insert(
            field_path.to_string(),
            NodeStats {
                types: BTreeSet::new(),
                formats: BTreeSet::new(),
                sample: None,
                total_seen: 0,
                null_count: 0,
                array_len_sample: array_len,
                key: key.to_string(),
                parent_path: parent_path.to_string(),
                depth,
            },
        );
    }
    let entry = stats.get_mut(field_path).unwrap();
    entry.total_seen += 1;
    if is_null {
        entry.null_count += 1;
    }
    entry.types.insert(dt);
    entry.formats.insert(fmt);
    if entry.sample.is_none() && !is_null {
        entry.sample = Some(sample);
    }
}

pub fn analyze_json_body(
    body: &str,
    request_id: &str,
    scope: &str,
    descriptions: &FieldDescriptionsMap,
    mask_cfg: &MaskingConfig,
) -> Vec<DataDictionaryRow> {
    let cleaned = crate::codec::jsonc::strip_jsonc(body);
    let inline_comments = crate::codec::jsonc::extract_jsonc_inline_comments(body);
    let Ok(val) = serde_json::from_str::<Value>(&cleaned) else {
        return Vec::new();
    };

    let mut order = Vec::new();
    let mut stats = HashMap::new();

    match &val {
        Value::Object(_) => {
            collect_json_stats(&val, "", "", "", 0, &mut order, &mut stats, mask_cfg);
        }
        Value::Array(_) => {
            collect_json_stats(&val, "[]", "[]", "", 0, &mut order, &mut stats, mask_cfg);
        }
        _ => {
            collect_json_stats(&val, "$", "$", "", 0, &mut order, &mut stats, mask_cfg);
        }
    }

    order
        .into_iter()
        .enumerate()
        .filter_map(|(idx, path)| {
            let st = stats.remove(&path)?;
            let data_type = st.types.into_iter().collect::<Vec<_>>().join(" | ");
            let detected_format = st
                .formats
                .into_iter()
                .filter(|f| f != "nullable")
                .collect::<Vec<_>>()
                .join(", ");
            let detected_format = if detected_format.is_empty() {
                "nullable".to_string()
            } else {
                detected_format
            };
            let nullable_info = if let Some(len) = st.array_len_sample {
                format!("Size: {len}")
            } else if st.null_count > 0 && st.null_count < st.total_seen {
                format!("Optional ({}/{} null)", st.null_count, st.total_seen)
            } else if st.null_count == st.total_seen {
                "Nullable (all null)".to_string()
            } else if st.total_seen > 1 {
                format!("Required ({}/{})", st.total_seen, st.total_seen)
            } else {
                "Present".to_string()
            };

            let desc_key = format!("{request_id}::{scope}::{path}");
            let description = descriptions
                .get(&desc_key)
                .filter(|s| !s.is_empty())
                .cloned()
                .or_else(|| inline_comments.get(&path).cloned())
                .or_else(|| inline_comments.get(&st.key).cloned())
                .unwrap_or_default();

            Some(DataDictionaryRow {
                index: idx + 1,
                field_path: path,
                key: st.key,
                parent_path: st.parent_path,
                depth: st.depth,
                data_type,
                detected_format,
                nullable_info,
                sample_value: st.sample.unwrap_or_else(|| "null".to_string()),
                description,
            })
        })
        .collect()
}

pub fn analyze_xml_body(
    body: &str,
    request_id: &str,
    scope: &str,
    descriptions: &FieldDescriptionsMap,
    mask_cfg: &MaskingConfig,
) -> Vec<DataDictionaryRow> {
    let mut reader = Reader::from_str(body);
    reader.config_mut().trim_text(true);
    let mut stack: Vec<String> = Vec::new();
    let mut rows = Vec::new();
    let mut seen = BTreeSet::new();

    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                let name = String::from_utf8_lossy(e.name().as_ref()).to_string();
                stack.push(name);
            }
            Ok(Event::Text(e)) => {
                if let Ok(txt) = e.unescape() {
                    let val = txt.trim().to_string();
                    if !val.is_empty() && !stack.is_empty() {
                        let path = stack.join(".");
                        if seen.insert(path.clone()) {
                            let key = stack.last().cloned().unwrap_or_default();
                            let parent_path = if stack.len() > 1 {
                                stack[..stack.len() - 1].join(".")
                            } else {
                                String::new()
                            };
                            let kind = classify_key(&key, mask_cfg);
                            let masked = mask_string_value(&val, kind);
                            let fmt = detect_string_format(&val).to_string();
                            let desc_key = format!("{request_id}::{scope}::{path}");
                            rows.push(DataDictionaryRow {
                                index: rows.len() + 1,
                                field_path: path,
                                key,
                                parent_path,
                                depth: stack.len().saturating_sub(1),
                                data_type: "string".to_string(),
                                detected_format: fmt,
                                nullable_info: "Present".to_string(),
                                sample_value: truncate_sample(&masked, 48),
                                description: descriptions.get(&desc_key).cloned().unwrap_or_default(),
                            });
                        }
                    }
                }
            }
            Ok(Event::End(_)) => {
                stack.pop();
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    rows
}

pub fn analyze_kv_list(
    items: &[KeyValueItem],
    prefix: &str,
    request_id: &str,
    scope: &str,
    descriptions: &FieldDescriptionsMap,
    mask_cfg: &MaskingConfig,
) -> Vec<DataDictionaryRow> {
    items
        .iter()
        .filter(|i| i.enabled && !i.key.trim().is_empty())
        .enumerate()
        .map(|(idx, item)| {
            let path = if prefix.is_empty() {
                item.key.clone()
            } else {
                format!("{prefix}.{}", item.key)
            };
            let kind = classify_key(&item.key, mask_cfg);
            let masked = mask_string_value(&item.value, kind);
            let is_file = item.item_type.as_deref() == Some("file");
            let dt = if is_file { "file" } else { "string" };
            let fmt = if is_file {
                "binary".to_string()
            } else {
                detect_string_format(&item.value).to_string()
            };
            let desc_key = format!("{request_id}::{scope}::{path}");
            let description = descriptions
                .get(&desc_key)
                .cloned()
                .or_else(|| item.description.clone())
                .unwrap_or_default();

            DataDictionaryRow {
                index: idx + 1,
                field_path: path,
                key: item.key.clone(),
                parent_path: prefix.to_string(),
                depth: 0,
                data_type: dt.to_string(),
                detected_format: fmt,
                nullable_info: "Present".to_string(),
                sample_value: truncate_sample(&masked, 48),
                description,
            }
        })
        .collect()
}

pub fn analyze_request_body(
    body: &RequestBodyConfig,
    request_id: &str,
    descriptions: &FieldDescriptionsMap,
    mask_cfg: &MaskingConfig,
) -> Vec<DataDictionaryRow> {
    match body {
        RequestBodyConfig::None => vec![],
        RequestBodyConfig::Raw { raw, language } => {
            if language == "xml" || raw.trim_start().starts_with('<') {
                analyze_xml_body(raw, request_id, "request", descriptions, mask_cfg)
            } else {
                analyze_json_body(raw, request_id, "request", descriptions, mask_cfg)
            }
        }
        RequestBodyConfig::UrlEncoded { items } | RequestBodyConfig::FormData { items } => {
            analyze_kv_list(items, "", request_id, "request", descriptions, mask_cfg)
        }
        RequestBodyConfig::Binary { file_path } => vec![DataDictionaryRow {
            index: 1,
            field_path: "binary_body".to_string(),
            key: "binary_body".to_string(),
            parent_path: String::new(),
            depth: 0,
            data_type: "file".to_string(),
            detected_format: "binary".to_string(),
            nullable_info: "Present".to_string(),
            sample_value: truncate_sample(file_path, 48),
            description: String::new(),
        }],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn analyzes_nested_json_with_smart_array_merging_and_formats() {
        let json = r#"{
          "status": "SUCCESS",
          "data": {
            "transaction_id": "550e8400-e29b-41d4-a716-446655440000",
            "created_at": "2026-11-29T08:15:00Z",
            "amount": 150000,
            "items": [
              { "sku": "PRD-001", "discount": 12.5 },
              { "sku": "PRD-002", "discount": null }
            ]
          }
        }"#;

        let mut descs = FieldDescriptionsMap::new();
        descs.insert(
            "req-1::response::data.transaction_id".to_string(),
            "Unique transaction UUID".to_string(),
        );

        let rows = analyze_json_body(json, "req-1", "response", &descs, &MaskingConfig::default());
        assert!(!rows.is_empty());

        let tx_row = rows.iter().find(|r| r.field_path == "data.transaction_id").unwrap();
        assert_eq!(tx_row.data_type, "string");
        assert_eq!(tx_row.detected_format, "uuid");
        assert_eq!(tx_row.description, "Unique transaction UUID");

        let items_row = rows.iter().find(|r| r.field_path == "data.items").unwrap();
        assert_eq!(items_row.data_type, "array<object>");
        assert_eq!(items_row.nullable_info, "Size: 2");

        // Smart array merging: sku appears once, discount shows float | null with Optional (1/2 null)
        let sku_rows: Vec<_> = rows.iter().filter(|r| r.field_path == "data.items[].sku").collect();
        assert_eq!(sku_rows.len(), 1);
        assert_eq!(sku_rows[0].nullable_info, "Required (2/2)");

        let disc_row = rows.iter().find(|r| r.field_path == "data.items[].discount").unwrap();
        assert_eq!(disc_row.data_type, "float | null");
        assert_eq!(disc_row.nullable_info, "Optional (1/2 null)");
    }

    #[test]
    fn analyzes_xml_payload() {
        let xml = r#"<Order><Id>12345</Id><Customer><Email>a@b.com</Email></Customer></Order>"#;
        let rows = analyze_xml_body(
            xml,
            "req-xml",
            "response",
            &FieldDescriptionsMap::new(),
            &MaskingConfig::default(),
        );
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].field_path, "Order.Id");
        assert_eq!(rows[1].field_path, "Order.Customer.Email");
        assert_eq!(rows[1].detected_format, "email");
    }
}
