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

function buildVarDecorations(
  view: EditorView,
  resolvedKeys: Set<string> | undefined
): DecorationSet {
  if (!resolvedKeys) return Decoration.none;
  const builder = new RangeSetBuilder<Decoration>();
  const text = view.state.doc.toString();
  const re = /\{\{\s*(\$?[a-zA-Z0-9_.\-]+)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const from = match.index;
    const to = from + match[0].length;
    const key = match[1];
    builder.add(
      from,
      to,
      resolvedKeys.has(key) ? resolvedVarMark : unresolvedVarMark
    );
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
          this.decorations = buildVarDecorations(view, resolvedKeysRef.current);
        }
        update(update: ViewUpdate) {
          if (update.docChanged) {
            this.decorations = buildVarDecorations(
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
      keymap.of(defaultKeymap),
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
