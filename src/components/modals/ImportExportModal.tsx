import { useState } from "react";
import { AlertTriangle, Download, Upload, X } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import {
  exportPostmanCollectionJson,
  exportPostmanEnvironmentJson,
  importHarJson,
  importOpenApiSpec,
  importPostmanCollectionJson,
  importPostmanEnvironmentJson,
  parseCurlCommand,
  scanCollectionForSecrets,
} from "@/lib/ipc";
import type { SecretFinding } from "@/types/postlite";

export function ImportExportModal() {
  const {
    importExportOpen,
    importExportInitialTab,
    setImportExportOpen,
    collections,
    environments,
    importPostmanCollection,
    importEnvironment,
    addTab,
    showToast,
  } = useAppStore();

  const [tab, setTab] = useState<"import" | "export">(importExportInitialTab);
  const [rawInput, setRawInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [selectedColIdx, setSelectedColIdx] = useState(0);
  const [selectedEnvIdx, setSelectedEnvIdx] = useState(0);
  const [maskEnvSecrets, setMaskEnvSecrets] = useState(true);
  const [secretWarnings, setSecretWarnings] = useState<SecretFinding[]>([]);

  if (!importExportOpen) return null;

  const handleImportText = async () => {
    setError(null);
    const trimmed = rawInput.trim();
    if (!trimmed) {
      setError("Please paste Postman JSON, OpenAPI YAML/JSON, HAR, or a cURL command.");
      return;
    }

    try {
      if (trimmed.toLowerCase().startsWith("curl")) {
        const spec = await parseCurlCommand(trimmed);
        addTab(spec);
        showToast("Imported cURL command into new tab");
        setImportExportOpen(false);
        return;
      }

      if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
        // YAML OpenAPI / Swagger
        const col = await importOpenApiSpec(trimmed);
        await importPostmanCollection(col);
        setImportExportOpen(false);
        return;
      }

      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed.info && Array.isArray(parsed.item)) {
        const col = await importPostmanCollectionJson(trimmed);
        await importPostmanCollection(col);
        setImportExportOpen(false);
      } else if (Array.isArray(parsed.values)) {
        const env = await importPostmanEnvironmentJson(trimmed);
        await importEnvironment(env);
        setImportExportOpen(false);
      } else if (parsed.openapi || parsed.swagger) {
        const col = await importOpenApiSpec(trimmed);
        await importPostmanCollection(col);
        setImportExportOpen(false);
      } else if (parsed.log && typeof parsed.log === "object") {
        const col = await importHarJson(trimmed);
        await importPostmanCollection(col);
        setImportExportOpen(false);
      } else {
        setError(
          "Unrecognized format. Supported: Postman v2.1, Environment, OpenAPI/Swagger, HAR, or cURL."
        );
      }
    } catch (err) {
      setError(String(err));
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setRawInput(text);
  };

  const triggerDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleScanAndExportCollection = async () => {
    const colFile = collections[selectedColIdx];
    if (!colFile) return;
    const findings = await scanCollectionForSecrets(colFile.collection);
    setSecretWarnings(findings);
    const json = await exportPostmanCollectionJson(colFile.collection);
    triggerDownload(colFile.file_name, json);
    showToast(`Exported ${colFile.file_name}`);
  };

  const handleExportEnvironment = async () => {
    const envFile = environments[selectedEnvIdx];
    if (!envFile) return;
    const json = await exportPostmanEnvironmentJson(envFile.environment, maskEnvSecrets);
    triggerDownload(envFile.file_name, json);
    showToast(`Exported ${envFile.file_name}`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex w-full max-w-2xl flex-col rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-4 text-sm font-semibold">
            <button
              onClick={() => setTab("import")}
              className={`flex items-center gap-1.5 pb-1 ${
                tab === "import"
                  ? "border-b-2 border-[var(--accent)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              <Upload className="h-4 w-4" /> Import
            </button>
            <button
              onClick={() => setTab("export")}
              className={`flex items-center gap-1.5 pb-1 ${
                tab === "export"
                  ? "border-b-2 border-[var(--accent)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              <Download className="h-4 w-4" /> Export
            </button>
          </div>
          <button
            onClick={() => setImportExportOpen(false)}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          {tab === "import" ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">
                  Supports Postman v2.1, Environment, OpenAPI 3 / Swagger 2 (JSON/YAML), HAR, or cURL.
                </span>
                <label className="cursor-pointer rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 font-medium hover:bg-[var(--bg-hover)]">
                  Choose File
                  <input
                    type="file"
                    accept=".json,.yaml,.yml,.har,.txt"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e.target.files?.[0])}
                  />
                </label>
              </div>
              <textarea
                value={rawInput}
                onChange={(e) => setRawInput(e.target.value)}
                rows={10}
                placeholder='Paste Postman Collection v2.1, Environment, OpenAPI YAML/JSON, HAR, or "curl -X POST https://..."'
                className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2.5 font-mono-code text-xs outline-none focus:border-[var(--accent)]"
              />
              {error && (
                <div className="rounded border border-rose-500/40 bg-rose-500/10 p-2 text-rose-400">
                  {error}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setImportExportOpen(false)}
                  className="rounded px-3 py-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  onClick={handleImportText}
                  className="rounded bg-[var(--accent)] px-4 py-1.5 font-semibold text-white hover:bg-[var(--accent-hover)]"
                >
                  Import
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-3 space-y-2">
                <div className="font-semibold text-[var(--text-primary)]">
                  Export Postman Collection v2.1 (with Saved Examples)
                </div>
                {collections.length === 0 ? (
                  <p className="text-[var(--text-muted)]">No collections available.</p>
                ) : (
                  <div className="flex items-center gap-2">
                    <select
                      value={selectedColIdx}
                      onChange={(e) => setSelectedColIdx(Number(e.target.value))}
                      className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2"
                    >
                      {collections.map((c, i) => (
                        <option key={c.file_name} value={i}>
                          {c.collection.info.name} ({c.file_name})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={handleScanAndExportCollection}
                      className="h-8 rounded bg-[var(--accent)] px-3 font-semibold text-white hover:bg-[var(--accent-hover)]"
                    >
                      Scan &amp; Export JSON
                    </button>
                  </div>
                )}

                {secretWarnings.length > 0 && (
                  <div className="mt-2 rounded border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-400">
                    <div className="mb-1 flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="h-4 w-4" />
                      Secret Scanner Warning ({secretWarnings.length} potential hardcoded secrets)
                    </div>
                    <ul className="list-disc pl-5 space-y-0.5 font-mono-code text-[11px]">
                      {secretWarnings.map((w, i) => (
                        <li key={i}>
                          {w.location} — <strong>{w.key}</strong>: {w.preview}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-3 space-y-2">
                <div className="font-semibold text-[var(--text-primary)]">
                  Export Postman Environment
                </div>
                {environments.length === 0 ? (
                  <p className="text-[var(--text-muted)]">No environments available.</p>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedEnvIdx}
                        onChange={(e) => setSelectedEnvIdx(Number(e.target.value))}
                        className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2"
                      >
                        {environments.map((ef, i) => (
                          <option key={ef.environment.id} value={i}>
                            {ef.environment.name}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={handleExportEnvironment}
                        className="h-8 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 font-semibold hover:bg-[var(--bg-hover)]"
                      >
                        Export JSON
                      </button>
                    </div>
                    <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={maskEnvSecrets}
                        onChange={(e) => setMaskEnvSecrets(e.target.checked)}
                      />
                      Blank out variables marked as secret on export
                    </label>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
