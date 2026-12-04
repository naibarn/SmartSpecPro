import { getAppRuntimeConfig, getPreferredInternalToken } from "./appRuntimeConfig";
import { fetchWithResilience } from "../_core/fetchWithResilience";

const PY_TIMEOUT_MS = 30_000;

export interface SocialPublishGatewayRequest {
  provider: string;
  pageId: string;
  targetPlatform?: "facebook" | "instagram" | "threads";
  instagramUserId?: string | null;
  accessToken: string;
  message?: string | null;
  link?: string | null;
  mediaUrls?: string[] | null;
  title?: string | null;
  description?: string | null;
  tags?: string[] | null;
  privacyStatus?: string | null;
  scheduledPublishTime?: number | null;
  publishAt?: string | null;
  videoMetadata?: {
    width?: number | null;
    height?: number | null;
    durationSeconds?: number | null;
  } | null;
}

export async function publishSocialContentViaPythonBackend(
  payload: SocialPublishGatewayRequest,
  timeoutMs: number = PY_TIMEOUT_MS,
): Promise<Response> {
  const runtime = await getAppRuntimeConfig();
  const internalToken = await getPreferredInternalToken();

  return fetchWithResilience(`${runtime.pythonBackendUrl}/api/internal/social/publish`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(internalToken ? { "x-internal-token": internalToken } : {}),
    },
    body: JSON.stringify({
      provider: payload.provider,
      page_id: payload.pageId,
      target_platform: payload.targetPlatform ?? "facebook",
      instagram_user_id: payload.instagramUserId ?? undefined,
      access_token: payload.accessToken,
      message: payload.message ?? undefined,
      link: payload.link ?? undefined,
      media_urls: payload.mediaUrls ?? [],
      title: payload.title ?? undefined,
      description: payload.description ?? undefined,
      tags: payload.tags ?? [],
      privacy_status: payload.privacyStatus ?? undefined,
      scheduled_publish_time: payload.scheduledPublishTime ?? undefined,
      publish_at: payload.publishAt ?? undefined,
      video_metadata: payload.videoMetadata ?? undefined,
    }),
    timeoutMs,
    retryPolicy: "off",
    label: "social:publish",
  });
}

export async function readPythonBackendError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") return data.detail;
    if (typeof data?.message === "string") return data.message;
    return JSON.stringify(data);
  } catch {
    return res.statusText || "Python backend request failed";
  }
}
