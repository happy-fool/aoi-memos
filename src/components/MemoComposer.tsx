import React, { useRef, useState } from "react";
import {
  Bold,
  CheckSquare,
  Code,
  Globe,
  Hash,
  ImagePlus,
  Italic,
  Loader2,
  Lock,
  MapPin,
  Maximize2,
  Paperclip,
  Send,
  Users,
  X,
} from "lucide-react";
import type { MemoAccount, MemoAttachment, MemoLocation, MemoVisibility } from "../types/memos";
import { fileToBase64, uploadRemoteAttachment } from "../services/memosApi";
import { formatError } from "../utils/error";
import { LocationPickerModal } from "./MapView";

interface MemoComposerProps {
  account: MemoAccount;
  value: string;
  onChange: (val: string) => void;
  defaultVisibility: MemoVisibility;
  onSubmit: (
    content: string,
    visibility: MemoVisibility,
    attachments: MemoAttachment[],
    location?: MemoLocation | null
  ) => Promise<void>;
  onOpenFocusComposer: (draft: {
    content: string;
    visibility: MemoVisibility;
    attachments: MemoAttachment[];
    location: MemoLocation | null;
  }) => void;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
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

export const MemoComposer: React.FC<MemoComposerProps> = ({
  account,
  value,
  onChange,
  defaultVisibility,
  onSubmit,
  onOpenFocusComposer,
  textareaRef: externalRef,
}) => {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = externalRef || internalRef;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [visibility, setVisibility] = useState<MemoVisibility>(defaultVisibility);
  const [attachments, setAttachments] = useState<MemoAttachment[]>([]);
  const [location, setLocation] = useState<MemoLocation | null>(null);
  const [locationOpen, setLocationOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    setVisibility(defaultVisibility);
  }, [defaultVisibility]);

  const insertSnippet = (before: string, after = "", placeholder = "") => {
    const el = textareaRef.current;
    if (!el) {
      onChange(value + before + placeholder + after);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = value.slice(start, end) || placeholder;
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    onChange(next);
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

  const handleSend = async () => {
    const trimmed = value.trim();
    if (!trimmed && attachments.length === 0) return;
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(trimmed || "(附件)", visibility, attachments, location);
      onChange("");
      setAttachments([]);
      setLocation(null);
    } catch (err) {
      setError(formatError(err, "发布失败"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      void handleSend();
    }
  };

  const currentVis = VISIBILITY_OPTIONS.find((v) => v.value === visibility) || VISIBILITY_OPTIONS[0];
  const VisIcon = currentVis.icon;

  return (
    <>
      <div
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
        className={`rounded-2xl border bg-white dark:bg-zinc-900 shadow-sm transition-all ${
          isDragging
            ? "border-emerald-500 ring-2 ring-emerald-500/25"
            : "border-slate-200/90 dark:border-zinc-800 focus-within:border-emerald-500/70 focus-within:ring-2 focus-within:ring-emerald-500/15"
        }`}
      >
        <div className="p-3.5 pb-2">
          <textarea
            ref={textareaRef}
            rows={3}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder="此刻有什么想法？支持 Markdown、#标签、粘贴截图，Ctrl + Enter 发布..."
            className="w-full resize-none bg-transparent text-sm leading-relaxed text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none max-h-64 min-h-[78px]"
          />

          {/* Selected Location Pill */}
          {location && (
            <div className="mt-1.5">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[11px]">
                <MapPin className="w-3 h-3" />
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
              </span>
            </div>
          )}

          {/* Attachment previews */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-2 pt-2 border-t border-slate-100 dark:border-zinc-800/80">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="group relative flex items-center gap-2 px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-zinc-800 text-xs text-slate-700 dark:text-zinc-300 max-w-[200px]"
                >
                  {att.mimeType.startsWith("image/") && (att.dataUrl || att.remoteUrl) ? (
                    <img
                      src={att.dataUrl || att.remoteUrl}
                      alt={att.filename}
                      className="w-8 h-8 rounded-lg object-cover shrink-0"
                    />
                  ) : (
                    <Paperclip className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                  )}
                  <span className="truncate">{att.filename}</span>
                  <button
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
            <div className="mt-2 px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}
        </div>

        {/* Bottom Toolbar */}
        <div className="px-3 py-2 border-t border-slate-100 dark:border-zinc-800/80 flex items-center justify-between gap-2 flex-wrap">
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
              title="上传图片或附件"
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
              title="添加地理位置"
              className={`p-1.5 rounded-lg transition ${
                location
                  ? "text-emerald-600 bg-emerald-500/12"
                  : "text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800"
              }`}
            >
              <MapPin className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenFocusComposer({
                  content: value,
                  visibility,
                  attachments,
                  location,
                })
              }
              title="聚焦写作（展开全屏编辑与预览）"
              className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
            >
              <Maximize2 className="w-4 h-4" />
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
              title="切换可见性"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200/80 dark:hover:bg-zinc-700 transition"
            >
              <VisIcon className="w-3.5 h-3.5" />
              <span>{currentVis.label}</span>
            </button>

            <button
              type="button"
              disabled={submitting || uploading || (!value.trim() && attachments.length === 0)}
              onClick={() => void handleSend()}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 active:scale-[0.98] text-white shadow-sm transition disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>发布</span>
            </button>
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
