use crate::models::HttpResponseData;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ExtractorSource {
    JsonBody,
    Header,
    Cookie,
    StatusCode,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VariableExtractorRule {
    pub id: String,
    pub enabled: bool,
    pub source: ExtractorSource,
    /// e.g. `$.data.access_token` or `$.items[0].id` for JsonBody, or header/cookie name
    pub expression: String,
    pub target_variable: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractedVariable {
    pub variable: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AssertionOperator {
    StatusEquals,
    JsonPathExists,
    JsonPathEquals,
    HeaderExists,
    ResponseTimeLt,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VisualAssertionRule {
    pub id: String,
    pub enabled: bool,
    pub operator: AssertionOperator,
    pub target: String,
    pub expected: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssertionResult {
    pub id: String,
    pub label: String,
    pub passed: bool,
    pub actual: String,
    pub expected: String,
}

/// Evaluates simple JSONPath expressions like `$.data.token` or `$.items[0].id`.
pub fn resolve_json_path<'a>(root: &'a serde_json::Value, path: &str) -> Option<&'a serde_json::Value> {
    let trimmed = path.trim();
    let stripped = trimmed
        .strip_prefix("$.")
        .or_else(|| trimmed.strip_prefix('$'))
        .unwrap_or(trimmed);

    if stripped.is_empty() {
        return Some(root);
    }

    let mut current = root;
    for segment in stripped.split('.') {
        if segment.is_empty() {
            continue;
        }
        if let Some(bracket_idx) = segment.find('[') {
            let key_part = &segment[..bracket_idx];
            if !key_part.is_empty() {
                current = current.get(key_part)?;
            }
            let mut rest = &segment[bracket_idx..];
            while let Some(start) = rest.find('[') {
                let end = rest.find(']')?;
                let idx_str = &rest[start + 1..end];
                let idx: usize = idx_str.parse().ok()?;
                current = current.get(idx)?;
                rest = &rest[end + 1..];
            }
        } else {
            current = current.get(segment)?;
        }
    }
    Some(current)
}

fn json_value_to_string(v: &serde_json::Value) -> String {
    match v {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Number(n) => n.to_string(),
        serde_json::Value::Bool(b) => b.to_string(),
        serde_json::Value::Null => "null".to_string(),
        other => other.to_string(),
    }
}

pub fn run_extractors(
    rules: &[VariableExtractorRule],
    response: &HttpResponseData,
) -> Vec<ExtractedVariable> {
    let parsed_json: Option<serde_json::Value> = serde_json::from_str(&response.body).ok();
    let mut out = Vec::new();

    for rule in rules.iter().filter(|r| r.enabled && !r.target_variable.trim().is_empty()) {
        let val = match rule.source {
            ExtractorSource::JsonBody => parsed_json
                .as_ref()
                .and_then(|json| resolve_json_path(json, &rule.expression))
                .map(json_value_to_string),
            ExtractorSource::Header => response
                .headers
                .iter()
                .find(|h| h.key.eq_ignore_ascii_case(rule.expression.trim()))
                .map(|h| h.value.clone()),
            ExtractorSource::Cookie => response
                .cookies
                .iter()
                .find(|c| c.key.eq_ignore_ascii_case(rule.expression.trim()))
                .map(|c| c.value.clone()),
            ExtractorSource::StatusCode => Some(response.status_code.to_string()),
        };
        if let Some(value) = val {
            out.push(ExtractedVariable {
                variable: rule.target_variable.trim().to_string(),
                value,
            });
        }
    }
    out
}

pub fn run_assertions(
    rules: &[VisualAssertionRule],
    response: &HttpResponseData,
) -> Vec<AssertionResult> {
    let parsed_json: Option<serde_json::Value> = serde_json::from_str(&response.body).ok();
    let mut results = Vec::new();

    for rule in rules.iter().filter(|r| r.enabled) {
        match rule.operator {
            AssertionOperator::StatusEquals => {
                let actual = response.status_code.to_string();
                let passed = actual == rule.expected.trim();
                results.push(AssertionResult {
                    id: rule.id.clone(),
                    label: format!("Status Code == {}", rule.expected.trim()),
                    passed,
                    actual,
                    expected: rule.expected.clone(),
                });
            }
            AssertionOperator::JsonPathExists => {
                let found = parsed_json
                    .as_ref()
                    .and_then(|j| resolve_json_path(j, &rule.target));
                results.push(AssertionResult {
                    id: rule.id.clone(),
                    label: format!("JSON {} exists", rule.target),
                    passed: found.is_some(),
                    actual: found.map(json_value_to_string).unwrap_or_else(|| "<missing>".to_string()),
                    expected: "exists".to_string(),
                });
            }
            AssertionOperator::JsonPathEquals => {
                let actual = parsed_json
                    .as_ref()
                    .and_then(|j| resolve_json_path(j, &rule.target))
                    .map(json_value_to_string)
                    .unwrap_or_else(|| "<missing>".to_string());
                let passed = actual == rule.expected;
                results.push(AssertionResult {
                    id: rule.id.clone(),
                    label: format!("JSON {} == {}", rule.target, rule.expected),
                    passed,
                    actual,
                    expected: rule.expected.clone(),
                });
            }
            AssertionOperator::HeaderExists => {
                let found = response
                    .headers
                    .iter()
                    .find(|h| h.key.eq_ignore_ascii_case(rule.target.trim()));
                results.push(AssertionResult {
                    id: rule.id.clone(),
                    label: format!("Header {} exists", rule.target),
                    passed: found.is_some(),
                    actual: found.map(|h| h.value.clone()).unwrap_or_else(|| "<missing>".to_string()),
                    expected: "exists".to_string(),
                });
            }
            AssertionOperator::ResponseTimeLt => {
                let max_ms: u64 = rule.expected.trim().parse().unwrap_or(0);
                let actual_ms = response.timing.total_ms;
                results.push(AssertionResult {
                    id: rule.id.clone(),
                    label: format!("Response Time < {} ms", max_ms),
                    passed: actual_ms < max_ms,
                    actual: format!("{actual_ms} ms"),
                    expected: format!("< {max_ms} ms"),
                });
            }
        }
    }
    results
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RequestAutomationConfig {
    #[serde(default)]
    pub extractors: Vec<VariableExtractorRule>,
    #[serde(default)]
    pub assertions: Vec<VisualAssertionRule>,
}

pub type AutomationMap = HashMap<String, RequestAutomationConfig>;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{KeyValueItem, ResponseTiming};

    fn sample_response() -> HttpResponseData {
        HttpResponseData {
            status_code: 200,
            status_text: "OK".to_string(),
            headers: vec![KeyValueItem {
                key: "X-Request-Id".to_string(),
                value: "req-999".to_string(),
                enabled: true,
                ..Default::default()
            }],
            cookies: vec![],
            body: r#"{"status":"SUCCESS","data":{"access_token":"tok_123","items":[{"id":7}]}}"#
                .to_string(),
            size_bytes: 72,
            timing: ResponseTiming {
                total_ms: 85,
                ttfb_ms: Some(40),
            },
            timestamp_utc: "2026-11-29T16:00:00Z".to_string(),
        }
    }

    #[test]
    fn extracts_json_and_headers() {
        let resp = sample_response();
        let rules = vec![
            VariableExtractorRule {
                id: "1".to_string(),
                enabled: true,
                source: ExtractorSource::JsonBody,
                expression: "$.data.access_token".to_string(),
                target_variable: "auth_token".to_string(),
            },
            VariableExtractorRule {
                id: "2".to_string(),
                enabled: true,
                source: ExtractorSource::JsonBody,
                expression: "$.data.items[0].id".to_string(),
                target_variable: "first_item_id".to_string(),
            },
            VariableExtractorRule {
                id: "3".to_string(),
                enabled: true,
                source: ExtractorSource::Header,
                expression: "x-request-id".to_string(),
                target_variable: "req_id".to_string(),
            },
        ];

        let extracted = run_extractors(&rules, &resp);
        assert_eq!(extracted.len(), 3);
        assert_eq!(extracted[0].value, "tok_123");
        assert_eq!(extracted[1].value, "7");
        assert_eq!(extracted[2].value, "req-999");
    }

    #[test]
    fn evaluates_visual_assertions() {
        let resp = sample_response();
        let rules = vec![
            VisualAssertionRule {
                id: "a1".to_string(),
                enabled: true,
                operator: AssertionOperator::StatusEquals,
                target: String::new(),
                expected: "200".to_string(),
            },
            VisualAssertionRule {
                id: "a2".to_string(),
                enabled: true,
                operator: AssertionOperator::JsonPathEquals,
                target: "$.status".to_string(),
                expected: "SUCCESS".to_string(),
            },
            VisualAssertionRule {
                id: "a3".to_string(),
                enabled: true,
                operator: AssertionOperator::ResponseTimeLt,
                target: String::new(),
                expected: "200".to_string(),
            },
        ];
        let res = run_assertions(&rules, &resp);
        assert_eq!(res.len(), 3);
        assert!(res.iter().all(|r| r.passed));
    }
}
