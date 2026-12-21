import { TRPCError } from "@trpc/server";
import { storagePresignGet } from "../storage";
import { canReadManagedStorageKey } from "./managedStorageAuthorizationService";

const MAX_SOCIAL_MEDIA_URL_TTL_SECONDS = 60 * 60;

function managedStorageKey(reference: string): string | null {
  try {
    const parsed = new URL(reference, "https://local.invalid");
    const prefix = parsed.pathname.startsWith("/api/storage/files/")
      ? "/api/storage/files/"
      : parsed.pathname.startsWith("/uploads/")
        ? "/uploads/"
        : null;
    if (!prefix) return null;
    return decodeURIComponent(parsed.pathname.slice(prefix.length)).replace(/^\/+/, "");
  } catch {
    return null;
  }
}

/** Resolve workspace-owned media to short-lived URLs the publishing provider can fetch. */
export async function resolveSocialMediaUrls(params: {
  mediaRefs: string[] | null | undefined;
  tenantId: string;
  userId: number;
}): Promise<string[] | undefined> {
  if (!params.mediaRefs?.length) return undefined;
  const resolved: string[] = [];

  for (const reference of params.mediaRefs) {
    const key = managedStorageKey(reference);
    if (!key) {
      const parsed = new URL(reference);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Social media URLs must use HTTP or HTTPS." });
      }
      resolved.push(reference);
      continue;
    }
    if (!await canReadManagedStorageKey(key, { tenantId: params.tenantId, userId: params.userId })) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Uploaded social media must belong to your workspace." });
    }
    const signed = await storagePresignGet(key, MAX_SOCIAL_MEDIA_URL_TTL_SECONDS);
    if (!signed) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "The current storage provider cannot create a temporary publishing link for this uploaded file.",
      });
    }
    resolved.push(signed.url);
  }

  return resolved;
}
