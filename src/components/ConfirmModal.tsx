import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { Loader2, Trash2 } from "lucide-react";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description?: string;
  preview?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description = "此操作无法撤销，确定要继续吗？",
  preview,
  confirmLabel = "确认删除",
  cancelLabel = "取消",
  loading = false,
  onCancel,
  onConfirm,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (loading) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      } else if (e.key === "Enter") {
        e.preventDefault();
        void onConfirm();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, loading, onCancel, onConfirm]);

  if (!open) return null;

  return createPortal(
    <div
      onClick={() => !loading && onCancel()}
      className="confirm-backdrop-in fixed inset-0 z-[80] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="confirm-modal-in w-full max-w-[380px] rounded-2xl border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden"
      >
        <div className="p-5 pb-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-rose-500/12 text-rose-500 flex items-center justify-center shrink-0">
              <Trash2 className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1 pt-0.5">
              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100 leading-snug">
                {title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
                {description}
              </p>
            </div>
          </div>

          {preview && (
            <div className="mt-3.5 px-3 py-2 rounded-xl bg-slate-100/80 dark:bg-zinc-800/70 border border-slate-200/70 dark:border-zinc-700/60 text-xs text-slate-600 dark:text-zinc-300 line-clamp-2 break-all">
              {preview}
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50/80 dark:bg-zinc-950/45 border-t border-slate-200/75 dark:border-zinc-800/80 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="px-3.5 py-1.5 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800 transition disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void onConfirm()}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold bg-rose-500 hover:bg-rose-600 active:scale-[0.98] text-white shadow-sm transition disabled:opacity-60"
          >
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{loading ? "正在删除..." : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
