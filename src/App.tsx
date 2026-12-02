import { useEffect, useRef, useState } from "react";
import {
  Bookmark,
  Columns2,
  Download,
  FileCheck2,
  FolderOpen,
  Moon,
  PanelLeft,
  Play,
  Plus,
  Rows2,
  Save,
  Send,
  Server,
  Sparkles,
  Sun,
  Upload,
  X,
} from "lucide-react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useAppStore } from "@/stores/appStore";
import type { HttpMethod } from "@/types/postlite";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { RequestPane } from "@/components/request/RequestPane";
import { ResponsePane } from "@/components/response/ResponsePane";
import { ImportExportModal } from "@/components/modals/ImportExportModal";
import { EvidenceStudioModal } from "@/components/evidence/EvidenceStudioModal";
import { CommandPalette } from "@/components/modals/CommandPalette";
import { ConfirmDialog } from "@/components/modals/ConfirmDialog";
import { CollectionSettingsModal } from "@/components/modals/CollectionSettingsModal";
import { RunnerModal } from "@/components/modals/RunnerModal";
import { MockServerModal } from "@/components/modals/MockServerModal";
import { VariableInput } from "@/components/common/VariableInput";
import {
  getSavedSplashStyle,
  saveSplashStyle,
  SplashScreen,
  type SplashStyle,
} from "@/components/common/SplashScreen";
import postliteLogo from "@/assets/postlite_logo.png";
import qubaLabsLogo from "@/assets/qubalabs_logo.png";
import { isTauriRuntime, parseCurlCommand } from "@/lib/ipc";
import { splitBaseUrlAndQueryParams } from "@/lib/variables";

const METHODS: HttpMethod[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
];

const METHOD_COLORS: Record<HttpMethod, string> = {
  GET: "text-emerald-500",
  POST: "text-amber-500",
  PUT: "text-sky-500",
  PATCH: "text-violet-500",
  DELETE: "text-rose-500",
  HEAD: "text-teal-500",
  OPTIONS: "text-slate-400",
};

export function App() {
  const {
    theme,
    setTheme,
    sidebarOpen,
    toggleSidebar,
    environments,
    activeEnvironmentId,
    setActiveEnvironmentId,
    collections,
    workspaceRoot,
    switchWorkspace,
    openRunnerModal,
    tabs,
    activeTabId,
    addTab,
    closeTab,
    setActiveTab,
    updateActiveSpec,
    sendActiveRequest,
    saveActiveRequestToCollection,
    openSavedExampleTab,
    initWorkspace,
    setImportExportOpen,
    setEvidenceStudioOpen,
    setCommandPaletteOpen,
    toastMessage,
    showToast,
  } = useAppStore();

  const [splashStyle, setSplashStyle] = useState<SplashStyle>(() =>
    getSavedSplashStyle()
  );
  const [showSplash, setShowSplash] = useState<boolean>(
    () => getSavedSplashStyle() !== "off"
  );
  const [sidebarWidth, setSidebarWidth] = useState(264);
  const [splitRatio, setSplitRatio] = useState(48); // % for request pane
  const [splitDirection, setSplitDirection] = useState<"rows" | "cols">("rows");
  const [examplesDropdownOpen, setExamplesDropdownOpen] = useState(false);
  const [mockOpen, setMockOpen] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const activeEnv = environments.find(
    (e) => e.environment.id === activeEnvironmentId
  );

  useEffect(() => {
    void initWorkspace();
  }, [initWorkspace]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "Enter") {
        e.preventDefault();
        void sendActiveRequest();
      } else if (e.ctrlKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveActiveRequestToCollection();
      } else if (e.ctrlKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      } else if (e.ctrlKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        addTab();
      } else if (e.ctrlKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        closeTab(activeTabId);
      } else if (e.ctrlKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        setEvidenceStudioOpen(true);
      } else if (e.ctrlKey && e.key.toLowerCase() === "i") {
        e.preventDefault();
        setImportExportOpen(true, "import");
      } else if (e.ctrlKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTabId,
    addTab,
    closeTab,
    saveActiveRequestToCollection,
    sendActiveRequest,
    setCommandPaletteOpen,
    setEvidenceStudioOpen,
    setImportExportOpen,
    toggleSidebar,
  ]);

  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(460, Math.max(200, startW + (ev.clientX - startX)));
      setSidebarWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startSplitResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const pct =
        splitDirection === "rows"
          ? ((ev.clientY - rect.top) / rect.height) * 100
          : ((ev.clientX - rect.left) / rect.width) * 100;
      setSplitRatio(Math.min(78, Math.max(22, pct)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleUrlPaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text").trim();
    if (text.toLowerCase().startsWith("curl ")) {
      e.preventDefault();
      try {
        const parsed = await parseCurlCommand(text);
        updateActiveSpec({
          method: parsed.method,
          url: parsed.url,
          headers: parsed.headers,
          body: parsed.body,
          auth: parsed.auth,
          settings: parsed.settings,
        });
        showToast("Parsed cURL command into current request");
      } catch (err) {
        showToast(String(err));
      }
    }
  };

  return (
    <div className="bento-ambient-bg flex h-screen w-screen flex-col gap-2 p-2 text-[var(--text-primary)]">
      {showSplash && (
        <SplashScreen style={splashStyle} onDone={() => setShowSplash(false)} />
      )}

      {/* Top Toolbar */}
      <header className="bento-panel flex h-11 shrink-0 items-center justify-between px-3">
        <div className="flex items-center gap-2">
          <button
            onClick={toggleSidebar}
            title="Toggle Sidebar (Ctrl+B)"
            className="rounded-xl p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <img src={postliteLogo} alt="PostLite" className="h-5 w-5 rounded-lg" />
          <span className="font-semibold tracking-tight">PostLite</span>
          <button
            onClick={() => setCommandPaletteOpen(true)}
            className="ml-2 hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-[11px] text-[var(--text-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:inline-block"
          >
            Search / Commands (Ctrl+K)
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div
            className="hidden items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] md:flex"
            title="Splash Screen Style"
          >
            <Sparkles className="h-3 w-3 text-cyan-400" />
            <select
              value={splashStyle}
              onChange={(e) => {
                const next = e.target.value as SplashStyle;
                setSplashStyle(next);
                saveSplashStyle(next);
                if (next !== "off") setShowSplash(true);
              }}
              className="bg-transparent text-[11px] outline-none"
            >
              <option value="cyber" className="bg-[var(--bg-surface)]">
                Splash: QubaLabs Cyber
              </option>
              <option value="fluent" className="bg-[var(--bg-surface)]">
                Splash: Fluent Glass
              </option>
              <option value="minimal" className="bg-[var(--bg-surface)]">
                Splash: Minimal Fast
              </option>
              <option value="off" className="bg-[var(--bg-surface)]">
                Splash: Off
              </option>
            </select>
          </div>

          <select
            value={activeEnvironmentId ?? ""}
            onChange={(e) => setActiveEnvironmentId(e.target.value || null)}
            className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-xs outline-none"
            title="Active Environment"
          >
            <option value="">No Environment</option>
            {environments.map((ef) => (
              <option key={ef.environment.id} value={ef.environment.id}>
                Env: {ef.environment.name}
              </option>
            ))}
          </select>

          <button
            onClick={() => setImportExportOpen(true, "import")}
            className="flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            title="Import Postman Collection / Environment / cURL (Ctrl+I)"
          >
            <Upload className="h-3.5 w-3.5" />
            Import
          </button>
          <button
            onClick={() => setImportExportOpen(true, "export")}
            className="flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            title="Export Collection / Environment"
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
          {collections.length > 0 && (
            <>
              <button
                onClick={() => setMockOpen(true)}
                className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-cyan-400 hover:bg-[var(--bg-hover)]"
                title="Local Mock Server from Saved Examples"
              >
                <Server className="h-3.5 w-3.5" />
                Mock
              </button>
              <button
                onClick={() =>
                  openRunnerModal(activeTab.collectionIndex ?? 0)
                }
                className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-emerald-500 hover:bg-[var(--bg-hover)]"
                title="Run Collection & Generate Batch Evidence"
              >
                <Play className="h-3.5 w-3.5" />
                Runner
              </button>
            </>
          )}
          <button
            onClick={() =>
              setSplitDirection((d) => (d === "rows" ? "cols" : "rows"))
            }
            title="Toggle Horizontal / Vertical Split"
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {splitDirection === "rows" ? (
              <Columns2 className="h-4 w-4" />
            ) : (
              <Rows2 className="h-4 w-4" />
            )}
          </button>
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            title="Toggle Light/Dark Theme"
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </div>
      </header>

      {/* Main 3-Pane Body */}
      <div className="flex min-h-0 flex-1 gap-2">
        {sidebarOpen && (
          <>
            <div
              style={{ width: sidebarWidth }}
              className="bento-panel shrink-0 overflow-hidden"
            >
              <Sidebar />
            </div>
            <div
              onMouseDown={startSidebarResize}
              className="w-1 shrink-0 cursor-col-resize rounded-full bg-transparent transition hover:bg-[var(--accent)]/60"
              title="Drag to resize sidebar"
            />
          </>
        )}

        <main className="flex min-w-0 flex-1 flex-col gap-2">
          {/* Top Workspace Card: Tab Bar + Request Title + URL Bar */}
          <div className="bento-panel flex shrink-0 flex-col overflow-hidden">
            {/* Tab Bar */}
            <div className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--border-subtle)] px-2">
              {tabs.map((tab) => {
                const isActive = tab.id === activeTabId;
                return (
                  <div
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`group flex h-7 max-w-[220px] cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-xs transition ${
                      isActive
                        ? "border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <span
                      className={`font-mono-code text-[10px] font-bold ${
                        METHOD_COLORS[tab.spec.method]
                      }`}
                    >
                      {tab.spec.method}
                    </span>
                    <span className="truncate">
                      {tab.title}
                      {tab.isDirty ? " •" : ""}
                    </span>
                    {tabs.length > 1 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          closeTab(tab.id);
                        }}
                        className="ml-1 rounded-full p-0.5 opacity-60 hover:bg-[var(--bg-hover)] hover:opacity-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
              <button
                onClick={() => addTab()}
                title="New Request Tab (Ctrl+T)"
                className="ml-1 rounded-xl p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Request Title + URL Bar */}
            <div className="flex shrink-0 flex-col gap-1.5 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <input
                    value={activeTab.spec.name}
                    onChange={(e) => updateActiveSpec({ name: e.target.value })}
                    className="w-64 rounded-lg border border-transparent bg-transparent px-2 py-0.5 text-xs font-semibold outline-none transition focus:border-[var(--border-strong)] focus:bg-[var(--bg-base)]/70"
                    placeholder="Request Name"
                  />
                  {activeTab.kind === "example" && (
                    <span className="rounded-full bg-[var(--accent)]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                      Saved Example View
                    </span>
                  )}
                </div>

                {activeTab.examples.length > 0 && (
                  <div className="relative">
                    <button
                      onClick={() => setExamplesDropdownOpen(!examplesDropdownOpen)}
                      className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] transition hover:bg-[var(--bg-hover)]"
                    >
                      <Bookmark className="h-3 w-3 text-[var(--accent)]" />
                      Examples ({activeTab.examples.length})
                    </button>
                    {examplesDropdownOpen && (
                      <div className="bento-panel absolute right-0 top-full z-50 mt-1.5 w-64 py-1 text-xs shadow-2xl">
                        {activeTab.examples.map((ex) => (
                          <button
                            key={ex.id}
                            onClick={() => {
                              const col =
                                activeTab.collectionIndex !== undefined
                                  ? collections[activeTab.collectionIndex]
                                  : undefined;
                              const parentItem = col?.collection.item.find(
                                (i) => i.id === activeTab.spec.id
                              ) ?? {
                                id: activeTab.spec.id,
                                name: activeTab.spec.name,
                                response: [],
                              };
                              openSavedExampleTab(
                                activeTab.collectionIndex ?? 0,
                                parentItem,
                                ex
                              );
                              setExamplesDropdownOpen(false);
                            }}
                            className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                          >
                            <span className="truncate">{ex.name}</span>
                            <span className="font-mono-code text-[10px] text-emerald-400">
                              {ex.response.status_code}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="flex flex-1 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-base)]/75 transition focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent)]/20">
                  <select
                    value={activeTab.spec.method}
                    onChange={(e) =>
                      updateActiveSpec({ method: e.target.value as HttpMethod })
                    }
                    className={`h-8 bg-transparent px-3 font-mono-code text-xs font-bold outline-none ${
                      METHOD_COLORS[activeTab.spec.method]
                    }`}
                  >
                    {METHODS.map((m) => (
                      <option
                        key={m}
                        value={m}
                        className="bg-[var(--bg-base)] text-[var(--text-primary)]"
                      >
                        {m}
                      </option>
                    ))}
                  </select>
                  <div className="h-5 w-px bg-[var(--border-subtle)]" />
                  <VariableInput
                    value={activeTab.spec.url}
                    onChange={(url) => updateActiveSpec({ url })}
                    onPaste={async (e) => {
                      const text = e.clipboardData.getData("text").trim();
                      if (text.toLowerCase().startsWith("curl ")) {
                        await handleUrlPaste(e);
                        return;
                      }
                      const split = splitBaseUrlAndQueryParams(text);
                      if (split) {
                        e.preventDefault();
                        updateActiveSpec({
                          url: split.baseUrl,
                          query_params: [
                            ...activeTab.spec.query_params.filter((q) => q.key.trim() !== ""),
                            ...split.params,
                          ],
                        });
                        showToast(`Synced ${split.params.length} query param(s) to Params tab`);
                      }
                    }}
                    collectionIndex={activeTab.collectionIndex}
                    placeholder="Enter URL or paste cURL command (supports {{variables}})"
                    className="h-8 flex-1"
                    inputClassName="px-3"
                  />
                  {activeTab.spec.url.includes("?") && (
                    <button
                      type="button"
                      onClick={() => {
                        const split = splitBaseUrlAndQueryParams(activeTab.spec.url);
                        if (split) {
                          updateActiveSpec({
                            url: split.baseUrl,
                            query_params: [
                              ...activeTab.spec.query_params.filter((q) => q.key.trim() !== ""),
                              ...split.params,
                            ],
                          });
                          showToast(`Moved ${split.params.length} query param(s) to Params tab`);
                        }
                      }}
                      className="mr-1.5 rounded-lg bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--bg-hover)]"
                      title="Move ?query=params into Params tab"
                    >
                      Sync ?
                    </button>
                  )}
                </div>

                <button
                  onClick={() => void sendActiveRequest()}
                  disabled={activeTab.isSending}
                  className="flex h-8 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-4 text-xs font-semibold text-slate-950 shadow-[0_0_18px_rgba(16,185,129,0.3)] transition hover:brightness-110 disabled:opacity-60"
                  title="Send Request (Ctrl+Enter)"
                >
                  <Send className="h-3.5 w-3.5" />
                  {activeTab.isSending ? "Sending..." : "Send"}
                </button>

                <button
                  onClick={() => void saveActiveRequestToCollection()}
                  className="flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
                  title="Save Request to Collection (Ctrl+S)"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save
                </button>

                <button
                  onClick={() => setEvidenceStudioOpen(true)}
                  disabled={!activeTab.response && activeTab.examples.length === 0}
                  className="flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)] disabled:opacity-40"
                  title="Open Evidence Studio (Ctrl+E)"
                >
                  <FileCheck2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Create Evidence
                </button>
              </div>
            </div>
          </div>

          {/* Resizable Split Request / Response Bento Cards */}
          <div
            ref={splitContainerRef}
            className={`flex min-h-0 flex-1 gap-2 ${
              splitDirection === "rows" ? "flex-col" : "flex-row"
            }`}
          >
            <div
              style={
                splitDirection === "rows"
                  ? { height: `${splitRatio}%` }
                  : { width: `${splitRatio}%` }
              }
              className="bento-panel flex min-h-0 min-w-0 flex-col overflow-hidden"
            >
              <RequestPane />
            </div>
            <div
              onMouseDown={startSplitResize}
              className={
                splitDirection === "rows"
                  ? "h-1 shrink-0 cursor-row-resize rounded-full bg-transparent transition hover:bg-[var(--accent)]/60"
                  : "w-1 shrink-0 cursor-col-resize rounded-full bg-transparent transition hover:bg-[var(--accent)]/60"
              }
              title="Drag to resize Request / Response panes"
            />
            <div className="bento-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              <ResponsePane />
            </div>
          </div>
        </main>
      </div>

      {/* Bottom Status Bar */}
      <footer className="bento-panel flex h-7 shrink-0 items-center justify-between rounded-xl px-3 text-[11px] text-[var(--text-secondary)]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="shrink-0">
            Env:{" "}
            <strong className="text-[var(--text-primary)]">
              {activeEnv?.environment.name ?? "No Environment"}
            </strong>
          </span>
          <button
            onClick={async () => {
              if (!isTauriRuntime()) {
                showToast("Workspace folder switching requires desktop runtime");
                return;
              }
              const selected = await openDialog({ directory: true, multiple: false });
              if (typeof selected === "string" && selected) {
                await switchWorkspace(selected);
              }
            }}
            className="flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            title={`Switch Workspace Folder (${workspaceRoot})`}
          >
            <FolderOpen className="h-3 w-3 shrink-0 text-[var(--accent)]" />
            <span className="truncate max-w-[260px]">
              Workspace: {workspaceRoot || "Default"}
            </span>
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-2 tabular-nums text-[var(--text-muted)]">
          <span>Offline-First • Native Rust Engine</span>
          <span>•</span>
          <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <img src={qubaLabsLogo} alt="QubaLabs" className="h-3.5 w-3.5 rounded-sm" />
            Published by <strong className="text-[var(--text-primary)]">QubaLabs</strong>
          </span>
        </div>
      </footer>

      {toastMessage && (
        <div className="fixed bottom-9 right-4 z-50 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium shadow-lg">
          {toastMessage}
        </div>
      )}

      <ImportExportModal />
      <EvidenceStudioModal />
      <CommandPalette />
      <CollectionSettingsModal />
      <RunnerModal />
      <MockServerModal open={mockOpen} onClose={() => setMockOpen(false)} />
      <ConfirmDialog />
    </div>
  );
}

export default App;
