import { invoke } from "@tauri-apps/api/core";
import type {
  ApiFlavor,
  Memo,
  MemoAccount,
  MemoAttachment,
  MemoState,
  MemoVisibility,
} from "../types/memos";
import { extractTags } from "../utils/markdown";
import { isTauriRuntime } from "./localStore";

interface BridgeResponse {
  status: number;
  ok: boolean;
  body: string;
  contentType: string;
}

export function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function buildHeaders(account: MemoAccount, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(extra || {}),
  };
  const token = account.accessToken.trim();
  if (token) {
    headers.Authorization = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
  }
  return headers;
}

async function httpRequest(
  account: MemoAccount,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    extraHeaders?: Record<string, string>;
    timeoutSecs?: number;
  } = {}
): Promise<BridgeResponse> {
  const base = normalizeServerUrl(account.serverUrl);
  const url = path.startsWith("http") ? path : `${base}${path.startsWith("/") ? "" : "/"}${path}`;
  const method = options.method || "GET";
  const headers = buildHeaders(
    account,
    options.body !== undefined
      ? { "Content-Type": "application/json", ...(options.extraHeaders || {}) }
      : options.extraHeaders
  );
  const bodyStr = options.body !== undefined ? JSON.stringify(options.body) : undefined;

  if (isTauriRuntime()) {
    return invoke<BridgeResponse>("memos_http_request", {
      payload: {
        url,
        method,
        headers,
        body: bodyStr,
        allowInsecureTls: Boolean(account.allowInsecureTls),
        timeoutSecs: options.timeoutSecs ?? 20,
      },
    });
  }

  const res = await fetch(url, {
    method,
    headers,
    body: bodyStr,
  });
  return {
    status: res.status,
    ok: res.ok,
    body: await res.text(),
    contentType: res.headers.get("content-type") || "",
  };
}

function parseJsonSafe<T = any>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function parseTimestamp(value: unknown): number {
  if (typeof value === "number") {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === "string") {
    const asNum = Number(value);
    if (!Number.isNaN(asNum) && value.trim() !== "") {
      return asNum < 1e12 ? asNum * 1000 : asNum;
    }
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
}

function normalizeVisibility(v: unknown): MemoVisibility {
  const s = String(v || "PRIVATE").toUpperCase();
  if (s === "PUBLIC") return "PUBLIC";
  if (s === "PROTECTED") return "PROTECTED";
  return "PRIVATE";
}

function normalizeState(raw: any): MemoState {
  const s = String(raw?.state || raw?.rowStatus || "NORMAL").toUpperCase();
  return s === "ARCHIVED" ? "ARCHIVED" : "NORMAL";
}

function normalizeAttachment(raw: any, account: MemoAccount): MemoAttachment {
  const base = normalizeServerUrl(account.serverUrl);
  const name = raw.name || "";
  const id = String(raw.id || raw.uid || name || Math.random().toString(36).slice(2));
  const filename = raw.filename || raw.name?.split("/").pop() || "attachment";
  const mimeType = raw.type || raw.mimeType || "application/octet-stream";

  let remoteUrl = raw.externalLink || "";
  if (!remoteUrl && name) {
    remoteUrl = `${base}/file/${name}/${encodeURIComponent(filename)}`;
  } else if (!remoteUrl && raw.uid) {
    remoteUrl = `${base}/o/r/${raw.uid}/${encodeURIComponent(filename)}`;
  } else if (!remoteUrl && raw.id) {
    remoteUrl = `${base}/o/r/${raw.id}`;
  }

  return {
    id,
    name: name || undefined,
    filename,
    mimeType,
    size: typeof raw.size === "number" ? raw.size : Number(raw.size) || undefined,
    externalLink: raw.externalLink || undefined,
    remoteUrl,
  };
}

function normalizeMemo(raw: any, account: MemoAccount): Memo {
  const resourceName: string | undefined =
    typeof raw.name === "string" && raw.name.includes("/") ? raw.name : undefined;
  const id = String(
    resourceName || raw.uid || raw.id || `memo-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const content = String(raw.content || "");
  const rawAttachments = Array.isArray(raw.attachments)
    ? raw.attachments
    : Array.isArray(raw.resources)
    ? raw.resources
    : Array.isArray(raw.resourceList)
    ? raw.resourceList
    : [];

  const extractedTags = extractTags(content);
  const serverTags = Array.isArray(raw.tags)
    ? raw.tags.map((t: unknown) => String(t).replace(/^#/, "")).filter(Boolean)
    : [];
  const mergedTags = Array.from(new Set([...serverTags, ...extractedTags]));

  return {
    id,
    resourceName,
    content,
    visibility: normalizeVisibility(raw.visibility),
    pinned: Boolean(raw.pinned),
    state: normalizeState(raw),
    createdAt: parseTimestamp(raw.displayTime || raw.createTime || raw.createdTs),
    updatedAt: parseTimestamp(raw.updateTime || raw.updatedTs || raw.createTime || raw.createdTs),
    tags: mergedTags,
    attachments: rawAttachments.map((a: any) => normalizeAttachment(a, account)),
  };
}

function effectiveFlavor(account: MemoAccount): Exclude<ApiFlavor, "auto"> {
  if (account.type === "local") return "local";
  if (account.apiFlavor !== "auto") return account.apiFlavor;
  return account.detectedFlavor || "v1";
}

function apiPrefix(flavor: Exclude<ApiFlavor, "auto">): string {
  return flavor === "v26" ? "/api" : "/api/v1";
}

export interface ConnectionTestResult {
  ok: boolean;
  detectedFlavor?: Exclude<ApiFlavor, "auto">;
  username?: string;
  userId?: string;
  serverVersion?: string;
  message: string;
}

export async function testConnection(account: MemoAccount): Promise<ConnectionTestResult> {
  const base = normalizeServerUrl(account.serverUrl);
  if (!base || !/^https?:\/\//i.test(base)) {
    return { ok: false, message: "请输入以 http:// 或 https:// 开头的服务器地址" };
  }

  const candidateFlavors: Array<Exclude<ApiFlavor, "auto" | "local">> =
    account.apiFlavor === "auto" || account.apiFlavor === "local"
      ? ["v26", "v1", "legacy"]
      : [account.apiFlavor];

  let lastError = "无法连接到服务器，请检查地址与网络";

  for (const flavor of candidateFlavors) {
    try {
      if (flavor === "v26") {
        // Memos v26+ (/api/auth/me or /api/memos)
        const me = await httpRequest(account, "/api/auth/me", { method: "GET", timeoutSecs: 10 });
        if (me.ok) {
          const data = parseJsonSafe(me.body);
          const user = data?.user || data;
          return {
            ok: true,
            detectedFlavor: "v26",
            username: user?.nickname || user?.displayName || user?.username || "已连接",
            userId: user?.name || String(user?.id || ""),
            message: "连接成功（检测到 Memos v26+ /api 接口）",
          };
        }
        const memosCheck = await httpRequest(account, "/api/memos?pageSize=1", {
          method: "GET",
          timeoutSecs: 10,
        });
        if (memosCheck.ok && parseJsonSafe(memosCheck.body)?.memos !== undefined) {
          return {
            ok: true,
            detectedFlavor: "v26",
            username: "已连接 (Token)",
            message: "连接成功（检测到 Memos v26+ /api 接口）",
          };
        }
        if (memosCheck.status === 401 || me.status === 401) {
          lastError = "Access Token 无效或已过期 (HTTP 401)";
        }
      } else if (flavor === "v1") {
        // Memos v0.22 - v0.31 (/api/v1/auth/sessions/current, /api/v1/auth/status, /api/v1/users/me)
        const authEndpoints: Array<{ path: string; method: string }> = [
          { path: "/api/v1/auth/me", method: "GET" },
          { path: "/api/v1/auth/sessions/current", method: "GET" },
          { path: "/api/v1/auth/status", method: "POST" },
        ];
        for (const ep of authEndpoints) {
          const r = await httpRequest(account, ep.path, { method: ep.method, timeoutSecs: 10 });
          if (r.ok) {
            const data = parseJsonSafe(r.body);
            const user = data?.user || data;
            if (user && (user.username || user.nickname || user.name || user.id)) {
              return {
                ok: true,
                detectedFlavor: "v1",
                username: user.nickname || user.displayName || user.username || "已连接",
                userId: user.name || String(user.id || ""),
                message: "连接成功（检测到 Memos v1 /api/v1 接口）",
              };
            }
          } else if (r.status === 401) {
            lastError = "Access Token 无效或已过期 (HTTP 401)";
          }
        }
        const memosCheck = await httpRequest(account, "/api/v1/memos?pageSize=1", {
          method: "GET",
          timeoutSecs: 10,
        });
        if (memosCheck.ok && parseJsonSafe(memosCheck.body)?.memos !== undefined) {
          return {
            ok: true,
            detectedFlavor: "v1",
            username: "已连接 (Token)",
            message: "连接成功（检测到 Memos v1 /api/v1 接口）",
          };
        }
      } else if (flavor === "legacy") {
        const r = await httpRequest(account, "/api/v1/memo?limit=1", {
          method: "GET",
          timeoutSecs: 10,
        });
        if (r.ok && Array.isArray(parseJsonSafe(r.body))) {
          return {
            ok: true,
            detectedFlavor: "legacy",
            username: "已连接 (Legacy)",
            message: "连接成功（检测到 Memos 旧版 /api/v1/memo 接口）",
          };
        }
        if (r.status === 401) {
          lastError = "Access Token 无效或已过期 (HTTP 401)";
        }
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return { ok: false, message: lastError };
}

export async function listRemoteMemos(account: MemoAccount, state: MemoState): Promise<Memo[]> {
  const flavor = effectiveFlavor(account);

  if (flavor === "legacy") {
    const res = await httpRequest(account, `/api/v1/memo?rowStatus=${state}&limit=200`);
    if (!res.ok) throw new Error(`拉取笔记失败 (HTTP ${res.status}): ${res.body.slice(0, 160)}`);
    const arr = parseJsonSafe<any[]>(res.body);
    return (Array.isArray(arr) ? arr : []).map((m) => normalizeMemo(m, account));
  }

  const prefix = apiPrefix(flavor);
  const memos: Memo[] = [];
  let pageToken = "";
  let guard = 0;

  while (guard < 5) {
    guard++;
    const params = new URLSearchParams();
    params.set("pageSize", "100");
    params.set("state", state);
    if (pageToken) params.set("pageToken", pageToken);

    let res = await httpRequest(account, `${prefix}/memos?${params.toString()}`);
    if (!res.ok && res.status === 400) {
      // Fallback for Memos versions that use filter/rowStatus instead of state
      const fallbackParams = new URLSearchParams();
      fallbackParams.set("pageSize", "100");
      fallbackParams.set("filter", `row_status == "${state}"`);
      if (pageToken) fallbackParams.set("pageToken", pageToken);
      res = await httpRequest(account, `${prefix}/memos?${fallbackParams.toString()}`);
    }

    if (!res.ok) {
      throw new Error(`拉取笔记失败 (HTTP ${res.status}): ${res.body.slice(0, 180)}`);
    }

    const data = parseJsonSafe<any>(res.body);
    const list = Array.isArray(data?.memos) ? data.memos : [];
    for (const item of list) {
      memos.push(normalizeMemo(item, account));
    }

    pageToken = data?.nextPageToken || "";
    if (!pageToken) break;
  }

  return memos;
}

export async function createRemoteMemo(
  account: MemoAccount,
  content: string,
  visibility: MemoVisibility,
  attachments: MemoAttachment[] = []
): Promise<Memo> {
  const flavor = effectiveFlavor(account);

  if (flavor === "legacy") {
    const body: Record<string, unknown> = { content, visibility };
    if (attachments.length > 0) {
      body.resourceIdList = attachments.map((a) => Number(a.id)).filter((n) => !Number.isNaN(n));
    }
    const res = await httpRequest(account, "/api/v1/memo", { method: "POST", body });
    if (!res.ok) throw new Error(`发布失败 (HTTP ${res.status}): ${res.body.slice(0, 160)}`);
    return normalizeMemo(parseJsonSafe(res.body) || { content, visibility }, account);
  }

  const prefix = apiPrefix(flavor);
  const payload: Record<string, unknown> = {
    content,
    visibility,
  };
  if (attachments.length > 0) {
    payload.attachments = attachments.map((a) => ({ name: a.name || `attachments/${a.id}` }));
    payload.resources = attachments.map((a) => ({ name: a.name || `resources/${a.id}` }));
  }

  let res = await httpRequest(account, `${prefix}/memos`, { method: "POST", body: payload });
  if (!res.ok && attachments.length > 0 && res.status === 400) {
    // Retry without attachments field then attach separately
    res = await httpRequest(account, `${prefix}/memos`, {
      method: "POST",
      body: { content, visibility },
    });
  }

  if (!res.ok) {
    throw new Error(`发布失败 (HTTP ${res.status}): ${res.body.slice(0, 180)}`);
  }

  const created = normalizeMemo(parseJsonSafe(res.body) || { content, visibility }, account);

  // If server ignored inline attachments, try binding via sub-resource endpoint
  if (attachments.length > 0 && created.attachments.length === 0 && created.resourceName) {
    const memoName = created.resourceName;
    const attachTry = await httpRequest(account, `${prefix}/${memoName}/attachments`, {
      method: "PATCH",
      body: {
        attachments: attachments.map((a) => ({ name: a.name || `attachments/${a.id}` })),
      },
    });
    if (!attachTry.ok) {
      await httpRequest(account, `${prefix}/${memoName}/resources`, {
        method: "PATCH",
        body: {
          resources: attachments.map((a) => ({ name: a.name || `resources/${a.id}` })),
        },
      });
    }
    created.attachments = attachments;
  }

  return created;
}

export async function updateRemoteMemo(
  account: MemoAccount,
  memo: Memo,
  patch: Partial<Pick<Memo, "content" | "visibility" | "pinned" | "state">>
): Promise<Memo> {
  const flavor = effectiveFlavor(account);

  if (flavor === "legacy") {
    const body: Record<string, unknown> = {};
    if (patch.content !== undefined) body.content = patch.content;
    if (patch.visibility !== undefined) body.visibility = patch.visibility;
    if (patch.pinned !== undefined) body.pinned = patch.pinned;
    if (patch.state !== undefined) body.rowStatus = patch.state;

    const res = await httpRequest(account, `/api/v1/memo/${memo.id}`, {
      method: "PATCH",
      body,
    });
    if (!res.ok) throw new Error(`更新失败 (HTTP ${res.status}): ${res.body.slice(0, 160)}`);
    return normalizeMemo(parseJsonSafe(res.body) || { ...memo, ...patch }, account);
  }

  const prefix = apiPrefix(flavor);
  const memoPath = memo.resourceName
    ? `${prefix}/${memo.resourceName}`
    : `${prefix}/memos/${memo.id}`;

  const body: Record<string, unknown> = {};
  const mask: string[] = [];

  if (patch.content !== undefined) {
    body.content = patch.content;
    mask.push("content");
  }
  if (patch.visibility !== undefined) {
    body.visibility = patch.visibility;
    mask.push("visibility");
  }
  if (patch.pinned !== undefined) {
    body.pinned = patch.pinned;
    mask.push("pinned");
  }
  if (patch.state !== undefined) {
    body.state = patch.state;
    body.rowStatus = patch.state;
    mask.push("state");
  }

  const query = mask.length > 0 ? `?updateMask=${mask.join(",")}` : "";
  const res = await httpRequest(account, `${memoPath}${query}`, {
    method: "PATCH",
    body,
  });

  if (!res.ok) {
    throw new Error(`更新失败 (HTTP ${res.status}): ${res.body.slice(0, 180)}`);
  }

  const updated = parseJsonSafe(res.body);
  if (updated && (updated.content !== undefined || updated.name)) {
    return normalizeMemo(updated, account);
  }
  return {
    ...memo,
    ...patch,
    tags: patch.content !== undefined ? extractTags(patch.content) : memo.tags,
    updatedAt: Date.now(),
  };
}

export async function deleteRemoteMemo(account: MemoAccount, memo: Memo): Promise<void> {
  const flavor = effectiveFlavor(account);
  if (flavor === "legacy") {
    const res = await httpRequest(account, `/api/v1/memo/${memo.id}`, { method: "DELETE" });
    if (!res.ok) throw new Error(`删除失败 (HTTP ${res.status})`);
    return;
  }

  const prefix = apiPrefix(flavor);
  const memoPath = memo.resourceName
    ? `${prefix}/${memo.resourceName}`
    : `${prefix}/memos/${memo.id}`;

  const res = await httpRequest(account, memoPath, { method: "DELETE" });
  if (!res.ok) throw new Error(`删除失败 (HTTP ${res.status}): ${res.body.slice(0, 160)}`);
}

export async function fileToBase64(file: File): Promise<{ base64: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const idx = dataUrl.indexOf(",");
      const base64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
      resolve({ base64, dataUrl });
    };
    reader.onerror = () => reject(new Error("读取本地文件失败"));
    reader.readAsDataURL(file);
  });
}

export async function uploadRemoteAttachment(
  account: MemoAccount,
  file: File
): Promise<MemoAttachment> {
  const flavor = effectiveFlavor(account);
  const { base64, dataUrl } = await fileToBase64(file);
  const mimeType = file.type || "application/octet-stream";

  if (flavor === "legacy") {
    const base = normalizeServerUrl(account.serverUrl);
    if (isTauriRuntime()) {
      const res = await invoke<BridgeResponse>("memos_http_upload", {
        payload: {
          url: `${base}/api/v1/resource/blob`,
          headers: buildHeaders(account),
          fieldName: "file",
          fileName: file.name,
          mimeType,
          bytesBase64: base64,
          allowInsecureTls: Boolean(account.allowInsecureTls),
        },
      });
      if (!res.ok) throw new Error(`上传附件失败 (HTTP ${res.status})`);
      const att = normalizeAttachment(parseJsonSafe(res.body) || { filename: file.name }, account);
      att.dataUrl = dataUrl;
      return att;
    }
  }

  const prefix = apiPrefix(flavor);
  // Modern Memos (v0.22–v26+) supports JSON base64 upload on /attachments or /resources
  const endpoints = [`${prefix}/attachments`, `${prefix}/resources`];
  let lastError = "上传失败";

  for (const ep of endpoints) {
    const res = await httpRequest(account, ep, {
      method: "POST",
      body: {
        filename: file.name,
        type: mimeType,
        content: base64,
      },
      timeoutSecs: 60,
    });
    if (res.ok) {
      const parsed = parseJsonSafe(res.body);
      const att = normalizeAttachment(parsed || { filename: file.name, type: mimeType }, account);
      if (mimeType.startsWith("image/")) {
        att.dataUrl = dataUrl;
      }
      return att;
    }
    lastError = `HTTP ${res.status}: ${res.body.slice(0, 120)}`;
  }

  // Fallback to multipart upload
  if (isTauriRuntime()) {
    const base = normalizeServerUrl(account.serverUrl);
    const res = await invoke<BridgeResponse>("memos_http_upload", {
      payload: {
        url: `${base}${prefix}/resources`,
        headers: buildHeaders(account),
        fieldName: "file",
        fileName: file.name,
        mimeType,
        bytesBase64: base64,
        allowInsecureTls: Boolean(account.allowInsecureTls),
      },
    });
    if (res.ok) {
      const att = normalizeAttachment(
        parseJsonSafe(res.body) || { filename: file.name, type: mimeType },
        account
      );
      if (mimeType.startsWith("image/")) {
        att.dataUrl = dataUrl;
      }
      return att;
    }
  }

  throw new Error(`附件上传失败 (${lastError})`);
}

const assetCache = new Map<string, string>();

export async function resolveProtectedAsset(
  account: MemoAccount,
  attachment: MemoAttachment
): Promise<string | null> {
  if (attachment.dataUrl) return attachment.dataUrl;
  const url = attachment.remoteUrl || attachment.externalLink;
  if (!url) return null;
  if (assetCache.has(url)) return assetCache.get(url)!;

  if (!isTauriRuntime()) return url;

  try {
    const dataUrl = await invoke<string>("memos_fetch_asset", {
      payload: {
        url,
        headers: buildHeaders(account),
        allowInsecureTls: Boolean(account.allowInsecureTls),
      },
    });
    assetCache.set(url, dataUrl);
    return dataUrl;
  } catch {
    return url;
  }
}
