import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bold,
  CheckSquare,
  Code,
  Columns2,
  Eye,
  Globe,
  Hash,
  ImagePlus,
  Italic,
  Loader2,
  Lock,
  MapPin,
  Paperclip,
  PenLine,
  Save,
  Send,
  Users,
  X,
} from "lucide-react";
import type {
  Memo,
  MemoAccount,
  MemoAttachment,
  MemoLocation,
  MemoVisibility,
} from "../types/memos";
import { fileToBase64, uploadRemoteAttachment } from "../services/memosApi";
import { formatError } from "../utils/error";
import { renderMemoMarkdown } from "../utils/markdown";
import { LocationPickerModal } from "./MapView";

interface FocusEditorModalProps {
  open: boolean;
  mode: "create" | "edit";
  account: MemoAccount;
  memo?: Memo | null;
  initialContent?: string;
  initialVisibility: MemoVisibility;
  initialAttachments?: MemoAttachment[];
  initialLocation?: MemoLocation | null;
  onClose: () => void;
  onSave: (payload: {
    content: string;
    visibility: MemoVisibility;
    attachments: MemoAttachment[];
    location: MemoLocation | null;
  }) => Promise<void>;
}

const VISIBILITY_OPTIONS: Array<{
  value: MemoVisibility;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { value: "PRIVATE", label: "仅自己", icon: Lock },
  { value: "PROTECTED", label: "成员可见", icon: Users },
  { value: "PUBLIC", label: "公开", icon: Globe },
];

export const FocusEditorModal: React.FC<FocusEditorModalProps> = ({
  open,
  mode,
  account,
  memo,
  initialContent = "",
  initialVisibility,
  initialAttachments = [],
  initialLocation = null,
  onClose,
  onSave,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [content, setContent] = useState(initialContent);
  const [visibility, setVisibility] = useState<MemoVisibility>(initialVisibility);
  const [attachments, setAttachments] = useState<MemoAttachment[]>(initialAttachments);
  const [location, setLocation] = useState<MemoLocation | null>(initialLocation);
  const [viewMode, setViewMode] = useState<"edit" | "split" | "preview">("edit");

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setContent(mode === "edit" && memo ? memo.content : initialContent);
    setVisibility(mode === "edit" && memo ? memo.visibility : initialVisibility);
    setAttachments(mode === "edit" && memo ? [...memo.attachments] : [...initialAttachments]);
    setLocation(mode === "edit" && memo ? memo.location || null : initialLocation);
    setError(null);
    setViewMode("edit");
    setTimeout(() => textareaRef.current?.focus(), 60);
  }, [open, mode, memo?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !locationOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, locationOpen, onClose]);

  const previewHtml = useMemo(() => renderMemoMarkdown(content), [content]);

  if (!open) return null;

  const insertSnippet = (before: string, after = "", placeholder = "") => {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => prev + before + placeholder + after);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end) || placeholder;
    const next = content.slice(0, start) + before + selected + after + content.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + before.length;
      el.setSelectionRange(cursorStart, cursorStart + selected.length);
    });
  };

  const handleFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setError(null);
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
      setAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setError(formatError(err, "上传附件失败"));
    } finally {
      setUploading(false);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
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
      await handleFiles(files);
    }
  };

  const handleSubmit = async () => {
    const trimmed = content.trim();
    if (!trimmed && attachments.length === 0) return;
    setError(null);
    setSaving(true);
    try {
      await onSave({
        content: trimmed || "(附件)",
        visibility,
        attachments,
        location,
      });
      onClose();
    } catch (err) {
      setError(formatError(err, "保存失败"));
    } finally {
      setSaving(false);
    }
  };

  const currentVis = VISIBILITY_OPTIONS.find((v) => v.value === visibility) || VISIBILITY_OPTIONS[0];
  const VisIcon = currentVis.icon;

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 sm:p-6"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) {
              void handleFiles(e.dataTransfer.files);
            }
          }}
          className={`w-full max-w-4xl h-[82vh] rounded-2xl border bg-white dark:bg-zinc-900 shadow-2xl flex flex-col overflow-hidden transition ${
            isDragging
              ? "border-emerald-500 ring-2 ring-emerald-500/30"
              : "border-slate-200 dark:border-zinc-800"
          }`}
        >
          {/* Header */}
          <div className="px-5 py-3 border-b border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-semibold text-slate-800 dark:text-zinc-100">
                {mode === "edit" ? "聚焦编辑笔记" : "聚焦写作模式"}
              </span>
              <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                {content.length} 字 · Ctrl+Enter 保存 · Esc 退出
              </span>
            </div>

            <div className="flex items-center gap-2">
              {/* View mode toggle */}
              <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-zinc-800 p-0.5 rounded-lg">
                {(
                  [
                    { id: "edit", label: "编辑", icon: PenLine },
                    { id: "split", label: "分栏", icon: Columns2 },
                    { id: "preview", label: "预览", icon: Eye },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setViewMode(m.id)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs transition ${
                        viewMode === m.id
                          ? "bg-white dark:bg-zinc-700 text-emerald-700 dark:text-emerald-300 font-medium shadow-xs"
                          : "text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {m.label}
                    </button>
                  );
                })}
              </div>

              <button
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Main Writing + Preview Canvas */}
          <div className="flex-1 min-h-0 flex divide-x divide-slate-200/80 dark:divide-zinc-800">
            {viewMode !== "preview" && (
              <div className="flex-1 min-w-0 flex flex-col p-5 overflow-y-auto">
                <textarea
                  ref={textareaRef}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  onPaste={handlePaste}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      void handleSubmit();
                    }
                  }}
                  placeholder="沉浸式 Markdown 写作... 支持粘贴截图、拖拽文件、#标签、待办清单"
                  className="w-full flex-1 resize-none bg-transparent text-[15px] leading-7 text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none"
                />
              </div>
            )}

            {viewMode !== "edit" && (
              <div className="flex-1 min-w-0 p-5 overflow-y-auto bg-slate-50/50 dark:bg-zinc-950/35">
                {content.trim() ? (
                  <div
                    className="memo-markdown text-[15px] text-slate-800 dark:text-zinc-200"
                    dangerouslySetInnerHTML={{ __html: previewHtml }}
                  />
                ) : (
                  <div className="text-xs text-slate-400 dark:text-zinc-500 italic">
                    Markdown 预览区（开始输入内容即可实时渲染）
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Location & Attachments Bar */}
          {(attachments.length > 0 || location || error) && (
            <div className="px-5 py-2.5 border-t border-slate-100 dark:border-zinc-800/80 space-y-2 bg-slate-50/60 dark:bg-zinc-950/30 shrink-0">
              {location && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-xs">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <button
                    type="button"
                    onClick={() => setLocationOpen(true)}
                    className="hover:underline"
                  >
                    {location.placeholder ||
                      `${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocation(null)}
                    className="hover:text-rose-500"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 px-2 py-1.5 rounded-xl bg-white dark:bg-zinc-800 border border-slate-200/80 dark:border-zinc-700 text-xs text-slate-700 dark:text-zinc-200 max-w-[220px]"
                    >
                      {att.mimeType.startsWith("image/") && (att.dataUrl || att.remoteUrl) ? (
                        <img
                          src={att.dataUrl || att.remoteUrl}
                          alt={att.filename}
                          className="w-7 h-7 rounded-md object-cover shrink-0"
                        />
                      ) : (
                        <Paperclip className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      )}
                      <span className="truncate">{att.filename}</span>
                      <button
                        type="button"
                        onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                        className="p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-400 hover:text-rose-500"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {error && (
                <div className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-600 dark:text-rose-300">
                  {error}
                </div>
              )}
            </div>
          )}

          {/* Footer Toolbar */}
          <div className="px-4 py-2.5 border-t border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 flex-wrap shrink-0">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => insertSnippet("#", " ", "标签")}
                title="插入标签"
                className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
              >
                <Hash className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => insertSnippet("- [ ] ", "")}
                title="待办清单"
                className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
              >
                <CheckSquare className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => insertSnippet("**", "**", "加粗文本")}
                title="加粗"
                className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
              >
                <Bold className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => insertSnippet("*", "*", "斜体文本")}
                title="斜体"
                className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
              >
                <Italic className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => insertSnippet("```\n", "\n```", "code")}
                title="代码块"
                className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
              >
                <Code className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                title="添加图片或附件"
                className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ImagePlus className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setLocationOpen(true)}
                title="添加/修改地理位置"
                className={`p-1.5 rounded-lg transition ${
                  location
                    ? "text-emerald-600 bg-emerald-500/12"
                    : "text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800"
                }`}
              >
                <MapPin className="w-4 h-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleFiles(e.target.files);
                    e.target.value = "";
                  }
                }}
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const idx = VISIBILITY_OPTIONS.findIndex((o) => o.value === visibility);
                  const next = VISIBILITY_OPTIONS[(idx + 1) % VISIBILITY_OPTIONS.length];
                  setVisibility(next.value);
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200/80 dark:hover:bg-zinc-700 transition"
              >
                <VisIcon className="w-3.5 h-3.5" />
                <span>{currentVis.label}</span>
              </button>

              <button
                type="button"
                disabled={saving || uploading || (!content.trim() && attachments.length === 0)}
                onClick={() => void handleSubmit()}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white shadow-sm transition disabled:opacity-45"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : mode === "edit" ? (
                  <Save className="w-3.5 h-3.5" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{mode === "edit" ? "保存修改" : "发布笔记"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <LocationPickerModal
        open={locationOpen}
        initialLocation={location}
        onClose={() => setLocationOpen(false)}
        onConfirm={(loc) => setLocation(loc)}
      />
    </>
  );
};
