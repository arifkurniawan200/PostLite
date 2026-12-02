import { useEffect, useMemo, useState } from "react";
import { Copy, Play, Server, Square, X } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import {
  getMockServerStatus,
  startMockServer,
  stopMockServer,
  type MockRoute,
  type MockServerStatus,
} from "@/lib/ipc";
import type { PostmanItem } from "@/types/postlite";

function extractPathFromUrl(rawUrl: string): string {
  const cleaned = rawUrl.replace(/\{\{[^}]+\}\}/g, "").trim();
  try {
    const u = new URL(cleaned.startsWith("http") ? cleaned : `http://localhost${cleaned.startsWith("/") ? "" : "/"}${cleaned}`);
    return u.pathname || "/";
  } catch {
    const noQuery = cleaned.split("?")[0] || "/";
    return noQuery.startsWith("/") ? noQuery : `/${noQuery}`;
  }
}

export function MockServerModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { collections, showToast } = useAppStore();
  const [selectedColIdx, setSelectedColIdx] = useState<number>(-1);
  const [portInput, setPortInput] = useState<string>("4010");
  const [status, setStatus] = useState<MockServerStatus>({
    running: false,
    port: 0,
    base_url: "",
    route_count: 0,
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    void getMockServerStatus().then(setStatus).catch(() => {});
  }, [open]);

  const routes = useMemo(() => {
    const out: MockRoute[] = [];
    const targetCols =
      selectedColIdx >= 0 && collections[selectedColIdx]
        ? [collections[selectedColIdx]]
        : collections;

    const walk = (items: PostmanItem[]) => {
      for (const it of items) {
        if (it.item) {
          walk(it.item);
          continue;
        }
        const firstEx = it.response?.[0];
        if (!firstEx || !it.request) continue;
        const req = it.request as {
          method?: string;
          url?: string | { raw?: string };
        };
        const rawUrl =
          typeof req.url === "string"
            ? req.url
            : req.url?.raw ?? "/";
        const path = extractPathFromUrl(rawUrl);
        const ctHeader = firstEx.header?.find(
          (h) => h.key.toLowerCase() === "content-type"
        )?.value;
        out.push({
          name: `${it.name} (${firstEx.name})`,
          method: (req.method || "GET").toUpperCase(),
          path,
          status_code: firstEx.code || 200,
          status_text: firstEx.status || "OK",
          content_type: ctHeader || "application/json",
          body: firstEx.body || "{}",
        });
      }
    };

    for (const c of targetCols) {
      walk(c.collection.item);
    }
    return out;
  }, [collections, selectedColIdx]);

  if (!open) return null;

  const handleStart = async () => {
    setBusy(true);
    try {
      const port = parseInt(portInput, 10) || 4010;
      const res = await startMockServer(port, routes);
      setStatus(res);
      showToast(`Mock Server running at ${res.base_url}`);
    } catch (err) {
      showToast(`Mock Server error: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    try {
      const res = await stopMockServer();
      setStatus(res);
      showToast("Mock Server stopped");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Server className="h-4 w-4 text-emerald-400" />
            <span>Local Mock Server (from Saved Examples)</span>
            {status.running && (
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                Running · {status.base_url}
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5 text-xs">
          <select
            value={selectedColIdx}
            onChange={(e) => setSelectedColIdx(Number(e.target.value))}
            className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2"
          >
            <option value={-1}>All Collections</option>
            {collections.map((c, idx) => (
              <option key={c.file_name} value={idx}>
                {c.collection.info.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1">
            <span className="text-[var(--text-muted)]">Port:</span>
            <input
              value={portInput}
              onChange={(e) => setPortInput(e.target.value)}
              className="h-7 w-20 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2 font-mono-code"
            />
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            {status.running && (
              <button
                onClick={async () => {
                  await navigator.clipboard.writeText(status.base_url);
                  showToast(`Copied ${status.base_url}`);
                }}
                className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3 w-3" /> Copy URL
              </button>
            )}
            {status.running ? (
              <button
                onClick={() => void handleStop()}
                disabled={busy}
                className="flex items-center gap-1 rounded bg-rose-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <Square className="h-3 w-3" /> Stop Server
              </button>
            ) : (
              <button
                onClick={() => void handleStart()}
                disabled={busy || routes.length === 0}
                className="flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Play className="h-3 w-3" /> Start Mock ({routes.length} routes)
              </button>
            )}
          </div>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-3 text-xs">
          {routes.length === 0 ? (
            <div className="py-8 text-center text-[var(--text-muted)]">
              No Saved Examples found in the selected collection(s). Save a response as an Example first to mock it!
            </div>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead className="bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)]">
                <tr>
                  <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">Method</th>
                  <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">Path</th>
                  <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">Status</th>
                  <th className="border-b border-[var(--border-subtle)] px-2.5 py-1.5">Source Example</th>
                </tr>
              </thead>
              <tbody className="font-mono-code text-[11px]">
                {routes.map((r, i) => (
                  <tr key={i} className="hover:bg-[var(--bg-hover)]">
                    <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 font-semibold text-cyan-400">
                      {r.method}
                    </td>
                    <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-[var(--accent)]">
                      {r.path}
                    </td>
                    <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-emerald-400">
                      {r.status_code}
                    </td>
                    <td className="border-b border-[var(--border-subtle)] px-2.5 py-1 font-sans text-[var(--text-secondary)]">
                      {r.name}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
