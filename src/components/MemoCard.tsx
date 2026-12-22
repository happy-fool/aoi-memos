import React, { useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Archive,
  ArchiveRestore,
  Check,
  Copy,
  Edit3,
  Globe,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Maximize2,
  Paperclip,
  Pin,
  PinOff,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { Memo, MemoAccount, MemoAttachment, MemoLocation } from "../types/memos";
import { formatFullDateTime, formatRelativeTime } from "../utils/date";
import { renderMemoMarkdown, toggleCheckboxAtIndex } from "../utils/markdown";
import {
  fileToBase64,
  resolveProtectedAsset,
  uploadRemoteAttachment,
} from "../services/memosApi";
import { isTauriRuntime } from "../services/localStore";
import { formatError } from "../utils/error";
import { LocationPickerModal } from "./MapView";

interface MemoCardProps {
  memo: Memo;
  account: MemoAccount;
  fontSize: "sm" | "base" | "lg";
  onTagClick: (tag: string) => void;
  onUpdate: (
    memo: Memo,
    patch: Partial<Pick<Memo, "content" | "visibility" | "pinned" | "state" | "attachments" | "location">>
  ) => Promise<void>;
  onDelete: (memo: Memo) => Promise<void>;
  onPreviewImage: (src: string, title: string) => void;
  onFocusMemo: (memo: Memo) => void;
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
  onFocusMemo,
}) => {
  const editFileInputRef = useRef<HTMLInputElement | null>(null);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(memo.content);
  const [editAttachments, setEditAttachments] = useState<MemoAttachment[]>(memo.attachments);
  const [editLocation, setEditLocation] = useState<MemoLocation | null>(memo.location || null);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const html = useMemo(() => renderMemoMarkdown(memo.content), [memo.content]);

  const textSizeClass =
    fontSize === "sm" ? "text-[13px]" : fontSize === "lg" ? "text-[15.5px]" : "text-[14px]";

  const startInlineEdit = () => {
    setDraft(memo.content);
    setEditAttachments([...memo.attachments]);
    setEditLocation(memo.location || null);
    setActionError(null);
    setEditing(true);
  };

  const handleEditFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setActionError(null);
    setUploading(true);
    try {
      const uploaded: MemoAttachment[] = [];
      for (const file of arr) {
        if (account.type === "local") {
          const { dataUrl } = await fileToBase64(file);
          uploaded.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            filename: file.name,
            mimeType: file.type || "application/octet-stream",
            size: file.size,
            dataUrl,
            createdAt: Date.now(),
          });
        } else {
          const att = await uploadRemoteAttachment(account, file);
          uploaded.push(att);
        }
      }
      setEditAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setActionError(formatError(err, "上传附件失败"));
    } finally {
      setUploading(false);
    }
  };

  const handleEditPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      await handleEditFiles(files);
    }
  };

  const handleMarkdownClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;

    if (target instanceof HTMLInputElement && target.classList.contains("memo-task-checkbox")) {
      const idx = Number(target.dataset.taskIndex);
      if (!Number.isNaN(idx)) {
        const nextContent = toggleCheckboxAtIndex(memo.content, idx);
        if (nextContent !== memo.content) {
          onUpdate(memo, { content: nextContent }).catch((err) => {
            setActionError(formatError(err, "同步待办状态失败"));
          });
        }
      }
      return;
    }

    const tagEl = target.closest<HTMLElement>("[data-tag]");
    if (tagEl?.dataset.tag) {
      e.preventDefault();
      onTagClick(tagEl.dataset.tag);
      return;
    }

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
    if (!trimmed && editAttachments.length === 0) return;
    setSaving(true);
    setActionError(null);
    try {
      const attachmentsChanged =
        editAttachments.length !== memo.attachments.length ||
        editAttachments.some((a, i) => a.id !== memo.attachments[i]?.id);
      const locationChanged =
        JSON.stringify(editLocation || null) !== JSON.stringify(memo.location || null);

      const patch: Partial<
        Pick<Memo, "content" | "visibility" | "pinned" | "state" | "attachments" | "location">
      > = {
        content: trimmed || "(附件)",
      };
      if (attachmentsChanged) patch.attachments = editAttachments;
      if (locationChanged) patch.location = editLocation;

      await onUpdate(memo, patch);
      setEditing(false);
    } catch (err) {
      setActionError(formatError(err, "保存修改失败"));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setActionError(null);
    try {
      await onDelete(memo);
    } catch (err) {
      setActionError(formatError(err, "删除失败"));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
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
    <>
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
          <div className="flex items-center gap-0.5 opacity-65 group-hover:opacity-100 transition-opacity">
            <button
              onClick={() => onFocusMemo(memo)}
              title="聚焦查看 / 全屏编辑"
              className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() =>
                onUpdate(memo, { pinned: !memo.pinned }).catch((err) =>
                  setActionError(formatError(err, "置顶操作失败"))
                )
              }
              title={memo.pinned ? "取消置顶" : "置顶"}
              className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
            >
              {memo.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={() => (editing ? setEditing(false) : startInlineEdit())}
              title="快速编辑"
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
                onUpdate(memo, {
                  state: memo.state === "ARCHIVED" ? "NORMAL" : "ARCHIVED",
                }).catch((err) =>
                  setActionError(formatError(err, "归档操作失败"))
                )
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
              <div className="flex items-center gap-1 ml-1 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded-lg">
                <button
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                  className="text-[11px] font-medium text-rose-600 dark:text-rose-300 hover:underline px-1 inline-flex items-center gap-1 disabled:opacity-50"
                >
                  {deleting && <Loader2 className="w-3 h-3 animate-spin" />}
                  确认删除
                </button>
                <button
                  disabled={deleting}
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

        {/* Action Error Feedback */}
        {actionError && (
          <div className="mb-2.5 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200/70 dark:border-rose-900/60 text-xs text-rose-600 dark:text-rose-300 flex items-start justify-between gap-2">
            <span className="break-all select-text">{actionError}</span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(actionError)}
                title="复制错误信息"
                className="p-0.5 hover:text-rose-800 dark:hover:text-rose-100"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => setActionError(null)}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Body or Inline Editor */}
        {editing ? (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files?.length) {
                void handleEditFiles(e.dataTransfer.files);
              }
            }}
            className="space-y-2.5"
          >
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onPaste={handleEditPaste}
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

            {/* Edit Location Pill */}
            {editLocation && (
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[11px]">
                <MapPin className="w-3 h-3" />
                <button
                  type="button"
                  onClick={() => setLocationPickerOpen(true)}
                  className="hover:underline"
                >
                  {editLocation.placeholder ||
                    `${editLocation.latitude.toFixed(4)}, ${editLocation.longitude.toFixed(4)}`}
                </button>
                <button
                  type="button"
                  onClick={() => setEditLocation(null)}
                  className="hover:text-rose-500"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Edit Attachments Shelf */}
            {editAttachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {editAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-slate-100 dark:bg-zinc-800 text-xs text-slate-700 dark:text-zinc-200 max-w-[200px]"
                  >
                    {att.mimeType.startsWith("image/") && (att.dataUrl || att.remoteUrl) ? (
                      <img
                        src={att.dataUrl || att.remoteUrl}
                        alt={att.filename}
                        className="w-6 h-6 rounded object-cover shrink-0"
                      />
                    ) : (
                      <Paperclip className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    )}
                    <span className="truncate">{att.filename}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditAttachments((prev) => prev.filter((a) => a.id !== att.id))
                      }
                      className="text-slate-400 hover:text-rose-500"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Edit Footer Controls */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => editFileInputRef.current?.click()}
                  title="添加图片或附件（也支持 Ctrl+V 贴图 / 拖拽）"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 transition disabled:opacity-50"
                >
                  {uploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5 text-emerald-500" />
                  )}
                  添加附件
                </button>
                <button
                  type="button"
                  onClick={() => setLocationPickerOpen(true)}
                  title="编辑地理位置"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 transition"
                >
                  <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                  位置
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    onFocusMemo({
                      ...memo,
                      content: draft,
                      attachments: editAttachments,
                      location: editLocation,
                    });
                  }}
                  title="切换到聚焦模式继续编辑"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 transition"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-emerald-500" />
                  聚焦
                </button>
                <input
                  ref={editFileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      void handleEditFiles(e.target.files);
                      e.target.value = "";
                    }
                  }}
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setEditing(false)}
                  className="px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
                >
                  取消 (Esc)
                </button>
                <button
                  disabled={saving || uploading || (!draft.trim() && editAttachments.length === 0)}
                  onClick={() => void handleSaveEdit()}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white transition disabled:opacity-50"
                >
                  {saving ? "保存中..." : "保存修改 (Ctrl+Enter)"}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div
              onClick={handleMarkdownClick}
              className={`memo-markdown ${textSizeClass} text-slate-800 dark:text-zinc-200`}
              dangerouslySetInnerHTML={{ __html: html }}
            />

            {memo.location && (
              <div className="mt-2.5">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-800 text-[11px] text-slate-500 dark:text-zinc-400">
                  <MapPin className="w-3 h-3 text-emerald-500" />
                  {memo.location.placeholder ||
                    `${memo.location.latitude.toFixed(4)}, ${memo.location.longitude.toFixed(4)}`}
                </span>
              </div>
            )}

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

      <LocationPickerModal
        open={locationPickerOpen}
        initialLocation={editLocation}
        onClose={() => setLocationPickerOpen(false)}
        onConfirm={(loc) => setEditLocation(loc)}
      />
    </>
  );
};
