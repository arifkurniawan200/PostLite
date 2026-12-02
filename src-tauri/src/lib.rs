use postlite_core::automation::{
    run_assertions, run_extractors, AssertionResult, AutomationMap, ExtractedVariable,
    VariableExtractorRule, VisualAssertionRule,
};
use postlite_core::codec::curl::{parse_curl, to_curl};
use postlite_core::codec::openapi_har::{import_har_to_postman, import_openapi_to_postman};
use postlite_core::codec::postman::{
    parse_postman_collection, parse_postman_environment, serialize_postman_collection,
    serialize_postman_environment, PostmanCollection,
};
use postlite_core::codec::secret_scanner::{scan_collection_secrets, SecretFinding};
use postlite_core::evidence::exporters::{
    build_evidence_document, export_docx, export_markdown, export_rich_html, export_xlsx,
    EvidenceBuildOptions, EvidenceDocument, EvidenceScenarioInput,
};
use postlite_core::http::execute_request;
use postlite_core::mock::{start_mock_server, MockRoute, MockServerHandle, MockServerStatus};
use postlite_core::models::{
    EnvironmentSpec, HistoryEntry, HttpRequestSpec, HttpResponseData, VariableMap,
};
use postlite_core::storage::workspace::{
    delete_workspace_collection, delete_workspace_environment, load_automation_map,
    load_field_descriptions, load_globals, load_workspace_collections, load_workspace_environments,
    save_automation_map, save_field_descriptions, save_globals, save_workspace_collection,
    save_workspace_environment, FieldDescriptionsMap, LoadedCollectionFile, LoadedEnvironmentFile,
};
use postlite_core::storage::{ensure_workspace_dirs, SqliteStore};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::Manager;

pub struct AppState {
    pub store: Arc<SqliteStore>,
    pub workspace_root: Mutex<PathBuf>,
    pub mock_server: tokio::sync::Mutex<Option<MockServerHandle>>,
}

#[derive(Debug, Serialize)]
pub struct ExecuteResponsePayload {
    pub response: HttpResponseData,
    pub extracted: Vec<ExtractedVariable>,
    pub assertions: Vec<AssertionResult>,
}

#[derive(Debug, Serialize)]
pub struct WorkspaceSnapshot {
    pub workspace_root: String,
    pub collections: Vec<LoadedCollectionFile>,
    pub environments: Vec<LoadedEnvironmentFile>,
    pub globals: EnvironmentSpec,
    pub field_descriptions: FieldDescriptionsMap,
    pub automation_map: AutomationMap,
}

#[derive(Debug, Deserialize)]
pub struct ExecuteRequestArgs {
    pub spec: HttpRequestSpec,
    #[serde(default)]
    pub variables: VariableMap,
    #[serde(default)]
    pub extractors: Vec<VariableExtractorRule>,
    #[serde(default)]
    pub assertions: Vec<VisualAssertionRule>,
}

#[tauri::command]
fn get_app_info(state: tauri::State<'_, AppState>) -> serde_json::Value {
    let root = state.workspace_root.lock().unwrap();
    serde_json::json!({
        "name": "PostLite",
        "version": env!("CARGO_PKG_VERSION"),
        "workspace_root": root.to_string_lossy(),
    })
}

#[tauri::command]
async fn send_http_request(
    state: tauri::State<'_, AppState>,
    args: ExecuteRequestArgs,
) -> Result<ExecuteResponsePayload, String> {
    let response = execute_request(&args.spec, &args.variables)
        .await
        .map_err(|e| e.to_string())?;

    let extracted = run_extractors(&args.extractors, &response);
    let assertions = run_assertions(&args.assertions, &response);

    let history_entry = HistoryEntry {
        id: format!("hist-{}", chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)),
        request_id: Some(args.spec.id.clone()),
        method: format!("{:?}", args.spec.method).to_uppercase(),
        url: args.spec.url.clone(),
        status_code: response.status_code,
        duration_ms: response.timing.total_ms,
        size_bytes: response.size_bytes,
        request_json: serde_json::to_string(&args.spec).unwrap_or_default(),
        response_json: serde_json::to_string(&response).unwrap_or_default(),
        executed_at_utc: response.timestamp_utc.clone(),
    };
    let _ = state.store.insert_history(&history_entry, 500);

    Ok(ExecuteResponsePayload {
        response,
        extracted,
        assertions,
    })
}

#[tauri::command]
fn list_history(state: tauri::State<'_, AppState>, limit: Option<usize>) -> Result<Vec<HistoryEntry>, String> {
    state
        .store
        .list_history(limit.unwrap_or(100))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_history_entry(state: tauri::State<'_, AppState>, id: String) -> Result<(), String> {
    state.store.delete_history_entry(&id).map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_history(state: tauri::State<'_, AppState>) -> Result<(), String> {
    state.store.clear_history().map_err(|e| e.to_string())
}

#[tauri::command]
fn load_workspace(state: tauri::State<'_, AppState>) -> Result<WorkspaceSnapshot, String> {
    let root = state.workspace_root.lock().unwrap().clone();
    let collections = load_workspace_collections(&root).map_err(|e| e.to_string())?;
    let environments = load_workspace_environments(&root).map_err(|e| e.to_string())?;
    let globals = load_globals(&root).map_err(|e| e.to_string())?;
    let field_descriptions = load_field_descriptions(&root).map_err(|e| e.to_string())?;
    let automation_map = load_automation_map(&root).map_err(|e| e.to_string())?;
    Ok(WorkspaceSnapshot {
        workspace_root: root.to_string_lossy().to_string(),
        collections,
        environments,
        globals,
        field_descriptions,
        automation_map,
    })
}

#[tauri::command]
fn save_collection(
    state: tauri::State<'_, AppState>,
    file_name: Option<String>,
    collection: PostmanCollection,
) -> Result<String, String> {
    let root = state.workspace_root.lock().unwrap().clone();
    let path = save_workspace_collection(&root, file_name.as_deref(), &collection)
        .map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn delete_collection(
    state: tauri::State<'_, AppState>,
    file_name: String,
) -> Result<(), String> {
    let root = state.workspace_root.lock().unwrap().clone();
    delete_workspace_collection(&root, &file_name).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_environment(
    state: tauri::State<'_, AppState>,
    file_name: Option<String>,
    environment: EnvironmentSpec,
) -> Result<String, String> {
    let root = state.workspace_root.lock().unwrap().clone();
    let path = save_workspace_environment(&root, file_name.as_deref(), &environment, false)
        .map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn delete_environment(
    state: tauri::State<'_, AppState>,
    file_name: String,
) -> Result<(), String> {
    let root = state.workspace_root.lock().unwrap().clone();
    delete_workspace_environment(&root, &file_name).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_globals_cmd(
    state: tauri::State<'_, AppState>,
    globals: EnvironmentSpec,
) -> Result<(), String> {
    let root = state.workspace_root.lock().unwrap().clone();
    save_globals(&root, &globals).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_descriptions(
    state: tauri::State<'_, AppState>,
    descriptions: FieldDescriptionsMap,
) -> Result<(), String> {
    let root = state.workspace_root.lock().unwrap().clone();
    save_field_descriptions(&root, &descriptions).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_automation(
    state: tauri::State<'_, AppState>,
    automation_map: AutomationMap,
) -> Result<(), String> {
    let root = state.workspace_root.lock().unwrap().clone();
    save_automation_map(&root, &automation_map).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_postman_collection_json(json_str: String) -> Result<PostmanCollection, String> {
    parse_postman_collection(&json_str).map_err(|e| e.to_string())
}

#[tauri::command]
fn export_postman_collection_json(collection: PostmanCollection) -> Result<String, String> {
    serialize_postman_collection(&collection).map_err(|e| e.to_string())
}

#[tauri::command]
fn scan_collection_for_secrets(collection: PostmanCollection) -> Vec<SecretFinding> {
    scan_collection_secrets(&collection)
}

#[tauri::command]
fn import_postman_environment_json(json_str: String) -> Result<EnvironmentSpec, String> {
    parse_postman_environment(&json_str).map_err(|e| e.to_string())
}

#[tauri::command]
fn export_postman_environment_json(
    environment: EnvironmentSpec,
    mask_secrets: bool,
) -> Result<String, String> {
    serialize_postman_environment(&environment, mask_secrets).map_err(|e| e.to_string())
}

#[tauri::command]
fn parse_curl_command(curl_str: String) -> Result<HttpRequestSpec, String> {
    parse_curl(&curl_str).map_err(|e| e.to_string())
}

#[tauri::command]
fn generate_curl_command(spec: HttpRequestSpec, variables: Option<VariableMap>) -> String {
    to_curl(&spec, variables.as_ref())
}

#[tauri::command]
fn build_evidence(
    state: tauri::State<'_, AppState>,
    title: String,
    scenarios: Vec<EvidenceScenarioInput>,
    options: EvidenceBuildOptions,
) -> Result<EvidenceDocument, String> {
    let root = state.workspace_root.lock().unwrap().clone();
    let descriptions = load_field_descriptions(&root).unwrap_or_default();
    Ok(build_evidence_document(&title, &scenarios, &descriptions, &options))
}

#[tauri::command]
fn export_evidence_markdown_cmd(doc: EvidenceDocument) -> String {
    export_markdown(&doc)
}

#[tauri::command]
fn export_evidence_rich_html_cmd(doc: EvidenceDocument) -> String {
    export_rich_html(&doc)
}

#[tauri::command]
fn export_evidence_docx_cmd(doc: EvidenceDocument, output_path: String) -> Result<(), String> {
    export_docx(&doc, &PathBuf::from(output_path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn export_evidence_xlsx_cmd(doc: EvidenceDocument, output_path: String) -> Result<(), String> {
    export_xlsx(&doc, &PathBuf::from(output_path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_openapi_spec(content: String) -> Result<PostmanCollection, String> {
    import_openapi_to_postman(&content).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_har_json(content: String) -> Result<PostmanCollection, String> {
    import_har_to_postman(&content).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_workspace_root(
    state: tauri::State<'_, AppState>,
    path: String,
) -> Result<WorkspaceSnapshot, String> {
    let next_root = PathBuf::from(path);
    ensure_workspace_dirs(&next_root).map_err(|e| e.to_string())?;
    {
        let mut guard = state.workspace_root.lock().unwrap();
        *guard = next_root.clone();
    }
    let _ = state
        .store
        .set_app_state("workspace_root", &next_root.to_string_lossy());
    load_workspace(state)
}

#[tauri::command]
async fn start_mock_server_cmd(
    state: tauri::State<'_, AppState>,
    port: u16,
    routes: Vec<MockRoute>,
) -> std::result::Result<MockServerStatus, String> {
    let mut guard = state.mock_server.lock().await;
    if let Some(mut existing) = guard.take() {
        existing.stop();
    }
    let handle = start_mock_server(port, routes)
        .await
        .map_err(|e| e.to_string())?;
    let status = handle.status.clone();
    *guard = Some(handle);
    Ok(status)
}

#[tauri::command]
async fn stop_mock_server_cmd(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<MockServerStatus, String> {
    let mut guard = state.mock_server.lock().await;
    if let Some(mut existing) = guard.take() {
        existing.stop();
    }
    Ok(MockServerStatus {
        running: false,
        port: 0,
        base_url: String::new(),
        route_count: 0,
    })
}

#[tauri::command]
async fn get_mock_server_status_cmd(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<MockServerStatus, String> {
    let guard = state.mock_server.lock().await;
    if let Some(handle) = guard.as_ref() {
        Ok(handle.status.clone())
    } else {
        Ok(MockServerStatus {
            running: false,
            port: 0,
            base_url: String::new(),
            route_count: 0,
        })
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let data_dir = dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("PostLite");
    let db_path = data_dir.join("postlite.db");
    let store = Arc::new(SqliteStore::open(&db_path).expect("failed to initialize SQLite store"));

    let default_root = dirs::document_dir()
        .unwrap_or_else(|| data_dir.clone())
        .join("PostLiteWorkspace");
    let workspace_root = store
        .get_app_state("workspace_root")
        .ok()
        .flatten()
        .map(PathBuf::from)
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(default_root);
    let _ = ensure_workspace_dirs(&workspace_root);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(AppState {
            store,
            workspace_root: Mutex::new(workspace_root),
            mock_server: tokio::sync::Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            send_http_request,
            list_history,
            delete_history_entry,
            clear_history,
            load_workspace,
            set_workspace_root,
            save_collection,
            delete_collection,
            save_environment,
            delete_environment,
            save_globals_cmd,
            save_descriptions,
            save_automation,
            import_postman_collection_json,
            export_postman_collection_json,
            scan_collection_for_secrets,
            import_postman_environment_json,
            export_postman_environment_json,
            import_openapi_spec,
            import_har_json,
            parse_curl_command,
            generate_curl_command,
            build_evidence,
            export_evidence_markdown_cmd,
            export_evidence_rich_html_cmd,
            export_evidence_docx_cmd,
            export_evidence_xlsx_cmd,
            start_mock_server_cmd,
            stop_mock_server_cmd,
            get_mock_server_status_cmd,
        ])
        .setup(|app| {
            let _window = app.get_webview_window("main");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running PostLite application");
}
