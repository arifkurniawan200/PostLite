import { useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  GitBranch,
  LayoutGrid,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  autoLayoutFlowGraph,
  collectJsonPathsForQuickPick,
  type FlowCondition,
  type FlowEdge,
  type FlowGraph,
  type FlowNode,
} from "@/lib/flowRunner";
import { postmanItemToRequestSpec } from "@/lib/postmanClient";
import type { HttpRequestSpec, HttpResponseData, PostmanItem } from "@/types/postlite";
import type { ResponseSnapshot } from "@/stores/appStore";

export interface NodeRunState {
  status: "pending" | "running" | "pass" | "fail" | "error";
  statusCode?: number;
  durationMs?: number;
  error?: string;
}

export interface NodeRunDetail {
  id: string;
  name: string;
  spec: HttpRequestSpec;
  status: "pending" | "running" | "pass" | "fail" | "error";
  response?: HttpResponseData;
  resolvedUrl?: string;
  resolvedHeaders?: Array<{ key: string; value: string }>;
  resolvedBody?: string;
  extractedVars?: Array<{ variable: string; value: string }>;
  error?: string;
}

const NODE_W = 236;
const NODE_H = 98;

function bezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(Math.abs(x2 - x1) * 0.52, 56);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

function methodBadgeStyle(method: string): string {
  const m = method.toUpperCase();
  if (m === "GET") return "bg-sky-500/20 text-sky-300 border-sky-500/40";
  if (m === "POST") return "bg-amber-500/20 text-amber-300 border-amber-500/40";
  if (m === "PUT" || m === "PATCH") return "bg-violet-500/20 text-violet-300 border-violet-500/40";
  if (m === "DELETE") return "bg-rose-500/20 text-rose-300 border-rose-500/40";
  return "bg-slate-500/20 text-slate-300 border-slate-500/40";
}

export function FlowRunnerCanvas({
  leafItems,
  graph,
  onChange,
  nodeStates,
  nodeRunDetails,
  activeEdgeIds,
  responseHistory,
}: {
  leafItems: PostmanItem[];
  graph: FlowGraph;
  onChange: (next: FlowGraph) => void;
  nodeStates: Record<string, NodeRunState>;
  nodeRunDetails?: Record<string, NodeRunDetail>;
  activeEdgeIds: Set<string>;
  responseHistory: Record<string, ResponseSnapshot[]>;
}) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [librarySearch, setLibrarySearch] = useState("");
  const [nodeInspectorTab, setNodeInspectorTab] = useState<"response" | "request" | "extracted">("response");
  const [quickPicker, setQuickPicker] = useState<{
    x: number;
    y: number;
    fromNodeId?: string;
  } | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [draggingNode, setDraggingNode] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const [panning, setPanning] = useState<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [connecting, setConnecting] = useState<{
    fromNodeId: string;
    x: number;
    y: number;
  } | null>(null);

  const specById = useMemo(() => {
    const map = new Map<string, { item: PostmanItem; spec: HttpRequestSpec }>();
    for (const it of leafItems) {
      const spec = postmanItemToRequestSpec(it);
      map.set(spec.id, { item: it, spec });
    }
    return map;
  }, [leafItems]);

  const filteredLibrary = useMemo(() => {
    const q = librarySearch.trim().toLowerCase();
    if (!q) return leafItems;
    return leafItems.filter((it) => {
      const spec = postmanItemToRequestSpec(it);
      return (
        it.name.toLowerCase().includes(q) ||
        spec.method.toLowerCase().includes(q) ||
        spec.url.toLowerCase().includes(q)
      );
    });
  }, [leafItems, librarySearch]);

  const filteredPickerItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return leafItems;
    return leafItems.filter((it) => {
      const spec = postmanItemToRequestSpec(it);
      return (
        it.name.toLowerCase().includes(q) ||
        spec.method.toLowerCase().includes(q) ||
        spec.url.toLowerCase().includes(q)
      );
    });
  }, [leafItems, pickerSearch]);

  const selectedEdge = useMemo(
    () => graph.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [graph.edges, selectedEdgeId]
  );

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [graph.nodes, selectedNodeId]
  );

  const quickPickPaths = useMemo(() => {
    if (!selectedEdge) return [];
    const fromNode = graph.nodes.find((n) => n.id === selectedEdge.fromNodeId);
    if (!fromNode) return [];
    const entry = specById.get(fromNode.requestId);
    const histBody = responseHistory[fromNode.requestId]?.[0]?.body;
    const exBody = entry?.item.response?.[0]?.body;
    return collectJsonPathsForQuickPick(histBody || exBody || "");
  }, [selectedEdge, graph.nodes, specById, responseHistory]);

  const getCanvasCoords = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left + (canvasRef.current?.scrollLeft ?? 0)) / zoom,
      y: (clientY - rect.top + (canvasRef.current?.scrollTop ?? 0)) / zoom,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panning && canvasRef.current) {
      canvasRef.current.scrollLeft = panning.scrollLeft - (e.clientX - panning.startX);
      canvasRef.current.scrollTop = panning.scrollTop - (e.clientY - panning.startY);
      return;
    }
    const pt = getCanvasCoords(e.clientX, e.clientY);
    if (draggingNode) {
      const nextX = Math.max(16, Math.round(pt.x - draggingNode.offsetX));
      const nextY = Math.max(16, Math.round(pt.y - draggingNode.offsetY));
      onChange({
        ...graph,
        nodes: graph.nodes.map((n) =>
          n.id === draggingNode.id ? { ...n, x: nextX, y: nextY } : n
        ),
      });
    } else if (connecting) {
      setConnecting({ ...connecting, x: pt.x, y: pt.y });
    }
  };

  const handlePointerUp = () => {
    if (panning) setPanning(null);
    if (draggingNode) setDraggingNode(null);
    if (connecting) {
      // Dropped wire onto empty canvas -> open Quick Endpoint Picker at drop point
      setQuickPicker({
        x: Math.max(24, Math.round(connecting.x)),
        y: Math.max(24, Math.round(connecting.y - NODE_H / 2)),
        fromNodeId: connecting.fromNodeId,
      });
      setPickerSearch("");
      setConnecting(null);
    }
  };

  const completeConnection = (toNodeId: string) => {
    if (!connecting || connecting.fromNodeId === toNodeId) {
      setConnecting(null);
      return;
    }
    const duplicate = graph.edges.some(
      (e) => e.fromNodeId === connecting.fromNodeId && e.toNodeId === toNodeId
    );
    if (!duplicate) {
      const newEdge: FlowEdge = {
        id: `edge-${crypto.randomUUID().slice(0, 8)}`,
        fromNodeId: connecting.fromNodeId,
        toNodeId,
        condition: "on_pass",
        mappings: [],
      };
      onChange({ ...graph, edges: [...graph.edges, newEdge] });
      setSelectedEdgeId(newEdge.id);
      setSelectedNodeId(null);
    }
    setConnecting(null);
  };

  const addNodeAt = (requestId: string, x: number, y: number) => {
    const newNode: FlowNode = {
      id: `node-${crypto.randomUUID().slice(0, 8)}`,
      requestId,
      x: Math.max(16, Math.round(x)),
      y: Math.max(16, Math.round(y)),
    };
    onChange({ ...graph, nodes: [...graph.nodes, newNode] });
    setSelectedNodeId(newNode.id);
    setSelectedEdgeId(null);
  };

  const removeNode = (nodeId: string) => {
    onChange({
      nodes: graph.nodes.filter((n) => n.id !== nodeId),
      edges: graph.edges.filter((e) => e.fromNodeId !== nodeId && e.toNodeId !== nodeId),
    });
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
  };

  const updateEdge = (edgeId: string, patch: Partial<FlowEdge>) => {
    onChange({
      ...graph,
      edges: graph.edges.map((e) => (e.id === edgeId ? { ...e, ...patch } : e)),
    });
  };

  const removeEdge = (edgeId: string) => {
    onChange({
      ...graph,
      edges: graph.edges.filter((e) => e.id !== edgeId),
    });
    if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
  };

  const maxLatencyMs = useMemo(() => {
    const vals = Object.values(nodeStates)
      .map((s) => s.durationMs ?? 0)
      .filter((v) => v > 0);
    return Math.max(200, ...vals);
  }, [nodeStates]);

  const canvasWidth = Math.max(
    900,
    ...graph.nodes.map((n) => n.x + NODE_W + 100)
  );
  const canvasHeight = Math.max(
    500,
    ...graph.nodes.map((n) => n.y + NODE_H + 100)
  );

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden text-xs">
      {/* Left Palette: Flow Library */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-base)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-2 text-[11px] font-semibold text-[var(--text-secondary)]">
          <span>Flow Library</span>
          <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
            {filteredLibrary.length}
          </span>
        </div>
        <div className="border-b border-[var(--border-subtle)] p-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1">
            <Search className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
            <input
              value={librarySearch}
              onChange={(e) => setLibrarySearch(e.target.value)}
              placeholder="Search endpoint..."
              className="w-full bg-transparent text-[11px] outline-none placeholder:text-[var(--text-muted)]"
            />
            {librarySearch && (
              <button
                type="button"
                onClick={() => setLibrarySearch("")}
                className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
        <div className="flex-1 space-y-1.5 overflow-y-auto p-2">
          {filteredLibrary.map((it) => {
            const spec = postmanItemToRequestSpec(it);
            return (
              <div
                key={spec.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/postlite-req-id", spec.id);
                }}
                className="group flex cursor-grab items-center justify-between gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 transition hover:border-cyan-500/50 hover:bg-[var(--bg-hover)]"
              >
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-medium text-[var(--text-primary)]">
                    {it.name}
                  </div>
                  <span
                    className={`mt-1 inline-block rounded border px-1.5 py-0.2 font-mono-code text-[9px] font-bold ${methodBadgeStyle(
                      spec.method
                    )}`}
                  >
                    {spec.method}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    addNodeAt(
                      spec.id,
                      60 + (graph.nodes.length % 3) * 280,
                      50 + Math.floor(graph.nodes.length / 3) * 140
                    )
                  }
                  className="rounded-md p-1 text-cyan-400 opacity-75 transition hover:bg-cyan-500/15 hover:opacity-100"
                  title="Add step to Flow Canvas"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Center Branching Lanes Canvas */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[#0b101b]">
        <div
          ref={canvasRef}
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.canvasBg) {
              return;
            }
            setPanning({
              startX: e.clientX,
              startY: e.clientY,
              scrollLeft: canvasRef.current?.scrollLeft ?? 0,
              scrollTop: canvasRef.current?.scrollTop ?? 0,
            });
          }}
          onDoubleClick={(e) => {
            if ((e.target as HTMLElement).closest("[data-node-card],[data-edge-lbl],[data-quick-picker]")) {
              return;
            }
            const pt = getCanvasCoords(e.clientX, e.clientY);
            setQuickPicker({
              x: Math.max(24, Math.round(pt.x)),
              y: Math.max(24, Math.round(pt.y)),
            });
            setPickerSearch("");
          }}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const reqId = e.dataTransfer.getData("text/postlite-req-id");
            if (reqId) {
              const pt = getCanvasCoords(e.clientX, e.clientY);
              addNodeAt(reqId, pt.x - NODE_W / 2, pt.y - NODE_H / 2);
            }
          }}
          onClick={() => {
            setSelectedEdgeId(null);
            setSelectedNodeId(null);
            setQuickPicker(null);
          }}
          className="relative flex-1 cursor-grab overflow-auto bg-[linear-gradient(to_right,rgba(148,163,184,0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.06)_1px,transparent_1px)] [background-size:24px_24px] active:cursor-grabbing"
        >
          <div
            data-canvas-bg="1"
            style={{
              width: canvasWidth * zoom,
              height: canvasHeight * zoom,
            }}
            className="relative"
          >
            <div
              style={{
                width: canvasWidth,
                height: canvasHeight,
                transform: `scale(${zoom})`,
                transformOrigin: "top left",
              }}
              className="relative"
            >
              {/* SVG Branching Lanes Layer */}
              <svg
                width={canvasWidth}
                height={canvasHeight}
                className="pointer-events-none absolute inset-0"
              >
                <defs>
                  <marker
                    id="lane-arrow-pass"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="#10b981" />
                  </marker>
                  <marker
                    id="lane-arrow-fail"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="#f43f5e" />
                  </marker>
                  <marker
                    id="lane-arrow-always"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="#38bdf8" />
                  </marker>
                  <marker
                    id="lane-arrow-selected"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="#22d3ee" />
                  </marker>
                </defs>

                {graph.edges.map((edge) => {
                  const from = graph.nodes.find((n) => n.id === edge.fromNodeId);
                  const to = graph.nodes.find((n) => n.id === edge.toNodeId);
                  if (!from || !to) return null;
                  const x1 = from.x + NODE_W;
                  const y1 = from.y + NODE_H / 2;
                  const x2 = to.x;
                  const y2 = to.y + NODE_H / 2;
                  const d = bezierPath(x1, y1, x2, y2);
                  const isSel = edge.id === selectedEdgeId;
                  const isTraversed = activeEdgeIds.has(edge.id);

                  const stroke = isSel
                    ? "#22d3ee"
                    : edge.condition === "on_fail"
                    ? "#f43f5e"
                    : edge.condition === "always"
                    ? "#38bdf8"
                    : "#10b981";

                  const marker = isSel
                    ? "url(#lane-arrow-selected)"
                    : edge.condition === "on_fail"
                    ? "url(#lane-arrow-fail)"
                    : edge.condition === "always"
                    ? "url(#lane-arrow-always)"
                    : "url(#lane-arrow-pass)";

                  return (
                    <g key={edge.id} className="pointer-events-auto cursor-pointer">
                      <path
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={16}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setSelectedEdgeId(edge.id);
                          setSelectedNodeId(null);
                        }}
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke={stroke}
                        strokeOpacity={isSel || isTraversed ? 1 : 0.65}
                        strokeWidth={isSel || isTraversed ? 2.75 : 2}
                        strokeDasharray={edge.condition === "on_fail" ? "6 4" : undefined}
                        markerEnd={marker}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setSelectedEdgeId(edge.id);
                          setSelectedNodeId(null);
                        }}
                      />
                    </g>
                  );
                })}

                {connecting && (() => {
                  const from = graph.nodes.find((n) => n.id === connecting.fromNodeId);
                  if (!from) return null;
                  const x1 = from.x + NODE_W;
                  const y1 = from.y + NODE_H / 2;
                  return (
                    <path
                      d={bezierPath(x1, y1, connecting.x, connecting.y)}
                      fill="none"
                      stroke="#22d3ee"
                      strokeWidth={2.5}
                      strokeDasharray="5 4"
                    />
                  );
                })()}
              </svg>

              {/* Branch Condition + Variable Extraction Chips */}
              {graph.edges.map((edge) => {
                const from = graph.nodes.find((n) => n.id === edge.fromNodeId);
                const to = graph.nodes.find((n) => n.id === edge.toNodeId);
                if (!from || !to) return null;
                const mx = (from.x + NODE_W + to.x) / 2;
                const my = (from.y + to.y + NODE_H) / 2;
                const isSel = edge.id === selectedEdgeId;

                const condLabel =
                  edge.condition === "on_fail"
                    ? "On Fail"
                    : edge.condition === "always"
                    ? "Always"
                    : "On Pass (2xx)";

                const pillStyle = isSel
                  ? "border-cyan-400 bg-cyan-950/95 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.35)]"
                  : edge.condition === "on_fail"
                  ? "border-rose-500/50 bg-rose-950/90 text-rose-300"
                  : edge.condition === "always"
                  ? "border-sky-500/50 bg-sky-950/90 text-sky-300"
                  : "border-emerald-500/50 bg-emerald-950/90 text-emerald-300";

                return (
                  <div
                    key={`lbl-${edge.id}`}
                    style={{ left: mx, top: my, transform: "translate(-50%, -50%)" }}
                    className="absolute flex flex-col items-center gap-1"
                  >
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSelectedEdgeId(edge.id);
                        setSelectedNodeId(null);
                      }}
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold shadow-md transition hover:scale-105 ${pillStyle}`}
                    >
                      {condLabel}
                    </button>
                    {edge.mappings.length > 0 && (
                      <div className="flex flex-wrap justify-center gap-1">
                        {edge.mappings.slice(0, 2).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setSelectedEdgeId(edge.id);
                              setSelectedNodeId(null);
                            }}
                            className="rounded-full border border-emerald-500/40 bg-[#0f172a]/95 px-2 py-0.5 font-mono-code text-[9px] text-emerald-300 shadow"
                          >
                            {`{{${m.targetVar || m.expression}}}`}
                          </button>
                        ))}
                        {edge.mappings.length > 2 && (
                          <span className="rounded-full border border-emerald-500/40 bg-[#0f172a]/95 px-1.5 py-0.5 text-[9px] text-emerald-300">
                            +{edge.mappings.length - 2}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Branching Lanes Organic Node Cards */}
              {graph.nodes.map((node) => {
                const entry = specById.get(node.requestId);
                const info = nodeStates[node.id];
                const st = info?.status ?? "pending";
                const isSel = node.id === selectedNodeId;

                const cardTheme =
                  st === "running"
                    ? "border-amber-400/80 shadow-[0_0_22px_rgba(245,158,11,0.25)]"
                    : st === "pass"
                    ? "border-emerald-500/80 shadow-[0_0_22px_rgba(16,185,129,0.22)]"
                    : st === "fail" || st === "error"
                    ? "border-rose-500/80 shadow-[0_0_22px_rgba(244,63,94,0.25)]"
                    : isSel
                    ? "border-cyan-400/90 shadow-[0_0_22px_rgba(34,211,238,0.25)]"
                    : "border-slate-700/80 hover:border-slate-500/80";

                const progressPct =
                  st === "running"
                    ? 60
                    : st === "pass" || st === "fail" || st === "error"
                    ? Math.min(100, Math.max(18, Math.round(((info?.durationMs ?? 50) / maxLatencyMs) * 100)))
                    : 0;

                const barColor =
                  st === "running"
                    ? "bg-amber-400 animate-pulse"
                    : st === "pass"
                    ? "bg-emerald-400"
                    : st === "fail" || st === "error"
                    ? "bg-rose-400"
                    : "bg-sky-500/40";

                return (
                  <div
                    key={node.id}
                    data-node-card="1"
                    onClick={(e) => e.stopPropagation()}
                    style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H }}
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).closest("[data-port],[data-btn]")) return;
                      e.stopPropagation();
                      const pt = getCanvasCoords(e.clientX, e.clientY);
                      setDraggingNode({
                        id: node.id,
                        offsetX: pt.x - node.x,
                        offsetY: pt.y - node.y,
                      });
                      setSelectedNodeId(node.id);
                      setSelectedEdgeId(null);
                    }}
                    onPointerUp={() => {
                      if (connecting) completeConnection(node.id);
                    }}
                    className={`absolute flex select-none flex-col justify-between rounded-xl border bg-[#131b2e]/95 p-2.5 backdrop-blur transition-shadow cursor-grab active:cursor-grabbing ${cardTheme}`}
                  >
                    {/* Input Port (Left) */}
                    <div
                      data-port="in"
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        completeConnection(node.id);
                      }}
                      title="Drop connection here"
                      className="absolute -left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full border-2 border-[#0b101b] bg-slate-400 transition hover:scale-125 hover:bg-cyan-400"
                    />

                    {/* Card Top Row */}
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 font-mono-code text-[9px] font-bold ${methodBadgeStyle(
                            entry?.spec.method ?? "GET"
                          )}`}
                        >
                          {entry?.spec.method ?? "REQ"}
                        </span>
                        <span className="truncate text-[11px] font-semibold text-slate-100">
                          {entry?.item.name ?? "Unknown"}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {info?.statusCode && (
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono-code text-[9px] font-semibold ${
                              st === "pass"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-rose-500/20 text-rose-300"
                            }`}
                          >
                            {info.statusCode}
                          </span>
                        )}
                        <button
                          data-btn="remove"
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeNode(node.id);
                          }}
                          className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                          title="Remove from flow"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {/* Card URL */}
                    <div className="truncate font-mono-code text-[10px] text-slate-400">
                      {entry?.spec.url ?? node.requestId}
                    </div>

                    {/* Card Footer: Latency + Progress Bar */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[9px] text-slate-400">
                        <span>
                          {st === "running"
                            ? "Executing..."
                            : st === "pass"
                            ? "Passed"
                            : st === "fail" || st === "error"
                            ? "Failed"
                            : "Ready"}
                        </span>
                        <span className="font-mono-code tabular-nums">
                          {info?.durationMs !== undefined ? `${info.durationMs}ms` : "--"}
                        </span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          style={{ width: `${progressPct}%` }}
                          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                        />
                      </div>
                    </div>

                    {/* Output Port (Right) */}
                    <div
                      data-port="out"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const pt = getCanvasCoords(e.clientX, e.clientY);
                        setConnecting({ fromNodeId: node.id, x: pt.x, y: pt.y });
                      }}
                      title="Drag to connect to next request"
                      className="absolute -right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-[#0b101b] bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.6)] transition hover:scale-125"
                    />
                  </div>
                );
              })}

              {/* Floating Quick Endpoint Search Picker (from wire-drop or double-click) */}
              {quickPicker && (
                <div
                  data-quick-picker="1"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  style={{ left: quickPicker.x, top: quickPicker.y }}
                  className="absolute z-30 w-64 overflow-hidden rounded-xl border border-cyan-500/50 bg-[#0f172a]/95 shadow-2xl backdrop-blur"
                >
                  <div className="flex items-center gap-1.5 border-b border-slate-700/80 px-2.5 py-2">
                    <Search className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <input
                      autoFocus
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder={
                        quickPicker.fromNodeId
                          ? "Connect to endpoint (search)..."
                          : "Add endpoint (search)..."
                      }
                      className="w-full bg-transparent text-[11px] text-slate-100 outline-none placeholder:text-slate-400"
                    />
                    <button
                      type="button"
                      onClick={() => setQuickPicker(null)}
                      className="text-slate-400 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="max-h-52 space-y-0.5 overflow-y-auto p-1.5">
                    {filteredPickerItems.length === 0 ? (
                      <div className="px-2 py-3 text-center text-[11px] text-slate-400">
                        No matching endpoints
                      </div>
                    ) : (
                      filteredPickerItems.map((it) => {
                        const spec = postmanItemToRequestSpec(it);
                        return (
                          <button
                            key={spec.id}
                            type="button"
                            onClick={() => {
                              const newNode: FlowNode = {
                                id: `node-${crypto.randomUUID().slice(0, 8)}`,
                                requestId: spec.id,
                                x: Math.max(16, quickPicker.x),
                                y: Math.max(16, quickPicker.y),
                              };
                              const nextNodes = [...graph.nodes, newNode];
                              if (quickPicker.fromNodeId) {
                                const newEdge: FlowEdge = {
                                  id: `edge-${crypto.randomUUID().slice(0, 8)}`,
                                  fromNodeId: quickPicker.fromNodeId,
                                  toNodeId: newNode.id,
                                  condition: "on_pass",
                                  mappings: [],
                                };
                                onChange({
                                  nodes: nextNodes,
                                  edges: [...graph.edges, newEdge],
                                });
                                setSelectedEdgeId(newEdge.id);
                                setSelectedNodeId(null);
                              } else {
                                onChange({ ...graph, nodes: nextNodes });
                                setSelectedNodeId(newNode.id);
                                setSelectedEdgeId(null);
                              }
                              setQuickPicker(null);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-800"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-[11px] font-medium text-slate-100">
                                {it.name}
                              </div>
                              <div className="truncate font-mono-code text-[9px] text-slate-400">
                                {spec.url}
                              </div>
                            </div>
                            <span
                              className={`shrink-0 rounded border px-1 py-0.2 font-mono-code text-[9px] font-bold ${methodBadgeStyle(
                                spec.method
                              )}`}
                            >
                              {spec.method}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Floating Bottom Pill Toolbar */}
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2">
          <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-[#111827]/90 px-3 py-1.5 text-[11px] text-slate-200 shadow-xl backdrop-blur">
            <button
              type="button"
              onClick={() => {
                const cx = ((canvasRef.current?.scrollLeft ?? 0) + 220) / zoom;
                const cy = ((canvasRef.current?.scrollTop ?? 0) + 120) / zoom;
                setQuickPicker({ x: Math.round(cx), y: Math.round(cy) });
                setPickerSearch("");
              }}
              className="flex items-center gap-1 rounded-full bg-cyan-500/20 px-2.5 py-0.5 font-medium text-cyan-300 hover:bg-cyan-500/30"
              title="Search & add endpoint (or double-click empty canvas)"
            >
              <Plus className="h-3 w-3" /> Add Step
            </button>
            <div className="mx-0.5 h-3.5 w-px bg-slate-700" />
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(2)))}
              className="rounded-full p-1 hover:bg-slate-800"
              title="Zoom out"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="min-w-[42px] text-center font-mono-code text-[10px] text-slate-300 hover:text-white"
              title="Reset zoom"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.5, +(z + 0.1).toFixed(2)))}
              className="rounded-full p-1 hover:bg-slate-800"
              title="Zoom in"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <div className="mx-1 h-3.5 w-px bg-slate-700" />
            <button
              type="button"
              onClick={() => onChange(autoLayoutFlowGraph(graph))}
              className="flex items-center gap-1 rounded-full px-2.5 py-0.5 hover:bg-slate-800"
            >
              <LayoutGrid className="h-3 w-3 text-cyan-400" /> Auto-Layout
            </button>
            <button
              type="button"
              onClick={() => {
                onChange({ nodes: [], edges: [] });
                setSelectedEdgeId(null);
                setSelectedNodeId(null);
                setQuickPicker(null);
              }}
              className="flex items-center gap-1 rounded-full px-2.5 py-0.5 hover:bg-slate-800"
              title="Clear all nodes and connections from canvas"
            >
              <RotateCcw className="h-3 w-3 text-rose-400" /> Clear
            </button>
          </div>
        </div>
      </div>

      {/* Right Edge / Node Inspector */}
      {(selectedEdge || selectedNode) && (
        <aside className="flex w-72 shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-base)] p-3 overflow-y-auto">
          {selectedEdge ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  <GitBranch className="h-3.5 w-3.5 text-cyan-400" />
                  <span>Branch Connection</span>
                </div>
                <button
                  type="button"
                  onClick={() => removeEdge(selectedEdge.id)}
                  className="rounded p-1 text-rose-400 hover:bg-rose-500/10"
                  title="Delete connection"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-surface)] px-2.5 py-2 text-[11px]">
                <span className="truncate font-medium">
                  {specById.get(
                    graph.nodes.find((n) => n.id === selectedEdge.fromNodeId)?.requestId ?? ""
                  )?.item.name ?? "Source"}
                </span>
                <ArrowRight className="h-3 w-3 shrink-0 text-cyan-400" />
                <span className="truncate font-medium">
                  {specById.get(
                    graph.nodes.find((n) => n.id === selectedEdge.toNodeId)?.requestId ?? ""
                  )?.item.name ?? "Target"}
                </span>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                  Branch Track Condition
                </label>
                <select
                  value={selectedEdge.condition}
                  onChange={(e) =>
                    updateEdge(selectedEdge.id, {
                      condition: e.target.value as FlowCondition,
                    })
                  }
                  className="h-7 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs"
                >
                  <option value="on_pass">On Pass (2xx / Assert OK)</option>
                  <option value="always">Always</option>
                  <option value="on_fail">On Fail / Error</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                  Status Code Rule (optional)
                </label>
                <input
                  value={selectedEdge.statusMatch ?? ""}
                  onChange={(e) =>
                    updateEdge(selectedEdge.id, { statusMatch: e.target.value })
                  }
                  placeholder="e.g. 200, 201 or 2xx"
                  className="h-7 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code text-[11px] outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    Pass Key to Next Request
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateEdge(selectedEdge.id, {
                        mappings: [
                          ...selectedEdge.mappings,
                          {
                            id: crypto.randomUUID(),
                            source: "json_body",
                            expression: "$.data.",
                            targetVar: "",
                          },
                        ],
                      })
                    }
                    className="flex items-center gap-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
                  >
                    <Plus className="h-3 w-3" /> Add Key
                  </button>
                </div>

                {selectedEdge.mappings.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    No key mappings yet. Add a JSONPath/Header to extract into{" "}
                    <code>{"{{var}}"}</code> for the next request.
                  </p>
                ) : (
                  selectedEdge.mappings.map((m, idx) => (
                    <div
                      key={m.id}
                      className="space-y-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <select
                          value={m.source}
                          onChange={(e) => {
                            const next = [...selectedEdge.mappings];
                            next[idx] = {
                              ...m,
                              source: e.target.value as "json_body" | "header" | "status_code",
                            };
                            updateEdge(selectedEdge.id, { mappings: next });
                          }}
                          className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-1 text-[10px]"
                        >
                          <option value="json_body">JSONPath</option>
                          <option value="header">Header</option>
                          <option value="status_code">Status Code</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            updateEdge(selectedEdge.id, {
                              mappings: selectedEdge.mappings.filter((_, i) => i !== idx),
                            })
                          }
                          className="text-[var(--text-muted)] hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <input
                        value={m.expression}
                        onChange={(e) => {
                          const next = [...selectedEdge.mappings];
                          next[idx] = { ...m, expression: e.target.value };
                          updateEdge(selectedEdge.id, { mappings: next });
                        }}
                        placeholder="$.data.token"
                        className="h-6 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-1.5 font-mono-code text-[11px] outline-none focus:border-[var(--accent)]"
                      />
                      <input
                        value={m.targetVar}
                        onChange={(e) => {
                          const next = [...selectedEdge.mappings];
                          next[idx] = { ...m, targetVar: e.target.value };
                          updateEdge(selectedEdge.id, { mappings: next });
                        }}
                        placeholder="Save as variable (e.g. jwt_token)"
                        className="h-6 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-1.5 font-mono-code text-[11px] outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                  ))
                )}

                {quickPickPaths.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <span className="block text-[10px] font-medium text-[var(--text-muted)]">
                      Quick-Pick Key from Source Response:
                    </span>
                    <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
                      {quickPickPaths.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => {
                            const suggestedVar =
                              p
                                .split(".")
                                .pop()
                                ?.replace(/\[\d+\]/g, "")
                                .replace(/[^a-zA-Z0-9_]/g, "_") || "var";
                            updateEdge(selectedEdge.id, {
                              mappings: [
                                ...selectedEdge.mappings,
                                {
                                  id: crypto.randomUUID(),
                                  source: "json_body",
                                  expression: p,
                                  targetVar: suggestedVar,
                                },
                              ],
                            });
                          }}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono-code text-[10px] text-cyan-300 hover:border-cyan-400"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : selectedNode ? (
            (() => {
              const detail = nodeRunDetails?.[selectedNode.id];
              const formatPretty = (raw: string) => {
                try {
                  return JSON.stringify(JSON.parse(raw), null, 2);
                } catch {
                  return raw;
                }
              };
              return (
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                    <span className="font-semibold">Request Node</span>
                    <button
                      type="button"
                      onClick={() => removeNode(selectedNode.id)}
                      className="rounded p-1 text-rose-400 hover:bg-rose-500/10"
                      title="Remove node"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-surface)] p-2.5 text-[11px]">
                    <div className="font-semibold">
                      {specById.get(selectedNode.requestId)?.item.name}
                    </div>
                    <div className="mt-1 break-all font-mono-code text-[10px] text-[var(--text-muted)]">
                      {detail?.resolvedUrl ?? specById.get(selectedNode.requestId)?.spec.url}
                    </div>
                  </div>

                  {detail ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-[10px] font-medium">
                        {(["response", "request", "extracted"] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setNodeInspectorTab(t)}
                            className={`rounded-md py-1 capitalize ${
                              nodeInspectorTab === t
                                ? "bg-[var(--accent)] text-slate-950 font-semibold"
                                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {t === "extracted"
                              ? `Vars (${detail.extractedVars?.length ?? 0})`
                              : t}
                          </button>
                        ))}
                      </div>

                      {nodeInspectorTab === "response" && (
                        <div className="space-y-1.5 text-[11px]">
                          {detail.error ? (
                            <div className="rounded border border-rose-500/40 bg-rose-500/10 p-2 font-mono-code text-rose-300">
                              {detail.error}
                            </div>
                          ) : detail.response ? (
                            <>
                              <div className="flex items-center justify-between text-[10px]">
                                <span
                                  className={`rounded px-1.5 py-0.5 font-semibold ${
                                    detail.status === "pass"
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : "bg-rose-500/20 text-rose-300"
                                  }`}
                                >
                                  {detail.response.status_code} {detail.response.status_text}
                                </span>
                                <span className="font-mono-code text-[var(--text-muted)]">
                                  {detail.response.timing.total_ms} ms
                                </span>
                              </div>
                              <pre className="max-h-64 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 font-mono-code text-[10px] text-[var(--text-primary)]">
                                {formatPretty(detail.response.body)}
                              </pre>
                            </>
                          ) : (
                            <p className="text-[var(--text-muted)]">Not executed yet.</p>
                          )}
                        </div>
                      )}

                      {nodeInspectorTab === "request" && (
                        <div className="space-y-2 text-[10px]">
                          <div>
                            <div className="mb-0.5 font-semibold text-[var(--text-secondary)]">
                              Resolved URL
                            </div>
                            <div className="break-all rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 font-mono-code">
                              {detail.spec.method} {detail.resolvedUrl ?? detail.spec.url}
                            </div>
                          </div>
                          {detail.resolvedHeaders && detail.resolvedHeaders.length > 0 && (
                            <div>
                              <div className="mb-0.5 font-semibold text-[var(--text-secondary)]">
                                Headers ({detail.resolvedHeaders.length})
                              </div>
                              <div className="max-h-28 space-y-0.5 overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 font-mono-code">
                                {detail.resolvedHeaders.map((h, i) => (
                                  <div key={i} className="truncate">
                                    <span className="text-cyan-300">{h.key}:</span> {h.value}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          {detail.resolvedBody && (
                            <div>
                              <div className="mb-0.5 font-semibold text-[var(--text-secondary)]">
                                Body
                              </div>
                              <pre className="max-h-40 overflow-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 font-mono-code">
                                {formatPretty(detail.resolvedBody)}
                              </pre>
                            </div>
                          )}
                        </div>
                      )}

                      {nodeInspectorTab === "extracted" && (
                        <div className="space-y-1.5 text-[10px]">
                          {!detail.extractedVars || detail.extractedVars.length === 0 ? (
                            <p className="text-[var(--text-muted)]">
                              No variables extracted from this step. Add mappings on the outgoing branch line or in the Extract tab.
                            </p>
                          ) : (
                            detail.extractedVars.map((ev, i) => (
                              <div
                                key={i}
                                className="rounded border border-emerald-500/30 bg-emerald-500/10 p-1.5 font-mono-code"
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
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Run Flow to inspect live Request, Response &amp; Extracted Variables here. Drag the cyan dot on the right to connect to the next step.
                    </p>
                  )}
                </div>
              );
            })()
          ) : null}
        </aside>
      )}
    </div>
  );
}
