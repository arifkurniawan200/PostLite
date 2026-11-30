import { useEffect, useState } from "react";
import { KeyRound, Plus, Trash2, X } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import type { AuthConfig } from "@/types/postlite";
import { parsePostmanAuthValue } from "@/lib/variables";
import { VariableInput } from "@/components/common/VariableInput";

export function CollectionSettingsModal() {
  const {
    collectionSettingsIdx,
    setCollectionSettingsIdx,
    collections,
    updateCollectionSettings,
  } = useAppStore();

  const colFile =
    collectionSettingsIdx !== null ? collections[collectionSettingsIdx] : null;

  const [name, setName] = useState("");
  const [auth, setAuth] = useState<AuthConfig>({ type: "none" });
  const [variables, setVariables] = useState<
    Array<{ id?: string; key: string; value: string; type?: string; disabled?: boolean }>
  >([]);

  useEffect(() => {
    if (!colFile) return;
    setName(colFile.collection.info.name);
    setAuth(
      colFile.collection.auth
        ? parsePostmanAuthValue(colFile.collection.auth)
        : { type: "none" }
    );
    setVariables(colFile.collection.variable ? [...colFile.collection.variable] : []);
  }, [colFile]);

  if (collectionSettingsIdx === null || !colFile) return null;

  const handleSave = async () => {
    await updateCollectionSettings(collectionSettingsIdx, {
      name: name.trim() || colFile.collection.info.name,
      auth,
      variable: variables.filter((v) => v.key.trim() !== ""),
    });
    setCollectionSettingsIdx(null);
  };

  return (
    <div
      onClick={() => setCollectionSettingsIdx(null)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="h-4 w-4 text-[var(--accent)]" />
            <span>Collection Settings — {colFile.collection.info.name}</span>
          </div>
          <button
            onClick={() => setCollectionSettingsIdx(null)}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
          {/* Name */}
          <div className="space-y-1">
            <label className="font-semibold text-[var(--text-primary)]">
              Collection Name
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2.5 outline-none focus:border-[var(--accent)]"
            />
          </div>

          {/* Collection Auth (Inherited by all requests) */}
          <div className="space-y-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text-primary)]">
                Collection Authorization (Inherited by child requests)
              </span>
              <button
                type="button"
                onClick={() => setAuth({ type: "bearer", token: "{{jwt_token}}" })}
                className="rounded bg-cyan-500/15 px-2 py-0.5 text-[11px] font-semibold text-cyan-400 hover:bg-cyan-500/25"
              >
                Use Bearer {`{{jwt_token}}`}
              </button>
            </div>
            <div className="flex items-center gap-3">
              <label className="w-24 text-[var(--text-secondary)]">Auth Type</label>
              <select
                value={auth.type}
                onChange={(e) => {
                  const t = e.target.value as AuthConfig["type"];
                  if (t === "none") setAuth({ type: "none" });
                  else if (t === "bearer") setAuth({ type: "bearer", token: "{{jwt_token}}" });
                  else if (t === "basic") setAuth({ type: "basic", username: "", password: "" });
                  else if (t === "api_key")
                    setAuth({ type: "api_key", key: "X-API-Key", value: "", add_to: "header" });
                  else
                    setAuth({ type: "o_auth2", access_token: "{{jwt_token}}", token_type: "Bearer" });
                }}
                className="h-8 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2"
              >
                <option value="none">No Auth</option>
                <option value="bearer">Bearer Token / JWT</option>
                <option value="basic">Basic Auth</option>
                <option value="api_key">API Key</option>
                <option value="o_auth2">OAuth 2.0 (Token)</option>
              </select>
            </div>

            {auth.type === "bearer" && (
              <div className="flex items-center gap-3">
                <label className="w-24 text-[var(--text-secondary)]">Token</label>
                <VariableInput
                  value={auth.token}
                  onChange={(token) => setAuth({ type: "bearer", token })}
                  collectionIndex={collectionSettingsIdx}
                  placeholder="{{jwt_token}}"
                  className="h-8 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  inputClassName="px-2"
                />
              </div>
            )}

            {auth.type === "basic" && (
              <div className="grid grid-cols-2 gap-2">
                <VariableInput
                  value={auth.username}
                  onChange={(username) =>
                    setAuth({ ...auth, username } as AuthConfig)
                  }
                  placeholder="Username"
                  className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  inputClassName="px-2"
                />
                <VariableInput
                  type="password"
                  value={auth.password}
                  onChange={(password) =>
                    setAuth({ ...auth, password } as AuthConfig)
                  }
                  placeholder="Password"
                  className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  inputClassName="px-2"
                />
              </div>
            )}

            {auth.type === "api_key" && (
              <div className="grid grid-cols-3 gap-2">
                <VariableInput
                  value={auth.key}
                  onChange={(key) => setAuth({ ...auth, key } as AuthConfig)}
                  placeholder="X-API-Key"
                  className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  inputClassName="px-2"
                />
                <VariableInput
                  value={auth.value}
                  onChange={(value) => setAuth({ ...auth, value } as AuthConfig)}
                  placeholder="{{api_key}}"
                  className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  inputClassName="px-2"
                />
                <select
                  value={auth.add_to}
                  onChange={(e) =>
                    setAuth({
                      ...auth,
                      add_to: e.target.value as "header" | "query",
                    } as AuthConfig)
                  }
                  className="h-8 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2"
                >
                  <option value="header">Header</option>
                  <option value="query">Query</option>
                </select>
              </div>
            )}
          </div>

          {/* Collection Variables */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text-primary)]">
                Collection Variables
              </span>
              <button
                type="button"
                onClick={() =>
                  setVariables([
                    ...variables,
                    { id: crypto.randomUUID(), key: "", value: "", type: "string", disabled: false },
                  ])
                }
                className="flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
              >
                <Plus className="h-3 w-3" /> Add Variable
              </button>
            </div>
            {variables.length === 0 ? (
              <p className="text-[var(--text-muted)]">No collection variables yet.</p>
            ) : (
              <div className="space-y-1.5">
                {variables.map((v, i) => (
                  <div key={i} className="grid grid-cols-[24px_1fr_1fr_28px] items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={!v.disabled}
                      onChange={(e) => {
                        const next = [...variables];
                        next[i] = { ...v, disabled: !e.target.checked };
                        setVariables(next);
                      }}
                    />
                    <input
                      value={v.key}
                      onChange={(e) => {
                        const next = [...variables];
                        next[i] = { ...v, key: e.target.value };
                        setVariables(next);
                      }}
                      placeholder="key"
                      className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2 font-mono-code"
                    />
                    <input
                      value={v.value}
                      onChange={(e) => {
                        const next = [...variables];
                        next[i] = { ...v, value: e.target.value };
                        setVariables(next);
                      }}
                      placeholder="value"
                      className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2 font-mono-code"
                    />
                    <button
                      onClick={() => setVariables(variables.filter((_, idx) => idx !== i))}
                      className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] px-4 py-2.5 text-xs">
          <button
            onClick={() => setCollectionSettingsIdx(null)}
            className="rounded px-3 py-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="rounded bg-[var(--accent)] px-4 py-1.5 font-semibold text-white hover:bg-[var(--accent-hover)]"
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
