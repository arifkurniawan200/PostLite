import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import type { PostmanItem } from "@/types/postlite";

function flattenItems(
  colIdx: number,
  colName: string,
  items: PostmanItem[],
  acc: Array<{ colIdx: number; colName: string; item: PostmanItem }>
) {
  for (const item of items) {
    if (item.item) {
      flattenItems(colIdx, colName, item.item, acc);
    } else {
      acc.push({ colIdx, colName, item });
    }
  }
}

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    collections,
    openRequestItem,
    addTab,
    setImportExportOpen,
    setEvidenceStudioOpen,
    theme,
    setTheme,
  } = useAppStore();

  const [query, setQuery] = useState("");

  const allRequests = useMemo(() => {
    const out: Array<{ colIdx: number; colName: string; item: PostmanItem }> = [];
    collections.forEach((c, idx) => {
      flattenItems(idx, c.collection.info.name, c.collection.item, out);
    });
    return out;
  }, [collections]);

  if (!commandPaletteOpen) return null;

  const q = query.trim().toLowerCase();
  const filtered = allRequests.filter(
    (r) =>
      !q ||
      r.item.name.toLowerCase().includes(q) ||
      r.colName.toLowerCase().includes(q)
  );

  return (
    <div
      onClick={() => setCommandPaletteOpen(false)}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-20"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2.5">
          <Search className="h-4 w-4 text-[var(--text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to request or run command..."
            className="w-full bg-transparent text-xs outline-none"
          />
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5 text-xs">
          <div className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
            Actions
          </div>
          <button
            onClick={() => {
              addTab();
              setCommandPaletteOpen(false);
            }}
            className="flex w-full justify-between rounded px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
          >
            <span>New Request Tab</span>
            <span className="text-[var(--text-muted)]">Ctrl+T</span>
          </button>
          <button
            onClick={() => {
              setCommandPaletteOpen(false);
              setImportExportOpen(true, "import");
            }}
            className="flex w-full justify-between rounded px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
          >
            <span>Import Postman Collection / cURL</span>
            <span className="text-[var(--text-muted)]">Ctrl+I</span>
          </button>
          <button
            onClick={() => {
              setCommandPaletteOpen(false);
              setEvidenceStudioOpen(true);
            }}
            className="flex w-full justify-between rounded px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
          >
            <span>Open Evidence Studio</span>
            <span className="text-[var(--text-muted)]">Ctrl+E</span>
          </button>
          <button
            onClick={() => {
              setTheme(theme === "dark" ? "light" : "dark");
              setCommandPaletteOpen(false);
            }}
            className="flex w-full justify-between rounded px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
          >
            <span>Toggle Dark / Light Theme</span>
          </button>

          {filtered.length > 0 && (
            <>
              <div className="mt-2 px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                Requests
              </div>
              {filtered.slice(0, 15).map((r, i) => (
                <button
                  key={r.item.id || i}
                  onClick={() => {
                    openRequestItem(r.colIdx, r.item);
                    setCommandPaletteOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                >
                  <span>{r.item.name}</span>
                  <span className="text-[11px] text-[var(--text-muted)]">{r.colName}</span>
                </button>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
