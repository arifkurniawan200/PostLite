import { invoke } from "@tauri-apps/api/core";
import type {
  AssertionResult,
  EnvironmentSpec,
  EvidenceBuildOptions,
  EvidenceDocument,
  EvidenceScenarioInput,
  ExtractedVariable,
  HistoryEntry,
  HttpRequestSpec,
  HttpResponseData,
  LoadedCollectionFile,
  LoadedEnvironmentFile,
  PostmanCollection,
  RequestAutomationConfig,
  SecretFinding,
  VariableExtractorRule,
  VisualAssertionRule,
} from "@/types/postlite";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export interface ExecuteResponsePayload {
  response: HttpResponseData;
  extracted: ExtractedVariable[];
  assertions: AssertionResult[];
}

export interface WorkspaceSnapshot {
  workspace_root: string;
  collections: LoadedCollectionFile[];
  environments: LoadedEnvironmentFile[];
  globals: EnvironmentSpec;
  field_descriptions: Record<string, string>;
  automation_map: Record<string, RequestAutomationConfig>;
}

export async function sendHttpRequest(args: {
  spec: HttpRequestSpec;
  variables: Record<string, string>;
  extractors: VariableExtractorRule[];
  assertions: VisualAssertionRule[];
}): Promise<ExecuteResponsePayload> {
  if (!isTauriRuntime()) {
    throw new Error("HTTP execution requires the PostLite desktop runtime (Tauri).");
  }
  return invoke<ExecuteResponsePayload>("send_http_request", { args });
}

export async function loadWorkspace(): Promise<WorkspaceSnapshot> {
  if (!isTauriRuntime()) {
    return {
      workspace_root: "Browser Preview",
      collections: [],
      environments: [],
      globals: { id: "globals", name: "Globals", values: [] },
      field_descriptions: {},
      automation_map: {},
    };
  }
  return invoke<WorkspaceSnapshot>("load_workspace");
}

export async function listHistory(limit = 100): Promise<HistoryEntry[]> {
  if (!isTauriRuntime()) return [];
  return invoke<HistoryEntry[]>("list_history", { limit });
}

export async function deleteHistoryEntry(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("delete_history_entry", { id });
}

export async function clearHistory(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("clear_history");
}

export async function saveCollection(
  fileName: string | null,
  collection: PostmanCollection
): Promise<string> {
  if (!isTauriRuntime()) return "";
  return invoke<string>("save_collection", { fileName, collection });
}

export async function deleteCollectionFile(fileName: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("delete_collection", { fileName });
}

export async function saveEnvironment(
  fileName: string | null,
  environment: EnvironmentSpec
): Promise<string> {
  if (!isTauriRuntime()) return "";
  return invoke<string>("save_environment", { fileName, environment });
}

export async function deleteEnvironmentFile(fileName: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("delete_environment", { fileName });
}

export async function saveGlobals(globals: EnvironmentSpec): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("save_globals_cmd", { globals });
}

export async function saveDescriptions(
  descriptions: Record<string, string>
): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("save_descriptions", { descriptions });
}

export async function saveAutomation(
  automationMap: Record<string, RequestAutomationConfig>
): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("save_automation", { automationMap });
}

export async function importPostmanCollectionJson(
  jsonStr: string
): Promise<PostmanCollection> {
  if (!isTauriRuntime()) {
    return JSON.parse(jsonStr) as PostmanCollection;
  }
  return invoke<PostmanCollection>("import_postman_collection_json", { jsonStr });
}

export async function exportPostmanCollectionJson(
  collection: PostmanCollection
): Promise<string> {
  if (!isTauriRuntime()) {
    return JSON.stringify(collection, null, 2);
  }
  return invoke<string>("export_postman_collection_json", { collection });
}

export async function scanCollectionForSecrets(
  collection: PostmanCollection
): Promise<SecretFinding[]> {
  if (!isTauriRuntime()) return [];
  return invoke<SecretFinding[]>("scan_collection_for_secrets", { collection });
}

export async function importPostmanEnvironmentJson(
  jsonStr: string
): Promise<EnvironmentSpec> {
  if (!isTauriRuntime()) {
    return JSON.parse(jsonStr) as EnvironmentSpec;
  }
  return invoke<EnvironmentSpec>("import_postman_environment_json", { jsonStr });
}

export async function exportPostmanEnvironmentJson(
  environment: EnvironmentSpec,
  maskSecrets: boolean
): Promise<string> {
  if (!isTauriRuntime()) {
    return JSON.stringify(environment, null, 2);
  }
  return invoke<string>("export_postman_environment_json", { environment, maskSecrets });
}

export async function parseCurlCommand(curlStr: string): Promise<HttpRequestSpec> {
  if (!isTauriRuntime()) {
    throw new Error("cURL parsing requires the PostLite desktop runtime.");
  }
  return invoke<HttpRequestSpec>("parse_curl_command", { curlStr });
}

export async function generateCurlCommand(
  spec: HttpRequestSpec,
  variables?: Record<string, string>
): Promise<string> {
  if (!isTauriRuntime()) {
    return `curl -X ${spec.method} '${spec.url}'`;
  }
  return invoke<string>("generate_curl_command", { spec, variables });
}

export async function buildEvidence(
  title: string,
  scenarios: EvidenceScenarioInput[],
  options: EvidenceBuildOptions
): Promise<EvidenceDocument> {
  return invoke<EvidenceDocument>("build_evidence", { title, scenarios, options });
}

export async function exportEvidenceMarkdown(doc: EvidenceDocument): Promise<string> {
  return invoke<string>("export_evidence_markdown_cmd", { doc });
}

export async function exportEvidenceRichHtml(doc: EvidenceDocument): Promise<string> {
  return invoke<string>("export_evidence_rich_html_cmd", { doc });
}

export async function setWorkspaceRoot(path: string): Promise<WorkspaceSnapshot> {
  return invoke<WorkspaceSnapshot>("set_workspace_root", { path });
}

export async function importOpenApiSpec(content: string): Promise<PostmanCollection> {
  return invoke<PostmanCollection>("import_openapi_spec", { content });
}

export async function importHarJson(content: string): Promise<PostmanCollection> {
  return invoke<PostmanCollection>("import_har_json", { content });
}

export async function exportEvidenceDocx(
  doc: EvidenceDocument,
  outputPath: string
): Promise<void> {
  return invoke("export_evidence_docx_cmd", { doc, outputPath });
}

export async function exportEvidenceXlsx(
  doc: EvidenceDocument,
  outputPath: string
): Promise<void> {
  return invoke("export_evidence_xlsx_cmd", { doc, outputPath });
}

export interface MockRoute {
  name: string;
  method: string;
  path: string;
  status_code: number;
  status_text: string;
  content_type: string;
  body: string;
}

export interface MockServerStatus {
  running: boolean;
  port: number;
  base_url: string;
  route_count: number;
}

export async function startMockServer(
  port: number,
  routes: MockRoute[]
): Promise<MockServerStatus> {
  if (!isTauriRuntime()) {
    return {
      running: true,
      port: port || 4010,
      base_url: `http://127.0.0.1:${port || 4010}`,
      route_count: routes.length,
    };
  }
  return invoke("start_mock_server_cmd", { port, routes });
}

export async function stopMockServer(): Promise<MockServerStatus> {
  if (!isTauriRuntime()) {
    return { running: false, port: 0, base_url: "", route_count: 0 };
  }
  return invoke("stop_mock_server_cmd");
}

export async function getMockServerStatus(): Promise<MockServerStatus> {
  if (!isTauriRuntime()) {
    return { running: false, port: 0, base_url: "", route_count: 0 };
  }
  return invoke("get_mock_server_status_cmd");
}
