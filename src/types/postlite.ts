export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

export interface KeyValueItem {
  key: string;
  value: string;
  enabled: boolean;
  description?: string | null;
  type?: string | null;
}

export type AuthConfig =
  | { type: "none" }
  | { type: "inherit" }
  | { type: "bearer"; token: string }
  | { type: "basic"; username: string; password: string }
  | { type: "api_key"; key: string; value: string; add_to: "header" | "query" }
  | { type: "o_auth2"; access_token: string; token_type?: string | null };

export type RequestBodyConfig =
  | { mode: "none" }
  | { mode: "raw"; raw: string; language: string }
  | { mode: "url_encoded"; items: KeyValueItem[] }
  | { mode: "form_data"; items: KeyValueItem[] }
  | { mode: "binary"; file_path: string };

export interface RequestSettings {
  ignore_ssl: boolean;
  timeout_ms: number;
  follow_redirects: boolean;
  proxy_url?: string | null;
}

export interface HttpRequestSpec {
  id: string;
  name: string;
  method: HttpMethod;
  url: string;
  query_params: KeyValueItem[];
  path_params: KeyValueItem[];
  headers: KeyValueItem[];
  body: RequestBodyConfig;
  auth: AuthConfig;
  settings: RequestSettings;
}

export interface ResponseTiming {
  total_ms: number;
  ttfb_ms?: number | null;
}

export interface HttpResponseData {
  status_code: number;
  status_text: string;
  headers: KeyValueItem[];
  cookies: KeyValueItem[];
  body: string;
  size_bytes: number;
  timing: ResponseTiming;
  timestamp_utc: string;
}

export interface SavedExample {
  id: string;
  name: string;
  original_request: HttpRequestSpec;
  response: HttpResponseData;
  preview_language: string;
  created_at_utc: string;
}

export interface EnvironmentVariable {
  key: string;
  value: string;
  var_type: "default" | "secret";
  enabled: boolean;
}

export interface EnvironmentSpec {
  id: string;
  name: string;
  values: EnvironmentVariable[];
}

export interface HistoryEntry {
  id: string;
  request_id?: string | null;
  method: string;
  url: string;
  status_code: number;
  duration_ms: number;
  size_bytes: number;
  request_json: string;
  response_json: string;
  executed_at_utc: string;
}

export interface VariableExtractorRule {
  id: string;
  enabled: boolean;
  source: "json_body" | "header" | "cookie" | "status_code";
  expression: string;
  target_variable: string;
}

export interface ExtractedVariable {
  variable: string;
  value: string;
}

export interface VisualAssertionRule {
  id: string;
  enabled: boolean;
  operator:
    | "status_equals"
    | "json_path_exists"
    | "json_path_equals"
    | "header_exists"
    | "response_time_lt";
  target: string;
  expected: string;
}

export interface AssertionResult {
  id: string;
  label: string;
  passed: boolean;
  actual: string;
  expected: string;
}

export interface RequestAutomationConfig {
  extractors: VariableExtractorRule[];
  assertions: VisualAssertionRule[];
}

export interface PostmanResponse {
  id?: string;
  name: string;
  originalRequest?: unknown;
  status?: string;
  code?: number;
  _postman_previewlanguage?: string;
  header?: Array<{ key: string; value: string; disabled?: boolean; description?: string }>;
  cookie?: unknown[];
  body?: string;
  responseTime?: number | string;
}

export interface PostmanItem {
  id?: string;
  name: string;
  description?: unknown;
  item?: PostmanItem[];
  request?: unknown;
  response?: PostmanResponse[];
  event?: unknown[];
  auth?: unknown;
}

export interface PostmanCollection {
  info: {
    _postman_id: string;
    name: string;
    description?: unknown;
    schema: string;
  };
  item: PostmanItem[];
  variable?: Array<{ id?: string; key: string; value: string; type?: string; disabled?: boolean }>;
  auth?: unknown;
  event?: unknown[];
}

export interface LoadedCollectionFile {
  file_name: string;
  file_path: string;
  collection: PostmanCollection;
}

export interface LoadedEnvironmentFile {
  file_name: string;
  file_path: string;
  environment: EnvironmentSpec;
}

export interface SecretFinding {
  location: string;
  key: string;
  preview: string;
}

export interface DataDictionaryRow {
  index: number;
  field_path: string;
  key: string;
  parent_path: string;
  depth: number;
  data_type: string;
  detected_format: string;
  nullable_info: string;
  sample_value: string;
  description: string;
}

export interface EvidenceMetadata {
  test_case_id?: string | null;
  tester_name?: string | null;
  environment_name?: string | null;
  verdict?: string | null;
  notes?: string | null;
}

export interface MaskingConfig {
  enabled: boolean;
  partial_keys: string[];
  full_keys: string[];
}

export interface EvidenceScenarioInput {
  scenario_name: string;
  request: HttpRequestSpec;
  response: HttpResponseData;
  assertions: AssertionResult[];
}

export interface EvidenceBuildOptions {
  metadata?: EvidenceMetadata | null;
  masking: MaskingConfig;
  smart_truncate_items: number;
  include_headers: boolean;
  include_curl: boolean;
  resolved_variables: Record<string, string>;
}

export interface EvidenceScenario {
  scenario_name: string;
  method: string;
  url: string;
  status_code: number;
  status_text: string;
  duration_ms: number;
  size_bytes: number;
  timestamp_utc: string;
  request_headers: KeyValueItem[];
  response_headers: KeyValueItem[];
  query_params_rows: DataDictionaryRow[];
  path_params_rows: DataDictionaryRow[];
  request_body_rows: DataDictionaryRow[];
  response_body_rows: DataDictionaryRow[];
  pretty_request_body: string;
  pretty_response_body: string;
  curl_command: string;
  assertions: AssertionResult[];
}

export interface EvidenceDocument {
  title: string;
  generated_at_utc: string;
  metadata?: EvidenceMetadata | null;
  masking_enabled: boolean;
  scenarios: EvidenceScenario[];
}
