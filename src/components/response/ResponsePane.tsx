import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  Bookmark,
  Braces,
  CheckCircle2,
  Code2,
  Copy,
  FileCheck2,
  KeyRound,
  Pin,
  PinOff,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  XCircle,
} from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { CodeEditor } from "@/components/common/CodeEditor";
import { CodeSnippetModal } from "@/components/modals/CodeSnippetModal";
import { generateCurlCommand } from "@/lib/ipc";
import { detectJwtsInJsonBody } from "@/lib/jwt";
import {
  diffJsonStrings,
  extractJsonPathHighlights,
  findJsonLineNumbersForPaths,
} from "@/lib/diff";

type RespSubTab =
  | "pretty"
  | "raw"
  | "headers"
  | "cookies"
  | "assertions"
  | "schema"
  | "diff";

function evaluateJsonPathFilter(body: string, expr: string): string {
  const q = expr.trim();
  if (!q) return body;
  try {
    const root = JSON.parse(body);
    if (!q.startsWith("$")) {
      // Plain text line filter
      const lines = JSON.stringify(root, null, 2)
        .split("\n")
        .filter((l) => l.toLowerCase().includes(q.toLowerCase()));
      return lines.join("\n") || "// No matching lines";
    }
    const stripped = q.replace(/^\$\.?/, "");
    if (!stripped) return JSON.stringify(root, null, 2);
    let current: unknown = root;
    for (const seg of stripped.split(".")) {
      if (!seg) continue;
      if (seg.includes("[*]")) {
        const key = seg.replace("[*]", "");
        if (key && current && typeof current === "object") {
          current = (current as Record<string, unknown>)[key];
        }
        if (Array.isArray(current)) {
          continue;
        }
      }
      if (seg.includes("[")) {
        const [k, idxPart] = seg.split("[");
        const idx = parseInt(idxPart.replace("]", ""), 10);
        if (k && current && typeof current === "object") {
          current = (current as Record<string, unknown>)[k];
        }
        if (Array.isArray(current)) current = current[idx];
      } else if (Array.isArray(current)) {
        current = current.map((item) =>
          item && typeof item === "object"
            ? (item as Record<string, unknown>)[seg]
            : undefined
        );
      } else if (current && typeof current === "object") {
        current = (current as Record<string, unknown>)[seg];
      } else {
        current = undefined;
      }
    }
    return current === undefined
      ? "// Path not found"
      : JSON.stringify(current, null, 2);
  } catch {
    return body
      .split("\n")
      .filter((l) => l.toLowerCase().includes(q.toLowerCase()))
      .join("\n");
  }
}

function quickAnalyzeJsonRows(
  body: string
): Array<{ path: string; type: string; sample: string }> {
  try {
    const parsed = JSON.parse(body);
    const rows: Array<{ path: string; type: string; sample: string }> = [];
    const seen = new Set<string>();
    const walk = (val: unknown, prefix: string) => {
      if (val && typeof val === "object" && !Array.isArray(val)) {
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          const path = prefix ? `${prefix}.${k}` : k;
          if (!seen.has(path)) {
            seen.add(path);
            const t = Array.isArray(v) ? "array" : v === null ? "null" : typeof v;
            rows.push({
              path,
              type: t,
              sample:
                v && typeof v === "object"
                  ? Array.isArray(v)
                    ? `[${v.length} items]`
                    : "{...}"
                  : JSON.stringify(v),
            });
          }
          walk(v, path);
        }
      } else if (Array.isArray(val) && val.length > 0) {
        walk(val[0], `${prefix}[]`);
      }
    };
    walk(parsed, "");
    return rows;
  } catch {
    return [];
  }
}

export function ResponsePane() {
  const {
    tabs,
    activeTabId,
    theme,
    authLoginRef,
    responseHistory,
    pinnedBaselines,
    markedNewFields,
    getActiveVariables,
    saveCurrentResponseAsExample,
    updateSavedExampleWithCurrentResponse,
    pinCurrentResponseAsBaseline,
    clearPinnedBaseline,
    toggleMarkedNewField,
    markFieldsAsNew,
    clearMarkedNewFields,
    setEvidenceStudioOpen,
    replayExampleToRequest,
    setVariableInActiveEnv,
    addExtractorForActive,
    rerunLoginAndRetryActive,
    showToast,
  } = useAppStore();

  const [subTab, setSubTab] = useState<RespSubTab>("pretty");
  const [savingExample, setSavingExample] = useState(false);
  const [exampleName, setExampleName] = useState("");
  const [dismissedJwtBanner, setDismissedJwtBanner] = useState(false);
  const [snippetOpen, setSnippetOpen] = useState(false);
  const [snippetMode, setSnippetMode] = useState<"code" | "types">("code");
  const [responseFilter, setResponseFilter] = useState("");
  const [diffSourceKey, setDiffSourceKey] = useState<string>("");
  const [onlyNewSchemaFilter, setOnlyNewSchemaFilter] = useState(false);
  const [savingEnvRow, setSavingEnvRow] = useState<{
    path: string;
    varName: string;
    value: string;
  } | null>(null);
  const [scrollToLine, setScrollToLine] = useState<{ line: number; seq: number } | null>(
    null
  );
  const [jumpIdx, setJumpIdx] = useState(0);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const resp = activeTab.response;
  const reqId = activeTab.spec.id;

  const isDark =
    theme === "dark" ||
    (theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  const prettyBody = useMemo(() => {
    if (!resp?.body) return "";
    try {
      return JSON.stringify(JSON.parse(resp.body), null, 2);
    } catch {
      return resp.body;
    }
  }, [resp?.body]);

  const displayedPrettyBody = useMemo(() => {
    if (!responseFilter.trim()) return prettyBody;
    return evaluateJsonPathFilter(resp?.body || "", responseFilter);
  }, [prettyBody, resp?.body, responseFilter]);

  const schemaRows = useMemo(
    () => (resp?.body ? quickAnalyzeJsonRows(resp.body) : []),
    [resp?.body]
  );

  const detectedJwts = useMemo(
    () => (resp?.body ? detectJwtsInJsonBody(resp.body) : []),
    [resp?.body]
  );
  const primaryJwt = detectedJwts[0] ?? null;

  const reqHistory = useMemo(
    () => responseHistory[reqId] ?? [],
    [responseHistory, reqId]
  );
  const pinnedBaseline = pinnedBaselines[reqId] ?? null;

  const previousRun = useMemo(() => {
    if (reqHistory.length === 0) return null;
    if (resp && reqHistory[0]?.body === resp.body) {
      return reqHistory[1] ?? null;
    }
    return reqHistory[0] ?? null;
  }, [reqHistory, resp]);

  const activeBaseline = useMemo(() => {
    if (pinnedBaseline) {
      return { label: "Pinned Baseline", body: pinnedBaseline.body };
    }
    if (previousRun) {
      return { label: "Previous Run", body: previousRun.body };
    }
    if (activeTab.examples[0]) {
      return {
        label: `Example: ${activeTab.examples[0].name}`,
        body: activeTab.examples[0].response.body,
      };
    }
    return null;
  }, [pinnedBaseline, previousRun, activeTab.examples]);

  const baselineDiff = useMemo(() => {
    if (!resp || !activeBaseline) return null;
    return diffJsonStrings(activeBaseline.body, resp.body);
  }, [resp, activeBaseline]);

  const { newPaths: autoNewPaths, typeChangedPaths } = useMemo(() => {
    if (!baselineDiff || baselineDiff.parseError) {
      return { newPaths: new Set<string>(), typeChangedPaths: new Set<string>() };
    }
    return extractJsonPathHighlights(baselineDiff.entries);
  }, [baselineDiff]);

  const manualMarkedSet = useMemo(
    () => new Set(markedNewFields[reqId] ?? []),
    [markedNewFields, reqId]
  );

  const allNewPaths = useMemo(
    () => new Set([...autoNewPaths, ...manualMarkedSet]),
    [autoNewPaths, manualMarkedSet]
  );

  const highlightedLines = useMemo(
    () => findJsonLineNumbersForPaths(displayedPrettyBody, allNewPaths),
    [displayedPrettyBody, allNewPaths]
  );
  const changedLines = useMemo(
    () => findJsonLineNumbersForPaths(displayedPrettyBody, typeChangedPaths),
    [displayedPrettyBody, typeChangedPaths]
  );

  const sortedHighlightedLines = useMemo(
    () => Array.from(highlightedLines).sort((a, b) => a - b),
    [highlightedLines]
  );

  // Diff tab source selection (Examples, Pinned Baseline, or Previous Runs)
  const resolvedDiffSource = useMemo(() => {
    if (diffSourceKey.startsWith("ex:")) {
      const id = diffSourceKey.slice(3);
      const ex = activeTab.examples.find((e) => e.id === id);
      if (ex) return { kind: "example" as const, id: ex.id, label: ex.name, body: ex.response.body };
    }
    if (diffSourceKey === "baseline:pinned" && pinnedBaseline) {
      return { kind: "baseline" as const, id: "pinned", label: "Pinned Baseline", body: pinnedBaseline.body };
    }
    if (diffSourceKey.startsWith("hist:")) {
      const id = diffSourceKey.slice(5);
      const snap = reqHistory.find((h) => h.id === id);
      if (snap) {
        return {
          kind: "history" as const,
          id: snap.id,
          label: `Run ${new Date(snap.timestamp).toLocaleTimeString()}`,
          body: snap.body,
        };
      }
    }
    if (activeTab.examples[0]) {
      const ex = activeTab.examples[0];
      return { kind: "example" as const, id: ex.id, label: ex.name, body: ex.response.body };
    }
    if (pinnedBaseline) {
      return { kind: "baseline" as const, id: "pinned", label: "Pinned Baseline", body: pinnedBaseline.body };
    }
    if (previousRun) {
      return {
        kind: "history" as const,
        id: previousRun.id,
        label: `Run ${new Date(previousRun.timestamp).toLocaleTimeString()}`,
        body: previousRun.body,
      };
    }
    return null;
  }, [diffSourceKey, activeTab.examples, pinnedBaseline, reqHistory, previousRun]);

  const diffResult = useMemo(() => {
    if (!resp || !resolvedDiffSource) return null;
    return diffJsonStrings(resolvedDiffSource.body, resp.body);
  }, [resp, resolvedDiffSource]);

  const contractDriftCount = useMemo(() => {
    if (!resp || activeTab.examples.length === 0) return 0;
    const res = diffJsonStrings(activeTab.examples[0].response.body, resp.body);
    if (res.parseError) return 0;
    return res.entries.filter(
      (e) =>
        e.kind === "missing_key" ||
        e.kind === "extra_key" ||
        e.kind === "type_mismatch"
    ).length;
  }, [resp, activeTab.examples]);

  const handleCopyCurl = async () => {
    const cmd = await generateCurlCommand(
      activeTab.spec,
      getActiveVariables(activeTab.collectionIndex)
    );
    await navigator.clipboard.writeText(cmd);
    showToast("Copied cURL command to clipboard");
  };

  const handleJumpToNextNew = () => {
    if (sortedHighlightedLines.length === 0) return;
    const nextIdx = jumpIdx % sortedHighlightedLines.length;
    const targetLine = sortedHighlightedLines[nextIdx];
    setScrollToLine({ line: targetLine, seq: Date.now() });
    setJumpIdx(nextIdx + 1);
  };

  const handleCopyNewKeys = async () => {
    const list = Array.from(allNewPaths);
    if (list.length === 0) return;
    await navigator.clipboard.writeText(list.join("\n"));
    showToast(`Copied ${list.length} new field path(s)`);
  };

  const prevDeltaMs =
    resp && previousRun ? resp.timing.total_ms - previousRun.total_ms : null;

  const latencyPoints = useMemo(() => {
    const list = reqHistory.slice().reverse();
    if (list.length < 2) return "";
    const maxMs = Math.max(...list.map((h) => h.total_ms), 1);
    const minMs = Math.min(...list.map((h) => h.total_ms), 0);
    const span = Math.max(maxMs - minMs, 1);
    return list
      .map((h, i) => {
        const x = (i / (list.length - 1)) * 44 + 2;
        const y = 14 - ((h.total_ms - minMs) / span) * 11;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [reqHistory]);

  const sseEvents = useMemo(() => {
    if (!resp?.body) return [];
    const ct = resp.headers.find((h) => h.key.toLowerCase() === "content-type")?.value ?? "";
    const looksSse = ct.toLowerCase().includes("text/event-stream") || /^((event|id|data):)/m.test(resp.body);
    if (!looksSse) return [];
    const chunks = resp.body.split(/\r?\n\r?\n/).filter((c) => c.trim().length > 0);
    const parsed: Array<{ event: string; id?: string; data: string }> = [];
    for (const chunk of chunks) {
      let event = "message";
      let id: string | undefined;
      const dataLines: string[] = [];
      for (const line of chunk.split(/\r?\n/)) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("id:")) id = line.slice(3).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length > 0) {
        parsed.push({ event, id, data: dataLines.join("\n") });
      }
    }
    return parsed;
  }, [resp]);

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent p-3">
      <div className="mb-2.5 flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/50 p-1 text-xs font-medium">
          {(
            [
              ["pretty", sseEvents.length > 0 ? `SSE (${sseEvents.length})` : "Pretty"],
              ["raw", "Raw"],
              ["headers", `Headers (${resp?.headers.length ?? 0})`],
              ["cookies", `Cookies (${resp?.cookies.length ?? 0})`],
              ["assertions", `Assertions (${activeTab.assertions.length})`],
              ["schema", "Schema Table"],
              ["diff", `Diff (${activeTab.examples.length + reqHistory.length})`],
            ] as Array<[RespSubTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setSubTab(key)}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition ${
                subTab === key
                  ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <span>{label}</span>
              {(key === "pretty" || key === "schema") && allNewPaths.size > 0 && (
                <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-400">
                  +{allNewPaths.size}
                </span>
              )}
              {key === "diff" && contractDriftCount > 0 && (
                <span
                  className="rounded-full bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-amber-400"
                  title="Contract drift detected vs Saved Example"
                >
                  {contractDriftCount}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {resp && (
            <div className="flex items-center gap-1.5 tabular-nums text-[11px]">
              <span
                className={`rounded px-1.5 py-0.5 font-semibold ${
                  resp.status_code >= 200 && resp.status_code < 300
                    ? "bg-emerald-500/15 text-emerald-500"
                    : "bg-rose-500/15 text-rose-500"
                }`}
              >
                {resp.status_code} {resp.status_text}
              </span>
              <span className="text-[var(--text-muted)]">
                {resp.timing.total_ms} ms
              </span>
              {prevDeltaMs !== null && prevDeltaMs !== 0 && (
                <span
                  className={`text-[10px] font-medium ${
                    prevDeltaMs < 0 ? "text-emerald-400" : "text-amber-400"
                  }`}
                  title="Latency delta vs previous run"
                >
                  ({prevDeltaMs > 0 ? `+${prevDeltaMs}` : prevDeltaMs} ms)
                </span>
              )}
              {latencyPoints && (
                <svg
                  width="48"
                  height="16"
                  viewBox="0 0 48 16"
                  className="rounded bg-[var(--bg-surface)] px-0.5"
                  aria-label="Latency trend"
                >
                  <title>
                    Latency trend (last {reqHistory.length} runs):{" "}
                    {reqHistory
                      .slice()
                      .reverse()
                      .map((h) => `${h.total_ms}ms`)
                      .join(" → ")}
                  </title>
                  <polyline
                    fill="none"
                    stroke="#22d3ee"
                    strokeWidth="1.5"
                    points={latencyPoints}
                  />
                </svg>
              )}
              <span className="text-[var(--text-muted)]">
                | {(resp.size_bytes / 1024).toFixed(2)} KB
              </span>
            </div>
          )}

          <button
            onClick={() => {
              setSnippetMode("code");
              setSnippetOpen(true);
            }}
            className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
            title="Code Snippets (JS, Go, Python, PHP, C#)"
          >
            <Code2 className="h-3 w-3" /> Code
          </button>

          {resp && (
            <button
              onClick={() => {
                setSnippetMode("types");
                setSnippetOpen(true);
              }}
              className="flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
              title="Generate TypeScript, Zod, Go struct, or Pydantic types from response"
            >
              <Braces className="h-3 w-3" /> Types
            </button>
          )}

          <button
            onClick={handleCopyCurl}
            className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
            title="Copy as cURL"
          >
            <Copy className="h-3 w-3" /> cURL
          </button>

          {activeTab.kind === "example" && (
            <button
              onClick={() => {
                const ex = activeTab.examples.find((e) => e.id === activeTab.exampleId);
                if (ex) replayExampleToRequest(ex);
              }}
              className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
            >
              <Play className="h-3 w-3 text-emerald-500" /> Try in Request
            </button>
          )}

          {resp && activeTab.kind === "request" && (
            <button
              onClick={() => {
                setExampleName(`${resp.status_code} ${resp.status_text}`.trim());
                setSavingExample(true);
              }}
              className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
            >
              <Bookmark className="h-3 w-3 text-[var(--accent)]" /> Save Example
            </button>
          )}

          {resp && (
            <button
              onClick={() => setEvidenceStudioOpen(true)}
              className="flex items-center gap-1 rounded bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--accent-hover)]"
              title="Open Evidence Studio (Ctrl+E)"
            >
              <FileCheck2 className="h-3 w-3" /> Create Evidence
            </button>
          )}
        </div>
      </div>

      {/* 401 Auto-Refresh JWT Banner */}
      {resp && (resp.status_code === 401 || resp.status_code === 403) && authLoginRef && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs">
          <span>
            Received <strong>{resp.status_code}</strong>. Your JWT may be expired — re-run{" "}
            <strong>{authLoginRef.spec.name}</strong> and retry?
          </span>
          <button
            onClick={() => void rerunLoginAndRetryActive()}
            className="flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-amber-400"
          >
            <RefreshCw className="h-3 w-3" /> Re-run Login &amp; Retry
          </button>
        </div>
      )}

      {/* 1-Click Auto-Detect JWT Banner */}
      {resp && primaryJwt && !dismissedJwtBanner && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs">
          <div className="flex items-center gap-2">
            <KeyRound className="h-3.5 w-3.5 text-cyan-400" />
            <span>
              JWT detected at{" "}
              <code className="font-mono-code font-semibold text-cyan-300">
                {primaryJwt.jsonPath}
              </code>
            </span>
            <span className="rounded bg-black/20 px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
              {primaryJwt.decoded.expiryLabel}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() =>
                void setVariableInActiveEnv("jwt_token", primaryJwt.token, true)
              }
              className="rounded bg-cyan-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-cyan-400"
            >
              Set as {`{{jwt_token}}`}
            </button>
            <button
              onClick={async () => {
                await setVariableInActiveEnv("jwt_token", primaryJwt.token, true);
                await addExtractorForActive({
                  id: crypto.randomUUID(),
                  enabled: true,
                  source: "json_body",
                  expression: primaryJwt.jsonPath,
                  target_variable: "jwt_token",
                });
              }}
              className="flex items-center gap-1 rounded border border-cyan-400/40 bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:bg-[var(--bg-hover)]"
            >
              <Sparkles className="h-3 w-3" /> Always Auto-Extract
            </button>
            <button
              onClick={() => setDismissedJwtBanner(true)}
              className="rounded px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {savingExample && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await saveCurrentResponseAsExample(exampleName);
            setSavingExample(false);
          }}
          className="mb-2 flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-xs"
        >
          <span className="text-[var(--text-secondary)]">Example Name:</span>
          <input
            autoFocus
            value={exampleName}
            onChange={(e) => setExampleName(e.target.value)}
            className="h-7 flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-base)] px-2 outline-none"
          />
          <button
            type="submit"
            className="rounded bg-[var(--accent)] px-3 py-1 font-medium text-white"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setSavingExample(false)}
            className="rounded px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            Cancel
          </button>
        </form>
      )}

      <div className="min-h-0 flex-1 overflow-hidden">
        {activeTab.isSending ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
            Sending request...
          </div>
        ) : activeTab.error ? (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 p-3 font-mono-code text-xs text-rose-400">
            {activeTab.error}
          </div>
        ) : !resp ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
            Press Send (Ctrl+Enter) to execute request, save an Example, or generate Evidence (Ctrl+E).
          </div>
        ) : (
          <>
            {subTab === "pretty" && (
              <div className="flex h-full flex-col gap-1.5">
                <div className="flex items-center gap-1.5">
                  <div className="flex flex-1 items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs">
                    <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <input
                      value={responseFilter}
                      onChange={(e) => setResponseFilter(e.target.value)}
                      placeholder="Filter text or JSONPath (e.g. $.data.items[*].id)"
                      className="w-full bg-transparent font-mono-code text-[11px] outline-none placeholder:text-[var(--text-muted)]"
                    />
                    {responseFilter && (
                      <button
                        onClick={() => setResponseFilter("")}
                        className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {pinnedBaseline ? (
                    <button
                      onClick={() => {
                        clearPinnedBaseline(reqId);
                        showToast("Cleared pinned baseline");
                      }}
                      className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-400 hover:bg-emerald-500/20"
                      title="Unpin baseline (currently comparing against Pinned Baseline)"
                    >
                      <PinOff className="h-3 w-3" /> Unpin Baseline
                    </button>
                  ) : (
                    <button
                      onClick={pinCurrentResponseAsBaseline}
                      className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      title="Pin current response as baseline for detecting new fields"
                    >
                      <Pin className="h-3 w-3" /> Pin Baseline
                    </button>
                  )}
                </div>

                {(allNewPaths.size > 0 || typeChangedPaths.size > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
                      {allNewPaths.size > 0 && (
                        <span className="font-semibold text-emerald-400">
                          +{allNewPaths.size} New Field{allNewPaths.size > 1 ? "s" : ""}
                        </span>
                      )}
                      {typeChangedPaths.size > 0 && (
                        <span className="font-semibold text-amber-400">
                          {typeChangedPaths.size} Type Changed
                        </span>
                      )}
                      {activeBaseline && (
                        <span className="text-[var(--text-muted)]">
                          vs {activeBaseline.label}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {sortedHighlightedLines.length > 0 && (
                        <button
                          onClick={handleJumpToNextNew}
                          className="flex items-center gap-1 rounded border border-emerald-500/40 bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-emerald-300 hover:bg-[var(--bg-hover)]"
                        >
                          <ArrowDown className="h-3 w-3" /> Jump to New
                        </button>
                      )}
                      {allNewPaths.size > 0 && (
                        <button
                          onClick={() => void handleCopyNewKeys()}
                          className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] hover:bg-[var(--bg-hover)]"
                        >
                          <Copy className="h-3 w-3" /> Copy New Keys
                        </button>
                      )}
                      {autoNewPaths.size > 0 && (
                        <button
                          onClick={() => {
                            markFieldsAsNew(reqId, Array.from(autoNewPaths));
                            showToast("Marked detected fields as [NEW] for Evidence");
                          }}
                          className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] hover:bg-[var(--bg-hover)]"
                          title="Persist detected fields as [NEW] for Evidence Data Dictionary"
                        >
                          <Tag className="h-3 w-3" /> Mark All
                        </button>
                      )}
                      {manualMarkedSet.size > 0 && (
                        <button
                          onClick={() => clearMarkedNewFields(reqId)}
                          className="rounded px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          Clear Marks
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="min-h-0 flex-1">
                  {sseEvents.length > 0 ? (
                    <div className="h-full space-y-1.5 overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 font-mono-code text-xs">
                      {sseEvents
                        .filter(
                          (ev) =>
                            !responseFilter.trim() ||
                            ev.data.toLowerCase().includes(responseFilter.toLowerCase()) ||
                            ev.event.toLowerCase().includes(responseFilter.toLowerCase())
                        )
                        .map((ev, idx) => (
                          <div
                            key={idx}
                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2"
                          >
                            <div className="mb-1 flex items-center justify-between text-[10px]">
                              <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-semibold text-cyan-400">
                                event: {ev.event}
                              </span>
                              <span className="text-[var(--text-muted)]">
                                #{idx + 1}
                                {ev.id ? ` · id: ${ev.id}` : ""}
                              </span>
                            </div>
                            <pre className="whitespace-pre-wrap break-all text-[11px] text-[var(--text-primary)]">
                              {ev.data}
                            </pre>
                          </div>
                        ))}
                    </div>
                  ) : (
                    <CodeEditor
                      value={displayedPrettyBody}
                      readOnly
                      language={
                        displayedPrettyBody.trimStart().startsWith("<") ? "xml" : "json"
                      }
                      dark={isDark}
                      highlightedLines={highlightedLines}
                      changedLines={changedLines}
                      scrollToLine={scrollToLine}
                    />
                  )}
                </div>
              </div>
            )}
            {subTab === "raw" && (
              <CodeEditor value={resp.body} readOnly language="text" dark={isDark} />
            )}
            {subTab === "headers" && (
              <div className="h-full overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 font-mono-code text-xs">
                {resp.headers.map((h, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-[220px_1fr] gap-2 border-b border-[var(--border-subtle)] py-1"
                  >
                    <span className="font-semibold text-[var(--text-primary)]">{h.key}</span>
                    <span className="break-all text-[var(--text-secondary)]">{h.value}</span>
                  </div>
                ))}
              </div>
            )}
            {subTab === "cookies" && (
              <div className="h-full overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 font-mono-code text-xs">
                {resp.cookies.length === 0 ? (
                  <span className="text-[var(--text-muted)]">No cookies returned.</span>
                ) : (
                  resp.cookies.map((c, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-[220px_1fr] gap-2 border-b border-[var(--border-subtle)] py-1"
                    >
                      <span className="font-semibold">{c.key}</span>
                      <span className="break-all text-[var(--text-secondary)]">{c.value}</span>
                    </div>
                  ))
                )}
              </div>
            )}
            {subTab === "assertions" && (
              <div className="h-full space-y-1.5 overflow-y-auto p-1 text-xs">
                {activeTab.assertions.length === 0 ? (
                  <span className="text-[var(--text-muted)]">
                    No assertions configured. Add rules in the Assert tab above.
                  </span>
                ) : (
                  activeTab.assertions.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        {a.passed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        ) : (
                          <XCircle className="h-4 w-4 text-rose-500" />
                        )}
                        <span className="font-medium">{a.label}</span>
                      </div>
                      <span className="font-mono-code text-[11px] text-[var(--text-muted)]">
                        Actual: {a.actual}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
            {subTab === "schema" && (
              <div className="flex h-full flex-col gap-1.5 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setOnlyNewSchemaFilter((v) => !v)}
                      className={`flex items-center gap-1 rounded border px-2 py-0.5 font-medium ${
                        onlyNewSchemaFilter
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-400"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      <Tag className="h-3 w-3" />
                      Only New Fields ({allNewPaths.size})
                    </button>
                    {allNewPaths.size > 0 && (
                      <button
                        onClick={() => void handleCopyNewKeys()}
                        className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      >
                        <Copy className="h-3 w-3" /> Copy New Keys
                      </button>
                    )}
                  </div>
                  {activeBaseline && (
                    <span className="text-[var(--text-muted)]">
                      Baseline: {activeBaseline.label}
                    </span>
                  )}
                </div>

                {savingEnvRow && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const keyName = savingEnvRow.varName.trim();
                      if (!keyName) return;
                      await setVariableInActiveEnv(keyName, savingEnvRow.value);
                      showToast(`Saved {{${keyName}}} to active environment`);
                      setSavingEnvRow(null);
                    }}
                    className="flex flex-wrap items-center gap-2 rounded border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-xs"
                  >
                    <span className="text-[11px] text-cyan-300">
                      Save <code className="font-mono-code">{savingEnvRow.path}</code> as Env var:
                    </span>
                    <input
                      autoFocus
                      value={savingEnvRow.varName}
                      onChange={(e) =>
                        setSavingEnvRow((prev) =>
                          prev ? { ...prev, varName: e.target.value } : null
                        )
                      }
                      placeholder="variable_name"
                      className="h-6 w-40 rounded border border-[var(--border-strong)] bg-[var(--bg-base)] px-2 font-mono-code text-[11px] outline-none"
                    />
                    <span className="max-w-[180px] truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                      = {savingEnvRow.value}
                    </span>
                    <button
                      type="submit"
                      className="rounded bg-[var(--accent)] px-2.5 py-0.5 text-[11px] font-medium text-white"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setSavingEnvRow(null)}
                      className="rounded px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    >
                      Cancel
                    </button>
                  </form>
                )}

                <div className="min-h-0 flex-1 overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)]">
                      <tr>
                        <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">
                          Field Path
                        </th>
                        <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">
                          Type
                        </th>
                        <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">
                          Sample Value
                        </th>
                        <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5 text-right">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody className="font-mono-code text-[11px]">
                      {schemaRows
                        .filter((r) => !onlyNewSchemaFilter || allNewPaths.has(r.path))
                        .map((r) => {
                          const isAutoNew = autoNewPaths.has(r.path);
                          const isManualNew = manualMarkedSet.has(r.path);
                          const isTypeChanged = typeChangedPaths.has(r.path);
                          const cleanSample =
                            r.sample.startsWith('"') && r.sample.endsWith('"')
                              ? r.sample.slice(1, -1)
                              : r.sample;
                          const defaultVarName = r.path
                            .split(".")
                            .pop()
                            ?.replace(/\[\]/g, "")
                            .replace(/[^a-zA-Z0-9_]/g, "_") || "resp_var";

                          return (
                            <tr
                              key={r.path}
                              className={`hover:bg-[var(--bg-hover)] ${
                                isAutoNew || isManualNew
                                  ? "bg-emerald-500/5"
                                  : isTypeChanged
                                  ? "bg-amber-500/5"
                                  : ""
                              }`}
                            >
                              <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-[var(--accent)]">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span>{r.path}</span>
                                  {isAutoNew && (
                                    <span className="rounded bg-emerald-500/20 px-1 py-0.2 font-sans text-[9px] font-semibold text-emerald-400">
                                      NEW
                                    </span>
                                  )}
                                  {isManualNew && (
                                    <span className="rounded bg-cyan-500/20 px-1 py-0.2 font-sans text-[9px] font-semibold text-cyan-400">
                                      MARKED
                                    </span>
                                  )}
                                  {isTypeChanged && (
                                    <span className="rounded bg-amber-500/20 px-1 py-0.2 font-sans text-[9px] font-semibold text-amber-400">
                                      CHANGED
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-violet-400">
                                {r.type}
                              </td>
                              <td className="max-w-[260px] truncate border-b border-[var(--border-subtle)] px-2.5 py-1 text-[var(--text-secondary)]">
                                {r.sample}
                              </td>
                              <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-right font-sans">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    onClick={() => toggleMarkedNewField(reqId, r.path)}
                                    className={`rounded border px-1.5 py-0.5 text-[10px] ${
                                      isManualNew
                                        ? "border-cyan-500/40 bg-cyan-500/15 text-cyan-300"
                                        : "border-[var(--border-subtle)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                                    }`}
                                    title="Mark/Unmark field as [NEW] for Evidence"
                                  >
                                    {isManualNew ? "Unmark" : "Mark New"}
                                  </button>
                                  {r.type !== "object" && r.type !== "array" && (
                                    <button
                                      onClick={() =>
                                        setSavingEnvRow({
                                          path: r.path,
                                          varName: defaultVarName,
                                          value: cleanSample,
                                        })
                                      }
                                      className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-cyan-500/40 hover:bg-cyan-500/10 hover:text-cyan-300"
                                      title="Save value to active Environment variable"
                                    >
                                      To Env
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {subTab === "diff" && (
              <div className="flex h-full flex-col gap-2 overflow-hidden text-xs">
                {!resolvedDiffSource ? (
                  <div className="flex h-full items-center justify-center text-[var(--text-muted)]">
                    Send this request twice, pin a Baseline, or save an Example to compare responses.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[var(--text-secondary)]">Compare against:</span>
                        <select
                          value={`${resolvedDiffSource.kind === "example" ? "ex:" : resolvedDiffSource.kind === "baseline" ? "baseline:" : "hist:"}${resolvedDiffSource.id}`}
                          onChange={(e) => setDiffSourceKey(e.target.value)}
                          className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs"
                        >
                          {activeTab.examples.length > 0 && (
                            <optgroup label="Saved Examples">
                              {activeTab.examples.map((ex) => (
                                <option key={ex.id} value={`ex:${ex.id}`}>
                                  {ex.name} ({ex.response.status_code})
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {pinnedBaseline && (
                            <optgroup label="Pinned Baseline">
                              <option value="baseline:pinned">
                                Pinned Baseline ({pinnedBaseline.status_code})
                              </option>
                            </optgroup>
                          )}
                          {reqHistory.length > 0 && (
                            <optgroup label="Response History (Recent Runs)">
                              {reqHistory.map((h, i) => (
                                <option key={h.id} value={`hist:${h.id}`}>
                                  Run #{reqHistory.length - i} — {new Date(h.timestamp).toLocaleTimeString()} ({h.status_code}, {h.total_ms}ms)
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                        {diffResult && !diffResult.parseError && (
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {diffResult.entries.length === 0
                              ? "Exact JSON match!"
                              : `${diffResult.entries.length} difference(s)`}
                          </span>
                        )}
                      </div>

                      {resolvedDiffSource.kind === "example" &&
                        diffResult &&
                        !diffResult.parseError &&
                        diffResult.entries.length > 0 && (
                          <button
                            onClick={() =>
                              void updateSavedExampleWithCurrentResponse(resolvedDiffSource.id)
                            }
                            className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/25"
                            title="Contract drift detected — overwrite this Saved Example with the current live response"
                          >
                            <AlertTriangle className="h-3 w-3" /> Update Example with Current
                          </button>
                        )}
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                      {diffResult?.parseError ? (
                        <div className="p-3 text-amber-400">
                          Non-JSON diff fallback: {diffResult.parseError}
                        </div>
                      ) : diffResult && diffResult.entries.length === 0 ? (
                        <div className="p-4 text-center text-emerald-400">
                          No structural or value differences between {resolvedDiffSource.label} and Actual Response.
                        </div>
                      ) : (
                        <table className="w-full border-collapse text-left text-xs">
                          <thead className="sticky top-0 bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)]">
                            <tr>
                              <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">
                                Path
                              </th>
                              <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">
                                Change
                              </th>
                              <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">
                                Expected ({resolvedDiffSource.label})
                              </th>
                              <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">
                                Actual (Live)
                              </th>
                            </tr>
                          </thead>
                          <tbody className="font-mono-code text-[11px]">
                            {diffResult?.entries.map((d, idx) => (
                              <tr key={idx} className="hover:bg-[var(--bg-hover)]">
                                <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-[var(--accent)]">
                                  {d.path}
                                </td>
                                <td className="border-b border-[var(--border-subtle)] px-2.5 py-1">
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                      d.kind === "missing_key" || d.kind === "type_mismatch"
                                        ? "bg-rose-500/15 text-rose-400"
                                        : d.kind === "extra_key"
                                        ? "bg-emerald-500/15 text-emerald-400"
                                        : "bg-amber-500/15 text-amber-400"
                                    }`}
                                  >
                                    {d.kind}
                                  </span>
                                </td>
                                <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-[var(--text-secondary)]">
                                  {d.expected}
                                </td>
                                <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-[var(--text-primary)]">
                                  {d.actual}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <CodeSnippetModal
        open={snippetOpen}
        onClose={() => setSnippetOpen(false)}
        initialMode={snippetMode}
        newPaths={allNewPaths}
      />
    </section>
  );
}
