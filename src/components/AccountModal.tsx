import React, { useState } from "react";
import {
  CheckCircle2,
  Cloud,
  HardDrive,
  Loader2,
  Plus,
  ShieldAlert,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import type { ApiFlavor, MemoAccount } from "../types/memos";
import { normalizeServerUrl, testConnection } from "../services/memosApi";

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  accounts: MemoAccount[];
  activeAccountId: string;
  onSelectAccount: (id: string) => void;
  onSaveAccount: (account: MemoAccount) => void;
  onDeleteAccount: (id: string) => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  onClose,
  accounts,
  activeAccountId,
  onSelectAccount,
  onSaveAccount,
  onDeleteAccount,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [serverUrl, setServerUrl] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [apiFlavor, setApiFlavor] = useState<ApiFlavor>("auto");
  const [allowInsecureTls, setAllowInsecureTls] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  if (!open) return null;

  const resetForm = () => {
    setEditingId(null);
    setLabel("");
    setServerUrl("");
    setAccessToken("");
    setApiFlavor("auto");
    setAllowInsecureTls(false);
    setTestResult(null);
  };

  const loadForEdit = (acc: MemoAccount) => {
    if (acc.type === "local") return;
    setEditingId(acc.id);
    setLabel(acc.label);
    setServerUrl(acc.serverUrl);
    setAccessToken(acc.accessToken);
    setApiFlavor(acc.apiFlavor);
    setAllowInsecureTls(Boolean(acc.allowInsecureTls));
    setTestResult(null);
  };

  const buildDraftAccount = (): MemoAccount => {
    const existing = editingId ? accounts.find((a) => a.id === editingId) : undefined;
    return {
      id: editingId || `remote-${Date.now()}`,
      label: label.trim() || serverUrl.replace(/^https?:\/\//, "").split("/")[0] || "我的 Memos",
      type: "remote",
      serverUrl: normalizeServerUrl(serverUrl),
      accessToken: accessToken.trim(),
      apiFlavor,
      detectedFlavor: existing?.detectedFlavor,
      username: existing?.username,
      userId: existing?.userId,
      allowInsecureTls,
    };
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testConnection(buildDraftAccount());
      setTestResult({ ok: res.ok, message: res.message });
      return res;
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverUrl.trim()) {
      setTestResult({ ok: false, message: "请先填写 Memos 服务器地址" });
      return;
    }

    const draft = buildDraftAccount();
    setTesting(true);
    try {
      const res = await testConnection(draft);
      if (res.ok) {
        draft.detectedFlavor = res.detectedFlavor;
        draft.username = res.username;
        draft.userId = res.userId;
      }
      onSaveAccount(draft);
      onSelectAccount(draft.id);
      resetForm();
      onClose();
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-zinc-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              服务器与工作空间管理
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              支持同时连接多个自托管 Memos 实例，或在本地空间离线记录
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 flex-1 overflow-y-auto">
          {/* Existing accounts list */}
          <div className="md:col-span-2 border-b md:border-b-0 md:border-r border-slate-200/80 dark:border-zinc-800 p-4 space-y-2 bg-slate-50/70 dark:bg-zinc-950/40">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">已有空间</span>
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-0.5"
              >
                <Plus className="w-3.5 h-3.5" />
                新增
              </button>
            </div>

            {accounts.map((acc) => (
              <div
                key={acc.id}
                onClick={() => {
                  onSelectAccount(acc.id);
                  if (acc.type === "remote") loadForEdit(acc);
                }}
                className={`p-2.5 rounded-xl border cursor-pointer transition flex items-start gap-2.5 ${
                  acc.id === activeAccountId
                    ? "border-emerald-500/70 bg-emerald-50/70 dark:bg-emerald-950/30"
                    : "border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-slate-300 dark:hover:border-zinc-700"
                }`}
              >
                <div className="mt-0.5 text-emerald-600 dark:text-emerald-400">
                  {acc.type === "local" ? (
                    <HardDrive className="w-4 h-4" />
                  ) : (
                    <Cloud className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-800 dark:text-zinc-100 truncate">
                    {acc.label}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                    {acc.type === "local" ? "内置本地存储" : acc.serverUrl}
                  </div>
                </div>
                {acc.type === "remote" && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteAccount(acc.id);
                      if (editingId === acc.id) resetForm();
                    }}
                    title="移除服务器"
                    className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Add / Edit Remote Form */}
          <form onSubmit={handleSave} className="md:col-span-3 p-5 space-y-3.5">
            <div className="text-sm font-semibold text-slate-800 dark:text-zinc-100">
              {editingId ? "编辑 Memos 服务器" : "添加 Memos 服务器"}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                显示名称
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="例如：我的家庭 NAS Memos"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                服务器地址 (URL) <span className="text-rose-500">*</span>
              </label>
              <input
                type="url"
                required
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="https://memos.example.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                Personal Access Token (PAT)
              </label>
              <input
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="memos_pat_xxxxxxxx..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono focus:outline-none focus:border-emerald-500"
              />
              <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-1">
                在 Memos 网页端「设置 → 我的账号 → Access Tokens」中创建并粘贴到此处
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                  API 版本适配
                </label>
                <select
                  value={apiFlavor}
                  onChange={(e) => setApiFlavor(e.target.value as ApiFlavor)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:border-emerald-500"
                >
                  <option value="auto">自动检测 (推荐)</option>
                  <option value="v26">Memos v26+ (/api)</option>
                  <option value="v1">Memos v0.22–v0.31 (/api/v1)</option>
                  <option value="legacy">旧版 Memos (/api/v1/memo)</option>
                </select>
              </div>

              <div className="flex items-end pb-1.5">
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowInsecureTls}
                    onChange={(e) => setAllowInsecureTls(e.target.checked)}
                    className="rounded border-slate-300 accent-emerald-500"
                  />
                  允许自签名 HTTPS 证书
                </label>
              </div>
            </div>

            {testResult && (
              <div
                className={`flex items-start gap-2 p-2.5 rounded-xl text-xs ${
                  testResult.ok
                    ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300"
                    : "bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300"
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{testResult.message}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                disabled={testing || !serverUrl.trim()}
                onClick={() => void handleTest()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition disabled:opacity-50"
              >
                {testing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wifi className="w-3.5 h-3.5 text-emerald-500" />
                )}
                测试连接
              </button>

              <button
                type="submit"
                disabled={testing || !serverUrl.trim()}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white shadow-sm transition disabled:opacity-50"
              >
                {editingId ? "保存并切换" : "添加并连接"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
