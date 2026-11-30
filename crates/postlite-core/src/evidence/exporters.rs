use crate::automation::AssertionResult;
use crate::codec::curl::to_curl;
use crate::error::Result;
use crate::evidence::analyzer::{
    analyze_json_body, analyze_kv_list, analyze_request_body, analyze_xml_body, DataDictionaryRow,
};
use crate::evidence::masker::{mask_json_value, mask_kv_items, MaskingConfig};
use crate::http::{build_resolved_url, interpolate_variables};
use crate::models::{
    HttpMethod, HttpRequestSpec, HttpResponseData, KeyValueItem, RequestBodyConfig, VariableMap,
};
use crate::storage::workspace::FieldDescriptionsMap;
use chrono::Utc;
use docx_rs::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceScenarioInput {
    pub scenario_name: String,
    pub request: HttpRequestSpec,
    pub response: HttpResponseData,
    #[serde(default)]
    pub assertions: Vec<AssertionResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceMetadata {
    #[serde(default)]
    pub test_case_id: Option<String>,
    #[serde(default)]
    pub tester_name: Option<String>,
    #[serde(default)]
    pub environment_name: Option<String>,
    #[serde(default)]
    pub verdict: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceBuildOptions {
    #[serde(default)]
    pub metadata: Option<EvidenceMetadata>,
    #[serde(default)]
    pub masking: MaskingConfig,
    #[serde(default = "default_truncate")]
    pub smart_truncate_items: usize,
    #[serde(default = "default_true")]
    pub include_headers: bool,
    #[serde(default = "default_true")]
    pub include_curl: bool,
    #[serde(default)]
    pub resolved_variables: VariableMap,
}

fn default_truncate() -> usize {
    3
}
fn default_true() -> bool {
    true
}

impl Default for EvidenceBuildOptions {
    fn default() -> Self {
        Self {
            metadata: None,
            masking: MaskingConfig::default(),
            smart_truncate_items: 3,
            include_headers: true,
            include_curl: true,
            resolved_variables: VariableMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceScenario {
    pub scenario_name: String,
    pub method: String,
    pub url: String,
    pub status_code: u16,
    pub status_text: String,
    pub duration_ms: u64,
    pub size_bytes: usize,
    pub timestamp_utc: String,
    pub request_headers: Vec<KeyValueItem>,
    pub response_headers: Vec<KeyValueItem>,
    pub query_params_rows: Vec<DataDictionaryRow>,
    pub path_params_rows: Vec<DataDictionaryRow>,
    pub request_body_rows: Vec<DataDictionaryRow>,
    pub response_body_rows: Vec<DataDictionaryRow>,
    pub pretty_request_body: String,
    pub pretty_response_body: String,
    pub curl_command: String,
    pub assertions: Vec<AssertionResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceDocument {
    pub title: String,
    pub generated_at_utc: String,
    pub metadata: Option<EvidenceMetadata>,
    pub masking_enabled: bool,
    pub scenarios: Vec<EvidenceScenario>,
}

fn method_str(m: &HttpMethod) -> String {
    match m {
        HttpMethod::Get => "GET",
        HttpMethod::Post => "POST",
        HttpMethod::Put => "PUT",
        HttpMethod::Patch => "PATCH",
        HttpMethod::Delete => "DELETE",
        HttpMethod::Head => "HEAD",
        HttpMethod::Options => "OPTIONS",
    }
    .to_string()
}

fn truncate_json_arrays(val: &Value, max_items: usize) -> Value {
    if max_items == 0 {
        return val.clone();
    }
    match val {
        Value::Array(arr) => {
            let mut out: Vec<Value> = arr
                .iter()
                .take(max_items)
                .map(|v| truncate_json_arrays(v, max_items))
                .collect();
            if arr.len() > max_items {
                out.push(Value::String(format!(
                    "... ({} more items truncated for readability)",
                    arr.len() - max_items
                )));
            }
            Value::Array(out)
        }
        Value::Object(map) => {
            let mut new_map = serde_json::Map::new();
            for (k, v) in map {
                new_map.insert(k.clone(), truncate_json_arrays(v, max_items));
            }
            Value::Object(new_map)
        }
        other => other.clone(),
    }
}

fn format_and_mask_body(
    raw: &str,
    mask_cfg: &MaskingConfig,
    truncate_items: usize,
) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }
    if let Ok(parsed) = serde_json::from_str::<Value>(raw) {
        let masked = mask_json_value(&parsed, mask_cfg);
        let truncated = truncate_json_arrays(&masked, truncate_items);
        serde_json::to_string_pretty(&truncated).unwrap_or_else(|_| raw.to_string())
    } else {
        raw.to_string()
    }
}

pub fn build_evidence_document(
    title: &str,
    inputs: &[EvidenceScenarioInput],
    descriptions: &FieldDescriptionsMap,
    options: &EvidenceBuildOptions,
) -> EvidenceDocument {
    let scenarios = inputs
        .iter()
        .map(|input| {
            let req = &input.request;
            let resp = &input.response;
            let vars = &options.resolved_variables;

            let resolved_url = build_resolved_url(req, vars)
                .map(|u| u.to_string())
                .unwrap_or_else(|_| interpolate_variables(&req.url, vars));

            let req_headers = if options.include_headers {
                mask_kv_items(&req.headers, &options.masking)
            } else {
                vec![]
            };
            let resp_headers = if options.include_headers {
                mask_kv_items(&resp.headers, &options.masking)
            } else {
                vec![]
            };

            let query_params_rows = analyze_kv_list(
                &req.query_params,
                "",
                &req.id,
                "query",
                descriptions,
                &options.masking,
            );
            let path_params_rows = analyze_kv_list(
                &req.path_params,
                "",
                &req.id,
                "path",
                descriptions,
                &options.masking,
            );
            let request_body_rows =
                analyze_request_body(&req.body, &req.id, descriptions, &options.masking);

            let response_body_rows = if resp.body.trim_start().starts_with('<') {
                analyze_xml_body(&resp.body, &req.id, "response", descriptions, &options.masking)
            } else {
                analyze_json_body(&resp.body, &req.id, "response", descriptions, &options.masking)
            };

            let pretty_request_body = match &req.body {
                RequestBodyConfig::None => String::new(),
                RequestBodyConfig::Raw { raw, .. } => {
                    let resolved = interpolate_variables(raw, vars);
                    format_and_mask_body(&resolved, &options.masking, options.smart_truncate_items)
                }
                RequestBodyConfig::UrlEncoded { items } | RequestBodyConfig::FormData { items } => {
                    let masked = mask_kv_items(items, &options.masking);
                    serde_json::to_string_pretty(&masked).unwrap_or_default()
                }
                RequestBodyConfig::Binary { file_path } => format!("<Binary file: {file_path}>"),
            };

            let pretty_response_body = format_and_mask_body(
                &resp.body,
                &options.masking,
                options.smart_truncate_items,
            );

            let curl_command = if options.include_curl {
                let mut masked_req = req.clone();
                masked_req.headers = mask_kv_items(&req.headers, &options.masking);
                if options.masking.enabled {
                    masked_req.body = match &req.body {
                        RequestBodyConfig::Raw { raw, language } => {
                            let resolved = interpolate_variables(raw, vars);
                            let masked = if let Ok(parsed) = serde_json::from_str::<Value>(&resolved) {
                                serde_json::to_string(&mask_json_value(&parsed, &options.masking))
                                    .unwrap_or(resolved)
                            } else {
                                resolved
                            };
                            RequestBodyConfig::Raw {
                                raw: masked,
                                language: language.clone(),
                            }
                        }
                        RequestBodyConfig::UrlEncoded { items } => RequestBodyConfig::UrlEncoded {
                            items: mask_kv_items(items, &options.masking),
                        },
                        RequestBodyConfig::FormData { items } => RequestBodyConfig::FormData {
                            items: mask_kv_items(items, &options.masking),
                        },
                        other => other.clone(),
                    };
                }
                to_curl(&masked_req, Some(vars))
            } else {
                String::new()
            };

            EvidenceScenario {
                scenario_name: input.scenario_name.clone(),
                method: method_str(&req.method),
                url: resolved_url,
                status_code: resp.status_code,
                status_text: resp.status_text.clone(),
                duration_ms: resp.timing.total_ms,
                size_bytes: resp.size_bytes,
                timestamp_utc: if resp.timestamp_utc.is_empty() {
                    Utc::now().to_rfc3339()
                } else {
                    resp.timestamp_utc.clone()
                },
                request_headers: req_headers,
                response_headers: resp_headers,
                query_params_rows,
                path_params_rows,
                request_body_rows,
                response_body_rows,
                pretty_request_body,
                pretty_response_body,
                curl_command,
                assertions: input.assertions.clone(),
            }
        })
        .collect();

    EvidenceDocument {
        title: title.to_string(),
        generated_at_utc: Utc::now().to_rfc3339(),
        metadata: options.metadata.clone(),
        masking_enabled: options.masking.enabled,
        scenarios,
    }
}

fn md_escape(s: &str) -> String {
    s.replace('|', "\\|").replace('\n', " ")
}

fn push_md_dictionary(out: &mut String, heading: &str, rows: &[DataDictionaryRow]) {
    if rows.is_empty() {
        return;
    }
    out.push_str(&format!("#### {heading}\n\n"));
    out.push_str("| No | Field Path | Data Type | Format | Info | Sample Value | Description |\n");
    out.push_str("| :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n");
    for r in rows {
        out.push_str(&format!(
            "| {} | `{}` | `{}` | `{}` | {} | `{}` | {} |\n",
            r.index,
            md_escape(&r.field_path),
            md_escape(&r.data_type),
            md_escape(&r.detected_format),
            md_escape(&r.nullable_info),
            md_escape(&r.sample_value),
            md_escape(&r.description),
        ));
    }
    out.push('\n');
}

pub fn export_markdown(doc: &EvidenceDocument) -> String {
    let mut out = String::new();
    out.push_str(&format!("# API Evidence: {}\n\n", doc.title));
    out.push_str(&format!("- **Generated At**: `{}`\n", doc.generated_at_utc));
    if let Some(meta) = &doc.metadata {
        if let Some(tc) = meta.test_case_id.as_deref().filter(|s| !s.is_empty()) {
            out.push_str(&format!("- **Test Case ID**: `{tc}`\n"));
        }
        if let Some(env) = meta.environment_name.as_deref().filter(|s| !s.is_empty()) {
            out.push_str(&format!("- **Environment**: `{env}`\n"));
        }
        if let Some(tester) = meta.tester_name.as_deref().filter(|s| !s.is_empty()) {
            out.push_str(&format!("- **Tester**: {tester}\n"));
        }
        if let Some(verdict) = meta.verdict.as_deref().filter(|s| !s.is_empty()) {
            out.push_str(&format!("- **Verdict**: **{verdict}**\n"));
        }
        if let Some(notes) = meta.notes.as_deref().filter(|s| !s.is_empty()) {
            out.push_str(&format!("- **Notes**: {notes}\n"));
        }
    }
    out.push('\n');

    for (idx, sc) in doc.scenarios.iter().enumerate() {
        out.push_str(&format!("## {}. {}\n\n", idx + 1, sc.scenario_name));
        out.push_str(&format!(
            "- **Endpoint**: `{} {}`\n- **Status**: `{} {}` | **Latency**: `{} ms` | **Size**: `{} B`\n\n",
            sc.method, sc.url, sc.status_code, sc.status_text, sc.duration_ms, sc.size_bytes
        ));

        if !sc.assertions.is_empty() {
            out.push_str("### Assertions\n\n");
            for a in &sc.assertions {
                let badge = if a.passed { "PASS" } else { "FAIL" };
                out.push_str(&format!("- **[{badge}]** {} (actual: `{}`)\n", a.label, a.actual));
            }
            out.push('\n');
        }

        push_md_dictionary(&mut out, "Query Parameters", &sc.query_params_rows);
        push_md_dictionary(&mut out, "Path Parameters", &sc.path_params_rows);
        push_md_dictionary(&mut out, "Request Body Data Dictionary", &sc.request_body_rows);

        if !sc.pretty_request_body.is_empty() {
            out.push_str("#### Request Payload\n\n```json\n");
            out.push_str(&sc.pretty_request_body);
            out.push_str("\n```\n\n");
        }

        push_md_dictionary(&mut out, "Response Body Data Dictionary", &sc.response_body_rows);

        if !sc.pretty_response_body.is_empty() {
            out.push_str("#### Response Payload\n\n```json\n");
            out.push_str(&sc.pretty_response_body);
            out.push_str("\n```\n\n");
        }

        if !sc.curl_command.is_empty() {
            out.push_str("#### cURL\n\n```bash\n");
            out.push_str(&sc.curl_command);
            out.push_str("\n```\n\n");
        }
    }

    out
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn push_html_table(out: &mut String, heading: &str, rows: &[DataDictionaryRow]) {
    if rows.is_empty() {
        return;
    }
    out.push_str(&format!("<h4>{}</h4>\n", html_escape(heading)));
    out.push_str(
        "<table style=\"border-collapse:collapse;width:100%;font-family:Segoe UI,sans-serif;font-size:12px;\">\n<thead>\n<tr style=\"background:#f0f4f8;text-align:left;\">\
         <th style=\"border:1px solid #d0d7de;padding:6px;\">No</th>\
         <th style=\"border:1px solid #d0d7de;padding:6px;\">Field Path</th>\
         <th style=\"border:1px solid #d0d7de;padding:6px;\">Data Type</th>\
         <th style=\"border:1px solid #d0d7de;padding:6px;\">Format</th>\
         <th style=\"border:1px solid #d0d7de;padding:6px;\">Info</th>\
         <th style=\"border:1px solid #d0d7de;padding:6px;\">Sample Value</th>\
         <th style=\"border:1px solid #d0d7de;padding:6px;\">Description</th>\
         </tr>\n</thead>\n<tbody>\n",
    );
    for r in rows {
        out.push_str(&format!(
            "<tr>\
             <td style=\"border:1px solid #d0d7de;padding:6px;\">{}</td>\
             <td style=\"border:1px solid #d0d7de;padding:6px;font-family:Consolas,monospace;\">{}</td>\
             <td style=\"border:1px solid #d0d7de;padding:6px;font-family:Consolas,monospace;\">{}</td>\
             <td style=\"border:1px solid #d0d7de;padding:6px;\">{}</td>\
             <td style=\"border:1px solid #d0d7de;padding:6px;\">{}</td>\
             <td style=\"border:1px solid #d0d7de;padding:6px;font-family:Consolas,monospace;\">{}</td>\
             <td style=\"border:1px solid #d0d7de;padding:6px;\">{}</td>\
             </tr>\n",
            r.index,
            html_escape(&r.field_path),
            html_escape(&r.data_type),
            html_escape(&r.detected_format),
            html_escape(&r.nullable_info),
            html_escape(&r.sample_value),
            html_escape(&r.description),
        ));
    }
    out.push_str("</tbody>\n</table>\n");
}

pub fn export_rich_html(doc: &EvidenceDocument) -> String {
    let mut out = String::new();
    out.push_str(&format!("<h2>API Evidence: {}</h2>\n", html_escape(&doc.title)));
    for (idx, sc) in doc.scenarios.iter().enumerate() {
        out.push_str(&format!(
            "<h3>{}. {}</h3>\n<p><strong>Endpoint:</strong> <code>{} {}</code> | <strong>Status:</strong> <code>{} {}</code> | <strong>Latency:</strong> {} ms</p>\n",
            idx + 1,
            html_escape(&sc.scenario_name),
            html_escape(&sc.method),
            html_escape(&sc.url),
            sc.status_code,
            html_escape(&sc.status_text),
            sc.duration_ms
        ));
        push_html_table(&mut out, "Query Parameters", &sc.query_params_rows);
        push_html_table(&mut out, "Path Parameters", &sc.path_params_rows);
        push_html_table(&mut out, "Request Body Data Dictionary", &sc.request_body_rows);
        push_html_table(&mut out, "Response Body Data Dictionary", &sc.response_body_rows);
    }
    out
}

fn docx_dictionary_table(rows: &[DataDictionaryRow]) -> Table {
    let header_cells = ["No", "Field Path", "Type", "Format", "Info", "Sample Value", "Description"]
        .into_iter()
        .map(|label| {
            TableCell::new()
                .shading(Shading::new().fill("EEF2F6"))
                .add_paragraph(
                    Paragraph::new().add_run(Run::new().add_text(label).bold().size(18)),
                )
        })
        .collect();

    let mut table_rows = vec![TableRow::new(header_cells)];
    for r in rows {
        let cells = vec![
            r.index.to_string(),
            r.field_path.clone(),
            r.data_type.clone(),
            r.detected_format.clone(),
            r.nullable_info.clone(),
            r.sample_value.clone(),
            r.description.clone(),
        ]
        .into_iter()
        .map(|val| {
            TableCell::new()
                .add_paragraph(Paragraph::new().add_run(Run::new().add_text(val).size(18)))
        })
        .collect();
        table_rows.push(TableRow::new(cells));
    }
    Table::new(table_rows)
}

fn docx_code_block(docx: Docx, title: &str, content: &str) -> Docx {
    if content.trim().is_empty() {
        return docx;
    }
    let mut d = docx.add_paragraph(
        Paragraph::new().add_run(Run::new().add_text(title).bold().size(20)),
    );
    for line in content.lines() {
        d = d.add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(line)
                    .fonts(RunFonts::new().ascii("Consolas"))
                    .size(18),
            ),
        );
    }
    d
}

pub fn export_docx(doc: &EvidenceDocument, output_path: &Path) -> Result<()> {
    let mut docx = Docx::new()
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("API Evidence: {}", doc.title))
                    .bold()
                    .size(32),
            ),
        )
        .add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("Generated: {}", doc.generated_at_utc))
                    .size(18),
            ),
        );

    if let Some(meta) = &doc.metadata {
        let mut parts = Vec::new();
        if let Some(tc) = meta.test_case_id.as_deref().filter(|s| !s.is_empty()) {
            parts.push(format!("Test Case: {tc}"));
        }
        if let Some(env) = meta.environment_name.as_deref().filter(|s| !s.is_empty()) {
            parts.push(format!("Environment: {env}"));
        }
        if let Some(tester) = meta.tester_name.as_deref().filter(|s| !s.is_empty()) {
            parts.push(format!("Tester: {tester}"));
        }
        if let Some(verdict) = meta.verdict.as_deref().filter(|s| !s.is_empty()) {
            parts.push(format!("Verdict: {verdict}"));
        }
        if !parts.is_empty() {
            docx = docx.add_paragraph(
                Paragraph::new().add_run(Run::new().add_text(parts.join("  |  ")).size(20)),
            );
        }
    }

    for (idx, sc) in doc.scenarios.iter().enumerate() {
        docx = docx
            .add_paragraph(
                Paragraph::new().add_run(
                    Run::new()
                        .add_text(format!("{}. {}", idx + 1, sc.scenario_name))
                        .bold()
                        .size(26),
                ),
            )
            .add_paragraph(
                Paragraph::new().add_run(
                    Run::new()
                        .add_text(format!(
                            "{} {}  |  Status: {} {}  |  Latency: {} ms  |  Size: {} B",
                            sc.method, sc.url, sc.status_code, sc.status_text, sc.duration_ms, sc.size_bytes
                        ))
                        .size(20),
                ),
            );

        if !sc.query_params_rows.is_empty() {
            docx = docx
                .add_paragraph(
                    Paragraph::new().add_run(Run::new().add_text("Query Parameters").bold().size(20)),
                )
                .add_table(docx_dictionary_table(&sc.query_params_rows));
        }

        if !sc.request_body_rows.is_empty() {
            docx = docx
                .add_paragraph(
                    Paragraph::new().add_run(
                        Run::new()
                            .add_text("Request Body Data Dictionary")
                            .bold()
                            .size(20),
                    ),
                )
                .add_table(docx_dictionary_table(&sc.request_body_rows));
        }

        docx = docx_code_block(docx, "Request Payload", &sc.pretty_request_body);

        if !sc.response_body_rows.is_empty() {
            docx = docx
                .add_paragraph(
                    Paragraph::new().add_run(
                        Run::new()
                            .add_text("Response Body Data Dictionary")
                            .bold()
                            .size(20),
                    ),
                )
                .add_table(docx_dictionary_table(&sc.response_body_rows));
        }

        docx = docx_code_block(docx, "Response Payload", &sc.pretty_response_body);
        docx = docx_code_block(docx, "cURL", &sc.curl_command);
    }

    let file = std::fs::File::create(output_path)?;
    docx.build()
        .pack(file)
        .map_err(|e| crate::error::PostLiteError::Validation(format!("DOCX build error: {e:?}")))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::ResponseTiming;
    use tempfile::tempdir;

    #[test]
    fn builds_and_exports_markdown_html_and_docx() {
        let req = HttpRequestSpec {
            id: "req-100".to_string(),
            name: "Create Payment".to_string(),
            method: HttpMethod::Post,
            url: "https://api.example.com/v1/payments".to_string(),
            headers: vec![KeyValueItem {
                key: "Authorization".to_string(),
                value: "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc99".to_string(),
                enabled: true,
                ..Default::default()
            }],
            body: RequestBodyConfig::Raw {
                raw: r#"{"amount":250000,"password":"secret123"}"#.to_string(),
                language: "json".to_string(),
            },
            ..Default::default()
        };

        let resp = HttpResponseData {
            status_code: 201,
            status_text: "Created".to_string(),
            headers: vec![],
            cookies: vec![],
            body: r#"{"id":"550e8400-e29b-41d4-a716-446655440000","status":"SUCCESS"}"#.to_string(),
            size_bytes: 64,
            timing: ResponseTiming {
                total_ms: 95,
                ttfb_ms: Some(45),
            },
            timestamp_utc: "2026-11-29T16:00:00Z".to_string(),
        };

        let doc = build_evidence_document(
            "Create Payment",
            &[EvidenceScenarioInput {
                scenario_name: "201 Created - Happy Path".to_string(),
                request: req,
                response: resp,
                assertions: vec![],
            }],
            &FieldDescriptionsMap::new(),
            &EvidenceBuildOptions::default(),
        );

        let md = export_markdown(&doc);
        assert!(md.contains("Response Body Data Dictionary"));
        assert!(md.contains("***REDACTED***"));
        assert!(!md.contains("secret123"));

        let html = export_rich_html(&doc);
        assert!(html.contains("<table"));
        assert!(html.contains("550e8400"));

        let dir = tempdir().unwrap();
        let docx_path = dir.path().join("evidence.docx");
        export_docx(&doc, &docx_path).expect("export docx");
        assert!(docx_path.exists());
        let bytes = std::fs::read(&docx_path).unwrap();
        assert!(bytes.starts_with(b"PK")); // Valid OOXML ZIP header
    }
}
