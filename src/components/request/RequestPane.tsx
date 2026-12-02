import { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { CodeEditor } from "@/components/common/CodeEditor";
import { VariableInput } from "@/components/common/VariableInput";
import { decodeJwt } from "@/lib/jwt";
import { stripJsonc } from "@/lib/jsonc";
import { interpolateText, resolveEffectiveAuth } from "@/lib/variables";
import type {
  AuthConfig,
  KeyValueItem,
  RequestBodyConfig,
  VariableExtractorRule,
  VisualAssertionRule,
} from "@/types/postlite";

type ReqSubTab =
  | "params"
  | "path"
  | "headers"
  | "auth"
  | "body"
  | "extract"
  | "assert"
  | "settings";

function KeyValueTable({
  items,
  onChange,
  allowFileType = false,
  collectionIndex,
}: {
  items: KeyValueItem[];
  onChange: (next: KeyValueItem[]) => void;
  allowFileType?: boolean;
  collectionIndex?: number;
}) {
  return (
    <div className="flex flex-col gap-1 overflow-y-auto">
      <div className="grid grid-cols-[24px_1fr_1fr_auto_28px] gap-1.5 px-1 text-[11px] font-semibold text-[var(--text-muted)]">
        <span />
        <span>Key</span>
        <span>Value</span>
        {allowFileType ? <span>Type</span> : <span />}
        <span />
      </div>
      {items.map((row, idx) => (
        <div
          key={idx}
          className="grid grid-cols-[24px_1fr_1fr_auto_28px] items-center gap-1.5"
        >
          <input
            type="checkbox"
            checked={row.enabled}
            onChange={(e) => {
              const next = [...items];
              next[idx] = { ...row, enabled: e.target.checked };
              onChange(next);
            }}
          />
          <input
            value={row.key}
            onChange={(e) => {
              const next = [...items];
              next[idx] = { ...row, key: e.target.value };
              onChange(next);
            }}
            placeholder="Key"
            className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code text-xs outline-none focus:border-[var(--accent)]"
          />
          <VariableInput
            value={row.value}
            onChange={(val) => {
              const next = [...items];
              next[idx] = { ...row, value: val };
              onChange(next);
            }}
            collectionIndex={collectionIndex}
            placeholder={row.type === "file" ? "C:\\path\\to\\file.pdf" : "Value (supports {{var}})"}
            className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] focus-within:border-[var(--accent)]"
            inputClassName="px-2"
          />
          {allowFileType ? (
            <select
              value={row.type || "text"}
              onChange={(e) => {
                const next = [...items];
                next[idx] = { ...row, type: e.target.value };
                onChange(next);
              }}
              className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 text-xs"
            >
              <option value="text">Text</option>
              <option value="file">File</option>
            </select>
          ) : (
            <span />
          )}
          <button
            onClick={() => onChange(items.filter((_, i) => i !== idx))}
            className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-rose-500"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <button
        onClick={() =>
          onChange([...items, { key: "", value: "", enabled: true, type: "text" }])
        }
        className="mt-1 flex w-fit items-center gap-1 rounded px-2 py-1 text-xs text-[var(--accent)] hover:bg-[var(--bg-hover)]"
      >
        <Plus className="h-3.5 w-3.5" /> Add Row
      </button>
    </div>
  );
}

export function RequestPane() {
  const {
    tabs,
    activeTabId,
    theme,
    collections,
    environments,
    activeEnvironmentId,
    globals,
    updateActiveSpec,
    automationMap,
    updateAutomationForActive,
    getResolvedVariableMap,
    setCollectionSettingsIdx,
    authLoginRef,
    rerunLoginAndRetryActive,
    payloadVariants,
    savePayloadVariant,
    deletePayloadVariant,
    prerequisiteMap,
    setPrerequisiteForRequest,
    showToast,
  } = useAppStore();

  const [subTab, setSubTab] = useState<ReqSubTab>("params");
  const [showJwtClaims, setShowJwtClaims] = useState(false);
  const [addingVariant, setAddingVariant] = useState(false);
  const [variantName, setVariantName] = useState("");
  const [graphqlMode, setGraphqlMode] = useState(false);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const spec = activeTab.spec;
  const auto = automationMap[spec.id] ?? { extractors: [], assertions: [] };

  const allCollectionRequests = useMemo(() => {
    const out: Array<{ id: string; label: string }> = [];
    const walk = (items: typeof collections[number]["collection"]["item"], prefix: string) => {
      for (const it of items) {
        if (it.item) {
          walk(it.item, `${prefix}${it.name} / `);
        } else if (it.id && it.id !== spec.id) {
          out.push({ id: it.id, label: `${prefix}${it.name}` });
        }
      }
    };
    for (const c of collections) {
      walk(c.collection.item, `${c.collection.info.name} / `);
    }
    return out;
  }, [collections, spec.id]);

  const resolvedVarMap = useMemo(
    () => getResolvedVariableMap(activeTab.collectionIndex),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      environments,
      activeEnvironmentId,
      globals,
      collections,
      activeTab.collectionIndex,
      getResolvedVariableMap,
    ]
  );

  const resolvedKeySet = useMemo(
    () => new Set(Object.keys(resolvedVarMap)),
    [resolvedVarMap]
  );

  const parentCol =
    activeTab.collectionIndex !== undefined
      ? collections[activeTab.collectionIndex]?.collection
      : null;

  const effectiveAuth = useMemo(
    () => resolveEffectiveAuth(spec.auth, parentCol, spec.id),
    [spec.auth, parentCol, spec.id]
  );

  const activeJwtDecoded = useMemo(() => {
    const authToInspect =
      spec.auth.type === "inherit" ? effectiveAuth.auth : spec.auth;
    if (authToInspect.type === "bearer") {
      const resolvedToken = interpolateText(authToInspect.token, resolvedVarMap);
      return decodeJwt(resolvedToken);
    }
    if (authToInspect.type === "o_auth2") {
      const resolvedToken = interpolateText(
        authToInspect.access_token,
        resolvedVarMap
      );
      return decodeJwt(resolvedToken);
    }
    return null;
  }, [spec.auth, effectiveAuth, resolvedVarMap]);

  const jsonSyntaxError = useMemo(() => {
    if (spec.body.mode !== "raw" || spec.body.language !== "json") return null;
    const raw = stripJsonc(spec.body.raw).trim();
    if (!raw) return null;
    try {
      // Replace {{var}} temporarily with placeholder strings for syntax check
      const sanitized = raw.replace(/\{\{\s*\$?[a-zA-Z0-9_.\-]+\s*\}\}/g, "0");
      JSON.parse(sanitized);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }, [spec.body]);

  const isDark =
    theme === "dark" ||
    (theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  const setBodyMode = (mode: RequestBodyConfig["mode"]) => {
    if (mode === "none") updateActiveSpec({ body: { mode: "none" } });
    else if (mode === "raw")
      updateActiveSpec({ body: { mode: "raw", raw: "{\n  \n}", language: "json" } });
    else if (mode === "url_encoded")
      updateActiveSpec({ body: { mode: "url_encoded", items: [] } });
    else if (mode === "form_data")
      updateActiveSpec({ body: { mode: "form_data", items: [] } });
    else updateActiveSpec({ body: { mode: "binary", file_path: "" } });
  };

  const handleBeautifyJson = () => {
    if (spec.body.mode !== "raw" || spec.body.language !== "json") return;
    try {
      const parsed = JSON.parse(stripJsonc(spec.body.raw));
      updateActiveSpec({
        body: {
          mode: "raw",
          raw: JSON.stringify(parsed, null, 2),
          language: "json",
        },
      });
    } catch {
      // ignore if contains unresolved non-quoted {{var}} or invalid json
    }
  };

  const hasActiveAuth =
    effectiveAuth.auth.type !== "none" && effectiveAuth.auth.type !== "inherit";

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent p-3">
      <div className="mb-2.5 flex shrink-0 flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/50 p-1 text-xs font-medium">
        {(
          [
            ["params", `Params (${spec.query_params.filter((q) => q.enabled).length})`],
            ["path", `Path (${spec.path_params.length})`],
            ["headers", `Headers (${spec.headers.filter((h) => h.enabled).length})`],
            ["auth", hasActiveAuth ? "Auth •" : "Auth"],
            ["body", spec.body.mode !== "none" ? "Body •" : "Body"],
            ["extract", `Extract (${auto.extractors.length})`],
            ["assert", `Assert (${auto.assertions.length})`],
            ["settings", "Settings"],
          ] as Array<[ReqSubTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setSubTab(key)}
            className={`rounded-lg px-2.5 py-1 transition ${
              subTab === key
                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {subTab === "params" && (
          <KeyValueTable
            items={spec.query_params}
            collectionIndex={activeTab.collectionIndex}
            onChange={(query_params) => updateActiveSpec({ query_params })}
          />
        )}

        {subTab === "path" && (
          <KeyValueTable
            items={spec.path_params}
            collectionIndex={activeTab.collectionIndex}
            onChange={(path_params) => updateActiveSpec({ path_params })}
          />
        )}

        {subTab === "headers" && (
          <KeyValueTable
            items={spec.headers}
            collectionIndex={activeTab.collectionIndex}
            onChange={(headers) => updateActiveSpec({ headers })}
          />
        )}

        {subTab === "auth" && (
          <div className="max-w-2xl space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <label className="w-24 text-[var(--text-secondary)]">Auth Type</label>
                <select
                  value={spec.auth.type}
                  onChange={(e) => {
                    const t = e.target.value as AuthConfig["type"];
                    if (t === "none") updateActiveSpec({ auth: { type: "none" } });
                    else if (t === "inherit")
                      updateActiveSpec({ auth: { type: "inherit" } });
                    else if (t === "bearer")
                      updateActiveSpec({
                        auth: { type: "bearer", token: "{{jwt_token}}" },
                      });
                    else if (t === "basic")
                      updateActiveSpec({
                        auth: { type: "basic", username: "", password: "" },
                      });
                    else if (t === "api_key")
                      updateActiveSpec({
                        auth: {
                          type: "api_key",
                          key: "X-API-Key",
                          value: "",
                          add_to: "header",
                        },
                      });
                    else
                      updateActiveSpec({
                        auth: {
                          type: "o_auth2",
                          access_token: "{{jwt_token}}",
                          token_type: "Bearer",
                        },
                      });
                  }}
                  className="h-8 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2"
                >
                  <option value="inherit">Inherit from Collection / Folder</option>
                  <option value="none">No Auth</option>
                  <option value="bearer">Bearer Token / JWT</option>
                  <option value="basic">Basic Auth</option>
                  <option value="api_key">API Key</option>
                  <option value="o_auth2">OAuth 2.0 (Token)</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() =>
                  updateActiveSpec({
                    auth: { type: "bearer", token: "{{jwt_token}}" },
                  })
                }
                className="flex items-center gap-1 rounded bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-400 hover:bg-cyan-500/25"
              >
                <KeyRound className="h-3.5 w-3.5" /> Quick Attach {`{{jwt_token}}`}
              </button>
            </div>

            {spec.auth.type === "inherit" && (
              <div className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                <div>
                  {effectiveAuth.auth.type === "none" ? (
                    <span className="text-[var(--text-muted)]">
                      No parent auth configured (effective: No Auth).
                    </span>
                  ) : (
                    <span>
                      Inheriting{" "}
                      <strong className="text-cyan-400">
                        {effectiveAuth.auth.type.toUpperCase()}
                      </strong>{" "}
                      from <strong>{effectiveAuth.sourceLabel}</strong>
                    </span>
                  )}
                </div>
                {activeTab.collectionIndex !== undefined && (
                  <button
                    onClick={() =>
                      setCollectionSettingsIdx(activeTab.collectionIndex ?? null)
                    }
                    className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
                  >
                    <Settings2 className="h-3 w-3" /> Edit Collection Auth
                  </button>
                )}
              </div>
            )}

            {spec.auth.type === "bearer" && (
              <div className="flex items-center gap-3">
                <label className="w-24 text-[var(--text-secondary)]">Token</label>
                <VariableInput
                  value={spec.auth.token}
                  onChange={(token) =>
                    updateActiveSpec({ auth: { type: "bearer", token } })
                  }
                  collectionIndex={activeTab.collectionIndex}
                  placeholder="{{jwt_token}} or paste eyJ..."
                  className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] focus-within:border-[var(--accent)]"
                  inputClassName="px-2"
                />
              </div>
            )}

            {spec.auth.type === "basic" && (
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <label className="w-24 text-[var(--text-secondary)]">Username</label>
                  <VariableInput
                    value={spec.auth.username}
                    onChange={(username) =>
                      updateActiveSpec({
                        auth: {
                          type: "basic",
                          username,
                          password:
                            spec.auth.type === "basic" ? spec.auth.password : "",
                        },
                      })
                    }
                    collectionIndex={activeTab.collectionIndex}
                    className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    inputClassName="px-2"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <label className="w-24 text-[var(--text-secondary)]">Password</label>
                  <VariableInput
                    type="password"
                    value={spec.auth.password}
                    onChange={(password) =>
                      updateActiveSpec({
                        auth: {
                          type: "basic",
                          username:
                            spec.auth.type === "basic" ? spec.auth.username : "",
                          password,
                        },
                      })
                    }
                    className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    inputClassName="px-2"
                  />
                </div>
              </div>
            )}

            {spec.auth.type === "api_key" && (
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <label className="w-24 text-[var(--text-secondary)]">Key</label>
                  <VariableInput
                    value={spec.auth.key}
                    onChange={(key) =>
                      updateActiveSpec({
                        auth: { ...spec.auth, key } as AuthConfig,
                      })
                    }
                    collectionIndex={activeTab.collectionIndex}
                    className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    inputClassName="px-2"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <label className="w-24 text-[var(--text-secondary)]">Value</label>
                  <VariableInput
                    value={spec.auth.value}
                    onChange={(value) =>
                      updateActiveSpec({
                        auth: { ...spec.auth, value } as AuthConfig,
                      })
                    }
                    collectionIndex={activeTab.collectionIndex}
                    className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    inputClassName="px-2"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <label className="w-24 text-[var(--text-secondary)]">Add To</label>
                  <select
                    value={spec.auth.add_to}
                    onChange={(e) =>
                      updateActiveSpec({
                        auth: {
                          ...spec.auth,
                          add_to: e.target.value as "header" | "query",
                        } as AuthConfig,
                      })
                    }
                    className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2"
                  >
                    <option value="header">Header</option>
                    <option value="query">Query Params</option>
                  </select>
                </div>
              </div>
            )}

            {spec.auth.type === "o_auth2" && (
              <div className="flex items-center gap-3">
                <label className="w-24 text-[var(--text-secondary)]">Access Token</label>
                <VariableInput
                  value={spec.auth.access_token}
                  onChange={(access_token) =>
                    updateActiveSpec({
                      auth: {
                        type: "o_auth2",
                        access_token,
                        token_type: "Bearer",
                      },
                    })
                  }
                  collectionIndex={activeTab.collectionIndex}
                  placeholder="{{oauth_token}}"
                  className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  inputClassName="px-2"
                />
              </div>
            )}

            {/* Offline JWT Decoder & Expiry Badge */}
            {activeJwtDecoded && (
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {activeJwtDecoded.isExpired ? (
                      <span className="flex items-center gap-1 rounded bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-400">
                        <AlertCircle className="h-3.5 w-3.5" />
                        JWT {activeJwtDecoded.expiryLabel}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        JWT Valid · {activeJwtDecoded.expiryLabel}
                      </span>
                    )}
                    <span className="font-mono-code text-[11px] text-[var(--text-muted)]">
                      alg: {String(activeJwtDecoded.header.alg || "?")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {activeJwtDecoded.isExpired && authLoginRef && (
                      <button
                        type="button"
                        onClick={() => void rerunLoginAndRetryActive()}
                        className="flex items-center gap-1 rounded bg-amber-500 px-2 py-0.5 text-[11px] font-semibold text-slate-950 hover:bg-amber-400"
                      >
                        <RefreshCw className="h-3 w-3" /> Re-run Login &amp; Retry
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowJwtClaims(!showJwtClaims)}
                      className="text-[11px] text-[var(--accent)] hover:underline"
                    >
                      {showJwtClaims ? "Hide Claims" : "Inspect Claims"}
                    </button>
                  </div>
                </div>

                {showJwtClaims && (
                  <pre className="max-h-40 overflow-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2 font-mono-code text-[11px]">
                    {JSON.stringify(activeJwtDecoded.payload, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}

        {subTab === "body" && (
          <div className="flex h-full flex-col gap-2">
            <div className="flex items-center gap-3 text-xs">
              {(
                [
                  ["none", "None"],
                  ["raw", "Raw"],
                  ["url_encoded", "x-www-form-urlencoded"],
                  ["form_data", "form-data"],
                  ["binary", "Binary"],
                ] as Array<[RequestBodyConfig["mode"], string]>
              ).map(([m, label]) => (
                <label key={m} className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="radio"
                    name={`body-mode-${spec.id}`}
                    checked={spec.body.mode === m}
                    onChange={() => setBodyMode(m)}
                  />
                  <span>{label}</span>
                </label>
              ))}

              {spec.body.mode === "raw" && (
                <div className="ml-auto flex items-center gap-2">
                  {jsonSyntaxError && (
                    <span className="text-[11px] text-rose-400">Invalid JSON</span>
                  )}
                  {spec.body.language === "json" && (
                    <button
                      type="button"
                      onClick={handleBeautifyJson}
                      className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]"
                      title="Format JSON"
                    >
                      <Sparkles className="h-3 w-3 text-cyan-400" /> Beautify
                    </button>
                  )}
                  <select
                    value={spec.body.language}
                    onChange={(e) =>
                      updateActiveSpec({
                        body: {
                          mode: "raw",
                          raw: spec.body.mode === "raw" ? spec.body.raw : "",
                          language: e.target.value,
                        },
                      })
                    }
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs"
                  >
                    <option value="json">JSON</option>
                    <option value="xml">XML</option>
                    <option value="text">Text</option>
                  </select>
                </div>
              )}
            </div>

            {spec.body.mode === "raw" && (
              <>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-[var(--text-muted)]">Variants:</span>
                  {(payloadVariants[spec.id] ?? []).map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 hover:border-[var(--accent)]"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveSpec({
                            body: { mode: "raw", raw: v.raw, language: v.language },
                          })
                        }
                        className="font-medium text-[var(--text-primary)]"
                      >
                        {v.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => deletePayloadVariant(spec.id, v.id)}
                        className="text-[var(--text-muted)] hover:text-rose-500"
                        title="Delete variant"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}

                  {addingVariant ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (spec.body.mode !== "raw") return;
                        savePayloadVariant(
                          spec.id,
                          variantName,
                          spec.body.raw,
                          spec.body.language
                        );
                        showToast(`Saved payload variant "${variantName || "Variant"}"`);
                        setVariantName("");
                        setAddingVariant(false);
                      }}
                      className="flex items-center gap-1"
                    >
                      <input
                        autoFocus
                        value={variantName}
                        onChange={(e) => setVariantName(e.target.value)}
                        placeholder="e.g. Email Login"
                        className="h-6 w-32 rounded border border-[var(--accent)] bg-[var(--bg-base)] px-1.5 text-[11px] outline-none"
                      />
                      <button
                        type="submit"
                        className="h-6 rounded bg-[var(--accent)] px-2 text-[11px] font-semibold text-white"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingVariant(false)}
                        className="h-6 rounded px-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAddingVariant(true)}
                      className="flex items-center gap-0.5 rounded border border-dashed border-[var(--border-strong)] px-2 py-0.5 text-[var(--accent)] hover:bg-[var(--bg-hover)]"
                    >
                      <Plus className="h-3 w-3" /> Save Variant
                    </button>
                  )}

                  {spec.body.language === "json" && (
                    <div className="ml-auto flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setGraphqlMode((v) => !v)}
                        className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                          graphqlMode
                            ? "border-fuchsia-500/50 bg-fuchsia-500/15 text-fuchsia-300"
                            : "border-[var(--border-subtle)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        }`}
                        title="Toggle GraphQL Query + Variables editor"
                      >
                        GraphQL Mode
                      </button>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        JSONC supported (Ctrl+/ to toggle)
                      </span>
                    </div>
                  )}
                </div>

                {graphqlMode && spec.body.language === "json" ? (
                  (() => {
                    let gqlQuery = "";
                    let gqlVars = "{}";
                    try {
                      const parsed = JSON.parse(stripJsonc(spec.body.raw || "{}"));
                      if (typeof parsed.query === "string") gqlQuery = parsed.query;
                      if (parsed.variables !== undefined) {
                        gqlVars = JSON.stringify(parsed.variables, null, 2);
                      }
                    } catch {
                      gqlQuery = spec.body.raw;
                    }
                    const updateGql = (nextQuery: string, nextVarsStr: string) => {
                      let varsObj: unknown = {};
                      try {
                        varsObj = JSON.parse(stripJsonc(nextVarsStr || "{}"));
                      } catch {
                        varsObj = nextVarsStr;
                      }
                      updateActiveSpec({
                        body: {
                          mode: "raw",
                          language: "json",
                          raw: JSON.stringify(
                            { query: nextQuery, variables: varsObj },
                            null,
                            2
                          ),
                        },
                      });
                    };
                    return (
                      <div className="grid min-h-0 flex-1 grid-cols-[1.4fr_1fr] gap-2">
                        <div className="flex min-h-0 flex-col gap-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                            GraphQL Query
                          </span>
                          <div className="min-h-0 flex-1">
                            <CodeEditor
                              value={gqlQuery}
                              language="text"
                              dark={isDark}
                              resolvedKeys={resolvedKeySet}
                              onChange={(val) => updateGql(val, gqlVars)}
                            />
                          </div>
                        </div>
                        <div className="flex min-h-0 flex-col gap-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                            Variables (JSON)
                          </span>
                          <div className="min-h-0 flex-1">
                            <CodeEditor
                              value={gqlVars}
                              language="json"
                              dark={isDark}
                              resolvedKeys={resolvedKeySet}
                              onChange={(val) => updateGql(gqlQuery, val)}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="min-h-0 flex-1">
                    <CodeEditor
                      value={spec.body.raw}
                      language={
                        spec.body.language === "xml"
                          ? "xml"
                          : spec.body.language === "json"
                          ? "json"
                          : "text"
                      }
                      dark={isDark}
                      resolvedKeys={resolvedKeySet}
                      onChange={(raw) =>
                        updateActiveSpec({
                          body: {
                            mode: "raw",
                            raw,
                            language:
                              spec.body.mode === "raw" ? spec.body.language : "json",
                          },
                        })
                      }
                    />
                  </div>
                )}
              </>
            )}

            {spec.body.mode === "url_encoded" && (
              <KeyValueTable
                items={spec.body.items}
                collectionIndex={activeTab.collectionIndex}
                onChange={(items) =>
                  updateActiveSpec({ body: { mode: "url_encoded", items } })
                }
              />
            )}

            {spec.body.mode === "form_data" && (
              <KeyValueTable
                items={spec.body.items}
                allowFileType
                collectionIndex={activeTab.collectionIndex}
                onChange={(items) =>
                  updateActiveSpec({ body: { mode: "form_data", items } })
                }
              />
            )}

            {spec.body.mode === "binary" && (
              <div className="flex items-center gap-2 text-xs">
                <label className="text-[var(--text-secondary)]">File Path:</label>
                <input
                  value={spec.body.file_path}
                  onChange={(e) =>
                    updateActiveSpec({
                      body: { mode: "binary", file_path: e.target.value },
                    })
                  }
                  placeholder="C:\path\to\payload.bin"
                  className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                />
              </div>
            )}
          </div>
        )}

        {subTab === "extract" && (
          <div className="space-y-3 text-xs">
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)]">
                  Request Chaining (Run Before Send)
                </span>
                {prerequisiteMap[spec.id] && (
                  <button
                    type="button"
                    onClick={() => setPrerequisiteForRequest(spec.id, null)}
                    className="text-[10px] text-rose-400 hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>
              <p className="mb-2 text-[11px] text-[var(--text-muted)]">
                Optionally run a prerequisite request first (e.g. Login / Get Nonce) so its extracted variables are ready before this request executes.
              </p>
              <select
                value={prerequisiteMap[spec.id] ?? ""}
                onChange={(e) =>
                  setPrerequisiteForRequest(spec.id, e.target.value || null)
                }
                className="h-7 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2 text-xs"
              >
                <option value="">None (run directly)</option>
                {allCollectionRequests.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <p className="text-[var(--text-muted)]">
              Automatically extract response values into the active Environment (no JS required).
            </p>
            {auto.extractors.map((rule, idx) => (
              <div
                key={rule.id}
                className="grid grid-cols-[24px_120px_1fr_1fr_28px] items-center gap-1.5"
              >
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(e) => {
                    const next = [...auto.extractors];
                    next[idx] = { ...rule, enabled: e.target.checked };
                    void updateAutomationForActive({ ...auto, extractors: next });
                  }}
                />
                <select
                  value={rule.source}
                  onChange={(e) => {
                    const next = [...auto.extractors];
                    next[idx] = {
                      ...rule,
                      source: e.target.value as VariableExtractorRule["source"],
                    };
                    void updateAutomationForActive({ ...auto, extractors: next });
                  }}
                  className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5"
                >
                  <option value="json_body">JSONPath</option>
                  <option value="header">Header</option>
                  <option value="cookie">Cookie</option>
                  <option value="status_code">Status Code</option>
                </select>
                <input
                  value={rule.expression}
                  onChange={(e) => {
                    const next = [...auto.extractors];
                    next[idx] = { ...rule, expression: e.target.value };
                    void updateAutomationForActive({ ...auto, extractors: next });
                  }}
                  placeholder="$.data.access_token"
                  className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                />
                <input
                  value={rule.target_variable}
                  onChange={(e) => {
                    const next = [...auto.extractors];
                    next[idx] = { ...rule, target_variable: e.target.value };
                    void updateAutomationForActive({ ...auto, extractors: next });
                  }}
                  placeholder="jwt_token"
                  className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                />
                <button
                  onClick={() => {
                    void updateAutomationForActive({
                      ...auto,
                      extractors: auto.extractors.filter((_, i) => i !== idx),
                    });
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            <button
              onClick={() =>
                void updateAutomationForActive({
                  ...auto,
                  extractors: [
                    ...auto.extractors,
                    {
                      id: crypto.randomUUID(),
                      enabled: true,
                      source: "json_body",
                      expression: "$.data.token",
                      target_variable: "jwt_token",
                    },
                  ],
                })
              }
              className="flex items-center gap-1 text-xs text-[var(--accent)] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" /> Add Extractor Rule
            </button>
          </div>
        )}

        {subTab === "assert" && (
          <div className="space-y-2 text-xs">
            <p className="text-[var(--text-muted)]">
              Visual assertions evaluated on every response and included in Evidence reports.
            </p>
            {auto.assertions.map((rule, idx) => (
              <div
                key={rule.id}
                className="grid grid-cols-[24px_150px_1fr_1fr_28px] items-center gap-1.5"
              >
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(e) => {
                    const next = [...auto.assertions];
                    next[idx] = { ...rule, enabled: e.target.checked };
                    void updateAutomationForActive({ ...auto, assertions: next });
                  }}
                />
                <select
                  value={rule.operator}
                  onChange={(e) => {
                    const next = [...auto.assertions];
                    next[idx] = {
                      ...rule,
                      operator: e.target.value as VisualAssertionRule["operator"],
                    };
                    void updateAutomationForActive({ ...auto, assertions: next });
                  }}
                  className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5"
                >
                  <option value="status_equals">Status Equals</option>
                  <option value="json_path_exists">JSONPath Exists</option>
                  <option value="json_path_equals">JSONPath Equals</option>
                  <option value="header_exists">Header Exists</option>
                  <option value="response_time_lt">Time &lt; (ms)</option>
                </select>
                <input
                  value={rule.target}
                  onChange={(e) => {
                    const next = [...auto.assertions];
                    next[idx] = { ...rule, target: e.target.value };
                    void updateAutomationForActive({ ...auto, assertions: next });
                  }}
                  placeholder="$.status (optional for status)"
                  className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                />
                <input
                  value={rule.expected}
                  onChange={(e) => {
                    const next = [...auto.assertions];
                    next[idx] = { ...rule, expected: e.target.value };
                    void updateAutomationForActive({ ...auto, assertions: next });
                  }}
                  placeholder="200 / SUCCESS"
                  className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                />
                <button
                  onClick={() =>
                    void updateAutomationForActive({
                      ...auto,
                      assertions: auto.assertions.filter((_, i) => i !== idx),
                    })
                  }
                  className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            <button
              onClick={() =>
                void updateAutomationForActive({
                  ...auto,
                  assertions: [
                    ...auto.assertions,
                    {
                      id: crypto.randomUUID(),
                      enabled: true,
                      operator: "status_equals",
                      target: "",
                      expected: "200",
                    },
                  ],
                })
              }
              className="flex items-center gap-1 text-xs text-[var(--accent)] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" /> Add Assertion
            </button>
          </div>
        )}

        {subTab === "settings" && (
          <div className="max-w-md space-y-3 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={spec.settings.ignore_ssl}
                onChange={(e) =>
                  updateActiveSpec({
                    settings: { ...spec.settings, ignore_ssl: e.target.checked },
                  })
                }
              />
              <span>Ignore SSL certificate verification (self-signed dev/staging)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={spec.settings.follow_redirects}
                onChange={(e) =>
                  updateActiveSpec({
                    settings: {
                      ...spec.settings,
                      follow_redirects: e.target.checked,
                    },
                  })
                }
              />
              <span>Follow HTTP Redirects</span>
            </label>
            <div className="flex items-center gap-3">
              <label className="w-32 text-[var(--text-secondary)]">Timeout (ms)</label>
              <input
                type="number"
                value={spec.settings.timeout_ms}
                onChange={(e) =>
                  updateActiveSpec({
                    settings: {
                      ...spec.settings,
                      timeout_ms: Number(e.target.value) || 30_000,
                    },
                  })
                }
                className="h-7 w-32 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
              />
            </div>
            <div className="flex items-center gap-3">
              <label className="w-32 text-[var(--text-secondary)]">Custom Proxy URL</label>
              <input
                value={spec.settings.proxy_url ?? ""}
                onChange={(e) =>
                  updateActiveSpec({
                    settings: {
                      ...spec.settings,
                      proxy_url: e.target.value || null,
                    },
                  })
                }
                placeholder="http://127.0.0.1:8888"
                className="h-7 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
