import { useEffect, useMemo, useState } from "react";
import { Braces, Code2, Copy, X } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { generateCodeSnippet, type SnippetLang } from "@/lib/codeGen";
import { generateTypesFromJson, type TypeGenLang } from "@/lib/typeGen";

const LANGS: Array<{ id: SnippetLang; label: string }> = [
  { id: "fetch", label: "JavaScript (fetch)" },
  { id: "axios", label: "JavaScript (axios)" },
  { id: "go", label: "Go (net/http)" },
  { id: "python", label: "Python (requests)" },
  { id: "php", label: "PHP (cURL)" },
  { id: "csharp", label: "C# (HttpClient)" },
];

const TYPE_LANGS: Array<{ id: TypeGenLang; label: string }> = [
  { id: "typescript", label: "TypeScript" },
  { id: "zod", label: "Zod Schema" },
  { id: "go", label: "Go struct" },
  { id: "pydantic", label: "Python Pydantic" },
];

export function CodeSnippetModal({
  open,
  onClose,
  initialMode = "code",
  newPaths,
}: {
  open: boolean;
  onClose: () => void;
  initialMode?: "code" | "types";
  newPaths?: Set<string>;
}) {
  const { tabs, activeTabId, getResolvedVariableMap, showToast } = useAppStore();
  const [mode, setMode] = useState<"code" | "types">(initialMode);
  const [lang, setLang] = useState<SnippetLang>("fetch");
  const [typeLang, setTypeLang] = useState<TypeGenLang>("typescript");

  useEffect(() => {
    if (open) setMode(initialMode);
  }, [open, initialMode]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const respBody = activeTab.response?.body ?? "";

  const output = useMemo(() => {
    if (!open) return "";
    if (mode === "types") {
      if (!respBody.trim()) return "// Send a request first to generate types from the JSON response.";
      return generateTypesFromJson(respBody, typeLang, "ApiResponse", newPaths);
    }
    return generateCodeSnippet(
      lang,
      activeTab.spec,
      getResolvedVariableMap(activeTab.collectionIndex)
    );
  }, [open, mode, lang, typeLang, respBody, newPaths, activeTab.spec, activeTab.collectionIndex, getResolvedVariableMap]);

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
          <div className="flex items-center gap-3 text-sm font-semibold">
            <div className="flex items-center gap-1.5">
              {mode === "types" ? (
                <Braces className="h-4 w-4 text-emerald-400" />
              ) : (
                <Code2 className="h-4 w-4 text-[var(--accent)]" />
              )}
              <span>{mode === "types" ? "Response Type Generator" : "Code Snippet Generator"}</span>
            </div>
            <div className="flex rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-0.5 text-[11px] font-medium">
              <button
                onClick={() => setMode("code")}
                className={`rounded px-2 py-0.5 ${
                  mode === "code"
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Request Code
              </button>
              <button
                onClick={() => setMode("types")}
                className={`rounded px-2 py-0.5 ${
                  mode === "types"
                    ? "bg-emerald-600 text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Response Types
              </button>
            </div>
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
            {mode === "code"
              ? LANGS.map((l) => (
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
                ))
              : TYPE_LANGS.map((l) => (
                  <button
                    key={l.id}
                    onClick={() => setTypeLang(l.id)}
                    className={`rounded px-2.5 py-1 font-medium ${
                      typeLang === l.id
                        ? "bg-emerald-600 text-white"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
          </div>
          <button
            onClick={async () => {
              await navigator.clipboard.writeText(output);
              showToast(`Copied ${mode === "types" ? typeLang : lang} output to clipboard`);
            }}
            className="flex shrink-0 items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold hover:bg-[var(--bg-hover)]"
          >
            <Copy className="h-3.5 w-3.5" /> Copy
          </button>
        </div>

        <pre className="max-h-[60vh] overflow-auto bg-[var(--bg-base)] p-4 font-mono-code text-xs text-[var(--text-primary)]">
          {output}
        </pre>
      </div>
    </div>
  );
}
