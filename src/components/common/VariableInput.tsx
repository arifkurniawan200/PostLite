import { useMemo, useRef, useState } from "react";
import { Check, Copy, Plus, X } from "lucide-react";
import { useAppStore } from "@/stores/appStore";

interface VariableInputProps {
  value: string;
  onChange: (val: string) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  collectionIndex?: number;
  type?: "text" | "password";
}

interface TokenPart {
  text: string;
  isVar: boolean;
  varName?: string;
}

function splitVariables(text: string): TokenPart[] {
  const parts: TokenPart[] = [];
  const regex = /\{\{\s*(\$?[a-zA-Z0-9_.\-]+)\s*\}\}/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push({ text: text.slice(lastIdx, match.index), isVar: false });
    }
    parts.push({ text: match[0], isVar: true, varName: match[1] });
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) {
    parts.push({ text: text.slice(lastIdx), isVar: false });
  }
  return parts;
}

export function VariableInput({
  value,
  onChange,
  onPaste,
  placeholder,
  className = "",
  inputClassName = "",
  collectionIndex,
  type = "text",
}: VariableInputProps) {
  const {
    environments,
    activeEnvironmentId,
    globals,
    collections,
    tabs,
    activeTabId,
    getResolvedVariableMap,
    setVariableInActiveEnv,
    showToast,
  } = useAppStore();

  const resolvedMap = useMemo(
    () => getResolvedVariableMap(collectionIndex),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      environments,
      activeEnvironmentId,
      globals,
      collections,
      tabs,
      activeTabId,
      collectionIndex,
      getResolvedVariableMap,
    ]
  );

  const inputRef = useRef<HTMLInputElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const [showPopover, setShowPopover] = useState(false);
  const [autocompleteFilter, setAutocompleteFilter] = useState<string | null>(null);
  const [selectedAutoIdx, setSelectedAutoIdx] = useState(0);
  const [quickEditKey, setQuickEditKey] = useState<string | null>(null);
  const [quickEditVal, setQuickEditVal] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const parts = useMemo(() => splitVariables(value), [value]);
  const usedVars = useMemo(() => {
    const unique = new Set<string>();
    for (const p of parts) {
      if (p.isVar && p.varName) unique.add(p.varName);
    }
    return Array.from(unique);
  }, [parts]);

  const autocompleteItems = useMemo(() => {
    if (autocompleteFilter === null) return [];
    const q = autocompleteFilter.toLowerCase();
    return Object.values(resolvedMap).filter(
      (item) => !q || item.key.toLowerCase().includes(q)
    );
  }, [autocompleteFilter, resolvedMap]);

  const syncScroll = () => {
    if (inputRef.current && backdropRef.current) {
      backdropRef.current.scrollLeft = inputRef.current.scrollLeft;
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = e.target.value;
    onChange(nextVal);
    const cursor = e.target.selectionStart ?? nextVal.length;
    const beforeCursor = nextVal.slice(0, cursor);
    const match = beforeCursor.match(/\{\{(\$?[a-zA-Z0-9_.\-]*)$/);
    if (match) {
      setAutocompleteFilter(match[1]);
      setSelectedAutoIdx(0);
    } else {
      setAutocompleteFilter(null);
    }
  };

  const insertAutocompleteVar = (varKey: string) => {
    const el = inputRef.current;
    const cursor = el?.selectionStart ?? value.length;
    const before = value.slice(0, cursor);
    const after = value.slice(cursor);
    const replacedBefore = before.replace(/\{\{\$?[a-zA-Z0-9_.\-]*$/, `{{${varKey}}}`);
    const next = `${replacedBefore}${after}`;
    onChange(next);
    setAutocompleteFilter(null);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        const pos = replacedBefore.length;
        el.setSelectionRange(pos, pos);
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (autocompleteFilter !== null && autocompleteItems.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedAutoIdx((i) => (i + 1) % autocompleteItems.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedAutoIdx(
          (i) => (i - 1 + autocompleteItems.length) % autocompleteItems.length
        );
      } else if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        insertAutocompleteVar(autocompleteItems[selectedAutoIdx].key);
      } else if (e.key === "Escape") {
        setAutocompleteFilter(null);
      }
    }
  };

  const openPopover = () => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (usedVars.length > 0) setShowPopover(true);
  };

  const scheduleClosePopover = () => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!quickEditKey) setShowPopover(false);
    }, 180);
  };

  if (type === "password") {
    return (
      <input
        type="password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`font-mono-code text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] ${className} ${inputClassName}`}
      />
    );
  }

  return (
    <div
      className={`relative flex items-center ${className}`}
      onMouseEnter={openPopover}
      onMouseLeave={scheduleClosePopover}
    >
      {/* Highlight Backdrop */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre font-mono-code text-xs ${inputClassName}`}
      >
        {value ? (
          parts.map((part, idx) => {
            if (!part.isVar) {
              return (
                <span key={idx} className="text-[var(--text-primary)]">
                  {part.text}
                </span>
              );
            }
            const info = part.varName ? resolvedMap[part.varName] : undefined;
            return (
              <span
                key={idx}
                className={
                  info
                    ? "rounded-[3px] bg-cyan-500/20 font-semibold text-cyan-400"
                    : "rounded-[3px] bg-rose-500/20 font-semibold text-rose-400"
                }
              >
                {part.text}
              </span>
            );
          })
        ) : (
          <span className="text-[var(--text-muted)]">{placeholder}</span>
        )}
      </div>

      {/* Actual Input */}
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        onScroll={syncScroll}
        onPaste={onPaste}
        onBlur={() => setTimeout(() => setAutocompleteFilter(null), 150)}
        spellCheck={false}
        className={`relative z-10 w-full bg-transparent font-mono-code text-xs text-transparent caret-[var(--text-primary)] outline-none selection:bg-[var(--accent)]/30 ${inputClassName}`}
      />

      {/* Variable Hover / Quick-Edit Popover */}
      {showPopover && usedVars.length > 0 && autocompleteFilter === null && (
        <div
          onMouseEnter={openPopover}
          onMouseLeave={scheduleClosePopover}
          className="absolute left-0 top-full z-50 mt-1.5 w-[420px] max-w-[90vw] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-base)]/95 p-3 text-xs shadow-2xl backdrop-blur-xl"
        >
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <span>Variables in this field</span>
            <button
              onClick={() => {
                setQuickEditKey(null);
                setShowPopover(false);
              }}
              className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <div className="space-y-2">
            {usedVars.map((varName) => {
              const info = resolvedMap[varName];
              const isEditing = quickEditKey === varName;
              return (
                <div
                  key={varName}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-mono-code font-semibold ${
                        info ? "text-cyan-400" : "text-rose-400"
                      }`}
                    >
                      {`{{${varName}}}`}
                    </span>
                    {info ? (
                      <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                        {info.scope === "dynamic"
                          ? "Dynamic"
                          : info.scope === "environment"
                          ? `Env: ${info.sourceName}`
                          : info.scope === "collection"
                          ? `Col: ${info.sourceName}`
                          : "Global"}
                      </span>
                    ) : (
                      <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-400">
                        Unresolved
                      </span>
                    )}
                  </div>

                  {isEditing ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await setVariableInActiveEnv(varName, quickEditVal);
                        setQuickEditKey(null);
                      }}
                      className="mt-1.5 flex items-center gap-1.5"
                    >
                      <input
                        autoFocus
                        value={quickEditVal}
                        onChange={(e) => setQuickEditVal(e.target.value)}
                        placeholder="Enter value..."
                        className="h-7 flex-1 rounded border border-[var(--accent)] bg-[var(--bg-surface)] px-2 font-mono-code text-[11px] outline-none"
                      />
                      <button
                        type="submit"
                        className="h-7 rounded bg-[var(--accent)] px-2.5 text-[11px] font-semibold text-white"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuickEditKey(null)}
                        className="h-7 rounded px-2 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : info ? (
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="truncate font-mono-code text-[11px] text-[var(--text-secondary)]">
                        {info.isSecret
                          ? info.value.length > 10
                            ? `${info.value.slice(0, 6)}...${info.value.slice(-4)}`
                            : "***SECRET***"
                          : info.value || "(empty)"}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          onClick={async () => {
                            await navigator.clipboard.writeText(info.value);
                            setCopiedKey(varName);
                            showToast(`Copied ${varName} value`);
                            setTimeout(() => setCopiedKey(null), 1500);
                          }}
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                          title="Copy resolved value"
                        >
                          {copiedKey === varName ? (
                            <Check className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                        <button
                          onClick={() => {
                            setQuickEditKey(varName);
                            setQuickEditVal(info.value);
                          }}
                          className="rounded px-1.5 py-0.5 text-[10px] text-[var(--accent)] hover:bg-[var(--bg-hover)]"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setQuickEditKey(varName);
                        setQuickEditVal("");
                      }}
                      className="mt-1.5 flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
                    >
                      <Plus className="h-3 w-3" /> Set in Active Environment
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* {{ Autocomplete Dropdown */}
      {autocompleteFilter !== null && autocompleteItems.length > 0 && (
        <div className="absolute left-0 top-full z-50 mt-1.5 max-h-56 w-80 overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-base)]/95 p-1 text-xs shadow-2xl backdrop-blur-xl">
          <div className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
            Insert Variable
          </div>
          {autocompleteItems.map((item, idx) => (
            <button
              key={item.key}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertAutocompleteVar(item.key);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left ${
                idx === selectedAutoIdx
                  ? "bg-[var(--accent)]/20 text-[var(--text-primary)]"
                  : "hover:bg-[var(--bg-hover)]"
              }`}
            >
              <span className="font-mono-code font-semibold text-cyan-400">
                {`{{${item.key}}}`}
              </span>
              <span className="truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                {item.isSecret ? "•••" : item.value}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
