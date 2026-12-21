import React, { useEffect, useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Archive,
  ArchiveRestore,
  Check,
  Copy,
  Edit3,
  Globe,
  Lock,
  Paperclip,
  Pin,
  PinOff,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { Memo, MemoAccount, MemoAttachment } from "../types/memos";
import { formatFullDateTime, formatRelativeTime } from "../utils/date";
import { renderMemoMarkdown, toggleCheckboxAtIndex } from "../utils/markdown";
import { resolveProtectedAsset } from "../services/memosApi";
import { isTauriRuntime } from "../services/localStore";

interface MemoCardProps {
  memo: Memo;
  account: MemoAccount;
  fontSize: "sm" | "base" | "lg";
  onTagClick: (tag: string) => void;
  onUpdate: (
    memo: Memo,
    patch: Partial<Pick<Memo, "content" | "visibility" | "pinned" | "state">>
  ) => Promise<void>;
  onDelete: (memo: Memo) => Promise<void>;
  onPreviewImage: (src: string, title: string) => void;
}

const AttachmentItem: React.FC<{
  attachment: MemoAttachment;
  account: MemoAccount;
  onPreview: (src: string, title: string) => void;
}> = ({ attachment, account, onPreview }) => {
  const isImage = attachment.mimeType.startsWith("image/");
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(
    attachment.dataUrl || attachment.remoteUrl || null
  );

  useEffect(() => {
    let active = true;
    if (isImage && !attachment.dataUrl && account.type === "remote") {
      resolveProtectedAsset(account, attachment).then((url) => {
        if (active && url) setResolvedSrc(url);
      });
    }
    return () => {
      active = false;
    };
  }, [attachment, account, isImage]);

  if (isImage && resolvedSrc) {
    return (
      <button
        type="button"
        onClick={() => onPreview(resolvedSrc, attachment.filename)}
        className="group relative overflow-hidden rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-800/70 max-w-[220px] max-h-[180px]"
      >
        <img
          src={resolvedSrc}
          alt={attachment.filename}
          loading="lazy"
          className="w-full h-full object-cover max-h-[180px] group-hover:scale-[1.03] transition-transform duration-200"
        />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        const target = attachment.remoteUrl || attachment.externalLink;
        if (target) {
          if (isTauriRuntime()) void openUrl(target);
          else window.open(target, "_blank", "noopener,noreferrer");
        }
      }}
      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700 transition"
    >
      <Paperclip className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
      <span className="truncate max-w-[180px]">{attachment.filename}</span>
    </button>
  );
};

export const MemoCard: React.FC<MemoCardProps> = ({
  memo,
  account,
  fontSize,
  onTagClick,
  onUpdate,
  onDelete,
  onPreviewImage,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(memo.content);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const html = useMemo(() => renderMemoMarkdown(memo.content), [memo.content]);

  const textSizeClass =
    fontSize === "sm" ? "text-[13px]" : fontSize === "lg" ? "text-[15.5px]" : "text-[14px]";

  const handleMarkdownClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;

    // Interactive task checkbox
    if (target instanceof HTMLInputElement && target.classList.contains("memo-task-checkbox")) {
      const idx = Number(target.dataset.taskIndex);
      if (!Number.isNaN(idx)) {
        const nextContent = toggleCheckboxAtIndex(memo.content, idx);
        if (nextContent !== memo.content) {
          void onUpdate(memo, { content: nextContent });
        }
      }
      return;
    }

    // Clickable #tag pill
    const tagEl = target.closest<HTMLElement>("[data-tag]");
    if (tagEl?.dataset.tag) {
      e.preventDefault();
      onTagClick(tagEl.dataset.tag);
      return;
    }

    // External link
    const linkEl = target.closest<HTMLAnchorElement>("a[data-external-link]");
    if (linkEl?.href) {
      e.preventDefault();
      if (isTauriRuntime()) {
        void openUrl(linkEl.href);
      } else {
        window.open(linkEl.href, "_blank", "noopener,noreferrer");
      }
    }
  };

  const handleSaveEdit = async () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onUpdate(memo, { content: trimmed });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(memo.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const VisibilityBadge =
    memo.visibility === "PUBLIC"
      ? { icon: Globe, label: "公开" }
      : memo.visibility === "PROTECTED"
      ? { icon: Users, label: "成员" }
      : { icon: Lock, label: "私密" };
  const VisIcon = VisibilityBadge.icon;

  return (
    <article
      className={`group rounded-2xl border bg-white dark:bg-zinc-900/95 p-4 transition-all hover:shadow-sm ${
        memo.pinned
          ? "border-emerald-300/80 dark:border-emerald-800/70"
          : "border-slate-200/80 dark:border-zinc-800/90"
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-zinc-500">
          <span title={formatFullDateTime(memo.createdAt)} className="font-medium">
            {formatRelativeTime(memo.createdAt)}
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800/80 text-[11px]">
            <VisIcon className="w-3 h-3" />
            {VisibilityBadge.label}
          </span>
          {memo.pinned && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 text-[11px] font-medium">
              <Pin className="w-3 h-3" />
              置顶
            </span>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
          <button
            onClick={() => void onUpdate(memo, { pinned: !memo.pinned })}
            title={memo.pinned ? "取消置顶" : "置顶"}
            className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
          >
            {memo.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={() => {
              setDraft(memo.content);
              setEditing((v) => !v);
            }}
            title="编辑"
            className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void handleCopy()}
            title="复制 Markdown"
            className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            onClick={() =>
              void onUpdate(memo, { state: memo.state === "ARCHIVED" ? "NORMAL" : "ARCHIVED" })
            }
            title={memo.state === "ARCHIVED" ? "从归档恢复" : "归档"}
            className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
          >
            {memo.state === "ARCHIVED" ? (
              <ArchiveRestore className="w-3.5 h-3.5" />
            ) : (
              <Archive className="w-3.5 h-3.5" />
            )}
          </button>

          {confirmDelete ? (
            <div className="flex items-center gap-1 ml-1 bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.5 rounded-lg">
              <button
                onClick={() => void onDelete(memo)}
                className="text-[11px] font-medium text-rose-600 dark:text-rose-300 hover:underline px-1"
              >
                确认删除
              </button>
              <button
                onClick={() => setConfirmDelete(false)}
                className="p-0.5 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmDelete(true)}
              title="删除"
              className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Body or Inline Editor */}
      {editing ? (
        <div className="space-y-2.5">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                void handleSaveEdit();
              } else if (e.key === "Escape") {
                setEditing(false);
              }
            }}
            rows={Math.min(12, Math.max(4, draft.split("\n").length + 1))}
            autoFocus
            className="w-full rounded-xl border border-emerald-400/70 bg-slate-50 dark:bg-zinc-950 p-3 text-sm leading-relaxed text-slate-800 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              onClick={() => setEditing(false)}
              className="px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
            >
              取消 (Esc)
            </button>
            <button
              disabled={saving || !draft.trim()}
              onClick={() => void handleSaveEdit()}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white transition disabled:opacity-50"
            >
              {saving ? "保存中..." : "保存修改 (Ctrl+Enter)"}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div
            onClick={handleMarkdownClick}
            className={`memo-markdown ${textSizeClass} text-slate-800 dark:text-zinc-200`}
            dangerouslySetInnerHTML={{ __html: html }}
          />

          {memo.attachments.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {memo.attachments.map((att) => (
                <AttachmentItem
                  key={att.id}
                  attachment={att}
                  account={account}
                  onPreview={onPreviewImage}
                />
              ))}
            </div>
          )}
        </>
      )}
    </article>
  );
};
