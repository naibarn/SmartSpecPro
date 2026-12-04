import { getAppRuntimeConfig, getPreferredInternalToken } from "./appRuntimeConfig";
import { fetchWithResilience } from "../_core/fetchWithResilience";

const PYTHON_TIMEOUT_MS = 60_000;
const API = "/api/internal/social/instagram/reels";

async function callJson(operation: "container" | "status" | "publish", payload: Record<string, unknown>) {
  const runtime = await getAppRuntimeConfig();
  const internalToken = await getPreferredInternalToken();
  const response = await fetchWithResilience(`${runtime.pythonBackendUrl}${API}/${operation}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(internalToken ? { "x-internal-token": internalToken } : {}) },
    body: JSON.stringify(payload),
    timeoutMs: PYTHON_TIMEOUT_MS,
    retryPolicy: "off",
    label: `social:instagram-reels:${operation}`,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = body && typeof body === "object" ? (body as Record<string, unknown>).detail : null;
    if (detail === "META_TOKEN_INVALID" || detail === "META_PERMISSION_MISSING") throw new Error(detail);
    throw new Error(`INSTAGRAM_REELS_${operation.toUpperCase()}_UNCONFIRMED`);
  }
  return body && typeof body === "object" ? body as Record<string, unknown> : {};
}

export function createInstagramReelContainer(input: {
  instagramUserId: string;
  accessToken: string;
  caption: string;
  isAiGenerated: boolean;
}) {
  return callJson("container", {
    instagram_user_id: input.instagramUserId,
    access_token: input.accessToken,
    caption: input.caption,
    is_ai_generated: input.isAiGenerated,
  });
}

export function getInstagramReelContainerStatus(input: { containerId: string; accessToken: string }) {
  return callJson("status", { container_id: input.containerId, access_token: input.accessToken });
}

export function publishInstagramReelContainer(input: {
  instagramUserId: string;
  containerId: string;
  accessToken: string;
}) {
  return callJson("publish", {
    instagram_user_id: input.instagramUserId,
    container_id: input.containerId,
    access_token: input.accessToken,
  });
}

export async function uploadInstagramReelBinary(input: {
  containerId: string;
  accessToken: string;
  uploadUrl: string;
  fileSize: number;
  offset: number;
  body: ReadableStream<Uint8Array>;
}) {
  const runtime = await getAppRuntimeConfig();
  const internalToken = await getPreferredInternalToken();
  const contentLength = input.fileSize - input.offset;
  if (!Number.isSafeInteger(input.fileSize) || input.fileSize <= 0 ||
    !Number.isSafeInteger(input.offset) || input.offset < 0 || input.offset >= input.fileSize ||
    contentLength <= 0 || contentLength > 1024 * 1024 * 1024) {
    throw new Error("INSTAGRAM_REELS_UPLOAD_RANGE_INVALID");
  }
  const response = await fetchWithResilience(`${runtime.pythonBackendUrl}${API}/upload`, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(contentLength),
      "x-meta-access-token": input.accessToken,
      "x-meta-container-id": input.containerId,
      "x-meta-upload-url": input.uploadUrl,
      "x-meta-file-size": String(input.fileSize),
      "x-meta-offset": String(input.offset),
      ...(internalToken ? { "x-internal-token": internalToken } : {}),
    },
    body: input.body,
    duplex: "half",
    redirect: "error",
    timeoutMs: PYTHON_TIMEOUT_MS,
    retryPolicy: "off",
    label: "social:instagram-reels:upload",
  } as RequestInit);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = body && typeof body === "object" ? (body as Record<string, unknown>).detail : null;
    if (detail === "META_TOKEN_INVALID" || detail === "META_PERMISSION_MISSING") throw new Error(detail);
    throw new Error("INSTAGRAM_REELS_UPLOAD_UNCONFIRMED");
  }
  return body && typeof body === "object" ? body as Record<string, unknown> : {};
}
