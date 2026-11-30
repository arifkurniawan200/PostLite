import { useEffect, useMemo, useRef } from "react";
import { Compartment, EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  lineNumbers,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { defaultKeymap } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import { xml } from "@codemirror/lang-xml";
import { oneDark } from "@codemirror/theme-one-dark";

interface CodeEditorProps {
  value: string;
  onChange?: (val: string) => void;
  language?: "json" | "xml" | "text";
  readOnly?: boolean;
  dark?: boolean;
  className?: string;
  resolvedKeys?: Set<string>;
}

const resolvedVarMark = Decoration.mark({
  class: "cm-postlite-var-resolved",
});
const unresolvedVarMark = Decoration.mark({
  class: "cm-postlite-var-unresolved",
});
const commentMark = Decoration.mark({
  class: "cm-postlite-comment",
});

function toggleLineComments(view: EditorView): boolean {
  const { state } = view;
  const sel = state.selection.main;
  const startLine = state.doc.lineAt(sel.from).number;
  const endLine = state.doc.lineAt(sel.to).number;

  const lines = [];
  for (let n = startLine; n <= endLine; n++) {
    lines.push(state.doc.line(n));
  }

  const allCommented = lines.every(
    (l) => l.text.trim() === "" || l.text.trimStart().startsWith("//")
  );

  const changes = lines
    .filter((l) => l.text.trim() !== "" || lines.length === 1)
    .map((l) => {
      if (allCommented) {
        const match = l.text.match(/^(\s*)\/\/\s?/);
        if (match) {
          return {
            from: l.from + match[1].length,
            to: l.from + match[0].length,
            insert: "",
          };
        }
        return { from: l.from, to: l.from, insert: "" };
      } else {
        const indent = l.text.match(/^(\s*)/)?.[1].length ?? 0;
        return {
          from: l.from + indent,
          to: l.from + indent,
          insert: "// ",
        };
      }
    });

  view.dispatch({ changes });
  return true;
}

function buildDecorations(
  view: EditorView,
  resolvedKeys: Set<string> | undefined
): DecorationSet {
  const entries: Array<{ from: number; to: number; deco: Decoration }> = [];
  const text = view.state.doc.toString();

  // 1. Highlight // line comments & /* ... */ block comments outside strings
  let i = 0;
  let inStr = false;
  let esc = false;
  while (i < text.length) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      i += 1;
      continue;
    }
    if (ch === "/" && i + 1 < text.length && text[i + 1] === "/") {
      const start = i;
      i += 2;
      while (i < text.length && text[i] !== "\n") i += 1;
      entries.push({ from: start, to: i, deco: commentMark });
      continue;
    }
    if (ch === "/" && i + 1 < text.length && text[i + 1] === "*") {
      const start = i;
      i += 2;
      while (i + 1 < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        i += 1;
      }
      i = i + 1 < text.length ? i + 2 : text.length;
      entries.push({ from: start, to: i, deco: commentMark });
      continue;
    }
    i += 1;
  }

  // 2. Highlight {{variables}}
  if (resolvedKeys) {
    const re = /\{\{\s*(\$?[a-zA-Z0-9_.\-]+)\s*\}\}/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const from = match.index;
      const to = from + match[0].length;
      const key = match[1];
      entries.push({
        from,
        to,
        deco: resolvedKeys.has(key) ? resolvedVarMark : unresolvedVarMark,
      });
    }
  }

  entries.sort((a, b) => a.from - b.from || a.to - b.to);
  const builder = new RangeSetBuilder<Decoration>();
  let lastEnd = 0;
  for (const e of entries) {
    if (e.from >= lastEnd && e.to > e.from) {
      builder.add(e.from, e.to, e.deco);
      lastEnd = e.to;
    }
  }
  return builder.finish();
}

export function CodeEditor({
  value,
  onChange,
  language = "json",
  readOnly = false,
  dark = true,
  className = "",
  resolvedKeys,
}: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const resolvedKeysRef = useRef<Set<string> | undefined>(resolvedKeys);
  resolvedKeysRef.current = resolvedKeys;

  const varCompartment = useMemo(() => new Compartment(), []);

  const makeVarPlugin = () =>
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = buildDecorations(view, resolvedKeysRef.current);
        }
        update(update: ViewUpdate) {
          if (update.docChanged) {
            this.decorations = buildDecorations(
              update.view,
              resolvedKeysRef.current
            );
          }
        }
      },
      {
        decorations: (v) => v.decorations,
      }
    );

  useEffect(() => {
    if (!containerRef.current) return;

    const extensions = [
      lineNumbers(),
      keymap.of([
        { key: "Mod-/", run: toggleLineComments },
        ...defaultKeymap,
      ]),
      EditorView.lineWrapping,
      EditorState.readOnly.of(readOnly),
      varCompartment.of(makeVarPlugin()),
      EditorView.theme({
        "&": {
          height: "100%",
          fontSize: "12px",
          fontFamily: "var(--font-mono)",
          backgroundColor: "transparent",
        },
        ".cm-scroller": { overflow: "auto" },
        ".cm-gutters": {
          backgroundColor: "transparent",
          borderRight: "1px solid var(--border-subtle)",
          color: "var(--text-muted)",
        },
        ".cm-postlite-var-resolved": {
          backgroundColor: "rgba(34, 211, 238, 0.18)",
          color: "#22d3ee",
          borderRadius: "3px",
          fontWeight: "600",
        },
        ".cm-postlite-var-unresolved": {
          backgroundColor: "rgba(244, 63, 94, 0.18)",
          color: "#fb7185",
          borderRadius: "3px",
          fontWeight: "600",
        },
        ".cm-postlite-comment": {
          color: "#6b7280",
          fontStyle: "italic",
        },
      }),
    ];

    if (language === "json") extensions.push(json());
    else if (language === "xml") extensions.push(xml());
    if (dark) extensions.push(oneDark);

    if (!readOnly) {
      extensions.push(
        EditorView.updateListener.of((update) => {
          if (update.docChanged && onChangeRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        })
      );
    }

    const state = EditorState.create({
      doc: value,
      extensions,
    });

    const view = new EditorView({
      state,
      parent: containerRef.current,
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, readOnly, dark]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: varCompartment.reconfigure(makeVarPlugin()),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedKeys]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  return (
    <div
      ref={containerRef}
      className={`h-full w-full overflow-hidden rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${className}`}
    />
  );
}
