import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import { disable as disableAutostart, enable as enableAutostart } from "@tauri-apps/plugin-autostart";
import {
  AlertCircle,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type {
  AppSettings,
  Memo,
  MemoAccount,
  MemoAttachment,
  MemoLocation,
  MemoVisibility,
  PersistedStore,
  RuntimeModeInfo,
  UpdateInfoState,
} from "./types/memos";
import {
  createInitialStore,
  isTauriRuntime,
  loadPersistedStore,
  savePersistedStore,
} from "./services/localStore";
import {
  createRemoteMemo,
  deleteRemoteMemo,
  listRemoteMemos,
  updateRemoteMemo,
} from "./services/memosApi";
import {
  checkForAppUpdate,
  downloadAndInstallUpdate,
  getCurrentAppVersion,
  getRuntimeModeInfo,
} from "./services/updater";
import { extractTags } from "./utils/markdown";
import { formatError } from "./utils/error";
import { toDateKey } from "./utils/date";
import { Sidebar, type NavFilter } from "./components/Sidebar";
import { MemoComposer } from "./components/MemoComposer";
import { MemoCard } from "./components/MemoCard";
import { AccountModal } from "./components/AccountModal";
import { SettingsModal } from "./components/SettingsModal";
import { ImageLightbox } from "./components/ImageLightbox";
import { CalendarView } from "./components/CalendarView";
import { MapView } from "./components/MapView";
import { AttachmentsView } from "./components/AttachmentsView";
import { FocusEditorModal } from "./components/FocusEditorModal";

export function App() {
  const [store, setStore] = useState<PersistedStore>(createInitialStore);
  const [hydrated, setHydrated] = useState(false);

  const [remoteMemos, setRemoteMemos] = useState<Memo[]>([]);
  const [remoteArchivedMemos, setRemoteArchivedMemos] = useState<Memo[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const isSyncingRef = useRef(false);
  const lastSyncAttemptRef = useRef(0);

  const [navFilter, setNavFilter] = useState<NavFilter>("all");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [accountsOpen, setAccountsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Focus Editor Modal state (create or edit existing memo)
  const [focusModal, setFocusModal] = useState<{
    open: boolean;
    mode: "create" | "edit";
    memo?: Memo | null;
    initialContent?: string;
    initialVisibility?: MemoVisibility;
    initialAttachments?: MemoAttachment[];
    initialLocation?: MemoLocation | null;
  }>({ open: false, mode: "create" });

  const [updateState, setUpdateState] = useState<UpdateInfoState>({
    status: "idle",
    currentVersion: "0.2.1",
  });
  const [runtimeMode, setRuntimeMode] = useState<RuntimeModeInfo>({
    isPortable: false,
    dataDir: "",
    exeDir: "",
  });
  const [dismissUpdateBanner, setDismissUpdateBanner] = useState(false);

  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3000);
  }, []);

  // Load persisted store once on startup
  useEffect(() => {
    let active = true;
    loadPersistedStore().then((loaded) => {
      if (!active) return;
      setStore(loaded);
      setHydrated(true);
    });
    getCurrentAppVersion().then((v) => {
      if (active) {
        setUpdateState((prev) => ({ ...prev, currentVersion: v }));
      }
    });
    getRuntimeModeInfo().then((mode) => {
      if (active) {
        setRuntimeMode(mode);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist store changes
  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      void savePersistedStore(store);
    }, 200);
    return () => clearTimeout(timer);
  }, [store, hydrated]);

  // Apply Theme (system / light / dark / paper / gruvbox / gruvbox-light)
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const apply = () => {
      const t = store.settings.theme;
      const isDark = t === "dark" || t === "gruvbox" || (t === "system" && media.matches);
      root.classList.toggle("dark", isDark);

      if (t === "paper" || t === "gruvbox" || t === "gruvbox-light") {
        root.setAttribute("data-theme", t);
      } else {
        root.removeAttribute("data-theme");
      }
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [store.settings.theme]);

  // Sync close-to-tray preference to Rust
  useEffect(() => {
    if (!hydrated || !isTauriRuntime()) return;
    void invoke("set_close_to_tray", { enabled: store.settings.closeToTray });
  }, [store.settings.closeToTray, hydrated]);

  // Sync launch-at-startup preference
  useEffect(() => {
    if (!hydrated || !isTauriRuntime()) return;
    const run = async () => {
      try {
        if (store.settings.launchAtStartup) {
          await enableAutostart();
        } else {
          await disableAutostart();
        }
      } catch (err) {
        console.warn("Autostart toggle skipped:", err);
      }
    };
    void run();
  }, [store.settings.launchAtStartup, hydrated]);

  // Register global hotkey to summon window and focus composer
  useEffect(() => {
    if (!hydrated || !isTauriRuntime()) return;
    let cancelled = false;
    const setupShortcut = async () => {
      try {
        await unregisterAll();
        const shortcut = store.settings.globalShortcut.trim();
        if (!shortcut || cancelled) return;
        await register(shortcut, (event) => {
          if (event.state === "Pressed") {
            void invoke("show_main_window");
            setTimeout(() => composerRef.current?.focus(), 80);
          }
        });
      } catch (err) {
        console.warn("Global shortcut registration failed:", err);
      }
    };
    void setupShortcut();
    return () => {
      cancelled = true;
    };
  }, [store.settings.globalShortcut, hydrated]);

  // Check for updates handler
  const handleCheckUpdate = useCallback(
    async (silent = false) => {
      setUpdateState((prev) => ({ ...prev, status: "checking", error: undefined }));
      const result = await checkForAppUpdate();
      setUpdateState(result);
      if (result.status === "available") {
        setDismissUpdateBanner(false);
      } else if (!silent && result.status === "up-to-date") {
        showToast(`当前已是最新版本 v${result.currentVersion}`);
      }
    },
    [showToast]
  );

  const handleInstallUpdate = useCallback(async () => {
    setUpdateState((prev) => ({ ...prev, status: "downloading", progress: 0, error: undefined }));
    try {
      await downloadAndInstallUpdate(({ progress, downloadedBytes, totalBytes }) => {
        setUpdateState((prev) => ({
          ...prev,
          status: "downloading",
          progress,
          downloadedBytes,
          totalBytes,
        }));
      });
      setUpdateState((prev) => ({ ...prev, status: "ready", progress: 100 }));
    } catch (err) {
      setUpdateState((prev) => ({
        ...prev,
        status: "error",
        error: formatError(err, "自动更新下载失败"),
      }));
    }
  }, []);

  // Silent auto-check update on startup
  useEffect(() => {
    if (!hydrated || !store.settings.autoCheckUpdate) return;
    const timer = setTimeout(() => {
      void handleCheckUpdate(true);
    }, 3500);
    return () => clearTimeout(timer);
  }, [hydrated, store.settings.autoCheckUpdate, handleCheckUpdate]);

  // Listen to system tray events & keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    if (!isTauriRuntime()) {
      return () => window.removeEventListener("keydown", onKeyDown);
    }

    const unlistenQuick = listen("aoi:quick-capture", () => {
      setNavFilter("all");
      setTimeout(() => composerRef.current?.focus(), 80);
    });
    const unlistenUpdate = listen("aoi:check-update", () => {
      setSettingsOpen(true);
      void handleCheckUpdate(false);
    });

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      void unlistenQuick.then((fn) => fn());
      void unlistenUpdate.then((fn) => fn());
    };
  }, [handleCheckUpdate]);

  const activeAccount = useMemo(
    () => store.accounts.find((a) => a.id === store.activeAccountId) || store.accounts[0],
    [store.accounts, store.activeAccountId]
  );

  // Sync remote account memos (with local mirror cache & deduplicated in-flight guard)
  const refreshRemote = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!activeAccount || activeAccount.type !== "remote") {
        setSyncError(null);
        return;
      }
      if (isSyncingRef.current) return;
      isSyncingRef.current = true;
      lastSyncAttemptRef.current = Date.now();
      setIsSyncing(true);
      if (!opts?.silent) setSyncError(null);

      try {
        const [normal, archived] = await Promise.all([
          listRemoteMemos(activeAccount, "NORMAL"),
          listRemoteMemos(activeAccount, "ARCHIVED").catch(() => []),
        ]);
        const syncedAt = Date.now();
        setRemoteMemos(normal);
        setRemoteArchivedMemos(archived);
        setSyncError(null);
        setLastSyncedAt(syncedAt);

        // Save lightweight local mirror cache (strip large base64 dataUrl if any)
        const stripDataUrl = (list: Memo[]) =>
          list.map((m) => ({
            ...m,
            attachments: m.attachments.map(({ dataUrl: _omit, ...rest }) => rest),
          }));
        setStore((prev) => ({
          ...prev,
          remoteCache: {
            ...prev.remoteCache,
            [activeAccount.id]: {
              normal: stripDataUrl(normal),
              archived: stripDataUrl(archived),
              syncedAt,
            },
          },
        }));
      } catch (err) {
        setSyncError(formatError(err, "同步 Memos 服务器失败"));
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [activeAccount]
  );

  // Instant cache load on account switch, followed by fresh remote sync
  useEffect(() => {
    if (!hydrated) return;
    if (activeAccount?.type === "remote") {
      const cached = store.remoteCache?.[activeAccount.id];
      if (cached) {
        setRemoteMemos(cached.normal);
        setRemoteArchivedMemos(cached.archived);
        setLastSyncedAt(cached.syncedAt);
      } else {
        setRemoteMemos([]);
        setRemoteArchivedMemos([]);
        setLastSyncedAt(null);
      }
      void refreshRemote({ silent: Boolean(cached) });
    } else {
      setSyncError(null);
      setLastSyncedAt(null);
    }
  }, [activeAccount?.id, hydrated]);

  // Background polling for near-real-time multi-device sync
  useEffect(() => {
    if (!hydrated || activeAccount?.type !== "remote") return;
    const secs = store.settings.syncIntervalSecs;
    if (!secs || secs <= 0) return;

    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void refreshRemote({ silent: true });
      }
    }, secs * 1000);

    return () => clearInterval(timer);
  }, [hydrated, activeAccount?.id, activeAccount?.type, store.settings.syncIntervalSecs, refreshRemote]);

  // Instant sync when returning to window or reconnecting to network
  useEffect(() => {
    if (!hydrated || activeAccount?.type !== "remote" || !store.settings.syncOnFocus) return;

    const triggerFocusSync = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      // Throttle to at most once every 4 seconds
      if (Date.now() - lastSyncAttemptRef.current < 4000) return;
      void refreshRemote({ silent: true });
    };

    window.addEventListener("focus", triggerFocusSync);
    window.addEventListener("online", triggerFocusSync);
    document.addEventListener("visibilitychange", triggerFocusSync);
    return () => {
      window.removeEventListener("focus", triggerFocusSync);
      window.removeEventListener("online", triggerFocusSync);
      document.removeEventListener("visibilitychange", triggerFocusSync);
    };
  }, [hydrated, activeAccount?.id, activeAccount?.type, store.settings.syncOnFocus, refreshRemote]);

  // Active memos based on local vs remote
  const allNormalMemos = useMemo(() => {
    if (activeAccount.type === "local") {
      return store.localMemos.filter((m) => m.state === "NORMAL");
    }
    return remoteMemos;
  }, [activeAccount.type, store.localMemos, remoteMemos]);

  const allArchivedMemos = useMemo(() => {
    if (activeAccount.type === "local") {
      return store.localMemos.filter((m) => m.state === "ARCHIVED");
    }
    return remoteArchivedMemos;
  }, [activeAccount.type, store.localMemos, remoteArchivedMemos]);

  const displayedMemos = useMemo(() => {
    const source = navFilter === "archived" ? allArchivedMemos : allNormalMemos;
    const q = searchQuery.trim().toLowerCase();

    return source
      .filter((m) => {
        if (navFilter === "pinned" && !m.pinned) return false;
        if (navFilter === "tasks" && !/^[ \t]*(?:[-*+]|\d+\.)[ \t]+\[[ xX]\]/m.test(m.content)) {
          return false;
        }
        if (selectedTag && !m.tags.includes(selectedTag)) return false;
        if (selectedDate && toDateKey(m.createdAt) !== selectedDate) return false;
        if (q && !m.content.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt - a.createdAt;
      });
  }, [allNormalMemos, allArchivedMemos, navFilter, selectedTag, selectedDate, searchQuery]);

  // CRUD operations
  const handleCreateMemo = async (
    content: string,
    visibility: MemoVisibility,
    attachments: MemoAttachment[],
    location?: MemoLocation | null
  ) => {
    if (activeAccount.type === "local") {
      const now = Date.now();
      const memo: Memo = {
        id: `local-${now}-${Math.random().toString(36).slice(2, 6)}`,
        content,
        visibility,
        pinned: false,
        state: "NORMAL",
        createdAt: now,
        updatedAt: now,
        tags: extractTags(content),
        attachments,
        location: location || null,
      };
      setStore((prev) => ({
        ...prev,
        localMemos: [memo, ...prev.localMemos],
        draft: "",
      }));
      showToast("已保存到本地空间");
      return;
    }

    const created = await createRemoteMemo(activeAccount, content, visibility, attachments, location);
    setRemoteMemos((prev) => [created, ...prev.filter((m) => m.id !== created.id)]);
    setStore((prev) => ({ ...prev, draft: "" }));
    showToast("已同步发布到 Memos");
  };

  const handleUpdateMemo = async (
    memo: Memo,
    patch: Partial<Pick<Memo, "content" | "visibility" | "pinned" | "state" | "attachments" | "location">>
  ) => {
    if (activeAccount.type === "local") {
      setStore((prev) => ({
        ...prev,
        localMemos: prev.localMemos.map((m) =>
          m.id === memo.id
            ? {
                ...m,
                ...patch,
                tags: patch.content !== undefined ? extractTags(patch.content) : m.tags,
                updatedAt: Date.now(),
              }
            : m
        ),
      }));
      showToast("已更新");
      return;
    }

    try {
      const updated = await updateRemoteMemo(activeAccount, memo, patch);
      if (patch.state === "ARCHIVED") {
        setRemoteMemos((prev) => prev.filter((m) => m.id !== memo.id));
        setRemoteArchivedMemos((prev) => [updated, ...prev.filter((m) => m.id !== memo.id)]);
        showToast("已归档");
      } else if (patch.state === "NORMAL") {
        setRemoteArchivedMemos((prev) => prev.filter((m) => m.id !== memo.id));
        setRemoteMemos((prev) => [updated, ...prev.filter((m) => m.id !== memo.id)]);
        showToast("已恢复到笔记列表");
      } else {
        const replace = (list: Memo[]) => list.map((m) => (m.id === memo.id ? updated : m));
        setRemoteMemos(replace);
        setRemoteArchivedMemos(replace);
        showToast("已同步更新");
      }
    } catch (err) {
      const msg = formatError(err, "同步更新失败");
      showToast(msg);
      throw new Error(msg);
    }
  };

  const handleDeleteMemo = async (memo: Memo) => {
    if (activeAccount.type === "local") {
      setStore((prev) => ({
        ...prev,
        localMemos: prev.localMemos.filter((m) => m.id !== memo.id),
      }));
      showToast("已删除笔记");
      return;
    }

    try {
      await deleteRemoteMemo(activeAccount, memo);
      setRemoteMemos((prev) => prev.filter((m) => m.id !== memo.id));
      setRemoteArchivedMemos((prev) => prev.filter((m) => m.id !== memo.id));
      showToast("已从服务器删除");
    } catch (err) {
      const msg = formatError(err, "删除笔记失败");
      showToast(msg);
      throw new Error(msg);
    }
  };

  const handleRemoveAttachmentFromMemo = async (memo: Memo, attachmentId: string) => {
    const nextAttachments = memo.attachments.filter((a) => a.id !== attachmentId);
    if (activeAccount.type === "local") {
      setStore((prev) => ({
        ...prev,
        localMemos: prev.localMemos.map((m) =>
          m.id === memo.id ? { ...m, attachments: nextAttachments, updatedAt: Date.now() } : m
        ),
      }));
    } else {
      setRemoteMemos((prev) =>
        prev.map((m) => (m.id === memo.id ? { ...m, attachments: nextAttachments } : m))
      );
      setRemoteArchivedMemos((prev) =>
        prev.map((m) => (m.id === memo.id ? { ...m, attachments: nextAttachments } : m))
      );
    }
  };

  const handleSaveAccount = (account: MemoAccount) => {
    setStore((prev) => {
      const exists = prev.accounts.some((a) => a.id === account.id);
      const accounts = exists
        ? prev.accounts.map((a) => (a.id === account.id ? account : a))
        : [...prev.accounts, account];
      return { ...prev, accounts };
    });
    showToast(`已保存服务器「${account.label}」`);
  };

  const handleDeleteAccount = (id: string) => {
    setStore((prev) => {
      const nextAccounts = prev.accounts.filter((a) => a.id !== id);
      const nextActive = prev.activeAccountId === id ? nextAccounts[0].id : prev.activeAccountId;
      return { ...prev, accounts: nextAccounts, activeAccountId: nextActive };
    });
  };

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    setStore((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const activeFilterTitle = () => {
    if (navFilter === "calendar") return "日历视图";
    if (navFilter === "map") return "地图足迹";
    if (navFilter === "attachments") return "附件库";
    if (selectedTag) return `#${selectedTag}`;
    if (selectedDate) return `${selectedDate} 的笔记`;
    switch (navFilter) {
      case "pinned":
        return "已置顶笔记";
      case "tasks":
        return "待办事项";
      case "archived":
        return "归档箱";
      default:
        return "全部笔记";
    }
  };

  const isSpecialView =
    navFilter === "calendar" || navFilter === "map" || navFilter === "attachments";

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100">
      {/* Left Sidebar */}
      <Sidebar
        accounts={store.accounts}
        activeAccount={activeAccount}
        onSelectAccount={(id) => {
          setStore((prev) => ({ ...prev, activeAccountId: id }));
          setSelectedTag(null);
          setSelectedDate(null);
          setNavFilter("all");
        }}
        onOpenAccounts={() => setAccountsOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        memos={displayedMemos}
        allNormalMemos={allNormalMemos}
        navFilter={navFilter}
        onNavFilterChange={setNavFilter}
        selectedTag={selectedTag}
        onSelectTag={(tag) => {
          if (tag && isSpecialView) setNavFilter("all");
          setSelectedTag(tag);
        }}
        selectedDate={selectedDate}
        onSelectDate={(date) => {
          if (date && isSpecialView) setNavFilter("all");
          setSelectedDate(date);
        }}
        onRefresh={() => void refreshRemote()}
        isSyncing={isSyncing}
        lastSyncedAt={lastSyncedAt}
        syncError={syncError}
        updateState={updateState}
        isPortable={runtimeMode.isPortable}
        onOpenUpdateSettings={() => setSettingsOpen(true)}
      />

      {/* Right Main Column */}
      <main className="flex-1 min-w-0 h-full flex flex-col">
        {/* Top Search & Context Header */}
        <header className="px-6 py-3.5 border-b border-slate-200/75 dark:border-zinc-800/80 bg-white/70 dark:bg-zinc-950/75 backdrop-blur-md flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-base font-semibold text-slate-800 dark:text-zinc-100 truncate">
              {activeFilterTitle()}
            </h1>
            {!isSpecialView && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400">
                {displayedMemos.length}
              </span>
            )}
            {!isSpecialView && (selectedTag || selectedDate) && (
              <button
                onClick={() => {
                  setSelectedTag(null);
                  setSelectedDate(null);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950 transition"
              >
                清除筛选
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {!isSpecialView && (
            <div className="relative w-64 max-w-[45%]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索笔记 (Ctrl + K)"
                className="w-full pl-8 pr-7 py-1.5 rounded-xl border border-slate-200/90 dark:border-zinc-800 bg-slate-100/70 dark:bg-zinc-900 text-xs text-slate-700 dark:text-zinc-200 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-zinc-900 focus:border-emerald-500 transition"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </header>

        {/* Non-intrusive Auto-Update Banner */}
        {updateState.status === "available" && !dismissUpdateBanner && (
          <div className="mx-6 mt-3 px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3 text-xs shrink-0">
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200">
              <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                发现新版本 <strong>v{updateState.latestVersion}</strong>，点击即可自动下载并完成更新。
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  if (updateState.canAutoInstall) {
                    setSettingsOpen(true);
                    void handleInstallUpdate();
                  } else {
                    setSettingsOpen(true);
                  }
                }}
                className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-medium transition"
              >
                立即更新
              </button>
              <button
                onClick={() => setDismissUpdateBanner(true)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Main Content Switcher */}
        <div className={`flex-1 overflow-y-auto px-6 py-5 ${navFilter === "map" ? "flex flex-col" : ""}`}>
          {syncError && (
            <div className="max-w-4xl mx-auto w-full mb-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{syncError}</span>
              </div>
              <button
                onClick={() => void refreshRemote()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 hover:bg-rose-100/50 transition shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                重试
              </button>
            </div>
          )}

          {navFilter === "calendar" ? (
            <CalendarView
              memos={allNormalMemos}
              account={activeAccount}
              fontSize={store.settings.fontSize}
              onTagClick={(tag) => {
                setNavFilter("all");
                setSelectedTag(tag);
              }}
              onUpdate={handleUpdateMemo}
              onDelete={handleDeleteMemo}
              onPreviewImage={(src, title) => setLightboxImage({ src, title })}
              onFocusMemo={(memo) =>
                setFocusModal({
                  open: true,
                  mode: "edit",
                  memo,
                })
              }
            />
          ) : navFilter === "map" ? (
            <div className="max-w-5xl mx-auto w-full flex-1 flex flex-col">
              <MapView
                memos={allNormalMemos}
                onFocusMemo={(memo) =>
                  setFocusModal({
                    open: true,
                    mode: "edit",
                    memo,
                  })
                }
              />
            </div>
          ) : navFilter === "attachments" ? (
            <AttachmentsView
              account={activeAccount}
              memos={[...allNormalMemos, ...allArchivedMemos]}
              onPreviewImage={(src, title) => setLightboxImage({ src, title })}
              onFocusMemo={(memo) =>
                setFocusModal({
                  open: true,
                  mode: "edit",
                  memo,
                })
              }
              onRemoveLocalAttachment={handleRemoveAttachmentFromMemo}
              onToast={showToast}
            />
          ) : (
            <div className="max-w-3xl mx-auto space-y-5">
              {/* Composer (shown in non-archived views) */}
              {navFilter !== "archived" && (
                <MemoComposer
                  account={activeAccount}
                  value={store.draft}
                  onChange={(draft) => setStore((prev) => ({ ...prev, draft }))}
                  defaultVisibility={store.settings.defaultVisibility}
                  onSubmit={handleCreateMemo}
                  onOpenFocusComposer={(draftState) =>
                    setFocusModal({
                      open: true,
                      mode: "create",
                      initialContent: draftState.content,
                      initialVisibility: draftState.visibility,
                      initialAttachments: draftState.attachments,
                      initialLocation: draftState.location,
                    })
                  }
                  textareaRef={composerRef}
                />
              )}

              {/* Memo Feed */}
              {isSyncing && displayedMemos.length === 0 ? (
                <div className="py-16 flex flex-col items-center justify-center text-slate-400 dark:text-zinc-500 gap-2.5">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
                  <span className="text-xs">正在同步 Memos 笔记...</span>
                </div>
              ) : displayedMemos.length === 0 ? (
                <div className="py-16 flex flex-col items-center justify-center text-center text-slate-400 dark:text-zinc-500 gap-2">
                  <Sparkles className="w-8 h-8 opacity-40 text-emerald-500" />
                  <div className="text-sm font-medium text-slate-600 dark:text-zinc-400">
                    {searchQuery || selectedTag || selectedDate
                      ? "没有找到符合筛选条件的笔记"
                      : navFilter === "archived"
                      ? "归档箱还是空的"
                      : "写下你的第一条灵感吧"}
                  </div>
                  <div className="text-xs">
                    {store.settings.globalShortcut
                      ? `随时按 ${store.settings.globalShortcut} 呼出窗口快速记录`
                      : "支持 Markdown、待办清单、#标签与剪贴板贴图"}
                  </div>
                </div>
              ) : (
                <div className="space-y-3 pb-10">
                  {displayedMemos.map((memo) => (
                    <MemoCard
                      key={memo.id}
                      memo={memo}
                      account={activeAccount}
                      fontSize={store.settings.fontSize}
                      onTagClick={(tag) => {
                        if (navFilter === "archived") setNavFilter("all");
                        setSelectedTag((curr) => (curr === tag ? null : tag));
                      }}
                      onUpdate={handleUpdateMemo}
                      onDelete={handleDeleteMemo}
                      onPreviewImage={(src, title) => setLightboxImage({ src, title })}
                      onFocusMemo={(target) =>
                        setFocusModal({
                          open: true,
                          mode: "edit",
                          memo: target,
                        })
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Modals */}
      <FocusEditorModal
        open={focusModal.open}
        mode={focusModal.mode}
        account={activeAccount}
        memo={focusModal.memo}
        initialContent={focusModal.initialContent}
        initialVisibility={focusModal.initialVisibility || store.settings.defaultVisibility}
        initialAttachments={focusModal.initialAttachments}
        initialLocation={focusModal.initialLocation}
        onClose={() => setFocusModal((prev) => ({ ...prev, open: false }))}
        onSave={async ({ content, visibility, attachments, location }) => {
          if (focusModal.mode === "edit" && focusModal.memo) {
            const orig = focusModal.memo;
            const patch: Partial<
              Pick<Memo, "content" | "visibility" | "attachments" | "location">
            > = {
              content,
              visibility,
            };
            const attachmentsChanged =
              attachments.length !== orig.attachments.length ||
              attachments.some((a, i) => a.id !== orig.attachments[i]?.id);
            const locationChanged =
              JSON.stringify(location || null) !== JSON.stringify(orig.location || null);
            if (attachmentsChanged) patch.attachments = attachments;
            if (locationChanged) patch.location = location;

            await handleUpdateMemo(orig, patch);
          } else {
            await handleCreateMemo(content, visibility, attachments, location);
          }
        }}
      />

      <AccountModal
        open={accountsOpen}
        onClose={() => setAccountsOpen(false)}
        accounts={store.accounts}
        activeAccountId={activeAccount.id}
        onSelectAccount={(id) => setStore((prev) => ({ ...prev, activeAccountId: id }))}
        onSaveAccount={handleSaveAccount}
        onDeleteAccount={handleDeleteAccount}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={store.settings}
        onChangeSettings={handleUpdateSettings}
        updateState={updateState}
        runtimeMode={runtimeMode}
        onCheckUpdate={() => void handleCheckUpdate(false)}
        onInstallUpdate={() => void handleInstallUpdate()}
      />

      <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
