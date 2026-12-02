import { useEffect, useState } from "react";
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  FilePlus2,
  Folder,
  FolderPlus,
  FolderTree,
  Globe,
  History,
  MoreHorizontal,
  Play,
  Plus,
  Search,
  Settings2,
  Trash2,
  Eye,
  EyeOff,
} from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import type { PostmanItem, SavedExample } from "@/types/postlite";
import { postmanItemToRequestSpec, postmanResponseToSavedExample } from "@/lib/postmanClient";
import { generateCurlCommand } from "@/lib/ipc";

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

type ContextMenuTarget =
  | { kind: "collection"; colIdx: number }
  | { kind: "folder"; colIdx: number; item: PostmanItem }
  | { kind: "request"; colIdx: number; item: PostmanItem }
  | { kind: "example"; colIdx: number; parentItem: PostmanItem; ex: SavedExample };

function CollectionNode({
  colIdx,
  item,
  depth,
  search,
  renamingId,
  renameDraft,
  setRenameDraft,
  commitRename,
  onContextMenu,
}: {
  colIdx: number;
  item: PostmanItem;
  depth: number;
  search: string;
  renamingId: string | null;
  renameDraft: string;
  setRenameDraft: (v: string) => void;
  commitRename: (colIdx: number, id: string) => Promise<void>;
  onContextMenu: (e: React.MouseEvent, target: ContextMenuTarget) => void;
}) {
  const {
    openRequestItem,
    openSavedExampleTab,
    moveItemInCollection,
    collapsedNodes,
    toggleNodeCollapsed,
  } = useAppStore();

  const isFolder = Array.isArray(item.item);
  const examples = (item.response || []).map((r) =>
    postmanResponseToSavedExample(r, item.name)
  );
  const itemId = item.id || item.name;
  const nodeKey = `item:${colIdx}:${itemId}`;
  const expanded = !collapsedNodes[nodeKey];
  const setExpanded = () => toggleNodeCollapsed(nodeKey);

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
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(
              "application/x-postlite-item",
              JSON.stringify({ colIdx, itemId })
            );
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const raw = e.dataTransfer.getData("application/x-postlite-item");
            if (!raw) return;
            try {
              const payload = JSON.parse(raw) as { colIdx: number; itemId: string };
              if (payload.colIdx === colIdx && payload.itemId !== itemId) {
                void moveItemInCollection(colIdx, payload.itemId, itemId);
              }
            } catch {
              // ignore
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            onContextMenu(e, { kind: "folder", colIdx, item });
          }}
          style={{ paddingLeft: `${8 + depth * 12}px` }}
          className="group flex h-[26px] items-center justify-between rounded pr-1 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <button
            onClick={() => setExpanded()}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            )}
            <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500/80" />
            {renamingId === itemId ? (
              <input
                autoFocus
                value={renameDraft}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={() => void commitRename(colIdx, itemId)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void commitRename(colIdx, itemId);
                }}
                className="h-5 flex-1 rounded border border-[var(--accent)] bg-[var(--bg-base)] px-1 text-xs outline-none"
              />
            ) : (
              <span className="truncate font-medium">{item.name}</span>
            )}
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onContextMenu(e, { kind: "folder", colIdx, item });
            }}
            className="hidden rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] group-hover:block"
            title="Folder Actions"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>

        {expanded &&
          item.item?.map((child, idx) => (
            <CollectionNode
              key={child.id || `${item.name}-${idx}`}
              colIdx={colIdx}
              item={child}
              depth={depth + 1}
              search={search}
              renamingId={renamingId}
              renameDraft={renameDraft}
              setRenameDraft={setRenameDraft}
              commitRename={commitRename}
              onContextMenu={onContextMenu}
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
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(
            "application/x-postlite-item",
            JSON.stringify({ colIdx, itemId })
          );
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          onContextMenu(e, { kind: "request", colIdx, item });
        }}
        style={{ paddingLeft: `${8 + depth * 12}px` }}
        className="group flex h-[26px] items-center gap-1 rounded pr-1 text-xs hover:bg-[var(--bg-hover)]"
      >
        {examples.length > 0 ? (
          <button
            onClick={() => setExpanded()}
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
          {renamingId === itemId ? (
            <input
              autoFocus
              value={renameDraft}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={() => void commitRename(colIdx, itemId)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void commitRename(colIdx, itemId);
              }}
              className="h-5 flex-1 rounded border border-[var(--accent)] bg-[var(--bg-base)] px-1 text-xs outline-none"
            />
          ) : (
            <span className="truncate text-[var(--text-primary)]">{item.name}</span>
          )}
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onContextMenu(e, { kind: "request", colIdx, item });
          }}
          className="hidden rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] group-hover:block"
          title="Request Actions"
        >
          <MoreHorizontal className="h-3.5 w-3.5" />
        </button>
      </div>

      {expanded &&
        examples.map((ex) => (
          <div
            key={ex.id}
            onContextMenu={(e) => {
              e.preventDefault();
              onContextMenu(e, { kind: "example", colIdx, parentItem: item, ex });
            }}
            style={{ paddingLeft: `${26 + depth * 12}px` }}
            className="group flex h-[24px] items-center justify-between rounded pr-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <button
              onClick={() => openSavedExampleTab(colIdx, item, ex)}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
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
            <button
              onClick={(e) => {
                e.stopPropagation();
                onContextMenu(e, { kind: "example", colIdx, parentItem: item, ex });
              }}
              className="hidden rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] group-hover:block"
              title="Example Actions"
            >
              <MoreHorizontal className="h-3 w-3" />
            </button>
          </div>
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
    collapsedNodes,
    toggleNodeCollapsed,
    collections,
    environments,
    globals,
    activeEnvironmentId,
    setActiveEnvironmentId,
    history,
    createNewCollection,
    renameCollection,
    duplicateCollection,
    deleteCollection,
    createRequestInCollection,
    createFolderInCollection,
    renameItemInCollection,
    duplicateItemInCollection,
    deleteItemInCollection,
    moveItemInCollection,
    addBlankExample,
    duplicateExample,
    deleteExample,
    replayExampleToRequest,
    createNewEnvironment,
    updateEnvironment,
    duplicateEnvironment,
    deleteEnvironment,
    updateGlobals,
    deleteHistoryItem,
    clearAllHistory,
    addTab,
    setCollectionSettingsIdx,
    openRunnerModal,
    openConfirmDialog,
    getActiveVariables,
    showToast,
  } = useAppStore();

  const [newColName, setNewColName] = useState("");
  const [showNewCol, setShowNewCol] = useState(false);
  const [showSecrets, setShowSecrets] = useState(false);
  const [envSubMode, setEnvSubMode] = useState<"env" | "globals">("env");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingColIdx, setRenamingColIdx] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [menuState, setMenuState] = useState<{
    x: number;
    y: number;
    target: ContextMenuTarget;
  } | null>(null);

  useEffect(() => {
    const close = () => setMenuState(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, []);

  const activeEnvIdx = environments.findIndex(
    (e) => e.environment.id === activeEnvironmentId
  );
  const activeEnv = activeEnvIdx >= 0 ? environments[activeEnvIdx] : null;

  const openContextMenu = (e: React.MouseEvent, target: ContextMenuTarget) => {
    e.preventDefault();
    setMenuState({
      x: Math.min(e.clientX, window.innerWidth - 210),
      y: Math.min(e.clientY, window.innerHeight - 260),
      target,
    });
  };

  const commitItemRename = async (colIdx: number, itemId: string) => {
    const next = renameDraft.trim();
    setRenamingId(null);
    if (next) await renameItemInCollection(colIdx, itemId, next);
  };

  const commitColRename = async (colIdx: number) => {
    const next = renameDraft.trim();
    setRenamingColIdx(null);
    if (next) await renameCollection(colIdx, next);
  };

  return (
    <aside className="flex h-full w-full flex-col bg-transparent">
      {/* Section Tabs */}
      <div className="m-2 grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/55 p-1 text-xs">
        <button
          onClick={() => setSidebarSection("collections")}
          className={`flex items-center justify-center gap-1 rounded-lg py-1.5 font-medium transition ${
            sidebarSection === "collections"
              ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <FolderTree className="h-3.5 w-3.5" />
          Collections
        </button>
        <button
          onClick={() => setSidebarSection("environments")}
          className={`flex items-center justify-center gap-1 rounded-lg py-1.5 font-medium transition ${
            sidebarSection === "environments"
              ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Globe className="h-3.5 w-3.5" />
          Env
        </button>
        <button
          onClick={() => setSidebarSection("history")}
          className={`flex items-center justify-center gap-1 rounded-lg py-1.5 font-medium transition ${
            sidebarSection === "history"
              ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
        {sidebarSection === "history" && history.length > 0 && (
          <button
            onClick={() =>
              openConfirmDialog({
                title: "Clear All History",
                message: "Delete all local request execution history?",
                confirmLabel: "Clear All",
                danger: true,
                onConfirm: clearAllHistory,
              })
            }
            title="Clear All History"
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-rose-500"
          >
            <Trash2 className="h-3.5 w-3.5" />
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
              collections.map((colFile, colIdx) => {
                const colKey = `col:${colFile.file_name}`;
                const colExpanded = !collapsedNodes[colKey];
                return (
                <div key={colFile.file_name} className="mb-2.5">
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const raw = e.dataTransfer.getData("application/x-postlite-item");
                      if (!raw) return;
                      try {
                        const payload = JSON.parse(raw) as { colIdx: number; itemId: string };
                        if (payload.colIdx === colIdx) {
                          void moveItemInCollection(colIdx, payload.itemId, undefined);
                        }
                      } catch {
                        // ignore
                      }
                    }}
                    onContextMenu={(e) =>
                      openContextMenu(e, { kind: "collection", colIdx })
                    }
                    className="group flex items-center justify-between rounded px-1.5 py-1 hover:bg-[var(--bg-hover)]"
                  >
                    {renamingColIdx === colIdx ? (
                      <input
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => void commitColRename(colIdx)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void commitColRename(colIdx);
                        }}
                        className="h-5 flex-1 rounded border border-[var(--accent)] bg-[var(--bg-base)] px-1 text-xs font-semibold outline-none"
                      />
                    ) : (
                      <button
                        onClick={() => toggleNodeCollapsed(colKey)}
                        className="flex min-w-0 flex-1 items-center gap-1 text-left"
                      >
                        {colExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        )}
                        <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          {colFile.collection.info.name}
                        </span>
                      </button>
                    )}

                    <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        onClick={() => openRunnerModal(colIdx)}
                        title="Run Collection & Batch Evidence"
                        className="rounded p-0.5 text-emerald-500 hover:bg-[var(--bg-elevated)]"
                      >
                        <Play className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => void createRequestInCollection(colIdx)}
                        title="New Request"
                        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      >
                        <FilePlus2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => setCollectionSettingsIdx(colIdx)}
                        title="Collection Auth & Variables"
                        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={(e) =>
                          openContextMenu(e, { kind: "collection", colIdx })
                        }
                        title="Collection Menu"
                        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {colExpanded &&
                    colFile.collection.item.map((item, idx) => (
                      <CollectionNode
                        key={item.id || `${colIdx}-${idx}`}
                        colIdx={colIdx}
                        item={item}
                        depth={0}
                        search={sidebarSearch}
                        renamingId={renamingId}
                        renameDraft={renameDraft}
                        setRenameDraft={setRenameDraft}
                        commitRename={commitItemRename}
                        onContextMenu={openContextMenu}
                      />
                    ))}
                </div>
                );
              })
            )}
          </>
        )}

        {sidebarSection === "environments" && (
          <div className="space-y-2 p-1 text-xs">
            <div className="grid grid-cols-2 gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-0.5 text-[11px]">
              <button
                onClick={() => setEnvSubMode("env")}
                className={`rounded py-1 font-medium ${
                  envSubMode === "env"
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                Environments
              </button>
              <button
                onClick={() => setEnvSubMode("globals")}
                className={`rounded py-1 font-medium ${
                  envSubMode === "globals"
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                Globals ({globals.values.length})
              </button>
            </div>

            {envSubMode === "env" ? (
              <>
                <div className="flex items-center gap-1">
                  <select
                    value={activeEnvironmentId ?? ""}
                    onChange={(e) => setActiveEnvironmentId(e.target.value || null)}
                    className="min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2 py-1 text-xs outline-none"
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
                    className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  >
                    {showSecrets ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {activeEnv && (
                    <>
                      <button
                        onClick={() => void duplicateEnvironment(activeEnvIdx)}
                        title="Duplicate Environment"
                        className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          openConfirmDialog({
                            title: "Delete Environment",
                            message: `Delete environment "${activeEnv.environment.name}" from disk?`,
                            confirmLabel: "Delete",
                            danger: true,
                            onConfirm: () => deleteEnvironment(activeEnvIdx),
                          })
                        }
                        title="Delete Environment"
                        className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>

                {activeEnv && (
                  <div className="space-y-1">
                    {activeEnv.environment.values
                      .filter(
                        (v) =>
                          !sidebarSearch.trim() ||
                          v.key.toLowerCase().includes(sidebarSearch.toLowerCase())
                      )
                      .map((v, vIdx) => (
                        <div key={vIdx} className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={v.enabled}
                            onChange={(e) => {
                              const next = [...activeEnv.environment.values];
                              next[vIdx] = { ...v, enabled: e.target.checked };
                              void updateEnvironment(activeEnvIdx, {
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
                              void updateEnvironment(activeEnvIdx, {
                                ...activeEnv.environment,
                                values: next,
                              });
                            }}
                            placeholder="key"
                            className="w-20 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-1.5 py-0.5 font-mono-code text-[11px]"
                          />
                          <input
                            type={
                              v.var_type === "secret" && !showSecrets
                                ? "password"
                                : "text"
                            }
                            value={v.value}
                            onChange={(e) => {
                              const next = [...activeEnv.environment.values];
                              next[vIdx] = { ...v, value: e.target.value };
                              void updateEnvironment(activeEnvIdx, {
                                ...activeEnv.environment,
                                values: next,
                              });
                            }}
                            placeholder="value"
                            className="min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-1.5 py-0.5 font-mono-code text-[11px]"
                          />
                          <button
                            onClick={() => {
                              const next = [...activeEnv.environment.values];
                              next[vIdx] = {
                                ...v,
                                var_type:
                                  v.var_type === "secret" ? "default" : "secret",
                              };
                              void updateEnvironment(activeEnvIdx, {
                                ...activeEnv.environment,
                                values: next,
                              });
                            }}
                            title={
                              v.var_type === "secret"
                                ? "Marked as secret (click for default)"
                                : "Default (click to mark secret)"
                            }
                            className={`rounded px-1 py-0.5 text-[10px] ${
                              v.var_type === "secret"
                                ? "bg-amber-500/15 text-amber-400"
                                : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                            }`}
                          >
                            {v.var_type === "secret" ? "SEC" : "TXT"}
                          </button>
                          <button
                            onClick={() => {
                              const next = activeEnv.environment.values.filter(
                                (_, i) => i !== vIdx
                              );
                              void updateEnvironment(activeEnvIdx, {
                                ...activeEnv.environment,
                                values: next,
                              });
                            }}
                            className="rounded p-0.5 text-[var(--text-muted)] hover:text-rose-500"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    <button
                      onClick={() => {
                        const next = [
                          ...activeEnv.environment.values,
                          {
                            key: "",
                            value: "",
                            var_type: "default" as const,
                            enabled: true,
                          },
                        ];
                        void updateEnvironment(activeEnvIdx, {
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
              </>
            ) : (
              <div className="space-y-1">
                {globals.values.map((v, vIdx) => (
                  <div key={vIdx} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={v.enabled}
                      onChange={(e) => {
                        const next = [...globals.values];
                        next[vIdx] = { ...v, enabled: e.target.checked };
                        void updateGlobals({ ...globals, values: next });
                      }}
                    />
                    <input
                      value={v.key}
                      onChange={(e) => {
                        const next = [...globals.values];
                        next[vIdx] = { ...v, key: e.target.value };
                        void updateGlobals({ ...globals, values: next });
                      }}
                      placeholder="key"
                      className="w-20 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-1.5 py-0.5 font-mono-code text-[11px]"
                    />
                    <input
                      value={v.value}
                      onChange={(e) => {
                        const next = [...globals.values];
                        next[vIdx] = { ...v, value: e.target.value };
                        void updateGlobals({ ...globals, values: next });
                      }}
                      placeholder="value"
                      className="min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-1.5 py-0.5 font-mono-code text-[11px]"
                    />
                    <button
                      onClick={() => {
                        const next = globals.values.filter((_, i) => i !== vIdx);
                        void updateGlobals({ ...globals, values: next });
                      }}
                      className="rounded p-0.5 text-[var(--text-muted)] hover:text-rose-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                <button
                  onClick={() =>
                    void updateGlobals({
                      ...globals,
                      values: [
                        ...globals.values,
                        { key: "", value: "", var_type: "default", enabled: true },
                      ],
                    })
                  }
                  className="mt-1 flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add Global Variable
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
                  <div
                    key={h.id}
                    className="group flex items-center justify-between rounded px-2 py-1.5 hover:bg-[var(--bg-hover)]"
                  >
                    <button
                      onClick={() => {
                        try {
                          const spec = JSON.parse(h.request_json);
                          addTab(spec);
                        } catch {
                          // ignore malformed history
                        }
                      }}
                      className="flex min-w-0 flex-1 flex-col text-left"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span
                          className={`font-mono-code font-bold ${methodBadgeColor(
                            h.method
                          )}`}
                        >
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
                    <button
                      onClick={() => void deleteHistoryItem(h.id)}
                      className="ml-1 hidden rounded p-1 text-[var(--text-muted)] hover:text-rose-500 group-hover:block"
                      title="Delete History Entry"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))
            )}
          </div>
        )}
      </div>

      {/* Floating Context Menu */}
      {menuState && (
        <div
          style={{ left: menuState.x, top: menuState.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[70] w-48 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1 text-xs shadow-2xl"
        >
          {menuState.target.kind === "collection" && (
            <>
              <button
                onClick={() => {
                  openRunnerModal(menuState.target.colIdx);
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-medium text-emerald-500 hover:bg-[var(--bg-hover)]"
              >
                <Play className="h-3.5 w-3.5" /> Run Collection
              </button>
              <button
                onClick={() => {
                  void createRequestInCollection(menuState.target.colIdx);
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <FilePlus2 className="h-3.5 w-3.5" /> New Request
              </button>
              <button
                onClick={() => {
                  void createFolderInCollection(
                    menuState.target.colIdx,
                    undefined,
                    "New Folder"
                  );
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <FolderPlus className="h-3.5 w-3.5" /> New Folder
              </button>
              <button
                onClick={() => {
                  setCollectionSettingsIdx(menuState.target.colIdx);
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <Settings2 className="h-3.5 w-3.5" /> Auth &amp; Variables
              </button>
              <button
                onClick={() => {
                  const col = collections[menuState.target.colIdx];
                  if (col) {
                    setRenamingColIdx(menuState.target.colIdx);
                    setRenameDraft(col.collection.info.name);
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <Edit3 className="h-3.5 w-3.5" /> Rename
              </button>
              <button
                onClick={() => {
                  void duplicateCollection(menuState.target.colIdx);
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5" /> Duplicate
              </button>
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <button
                onClick={() => {
                  const idx = menuState.target.colIdx;
                  const name = collections[idx]?.collection.info.name ?? "Collection";
                  setMenuState(null);
                  openConfirmDialog({
                    title: "Delete Collection",
                    message: `Are you sure you want to delete "${name}" and remove its .postman_collection.json file?`,
                    confirmLabel: "Delete",
                    danger: true,
                    onConfirm: () => deleteCollection(idx),
                  });
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-500 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete Collection
              </button>
            </>
          )}

          {menuState.target.kind === "folder" && (
            <>
              <button
                onClick={() => {
                  if (menuState.target.kind === "folder") {
                    openRunnerModal(
                      menuState.target.colIdx,
                      menuState.target.item.id
                    );
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-medium text-emerald-500 hover:bg-[var(--bg-hover)]"
              >
                <Play className="h-3.5 w-3.5" /> Run Folder
              </button>
              <button
                onClick={() => {
                  if (menuState.target.kind === "folder") {
                    void createRequestInCollection(
                      menuState.target.colIdx,
                      menuState.target.item.id
                    );
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <FilePlus2 className="h-3.5 w-3.5" /> New Request Inside
              </button>
              <button
                onClick={() => {
                  if (menuState.target.kind === "folder") {
                    void createFolderInCollection(
                      menuState.target.colIdx,
                      menuState.target.item.id,
                      "Subfolder"
                    );
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <FolderPlus className="h-3.5 w-3.5" /> New Subfolder
              </button>
              <button
                onClick={() => {
                  if (menuState.target.kind === "folder") {
                    setRenamingId(menuState.target.item.id || null);
                    setRenameDraft(menuState.target.item.name);
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <Edit3 className="h-3.5 w-3.5" /> Rename Folder
              </button>
              <button
                onClick={() => {
                  if (menuState.target.kind === "folder" && menuState.target.item.id) {
                    void duplicateItemInCollection(
                      menuState.target.colIdx,
                      menuState.target.item.id
                    );
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5" /> Duplicate Folder
              </button>
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <button
                onClick={() => {
                  if (menuState.target.kind === "folder" && menuState.target.item.id) {
                    const { colIdx, item } = menuState.target;
                    setMenuState(null);
                    openConfirmDialog({
                      title: "Delete Folder",
                      message: `Delete folder "${item.name}" and all requests inside it?`,
                      confirmLabel: "Delete",
                      danger: true,
                      onConfirm: () => deleteItemInCollection(colIdx, item.id!),
                    });
                  }
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-500 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete Folder
              </button>
            </>
          )}

          {menuState.target.kind === "request" && (
            <>
              <button
                onClick={() => {
                  if (menuState.target.kind === "request" && menuState.target.item.id) {
                    void addBlankExample(menuState.target.colIdx, menuState.target.item.id);
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <Bookmark className="h-3.5 w-3.5" /> Add Blank Example
              </button>
              <button
                onClick={async () => {
                  if (menuState.target.kind === "request") {
                    const spec = postmanItemToRequestSpec(menuState.target.item);
                    const curl = await generateCurlCommand(
                      spec,
                      getActiveVariables(menuState.target.colIdx)
                    );
                    await navigator.clipboard.writeText(curl);
                    showToast("Copied cURL to clipboard");
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5" /> Copy as cURL
              </button>
              <button
                onClick={() => {
                  if (menuState.target.kind === "request") {
                    setRenamingId(menuState.target.item.id || null);
                    setRenameDraft(menuState.target.item.name);
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <Edit3 className="h-3.5 w-3.5" /> Rename
              </button>
              <button
                onClick={() => {
                  if (menuState.target.kind === "request" && menuState.target.item.id) {
                    void duplicateItemInCollection(
                      menuState.target.colIdx,
                      menuState.target.item.id
                    );
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5" /> Duplicate
              </button>
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <button
                onClick={() => {
                  if (menuState.target.kind === "request" && menuState.target.item.id) {
                    const { colIdx, item } = menuState.target;
                    setMenuState(null);
                    openConfirmDialog({
                      title: "Delete Request",
                      message: `Delete request "${item.name}" from collection?`,
                      confirmLabel: "Delete",
                      danger: true,
                      onConfirm: () => deleteItemInCollection(colIdx, item.id!),
                    });
                  }
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-500 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete Request
              </button>
            </>
          )}

          {menuState.target.kind === "example" && (
            <>
              <button
                onClick={() => {
                  if (menuState.target.kind === "example") {
                    replayExampleToRequest(menuState.target.ex);
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <FilePlus2 className="h-3.5 w-3.5" /> Try in New Tab
              </button>
              <button
                onClick={() => {
                  if (
                    menuState.target.kind === "example" &&
                    menuState.target.parentItem.id
                  ) {
                    void duplicateExample(
                      menuState.target.colIdx,
                      menuState.target.parentItem.id,
                      menuState.target.ex.id
                    );
                  }
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5" /> Duplicate Example
              </button>
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <button
                onClick={() => {
                  if (
                    menuState.target.kind === "example" &&
                    menuState.target.parentItem.id
                  ) {
                    const { colIdx, parentItem, ex } = menuState.target;
                    setMenuState(null);
                    openConfirmDialog({
                      title: "Delete Saved Example",
                      message: `Delete saved example "${ex.name}"?`,
                      confirmLabel: "Delete",
                      danger: true,
                      onConfirm: () => deleteExample(colIdx, parentItem.id!, ex.id),
                    });
                  }
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-500 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete Example
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
