# PostLite — Architecture & Implementation Plan

> **Vision**: A super-lightweight, offline-first Windows API Client (< 60 MB RAM, < 500 ms startup), 100% compatible with **Postman (native v2.1 on disk, Import/Export & Saved Examples)**, and equipped with **Evidence Studio** for generating API test evidence and Data Dictionary tables (Copy Table/Markdown, `.docx`, and PNG Evidence Card).

## Core Stack
- **Desktop Host**: Tauri v2 + Rust (`crates/postlite-core` + `src-tauri`)
- **HTTP Engine**: `reqwest` + `rustls-tls`
- **Hybrid Storage**: Native Postman Collection v2.1 & Environment JSON files on disk + SQLite WAL (`history_entries`, `workspace_index`, `app_state`) + Windows Credential Manager (`keyring`)
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 + CodeMirror 6 + Zustand
- **Document Exporters**: `docx-rs` (`.docx`), Markdown / Rich HTML Table / TSV clipboard, PNG Evidence Card

## Roadmap
- **Phase 0**: Project Scaffolding, Hybrid Storage foundation, Fluent UI Shell, Windows CI (`NSIS` + Portable `.exe`)
- **Phase 1**: Core HTTP Client, Environment Variables, Visual Variable Extractor & Assertions, CodeMirror 6
- **Phase 2**: Collections Tree, Saved Examples, Postman v2.1 / Environment / Globals / cURL Import & Export + Secret Scanner
- **Phase 3**: Evidence Studio (Recursive Schema Analyzer, Dual Flat/Tree Data Dictionary, Auto-Masking, `.docx`, Markdown/Copy Table, PNG Card)
- **Phase 4**: Batch Multi-Endpoint Evidence, `.xlsx`/`.pdf`/`.html` Exporters, Diff Evidence, OpenAPI/HAR Import, Windows Single-Instance & File Associations
