import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { CodeEditor } from "@/components/common/CodeEditor";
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
}: {
  items: KeyValueItem[];
  onChange: (next: KeyValueItem[]) => void;
  allowFileType?: boolean;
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
          <input
            value={row.value}
            onChange={(e) => {
              const next = [...items];
              next[idx] = { ...row, value: e.target.value };
              onChange(next);
            }}
            placeholder={row.type === "file" ? "C:\\path\\to\\file.pdf" : "Value"}
            className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code text-xs outline-none focus:border-[var(--accent)]"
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
    updateActiveSpec,
    automationMap,
    updateAutomationForActive,
  } = useAppStore();

  const [subTab, setSubTab] = useState<ReqSubTab>("params");
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const spec = activeTab.spec;
  const auto = automationMap[spec.id] ?? { extractors: [], assertions: [] };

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

  return (
    <section className="flex min-h-0 flex-col overflow-hidden bg-[var(--bg-base)] p-2.5">
      <div className="mb-2 flex shrink-0 items-center gap-4 border-b border-[var(--border-subtle)] text-xs font-medium">
        {(
          [
            ["params", `Params (${spec.query_params.filter((q) => q.enabled).length})`],
            ["path", `Path (${spec.path_params.length})`],
            ["headers", `Headers (${spec.headers.filter((h) => h.enabled).length})`],
            ["auth", "Auth"],
            ["body", "Body"],
            ["extract", `Extract (${auto.extractors.length})`],
            ["assert", `Assert (${auto.assertions.length})`],
            ["settings", "Settings"],
          ] as Array<[ReqSubTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setSubTab(key)}
            className={`pb-1.5 ${
              subTab === key
                ? "border-b-2 border-[var(--accent)] text-[var(--text-primary)]"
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
            onChange={(query_params) => updateActiveSpec({ query_params })}
          />
        )}

        {subTab === "path" && (
          <KeyValueTable
            items={spec.path_params}
            onChange={(path_params) => updateActiveSpec({ path_params })}
          />
        )}

        {subTab === "headers" && (
          <KeyValueTable
            items={spec.headers}
            onChange={(headers) => updateActiveSpec({ headers })}
          />
        )}

        {subTab === "auth" && (
          <div className="max-w-lg space-y-3 text-xs">
            <div className="flex items-center gap-3">
              <label className="w-24 text-[var(--text-secondary)]">Auth Type</label>
              <select
                value={spec.auth.type}
                onChange={(e) => {
                  const t = e.target.value as AuthConfig["type"];
                  if (t === "none") updateActiveSpec({ auth: { type: "none" } });
                  else if (t === "inherit") updateActiveSpec({ auth: { type: "inherit" } });
                  else if (t === "bearer")
                    updateActiveSpec({ auth: { type: "bearer", token: "" } });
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
                      auth: { type: "o_auth2", access_token: "", token_type: "Bearer" },
                    });
                }}
                className="h-8 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2"
              >
                <option value="inherit">Inherit from Collection</option>
                <option value="none">No Auth</option>
                <option value="bearer">Bearer Token</option>
                <option value="basic">Basic Auth</option>
                <option value="api_key">API Key</option>
                <option value="o_auth2">OAuth 2.0 (Token)</option>
              </select>
            </div>

            {spec.auth.type === "bearer" && (
              <div className="flex items-center gap-3">
                <label className="w-24 text-[var(--text-secondary)]">Token</label>
                <input
                  value={spec.auth.token}
                  onChange={(e) =>
                    updateActiveSpec({ auth: { type: "bearer", token: e.target.value } })
                  }
                  placeholder="{{auth_token}}"
                  className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                />
              </div>
            )}

            {spec.auth.type === "basic" && (
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <label className="w-24 text-[var(--text-secondary)]">Username</label>
                  <input
                    value={spec.auth.username}
                    onChange={(e) =>
                      updateActiveSpec({
                        auth: {
                          type: "basic",
                          username: e.target.value,
                          password:
                            spec.auth.type === "basic" ? spec.auth.password : "",
                        },
                      })
                    }
                    className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <label className="w-24 text-[var(--text-secondary)]">Password</label>
                  <input
                    type="password"
                    value={spec.auth.password}
                    onChange={(e) =>
                      updateActiveSpec({
                        auth: {
                          type: "basic",
                          username:
                            spec.auth.type === "basic" ? spec.auth.username : "",
                          password: e.target.value,
                        },
                      })
                    }
                    className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                  />
                </div>
              </div>
            )}

            {spec.auth.type === "api_key" && (
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <label className="w-24 text-[var(--text-secondary)]">Key</label>
                  <input
                    value={spec.auth.key}
                    onChange={(e) =>
                      updateActiveSpec({
                        auth: { ...spec.auth, key: e.target.value } as AuthConfig,
                      })
                    }
                    className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <label className="w-24 text-[var(--text-secondary)]">Value</label>
                  <input
                    value={spec.auth.value}
                    onChange={(e) =>
                      updateActiveSpec({
                        auth: { ...spec.auth, value: e.target.value } as AuthConfig,
                      })
                    }
                    className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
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
                <input
                  value={spec.auth.access_token}
                  onChange={(e) =>
                    updateActiveSpec({
                      auth: {
                        type: "o_auth2",
                        access_token: e.target.value,
                        token_type: "Bearer",
                      },
                    })
                  }
                  placeholder="{{oauth_token}}"
                  className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                />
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
                  className="ml-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs"
                >
                  <option value="json">JSON</option>
                  <option value="xml">XML</option>
                  <option value="text">Text</option>
                </select>
              )}
            </div>

            {spec.body.mode === "raw" && (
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

            {spec.body.mode === "url_encoded" && (
              <KeyValueTable
                items={spec.body.items}
                onChange={(items) =>
                  updateActiveSpec({ body: { mode: "url_encoded", items } })
                }
              />
            )}

            {spec.body.mode === "form_data" && (
              <KeyValueTable
                items={spec.body.items}
                allowFileType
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
          <div className="space-y-2 text-xs">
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
                    updateAutomationForActive({ ...auto, extractors: next });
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
                    updateAutomationForActive({ ...auto, extractors: next });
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
                    updateAutomationForActive({ ...auto, extractors: next });
                  }}
                  placeholder="$.data.access_token"
                  className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                />
                <input
                  value={rule.target_variable}
                  onChange={(e) => {
                    const next = [...auto.extractors];
                    next[idx] = { ...rule, target_variable: e.target.value };
                    updateAutomationForActive({ ...auto, extractors: next });
                  }}
                  placeholder="auth_token"
                  className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                />
                <button
                  onClick={() => {
                    updateAutomationForActive({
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
                updateAutomationForActive({
                  ...auto,
                  extractors: [
                    ...auto.extractors,
                    {
                      id: crypto.randomUUID(),
                      enabled: true,
                      source: "json_body",
                      expression: "$.data.token",
                      target_variable: "auth_token",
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
                    updateAutomationForActive({ ...auto, assertions: next });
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
                    updateAutomationForActive({ ...auto, assertions: next });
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
                    updateAutomationForActive({ ...auto, assertions: next });
                  }}
                  placeholder="$.status (optional for status)"
                  className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                />
                <input
                  value={rule.expected}
                  onChange={(e) => {
                    const next = [...auto.assertions];
                    next[idx] = { ...rule, expected: e.target.value };
                    updateAutomationForActive({ ...auto, assertions: next });
                  }}
                  placeholder="200 / SUCCESS"
                  className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono-code"
                />
                <button
                  onClick={() =>
                    updateAutomationForActive({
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
                updateAutomationForActive({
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
