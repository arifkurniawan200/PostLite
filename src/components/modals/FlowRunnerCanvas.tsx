import { useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  GitBranch,
  LayoutGrid,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import {
  autoLayoutFlowGraph,
  buildDefaultFlowGraph,
  collectJsonPathsForQuickPick,
  type FlowCondition,
  type FlowEdge,
  type FlowGraph,
  type FlowNode,
} from "@/lib/flowRunner";
import { postmanItemToRequestSpec } from "@/lib/postmanClient";
import type { HttpRequestSpec, PostmanItem } from "@/types/postlite";
import type { ResponseSnapshot } from "@/stores/appStore";

export interface NodeRunState {
  status: "pending" | "running" | "pass" | "fail" | "error";
  statusCode?: number;
  durationMs?: number;
  error?: string;
}

const NODE_W = 210;
const NODE_H = 74;

function bezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(Math.abs(x2 - x1) * 0.5, 48);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function FlowRunnerCanvas({
  leafItems,
  graph,
  onChange,
  nodeStates,
  activeEdgeIds,
  responseHistory,
}: {
  leafItems: PostmanItem[];
  graph: FlowGraph;
  onChange: (next: FlowGraph) => void;
  nodeStates: Record<string, NodeRunState>;
  activeEdgeIds: Set<string>;
  responseHistory: Record<string, ResponseSnapshot[]>;
}) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [draggingNode, setDraggingNode] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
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
      x: clientX - rect.left + (canvasRef.current?.scrollLeft ?? 0),
      y: clientY - rect.top + (canvasRef.current?.scrollTop ?? 0),
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getCanvasCoords(e.clientX, e.clientY);
    if (draggingNode) {
      const nextX = Math.max(12, Math.round(pt.x - draggingNode.offsetX));
      const nextY = Math.max(12, Math.round(pt.y - draggingNode.offsetY));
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
    if (draggingNode) setDraggingNode(null);
    if (connecting) setConnecting(null);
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
      x: Math.max(12, Math.round(x)),
      y: Math.max(12, Math.round(y)),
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

  const canvasWidth = Math.max(
    820,
    ...graph.nodes.map((n) => n.x + NODE_W + 80)
  );
  const canvasHeight = Math.max(
    460,
    ...graph.nodes.map((n) => n.y + NODE_H + 80)
  );

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden text-xs">
      {/* Left Palette: Drag or click + to add request */}
      <aside className="flex w-52 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-base)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-2.5 py-2 text-[11px] font-semibold text-[var(--text-secondary)]">
          <span>Requests (Drag / +)</span>
          <span className="text-[10px] text-[var(--text-muted)]">{leafItems.length}</span>
        </div>
        <div className="flex-1 space-y-1 overflow-y-auto p-1.5">
          {leafItems.map((it) => {
            const spec = postmanItemToRequestSpec(it);
            return (
              <div
                key={spec.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/postlite-req-id", spec.id);
                }}
                className="flex cursor-grab items-center justify-between gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 hover:border-[var(--accent)]"
              >
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-medium">{it.name}</div>
                  <div className="font-mono-code text-[9px] text-cyan-400">
                    {spec.method}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    addNodeAt(
                      spec.id,
                      60 + (graph.nodes.length % 3) * 240,
                      40 + Math.floor(graph.nodes.length / 3) * 120
                    )
                  }
                  className="rounded p-1 text-[var(--accent)] hover:bg-[var(--bg-hover)]"
                  title="Add to Flow Canvas"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Center Interactive Graph Canvas */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-base)] px-3 py-1.5 text-[11px]">
          <span className="text-[var(--text-muted)]">
            Drag cards to arrange • Drag right dot (output) → left dot (input) to connect • Click line to map keys
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChange(autoLayoutFlowGraph(graph))}
              className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 hover:bg-[var(--bg-hover)]"
            >
              <LayoutGrid className="h-3 w-3" /> Auto-Layout
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(buildDefaultFlowGraph(leafItems));
                setSelectedEdgeId(null);
                setSelectedNodeId(null);
              }}
              className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3 w-3" /> Reset Flow
            </button>
          </div>
        </div>

        <div
          ref={canvasRef}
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
          }}
          className="relative flex-1 overflow-auto bg-[radial-gradient(var(--border-subtle)_1px,transparent_1px)] [background-size:18px_18px]"
        >
          <div
            style={{ width: canvasWidth, height: canvasHeight }}
            className="relative"
          >
            {/* SVG Edges Layer */}
            <svg
              width={canvasWidth}
              height={canvasHeight}
              className="pointer-events-none absolute inset-0"
            >
              <defs>
                <marker
                  id="flow-arrow"
                  markerWidth="8"
                  markerHeight="8"
                  refX="7"
                  refY="4"
                  orient="auto"
                >
                  <path d="M0,0 L8,4 L0,8 Z" fill="#64748b" />
                </marker>
                <marker
                  id="flow-arrow-active"
                  markerWidth="8"
                  markerHeight="8"
                  refX="7"
                  refY="4"
                  orient="auto"
                >
                  <path d="M0,0 L8,4 L0,8 Z" fill="#10b981" />
                </marker>
                <marker
                  id="flow-arrow-selected"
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
                  : isTraversed
                  ? "#10b981"
                  : edge.condition === "on_fail"
                  ? "#f43f5e"
                  : "#64748b";
                const marker = isSel
                  ? "url(#flow-arrow-selected)"
                  : isTraversed
                  ? "url(#flow-arrow-active)"
                  : "url(#flow-arrow)";

                return (
                  <g key={edge.id} className="pointer-events-auto cursor-pointer">
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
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
                      strokeWidth={isSel || isTraversed ? 2.5 : 1.75}
                      strokeDasharray={edge.condition === "on_fail" ? "5 4" : undefined}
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
                    strokeWidth={2}
                    strokeDasharray="4 4"
                  />
                );
              })()}
            </svg>

            {/* Edge Midpoint Labels */}
            {graph.edges.map((edge) => {
              const from = graph.nodes.find((n) => n.id === edge.fromNodeId);
              const to = graph.nodes.find((n) => n.id === edge.toNodeId);
              if (!from || !to) return null;
              const mx = (from.x + NODE_W + to.x) / 2;
              const my = (from.y + to.y + NODE_H) / 2;
              const isSel = edge.id === selectedEdgeId;
              const firstMap = edge.mappings[0];
              const label = firstMap
                ? `${firstMap.expression || "?"} → {{${firstMap.targetVar || "?"}}}${
                    edge.mappings.length > 1 ? ` +${edge.mappings.length - 1}` : ""
                  }`
                : edge.condition === "always"
                ? "always"
                : edge.condition === "on_fail"
                ? "on fail"
                : "on pass";

              return (
                <button
                  key={`lbl-${edge.id}`}
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setSelectedEdgeId(edge.id);
                    setSelectedNodeId(null);
                  }}
                  style={{ left: mx, top: my, transform: "translate(-50%, -50%)" }}
                  className={`absolute rounded-full border px-2 py-0.5 font-mono-code text-[10px] shadow ${
                    isSel
                      ? "border-cyan-400 bg-cyan-950/90 text-cyan-200"
                      : edge.mappings.length > 0
                      ? "border-emerald-500/50 bg-[var(--bg-surface)] text-emerald-300"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                  }`}
                >
                  {label}
                </button>
              );
            })}

            {/* Draggable Nodes */}
            {graph.nodes.map((node) => {
              const entry = specById.get(node.requestId);
              const st = nodeStates[node.id]?.status ?? "pending";
              const info = nodeStates[node.id];
              const isSel = node.id === selectedNodeId;
              const borderCls =
                st === "running"
                  ? "border-amber-400 ring-2 ring-amber-400/30"
                  : st === "pass"
                  ? "border-emerald-500"
                  : st === "fail" || st === "error"
                  ? "border-rose-500"
                  : isSel
                  ? "border-cyan-400 ring-2 ring-cyan-400/25"
                  : "border-[var(--border-strong)]";

              return (
                <div
                  key={node.id}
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
                  className={`absolute select-none rounded-md border bg-[var(--bg-surface)] p-2 shadow-md cursor-grab active:cursor-grabbing ${borderCls}`}
                >
                  {/* Input Port (Left) */}
                  <div
                    data-port="in"
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      completeConnection(node.id);
                    }}
                    title="Input port"
                    className="absolute -left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full border-2 border-[var(--bg-base)] bg-slate-400 hover:scale-125 hover:bg-cyan-400"
                  />

                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono-code text-[10px] font-bold text-cyan-400">
                      {entry?.spec.method ?? "REQ"}
                    </span>
                    <div className="flex items-center gap-1">
                      {info?.statusCode && (
                        <span
                          className={`font-mono-code text-[10px] ${
                            st === "pass" ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {info.statusCode} · {info.durationMs}ms
                        </span>
                      )}
                      {st === "running" && (
                        <span className="text-[10px] text-amber-400">...</span>
                      )}
                      <button
                        data-btn="remove"
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeNode(node.id);
                        }}
                        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-rose-400"
                        title="Remove from flow"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-1 truncate text-[11px] font-semibold text-[var(--text-primary)]">
                    {entry?.item.name ?? "Unknown Request"}
                  </div>
                  <div className="truncate font-mono-code text-[9px] text-[var(--text-muted)]">
                    {entry?.spec.url ?? node.requestId}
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
                    className="absolute -right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-[var(--bg-base)] bg-cyan-400 hover:scale-125"
                  />
                </div>
              );
            })}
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
                  <span>Flow Connection</span>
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

              <div className="flex items-center gap-1.5 rounded bg-[var(--bg-surface)] px-2 py-1.5 text-[11px]">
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
                  Run Next Condition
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
                  <option value="on_pass">If Pass (2xx / Assert OK)</option>
                  <option value="always">Always</option>
                  <option value="on_fail">Only If Fail / Error</option>
                </select>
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
                    No key mappings yet. Add a JSONPath/Header to extract into <code>{"{{var}}"}</code> for the next request.
                  </p>
                ) : (
                  selectedEdge.mappings.map((m, idx) => (
                    <div
                      key={m.id}
                      className="space-y-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <select
                          value={m.source}
                          onChange={(e) => {
                            const next = [...selectedEdge.mappings];
                            next[idx] = {
                              ...m,
                              source: e.target.value as "json_body" | "header",
                            };
                            updateEdge(selectedEdge.id, { mappings: next });
                          }}
                          className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-1 text-[10px]"
                        >
                          <option value="json_body">JSONPath</option>
                          <option value="header">Header</option>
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
              <div className="rounded bg-[var(--bg-surface)] p-2 text-[11px]">
                <div className="font-semibold">
                  {specById.get(selectedNode.requestId)?.item.name}
                </div>
                <div className="mt-1 break-all font-mono-code text-[10px] text-[var(--text-muted)]">
                  {specById.get(selectedNode.requestId)?.spec.url}
                </div>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Drag the cyan dot on the right side of this card to another card to create a flow connection and map keys.
              </p>
            </div>
          ) : null}
        </aside>
      )}
    </div>
  );
}
