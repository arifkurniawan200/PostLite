import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  ListTree,
  ShieldCheck,
  Table2,
  X,
} from "lucide-react";
import { save } from "@tauri-apps/plugin-dialog";
import { useAppStore } from "@/stores/appStore";
import {
  buildEvidence,
  exportEvidenceDocx,
  exportEvidenceMarkdown,
  exportEvidenceRichHtml,
  exportEvidenceXlsx,
  isTauriRuntime,
} from "@/lib/ipc";
import { renderEvidencePngBlob } from "@/lib/pngCard";
import type {
  DataDictionaryRow,
  EvidenceDocument,
  EvidenceScenarioInput,
} from "@/types/postlite";

function EditableDictionaryTable({
  title,
  requestId,
  scope,
  rows,
  viewMode,
  newFields,
  onDescriptionChange,
}: {
  title: string;
  requestId: string;
  scope: "query" | "path" | "request" | "response";
  rows: DataDictionaryRow[];
  viewMode: "flat" | "tree";
  newFields?: Set<string>;
  onDescriptionChange: (key: string, val: string) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  if (rows.length === 0) return null;

  const newCount = rows.filter((r) => newFields?.has(r.field_path)).length;

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between bg-[var(--bg-elevated)]/70 px-3 py-2 text-left transition hover:bg-[var(--bg-hover)]"
      >
        <div className="flex items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          )}
          <h4 className="text-xs font-semibold text-[var(--text-primary)]">{title}</h4>
          {newCount > 0 && (
            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
              +{newCount} NEW
            </span>
          )}
        </div>
        <span className="text-[11px] text-[var(--text-muted)]">
          {rows.length} item{rows.length > 1 ? "s" : ""} found
        </span>
      </button>

      {expanded && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-[var(--bg-base)]/40 text-[11px] text-[var(--text-secondary)]">
              <tr>
                <th className="w-8 border-b border-[var(--border-subtle)] px-2.5 py-1.5">#</th>
                <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">
                  {viewMode === "flat" ? "Field Path" : "Field (Tree)"}
                </th>
                <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">Type</th>
                <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">Format</th>
                <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">Info</th>
                <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">Sample Value</th>
                <th className="min-w-[200px] border-b border-[var(--border-subtle)] px-2.5 py-1.5">
                  Description (Editable)
                </th>
                <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5 text-right">
                  Tags
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const descKey = `${requestId}::${scope}::${r.field_path}`;
                const isNew = Boolean(newFields?.has(r.field_path));
                const isMasked =
                  r.sample_value.includes("***") ||
                  r.sample_value.includes("••••") ||
                  /password|secret|token|pin|otp|api_key/i.test(r.field_path);

                return (
                  <tr
                    key={r.field_path}
                    className={`hover:bg-[var(--bg-hover)] ${isNew ? "bg-emerald-500/5" : ""}`}
                  >
                    <td className="border-b border-[var(--border-subtle)] px-2.5 py-1.5 tabular-nums text-[11px] text-[var(--text-muted)]">
                      {r.index}
                    </td>
                    <td className="border-b border-[var(--border-subtle)] px-2.5 py-1.5 font-mono-code text-[11px] text-[var(--accent)]">
                      {viewMode === "tree" ? (
                        <span style={{ paddingLeft: `${r.depth * 14}px` }}>
                          {r.depth > 0 ? "└─ " : ""}
                          {r.key}
                        </span>
                      ) : (
                        r.field_path
                      )}
                    </td>
                    <td className="border-b border-[var(--border-subtle)] px-2.5 py-1.5 font-mono-code text-[11px] text-violet-400">
                      {r.data_type}
                    </td>
                    <td className="border-b border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                      {r.detected_format}
                    </td>
                    <td className="border-b border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-muted)]">
                      {r.nullable_info}
                    </td>
                    <td className="max-w-[200px] truncate border-b border-[var(--border-subtle)] px-2.5 py-1.5 font-mono-code text-[11px] text-[var(--text-secondary)]">
                      {r.sample_value}
                    </td>
                    <td className="border-b border-[var(--border-subtle)] px-1.5 py-1">
                      <input
                        defaultValue={r.description || (isNew ? "[NEW]" : "")}
                        onBlur={(e) => onDescriptionChange(descKey, e.target.value)}
                        placeholder="Add description..."
                        className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1 text-xs outline-none transition hover:border-[var(--border-subtle)] focus:border-[var(--accent)] focus:bg-[var(--bg-base)]"
                      />
                    </td>
                    <td className="border-b border-[var(--border-subtle)] px-2.5 py-1.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {isNew && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono-code text-[9px] font-semibold text-emerald-400">
                            [NEW]
                          </span>
                        )}
                        {isMasked && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono-code text-[9px] font-semibold text-rose-400">
                            [MASKED]
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function EvidenceStudioModal() {
  const {
    evidenceStudioOpen,
    setEvidenceStudioOpen,
    batchEvidence,
    tabs,
    activeTabId,
    environments,
    activeEnvironmentId,
    markedNewFields,
    getActiveVariables,
    updateFieldDescription,
    theme,
    showToast,
  } = useAppStore();

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const activeEnv = environments.find(
    (e) => e.environment.id === activeEnvironmentId
  );

  const [includeLive, setIncludeLive] = useState(true);
  const [selectedExampleIds, setSelectedExampleIds] = useState<string[]>([]);
  const [maskEnabled, setMaskEnabled] = useState(true);
  const [smartTruncate, setSmartTruncate] = useState(3);
  const [includeHeaders, setIncludeHeaders] = useState(true);
  const [includeCurl, setIncludeCurl] = useState(true);
  const [viewMode, setViewMode] = useState<"flat" | "tree">("flat");

  const [testCaseId, setTestCaseId] = useState("");
  const [testerName, setTesterName] = useState("");
  const [verdict, setVerdict] = useState("");
  const [doc, setDoc] = useState<EvidenceDocument | null>(null);
  const [building, setBuilding] = useState(false);

  const scenarioInputs = useMemo<EvidenceScenarioInput[]>(() => {
    if (batchEvidence && batchEvidence.scenarios.length > 0) {
      return batchEvidence.scenarios;
    }
    const list: EvidenceScenarioInput[] = [];
    if (includeLive && activeTab.response) {
      list.push({
        scenario_name:
          activeTab.kind === "example"
            ? activeTab.title
            : `Live Execution (${activeTab.response.status_code})`,
        request: activeTab.spec,
        response: activeTab.response,
        assertions: activeTab.assertions,
      });
    }
    for (const ex of activeTab.examples) {
      if (selectedExampleIds.includes(ex.id)) {
        list.push({
          scenario_name: ex.name,
          request: ex.original_request,
          response: ex.response,
          assertions: [],
        });
      }
    }
    return list;
  }, [
    batchEvidence,
    includeLive,
    activeTab.response,
    activeTab.spec,
    activeTab.assertions,
    activeTab.examples,
    activeTab.kind,
    activeTab.title,
    selectedExampleIds,
  ]);

  const docTitle = batchEvidence?.title || activeTab.spec.name || activeTab.title;

  useEffect(() => {
    if (!evidenceStudioOpen || scenarioInputs.length === 0) {
      setDoc(null);
      return;
    }
    let cancelled = false;
    setBuilding(true);
    buildEvidence(docTitle, scenarioInputs, {
      metadata: {
        test_case_id: testCaseId || null,
        tester_name: testerName || null,
        environment_name: activeEnv?.environment.name || null,
        verdict: verdict || null,
        notes: null,
      },
      masking: {
        enabled: maskEnabled,
        partial_keys: [
          "authorization",
          "x-api-key",
          "api-key",
          "apikey",
          "cookie",
          "set-cookie",
        ],
        full_keys: [
          "password",
          "pin",
          "otp",
          "secret",
          "token",
          "access_token",
          "refresh_token",
          "cvv",
          "card_number",
        ],
      },
      smart_truncate_items: smartTruncate,
      include_headers: includeHeaders,
      include_curl: includeCurl,
      resolved_variables: getActiveVariables(activeTab.collectionIndex),
    })
      .then((built) => {
        if (!cancelled) setDoc(built);
      })
      .catch((err) => {
        console.error(err);
      })
      .finally(() => {
        if (!cancelled) setBuilding(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    evidenceStudioOpen,
    scenarioInputs,
    activeTab.spec.name,
    activeTab.title,
    testCaseId,
    testerName,
    verdict,
    activeEnv?.environment.name,
    maskEnabled,
    smartTruncate,
    includeHeaders,
    includeCurl,
    getActiveVariables,
  ]);

  if (!evidenceStudioOpen) return null;

  const isDark =
    theme === "dark" ||
    (theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  const handleCopyMarkdown = async () => {
    if (!doc) return;
    const md = await exportEvidenceMarkdown(doc);
    await navigator.clipboard.writeText(md);
    showToast("Copied Markdown Evidence to clipboard");
  };

  const handleCopyRichTable = async () => {
    if (!doc) return;
    const html = await exportEvidenceRichHtml(doc);
    const md = await exportEvidenceMarkdown(doc);
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([md], { type: "text/plain" }),
        }),
      ]);
    } else {
      await navigator.clipboard.writeText(html);
    }
    showToast("Copied Rich Table (ready to paste into Word / Excel / Notion)");
  };

  const handleSaveMarkdownFile = async () => {
    if (!doc) return;
    const md = await exportEvidenceMarkdown(doc);
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(doc.title || "evidence").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportDocx = async () => {
    if (!doc) return;
    if (!isTauriRuntime()) {
      showToast("DOCX export requires desktop runtime");
      return;
    }
    const outputPath = await save({
      defaultPath: `${(doc.title || "evidence").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.docx`,
      filters: [{ name: "Word Document", extensions: ["docx"] }],
    });
    if (!outputPath) return;
    await exportEvidenceDocx(doc, outputPath);
    showToast("Exported Word (.docx) Evidence successfully");
  };

  const handleExportXlsx = async () => {
    if (!doc) return;
    if (!isTauriRuntime()) {
      showToast("XLSX export requires desktop runtime");
      return;
    }
    const outputPath = await save({
      defaultPath: `${(doc.title || "evidence").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.xlsx`,
      filters: [{ name: "Excel Workbook", extensions: ["xlsx"] }],
    });
    if (!outputPath) return;
    await exportEvidenceXlsx(doc, outputPath);
    showToast("Exported Excel (.xlsx) Evidence successfully");
  };

  const handlePngAction = async (mode: "copy" | "save") => {
    if (!doc || doc.scenarios.length === 0) return;
    const blob = await renderEvidencePngBlob(doc.scenarios[0], {
      theme: isDark ? "dark" : "light",
      title: doc.title,
      environmentName: activeEnv?.environment.name,
      testCaseId: testCaseId || undefined,
    });
    if (mode === "copy" && typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      showToast("Copied PNG Evidence Card to clipboard");
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(doc.title || "evidence").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("Saved PNG Evidence Card");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="bento-panel relative flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden bg-[var(--bg-base)]/95 shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold">API Evidence Studio: QA Audit Sheet</h2>
            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-0.5 font-mono-code text-[10px] text-cyan-300">
              {activeTab.spec.method} {activeTab.spec.name}
            </span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
              {batchEvidence ? "Batch Audit" : doc ? `${doc.scenarios.length} Scenario Ready` : "Draft"}
            </span>
          </div>

          <button
            onClick={() => setEvidenceStudioOpen(false)}
            className="rounded-xl p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body Split */}
        <div className="flex min-h-0 flex-1">
          {/* Left Config */}
          <aside className="w-72 shrink-0 space-y-4 overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs">
            <div className="space-y-1.5">
              <div className="font-semibold text-[var(--text-primary)]">Sources</div>
              {batchEvidence ? (
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2 text-[11px] text-[var(--text-secondary)]">
                  Batch Run: <strong>{batchEvidence.scenarios.length}</strong> endpoint(s) included
                </div>
              ) : (
                <>
                  {activeTab.response && (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={includeLive}
                        onChange={(e) => setIncludeLive(e.target.checked)}
                      />
                      <span>Current Response ({activeTab.response.status_code})</span>
                    </label>
                  )}
                  {activeTab.examples.map((ex) => (
                    <label key={ex.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedExampleIds.includes(ex.id)}
                        onChange={(e) => {
                          if (e.target.checked)
                            setSelectedExampleIds([...selectedExampleIds, ex.id]);
                          else
                            setSelectedExampleIds(
                              selectedExampleIds.filter((id) => id !== ex.id)
                            );
                        }}
                      />
                      <span className="truncate">
                        Example: {ex.name} ({ex.response.status_code})
                      </span>
                    </label>
                  ))}
                </>
              )}
            </div>

            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
              <div className="font-semibold text-[var(--text-primary)]">
                Metadata (Optional)
              </div>
              <input
                value={testCaseId}
                onChange={(e) => setTestCaseId(e.target.value)}
                placeholder="Test Case ID (e.g. TC-001)"
                className="h-7 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2"
              />
              <input
                value={testerName}
                onChange={(e) => setTesterName(e.target.value)}
                placeholder="Tester / Author Name"
                className="h-7 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2"
              />
              <select
                value={verdict}
                onChange={(e) => setVerdict(e.target.value)}
                className="h-7 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2"
              >
                <option value="">Verdict: (None)</option>
                <option value="PASS">PASS</option>
                <option value="FAIL">FAIL</option>
                <option value="INFO">INFO</option>
              </select>
            </div>

            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
              <div className="font-semibold text-[var(--text-primary)]">
                Security &amp; Formatting
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={maskEnabled}
                  onChange={(e) => setMaskEnabled(e.target.checked)}
                />
                <span>Auto-Mask Sensitive Data</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeHeaders}
                  onChange={(e) => setIncludeHeaders(e.target.checked)}
                />
                <span>Include Headers</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeCurl}
                  onChange={(e) => setIncludeCurl(e.target.checked)}
                />
                <span>Include cURL</span>
              </label>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Truncate Arrays &gt;</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={smartTruncate}
                  onChange={(e) => setSmartTruncate(Number(e.target.value) || 0)}
                  className="h-7 w-16 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2 font-mono-code"
                />
              </div>
            </div>
          </aside>

          {/* Right Preview */}
          <main className="flex-1 overflow-y-auto p-4 space-y-5">
            <div className="flex items-center justify-between">
              <div className="text-xs text-[var(--text-muted)]">
                {building
                  ? "Analyzing schema..."
                  : doc
                  ? `${doc.scenarios.length} scenario(s) ready`
                  : "Select at least one source on the left"}
              </div>
              <div className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
                <button
                  onClick={() => setViewMode("flat")}
                  className={`flex items-center gap-1 rounded px-2 py-1 ${
                    viewMode === "flat"
                      ? "bg-[var(--accent)] text-white"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  <Table2 className="h-3.5 w-3.5" /> Flat Dot-Notation
                </button>
                <button
                  onClick={() => setViewMode("tree")}
                  className={`flex items-center gap-1 rounded px-2 py-1 ${
                    viewMode === "tree"
                      ? "bg-[var(--accent)] text-white"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  <ListTree className="h-3.5 w-3.5" /> Indented Tree
                </button>
              </div>
            </div>

            {doc?.scenarios.map((sc, idx) => (
              <div
                key={idx}
                className="space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
                  <div>
                    <h3 className="text-sm font-semibold">
                      {idx + 1}. {sc.scenario_name}
                    </h3>
                    <p className="font-mono-code text-xs text-[var(--text-secondary)]">
                      {sc.method} {sc.url}
                    </p>
                  </div>
                  <div className="tabular-nums text-xs">
                    <span className="mr-2 rounded bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-500">
                      {sc.status_code} {sc.status_text}
                    </span>
                    <span className="text-[var(--text-muted)]">
                      {sc.duration_ms} ms · {sc.size_bytes} B
                    </span>
                  </div>
                </div>

                <EditableDictionaryTable
                  title="Query Parameters"
                  requestId={activeTab.spec.id}
                  scope="query"
                  rows={sc.query_params_rows}
                  viewMode={viewMode}
                  onDescriptionChange={updateFieldDescription}
                />
                <EditableDictionaryTable
                  title="Path Parameters"
                  requestId={activeTab.spec.id}
                  scope="path"
                  rows={sc.path_params_rows}
                  viewMode={viewMode}
                  onDescriptionChange={updateFieldDescription}
                />
                <EditableDictionaryTable
                  title="Request Body Data Dictionary"
                  requestId={activeTab.spec.id}
                  scope="request"
                  rows={sc.request_body_rows}
                  viewMode={viewMode}
                  onDescriptionChange={updateFieldDescription}
                />
                <EditableDictionaryTable
                  title="Response Body Data Dictionary"
                  requestId={activeTab.spec.id}
                  scope="response"
                  rows={sc.response_body_rows}
                  viewMode={viewMode}
                  newFields={new Set(markedNewFields[activeTab.spec.id] ?? [])}
                  onDescriptionChange={updateFieldDescription}
                />

                {sc.pretty_response_body && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-semibold">
                      Response Payload {doc.masking_enabled ? "(Auto-Masked)" : ""}
                    </h4>
                    <pre className="max-h-56 overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)] p-3 font-mono-code text-[11px]">
                      {sc.pretty_response_body}
                    </pre>
                  </div>
                )}
              </div>
            ))}
            <div className="h-14" />
          </main>
        </div>

        {/* Floating Bottom Export Dock */}
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-base)]/95 px-3 py-2 text-xs shadow-2xl backdrop-blur-xl">
            <button
              onClick={handleCopyRichTable}
              disabled={!doc}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-medium transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              <Table2 className="h-3.5 w-3.5 text-cyan-400" /> Copy Rich Table
            </button>
            <button
              onClick={handleCopyMarkdown}
              disabled={!doc}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-medium transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              <Copy className="h-3.5 w-3.5" /> Copy Markdown
            </button>
            <button
              onClick={handleSaveMarkdownFile}
              disabled={!doc}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-medium transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              Save .md
            </button>
            <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
            <button
              onClick={handleExportDocx}
              disabled={!doc}
              className="flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-1.5 font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" /> Export .docx
            </button>
            <button
              onClick={handleExportXlsx}
              disabled={!doc}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Export .xlsx
            </button>
            <button
              onClick={() => handlePngAction("copy")}
              disabled={!doc}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-medium transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
              title="Copy PNG Evidence Card to Clipboard"
            >
              <ImageIcon className="h-3.5 w-3.5 text-violet-400" /> Copy PNG
            </button>
            <button
              onClick={() => handlePngAction("save")}
              disabled={!doc}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-medium transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              Save .png
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
