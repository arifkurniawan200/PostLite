import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  FileCheck2,
  GitBranch,
  GripVertical,
  List,
  Play,
  Square,
  X,
  XCircle,
} from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { sendHttpRequest } from "@/lib/ipc";
import { postmanItemToRequestSpec } from "@/lib/postmanClient";
import { resolveEffectiveAuth } from "@/lib/variables";
import {
  buildDefaultFlowGraph,
  extractValueByPath,
  type FlowGraph,
} from "@/lib/flowRunner";
import { FlowRunnerCanvas, type NodeRunState } from "./FlowRunnerCanvas";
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
    flowGraphs,
    saveFlowGraph,
    responseHistory,
    getActiveVariables,
    setVariableInActiveEnv,
    openBatchEvidence,
    refreshHistory,
  } = useAppStore();

  const [viewMode, setViewMode] = useState<"list" | "flow">("list");
  const [results, setResults] = useState<RunItemResult[]>([]);
  const [running, setRunning] = useState(false);
  const [stopRequested, setStopRequested] = useState(false);
  const [orderedItems, setOrderedItems] = useState<PostmanItem[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [nodeStates, setNodeStates] = useState<Record<string, NodeRunState>>({});
  const [activeEdgeIds, setActiveEdgeIds] = useState<Set<string>>(new Set());

  const targetCol =
    runnerTarget !== null ? collections[runnerTarget.colIdx]?.collection : null;

  const leafItems = useMemo(() => {
    if (!targetCol || !runnerTarget) return [];
    return collectLeafRequests(targetCol.item, runnerTarget.folderId);
  }, [targetCol, runnerTarget]);

  useEffect(() => {
    setOrderedItems(leafItems);
    setResults([]);
    setNodeStates({});
    setActiveEdgeIds(new Set());
  }, [leafItems]);

  const flowKey = runnerTarget
    ? `${runnerTarget.colIdx}:${runnerTarget.folderId ?? "root"}`
    : "default";

  const currentGraph: FlowGraph = useMemo(() => {
    return flowGraphs[flowKey] ?? buildDefaultFlowGraph(leafItems);
  }, [flowGraphs, flowKey, leafItems]);

  if (!runnerModalOpen || !targetCol || !runnerTarget) return null;

  const startListRun = async () => {
    setRunning(true);
    setStopRequested(false);

    const initial: RunItemResult[] = orderedItems.map((it) => {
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

  const startFlowRun = async () => {
    if (currentGraph.nodes.length === 0) return;
    setRunning(true);
    setStopRequested(false);
    setResults([]);
    setNodeStates({});
    setActiveEdgeIds(new Set());

    const itemById = new Map<string, PostmanItem>();
    for (const it of leafItems) {
      const s = postmanItemToRequestSpec(it);
      itemById.set(s.id, it);
    }

    const incoming = new Set(currentGraph.edges.map((e) => e.toNodeId));
    const startNodes = currentGraph.nodes.filter((n) => !incoming.has(n.id));
    const queue = (startNodes.length > 0 ? startNodes : [currentGraph.nodes[0]]).map(
      (n) => n.id
    );
    const visited = new Set<string>();
    const flowResults: RunItemResult[] = [];

    while (queue.length > 0) {
      if (stopRequested) break;
      const nodeId = queue.shift()!;
      if (visited.has(nodeId)) continue;
      visited.add(nodeId);

      const node = currentGraph.nodes.find((n) => n.id === nodeId);
      if (!node) continue;
      const item = itemById.get(node.requestId);
      if (!item) continue;

      const spec = postmanItemToRequestSpec(item);
      setNodeStates((prev) => ({
        ...prev,
        [nodeId]: { status: "running" },
      }));

      let passed = false;
      let respStatusCode: number | undefined = undefined;
      let respBody = "";
      let respHeaders: Array<{ key: string; value: string }> = [];

      try {
        const auto = automationMap[spec.id] ?? { extractors: [], assertions: [] };
        const vars = getActiveVariables(runnerTarget.colIdx);
        const effAuth = resolveEffectiveAuth(spec.auth, targetCol, spec.id);
        const res = await sendHttpRequest({
          spec: { ...spec, auth: effAuth.auth },
          variables: vars,
          extractors: auto.extractors,
          assertions: auto.assertions,
        });

        for (const ext of res.extracted) {
          await setVariableInActiveEnv(ext.variable, ext.value);
        }

        passed =
          res.assertions.length === 0
            ? res.response.status_code < 400
            : res.assertions.every((a) => a.passed);

        respStatusCode = res.response.status_code;
        respBody = res.response.body;
        respHeaders = res.response.headers;

        setNodeStates((prev) => ({
          ...prev,
          [nodeId]: {
            status: passed ? "pass" : "fail",
            statusCode: res.response.status_code,
            durationMs: res.response.timing.total_ms,
          },
        }));

        flowResults.push({
          id: spec.id,
          name: item.name,
          spec,
          status: passed ? "pass" : "fail",
          response: res.response,
          assertions: res.assertions,
        });
      } catch (err) {
        setNodeStates((prev) => ({
          ...prev,
          [nodeId]: { status: "error", error: String(err) },
        }));
        flowResults.push({
          id: spec.id,
          name: item.name,
          spec,
          status: "error",
          assertions: [],
          error: String(err),
        });
      }

      // Traverse matching outgoing edges & extract mapped keys for next nodes
      const outgoingEdges = currentGraph.edges.filter((e) => e.fromNodeId === nodeId);
      for (const edge of outgoingEdges) {
        let shouldFollow =
          edge.condition === "always" ||
          (edge.condition === "on_pass" && passed) ||
          (edge.condition === "on_fail" && !passed);

        if (shouldFollow && edge.statusMatch?.trim()) {
          const rule = edge.statusMatch.trim().toLowerCase();
          if (respStatusCode === undefined) {
            shouldFollow = false;
          } else if (rule.endsWith("xx") && rule.length === 3) {
            shouldFollow = Math.floor(respStatusCode / 100) === Number(rule[0]);
          } else {
            const allowed = rule.split(",").map((s) => Number(s.trim()));
            shouldFollow = allowed.includes(respStatusCode);
          }
        }

        if (!shouldFollow) continue;

        for (const m of edge.mappings) {
          if (!m.targetVar.trim()) continue;
          if (m.source !== "status_code" && !m.expression.trim()) continue;
          const val = extractValueByPath(
            respBody,
            respHeaders,
            m.source,
            m.expression,
            respStatusCode
          );
          if (val !== null) {
            await setVariableInActiveEnv(m.targetVar.trim(), val);
          }
        }

        setActiveEdgeIds((prev) => new Set([...prev, edge.id]));
        if (!visited.has(edge.toNodeId)) {
          queue.push(edge.toNodeId);
        }
      }
    }

    setResults(flowResults);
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
        className={`flex h-[86vh] w-full flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl ${
          viewMode === "flow" ? "max-w-6xl" : "max-w-3xl"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-3">
            <div>
              <h2 className="text-sm font-semibold">
                Collection Runner — {targetCol.info.name}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {leafItems.length} request(s) • Auth Inheritance &amp; Variable Extraction
              </p>
            </div>
            <div className="flex rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`flex items-center gap-1 rounded px-2.5 py-1 ${
                  viewMode === "list"
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <List className="h-3 w-3" /> List View
              </button>
              <button
                type="button"
                onClick={() => setViewMode("flow")}
                className={`flex items-center gap-1 rounded px-2.5 py-1 ${
                  viewMode === "flow"
                    ? "bg-cyan-600 text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <GitBranch className="h-3 w-3" /> Flow Graph
              </button>
            </div>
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
                onClick={() =>
                  void (viewMode === "flow" ? startFlowRun() : startListRun())
                }
                disabled={leafItems.length === 0}
                className="flex items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {viewMode === "flow" ? "Run Flow" : "Run All"}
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
            <span className="font-semibold text-emerald-400">Passed: {passedCount}</span>
            <span className="font-semibold text-rose-400">Failed/Error: {failedCount}</span>
            <span className="text-[var(--text-muted)]">Executed: {results.length}</span>
          </div>
        )}

        {viewMode === "flow" ? (
          <FlowRunnerCanvas
            leafItems={leafItems}
            graph={currentGraph}
            onChange={(next) => saveFlowGraph(flowKey, next)}
            nodeStates={nodeStates}
            activeEdgeIds={activeEdgeIds}
            responseHistory={responseHistory}
          />
        ) : (
          <div className="flex-1 space-y-1.5 overflow-y-auto p-3 text-xs">
            {(results.length > 0
              ? results
              : orderedItems.map((it): RunItemResult => {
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
                draggable={!running && results.length === 0}
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx === null || dragIdx === idx) return;
                  const next = [...orderedItems];
                  const [moved] = next.splice(dragIdx, 1);
                  next.splice(idx, 0, moved);
                  setOrderedItems(next);
                  setDragIdx(null);
                }}
                className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {!running && results.length === 0 && (
                    <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-[var(--text-muted)]" />
                  )}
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
        )}
      </div>
    </div>
  );
}
