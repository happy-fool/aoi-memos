import { invoke } from "@tauri-apps/api/core";
import type { AppSettings, Memo, MemoAccount, PersistedStore } from "../types/memos";
import { extractTags } from "../utils/markdown";

const LOCAL_STORAGE_FALLBACK_KEY = "aoi_memos_store_v1";

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "system",
  defaultVisibility: "PRIVATE",
  closeToTray: true,
  autoCheckUpdate: true,
  globalShortcut: "Alt+Shift+M",
  launchAtStartup: false,
  fontSize: "base",
  syncIntervalSecs: 30,
  syncOnFocus: true,
};

export function createInitialStore(): PersistedStore {
  const now = Date.now();
  const localAccount: MemoAccount = {
    id: "local-default",
    label: "本地灵感空间",
    type: "local",
    serverUrl: "",
    accessToken: "",
    apiFlavor: "local",
    username: "本地离线模式",
  };

  const welcomeContent1 = `欢迎使用 **Aoi Memos** Windows 原生客户端！

- [x] 支持连接自托管 Memos 服务器（自动适配 v26 \`/api\`、v0.22–v0.31 \`/api/v1\` 及旧版接口）
- [x] 支持内置本地空间，断网也能随手记录
- [x] 按 \`Ctrl + Enter\` 快速发布，\`Alt + Shift + M\` 全局呼出记录
- [ ] 点击左下角「账号管理」绑定你的 Memos 服务器和 Access Token

#欢迎 #使用指南 #AoiMemos`;

  const welcomeContent2 = `小技巧：
1. 在编辑器里直接按 \`Ctrl + V\` 即可粘贴剪贴板截图，或拖拽图片上传
2. 点击卡片里的任务复选框可以直接切换完成状态并自动同步
3. 右上角或设置页支持通过 GitHub Releases **一键检查并自动更新**

#技巧 #效率`;

  const initialMemos: Memo[] = [
    {
      id: `local-${now}`,
      content: welcomeContent1,
      visibility: "PRIVATE",
      pinned: true,
      state: "NORMAL",
      createdAt: now - 1000 * 60 * 5,
      updatedAt: now - 1000 * 60 * 5,
      tags: extractTags(welcomeContent1),
      attachments: [],
    },
    {
      id: `local-${now - 1}`,
      content: welcomeContent2,
      visibility: "PRIVATE",
      pinned: false,
      state: "NORMAL",
      createdAt: now - 1000 * 60 * 60 * 3,
      updatedAt: now - 1000 * 60 * 60 * 3,
      tags: extractTags(welcomeContent2),
      attachments: [],
    },
  ];

  return {
    version: 1,
    accounts: [localAccount],
    activeAccountId: localAccount.id,
    localMemos: initialMemos,
    remoteCache: {},
    draft: "",
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function loadPersistedStore(): Promise<PersistedStore> {
  try {
    let raw: string | null = null;
    if (isTauriRuntime()) {
      raw = await invoke<string | null>("load_local_store");
    } else {
      raw = localStorage.getItem(LOCAL_STORAGE_FALLBACK_KEY);
    }

    if (!raw) {
      return createInitialStore();
    }

    const parsed = JSON.parse(raw) as Partial<PersistedStore>;
    const defaults = createInitialStore();

    return {
      version: 1,
      accounts:
        Array.isArray(parsed.accounts) && parsed.accounts.length > 0
          ? parsed.accounts
          : defaults.accounts,
      activeAccountId: parsed.activeAccountId || defaults.activeAccountId,
      localMemos: Array.isArray(parsed.localMemos) ? parsed.localMemos : defaults.localMemos,
      remoteCache:
        parsed.remoteCache && typeof parsed.remoteCache === "object" ? parsed.remoteCache : {},
      draft: typeof parsed.draft === "string" ? parsed.draft : "",
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings || {}),
      },
    };
  } catch (err) {
    console.warn("Failed to load local store, using defaults:", err);
    return createInitialStore();
  }
}

export async function savePersistedStore(store: PersistedStore): Promise<void> {
  const serialized = JSON.stringify(store, null, 2);
  try {
    if (isTauriRuntime()) {
      await invoke("save_local_store", { data: serialized });
    } else {
      localStorage.setItem(LOCAL_STORAGE_FALLBACK_KEY, serialized);
    }
  } catch (err) {
    console.error("Failed to persist store:", err);
  }
}
