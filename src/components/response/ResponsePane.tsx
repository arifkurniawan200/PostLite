import { useMemo, useState } from "react";
import {
  Bookmark,
  CheckCircle2,
  Copy,
  FileCheck2,
  KeyRound,
  Play,
  Sparkles,
  XCircle,
} from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { CodeEditor } from "@/components/common/CodeEditor";
import { generateCurlCommand } from "@/lib/ipc";
import { detectJwtsInJsonBody } from "@/lib/jwt";

type RespSubTab = "pretty" | "raw" | "headers" | "cookies" | "assertions" | "schema";

function quickAnalyzeJsonRows(body: string): Array<{ path: string; type: string; sample: string }> {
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
    getActiveVariables,
    saveCurrentResponseAsExample,
    setEvidenceStudioOpen,
    replayExampleToRequest,
    setVariableInActiveEnv,
    addExtractorForActive,
    showToast,
  } = useAppStore();

  const [subTab, setSubTab] = useState<RespSubTab>("pretty");
  const [savingExample, setSavingExample] = useState(false);
  const [exampleName, setExampleName] = useState("");
  const [dismissedJwtBanner, setDismissedJwtBanner] = useState(false);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const resp = activeTab.response;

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

  const schemaRows = useMemo(
    () => (resp?.body ? quickAnalyzeJsonRows(resp.body) : []),
    [resp?.body]
  );

  const detectedJwts = useMemo(
    () => (resp?.body ? detectJwtsInJsonBody(resp.body) : []),
    [resp?.body]
  );
  const primaryJwt = detectedJwts[0] ?? null;

  const handleCopyCurl = async () => {
    const cmd = await generateCurlCommand(
      activeTab.spec,
      getActiveVariables(activeTab.collectionIndex)
    );
    await navigator.clipboard.writeText(cmd);
    showToast("Copied cURL command to clipboard");
  };

  return (
    <section className="flex min-h-0 flex-col overflow-hidden bg-[var(--bg-base)] p-2.5">
      <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5 text-xs">
        <div className="flex items-center gap-4 font-medium">
          {(
            [
              ["pretty", "Pretty"],
              ["raw", "Raw"],
              ["headers", `Headers (${resp?.headers.length ?? 0})`],
              ["cookies", `Cookies (${resp?.cookies.length ?? 0})`],
              ["assertions", `Assertions (${activeTab.assertions.length})`],
              ["schema", "Schema Table"],
            ] as Array<[RespSubTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setSubTab(key)}
              className={`pb-1 ${
                subTab === key
                  ? "border-b-2 border-[var(--accent)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {resp && (
            <div className="tabular-nums text-[11px]">
              <span
                className={`mr-2 rounded px-1.5 py-0.5 font-semibold ${
                  resp.status_code >= 200 && resp.status_code < 300
                    ? "bg-emerald-500/15 text-emerald-500"
                    : "bg-rose-500/15 text-rose-500"
                }`}
              >
                {resp.status_code} {resp.status_text}
              </span>
              <span className="text-[var(--text-muted)]">
                {resp.timing.total_ms} ms &nbsp;|&nbsp; {(resp.size_bytes / 1024).toFixed(2)} KB
              </span>
            </div>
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
              <CodeEditor
                value={prettyBody}
                readOnly
                language={prettyBody.trimStart().startsWith("<") ? "xml" : "json"}
                dark={isDark}
              />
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
              <div className="h-full overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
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
                    </tr>
                  </thead>
                  <tbody className="font-mono-code text-[11px]">
                    {schemaRows.map((r) => (
                      <tr key={r.path} className="hover:bg-[var(--bg-hover)]">
                        <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-[var(--accent)]">
                          {r.path}
                        </td>
                        <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-violet-400">
                          {r.type}
                        </td>
                        <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-[var(--text-secondary)]">
                          {r.sample}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
