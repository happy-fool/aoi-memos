import React, { useEffect, useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { Memo, MemoAccount, MemoAttachment } from "../types/memos";
import {
  deleteRemoteAttachment,
  listRemoteAttachments,
  resolveProtectedAsset,
} from "../services/memosApi";
import { isTauriRuntime } from "../services/localStore";
import { formatError } from "../utils/error";
import { formatRelativeTime } from "../utils/date";

interface AttachmentsViewProps {
  account: MemoAccount;
  memos: Memo[];
  onPreviewImage: (src: string, title: string) => void;
  onFocusMemo: (memo: Memo) => void;
  onRemoveLocalAttachment: (memo: Memo, attachmentId: string) => Promise<void>;
  onToast: (msg: string) => void;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const ResolvedImageCard: React.FC<{
  attachment: MemoAttachment;
  account: MemoAccount;
  parentMemo?: Memo;
  onPreview: (src: string, title: string) => void;
  onFocusMemo: (memo: Memo) => void;
  onDelete: () => Promise<void>;
  onCopyUrl: () => void;
}> = ({ attachment, account, parentMemo, onPreview, onFocusMemo, onDelete, onCopyUrl }) => {
  const [src, setSrc] = useState<string | null>(attachment.dataUrl || attachment.remoteUrl || null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let active = true;
    if (!attachment.dataUrl && account.type === "remote") {
      resolveProtectedAsset(account, attachment).then((u) => {
        if (active && u) setSrc(u);
      });
    }
    return () => {
      active = false;
    };
  }, [attachment, account]);

  return (
    <div className="group relative rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden flex flex-col">
      <button
        type="button"
        onClick={() => src && onPreview(src, attachment.filename)}
        className="aspect-[4/3] w-full bg-slate-100 dark:bg-zinc-800/70 overflow-hidden flex items-center justify-center"
      >
        {src ? (
          <img
            src={src}
            alt={attachment.filename}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
          />
        ) : (
          <ImageIcon className="w-8 h-8 text-slate-300 dark:text-zinc-600" />
        )}
      </button>

      <div className="p-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-slate-700 dark:text-zinc-200 truncate">
            {attachment.filename}
          </div>
          <div className="text-[10px] text-slate-400 dark:text-zinc-500 flex items-center gap-1.5 mt-0.5">
            {attachment.size ? <span>{formatFileSize(attachment.size)}</span> : null}
            {attachment.createdAt ? <span>{formatRelativeTime(attachment.createdAt)}</span> : null}
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {parentMemo && (
            <button
              type="button"
              onClick={() => onFocusMemo(parentMemo)}
              title="查看所在笔记"
              className="p-1 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          {attachment.remoteUrl && (
            <button
              type="button"
              onClick={onCopyUrl}
              title="复制链接"
              className="p-1 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          )}
          {confirming ? (
            <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-950/50 px-1.5 py-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setConfirming(false);
                  void onDelete();
                }}
                className="text-[10px] font-medium text-rose-600 dark:text-rose-300"
              >
                删
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="text-slate-400"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              title="删除附件"
              className="p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const AttachmentsView: React.FC<AttachmentsViewProps> = ({
  account,
  memos,
  onPreviewImage,
  onFocusMemo,
  onRemoveLocalAttachment,
  onToast,
}) => {
  const [remoteAttachments, setRemoteAttachments] = useState<MemoAttachment[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterType, setFilterType] = useState<"all" | "images" | "files">("all");
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchAttachments = async () => {
    if (account.type !== "remote") {
      setRemoteAttachments([]);
      return;
    }
    setLoading(true);
    try {
      const list = await listRemoteAttachments(account);
      setRemoteAttachments(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAttachments();
  }, [account.id]);

  // Merge server attachments with memo-embedded attachments
  const { allAttachments, memoLookup } = useMemo(() => {
    const map = new Map<string, MemoAttachment>();
    const parentByAtt = new Map<string, Memo>();
    const memoById = new Map<string, Memo>();

    for (const m of memos) {
      memoById.set(m.id, m);
      if (m.resourceName) memoById.set(m.resourceName, m);
      for (const att of m.attachments) {
        const key = att.name || att.id;
        map.set(key, { ...att, createdAt: att.createdAt || m.createdAt, memoId: m.id });
        parentByAtt.set(key, m);
      }
    }

    for (const att of remoteAttachments) {
      const key = att.name || att.id;
      if (!map.has(key)) {
        map.set(key, att);
      }
      if (att.memoId && memoById.has(att.memoId) && !parentByAtt.has(key)) {
        parentByAtt.set(key, memoById.get(att.memoId)!);
      }
    }

    const sorted = Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return { allAttachments: sorted, memoLookup: parentByAtt };
  }, [memos, remoteAttachments]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allAttachments.filter((a) => {
      const isImg = a.mimeType.startsWith("image/");
      if (filterType === "images" && !isImg) return false;
      if (filterType === "files" && isImg) return false;
      if (q && !a.filename.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allAttachments, filterType, query]);

  const images = filtered.filter((a) => a.mimeType.startsWith("image/"));
  const files = filtered.filter((a) => !a.mimeType.startsWith("image/"));

  const handleDelete = async (att: MemoAttachment) => {
    const key = att.name || att.id;
    const parent = memoLookup.get(key);
    try {
      if (account.type === "local") {
        if (parent) {
          await onRemoveLocalAttachment(parent, att.id);
        }
      } else {
        await deleteRemoteAttachment(account, att);
        setRemoteAttachments((prev) => prev.filter((x) => (x.name || x.id) !== key));
        if (parent) {
          await onRemoveLocalAttachment(parent, att.id);
        }
      }
      onToast("附件已删除");
    } catch (err) {
      onToast(formatError(err, "删除附件失败"));
    }
  };

  const handleCopy = async (att: MemoAttachment) => {
    const url = att.remoteUrl || att.externalLink || "";
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopiedId(att.id);
    onToast("已复制附件链接");
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-10">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-0.5 rounded-xl">
          {(
            [
              { id: "all", label: `全部 (${allAttachments.length})` },
              {
                id: "images",
                label: `图片 (${allAttachments.filter((a) => a.mimeType.startsWith("image/")).length})`,
              },
              {
                id: "files",
                label: `文件 (${allAttachments.filter((a) => !a.mimeType.startsWith("image/")).length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterType(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs transition ${
                filterType === tab.id
                  ? "bg-white dark:bg-zinc-800 text-emerald-700 dark:text-emerald-300 font-medium shadow-xs"
                  : "text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="筛选文件名..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs focus:outline-none focus:border-emerald-500 w-44"
            />
          </div>
          {account.type === "remote" && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchAttachments()}
              className="p-1.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-500 hover:text-emerald-600 transition"
              title="刷新附件列表"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-emerald-500" : ""}`} />
            </button>
          )}
        </div>
      </div>

      {loading && allAttachments.length === 0 ? (
        <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2">
          <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
          <span className="text-xs">正在加载附件库...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 flex flex-col items-center justify-center text-slate-400 dark:text-zinc-500 gap-2 text-center">
          <Paperclip className="w-8 h-8 opacity-40 text-emerald-500" />
          <div className="text-sm font-medium text-slate-600 dark:text-zinc-300">暂无附件</div>
          <div className="text-xs">在新建或编辑笔记时上传图片与文件，即可在此统一管理</div>
        </div>
      ) : (
        <div className="space-y-6">
          {images.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-emerald-500" />
                图片 ({images.length})
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {images.map((att) => {
                  const key = att.name || att.id;
                  return (
                    <ResolvedImageCard
                      key={key}
                      attachment={att}
                      account={account}
                      parentMemo={memoLookup.get(key)}
                      onPreview={onPreviewImage}
                      onFocusMemo={onFocusMemo}
                      onDelete={() => handleDelete(att)}
                      onCopyUrl={() => void handleCopy(att)}
                    />
                  );
                })}
              </div>
            </section>
          )}

          {files.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-emerald-500" />
                其他文件 ({files.length})
              </h3>
              <div className="space-y-2">
                {files.map((att) => {
                  const key = att.name || att.id;
                  const parent = memoLookup.get(key);
                  return (
                    <div
                      key={key}
                      className="rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-800 dark:text-zinc-100 truncate">
                            {att.filename}
                          </div>
                          <div className="text-[11px] text-slate-400 dark:text-zinc-500 flex items-center gap-2">
                            <span>{att.mimeType}</span>
                            {att.size ? <span>{formatFileSize(att.size)}</span> : null}
                            {att.createdAt ? <span>{formatRelativeTime(att.createdAt)}</span> : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {parent && (
                          <button
                            type="button"
                            onClick={() => onFocusMemo(parent)}
                            title="查看所在笔记"
                            className="px-2 py-1 rounded-lg text-xs text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
                          >
                            所在笔记
                          </button>
                        )}
                        {att.remoteUrl && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleCopy(att)}
                              title="复制链接"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
                            >
                              {copiedId === att.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (isTauriRuntime()) void openUrl(att.remoteUrl!);
                                else window.open(att.remoteUrl!, "_blank", "noopener,noreferrer");
                              }}
                              title="打开文件"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete(att)}
                          title="删除附件"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
