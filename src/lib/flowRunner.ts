import type { PostmanItem } from "@/types/postlite";
import { postmanItemToRequestSpec } from "./postmanClient";

export type FlowCondition = "on_pass" | "always" | "on_fail";

export interface FlowEdgeMapping {
  id: string;
  source: "json_body" | "header" | "status_code";
  expression: string;
  targetVar: string;
}

export interface FlowNode {
  id: string;
  requestId: string;
  x: number;
  y: number;
}

export interface FlowEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  condition: FlowCondition;
  statusMatch?: string;
  mappings: FlowEdgeMapping[];
}

export interface FlowGraph {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export function extractValueByPath(
  body: string,
  headers: Array<{ key: string; value: string }>,
  source: "json_body" | "header" | "status_code",
  expression: string,
  statusCode?: number
): string | null {
  if (source === "status_code") {
    return statusCode !== undefined ? String(statusCode) : null;
  }

  const expr = expression.trim();
  if (!expr) return null;

  if (source === "header") {
    const hit = headers.find((h) => h.key.toLowerCase() === expr.toLowerCase());
    return hit ? hit.value : null;
  }

  try {
    let current: unknown = JSON.parse(body);
    const stripped = expr.replace(/^\$\.?/, "");
    if (!stripped) {
      return typeof current === "string" ? current : JSON.stringify(current);
    }
    for (const seg of stripped.split(".")) {
      if (!seg) continue;
      if (seg.includes("[")) {
        const [k, idxPart] = seg.split("[");
        const idx = parseInt(idxPart.replace("]", ""), 10);
        if (k && current && typeof current === "object") {
          current = (current as Record<string, unknown>)[k];
        }
        if (Array.isArray(current)) {
          current = current[idx];
        } else {
          return null;
        }
      } else if (current && typeof current === "object") {
        current = (current as Record<string, unknown>)[seg];
      } else {
        return null;
      }
    }
    if (current === undefined || current === null) return null;
    return typeof current === "string" ? current : JSON.stringify(current);
  } catch {
    return null;
  }
}

export function collectJsonPathsForQuickPick(rawBody: string, maxPaths = 30): string[] {
  if (!rawBody?.trim()) return [];
  try {
    const parsed = JSON.parse(rawBody);
    const paths: string[] = [];
    const walk = (val: unknown, prefix: string) => {
      if (paths.length >= maxPaths) return;
      if (val && typeof val === "object" && !Array.isArray(val)) {
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          const next = prefix ? `${prefix}.${k}` : `$.${k}`;
          if (v === null || typeof v !== "object") {
            paths.push(next);
          } else {
            walk(v, next);
          }
          if (paths.length >= maxPaths) return;
        }
      } else if (Array.isArray(val) && val.length > 0) {
        walk(val[0], `${prefix}[0]`);
      }
    };
    walk(parsed, "");
    return paths;
  } catch {
    return [];
  }
}

export function buildDefaultFlowGraph(items: PostmanItem[]): FlowGraph {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const cols = 3;
  const xStep = 260;
  const yStep = 130;

  items.forEach((it, idx) => {
    const spec = postmanItemToRequestSpec(it);
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const nodeId = `node-${idx}-${spec.id.slice(0, 8)}`;
    nodes.push({
      id: nodeId,
      requestId: spec.id,
      x: 40 + col * xStep,
      y: 40 + row * yStep,
    });
    if (idx > 0) {
      edges.push({
        id: `edge-${idx - 1}-${idx}`,
        fromNodeId: nodes[idx - 1].id,
        toNodeId: nodeId,
        condition: "on_pass",
        mappings: [],
      });
    }
  });

  return { nodes, edges };
}

export function autoLayoutFlowGraph(graph: FlowGraph): FlowGraph {
  if (graph.nodes.length === 0) return graph;

  const incomingCount = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const n of graph.nodes) {
    incomingCount.set(n.id, 0);
    outgoing.set(n.id, []);
  }
  for (const e of graph.edges) {
    if (incomingCount.has(e.toNodeId) && outgoing.has(e.fromNodeId)) {
      incomingCount.set(e.toNodeId, (incomingCount.get(e.toNodeId) ?? 0) + 1);
      outgoing.get(e.fromNodeId)!.push(e.toNodeId);
    }
  }

  const level = new Map<string, number>();
  const queue: string[] = [];
  for (const n of graph.nodes) {
    if ((incomingCount.get(n.id) ?? 0) === 0) {
      level.set(n.id, 0);
      queue.push(n.id);
    }
  }
  if (queue.length === 0) {
    level.set(graph.nodes[0].id, 0);
    queue.push(graph.nodes[0].id);
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currLvl = level.get(curr) ?? 0;
    for (const nxt of outgoing.get(curr) ?? []) {
      if (!level.has(nxt)) {
        level.set(nxt, currLvl + 1);
        queue.push(nxt);
      }
    }
  }

  for (const n of graph.nodes) {
    if (!level.has(n.id)) level.set(n.id, 0);
  }

  const rowsByLevel = new Map<number, number>();
  const positioned = graph.nodes.map((n) => {
    const lvl = level.get(n.id) ?? 0;
    const row = rowsByLevel.get(lvl) ?? 0;
    rowsByLevel.set(lvl, row + 1);
    return {
      ...n,
      x: 40 + lvl * 270,
      y: 40 + row * 130,
    };
  });

  return { ...graph, nodes: positioned };
}
