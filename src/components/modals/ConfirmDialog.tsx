import { AlertTriangle } from "lucide-react";
import { useAppStore } from "@/stores/appStore";

export function ConfirmDialog() {
  const { confirmDialog, closeConfirmDialog } = useAppStore();
  if (!confirmDialog) return null;

  return (
    <div
      onClick={closeConfirmDialog}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <div className="rounded-full bg-rose-500/15 p-2 text-rose-500">
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {confirmDialog.title}
            </h3>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {confirmDialog.message}
            </p>
          </div>
        </div>

        <div className="mt-4 flex justify-end gap-2 text-xs">
          <button
            onClick={closeConfirmDialog}
            className="rounded border border-[var(--border-subtle)] px-3 py-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            Cancel
          </button>
          <button
            onClick={async () => {
              await confirmDialog.onConfirm();
              closeConfirmDialog();
            }}
            className={`rounded px-3.5 py-1.5 font-semibold text-white ${
              confirmDialog.danger
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-[var(--accent)] hover:bg-[var(--accent-hover)]"
            }`}
          >
            {confirmDialog.confirmLabel ?? "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}
