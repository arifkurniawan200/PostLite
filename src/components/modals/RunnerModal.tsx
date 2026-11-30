import { useMemo, useState } from "react";
import { CheckCircle2, FileCheck2, Play, Square, X, XCircle } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { sendHttpRequest } from "@/lib/ipc";
import { postmanItemToRequestSpec } from "@/lib/postmanClient";
import { resolveEffectiveAuth } from "@/lib/variables";
import type {
  AssertionResult,
  EvidenceScenarioInput,
  HttpRequestSpec,
  HttpResponseData,
  PostmanItem,
} from "@/types/postlite";

interface RunItemResult {
  id: string;
  name: string;
  spec: HttpRequestSpec;
  status: "pending" | "running" | "pass" | "fail" | "error";
  response?: HttpResponseData;
  assertions: AssertionResult[];
  error?: string;
}

function collectLeafRequests(
  items: PostmanItem[],
  folderId?: string
): PostmanItem[] {
  if (!folderId) {
    const out: PostmanItem[] = [];
    for (const item of items) {
      if (item.item) out.push(...collectLeafRequests(item.item));
      else out.push(item);
    }
    return out;
  }

  for (const item of items) {
    if (item.id === folderId && item.item) {
      return collectLeafRequests(item.item);
    }
    if (item.item) {
      const hit = collectLeafRequests(item.item, folderId);
      if (hit.length > 0) return hit;
    }
  }
  return [];
}

export function RunnerModal() {
  const {
    runnerModalOpen,
    runnerTarget,
    closeRunnerModal,
    collections,
    automationMap,
    getActiveVariables,
    setVariableInActiveEnv,
    openBatchEvidence,
    refreshHistory,
  } = useAppStore();

  const [results, setResults] = useState<RunItemResult[]>([]);
  const [running, setRunning] = useState(false);
  const [stopRequested, setStopRequested] = useState(false);

  const targetCol =
    runnerTarget !== null ? collections[runnerTarget.colIdx]?.collection : null;

  const leafItems = useMemo(() => {
    if (!targetCol || !runnerTarget) return [];
    return collectLeafRequests(targetCol.item, runnerTarget.folderId);
  }, [targetCol, runnerTarget]);

  if (!runnerModalOpen || !targetCol || !runnerTarget) return null;

  const startRun = async () => {
    setRunning(true);
    setStopRequested(false);

    const initial: RunItemResult[] = leafItems.map((it) => {
      const spec = postmanItemToRequestSpec(it);
      return {
        id: spec.id,
        name: it.name,
        spec,
        status: "pending",
        assertions: [],
      };
    });
    setResults(initial);

    let aborted = false;
    for (let i = 0; i < initial.length; i++) {
      if (aborted) break;
      const current = initial[i];
      setResults((prev) =>
        prev.map((r, idx) => (idx === i ? { ...r, status: "running" } : r))
      );

      try {
        const auto = automationMap[current.spec.id] ?? {
          extractors: [],
          assertions: [],
        };
        const vars = getActiveVariables(runnerTarget.colIdx);
        const effAuth = resolveEffectiveAuth(
          current.spec.auth,
          targetCol,
          current.spec.id
        );
        const res = await sendHttpRequest({
          spec: { ...current.spec, auth: effAuth.auth },
          variables: vars,
          extractors: auto.extractors,
          assertions: auto.assertions,
        });

        for (const ext of res.extracted) {
          await setVariableInActiveEnv(ext.variable, ext.value);
        }

        const allAssertsOk =
          res.assertions.length === 0
            ? res.response.status_code < 400
            : res.assertions.every((a) => a.passed);

        setResults((prev) =>
          prev.map((r, idx) =>
            idx === i
              ? {
                  ...r,
                  status: allAssertsOk ? "pass" : "fail",
                  response: res.response,
                  assertions: res.assertions,
                }
              : r
          )
        );
      } catch (err) {
        setResults((prev) =>
          prev.map((r, idx) =>
            idx === i ? { ...r, status: "error", error: String(err) } : r
          )
        );
      }

      if (stopRequested) aborted = true;
    }

    setRunning(false);
    await refreshHistory();
  };

  const completedScenarios: EvidenceScenarioInput[] = results
    .filter((r) => r.response !== undefined)
    .map((r) => ({
      scenario_name: `${r.name} (${r.response!.status_code})`,
      request: r.spec,
      response: r.response!,
      assertions: r.assertions,
    }));

  const passedCount = results.filter((r) => r.status === "pass").length;
  const failedCount = results.filter(
    (r) => r.status === "fail" || r.status === "error"
  ).length;

  return (
    <div
      onClick={closeRunnerModal}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">
              Collection Runner — {targetCol.info.name}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {leafItems.length} request(s) • Runs sequentially with Auth Inheritance &amp; Variable Extraction
            </p>
          </div>
          <div className="flex items-center gap-2">
            {completedScenarios.length > 0 && !running && (
              <button
                onClick={() => {
                  closeRunnerModal();
                  openBatchEvidence(
                    `${targetCol.info.name} — Batch Run`,
                    completedScenarios
                  );
                }}
                className="flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                Create Batch Evidence ({completedScenarios.length})
              </button>
            )}
            {!running ? (
              <button
                onClick={() => void startRun()}
                disabled={leafItems.length === 0}
                className="flex items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" /> Run All
              </button>
            ) : (
              <button
                onClick={() => setStopRequested(true)}
                className="flex items-center gap-1.5 rounded bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                <Square className="h-3.5 w-3.5" /> Stop
              </button>
            )}
            <button
              onClick={closeRunnerModal}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {results.length > 0 && (
          <div className="flex items-center gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-base)] px-4 py-2 text-xs">
            <span className="text-emerald-400 font-semibold">Passed: {passedCount}</span>
            <span className="text-rose-400 font-semibold">Failed/Error: {failedCount}</span>
            <span className="text-[var(--text-muted)]">Total: {results.length}</span>
          </div>
        )}

        <div className="flex-1 space-y-1.5 overflow-y-auto p-3 text-xs">
          {(results.length > 0
            ? results
            : leafItems.map((it): RunItemResult => {
                const s = postmanItemToRequestSpec(it);
                return {
                  id: s.id,
                  name: it.name,
                  spec: s,
                  status: "pending",
                  assertions: [],
                };
              })
          ).map((row, idx) => (
            <div
              key={`${row.id}-${idx}`}
              className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                {row.status === "pass" && (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                )}
                {(row.status === "fail" || row.status === "error") && (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-500" />
                )}
                <span className="w-12 shrink-0 font-mono-code text-[10px] font-bold text-cyan-400">
                  {row.spec.method}
                </span>
                <div className="min-w-0">
                  <div className="truncate font-medium">{row.name}</div>
                  <div className="truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                    {row.spec.url}
                  </div>
                </div>
              </div>

              <div className="shrink-0 tabular-nums text-[11px]">
                {row.status === "running" && (
                  <span className="text-amber-400">Running...</span>
                )}
                {row.response && (
                  <span className="font-mono-code text-[var(--text-secondary)]">
                    {row.response.status_code} · {row.response.timing.total_ms} ms
                  </span>
                )}
                {row.error && <span className="text-rose-400">{row.error}</span>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
