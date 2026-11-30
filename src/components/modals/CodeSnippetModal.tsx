import { useMemo, useState } from "react";
import { Code2, Copy, X } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { generateCodeSnippet, type SnippetLang } from "@/lib/codeGen";

const LANGS: Array<{ id: SnippetLang; label: string }> = [
  { id: "fetch", label: "JavaScript (fetch)" },
  { id: "axios", label: "JavaScript (axios)" },
  { id: "go", label: "Go (net/http)" },
  { id: "python", label: "Python (requests)" },
  { id: "php", label: "PHP (cURL)" },
  { id: "csharp", label: "C# (HttpClient)" },
];

export function CodeSnippetModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { tabs, activeTabId, getResolvedVariableMap, showToast } = useAppStore();
  const [lang, setLang] = useState<SnippetLang>("fetch");

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const snippet = useMemo(() => {
    if (!open) return "";
    return generateCodeSnippet(
      lang,
      activeTab.spec,
      getResolvedVariableMap(activeTab.collectionIndex)
    );
  }, [open, lang, activeTab.spec, activeTab.collectionIndex, getResolvedVariableMap]);

  if (!open) return null;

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
            <Code2 className="h-4 w-4 text-[var(--accent)]" />
            <span>Code Snippet Generator</span>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2 text-xs">
          <div className="flex flex-wrap gap-1">
            {LANGS.map((l) => (
              <button
                key={l.id}
                onClick={() => setLang(l.id)}
                className={`rounded px-2.5 py-1 font-medium ${
                  lang === l.id
                    ? "bg-[var(--accent)] text-white"
                    : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
          <button
            onClick={async () => {
              await navigator.clipboard.writeText(snippet);
              showToast(`Copied ${lang} snippet to clipboard`);
            }}
            className="flex shrink-0 items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold hover:bg-[var(--bg-hover)]"
          >
            <Copy className="h-3.5 w-3.5" /> Copy
          </button>
        </div>

        <pre className="max-h-[60vh] overflow-auto bg-[var(--bg-base)] p-4 font-mono-code text-xs text-[var(--text-primary)]">
          {snippet}
        </pre>
      </div>
    </div>
  );
}
