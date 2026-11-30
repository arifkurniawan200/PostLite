pub mod workspace;

use crate::error::Result;
use crate::models::HistoryEntry;
use rusqlite::{params, Connection};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct SqliteStore {
    conn: Mutex<Connection>,
}

impl SqliteStore {
    pub fn open(db_path: &Path) -> Result<Self> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(db_path)?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA foreign_keys = ON;
            ",
        )?;
        let store = Self {
            conn: Mutex::new(conn),
        };
        store.migrate()?;
        Ok(store)
    }

    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        let store = Self {
            conn: Mutex::new(conn),
        };
        store.migrate()?;
        Ok(store)
    }

    fn migrate(&self) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                applied_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS history_entries (
                id TEXT PRIMARY KEY,
                request_id TEXT,
                method TEXT NOT NULL,
                url TEXT NOT NULL,
                status_code INTEGER NOT NULL,
                duration_ms INTEGER NOT NULL,
                size_bytes INTEGER NOT NULL,
                request_json TEXT NOT NULL,
                response_json TEXT NOT NULL,
                executed_at_utc TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_history_executed_at
                ON history_entries (executed_at_utc DESC);

            CREATE TABLE IF NOT EXISTS workspace_index (
                item_id TEXT PRIMARY KEY,
                collection_id TEXT NOT NULL,
                collection_name TEXT NOT NULL,
                item_name TEXT NOT NULL,
                method TEXT NOT NULL,
                url TEXT NOT NULL,
                file_path TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS app_state (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            ",
        )?;
        Ok(())
    }

    pub fn insert_history(&self, entry: &HistoryEntry, max_entries: usize) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO history_entries (
                id, request_id, method, url, status_code, duration_ms,
                size_bytes, request_json, response_json, executed_at_utc
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                entry.id,
                entry.request_id,
                entry.method,
                entry.url,
                entry.status_code as i64,
                entry.duration_ms as i64,
                entry.size_bytes as i64,
                entry.request_json,
                entry.response_json,
                entry.executed_at_utc,
            ],
        )?;
        conn.execute(
            "DELETE FROM history_entries WHERE id NOT IN (
                SELECT id FROM history_entries ORDER BY executed_at_utc DESC LIMIT ?1
            )",
            params![max_entries as i64],
        )?;
        Ok(())
    }

    pub fn list_history(&self, limit: usize) -> Result<Vec<HistoryEntry>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, request_id, method, url, status_code, duration_ms,
                    size_bytes, request_json, response_json, executed_at_utc
             FROM history_entries
             ORDER BY executed_at_utc DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |row| {
            Ok(HistoryEntry {
                id: row.get(0)?,
                request_id: row.get(1)?,
                method: row.get(2)?,
                url: row.get(3)?,
                status_code: row.get::<_, i64>(4)? as u16,
                duration_ms: row.get::<_, i64>(5)? as u64,
                size_bytes: row.get::<_, i64>(6)? as usize,
                request_json: row.get(7)?,
                response_json: row.get(8)?,
                executed_at_utc: row.get(9)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn delete_history_entry(&self, id: &str) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute("DELETE FROM history_entries WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn clear_history(&self) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute("DELETE FROM history_entries", [])?;
        Ok(())
    }

    pub fn set_app_state(&self, key: &str, value: &str) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        conn.execute(
            "INSERT INTO app_state (key, value, updated_at)
             VALUES (?1, ?2, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn get_app_state(&self, key: &str) -> Result<Option<String>> {
        let conn = self.conn.lock().expect("sqlite mutex poisoned");
        let mut stmt = conn.prepare("SELECT value FROM app_state WHERE key = ?1")?;
        let mut rows = stmt.query(params![key])?;
        if let Some(row) = rows.next()? {
            Ok(Some(row.get(0)?))
        } else {
            Ok(None)
        }
    }
}

pub fn ensure_workspace_dirs(workspace_root: &Path) -> Result<(PathBuf, PathBuf, PathBuf)> {
    let collections_dir = workspace_root.join("collections");
    let environments_dir = workspace_root.join("environments");
    let postlite_dir = workspace_root.join(".postlite");
    std::fs::create_dir_all(&collections_dir)?;
    std::fs::create_dir_all(&environments_dir)?;
    std::fs::create_dir_all(&postlite_dir)?;
    Ok((collections_dir, environments_dir, postlite_dir))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_history_and_app_state_round_trip() {
        let store = SqliteStore::open_in_memory().expect("open in-memory db");
        store
            .set_app_state("theme", "dark")
            .expect("set app state");
        assert_eq!(
            store.get_app_state("theme").expect("get app state"),
            Some("dark".to_string())
        );

        let entry = HistoryEntry {
            id: "hist-1".to_string(),
            request_id: Some("req-1".to_string()),
            method: "GET".to_string(),
            url: "https://api.example.com/health".to_string(),
            status_code: 200,
            duration_ms: 42,
            size_bytes: 128,
            request_json: "{}".to_string(),
            response_json: "{}".to_string(),
            executed_at_utc: "2026-11-29T15:58:00Z".to_string(),
        };
        store.insert_history(&entry, 500).expect("insert history");
        let list = store.list_history(10).expect("list history");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].url, "https://api.example.com/health");
    }
}
