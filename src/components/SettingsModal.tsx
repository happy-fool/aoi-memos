import React from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Keyboard,
  Loader2,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  X,
} from "lucide-react";
import type {
  AppSettings,
  MemoVisibility,
  RuntimeModeInfo,
  ThemeMode,
  UpdateInfoState,
} from "../types/memos";
import { invoke } from "@tauri-apps/api/core";
import { FolderOpen } from "lucide-react";
import { GITHUB_RELEASES_URL, GITHUB_REPO } from "../services/updater";
import { isTauriRuntime } from "../services/localStore";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onChangeSettings: (patch: Partial<AppSettings>) => void;
  updateState: UpdateInfoState;
  runtimeMode: RuntimeModeInfo;
  onCheckUpdate: () => void;
  onInstallUpdate: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  onChangeSettings,
  updateState,
  runtimeMode,
  onCheckUpdate,
  onInstallUpdate,
}) => {
  if (!open) return null;

  const openExternal = (url: string) => {
    if (isTauriRuntime()) void openUrl(url);
    else window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-zinc-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              偏好设置与自动更新
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              自定义 Windows 桌面行为与 GitHub Releases 自动更新
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Auto-Update Section */}
          <section className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
                  GitHub 自动更新
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300">
                    v{updateState.currentVersion}
                  </span>
                  {runtimeMode.isPortable && (
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      便携版 Portable
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  更新源：github.com/{GITHUB_REPO}
                </div>
              </div>

              <button
                type="button"
                disabled={updateState.status === "checking" || updateState.status === "downloading"}
                onClick={onCheckUpdate}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:border-emerald-500 transition disabled:opacity-50"
              >
                {updateState.status === "checking" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-500" />
                )}
                检查更新
              </button>
            </div>

            {updateState.status === "up-to-date" && (
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                当前已是最新版本 (v{updateState.currentVersion})
              </div>
            )}

            {updateState.status === "available" && (
              <div className="rounded-xl bg-white dark:bg-zinc-900 border border-emerald-200 dark:border-emerald-800/70 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    发现新版本 v{updateState.latestVersion}
                  </span>
                  <button
                    type="button"
                    onClick={() => openExternal(updateState.releaseUrl || GITHUB_RELEASES_URL)}
                    className="text-[11px] text-slate-500 hover:text-emerald-600 flex items-center gap-0.5"
                  >
                    发布说明 <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
                {updateState.releaseNotes && (
                  <p className="text-xs text-slate-600 dark:text-zinc-300 whitespace-pre-line max-h-24 overflow-y-auto">
                    {updateState.releaseNotes}
                  </p>
                )}
                <div className="flex items-center gap-2">
                  {updateState.canAutoInstall ? (
                    <button
                      type="button"
                      onClick={onInstallUpdate}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white transition"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {runtimeMode.isPortable ? "一键更新便携版并重启" : "立即下载并重启更新"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openExternal(updateState.releaseUrl || GITHUB_RELEASES_URL)}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      前往 GitHub Releases 下载
                    </button>
                  )}
                </div>
              </div>
            )}

            {updateState.status === "downloading" && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-600 dark:text-zinc-300">
                  <span>正在下载并校验更新签名...</span>
                  <span>{updateState.progress ?? 0}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-200"
                    style={{ width: `${updateState.progress ?? 10}%` }}
                  />
                </div>
              </div>
            )}

            {updateState.status === "error" && (
              <div className="text-xs text-rose-600 dark:text-rose-400">
                {updateState.error || "检查更新失败"}
              </div>
            )}

            <label className="flex items-center justify-between pt-1 cursor-pointer">
              <span className="text-xs text-slate-600 dark:text-zinc-300">启动时自动静默检查更新</span>
              <input
                type="checkbox"
                checked={settings.autoCheckUpdate}
                onChange={(e) => onChangeSettings({ autoCheckUpdate: e.target.checked })}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>
          </section>

          {/* Appearance */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
              外观与排版
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: "system", label: "跟随系统", icon: Monitor, swatch: "linear-gradient(135deg,#f8fafc 50%,#18181b 50%)" },
                  { value: "light", label: "浅色模式", icon: Sun, swatch: "#f8fafc" },
                  { value: "dark", label: "深色模式", icon: Moon, swatch: "#18181b" },
                  { value: "paper", label: "Paper 暖纸", icon: Sun, swatch: "#f5f0e6" },
                  { value: "gruvbox", label: "Gruvbox 深", icon: Moon, swatch: "#282828" },
                  { value: "gruvbox-light", label: "Gruvbox 浅", icon: Sun, swatch: "#fbf1c7" },
                ] as Array<{
                  value: ThemeMode;
                  label: string;
                  icon: React.FC<{ className?: string }>;
                  swatch: string;
                }>
              ).map((item) => {
                const active = settings.theme === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => onChangeSettings({ theme: item.value })}
                    className={`flex items-center justify-center gap-2 py-2 px-2 rounded-xl border text-xs font-medium transition ${
                      active
                        ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                        : "border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800/60"
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-slate-300 dark:border-zinc-600 shrink-0"
                      style={{ background: item.swatch }}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-700 dark:text-zinc-300">默认笔记可见性</span>
              <select
                value={settings.defaultVisibility}
                onChange={(e) =>
                  onChangeSettings({ defaultVisibility: e.target.value as MemoVisibility })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              >
                <option value="PRIVATE">仅自己可见 (Private)</option>
                <option value="PROTECTED">登录成员可见 (Protected)</option>
                <option value="PUBLIC">公开可见 (Public)</option>
              </select>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-700 dark:text-zinc-300">正文字体大小</span>
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-800 p-0.5 rounded-lg">
                {(
                  [
                    { id: "sm", label: "紧凑" },
                    { id: "base", label: "标准" },
                    { id: "lg", label: "舒适" },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onChangeSettings({ fontSize: s.id })}
                    className={`px-2.5 py-1 rounded-md text-xs transition ${
                      settings.fontSize === s.id
                        ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow-xs font-medium"
                        : "text-slate-500 dark:text-zinc-400"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Windows Native Behavior */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
              Windows 桌面体验
            </h3>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                    点击窗口关闭按钮 (×) 时
                  </div>
                  <div className="text-[11px] text-slate-400 dark:text-zinc-500">
                    {settings.closeToTray
                      ? "隐藏到系统托盘，保持后台驻留并支持快捷键呼出"
                      : "直接结束程序并移除托盘图标，不留后台进程"}
                  </div>
                </div>
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-800 p-0.5 rounded-xl shrink-0">
                  <button
                    type="button"
                    onClick={() => onChangeSettings({ closeToTray: true })}
                    className={`px-2.5 py-1 rounded-lg text-xs transition ${
                      settings.closeToTray
                        ? "bg-white dark:bg-zinc-700 text-emerald-700 dark:text-emerald-300 shadow-xs font-medium"
                        : "text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200"
                    }`}
                  >
                    保留托盘
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeSettings({ closeToTray: false })}
                    className={`px-2.5 py-1 rounded-lg text-xs transition ${
                      !settings.closeToTray
                        ? "bg-white dark:bg-zinc-700 text-emerald-700 dark:text-emerald-300 shadow-xs font-medium"
                        : "text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200"
                    }`}
                  >
                    彻底关闭
                  </button>
                </div>
              </div>
            </div>

            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                  随 Windows 开机自启动
                </div>
                <div className="text-[11px] text-slate-400 dark:text-zinc-500">
                  登录后自动静默驻留到系统托盘
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.launchAtStartup}
                onChange={(e) => onChangeSettings({ launchAtStartup: e.target.checked })}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200">
                <RefreshCw className="w-3.5 h-3.5 text-emerald-500" />
                后台自动同步频率
              </div>
              <select
                value={settings.syncIntervalSecs}
                onChange={(e) => onChangeSettings({ syncIntervalSecs: Number(e.target.value) })}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              >
                <option value={15}>每 15 秒（准实时）</option>
                <option value={30}>每 30 秒（推荐）</option>
                <option value={60}>每 1 分钟</option>
                <option value={300}>每 5 分钟</option>
                <option value={0}>仅手动同步</option>
              </select>
            </div>

            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                  切回窗口时立即自动同步
                </div>
                <div className="text-[11px] text-slate-400 dark:text-zinc-500">
                  在手机或网页端发完笔记，切回桌面端即可立刻看到更新
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.syncOnFocus}
                onChange={(e) => onChangeSettings({ syncOnFocus: e.target.checked })}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200">
                <Keyboard className="w-3.5 h-3.5 text-emerald-500" />
                全局快速呼出热键
              </div>
              <select
                value={settings.globalShortcut}
                onChange={(e) => onChangeSettings({ globalShortcut: e.target.value })}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
              >
                <option value="Alt+Shift+M">Alt + Shift + M</option>
                <option value="Ctrl+Alt+M">Ctrl + Alt + M</option>
                <option value="Ctrl+Shift+M">Ctrl + Shift + M</option>
                <option value="">禁用全局热键</option>
              </select>
            </div>
            {runtimeMode.dataDir && (
              <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-200/70 dark:border-zinc-800">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                    {runtimeMode.isPortable ? "便携数据目录（与程序同目录）" : "本地数据目录"}
                  </div>
                  <div className="text-[11px] text-slate-400 dark:text-zinc-500 truncate">
                    {runtimeMode.dataDir}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (isTauriRuntime()) void invoke("open_data_dir");
                  }}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-emerald-500" />
                  打开目录
                </button>
              </div>
            )}
          </section>
        </div>

        <div className="px-5 py-3 border-t border-slate-200/80 dark:border-zinc-800 flex items-center justify-between bg-slate-50/70 dark:bg-zinc-950/40">
          <button
            type="button"
            onClick={() => openExternal(`https://github.com/${GITHUB_REPO}`)}
            className="text-xs text-slate-500 hover:text-emerald-600 flex items-center gap-1"
          >
            GitHub 仓库 <ExternalLink className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 transition"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
