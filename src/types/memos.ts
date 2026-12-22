export type ApiFlavor = "local" | "auto" | "v26" | "v1" | "legacy";

export type MemoVisibility = "PRIVATE" | "PROTECTED" | "PUBLIC";

export type MemoState = "NORMAL" | "ARCHIVED";

export interface MemoAttachment {
  id: string;
  name?: string; // e.g. "attachments/xxx" or "resources/xxx"
  filename: string;
  mimeType: string;
  size?: number;
  externalLink?: string;
  dataUrl?: string; // for local mode or resolved authenticated preview
  remoteUrl?: string;
}

export interface Memo {
  id: string;
  resourceName?: string; // e.g. "memos/123"
  content: string;
  visibility: MemoVisibility;
  pinned: boolean;
  state: MemoState;
  createdAt: number; // epoch ms
  updatedAt: number; // epoch ms
  tags: string[];
  attachments: MemoAttachment[];
}

export interface MemoAccount {
  id: string;
  label: string;
  type: "local" | "remote";
  serverUrl: string;
  accessToken: string;
  apiFlavor: ApiFlavor;
  detectedFlavor?: Exclude<ApiFlavor, "auto">;
  allowInsecureTls?: boolean;
  username?: string;
  userId?: string;
  serverVersion?: string;
}

export type ThemeMode = "system" | "light" | "dark";

export interface AppSettings {
  theme: ThemeMode;
  defaultVisibility: MemoVisibility;
  closeToTray: boolean;
  autoCheckUpdate: boolean;
  globalShortcut: string;
  launchAtStartup: boolean;
  fontSize: "sm" | "base" | "lg";
}

export interface PersistedStore {
  version: number;
  accounts: MemoAccount[];
  activeAccountId: string;
  localMemos: Memo[];
  draft: string;
  settings: AppSettings;
}

export interface RuntimeModeInfo {
  isPortable: boolean;
  dataDir: string;
  exeDir: string;
}

export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "up-to-date"
  | "downloading"
  | "ready"
  | "error";

export interface UpdateInfoState {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
  releaseDate?: string;
  releaseUrl?: string;
  portableDownloadUrl?: string;
  isPortable?: boolean;
  progress?: number; // 0-100
  downloadedBytes?: number;
  totalBytes?: number;
  canAutoInstall?: boolean;
  error?: string;
}
