import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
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
}

export function CodeEditor({
  value,
  onChange,
  language = "json",
  readOnly = false,
  dark = true,
  className = "",
}: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!containerRef.current) return;

    const extensions = [
      lineNumbers(),
      keymap.of(defaultKeymap),
      EditorView.lineWrapping,
      EditorState.readOnly.of(readOnly),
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
  }, [language, readOnly, dark]);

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
