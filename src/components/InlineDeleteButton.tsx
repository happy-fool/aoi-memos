import React, { useEffect, useRef, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";

interface InlineDeleteButtonProps {
  onConfirm: () => Promise<void> | void;
  title?: string;
  confirmText?: string;
  compact?: boolean;
  timeoutMs?: number;
}

/**
 * Sleek two-click inline delete button:
 * - Click 1: smoothly morphs into a solid rose confirmation pill with a subtle countdown bar.
 * - Click 2 (same spot): executes deletion with loading spinner.
 * - Auto-resets after `timeoutMs` (default 3s), on blur/outside click, or on Esc — no cluttered cancel [X] needed.
 */
export const InlineDeleteButton: React.FC<InlineDeleteButtonProps> = ({
  onConfirm,
  title = "删除",
  confirmText = "确认删除",
  compact = false,
  timeoutMs = 3200,
}) => {
  const [armed, setArmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const disarm = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setArmed(false);
  };

  useEffect(() => {
    if (!armed) return;

    timerRef.current = window.setTimeout(() => {
      setArmed(false);
      timerRef.current = null;
    }, timeoutMs);

    const onDocPointerDown = (e: PointerEvent) => {
      if (btnRef.current && !btnRef.current.contains(e.target as Node)) {
        disarm();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") disarm();
    };

    document.addEventListener("pointerdown", onDocPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      document.removeEventListener("pointerdown", onDocPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [armed, timeoutMs]);

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (deleting) return;

    if (!armed) {
      setArmed(true);
      return;
    }

    disarm();
    setDeleting(true);
    try {
      await onConfirm();
    } finally {
      setDeleting(false);
    }
  };

  if (deleting) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-lg bg-rose-500/15 text-rose-500 ${
          compact ? "p-1" : "p-1.5"
        }`}
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      </span>
    );
  }

  return (
    <button
      ref={btnRef}
      type="button"
      onClick={(e) => void handleClick(e)}
      title={armed ? "再次点击立即删除（3秒后自动取消）" : title}
      className={`relative overflow-hidden inline-flex items-center justify-center rounded-lg transition-all duration-200 ease-out cursor-pointer select-none ${
        armed
          ? `inline-delete-armed bg-rose-500 hover:bg-rose-600 active:scale-95 text-white shadow-sm shadow-rose-500/25 ${
              compact ? "px-2 py-1 gap-1 text-[11px]" : "px-2.5 py-1 gap-1.5 text-[11px]"
            } font-medium`
          : `${
              compact ? "p-1" : "p-1.5"
            } text-slate-400 dark:text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10`
      }`}
    >
      <Trash2 className="w-3.5 h-3.5 shrink-0" />
      {armed && <span className="whitespace-nowrap leading-none">{confirmText}</span>}
      {armed && (
        <span
          className="inline-delete-countdown absolute left-0 bottom-0 h-[2px] bg-white/65 pointer-events-none"
          style={{ animationDuration: `${timeoutMs}ms` }}
        />
      )}
    </button>
  );
};
