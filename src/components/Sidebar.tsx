import React, { useMemo } from "react";
import {
  Archive,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  Cloud,
  Download,
  Hash,
  HardDrive,
  Inbox,
  MapPin,
  Paperclip,
  Pin,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import type { Memo, MemoAccount, UpdateInfoState } from "../types/memos";
import { buildHeatmapGrid, toDateKey } from "../utils/date";

export type NavFilter =
  | "all"
  | "calendar"
  | "map"
  | "attachments"
  | "pinned"
  | "tasks"
  | "archived";

interface SidebarProps {
  accounts: MemoAccount[];
  activeAccount: MemoAccount;
  onSelectAccount: (id: string) => void;
  onOpenAccounts: () => void;
  onOpenSettings: () => void;
  memos: Memo[];
  allNormalMemos: Memo[];
  navFilter: NavFilter;
  onNavFilterChange: (f: NavFilter) => void;
  selectedTag: string | null;
  onSelectTag: (tag: string | null) => void;
  selectedDate: string | null;
  onSelectDate: (date: string | null) => void;
  onRefresh: () => void;
  isSyncing: boolean;
  lastSyncedAt: number | null;
  syncError: string | null;
  updateState: UpdateInfoState;
  isPortable: boolean;
  onOpenUpdateSettings: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  accounts,
  activeAccount,
  onSelectAccount,
  onOpenAccounts,
  onOpenSettings,
  allNormalMemos,
  navFilter,
  onNavFilterChange,
  selectedTag,
  onSelectTag,
  selectedDate,
  onSelectDate,
  onRefresh,
  isSyncing,
  lastSyncedAt,
  syncError,
  updateState,
  isPortable,
  onOpenUpdateSettings,
}) => {
  const [accountMenuOpen, setAccountMenuOpen] = React.useState(false);

  const stats = useMemo(() => {
    const dayCounts: Record<string, number> = {};
    const tagCounts: Record<string, number> = {};
    let pinnedCount = 0;
    let taskCount = 0;
    let mapCount = 0;
    let attachmentCount = 0;

    for (const m of allNormalMemos) {
      const key = toDateKey(m.createdAt);
      dayCounts[key] = (dayCounts[key] || 0) + 1;
      if (m.pinned) pinnedCount++;
      if (/^[ \t]*(?:[-*+]|\d+\.)[ \t]+\[[ xX]\]/m.test(m.content)) {
        taskCount++;
      }
      if (m.location && (m.location.latitude !== 0 || m.location.longitude !== 0)) {
        mapCount++;
      }
      attachmentCount += m.attachments.length;
      for (const t of m.tags) {
        tagCounts[t] = (tagCounts[t] || 0) + 1;
      }
    }

    const sortedTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

    return {
      total: allNormalMemos.length,
      days: Object.keys(dayCounts).length,
      tagCount: sortedTags.length,
      pinnedCount,
      taskCount,
      mapCount,
      attachmentCount,
      dayCounts,
      sortedTags,
    };
  }, [allNormalMemos]);

  const heatmap = useMemo(() => buildHeatmapGrid(stats.dayCounts, 15), [stats.dayCounts]);

  const heatColor = (level: 0 | 1 | 2 | 3 | 4, isFuture: boolean) => {
    if (isFuture) return "bg-transparent";
    switch (level) {
      case 0:
        return "bg-slate-200/75 dark:bg-zinc-800/90";
      case 1:
        return "bg-emerald-200 dark:bg-emerald-900/80";
      case 2:
        return "bg-emerald-400 dark:bg-emerald-700";
      case 3:
        return "bg-emerald-500 dark:bg-emerald-500";
      case 4:
        return "bg-emerald-600 dark:bg-emerald-400";
    }
  };

  return (
    <aside className="w-[264px] shrink-0 h-full flex flex-col border-r border-slate-200/80 dark:border-zinc-800/80 bg-white/80 dark:bg-zinc-900/60 backdrop-blur-sm select-none">
      {/* Brand + Account Switcher */}
      <div className="p-3.5 border-b border-slate-200/70 dark:border-zinc-800/70 relative">
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={() => setAccountMenuOpen((v) => !v)}
            className="flex-1 min-w-0 flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800/80 transition text-left"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-sm shrink-0">
              {activeAccount.type === "local" ? (
                <HardDrive className="w-4 h-4" />
              ) : (
                <Cloud className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold truncate text-slate-800 dark:text-zinc-100">
                {activeAccount.label}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate flex items-center gap-1.5">
                {activeAccount.type === "remote" && (
                  <span
                    title={
                      syncError
                        ? `同步异常: ${syncError}`
                        : isSyncing
                        ? "正在同步..."
                        : lastSyncedAt
                        ? `上次同步: ${new Date(lastSyncedAt).toLocaleTimeString()}`
                        : "等待同步"
                    }
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      syncError
                        ? "bg-rose-500"
                        : isSyncing
                        ? "bg-amber-400 animate-pulse"
                        : "bg-emerald-500"
                    }`}
                  />
                )}
                <span className="truncate">
                  {activeAccount.type === "local"
                    ? "本地离线空间"
                    : activeAccount.username || activeAccount.serverUrl.replace(/^https?:\/\//, "")}
                </span>
              </div>
            </div>
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          </button>

          {activeAccount.type === "remote" && (
            <button
              onClick={onRefresh}
              disabled={isSyncing}
              title="同步服务器笔记"
              className="p-2 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? "animate-spin text-emerald-500" : ""}`} />
            </button>
          )}
        </div>

        {/* Account dropdown */}
        {accountMenuOpen && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setAccountMenuOpen(false)} />
            <div className="absolute left-3.5 right-3.5 top-full mt-1.5 z-30 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-xl py-1.5">
              <div className="px-3 py-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                切换工作空间
              </div>
              {accounts.map((acc) => (
                <button
                  key={acc.id}
                  onClick={() => {
                    onSelectAccount(acc.id);
                    setAccountMenuOpen(false);
                  }}
                  className={`w-full px-3 py-2 flex items-center gap-2.5 text-left text-sm transition ${
                    acc.id === activeAccount.id
                      ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-medium"
                      : "text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800"
                  }`}
                >
                  {acc.type === "local" ? (
                    <HardDrive className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  )}
                  <span className="truncate flex-1">{acc.label}</span>
                  {acc.id === activeAccount.id && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  )}
                </button>
              ))}
              <div className="my-1 border-t border-slate-100 dark:border-zinc-800" />
              <button
                onClick={() => {
                  setAccountMenuOpen(false);
                  onOpenAccounts();
                }}
                className="w-full px-3 py-2 flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/40 font-medium transition"
              >
                <Plus className="w-4 h-4" />
                连接 / 管理 Memos 服务器
              </button>
            </div>
          </>
        )}
      </div>

      {/* Scrollable Middle */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
        {/* Quick Stats */}
        <div className="grid grid-cols-3 gap-1.5 bg-slate-100/75 dark:bg-zinc-800/50 rounded-xl p-2.5 text-center">
          <div>
            <div className="text-base font-bold text-slate-800 dark:text-zinc-100 leading-tight">
              {stats.total}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">笔记</div>
          </div>
          <div>
            <div className="text-base font-bold text-slate-800 dark:text-zinc-100 leading-tight">
              {stats.tagCount}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">标签</div>
          </div>
          <div>
            <div className="text-base font-bold text-slate-800 dark:text-zinc-100 leading-tight">
              {stats.days}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">活跃天</div>
          </div>
        </div>

        {/* Activity Heatmap */}
        <div>
          <div className="flex items-center justify-between mb-1.5 px-0.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
              近期记录热力图
            </span>
            {selectedDate && (
              <button
                onClick={() => onSelectDate(null)}
                className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-0.5"
              >
                {selectedDate}
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="p-2 rounded-xl bg-slate-100/60 dark:bg-zinc-800/40 flex justify-between gap-[3px]">
            {heatmap.map((col, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-[3px]">
                {col.map((cell) => (
                  <button
                    key={cell.dateKey}
                    disabled={cell.isFuture}
                    onClick={() =>
                      onSelectDate(selectedDate === cell.dateKey ? null : cell.dateKey)
                    }
                    title={
                      cell.isFuture
                        ? ""
                        : `${cell.dateKey}: ${cell.count} 条记录`
                    }
                    className={`w-[11px] h-[11px] rounded-[2.5px] transition-transform ${heatColor(
                      cell.level,
                      cell.isFuture
                    )} ${
                      !cell.isFuture ? "hover:scale-125 cursor-pointer" : "cursor-default"
                    } ${
                      selectedDate === cell.dateKey
                        ? "ring-2 ring-emerald-500 ring-offset-1 dark:ring-offset-zinc-900"
                        : cell.isToday
                        ? "ring-1 ring-slate-400 dark:ring-zinc-400"
                        : ""
                    }`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* Navigation Views & Filters */}
        <nav className="space-y-0.5">
          {[
            { id: "all" as const, label: "全部笔记", icon: Inbox, count: stats.total },
            { id: "calendar" as const, label: "日历视图", icon: CalendarDays, count: undefined },
            { id: "map" as const, label: "地图足迹", icon: MapPin, count: stats.mapCount },
            { id: "attachments" as const, label: "附件库", icon: Paperclip, count: stats.attachmentCount },
            { id: "pinned" as const, label: "已置顶", icon: Pin, count: stats.pinnedCount },
            { id: "tasks" as const, label: "包含待办", icon: CheckSquare, count: stats.taskCount },
            { id: "archived" as const, label: "归档箱", icon: Archive, count: undefined },
          ].map((item) => {
            const Icon = item.icon;
            const active = navFilter === item.id && !selectedTag && !selectedDate;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onNavFilterChange(item.id);
                  onSelectTag(null);
                  onSelectDate(null);
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm transition ${
                  active
                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-medium"
                    : "text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800/70"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 text-left">{item.label}</span>
                {item.count !== undefined && item.count > 0 && (
                  <span className="text-xs px-1.5 py-0.5 rounded-full bg-slate-200/70 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Tag Cloud */}
        <div>
          <div className="flex items-center justify-between px-1 mb-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1">
              <Hash className="w-3 h-3" />
              标签 ({stats.tagCount})
            </span>
            {selectedTag && (
              <button
                onClick={() => onSelectTag(null)}
                className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                清除
              </button>
            )}
          </div>
          {stats.sortedTags.length === 0 ? (
            <div className="text-xs text-slate-400 dark:text-zinc-500 px-2 py-2">
              在笔记中输入 <code className="px-1 bg-slate-100 dark:bg-zinc-800 rounded">#标签</code>{" "}
              即可自动归类
            </div>
          ) : (
            <div className="space-y-0.5 max-h-56 overflow-y-auto pr-0.5">
              {stats.sortedTags.map(([tag, count]) => {
                const isSelected = selectedTag === tag;
                return (
                  <button
                    key={tag}
                    onClick={() => {
                      if (navFilter === "archived") onNavFilterChange("all");
                      onSelectTag(isSelected ? null : tag);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition ${
                      isSelected
                        ? "bg-emerald-500 text-white font-medium"
                        : "text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800/70"
                    }`}
                  >
                    <span className="truncate">#{tag}</span>
                    <span
                      className={`ml-2 shrink-0 ${
                        isSelected ? "text-emerald-100" : "text-slate-400 dark:text-zinc-500"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="p-3 border-t border-slate-200/70 dark:border-zinc-800/70 space-y-1.5">
        {updateState.status === "available" && (
          <button
            onClick={onOpenUpdateSettings}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium bg-emerald-500 text-white hover:bg-emerald-600 shadow-sm transition"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">发现新版本 v{updateState.latestVersion}</span>
          </button>
        )}

        <div className="flex items-center gap-1.5">
          <button
            onClick={onOpenAccounts}
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-300 bg-slate-100/80 dark:bg-zinc-800/70 hover:bg-slate-200/80 dark:hover:bg-zinc-800 transition"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
            服务器
          </button>
          <button
            onClick={onOpenSettings}
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-300 bg-slate-100/80 dark:bg-zinc-800/70 hover:bg-slate-200/80 dark:hover:bg-zinc-800 transition"
          >
            <Settings className="w-3.5 h-3.5" />
            设置与更新
          </button>
        </div>
        <div className="text-[10px] text-center text-slate-400 dark:text-zinc-500 pt-0.5">
          Aoi Memos v{updateState.currentVersion}
          {isPortable ? " · Portable" : ""}
        </div>
      </div>
    </aside>
  );
};
