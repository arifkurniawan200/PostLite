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
import { interpolateText, resolveEffectiveAuth } from "@/lib/variables";
import {
  buildDefaultFlowGraph,
  extractValueByPath,
  type FlowGraph,
} from "@/lib/flowRunner";
import {
  FlowRunnerCanvas,
  type NodeRunDetail,
  type NodeRunState,
} from "./FlowRunnerCanvas";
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
  resolvedUrl?: string;
  resolvedHeaders?: Array<{ key: string; value: string }>;
  resolvedBody?: string;
  extractedVars?: Array<{ variable: string; value: string }>;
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
    getResolvedVariableMap,
    setVariableInActiveEnv,
    openBatchEvidence,
    refreshHistory,
  } = useAppStore();

  const [viewMode, setViewMode] = useState<"list" | "flow">("list");
  const [results, setResults] = useState<RunItemResult[]>([]);
  const [running, setRunning] = useState(false);
  const [stopRequested, setStopRequested] = useState(false);
  const [stopOnFail, setStopOnFail] = useState(false);
  const [orderedItems, setOrderedItems] = useState<PostmanItem[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [selectedResultIdx, setSelectedResultIdx] = useState<number | null>(null);
  const [listInspectorTab, setListInspectorTab] = useState<
    "response" | "request" | "assertions" | "extracted"
  >("response");
  const [nodeStates, setNodeStates] = useState<Record<string, NodeRunState>>({});
  const [nodeRunDetails, setNodeRunDetails] = useState<Record<string, NodeRunDetail>>({});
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
    setSelectedResultIdx(null);
    setNodeStates({});
    setNodeRunDetails({});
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
    setSelectedResultIdx(null);

    const initial: RunItemResult[] = orderedItems.map((it) => {
      const spec = postmanItemToRequestSpec(it);
      return {
        id: spec.id,
        name: it.name,
        spec,
        status: "pending",
        assertions: [],
        extractedVars: [],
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

      let stepPassed = false;
      try {
        const auto = automationMap[current.spec.id] ?? {
          extractors: [],
          assertions: [],
        };
        const vars = getActiveVariables(runnerTarget.colIdx);
        const resolvedMap = getResolvedVariableMap(runnerTarget.colIdx);
        const effAuth = resolveEffectiveAuth(
          current.spec.auth,
          targetCol,
          current.spec.id
        );
        const resolvedUrl = interpolateText(current.spec.url, resolvedMap);
        const resolvedHeaders = current.spec.headers
          .filter((h) => h.enabled)
          .map((h) => ({
            key: interpolateText(h.key, resolvedMap),
            value: interpolateText(h.value, resolvedMap),
          }));
        const resolvedBody =
          current.spec.body.mode === "raw"
            ? interpolateText(current.spec.body.raw, resolvedMap)
            : "";

        const res = await sendHttpRequest({
          spec: { ...current.spec, auth: effAuth.auth },
          variables: vars,
          extractors: auto.extractors,
          assertions: auto.assertions,
        });

        for (const ext of res.extracted) {
          await setVariableInActiveEnv(ext.variable, ext.value);
        }

        stepPassed =
          res.assertions.length === 0
            ? res.response.status_code < 400
            : res.assertions.every((a) => a.passed);

        setResults((prev) =>
          prev.map((r, idx) =>
            idx === i
              ? {
                  ...r,
                  status: stepPassed ? "pass" : "fail",
                  response: res.response,
                  resolvedUrl,
                  resolvedHeaders,
                  resolvedBody,
                  extractedVars: res.extracted,
                  assertions: res.assertions,
                }
              : r
          )
        );
        setSelectedResultIdx((prev) => (prev === null ? i : prev));
      } catch (err) {
        setResults((prev) =>
          prev.map((r, idx) =>
            idx === i ? { ...r, status: "error", error: String(err) } : r
          )
        );
      }

      if (stopRequested || (stopOnFail && !stepPassed)) aborted = true;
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
    setNodeRunDetails({});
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
      let resolvedUrl = spec.url;
      let resolvedHeaders: Array<{ key: string; value: string }> = [];
      let resolvedBody = "";
      let collectedExtracted: Array<{ variable: string; value: string }> = [];
      let respObj: HttpResponseData | undefined = undefined;
      let errMsg: string | undefined = undefined;

      try {
        const auto = automationMap[spec.id] ?? { extractors: [], assertions: [] };
        const vars = getActiveVariables(runnerTarget.colIdx);
        const resolvedMap = getResolvedVariableMap(runnerTarget.colIdx);
        const effAuth = resolveEffectiveAuth(spec.auth, targetCol, spec.id);
        resolvedUrl = interpolateText(spec.url, resolvedMap);
        resolvedHeaders = spec.headers
          .filter((h) => h.enabled)
          .map((h) => ({
            key: interpolateText(h.key, resolvedMap),
            value: interpolateText(h.value, resolvedMap),
          }));
        resolvedBody =
          spec.body.mode === "raw"
            ? interpolateText(spec.body.raw, resolvedMap)
            : "";

        const res = await sendHttpRequest({
          spec: { ...spec, auth: effAuth.auth },
          variables: vars,
          extractors: auto.extractors,
          assertions: auto.assertions,
        });

        for (const ext of res.extracted) {
          await setVariableInActiveEnv(ext.variable, ext.value);
          collectedExtracted.push({ variable: ext.variable, value: ext.value });
        }

        passed =
          res.assertions.length === 0
            ? res.response.status_code < 400
            : res.assertions.every((a) => a.passed);

        respObj = res.response;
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
          resolvedUrl,
          resolvedHeaders,
          resolvedBody,
          extractedVars: collectedExtracted,
          assertions: res.assertions,
        });
      } catch (err) {
        errMsg = String(err);
        setNodeStates((prev) => ({
          ...prev,
          [nodeId]: { status: "error", error: errMsg },
        }));
        flowResults.push({
          id: spec.id,
          name: item.name,
          spec,
          status: "error",
          resolvedUrl,
          resolvedHeaders,
          resolvedBody,
          extractedVars: [],
          assertions: [],
          error: errMsg,
        });
      }

      if (stopOnFail && !passed) {
        setNodeRunDetails((prev) => ({
          ...prev,
          [nodeId]: {
            id: spec.id,
            name: item.name,
            spec,
            status: errMsg ? "error" : passed ? "pass" : "fail",
            response: respObj,
            resolvedUrl,
            resolvedHeaders,
            resolvedBody,
            extractedVars: collectedExtracted,
            error: errMsg,
          },
        }));
        break;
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
            const varName = m.targetVar.trim();
            await setVariableInActiveEnv(varName, val);
            collectedExtracted.push({ variable: varName, value: val });
          }
        }

        setActiveEdgeIds((prev) => new Set([...prev, edge.id]));
        if (!visited.has(edge.toNodeId)) {
          queue.push(edge.toNodeId);
        }
      }

      setNodeRunDetails((prev) => ({
        ...prev,
        [nodeId]: {
          id: spec.id,
          name: item.name,
          spec,
          status: errMsg ? "error" : passed ? "pass" : "fail",
          response: respObj,
          resolvedUrl,
          resolvedHeaders,
          resolvedBody,
          extractedVars: collectedExtracted,
          error: errMsg,
        },
      }));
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
  const completedCount = passedCount + failedCount;
  const passRatePct =
    completedCount > 0 ? Math.round((passedCount / completedCount) * 100) : 0;
  const totalDurationMs = results.reduce(
    (acc, r) => acc + (r.response?.timing.total_ms ?? 0),
    0
  );
  const selectedResult =
    selectedResultIdx !== null ? results[selectedResultIdx] ?? null : null;

  const formatPretty = (raw: string) => {
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  };

  return (
    <div
      onClick={closeRunnerModal}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bento-panel flex h-[86vh] w-full flex-col overflow-hidden bg-[var(--bg-base)]/95 shadow-2xl ${
          viewMode === "flow" || selectedResult ? "max-w-6xl" : "max-w-3xl"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-4 py-3">
          <div className="flex items-center gap-3">
            <div>
              <h2 className="text-sm font-semibold">
                Collection Runner — {targetCol.info.name}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {leafItems.length} request(s) • Auth Inheritance &amp; Variable Extraction
              </p>
            </div>
            <div className="flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)] p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 ${
                  viewMode === "list"
                    ? "bg-[var(--accent)] text-slate-950 font-semibold"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <List className="h-3 w-3" /> List View
              </button>
              <button
                type="button"
                onClick={() => setViewMode("flow")}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 ${
                  viewMode === "flow"
                    ? "bg-cyan-600 text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <GitBranch className="h-3 w-3" /> Flow Graph
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)]"
              title="Stop execution immediately if a request fails (prevents running dependent requests with missing variables)"
            >
              <input
                type="checkbox"
                checked={stopOnFail}
                onChange={(e) => setStopOnFail(e.target.checked)}
              />
              <span>Stop on Fail</span>
            </label>

            {completedScenarios.length > 0 && !running && (
              <button
                onClick={() => {
                  closeRunnerModal();
                  openBatchEvidence(
                    `${targetCol.info.name} — Batch Run`,
                    completedScenarios
                  );
                }}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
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
                className="flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:brightness-110 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {viewMode === "flow" ? "Run Flow" : "Run All"}
              </button>
            ) : (
              <button
                onClick={() => setStopRequested(true)}
                className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                <Square className="h-3.5 w-3.5" /> Stop
              </button>
            )}
            <button
              onClick={closeRunnerModal}
              className="rounded-xl p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {results.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 px-4 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span
                className={`rounded-full px-2.5 py-0.5 font-semibold ${
                  passRatePct === 100
                    ? "bg-emerald-500/20 text-emerald-400"
                    : passRatePct >= 50
                    ? "bg-amber-500/20 text-amber-300"
                    : "bg-rose-500/20 text-rose-400"
                }`}
              >
                {passRatePct}% Success ({passedCount}/{completedCount})
              </span>
              <span className="font-semibold text-emerald-400">Passed: {passedCount}</span>
              <span className="font-semibold text-rose-400">Failed/Error: {failedCount}</span>
              <span className="text-[var(--text-muted)]">
                Total Time: {totalDurationMs} ms
              </span>
            </div>
            <div className="flex h-2 w-44 overflow-hidden rounded-full bg-slate-800">
              {completedCount > 0 && (
                <>
                  <div
                    style={{ width: `${(passedCount / completedCount) * 100}%` }}
                    className="bg-emerald-500 transition-all"
                  />
                  <div
                    style={{ width: `${(failedCount / completedCount) * 100}%` }}
                    className="bg-rose-500 transition-all"
                  />
                </>
              )}
            </div>
          </div>
        )}

        {viewMode === "flow" ? (
          <FlowRunnerCanvas
            leafItems={leafItems}
            graph={currentGraph}
            onChange={(next) => saveFlowGraph(flowKey, next)}
            nodeStates={nodeStates}
            nodeRunDetails={nodeRunDetails}
            activeEdgeIds={activeEdgeIds}
            responseHistory={responseHistory}
          />
        ) : (
          <div className="flex min-h-0 flex-1 overflow-hidden">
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
              ).map((row, idx) => {
                const isSelected = results.length > 0 && selectedResultIdx === idx;
                return (
                  <div
                    key={`${row.id}-${idx}`}
                    draggable={!running && results.length === 0}
                    onClick={() => {
                      if (results.length > 0) setSelectedResultIdx(idx);
                    }}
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
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 transition ${
                      results.length > 0 ? "cursor-pointer" : ""
                    } ${
                      isSelected
                        ? "border-cyan-400/80 bg-cyan-500/10"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                    }`}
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
                          {row.resolvedUrl ?? row.spec.url}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 tabular-nums text-[11px]">
                      {(row.extractedVars?.length ?? 0) > 0 && (
                        <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                          +{row.extractedVars!.length} var
                        </span>
                      )}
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
                );
              })}
            </div>

            {selectedResult && (
              <aside className="flex w-[440px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 p-3 text-xs overflow-hidden">
                <div className="mb-2 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{selectedResult.name}</div>
                    <div className="truncate font-mono-code text-[10px] text-[var(--text-muted)]">
                      {selectedResult.spec.method}{" "}
                      {selectedResult.resolvedUrl ?? selectedResult.spec.url}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedResultIdx(null)}
                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mb-2 grid grid-cols-4 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] p-0.5 text-[10px] font-medium">
                  {(["response", "request", "assertions", "extracted"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setListInspectorTab(t)}
                      className={`rounded-md py-1 capitalize ${
                        listInspectorTab === t
                          ? "bg-[var(--accent)] text-slate-950 font-semibold"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {t === "extracted"
                        ? `Vars (${selectedResult.extractedVars?.length ?? 0})`
                        : t === "assertions"
                        ? `Assert (${selectedResult.assertions.length})`
                        : t}
                    </button>
                  ))}
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto space-y-2">
                  {listInspectorTab === "response" && (
                    <>
                      {selectedResult.error ? (
                        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 font-mono-code text-[11px] text-rose-300">
                          {selectedResult.error}
                        </div>
                      ) : selectedResult.response ? (
                        <>
                          <div className="flex items-center justify-between text-[11px]">
                            <span
                              className={`rounded px-2 py-0.5 font-semibold ${
                                selectedResult.status === "pass"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-rose-500/20 text-rose-300"
                              }`}
                            >
                              {selectedResult.response.status_code}{" "}
                              {selectedResult.response.status_text}
                            </span>
                            <span className="font-mono-code text-[var(--text-muted)]">
                              {selectedResult.response.timing.total_ms} ms ·{" "}
                              {(selectedResult.response.size_bytes / 1024).toFixed(2)} KB
                            </span>
                          </div>
                          <pre className="overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2.5 font-mono-code text-[11px]">
                            {formatPretty(selectedResult.response.body)}
                          </pre>
                        </>
                      ) : (
                        <p className="text-[var(--text-muted)]">Pending execution...</p>
                      )}
                    </>
                  )}

                  {listInspectorTab === "request" && (
                    <div className="space-y-2 text-[11px]">
                      <div>
                        <div className="mb-1 font-semibold text-[var(--text-secondary)]">
                          Resolved URL
                        </div>
                        <div className="break-all rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2 font-mono-code">
                          {selectedResult.spec.method}{" "}
                          {selectedResult.resolvedUrl ?? selectedResult.spec.url}
                        </div>
                      </div>
                      {selectedResult.resolvedHeaders &&
                        selectedResult.resolvedHeaders.length > 0 && (
                          <div>
                            <div className="mb-1 font-semibold text-[var(--text-secondary)]">
                              Headers ({selectedResult.resolvedHeaders.length})
                            </div>
                            <div className="space-y-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2 font-mono-code text-[10px]">
                              {selectedResult.resolvedHeaders.map((h, i) => (
                                <div key={i} className="break-all">
                                  <span className="text-cyan-300">{h.key}:</span> {h.value}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      {selectedResult.resolvedBody && (
                        <div>
                          <div className="mb-1 font-semibold text-[var(--text-secondary)]">
                            Request Body
                          </div>
                          <pre className="overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2 font-mono-code text-[10px]">
                            {formatPretty(selectedResult.resolvedBody)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}

                  {listInspectorTab === "assertions" && (
                    <div className="space-y-1.5">
                      {selectedResult.assertions.length === 0 ? (
                        <p className="text-[var(--text-muted)]">
                          No assertions configured (checked HTTP &lt; 400).
                        </p>
                      ) : (
                        selectedResult.assertions.map((a) => (
                          <div
                            key={a.id}
                            className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2.5 py-1.5"
                          >
                            <span className="font-medium">{a.label}</span>
                            <span
                              className={`text-[10px] font-semibold ${
                                a.passed ? "text-emerald-400" : "text-rose-400"
                              }`}
                            >
                              {a.passed ? "PASS" : `FAIL (${a.actual})`}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {listInspectorTab === "extracted" && (
                    <div className="space-y-1.5">
                      {!selectedResult.extractedVars ||
                      selectedResult.extractedVars.length === 0 ? (
                        <p className="text-[var(--text-muted)]">
                          No variables extracted from this request. Add extractors in the Extract tab to pass values to subsequent requests.
                        </p>
                      ) : (
                        selectedResult.extractedVars.map((ev, i) => (
                          <div
                            key={i}
                            className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 font-mono-code text-[11px]"
                          >
                            <div className="font-semibold text-emerald-300">
                              {`{{${ev.variable}}}`}
                            </div>
                            <div className="mt-0.5 break-all text-[var(--text-secondary)]">
                              {ev.value}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
