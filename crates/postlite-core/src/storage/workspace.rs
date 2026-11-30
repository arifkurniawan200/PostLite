use crate::automation::AutomationMap;
use crate::codec::postman::{
    parse_postman_collection, parse_postman_environment, serialize_postman_collection,
    serialize_postman_environment, PostmanCollection,
};
use crate::error::Result;
use crate::models::EnvironmentSpec;
use crate::storage::ensure_workspace_dirs;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// Keyed by `"{request_id}::{scope}::{field_path}"` -> description
pub type FieldDescriptionsMap = HashMap<String, String>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoadedCollectionFile {
    pub file_name: String,
    pub file_path: String,
    pub collection: PostmanCollection,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoadedEnvironmentFile {
    pub file_name: String,
    pub file_path: String,
    pub environment: EnvironmentSpec,
}

pub fn sanitize_filename(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = clean.trim_matches('-').to_lowercase();
    if trimmed.is_empty() {
        "untitled".to_string()
    } else {
        trimmed
    }
}

pub fn load_workspace_collections(workspace_root: &Path) -> Result<Vec<LoadedCollectionFile>> {
    let (collections_dir, _, _) = ensure_workspace_dirs(workspace_root)?;
    let mut out = Vec::new();
    for entry in std::fs::read_dir(&collections_dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("json") {
            let content = std::fs::read_to_string(&path)?;
            if let Ok(collection) = parse_postman_collection(&content) {
                let file_name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default();
                out.push(LoadedCollectionFile {
                    file_name,
                    file_path: path.to_string_lossy().to_string(),
                    collection,
                });
            }
        }
    }
    out.sort_by(|a, b| a.collection.info.name.cmp(&b.collection.info.name));
    Ok(out)
}

pub fn save_workspace_collection(
    workspace_root: &Path,
    file_name_opt: Option<&str>,
    collection: &PostmanCollection,
) -> Result<PathBuf> {
    let (collections_dir, _, _) = ensure_workspace_dirs(workspace_root)?;
    let file_name = match file_name_opt {
        Some(f) if !f.trim().is_empty() => f.to_string(),
        _ => format!("{}.postman_collection.json", sanitize_filename(&collection.info.name)),
    };
    let path = collections_dir.join(file_name);
    let json = serialize_postman_collection(collection)?;
    std::fs::write(&path, json)?;
    Ok(path)
}

pub fn load_workspace_environments(workspace_root: &Path) -> Result<Vec<LoadedEnvironmentFile>> {
    let (_, envs_dir, _) = ensure_workspace_dirs(workspace_root)?;
    let mut out = Vec::new();
    for entry in std::fs::read_dir(&envs_dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("json") {
            let content = std::fs::read_to_string(&path)?;
            if let Ok(environment) = parse_postman_environment(&content) {
                let file_name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default();
                out.push(LoadedEnvironmentFile {
                    file_name,
                    file_path: path.to_string_lossy().to_string(),
                    environment,
                });
            }
        }
    }
    out.sort_by(|a, b| a.environment.name.cmp(&b.environment.name));
    Ok(out)
}

pub fn save_workspace_environment(
    workspace_root: &Path,
    file_name_opt: Option<&str>,
    env: &EnvironmentSpec,
    mask_secrets_on_disk: bool,
) -> Result<PathBuf> {
    let (_, envs_dir, _) = ensure_workspace_dirs(workspace_root)?;
    let file_name = match file_name_opt {
        Some(f) if !f.trim().is_empty() => f.to_string(),
        _ => format!("{}.postman_environment.json", sanitize_filename(&env.name)),
    };
    let path = envs_dir.join(file_name);
    let json = serialize_postman_environment(env, mask_secrets_on_disk)?;
    std::fs::write(&path, json)?;
    Ok(path)
}

pub fn load_field_descriptions(workspace_root: &Path) -> Result<FieldDescriptionsMap> {
    let (_, _, postlite_dir) = ensure_workspace_dirs(workspace_root)?;
    let path = postlite_dir.join("field-descriptions.json");
    if !path.exists() {
        return Ok(HashMap::new());
    }
    let content = std::fs::read_to_string(path)?;
    Ok(serde_json::from_str(&content).unwrap_or_default())
}

pub fn save_field_descriptions(
    workspace_root: &Path,
    descriptions: &FieldDescriptionsMap,
) -> Result<()> {
    let (_, _, postlite_dir) = ensure_workspace_dirs(workspace_root)?;
    let path = postlite_dir.join("field-descriptions.json");
    std::fs::write(path, serde_json::to_string_pretty(descriptions)?)?;
    Ok(())
}

pub fn load_automation_map(workspace_root: &Path) -> Result<AutomationMap> {
    let (_, _, postlite_dir) = ensure_workspace_dirs(workspace_root)?;
    let path = postlite_dir.join("automation.json");
    if !path.exists() {
        return Ok(HashMap::new());
    }
    let content = std::fs::read_to_string(path)?;
    Ok(serde_json::from_str(&content).unwrap_or_default())
}

pub fn save_automation_map(workspace_root: &Path, map: &AutomationMap) -> Result<()> {
    let (_, _, postlite_dir) = ensure_workspace_dirs(workspace_root)?;
    let path = postlite_dir.join("automation.json");
    std::fs::write(path, serde_json::to_string_pretty(map)?)?;
    Ok(())
}

pub fn delete_workspace_collection(workspace_root: &Path, file_name: &str) -> Result<()> {
    let (collections_dir, _, _) = ensure_workspace_dirs(workspace_root)?;
    let safe_name = Path::new(file_name)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    if safe_name.is_empty() {
        return Ok(());
    }
    let path = collections_dir.join(safe_name);
    if path.exists() && path.is_file() {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

pub fn delete_workspace_environment(workspace_root: &Path, file_name: &str) -> Result<()> {
    let (_, envs_dir, _) = ensure_workspace_dirs(workspace_root)?;
    let safe_name = Path::new(file_name)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    if safe_name.is_empty() {
        return Ok(());
    }
    let path = envs_dir.join(safe_name);
    if path.exists() && path.is_file() {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

pub fn load_globals(workspace_root: &Path) -> Result<EnvironmentSpec> {
    let _ = ensure_workspace_dirs(workspace_root)?;
    let path = workspace_root.join("globals.postman_globals.json");
    if !path.exists() {
        return Ok(EnvironmentSpec {
            id: "globals".to_string(),
            name: "Globals".to_string(),
            values: vec![],
        });
    }
    let content = std::fs::read_to_string(path)?;
    parse_postman_environment(&content)
}

pub fn save_globals(workspace_root: &Path, globals: &EnvironmentSpec) -> Result<()> {
    let _ = ensure_workspace_dirs(workspace_root)?;
    let path = workspace_root.join("globals.postman_globals.json");
    let json = serialize_postman_environment(globals, false)?;
    std::fs::write(path, json)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::codec::postman::{PostmanInfo, POSTMAN_V21_SCHEMA};
    use tempfile::tempdir;

    #[test]
    fn saves_and_loads_collections_and_descriptions() {
        let dir = tempdir().unwrap();
        let col = PostmanCollection {
            info: PostmanInfo {
                _postman_id: "c1".to_string(),
                name: "Core Banking API".to_string(),
                description: None,
                schema: POSTMAN_V21_SCHEMA.to_string(),
            },
            item: vec![],
            variable: vec![],
            auth: None,
            event: vec![],
        };
        save_workspace_collection(dir.path(), None, &col).unwrap();
        let loaded = load_workspace_collections(dir.path()).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].file_name, "core-banking-api.postman_collection.json");

        let mut descs = FieldDescriptionsMap::new();
        descs.insert("r1::response::data.id".to_string(), "Transaction ID".to_string());
        save_field_descriptions(dir.path(), &descs).unwrap();
        let loaded_descs = load_field_descriptions(dir.path()).unwrap();
        assert_eq!(loaded_descs.get("r1::response::data.id").unwrap(), "Transaction ID");
    }
}
