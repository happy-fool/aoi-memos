import { invoke } from "@tauri-apps/api/core";
import type {
  ApiFlavor,
  Memo,
  MemoAccount,
  MemoAttachment,
  MemoLocation,
  MemoState,
  MemoVisibility,
} from "../types/memos";
import { extractTags } from "../utils/markdown";
import { formatError } from "../utils/error";
import { isTauriRuntime } from "./localStore";

interface BridgeResponse {
  status: number;
  ok: boolean;
  body: string;
  contentType: string;
  finalUrl?: string;
}

// Runtime flavor cache per account id so auto-detected flavor persists immediately across calls
const runtimeFlavorCache = new Map<string, Exclude<ApiFlavor, "auto" | "local">>();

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
    try {
      return await invoke<BridgeResponse>("memos_http_request", {
        payload: {
          url,
          method,
          headers,
          body: bodyStr,
          allowInsecureTls: Boolean(account.allowInsecureTls),
          timeoutSecs: options.timeoutSecs ?? 20,
        },
      });
    } catch (err) {
      throw new Error(formatError(err, `请求失败 (${method} ${path})`));
    }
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
    finalUrl: res.url,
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

function normalizeLocation(raw: any): MemoLocation | null {
  if (!raw || typeof raw !== "object") return null;
  const lat = Number(raw.latitude ?? raw.lat);
  const lng = Number(raw.longitude ?? raw.lng ?? raw.lon);
  const placeholder = String(raw.placeholder ?? raw.name ?? "").trim();
  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    return placeholder ? { placeholder, latitude: 0, longitude: 0 } : null;
  }
  if (lat === 0 && lng === 0 && !placeholder) return null;
  return { placeholder, latitude: lat, longitude: lng };
}

function normalizeAttachment(raw: any, account: MemoAccount, memoId?: string): MemoAttachment {
  const base = normalizeServerUrl(account.serverUrl);
  const name = typeof raw.name === "string" ? raw.name : "";
  const id = String(raw.id || raw.uid || name || Math.random().toString(36).slice(2));
  const filename = raw.filename || name.split("/").pop() || "attachment";
  const mimeType = raw.type || raw.mimeType || "application/octet-stream";

  let remoteUrl = raw.externalLink || "";
  if (!remoteUrl && name) {
    remoteUrl = `${base}/file/${name}/${encodeURIComponent(filename)}`;
  } else if (!remoteUrl && raw.uid) {
    remoteUrl = `${base}/o/r/${raw.uid}/${encodeURIComponent(filename)}`;
  } else if (!remoteUrl && raw.id) {
    remoteUrl = `${base}/o/r/${raw.id}`;
  }

  const rawMemo = typeof raw.memo === "string" ? raw.memo : undefined;

  return {
    id,
    name: name || undefined,
    filename,
    mimeType,
    size: typeof raw.size === "number" ? raw.size : Number(raw.size) || undefined,
    externalLink: raw.externalLink || undefined,
    remoteUrl,
    createdAt: raw.createTime || raw.createdTs ? parseTimestamp(raw.createTime || raw.createdTs) : undefined,
    memoId: memoId || rawMemo,
  };
}

function normalizeMemo(raw: any, account: MemoAccount): Memo {
  const resourceName: string | undefined =
    typeof raw.name === "string" && raw.name.includes("/") ? raw.name : undefined;
  const uid = raw.uid ? String(raw.uid) : resourceName ? resourceName.split("/").pop() : undefined;
  const numericId = raw.id !== undefined && raw.id !== null ? String(raw.id) : undefined;
  const id = String(
    resourceName || uid || numericId || `memo-${Date.now()}-${Math.random().toString(36).slice(2)}`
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
    uid,
    numericId,
    resourceName,
    content,
    visibility: normalizeVisibility(raw.visibility),
    pinned: Boolean(raw.pinned),
    state: normalizeState(raw),
    createdAt: parseTimestamp(raw.displayTime || raw.createTime || raw.createdTs),
    updatedAt: parseTimestamp(raw.updateTime || raw.updatedTs || raw.createTime || raw.createdTs),
    tags: mergedTags,
    attachments: rawAttachments.map((a: any) => normalizeAttachment(a, account, id)),
    location: normalizeLocation(raw.location),
  };
}

function effectiveFlavor(account: MemoAccount): Exclude<ApiFlavor, "auto"> {
  if (account.type === "local") return "local";
  if (account.apiFlavor !== "auto") return account.apiFlavor;
  return runtimeFlavorCache.get(account.id) || account.detectedFlavor || "v1";
}

function apiPrefix(flavor: Exclude<ApiFlavor, "auto">): string {
  return flavor === "v26" ? "/api" : "/api/v1";
}

function memoTargetCandidates(memo: Memo): string[] {
  const set = new Set<string>();
  if (memo.resourceName) {
    set.add(memo.resourceName.startsWith("memos/") ? memo.resourceName : `memos/${memo.resourceName}`);
  }
  if (memo.uid) {
    set.add(`memos/${memo.uid}`);
  }
  if (memo.numericId) {
    set.add(`memos/${memo.numericId}`);
  }
  if (memo.id) {
    set.add(memo.id.startsWith("memos/") ? memo.id : `memos/${memo.id}`);
  }
  return Array.from(set);
}

function attachmentRef(att: MemoAttachment, useResourcesPrefix = false): { name: string } {
  if (att.name && att.name.includes("/")) {
    return { name: att.name };
  }
  return { name: `${useResourcesPrefix ? "resources" : "attachments"}/${att.id}` };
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
        const me = await httpRequest(account, "/api/auth/me", { method: "GET", timeoutSecs: 10 });
        if (me.ok) {
          const data = parseJsonSafe(me.body);
          const user = data?.user || data;
          runtimeFlavorCache.set(account.id, "v26");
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
          runtimeFlavorCache.set(account.id, "v26");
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
              runtimeFlavorCache.set(account.id, "v1");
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
          runtimeFlavorCache.set(account.id, "v1");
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
          runtimeFlavorCache.set(account.id, "legacy");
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

async function ensureFlavor(account: MemoAccount): Promise<Exclude<ApiFlavor, "auto">> {
  if (account.type === "local") return "local";
  if (account.apiFlavor !== "auto") return account.apiFlavor;
  const cached = runtimeFlavorCache.get(account.id) || account.detectedFlavor;
  if (cached && cached !== "local") return cached;
  const probe = await testConnection(account);
  if (probe.ok && probe.detectedFlavor && probe.detectedFlavor !== "local") {
    runtimeFlavorCache.set(account.id, probe.detectedFlavor);
    return probe.detectedFlavor;
  }
  return "v1";
}

export async function listRemoteMemos(account: MemoAccount, state: MemoState): Promise<Memo[]> {
  let flavor = await ensureFlavor(account);

  if (flavor === "legacy") {
    const res = await httpRequest(account, `/api/v1/memo?rowStatus=${state}&limit=200`);
    if (!res.ok) throw new Error(`拉取笔记失败 (HTTP ${res.status}): ${res.body.slice(0, 160)}`);
    const arr = parseJsonSafe<any[]>(res.body);
    return (Array.isArray(arr) ? arr : []).map((m) => normalizeMemo(m, account));
  }

  let prefix = apiPrefix(flavor);
  const seen = new Map<string, Memo>();
  let pageToken = "";
  let guard = 0;

  while (guard < 20) {
    guard++;
    const params = new URLSearchParams();
    params.set("pageSize", "100");
    params.set("state", state);
    if (pageToken) params.set("pageToken", pageToken);

    let res = await httpRequest(account, `${prefix}/memos?${params.toString()}`);

    // If auto flavor hit 404/410, switch between /api and /api/v1 automatically
    if (!res.ok && (res.status === 404 || res.status === 410) && guard === 1 && account.apiFlavor === "auto") {
      const altFlavor: Exclude<ApiFlavor, "auto" | "local"> = flavor === "v26" ? "v1" : "v26";
      const altPrefix = apiPrefix(altFlavor);
      const altRes = await httpRequest(account, `${altPrefix}/memos?${params.toString()}`);
      if (altRes.ok) {
        flavor = altFlavor;
        prefix = altPrefix;
        runtimeFlavorCache.set(account.id, altFlavor);
        res = altRes;
      }
    }

    if (!res.ok && res.status === 400) {
      // Fallback for Memos v0.22-v0.23 using CEL filter row_status
      const fallbackParams = new URLSearchParams();
      fallbackParams.set("pageSize", "100");
      fallbackParams.set("filter", `row_status == "${state}"`);
      if (pageToken) fallbackParams.set("pageToken", pageToken);
      res = await httpRequest(account, `${prefix}/memos?${fallbackParams.toString()}`);
    }

    if (!res.ok && res.status === 400 && state === "NORMAL") {
      // Fallback without state filter at all
      const plainParams = new URLSearchParams();
      plainParams.set("pageSize", "100");
      if (pageToken) plainParams.set("pageToken", pageToken);
      res = await httpRequest(account, `${prefix}/memos?${plainParams.toString()}`);
    }

    if (!res.ok) {
      throw new Error(`拉取笔记失败 (HTTP ${res.status}): ${res.body.slice(0, 180)}`);
    }

    const data = parseJsonSafe<any>(res.body);
    const list = Array.isArray(data?.memos) ? data.memos : [];
    for (const item of list) {
      const normalized = normalizeMemo(item, account);
      // Ensure client-side state consistency if server ignored query param
      if (normalized.state === state) {
        seen.set(normalized.id, normalized);
      }
    }

    const nextToken = data?.nextPageToken || "";
    if (!nextToken || nextToken === pageToken) break;
    pageToken = nextToken;
  }

  return Array.from(seen.values());
}

export async function listRemoteAttachments(account: MemoAccount): Promise<MemoAttachment[]> {
  const flavor = await ensureFlavor(account);
  if (flavor === "legacy") {
    const res = await httpRequest(account, "/api/v1/resource");
    if (!res.ok) return [];
    const arr = parseJsonSafe<any[]>(res.body);
    return (Array.isArray(arr) ? arr : []).map((a) => normalizeAttachment(a, account));
  }

  const prefix = apiPrefix(flavor);
  const endpoints = [`${prefix}/attachments?pageSize=200`, `${prefix}/resources?pageSize=200`];
  for (const ep of endpoints) {
    const res = await httpRequest(account, ep);
    if (res.ok) {
      const data = parseJsonSafe<any>(res.body);
      const list = Array.isArray(data?.attachments)
        ? data.attachments
        : Array.isArray(data?.resources)
        ? data.resources
        : Array.isArray(data)
        ? data
        : [];
      return list.map((a: any) => normalizeAttachment(a, account));
    }
  }
  return [];
}

export async function deleteRemoteAttachment(
  account: MemoAccount,
  attachment: MemoAttachment
): Promise<void> {
  const flavor = await ensureFlavor(account);
  if (flavor === "legacy") {
    const res = await httpRequest(account, `/api/v1/resource/${attachment.id}`, { method: "DELETE" });
    if (!res.ok) throw new Error(`删除附件失败 (HTTP ${res.status})`);
    return;
  }

  const prefix = apiPrefix(flavor);
  const paths: string[] = [];
  if (attachment.name && attachment.name.includes("/")) {
    paths.push(`${prefix}/${attachment.name}`);
  }
  paths.push(`${prefix}/attachments/${attachment.id}`);
  paths.push(`${prefix}/resources/${attachment.id}`);

  let lastErr = "删除附件失败";
  for (const p of paths) {
    const res = await httpRequest(account, p, { method: "DELETE" });
    if (res.ok || res.status === 204) return;
    lastErr = `HTTP ${res.status}: ${res.body.slice(0, 120)}`;
  }
  throw new Error(`删除附件失败 (${lastErr})`);
}

async function bindMemoAttachments(
  account: MemoAccount,
  prefix: string,
  memoTarget: string,
  attachments: MemoAttachment[]
): Promise<{ ok: boolean; error?: string }> {
  const attRefs = attachments.map((a) => attachmentRef(a, false));
  const resRefs = attachments.map((a) => attachmentRef(a, true));

  const tries: Array<{ path: string; body: Record<string, unknown> }> = [
    { path: `${prefix}/${memoTarget}/attachments`, body: { name: memoTarget, attachments: attRefs } },
    { path: `${prefix}/${memoTarget}/attachments`, body: { attachments: attRefs } },
    { path: `${prefix}/${memoTarget}/resources`, body: { name: memoTarget, resources: resRefs } },
    { path: `${prefix}/${memoTarget}/resources`, body: { resources: resRefs } },
    { path: `${prefix}/${memoTarget}?updateMask=attachments`, body: { name: memoTarget, attachments: attRefs } },
    { path: `${prefix}/${memoTarget}?updateMask=resources`, body: { name: memoTarget, resources: resRefs } },
  ];

  let lastErr = "";
  for (const t of tries) {
    const r = await httpRequest(account, t.path, { method: "PATCH", body: t.body });
    if (r.ok) return { ok: true };
    lastErr = `HTTP ${r.status}: ${r.body.slice(0, 120)}`;
  }
  return { ok: false, error: lastErr };
}

export async function createRemoteMemo(
  account: MemoAccount,
  content: string,
  visibility: MemoVisibility,
  attachments: MemoAttachment[] = [],
  location?: MemoLocation | null
): Promise<Memo> {
  const flavor = await ensureFlavor(account);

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
  // IMPORTANT: Never send both `attachments` and `resources` together because protojson rejects unknown fields!
  const baseBody: Record<string, unknown> = { content, visibility };
  if (location && (location.placeholder || location.latitude !== 0 || location.longitude !== 0)) {
    baseBody.location = location;
  }

  let res: BridgeResponse;
  if (attachments.length > 0) {
    res = await httpRequest(account, `${prefix}/memos`, {
      method: "POST",
      body: { ...baseBody, attachments: attachments.map((a) => attachmentRef(a, false)) },
    });
    if (!res.ok && res.status === 400) {
      res = await httpRequest(account, `${prefix}/memos`, {
        method: "POST",
        body: { ...baseBody, resources: attachments.map((a) => attachmentRef(a, true)) },
      });
    }
    if (!res.ok && res.status === 400) {
      res = await httpRequest(account, `${prefix}/memos`, { method: "POST", body: baseBody });
    }
  } else {
    res = await httpRequest(account, `${prefix}/memos`, { method: "POST", body: baseBody });
  }

  // Retry without location if older Memos rejected unknown field "location"
  if (!res.ok && res.status === 400 && baseBody.location) {
    res = await httpRequest(account, `${prefix}/memos`, {
      method: "POST",
      body: { content, visibility },
    });
  }

  if (!res.ok) {
    throw new Error(`发布失败 (HTTP ${res.status}): ${res.body.slice(0, 180)}`);
  }

  const created = normalizeMemo(parseJsonSafe(res.body) || { content, visibility }, account);

  if (attachments.length > 0 && created.attachments.length === 0) {
    const target = memoTargetCandidates(created)[0];
    if (target) {
      await bindMemoAttachments(account, prefix, target, attachments);
    }
    created.attachments = attachments;
  }

  if (location && !created.location) {
    created.location = location;
  }

  return created;
}

export async function updateRemoteMemo(
  account: MemoAccount,
  memo: Memo,
  patch: Partial<Pick<Memo, "content" | "visibility" | "pinned" | "state" | "attachments" | "location">>
): Promise<Memo> {
  const flavor = await ensureFlavor(account);

  if (flavor === "legacy") {
    const body: Record<string, unknown> = {};
    if (patch.content !== undefined) body.content = patch.content;
    if (patch.visibility !== undefined) body.visibility = patch.visibility;
    if (patch.pinned !== undefined) body.pinned = patch.pinned;
    if (patch.state !== undefined) body.rowStatus = patch.state;
    if (patch.attachments !== undefined) {
      body.resourceIdList = patch.attachments
        .map((a) => Number(a.id))
        .filter((n) => !Number.isNaN(n));
    }

    const legacyId = memo.numericId || memo.id.replace(/^memos\//, "");
    const res = await httpRequest(account, `/api/v1/memo/${legacyId}`, {
      method: "PATCH",
      body,
    });
    if (!res.ok) throw new Error(`更新失败 (HTTP ${res.status}): ${res.body.slice(0, 160)}`);
    return normalizeMemo(parseJsonSafe(res.body) || { ...memo, ...patch }, account);
  }

  const primaryPrefix = apiPrefix(flavor);
  const prefixes =
    account.apiFlavor === "auto"
      ? [primaryPrefix, primaryPrefix === "/api" ? "/api/v1" : "/api"]
      : [primaryPrefix];
  const targets = memoTargetCandidates(memo);

  const baseBody: Record<string, unknown> = {};
  const mask: string[] = [];

  if (patch.content !== undefined) {
    baseBody.content = patch.content;
    mask.push("content");
  }
  if (patch.visibility !== undefined) {
    baseBody.visibility = patch.visibility;
    mask.push("visibility");
  }
  if (patch.pinned !== undefined) {
    baseBody.pinned = patch.pinned;
    mask.push("pinned");
  }
  if (patch.state !== undefined) {
    baseBody.state = patch.state;
    mask.push("state");
  }
  if (patch.location !== undefined) {
    baseBody.location = patch.location;
    mask.push("location");
  }

  let updatedFromServer: Memo | null = null;
  let workingPrefix = primaryPrefix;
  let workingTarget = targets[0];

  if (mask.length > 0) {
    let succeeded = false;
    let lastErr = "";

    outer: for (const pfx of prefixes) {
      for (const target of targets) {
        const bodyWithName = { name: target, ...baseBody };
        const variants: Array<{ query: string; body: Record<string, unknown> }> = [
          { query: `?updateMask=${mask.join(",")}`, body: bodyWithName },
          { query: `?update_mask=${mask.join(",")}`, body: bodyWithName },
        ];

        // Fallback for older Memos v0.22-v0.23 using rowStatus instead of state
        if (patch.state !== undefined) {
          const legacyBody: Record<string, unknown> = { ...bodyWithName };
          delete legacyBody.state;
          legacyBody.rowStatus = patch.state;
          const legacyMask = mask.map((m) => (m === "state" ? "row_status" : m));
          variants.push({ query: `?updateMask=${legacyMask.join(",")}`, body: legacyBody });
        }

        // Fallback stripping location if older Memos rejects location field
        if (patch.location !== undefined && mask.length > 1) {
          const noLocBody: Record<string, unknown> = { ...bodyWithName };
          delete noLocBody.location;
          const noLocMask = mask.filter((m) => m !== "location");
          variants.push({ query: `?updateMask=${noLocMask.join(",")}`, body: noLocBody });
        }

        for (const v of variants) {
          const res = await httpRequest(account, `${pfx}/${target}${v.query}`, {
            method: "PATCH",
            body: v.body,
          });
          if (res.ok) {
            workingPrefix = pfx;
            workingTarget = target;
            if (account.apiFlavor === "auto") {
              runtimeFlavorCache.set(account.id, pfx === "/api" ? "v26" : "v1");
            }
            const parsed = parseJsonSafe(res.body);
            if (parsed && (parsed.content !== undefined || parsed.name)) {
              updatedFromServer = normalizeMemo(parsed, account);
            }
            succeeded = true;
            break outer;
          }
          if (res.status === 401 || res.status === 403) {
            throw new Error(`无权限编辑该笔记 (HTTP ${res.status}): ${res.body.slice(0, 140)}`);
          }
          lastErr = `PATCH ${pfx}/${target}${v.query} -> HTTP ${res.status}: ${res.body.slice(0, 160)}`;
          // If 404/405/410, skip other query variants for this prefix/target and try next target/prefix
          if (res.status === 404 || res.status === 405 || res.status === 410) {
            break;
          }
        }
      }
    }

    if (!succeeded) {
      throw new Error(`同步更新失败 (${lastErr})`);
    }
  }

  // Update attachments separately via dedicated sub-endpoint / updateMask
  if (patch.attachments !== undefined) {
    const bound = await bindMemoAttachments(account, workingPrefix, workingTarget, patch.attachments);
    if (!bound.ok) {
      throw new Error(`更新笔记附件关联失败 (${bound.error || "服务器不支持"})`);
    }
  }

  if (updatedFromServer) {
    return {
      ...updatedFromServer,
      attachments: patch.attachments !== undefined ? patch.attachments : updatedFromServer.attachments,
      location: patch.location !== undefined ? patch.location : updatedFromServer.location,
    };
  }

  return {
    ...memo,
    ...patch,
    tags: patch.content !== undefined ? extractTags(patch.content) : memo.tags,
    updatedAt: Date.now(),
  };
}

export async function deleteRemoteMemo(account: MemoAccount, memo: Memo): Promise<void> {
  const primaryFlavor = await ensureFlavor(account);

  // Build ordered list of (prefix, target, query) candidates so deletion works reliably across every Memos version
  const attempts: string[] = [];
  const targets = memoTargetCandidates(memo);

  if (primaryFlavor === "legacy") {
    const legacyId = memo.numericId || memo.id.replace(/^memos\//, "");
    attempts.push(`/api/v1/memo/${legacyId}`);
  } else {
    const primaryPrefix = apiPrefix(primaryFlavor);
    const altPrefix = primaryFlavor === "v26" ? "/api/v1" : "/api";

    // Try plain DELETE first (compatible with all versions & WAFs), then ?force=true if comments exist
    for (const t of targets) {
      attempts.push(`${primaryPrefix}/${t}`);
      attempts.push(`${primaryPrefix}/${t}?force=true`);
    }
    if (account.apiFlavor === "auto") {
      for (const t of targets) {
        attempts.push(`${altPrefix}/${t}`);
        attempts.push(`${altPrefix}/${t}?force=true`);
      }
    }
  }

  const seenUrls = new Set<string>();
  let lastAttempt = "";
  let lastStatus = 0;
  let lastBody = "";

  for (const path of attempts) {
    if (seenUrls.has(path)) continue;
    seenUrls.add(path);

    const res = await httpRequest(account, path, { method: "DELETE" });
    if (res.ok || res.status === 204) {
      return;
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`没有权限删除该笔记 (HTTP ${res.status}): ${res.body.slice(0, 140)}`);
    }
    lastAttempt = path;
    lastStatus = res.status;
    lastBody = res.body.slice(0, 180);
  }

  throw new Error(
    `删除笔记失败 (DELETE ${lastAttempt} -> HTTP ${lastStatus}): ${lastBody || "服务器拒绝了删除请求"}`
  );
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
  const flavor = await ensureFlavor(account);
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
