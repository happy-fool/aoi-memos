import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { RuntimeModeInfo, UpdateInfoState } from "../types/memos";
import { isTauriRuntime } from "./localStore";

export const GITHUB_REPO = "happy-fool/aoi-memos";
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;

let pendingUpdateHandle: Update | null = null;
let pendingPortableDownloadUrl: string | null = null;

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function getRuntimeModeInfo(): Promise<RuntimeModeInfo> {
  if (isTauriRuntime()) {
    try {
      return await invoke<RuntimeModeInfo>("get_runtime_mode");
    } catch {
      // fall through
    }
  }
  return { isPortable: false, dataDir: "", exeDir: "" };
}

export async function getCurrentAppVersion(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      return await getVersion();
    } catch {
      return "0.1.1";
    }
  }
  return "0.1.1";
}

async function checkGithubReleaseApi(
  currentVersion: string,
  isPortable: boolean
): Promise<UpdateInfoState> {
  try {
    const url = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
    let body = "";
    let ok = false;

    if (isTauriRuntime()) {
      const resp = await invoke<{ status: number; ok: boolean; body: string }>(
        "memos_http_request",
        {
          payload: {
            url,
            method: "GET",
            headers: { Accept: "application/vnd.github+json" },
            timeoutSecs: 12,
          },
        }
      );
      ok = resp.ok;
      body = resp.body;
    } else {
      const resp = await fetch(url, { headers: { Accept: "application/vnd.github+json" } });
      ok = resp.ok;
      body = await resp.text();
    }

    if (!ok) {
      return {
        status: "up-to-date",
        currentVersion,
        isPortable,
        releaseUrl: GITHUB_RELEASES_URL,
      };
    }

    const data = JSON.parse(body);
    const latestTag = String(data.tag_name || "").replace(/^v/i, "");
    const assets: Array<{ name?: string; browser_download_url?: string }> = Array.isArray(
      data.assets
    )
      ? data.assets
      : [];
    const portableAsset = assets.find((a) =>
      String(a.name || "")
        .toLowerCase()
        .endsWith("-portable.zip")
    );

    if (latestTag && compareSemver(latestTag, currentVersion) > 0) {
      const portableUrl = portableAsset?.browser_download_url;
      if (isPortable && portableUrl) {
        pendingPortableDownloadUrl = portableUrl;
      }
      return {
        status: "available",
        currentVersion,
        latestVersion: latestTag,
        releaseNotes: data.body || "包含新功能与问题修复。",
        releaseDate: data.published_at,
        releaseUrl: data.html_url || GITHUB_RELEASES_URL,
        portableDownloadUrl: portableUrl,
        isPortable,
        canAutoInstall: Boolean(isPortable && portableUrl),
      };
    }

    return {
      status: "up-to-date",
      currentVersion,
      latestVersion: latestTag || currentVersion,
      isPortable,
      releaseUrl: data.html_url || GITHUB_RELEASES_URL,
    };
  } catch (err) {
    return {
      status: "error",
      currentVersion,
      isPortable,
      releaseUrl: GITHUB_RELEASES_URL,
      error: err instanceof Error ? err.message : "检查更新失败，请检查网络连接",
    };
  }
}

export async function checkForAppUpdate(): Promise<UpdateInfoState> {
  const [currentVersion, mode] = await Promise.all([
    getCurrentAppVersion(),
    getRuntimeModeInfo(),
  ]);
  pendingUpdateHandle = null;
  pendingPortableDownloadUrl = null;

  if (!isTauriRuntime() || mode.isPortable) {
    return checkGithubReleaseApi(currentVersion, mode.isPortable);
  }

  try {
    const update = await check();
    if (update) {
      pendingUpdateHandle = update;
      return {
        status: "available",
        currentVersion,
        latestVersion: update.version,
        releaseNotes: update.body || "包含体验优化与问题修复。",
        releaseDate: update.date,
        releaseUrl: `${GITHUB_RELEASES_URL}/tag/v${update.version.replace(/^v/i, "")}`,
        isPortable: false,
        canAutoInstall: true,
      };
    }
    return {
      status: "up-to-date",
      currentVersion,
      latestVersion: currentVersion,
      isPortable: false,
      releaseUrl: GITHUB_RELEASES_URL,
    };
  } catch (err) {
    console.warn("Tauri updater check failed, falling back to GitHub Releases API:", err);
    const fallback = await checkGithubReleaseApi(currentVersion, false);
    if (fallback.status === "error") {
      return {
        ...fallback,
        error: `自动更新源暂时不可用 (${err instanceof Error ? err.message : String(err)})`,
      };
    }
    return fallback;
  }
}

export async function downloadAndInstallUpdate(
  onProgress: (info: { progress: number; downloadedBytes: number; totalBytes?: number }) => void
): Promise<void> {
  // Portable in-place ZIP self-updater
  if (pendingPortableDownloadUrl) {
    const unlisten = await listen<{
      progress: number;
      downloadedBytes: number;
      totalBytes?: number;
    }>("aoi:portable-update-progress", (event) => {
      onProgress(event.payload);
    });
    try {
      await invoke("install_portable_update", { downloadUrl: pendingPortableDownloadUrl });
    } finally {
      unlisten();
    }
    return;
  }

  // Standard installed NSIS updater
  if (!pendingUpdateHandle) {
    throw new Error("没有可自动安装的更新包，请先重新检查更新。");
  }

  let downloaded = 0;
  let total: number | undefined;

  await pendingUpdateHandle.downloadAndInstall((event) => {
    if (event.event === "Started") {
      total = event.data.contentLength;
      downloaded = 0;
      onProgress({ progress: 0, downloadedBytes: 0, totalBytes: total });
    } else if (event.event === "Progress") {
      downloaded += event.data.chunkLength;
      const pct = total && total > 0 ? Math.min(99, Math.round((downloaded / total) * 100)) : 50;
      onProgress({ progress: pct, downloadedBytes: downloaded, totalBytes: total });
    } else if (event.event === "Finished") {
      onProgress({ progress: 100, downloadedBytes: downloaded, totalBytes: total });
    }
  });

  await relaunch();
}
