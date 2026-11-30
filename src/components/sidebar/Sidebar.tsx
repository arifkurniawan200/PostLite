import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderPlus,
  FolderTree,
  Globe,
  History,
  Plus,
  Search,
  Bookmark,
  Eye,
  EyeOff,
} from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import type { PostmanItem } from "@/types/postlite";
import { postmanResponseToSavedExample } from "@/lib/postmanClient";

function methodBadgeColor(method: string): string {
  switch (method.toUpperCase()) {
    case "GET":
      return "text-emerald-500";
    case "POST":
      return "text-amber-500";
    case "PUT":
      return "text-sky-500";
    case "PATCH":
      return "text-violet-500";
    case "DELETE":
      return "text-rose-500";
    default:
      return "text-slate-400";
  }
}

function statusBadgeColor(code: number): string {
  if (code >= 200 && code < 300) return "text-emerald-500 bg-emerald-500/10";
  if (code >= 400 && code < 500) return "text-amber-500 bg-amber-500/10";
  if (code >= 500) return "text-rose-500 bg-rose-500/10";
  return "text-slate-400 bg-slate-500/10";
}

function CollectionNode({
  colIdx,
  item,
  depth,
  search,
}: {
  colIdx: number;
  item: PostmanItem;
  depth: number;
  search: string;
}) {
  const [expanded, setExpanded] = useState(true);
  const { openRequestItem, openSavedExampleTab } = useAppStore();

  const isFolder = Array.isArray(item.item);
  const examples = (item.response || []).map((r) =>
    postmanResponseToSavedExample(r, item.name)
  );

  if (
    search.trim() &&
    !isFolder &&
    !item.name.toLowerCase().includes(search.toLowerCase())
  ) {
    return null;
  }

  if (isFolder) {
    return (
      <div>
        <button
          onClick={() => setExpanded(!expanded)}
          style={{ paddingLeft: `${8 + depth * 12}px` }}
          className="flex h-[26px] w-full items-center gap-1.5 rounded pr-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          )}
          <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500/80" />
          <span className="truncate font-medium">{item.name}</span>
        </button>
        {expanded &&
          item.item?.map((child, idx) => (
            <CollectionNode
              key={child.id || `${item.name}-${idx}`}
              colIdx={colIdx}
              item={child}
              depth={depth + 1}
              search={search}
            />
          ))}
      </div>
    );
  }

  const reqObj = item.request as Record<string, unknown> | undefined;
  const method = String(reqObj?.method || "GET").toUpperCase();

  return (
    <div>
      <div
        style={{ paddingLeft: `${8 + depth * 12}px` }}
        className="group flex h-[26px] items-center gap-1.5 rounded pr-2 text-xs hover:bg-[var(--bg-hover)]"
      >
        {examples.length > 0 ? (
          <button
            onClick={() => setExpanded(!expanded)}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            {expanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </button>
        ) : (
          <span className="w-3 shrink-0" />
        )}
        <button
          onClick={() => openRequestItem(colIdx, item)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <span
            className={`w-9 shrink-0 font-mono-code text-[10px] font-bold ${methodBadgeColor(
              method
            )}`}
          >
            {method.slice(0, 4)}
          </span>
          <span className="truncate text-[var(--text-primary)]">{item.name}</span>
        </button>
      </div>

      {expanded &&
        examples.map((ex) => (
          <button
            key={ex.id}
            onClick={() => openSavedExampleTab(colIdx, item, ex)}
            style={{ paddingLeft: `${26 + depth * 12}px` }}
            className="flex h-[24px] w-full items-center gap-1.5 rounded pr-2 text-left text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Bookmark className="h-3 w-3 shrink-0 text-[var(--accent)]" />
            <span
              className={`rounded px-1 font-mono-code text-[10px] font-semibold ${statusBadgeColor(
                ex.response.status_code
              )}`}
            >
              {ex.response.status_code}
            </span>
            <span className="truncate">{ex.name}</span>
          </button>
        ))}
    </div>
  );
}

export function Sidebar() {
  const {
    sidebarSection,
    setSidebarSection,
    sidebarSearch,
    setSidebarSearch,
    collections,
    environments,
    activeEnvironmentId,
    setActiveEnvironmentId,
    history,
    createNewCollection,
    createNewEnvironment,
    updateEnvironment,
    addTab,
  } = useAppStore();

  const [newColName, setNewColName] = useState("");
  const [showNewCol, setShowNewCol] = useState(false);
  const [showSecrets, setShowSecrets] = useState(false);

  const activeEnvIdx = environments.findIndex(
    (e) => e.environment.id === activeEnvironmentId
  );
  const activeEnv = activeEnvIdx >= 0 ? environments[activeEnvIdx] : null;

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      {/* Section Tabs */}
      <div className="grid grid-cols-3 border-b border-[var(--border-subtle)] text-xs">
        <button
          onClick={() => setSidebarSection("collections")}
          className={`flex items-center justify-center gap-1 py-2 font-medium ${
            sidebarSection === "collections"
              ? "border-b-2 border-[var(--accent)] text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          }`}
        >
          <FolderTree className="h-3.5 w-3.5" />
          Collections
        </button>
        <button
          onClick={() => setSidebarSection("environments")}
          className={`flex items-center justify-center gap-1 py-2 font-medium ${
            sidebarSection === "environments"
              ? "border-b-2 border-[var(--accent)] text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          }`}
        >
          <Globe className="h-3.5 w-3.5" />
          Env
        </button>
        <button
          onClick={() => setSidebarSection("history")}
          className={`flex items-center justify-center gap-1 py-2 font-medium ${
            sidebarSection === "history"
              ? "border-b-2 border-[var(--accent)] text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          }`}
        >
          <History className="h-3.5 w-3.5" />
          History
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] px-2 py-1.5">
        <div className="flex flex-1 items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2 py-1">
          <Search className="h-3 w-3 text-[var(--text-muted)]" />
          <input
            type="text"
            value={sidebarSearch}
            onChange={(e) => setSidebarSearch(e.target.value)}
            placeholder="Filter..."
            className="w-full bg-transparent text-xs outline-none placeholder:text-[var(--text-muted)]"
          />
        </div>
        {sidebarSection === "collections" && (
          <button
            onClick={() => setShowNewCol(!showNewCol)}
            title="New Collection"
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        )}
        {sidebarSection === "environments" && (
          <button
            onClick={() => createNewEnvironment(`Env ${environments.length + 1}`)}
            title="New Environment"
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {showNewCol && sidebarSection === "collections" && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newColName.trim()) return;
            await createNewCollection(newColName.trim());
            setNewColName("");
            setShowNewCol(false);
          }}
          className="flex gap-1 border-b border-[var(--border-subtle)] p-2"
        >
          <input
            autoFocus
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="Collection name..."
            className="flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-base)] px-2 py-1 text-xs outline-none"
          />
          <button
            type="submit"
            className="rounded bg-[var(--accent)] px-2 py-1 text-xs font-medium text-white"
          >
            Add
          </button>
        </form>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-1.5">
        {sidebarSection === "collections" && (
          <>
            {collections.length === 0 ? (
              <div className="m-2 rounded border border-dashed border-[var(--border-subtle)] p-3 text-center text-xs text-[var(--text-muted)]">
                No collections yet. Click <strong>Import</strong> (Ctrl+I) for Postman v2.1 / cURL, or create one above.
              </div>
            ) : (
              collections.map((colFile, colIdx) => (
                <div key={colFile.file_name} className="mb-2">
                  <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {colFile.collection.info.name}
                  </div>
                  {colFile.collection.item.map((item, idx) => (
                    <CollectionNode
                      key={item.id || `${colIdx}-${idx}`}
                      colIdx={colIdx}
                      item={item}
                      depth={0}
                      search={sidebarSearch}
                    />
                  ))}
                </div>
              ))
            )}
          </>
        )}

        {sidebarSection === "environments" && (
          <div className="space-y-2 p-1 text-xs">
            <div className="flex items-center justify-between">
              <select
                value={activeEnvironmentId ?? ""}
                onChange={(e) => setActiveEnvironmentId(e.target.value || null)}
                className="flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2 py-1 text-xs outline-none"
              >
                <option value="">No Environment</option>
                {environments.map((ef) => (
                  <option key={ef.environment.id} value={ef.environment.id}>
                    {ef.environment.name}
                  </option>
                ))}
              </select>
              <button
                onClick={() => setShowSecrets(!showSecrets)}
                title="Toggle secret values"
                className="ml-1 rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                {showSecrets ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>

            {activeEnv && (
              <div className="space-y-1">
                {activeEnv.environment.values.map((v, vIdx) => (
                  <div key={vIdx} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={v.enabled}
                      onChange={(e) => {
                        const next = [...activeEnv.environment.values];
                        next[vIdx] = { ...v, enabled: e.target.checked };
                        updateEnvironment(activeEnvIdx, {
                          ...activeEnv.environment,
                          values: next,
                        });
                      }}
                    />
                    <input
                      value={v.key}
                      onChange={(e) => {
                        const next = [...activeEnv.environment.values];
                        next[vIdx] = { ...v, key: e.target.value };
                        updateEnvironment(activeEnvIdx, {
                          ...activeEnv.environment,
                          values: next,
                        });
                      }}
                      placeholder="key"
                      className="w-24 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-1.5 py-0.5 font-mono-code text-[11px]"
                    />
                    <input
                      type={v.var_type === "secret" && !showSecrets ? "password" : "text"}
                      value={v.value}
                      onChange={(e) => {
                        const next = [...activeEnv.environment.values];
                        next[vIdx] = { ...v, value: e.target.value };
                        updateEnvironment(activeEnvIdx, {
                          ...activeEnv.environment,
                          values: next,
                        });
                      }}
                      placeholder="value"
                      className="min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-1.5 py-0.5 font-mono-code text-[11px]"
                    />
                  </div>
                ))}
                <button
                  onClick={() => {
                    const next = [
                      ...activeEnv.environment.values,
                      { key: "", value: "", var_type: "default" as const, enabled: true },
                    ];
                    updateEnvironment(activeEnvIdx, {
                      ...activeEnv.environment,
                      values: next,
                    });
                  }}
                  className="mt-1 flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add Variable
                </button>
              </div>
            )}
          </div>
        )}

        {sidebarSection === "history" && (
          <div className="space-y-1">
            {history.length === 0 ? (
              <div className="m-2 text-center text-xs text-[var(--text-muted)]">
                No execution history yet.
              </div>
            ) : (
              history
                .filter(
                  (h) =>
                    !sidebarSearch.trim() ||
                    h.url.toLowerCase().includes(sidebarSearch.toLowerCase())
                )
                .map((h) => (
                  <button
                    key={h.id}
                    onClick={() => {
                      try {
                        const spec = JSON.parse(h.request_json);
                        addTab(spec);
                      } catch {
                        // ignore malformed history
                      }
                    }}
                    className="flex w-full flex-col rounded px-2 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className={`font-mono-code font-bold ${methodBadgeColor(h.method)}`}>
                        {h.method}
                      </span>
                      <span
                        className={`rounded px-1 font-mono-code text-[10px] ${statusBadgeColor(
                          h.status_code
                        )}`}
                      >
                        {h.status_code} · {h.duration_ms}ms
                      </span>
                    </div>
                    <span className="truncate font-mono-code text-[11px] text-[var(--text-secondary)]">
                      {h.url}
                    </span>
                  </button>
                ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
