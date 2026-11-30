use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum HttpMethod {
    Get,
    Post,
    Put,
    Patch,
    Delete,
    Head,
    Options,
}

impl Default for HttpMethod {
    fn default() -> Self {
        Self::Get
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct KeyValueItem {
    pub key: String,
    pub value: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default, rename = "type")]
    pub item_type: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AuthConfig {
    None,
    Inherit,
    Bearer { token: String },
    Basic { username: String, password: String },
    ApiKey { key: String, value: String, add_to: ApiKeyLocation },
    OAuth2 { access_token: String, token_type: Option<String> },
}

impl Default for AuthConfig {
    fn default() -> Self {
        Self::Inherit
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ApiKeyLocation {
    Header,
    Query,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum RequestBodyConfig {
    None,
    Raw {
        raw: String,
        #[serde(default = "default_json_lang")]
        language: String,
    },
    UrlEncoded {
        items: Vec<KeyValueItem>,
    },
    FormData {
        items: Vec<KeyValueItem>,
    },
    Binary {
        file_path: String,
    },
}

fn default_json_lang() -> String {
    "json".to_string()
}

impl Default for RequestBodyConfig {
    fn default() -> Self {
        Self::None
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RequestSettings {
    #[serde(default)]
    pub ignore_ssl: bool,
    #[serde(default = "default_timeout")]
    pub timeout_ms: u64,
    #[serde(default = "default_true")]
    pub follow_redirects: bool,
    #[serde(default)]
    pub proxy_url: Option<String>,
}

fn default_timeout() -> u64 {
    30_000
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct HttpRequestSpec {
    pub id: String,
    pub name: String,
    pub method: HttpMethod,
    pub url: String,
    #[serde(default)]
    pub query_params: Vec<KeyValueItem>,
    #[serde(default)]
    pub path_params: Vec<KeyValueItem>,
    #[serde(default)]
    pub headers: Vec<KeyValueItem>,
    #[serde(default)]
    pub body: RequestBodyConfig,
    #[serde(default)]
    pub auth: AuthConfig,
    #[serde(default)]
    pub settings: RequestSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ResponseTiming {
    pub total_ms: u64,
    pub ttfb_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct HttpResponseData {
    pub status_code: u16,
    pub status_text: String,
    pub headers: Vec<KeyValueItem>,
    pub cookies: Vec<KeyValueItem>,
    pub body: String,
    pub size_bytes: usize,
    pub timing: ResponseTiming,
    pub timestamp_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SavedExample {
    pub id: String,
    pub name: String,
    pub original_request: HttpRequestSpec,
    pub response: HttpResponseData,
    pub preview_language: String,
    pub created_at_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnvironmentVariable {
    pub key: String,
    pub value: String,
    #[serde(default = "default_var_type")]
    pub var_type: String, // "default" | "secret"
    #[serde(default = "default_true")]
    pub enabled: bool,
}

fn default_var_type() -> String {
    "default".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnvironmentSpec {
    pub id: String,
    pub name: String,
    pub values: Vec<EnvironmentVariable>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryEntry {
    pub id: String,
    pub request_id: Option<String>,
    pub method: String,
    pub url: String,
    pub status_code: u16,
    pub duration_ms: u64,
    pub size_bytes: usize,
    pub request_json: String,
    pub response_json: String,
    pub executed_at_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceIndexEntry {
    pub collection_id: String,
    pub collection_name: String,
    pub item_id: String,
    pub item_name: String,
    pub method: String,
    pub url: String,
    pub file_path: String,
}

pub type VariableMap = HashMap<String, String>;
