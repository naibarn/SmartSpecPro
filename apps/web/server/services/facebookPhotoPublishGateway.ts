import { getAppRuntimeConfig, getPreferredInternalToken } from "./appRuntimeConfig";
import { fetchWithResilience } from "../_core/fetchWithResilience";

const PHOTO_API = "/api/internal/social/photos";
const PHOTO_TIMEOUT_MS = 90_000;
const PHOTO_CAROUSEL_TIMEOUT_MS = 8 * 60_000;

export async function publishFacebookPagePhotoCarousel(input: {
  pageId: string;
  accessToken: string;
  caption: string;
  photos: Array<{ filename: string; body: Uint8Array; contentType: "image/png" }>;
}): Promise<Record<string, unknown>> {
  if (!/^\d+$/.test(input.pageId) || input.photos.length < 2 || input.photos.length > 10 || input.photos.some(photo => photo.body.byteLength <= 0 || photo.body.byteLength > 10 * 1024 * 1024)) {
    throw new Error("FACEBOOK_PHOTO_UPLOAD_RANGE_INVALID");
  }
  const runtime = await getAppRuntimeConfig();
  const internalToken = await getPreferredInternalToken();
  const form = new FormData();
  form.set("caption", input.caption);
  for (const photo of input.photos) {
    form.append("photos", new Blob([photo.body as BlobPart], { type: photo.contentType }), photo.filename);
  }
  const response = await fetchWithResilience(
    `${runtime.pythonBackendUrl}${PHOTO_API}/carousel-publish`,
    {
      method: "POST",
      headers: {
        "x-meta-access-token": input.accessToken,
        "x-meta-page-id": input.pageId,
        ...(internalToken ? { "x-internal-token": internalToken } : {}),
      },
      body: form,
      redirect: "error",
      timeoutMs: PHOTO_TIMEOUT_MS,
      retryPolicy: "off",
      label: "social:facebook-photo-carousel:publish",
    },
  );
  return decodeResponse(response);
}

async function decodeResponse(response: Response): Promise<Record<string, unknown>> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    // The Python gateway returns 415 before invoking Meta; the request is safe to retry.
    if (response.status === 415) throw new Error("PHOTO_UPLOAD_REJECTED");
    const detail = body && typeof body === "object" ? (body as Record<string, unknown>).detail : null;
    if (detail === "META_TOKEN_INVALID" || detail === "META_PERMISSION_MISSING") throw new Error(detail);
    throw new Error("FACEBOOK_PHOTO_OPERATION_UNCONFIRMED");
  }
  return body && typeof body === "object" ? body as Record<string, unknown> : {};
}

export async function publishFacebookPagePhoto(input: {
  pageId: string;
  accessToken: string;
  caption: string;
  filename: string;
  contentType: "image/png";
  fileSize: number;
  body: Uint8Array;
}): Promise<Record<string, unknown>> {
  if (!/^\d+$/.test(input.pageId) || input.body.byteLength !== input.fileSize || input.fileSize <= 0 || input.fileSize > 10 * 1024 * 1024) {
    throw new Error("FACEBOOK_PHOTO_UPLOAD_RANGE_INVALID");
  }
  const runtime = await getAppRuntimeConfig();
  const internalToken = await getPreferredInternalToken();
  const response = await fetchWithResilience(
    `${runtime.pythonBackendUrl}${PHOTO_API}/publish`,
    {
      method: "POST",
      headers: {
        "Content-Type": input.contentType,
        "Content-Length": String(input.fileSize),
        "x-meta-access-token": input.accessToken,
        "x-meta-page-id": input.pageId,
        "x-meta-file-name": input.filename,
        "x-meta-content-type": input.contentType,
        "x-meta-file-size": String(input.fileSize),
        "x-meta-caption-base64": Buffer.from(input.caption, "utf8").toString("base64"),
        ...(internalToken ? { "x-internal-token": internalToken } : {}),
      },
      body: input.body as BodyInit,
      redirect: "error",
      timeoutMs: PHOTO_CAROUSEL_TIMEOUT_MS,
      retryPolicy: "off",
      label: "social:facebook-photo:publish",
    },
  );
  return decodeResponse(response);
}

export async function readFacebookPagePhoto(input: {
  pageId: string;
  photoId: string;
  accessToken: string;
}): Promise<Record<string, unknown>> {
  if (!/^\d+$/.test(input.pageId) || !/^\d+$/.test(input.photoId)) throw new Error("FACEBOOK_PHOTO_ID_INVALID");
  const runtime = await getAppRuntimeConfig();
  const internalToken = await getPreferredInternalToken();
  const response = await fetchWithResilience(
    `${runtime.pythonBackendUrl}${PHOTO_API}/status`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(internalToken ? { "x-internal-token": internalToken } : {}),
      },
      body: JSON.stringify({ page_id: input.pageId, photo_id: input.photoId, access_token: input.accessToken }),
      timeoutMs: 30_000,
      retryPolicy: "off",
      label: "social:facebook-photo:status",
    },
  );
  return decodeResponse(response);
}
