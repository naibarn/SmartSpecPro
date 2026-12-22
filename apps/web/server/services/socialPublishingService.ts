/**
 * Social Publishing service layer.
 *
 * Handles tenant-scoped publishing drafts, immediate publishing, scheduling,
 * cancellation, and history pagination for Meta Pages.
 */

import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, or, sql } from "drizzle-orm";

import { marketplaceProducts, socialPages, socialPosts, socialProviderConnections, uploadPostJobs, uploadPostProfiles, workerArtifacts, workerJobs } from "../../drizzle/schema";
import { type DrizzleDB, getDb } from "../db";
import { decrypt } from "./crypto";
import { auditLogger } from "./auditLogger";
import { verifyPageAccess } from "./socialAccessService";
import { publishSocialContentViaPythonBackend, readPythonBackendError } from "./socialPublishGateway";
import { validateLegacyCommercialPublish } from "./legacyComplianceService";
import { marketplaceOwnerTenantScope } from "./marketplaceTenantScope";
import { resolveFacebookPageScheduledAt } from "./facebookPageSchedule";
import { resolveSocialMediaUrls } from "./socialMediaUrlResolver";

export type SocialPublishingStatus =
  | "draft"
  | "scheduled"
  | "publishing"
  | "reconciling"
  | "needs_action"
  | "manual_handoff"
  | "published"
  | "failed";

export type SocialPublishingMediaType = "video" | "image" | "other";

export type SocialPublishingReadinessCode =
  | "ready"
  | "page_inactive"
  | "publishing_disabled"
  | "missing_page_access"
  | "expired_page_access"
  | "missing_provider_access"
  | "expired_provider_access";

export interface SocialPublishingReadiness {
  ready: boolean;
  code: SocialPublishingReadinessCode;
  message: string | null;
}

export interface SocialPublishingCalendarPost {
  id: number;
  gateway: "native" | "upload_post";
  channelId: string;
  channelName: string;
  provider: string;
  status: string;
  mediaType: SocialPublishingMediaType;
  contentType: "product_review" | "product_content" | "tip_knowledge" | "visual_entertainment" | "documentary" | "other" | null;
  mediaFormat: "multi_shot_video" | "split_screen_video" | "video_with_ad" | "video" | "image" | null;
  productName: string | null;
  mediaPreviewUrl: string | null;
  contentText: string | null;
  contentLink: string | null;
  scheduledAt: Date;
}

function metadataRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function metadataString(records: Record<string, unknown>[], keys: string[]): string | null {
  for (const record of records) {
    for (const key of keys) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) return value.trim().slice(0, 160);
    }
  }
  return null;
}

function calendarContentType(value: string | null): SocialPublishingCalendarPost["contentType"] {
  const normalized = value?.toLowerCase().replace(/[\s-]+/g, "_");
  if (!normalized) return null;
  if (["product_review", "review", "รีวิวสินค้า"].includes(normalized)) return "product_review";
  if (["product_content", "product_inspired", "content_from_product", "เนื้อหาจากสินค้า"].includes(normalized)) return "product_content";
  if (["tip_knowledge", "tips_knowledge", "knowledge", "educational", "ความรู้"].includes(normalized)) return "tip_knowledge";
  if (["visual_entertainment", "virtual_entertainment", "entertainment"].includes(normalized)) return "visual_entertainment";
  if (["documentary", "สารคดี"].includes(normalized)) return "documentary";
  if (["other", "อื่นๆ", "อื่น ๆ"].includes(normalized)) return "other";
  return null;
}

function calendarMediaType(source: string | null, mediaRefs: string[] | null, metadata: Record<string, unknown>): SocialPublishingMediaType {
  if (source === "marketplace_auto_review_reels") return "video";
  if (source === "marketplace_auto_review_photo_post") return "image";
  const nested = metadataRecord(metadata.snapshot);
  const mediaKind = metadataString([metadata, nested], ["mediaType", "mediaKind", "assetType"])?.toLowerCase();
  if (mediaKind === "video" || mediaKind === "reel") return "video";
  if (mediaKind === "image" || mediaKind === "photo") return "image";
  const mime = metadataString([metadata, nested], ["imageContentType", "contentType", "mimeType"])?.toLowerCase();
  if (mime?.startsWith("video/")) return "video";
  if (mime?.startsWith("image/")) return "image";
  for (const reference of mediaRefs ?? []) {
    const path = reference.split(/[?#]/, 1)[0]?.toLowerCase() ?? "";
    if (/\.(mp4|mov|m4v|webm)$/.test(path)) return "video";
    if (/\.(png|jpe?g|webp|gif|avif)$/.test(path)) return "image";
  }
  return "other";
}

function calendarAnnotations(metadataValue: unknown, source: string | null, mediaType: SocialPublishingMediaType) {
  const metadata = metadataRecord(metadataValue);
  const snapshot = metadataRecord(metadata.snapshot);
  const contentTypeValue = metadataString([metadata, snapshot], ["contentType", "contentMode", "creativeType", "contentTypeKey"]);
  const contentType = calendarContentType(contentTypeValue);
  const composition = metadataString([metadata, snapshot], ["compositionMode", "mediaFormat", "videoFormat"])?.toLowerCase();
  const mediaFormat = mediaType === "image"
    ? "image"
    : composition === "split_screen" || composition === "split_screen_video"
      ? "split_screen_video"
      : composition === "video_ad_overlay" || composition === "video_with_ad"
        ? "video_with_ad"
        : mediaType === "video" && (composition === "multi_shot_video" || composition === "multi_shot")
          ? "multi_shot_video"
          : mediaType === "video" ? "video" : null;
  const productName = metadataString([metadata, snapshot], ["productName", "productTitle", "productLabel"]);
  const productId = metadataString([metadata, snapshot], ["productId", "complianceProductRef"]);
  return { contentType, mediaFormat, productName, productId };
}

function safeCalendarMediaPreviewUrl(value: string | null, mediaType: SocialPublishingMediaType): string | null {
  if (!value || mediaType === "other") return null;
  const path = value.split(/[?#]/, 1)[0]?.toLowerCase() ?? "";
  const extensionPattern = mediaType === "image"
    ? /\.(png|jpe?g|webp|gif|avif)$/
    : /\.(mp4|mov|m4v|webm)$/;
  if (!extensionPattern.test(path)) return null;
  if (value.startsWith("/api/storage/files/")) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export interface SocialPublishingPageSummary {
  id: number;
  label: string;
  status: string;
  provider: string;
  pageName: string | null;
  pageCategory: string | null;
  providerPageId: string;
  instagramBusinessAccountId: string | null;
  instagramUsername: string | null;
  publishingReady: boolean;
  firstCommentReady: boolean;
  publishingIssueCode: SocialPublishingReadinessCode;
  publishingIssue: string | null;
}

export interface SocialPublishingPostSummary {
  id: number;
  pageId: number;
  pageName: string | null;
  provider: string;
  targetPlatform: "facebook" | "instagram" | "threads";
  status: SocialPublishingStatus;
  mediaType: SocialPublishingMediaType;
  source: string | null;
  autoReviewRunId: string | null;
  permalink: string | null;
  mediaPreviewUrl: string | null;
  contentText: string | null;
  contentLink: string | null;
  mediaRefs: string[] | null;
  providerPostId: string | null;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SocialPublishingListResponse {
  items: SocialPublishingPostSummary[];
  nextCursor: string | null;
  hasMore: boolean;
}

interface PublishingPostContext {
  post: {
    id: number;
    tenantId: string;
    pageId: number;
    providerPostId: string | null;
    status: SocialPublishingStatus | string;
    contentText: string | null;
    contentLink: string | null;
    mediaRefs: string[] | null;
    metadata: Record<string, unknown> | null;
    scheduledAt: Date | null;
    publishedAt: Date | null;
    errorMessage: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  page: {
    id: number;
    tenantId: string;
    providerPageId: string;
    provider: string;
    pageName: string | null;
    pageCategory: string | null;
    status: string;
    selectedForPublishing: boolean;
    encryptedAccessToken: string | null;
    encryptedRefreshToken: string | null;
    encryptedPageAccessToken: string | null;
    tokenExpiresAt: Date | null;
    connectionTokenExpiresAt: Date | null;
    pageMetadata?: Record<string, unknown> | null;
    grantedScopes?: string[] | null;
    connectionMetadata?: Record<string, unknown> | null;
  };
}

function normalizePublishingStatus(status: string | null | undefined): SocialPublishingStatus {
  switch (status) {
    case "scheduled":
    case "published":
    case "failed":
      return status;
    case "draft":
    default:
      return "draft";
  }
}

const AUTO_REVIEW_SOURCES = [
  "marketplace_auto_review_reels",
  "marketplace_auto_review_photo_post",
] as const;

function jsonText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function safeSocialPermalink(value: unknown): string | null {
  const candidate = jsonText(value);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || !["facebook.com", "www.facebook.com", "m.facebook.com", "fb.watch", "instagram.com", "www.instagram.com", "threads.net", "www.threads.net"].includes(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function photoPreviewUrl(metadata: Record<string, unknown>, tenantId: string): string | null {
  const runId = jsonText(metadata.autoReviewRunId);
  const storageKey = jsonText(metadata.imageStorageKey);
  const variant = jsonText(metadata.selectedPhotoVariant);
  if (!runId || !storageKey || !["caption_source", "character_reference", "product_reference"].includes(variant ?? "")) return null;
  const safePart = (value: string) => value.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 100);
  const prefix = `marketplace-auto-review/${safePart(tenantId)}/${safePart(runId)}/media/image/`;
  const name = storageKey.startsWith(prefix) ? storageKey.slice(prefix.length) : "";
  if (!/^social-post-[a-zA-Z0-9_-]+-[a-z_]+-[a-f0-9]{64}\.png$/.test(name) || !name.includes(`-${variant}-`)) return null;
  return `/api/storage/files/${storageKey.split("/").map(encodeURIComponent).join("/")}`;
}

export function resolveSocialPublishingPostStatus(input: {
  status: string | null | undefined;
  providerPostId: string | null;
  metadata: unknown;
}): SocialPublishingStatus {
  const metadata = input.metadata && typeof input.metadata === "object" && !Array.isArray(input.metadata)
    ? input.metadata as Record<string, unknown>
    : {};
  const source = jsonText(metadata.source);
  const isAutoReview = AUTO_REVIEW_SOURCES.includes(source as typeof AUTO_REVIEW_SOURCES[number]);
  const publicationState = jsonText(metadata.videoPublicationStatus) ?? jsonText(metadata.photoPublicationStatus);
  const manuallyPosted = metadata.manualPost && typeof metadata.manualPost === "object" && !Array.isArray(metadata.manualPost)
    ? jsonText((metadata.manualPost as Record<string, unknown>).method) === "manual"
    : false;

  const snapshot = metadata.snapshot && typeof metadata.snapshot === "object" && !Array.isArray(metadata.snapshot)
    ? metadata.snapshot as Record<string, unknown>
    : {};
  const isManualHandoff = (metadata.manualHandoff && typeof metadata.manualHandoff === "object") ||
    (isAutoReview && snapshot.affiliateMode === "manual_native") ||
    (input.status !== "published" && metadata.affiliateLinkStatus === "manual_handoff");
  if (isManualHandoff) {
    return "manual_handoff";
  }
  if (isAutoReview && manuallyPosted && publicationState === "published") return "published";
  if (isAutoReview && (publicationState === "needs_connection" || publicationState === "needs_user_action")) return "needs_action";
  if (isAutoReview && publicationState === "reconciling") return "reconciling";
  if (isAutoReview && ["queued", "preflight", "token_check", "uploading", "processing", "publish_requested"].includes(publicationState ?? "")) return "publishing";
  if (isAutoReview && input.status === "published" && !input.providerPostId) return "reconciling";
  return normalizePublishingStatus(input.status);
}

function toSummaryRow(row: {
  id: number;
  pageId: number;
  pageName: string | null;
  provider: string | null;
  status: string;
  metadata?: Record<string, unknown> | null;
  pageTenantId?: string | null;
  contentText: string | null;
  contentLink: string | null;
  mediaRefs: string[] | null;
  providerPostId: string | null;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}): SocialPublishingPostSummary {
  const metadata = row.metadata ?? {};
  const snapshot = metadata.snapshot && typeof metadata.snapshot === "object" && !Array.isArray(metadata.snapshot)
    ? metadata.snapshot as Record<string, unknown>
    : {};
  const source = jsonText(metadata.source);
  const mediaType: SocialPublishingMediaType = source === "marketplace_auto_review_reels"
    ? "video"
    : source === "marketplace_auto_review_photo_post"
      ? "image"
      : "other";
  return {
    id: row.id,
    pageId: row.pageId,
    pageName: row.pageName,
    provider: row.provider ?? "meta",
    targetPlatform: metadata.targetPlatform === "threads" || snapshot.targetPlatform === "threads"
      ? "threads"
      : metadata.targetPlatform === "instagram" || snapshot.targetPlatform === "instagram" ? "instagram" : "facebook",
    status: resolveSocialPublishingPostStatus({ status: row.status, providerPostId: row.providerPostId, metadata }),
    mediaType,
    source,
    autoReviewRunId: jsonText(metadata.autoReviewRunId),
    permalink: safeSocialPermalink(metadata.permalink),
    mediaPreviewUrl: mediaType === "image" && row.pageTenantId ? photoPreviewUrl(metadata, row.pageTenantId) : null,
    contentText: row.contentText,
    contentLink: row.contentLink,
    mediaRefs: row.mediaRefs,
    providerPostId: row.providerPostId,
    scheduledAt: row.scheduledAt,
    publishedAt: row.publishedAt,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function parsePublishingPostCursor(cursor?: string | null): { createdAt: Date; id: number | null } | null {
  if (!cursor) return null;
  const separator = cursor.lastIndexOf("|");
  const hasId = separator > 0;
  const datePart = hasId ? cursor.slice(0, separator) : cursor;
  const parsed = new Date(datePart);
  if (Number.isNaN(parsed.getTime())) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid cursor value",
    });
  }
  const id = hasId ? Number(cursor.slice(separator + 1)) : null;
  if (hasId && (!Number.isSafeInteger(id) || Number(id) <= 0)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid cursor value" });
  }
  return { createdAt: parsed, id };
}

function parseScheduledAt(scheduledAt: string): Date {
  const parsed = new Date(scheduledAt);
  if (Number.isNaN(parsed.getTime())) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid scheduledAt value",
    });
  }

  const now = Date.now();
  const minimum = now + 10 * 60 * 1000;
  const maximum = now + 30 * 24 * 60 * 60 * 1000;
  const timestamp = parsed.getTime();

  if (timestamp < minimum) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "scheduledAt must be at least 10 minutes in the future",
    });
  }
  if (timestamp > maximum) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "scheduledAt cannot be more than 30 days in the future",
    });
  }

  return parsed;
}

function extractProviderPostId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const data = payload as Record<string, unknown>;

  for (const key of ["provider_post_id", "providerPostId", "post_id", "postId", "id"]) {
    const value = data[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }

  const result = data.result;
  if (result && typeof result === "object") {
    const nested = extractProviderPostId(result);
    if (nested) return nested;
  }

  return null;
}

function resolvePublishingAccessToken(context: PublishingPostContext): string | null {
  const encrypted = context.page.provider === "meta"
    ? context.page.encryptedPageAccessToken
    : context.page.encryptedAccessToken;
  if (!encrypted) return null;
  return decrypt(encrypted) || null;
}

function resolvePagePublishingReadiness(context: {
  provider: string;
  status: string;
  selectedForPublishing: boolean;
  encryptedAccessToken: string | null;
  encryptedPageAccessToken: string | null;
  tokenExpiresAt: Date | null;
  connectionTokenExpiresAt: Date | null;
  pageMetadata?: Record<string, unknown> | null;
  grantedScopes?: string[] | null;
  connectionMetadata?: Record<string, unknown> | null;
}): SocialPublishingReadiness {
  if (context.status !== "active") {
    return {
      ready: false,
      code: "page_inactive",
      message: "Page is not active",
    };
  }

  if (!context.selectedForPublishing) {
    return {
      ready: false,
      code: "publishing_disabled",
      message: "Page is not enabled for publishing",
    };
  }

  const accessTokenMissing = context.provider === "meta"
    ? !context.encryptedPageAccessToken
    : !context.encryptedAccessToken;
  if (accessTokenMissing) {
    return {
      ready: false,
      code: context.provider === "meta" ? "missing_page_access" : "missing_provider_access",
      message: context.provider === "meta"
        ? "Facebook Page access is missing. Reconnect the Page before auto-posting."
        : `${context.provider} access token is missing. Reconnect the account before auto-posting.`,
    };
  }

  if (context.provider === "meta") {
    const pageMetadata = context.pageMetadata ?? {};
    const connectionMetadata = context.connectionMetadata ?? {};
    if (
      connectionMetadata.permissionVerificationStatus !== "verified" ||
      !(context.grantedScopes ?? []).includes("pages_manage_posts") ||
      !(context.grantedScopes ?? []).includes("pages_read_engagement") ||
      !(context.grantedScopes ?? []).includes("pages_show_list")
    ) {
      return {
        ready: false,
        code: "missing_page_access",
        message: "Reconnect Meta and grant Pages publishing permission. Current permissions have not been verified.",
      };
    }
    if (pageMetadata.canCreateContent !== true) {
      return {
        ready: false,
        code: "missing_page_access",
        message: "This Facebook Page does not grant the CREATE_CONTENT task. Choose another Page or update Page access.",
      };
    }
  }

  const tokenExpiresAt = context.provider === "meta"
    ? context.tokenExpiresAt
    : context.connectionTokenExpiresAt;
  if (tokenExpiresAt && tokenExpiresAt <= new Date()) {
    return {
      ready: false,
      code: context.provider === "meta" ? "expired_page_access" : "expired_provider_access",
      message: context.provider === "meta"
        ? "Facebook Page access has expired. Reconnect the Page before auto-posting."
        : `${context.provider} access token has expired. Reconnect the account before auto-posting.`,
    };
  }

  return {
    ready: true,
    code: "ready",
    message: null,
  };
}

function assertPagePublishingReady(context: PublishingPostContext): void {
  const readiness = resolvePagePublishingReadiness(context.page);
  if (!readiness.ready) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: readiness.message || "Page is not ready for publishing",
    });
  }
}

async function resolveDb(db?: DrizzleDB | null): Promise<DrizzleDB> {
  return db ?? getDb();
}

async function loadPostContext(
  postId: number,
  tenantId: string,
  userId: number,
): Promise<PublishingPostContext> {
  const db = await resolveDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  }

  const rows = await db
    .select({
      id: socialPosts.id,
      tenantId: socialPosts.tenantId,
      pageId: socialPosts.pageId,
      providerPostId: socialPosts.providerPostId,
      status: socialPosts.status,
      contentText: socialPosts.contentText,
      contentLink: socialPosts.contentLink,
      mediaRefs: socialPosts.mediaRefs,
      metadata: socialPosts.metadata,
      scheduledAt: socialPosts.scheduledAt,
      publishedAt: socialPosts.publishedAt,
      errorMessage: socialPosts.errorMessage,
      createdAt: socialPosts.createdAt,
      updatedAt: socialPosts.updatedAt,
      pageTenantId: socialPages.tenantId,
      providerPageId: socialPages.providerPageId,
      provider: socialProviderConnections.provider,
      pageName: socialPages.pageName,
      pageCategory: socialPages.pageCategory,
      pageStatus: socialPages.status,
      selectedForPublishing: socialPages.selectedForPublishing,
      encryptedAccessToken: socialProviderConnections.encryptedAccessToken,
      encryptedRefreshToken: socialProviderConnections.encryptedRefreshToken,
      encryptedPageAccessToken: socialPages.encryptedPageAccessToken,
      tokenExpiresAt: socialPages.tokenExpiresAt,
      pageMetadata: socialPages.metadata,
      connectionTokenExpiresAt: socialProviderConnections.tokenExpiresAt,
      grantedScopes: socialProviderConnections.grantedScopes,
      connectionMetadata: socialProviderConnections.metadata,
    })
    .from(socialPosts)
    .innerJoin(socialPages, eq(socialPosts.pageId, socialPages.id))
    .innerJoin(socialProviderConnections, eq(socialPages.connectionId, socialProviderConnections.id))
    .where(
      and(
        eq(socialPosts.id, postId),
        eq(socialPosts.tenantId, tenantId),
        eq(socialPages.tenantId, tenantId),
        eq(socialProviderConnections.tenantId, tenantId),
        eq(socialProviderConnections.userId, userId),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Post not found",
    });
  }

  return {
    post: {
      id: row.id,
      tenantId: row.tenantId,
      pageId: row.pageId,
      providerPostId: row.providerPostId,
      status: row.status,
      contentText: row.contentText,
      contentLink: row.contentLink,
      mediaRefs: row.mediaRefs ?? null,
      metadata: row.metadata ?? null,
      scheduledAt: row.scheduledAt,
      publishedAt: row.publishedAt,
      errorMessage: row.errorMessage,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
    page: {
      id: row.pageId,
      tenantId: row.pageTenantId,
      providerPageId: row.providerPageId,
      provider: row.provider,
      pageName: row.pageName,
      pageCategory: row.pageCategory,
      status: row.pageStatus,
      selectedForPublishing: row.selectedForPublishing,
      encryptedAccessToken: row.encryptedAccessToken,
      encryptedRefreshToken: row.encryptedRefreshToken,
      encryptedPageAccessToken: row.encryptedPageAccessToken,
      tokenExpiresAt: row.tokenExpiresAt,
      connectionTokenExpiresAt: row.connectionTokenExpiresAt,
      pageMetadata: row.pageMetadata,
      grantedScopes: row.grantedScopes,
      connectionMetadata: row.connectionMetadata,
    },
  };
}

export async function listPublishingPages(
  tenantId: string,
  userId: number,
  options: { includeUnselected?: boolean; includeInactive?: boolean } = {},
): Promise<SocialPublishingPageSummary[]> {
  const db = await resolveDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  }

  const pageConditions = [
    eq(socialPages.tenantId, tenantId),
    eq(socialProviderConnections.tenantId, tenantId),
    eq(socialProviderConnections.userId, userId),
  ];
  if (!options.includeUnselected) pageConditions.push(eq(socialPages.selectedForPublishing, true));
  if (!options.includeInactive) pageConditions.push(eq(socialPages.status, "active"));

  const rows = await db
    .select({
      id: socialPages.id,
      providerPageId: socialPages.providerPageId,
      provider: socialProviderConnections.provider,
      pageName: socialPages.pageName,
      pageCategory: socialPages.pageCategory,
      status: socialPages.status,
      selectedForPublishing: socialPages.selectedForPublishing,
      encryptedAccessToken: socialProviderConnections.encryptedAccessToken,
      encryptedPageAccessToken: socialPages.encryptedPageAccessToken,
      tokenExpiresAt: socialPages.tokenExpiresAt,
      connectionTokenExpiresAt: socialProviderConnections.tokenExpiresAt,
      pageMetadata: socialPages.metadata,
      grantedScopes: socialProviderConnections.grantedScopes,
      connectionMetadata: socialProviderConnections.metadata,
    })
    .from(socialPages)
    .innerJoin(socialProviderConnections, eq(socialPages.connectionId, socialProviderConnections.id))
    .where(and(...pageConditions))
    .orderBy(asc(socialPages.pageName), asc(socialPages.id));

  return rows.map((row) => {
    const readiness = resolvePagePublishingReadiness(row);
    const instagramAccount = row.pageMetadata?.instagramBusinessAccount && typeof row.pageMetadata.instagramBusinessAccount === "object"
      ? row.pageMetadata.instagramBusinessAccount as Record<string, unknown>
      : {};
    return {
      id: row.id,
      label: row.pageName || `Page ${row.providerPageId}`,
      status: row.status,
      provider: row.provider,
      pageName: row.pageName,
      pageCategory: row.pageCategory,
      providerPageId: row.providerPageId,
      instagramBusinessAccountId: typeof instagramAccount.id === "string" ? instagramAccount.id : null,
      instagramUsername: typeof instagramAccount.username === "string" ? instagramAccount.username : null,
      publishingReady: readiness.ready,
      firstCommentReady: readiness.ready && row.connectionMetadata?.permissionVerificationStatus === "verified" && Array.isArray(row.grantedScopes) && row.grantedScopes.includes("pages_manage_engagement"),
      publishingIssueCode: readiness.code,
      publishingIssue: readiness.message,
    };
  });
}

export function listPublishingCalendarPages(
  tenantId: string,
  userId: number,
): Promise<SocialPublishingPageSummary[]> {
  return listPublishingPages(tenantId, userId, {
    includeUnselected: true,
    includeInactive: true,
  });
}

export async function listPublishingHistoryPages(tenantId: string, userId: number): Promise<Array<{ id: number; label: string; pageName: string | null }>> {
  const db = await resolveDb();
  if (!db) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
  }
  const rows = await db
    .selectDistinct({ id: socialPages.id, pageName: socialPages.pageName, providerPageId: socialPages.providerPageId })
    .from(socialPosts)
    .innerJoin(socialPages, eq(socialPosts.pageId, socialPages.id))
    .innerJoin(socialProviderConnections, eq(socialPages.connectionId, socialProviderConnections.id))
    .where(and(
      eq(socialPosts.tenantId, tenantId),
      eq(socialPages.tenantId, tenantId),
      eq(socialProviderConnections.tenantId, tenantId),
      eq(socialProviderConnections.userId, userId),
      inArray(socialProviderConnections.provider, ["meta", "threads"]),
    ))
    .orderBy(asc(socialPages.pageName), asc(socialPages.id));
  return rows.map(row => ({
    id: row.id,
    pageName: row.pageName,
    label: row.pageName || `Page ${row.providerPageId}`,
  }));
}

export interface PublishingHistoryCount {
  videoCount: number;
  imageCount: number;
  total: number;
}

export interface PublishingHistoryPageCount extends PublishingHistoryCount {
  pageId: number;
  pageName: string;
}

export interface PublishingHistoryDailyCount extends PublishingHistoryCount {
  date: string;
  byPage: PublishingHistoryPageCount[];
}

export interface PublishingHistorySummary {
  historyTotalCount: number;
  statusCounts: Record<SocialPublishingStatus, number>;
  allTime: PublishingHistoryCount;
  allTimeByPage: PublishingHistoryPageCount[];
  period: PublishingHistoryCount;
  daily: PublishingHistoryDailyCount[];
}

type PublishingHistoryRawCount = {
  page_id: number;
  page_name: string | null;
  video_count: string | number;
  image_count: string | number;
};

function parseHistoryDate(value: string, fieldName: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: `Invalid ${fieldName} value` });
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new TRPCError({ code: "BAD_REQUEST", message: `Invalid ${fieldName} value` });
  }
  return value;
}

function historyCount(videoValue: string | number, imageValue: string | number): PublishingHistoryCount {
  const videoCount = Math.max(0, Number(videoValue) || 0);
  const imageCount = Math.max(0, Number(imageValue) || 0);
  return { videoCount, imageCount, total: videoCount + imageCount };
}

export async function getPublishingHistorySummary(input: {
  tenantId: string;
  userId: number;
  pageId?: number;
  dateFrom: string;
  dateTo: string;
  timezone: string;
}): Promise<PublishingHistorySummary> {
  const dateFrom = parseHistoryDate(input.dateFrom, "dateFrom");
  const dateTo = parseHistoryDate(input.dateTo, "dateTo");
  if (dateFrom > dateTo) throw new TRPCError({ code: "BAD_REQUEST", message: "dateFrom must not be after dateTo" });
  if ((new Date(`${dateTo}T00:00:00.000Z`).getTime() - new Date(`${dateFrom}T00:00:00.000Z`).getTime()) / 86_400_000 > 365) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "History date range cannot exceed 366 days" });
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone: input.timezone }).format(new Date());
  } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid timezone value" });
  }

  const db = await resolveDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
  const pageFilter = input.pageId ? sql`AND p."pageId" = ${input.pageId}` : sql``;
  const sourceWhere = sql`p."tenantId" = ${input.tenantId}
    AND sp."tenantId" = p."tenantId"
    AND pc."tenantId" = p."tenantId"
    AND pc."userId" = ${input.userId}
    AND pc."provider" IN ('meta', 'threads')
    AND p."status" = 'published'
    AND p."publishedAt" IS NOT NULL
    AND (
      p."providerPostId" IS NOT NULL
      OR p."metadata"->'manualPost'->>'method' = 'manual'
    )
    AND p."metadata"->>'source' IN ('marketplace_auto_review_reels', 'marketplace_auto_review_photo_post')
    ${pageFilter}`;
  const allTimeRows = await db.execute(sql<PublishingHistoryRawCount[]>`
    SELECT p."pageId" AS page_id,
      COALESCE(sp."pageName", 'Page ' || p."pageId"::text) AS page_name,
      COUNT(*) FILTER (WHERE p."metadata"->>'source' = 'marketplace_auto_review_reels')::text AS video_count,
      COUNT(*) FILTER (WHERE p."metadata"->>'source' = 'marketplace_auto_review_photo_post')::text AS image_count
    FROM "social_posts" p
    JOIN "social_pages" sp ON sp.id = p."pageId"
    JOIN "social_provider_connections" pc ON pc.id = sp."connectionId"
    WHERE ${sourceWhere}
    GROUP BY p."pageId", sp."pageName"
    ORDER BY sp."pageName" ASC, p."pageId" ASC
  `);
  const dailyRows = await db.execute(sql<Array<PublishingHistoryRawCount & { post_day: string }>>`
    SELECT TO_CHAR(p."publishedAt" AT TIME ZONE ${input.timezone}, 'YYYY-MM-DD') AS post_day,
      p."pageId" AS page_id,
      COALESCE(sp."pageName", 'Page ' || p."pageId"::text) AS page_name,
      COUNT(*) FILTER (WHERE p."metadata"->>'source' = 'marketplace_auto_review_reels')::text AS video_count,
      COUNT(*) FILTER (WHERE p."metadata"->>'source' = 'marketplace_auto_review_photo_post')::text AS image_count
    FROM "social_posts" p
    JOIN "social_pages" sp ON sp.id = p."pageId"
    JOIN "social_provider_connections" pc ON pc.id = sp."connectionId"
    WHERE ${sourceWhere}
      AND p."publishedAt" >= (${dateFrom}::date::timestamp AT TIME ZONE ${input.timezone})
      AND p."publishedAt" < ((${dateTo}::date + 1)::timestamp AT TIME ZONE ${input.timezone})
    GROUP BY post_day, p."pageId", sp."pageName"
    ORDER BY post_day DESC, sp."pageName" ASC, p."pageId" ASC
  `);
  const historyRows = await db.execute(sql<Array<{
    history_total: string | number;
    draft_count: string | number;
    scheduled_count: string | number;
    publishing_count: string | number;
    reconciling_count: string | number;
    needs_action_count: string | number;
    manual_handoff_count: string | number;
    published_count: string | number;
    failed_count: string | number;
  }>>`
    WITH tenant_posts AS (
      SELECT p."status", p."providerPostId", p."metadata",
        CASE
          WHEN p."metadata"->>'source' IN ('marketplace_auto_review_reels', 'marketplace_auto_review_photo_post')
            AND (
              json_typeof(p."metadata"->'manualHandoff') = 'object'
              OR p."metadata"->'snapshot'->>'affiliateMode' = 'manual_native'
              OR (p."status" <> 'published' AND p."metadata"->>'affiliateLinkStatus' = 'manual_handoff')
            ) THEN 'manual_handoff'
          WHEN p."metadata"->>'source' IN ('marketplace_auto_review_reels', 'marketplace_auto_review_photo_post')
            AND COALESCE(p."metadata"->>'videoPublicationStatus', p."metadata"->>'photoPublicationStatus') IN ('needs_connection', 'needs_user_action') THEN 'needs_action'
          WHEN p."metadata"->>'source' IN ('marketplace_auto_review_reels', 'marketplace_auto_review_photo_post')
            AND (
              COALESCE(p."metadata"->>'videoPublicationStatus', p."metadata"->>'photoPublicationStatus') = 'reconciling'
              OR (
                p."status" = 'published'
                AND p."providerPostId" IS NULL
                AND COALESCE(p."metadata"->'manualPost'->>'method', '') <> 'manual'
              )
            ) THEN 'reconciling'
          WHEN p."metadata"->>'source' IN ('marketplace_auto_review_reels', 'marketplace_auto_review_photo_post')
            AND COALESCE(p."metadata"->>'videoPublicationStatus', p."metadata"->>'photoPublicationStatus') IN ('queued', 'preflight', 'token_check', 'uploading', 'processing', 'publish_requested') THEN 'publishing'
          WHEN p."status" IN ('draft', 'scheduled', 'published', 'failed') THEN p."status"
          ELSE 'draft'
        END AS display_status
      FROM "social_posts" p
      JOIN "social_pages" sp ON sp.id = p."pageId"
      JOIN "social_provider_connections" pc ON pc.id = sp."connectionId"
      WHERE p."tenantId" = ${input.tenantId}
        AND sp."tenantId" = p."tenantId"
        AND pc."tenantId" = p."tenantId"
        AND pc."userId" = ${input.userId}
        ${input.pageId ? sql`AND p."pageId" = ${input.pageId}` : sql``}
    )
    SELECT COUNT(*)::text AS history_total,
      COUNT(*) FILTER (WHERE display_status = 'draft')::text AS draft_count,
      COUNT(*) FILTER (WHERE display_status = 'scheduled')::text AS scheduled_count,
      COUNT(*) FILTER (WHERE display_status = 'publishing')::text AS publishing_count,
      COUNT(*) FILTER (WHERE display_status = 'reconciling')::text AS reconciling_count,
      COUNT(*) FILTER (WHERE display_status = 'needs_action')::text AS needs_action_count,
      COUNT(*) FILTER (WHERE display_status = 'manual_handoff')::text AS manual_handoff_count,
      COUNT(*) FILTER (WHERE display_status = 'published')::text AS published_count,
      COUNT(*) FILTER (WHERE display_status = 'failed')::text AS failed_count
    FROM tenant_posts
  `);

  const allTimeByPage = allTimeRows.map(row => {
    const counts = historyCount(row.video_count, row.image_count);
    return { pageId: row.page_id, pageName: row.page_name || `Page ${row.page_id}`, ...counts };
  });
  const dailyMap = new Map<string, PublishingHistoryDailyCount>();
  for (const row of dailyRows) {
    const pageCounts = historyCount(row.video_count, row.image_count);
    let day = dailyMap.get(row.post_day);
    if (!day) {
      day = { date: row.post_day, videoCount: 0, imageCount: 0, total: 0, byPage: [] };
      dailyMap.set(row.post_day, day);
    }
    day.videoCount += pageCounts.videoCount;
    day.imageCount += pageCounts.imageCount;
    day.total += pageCounts.total;
    day.byPage.push({ pageId: row.page_id, pageName: row.page_name || `Page ${row.page_id}`, ...pageCounts });
  }
  const history = historyRows[0];
  return {
    historyTotalCount: Math.max(0, Number(history?.history_total) || 0),
    statusCounts: {
      draft: Math.max(0, Number(history?.draft_count) || 0),
      scheduled: Math.max(0, Number(history?.scheduled_count) || 0),
      publishing: Math.max(0, Number(history?.publishing_count) || 0),
      reconciling: Math.max(0, Number(history?.reconciling_count) || 0),
      needs_action: Math.max(0, Number(history?.needs_action_count) || 0),
      manual_handoff: Math.max(0, Number(history?.manual_handoff_count) || 0),
      published: Math.max(0, Number(history?.published_count) || 0),
      failed: Math.max(0, Number(history?.failed_count) || 0),
    },
    allTime: allTimeByPage.reduce((total, page) => ({
      videoCount: total.videoCount + page.videoCount,
      imageCount: total.imageCount + page.imageCount,
      total: total.total + page.total,
    }), { videoCount: 0, imageCount: 0, total: 0 }),
    allTimeByPage,
    period: Array.from(dailyMap.values()).reduce((total, day) => ({
      videoCount: total.videoCount + day.videoCount,
      imageCount: total.imageCount + day.imageCount,
      total: total.total + day.total,
    }), { videoCount: 0, imageCount: 0, total: 0 }),
    daily: Array.from(dailyMap.values()),
  };
}

export async function createPublishingDraft(params: {
  tenantId: string;
  userId: number;
  pageId: number;
  targetPlatform?: "facebook" | "instagram" | "threads";
  contentText?: string | null;
  contentLink?: string | null;
  mediaRefs?: string[] | null;
  complianceProductRef?: string | null;
}): Promise<SocialPublishingPostSummary> {
  const page = await verifyPageAccess(params.pageId, params.userId, params.tenantId, params.tenantId);
  if (page.status !== "active") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Page is not active",
    });
  }
  if (!page.selectedForPublishing) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Page is not enabled for publishing",
    });
  }

  const contentText = (params.contentText ?? "").trim();
  const targetPlatform = page.provider === "threads" ? "threads" : (params.targetPlatform ?? "facebook");
  const mediaRefs = (params.mediaRefs ?? [])
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => value.length > 0);

  if (page.provider === "meta" && targetPlatform === "facebook" && !contentText && mediaRefs.length === 0) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Post content is required for Meta publishing",
    });
  }
  if (page.provider !== "meta" && page.provider !== "threads" && mediaRefs.length === 0) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `At least one media URL is required for ${page.provider} publishing`,
    });
  }

  const db = await resolveDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  }

  let complianceMetadata: Record<string, unknown> | null = null;
  const complianceProductRef = params.complianceProductRef?.trim() || null;
  if (complianceProductRef) {
    const [ownedProduct] = await db.select({ id: marketplaceProducts.id })
      .from(marketplaceProducts)
      .where(and(
        eq(marketplaceProducts.id, complianceProductRef),
        eq(marketplaceProducts.userId, params.userId),
        marketplaceOwnerTenantScope(marketplaceProducts.tenantId, params.tenantId),
      ))
      .limit(1);
    if (!ownedProduct) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Selected marketplace product was not found in this workspace." });
    }
    complianceMetadata = {
      source: "manual_social_publishing",
      complianceProductRef: ownedProduct.id,
      isCommercial: true,
    };
  }

  const now = new Date();
  const inserted = await db
    .insert(socialPosts)
    .values({
      tenantId: params.tenantId,
      pageId: params.pageId,
      status: "draft",
      contentText: contentText || null,
      contentLink: params.contentLink ?? null,
      mediaRefs: mediaRefs.length > 0 ? mediaRefs : null,
      metadata: {
        ...(complianceMetadata ?? {}),
        targetPlatform,
      },
      createdByUserId: params.userId,
      errorMessage: null,
      scheduledAt: null,
      publishedAt: null,
      updatedAt: now,
    })
    .returning({
      id: socialPosts.id,
      pageId: socialPosts.pageId,
      providerPostId: socialPosts.providerPostId,
      status: socialPosts.status,
      contentText: socialPosts.contentText,
      contentLink: socialPosts.contentLink,
      mediaRefs: socialPosts.mediaRefs,
      metadata: socialPosts.metadata,
      scheduledAt: socialPosts.scheduledAt,
      publishedAt: socialPosts.publishedAt,
      errorMessage: socialPosts.errorMessage,
      createdAt: socialPosts.createdAt,
      updatedAt: socialPosts.updatedAt,
    });

  const row = inserted[0];
  if (!row) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Failed to create draft",
    });
  }

  auditLogger.log({
    eventType: "social_publishing_draft_created",
    userId: params.userId,
    metadata: {
      tenantId: params.tenantId,
      pageId: params.pageId,
      postId: row.id,
      contentLength: contentText.length,
      mediaRefCount: mediaRefs.length,
    },
  });

  return toSummaryRow({
    ...row,
    pageName: page.pageName,
    provider: page.provider,
  });
}

export async function publishPublishingPostNow(params: {
  tenantId: string;
  userId: number;
  postId: number;
}): Promise<SocialPublishingPostSummary> {
  const context = await loadPostContext(params.postId, params.tenantId, params.userId);
  const targetPlatform = context.page.provider === "threads"
    ? "threads"
    : context.post.metadata?.targetPlatform === "instagram" ? "instagram" : "facebook";
  if (normalizePublishingStatus(context.post.status) === "published") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Post is already published",
    });
  }
  if (!context.page.selectedForPublishing) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Page is not enabled for publishing",
    });
  }
  if (context.page.status !== "active") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Page is not active",
    });
  }
  assertPagePublishingReady(context);

  await validateLegacyCommercialPublish({
    tenantId: params.tenantId,
    userId: params.userId,
    entityRef: `social-post:${context.post.id}`,
    platform: targetPlatform,
    contentText: context.post.contentText,
    contentLink: context.post.contentLink,
    mediaRefs: context.post.mediaRefs,
    metadata: context.post.metadata,
    updatedAt: context.post.updatedAt,
  });

  const accessToken = resolvePublishingAccessToken(context);
  if (!accessToken) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: context.page.provider === "meta"
        ? "Failed to decrypt page access token"
        : "Failed to decrypt provider access token",
    });
  }

  const db = await resolveDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  }

  const now = new Date();
  const pageMetadata = context.page.pageMetadata && typeof context.page.pageMetadata === "object"
    ? context.page.pageMetadata
    : {};
  const instagramBusinessAccount = pageMetadata.instagramBusinessAccount && typeof pageMetadata.instagramBusinessAccount === "object"
    ? pageMetadata.instagramBusinessAccount as Record<string, unknown>
    : {};
  try {
    const providerMediaUrls = await resolveSocialMediaUrls({
      mediaRefs: context.post.mediaRefs,
      tenantId: params.tenantId,
      userId: params.userId,
    });
    const response = await publishSocialContentViaPythonBackend({
      provider: context.page.provider,
      pageId: context.page.providerPageId,
      targetPlatform,
      instagramUserId: typeof instagramBusinessAccount.id === "string" ? instagramBusinessAccount.id : null,
      accessToken,
      message: context.post.contentText || undefined,
      link: context.post.contentLink || undefined,
      mediaUrls: providerMediaUrls,
      title: context.post.contentText || undefined,
      description: context.post.contentText || undefined,
      timeoutMs: targetPlatform === "instagram" || targetPlatform === "threads" ? 180_000 : undefined,
    });

    if (!response.ok) {
      const detail = await readPythonBackendError(response);
      await db
        .update(socialPosts)
        .set({
          status: "failed",
          errorMessage: detail,
          updatedAt: now,
        })
        .where(and(eq(socialPosts.id, params.postId), eq(socialPosts.tenantId, params.tenantId)));

      auditLogger.log({
        eventType: "social_publishing_publish_failed",
        userId: params.userId,
        metadata: {
          tenantId: params.tenantId,
          pageId: context.page.id,
          postId: params.postId,
          errorMessage: detail,
        },
      });

      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: detail || "Failed to publish post",
      });
    }

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const providerPostId = extractProviderPostId(payload);

    await db
      .update(socialPosts)
      .set({
        status: "published",
        providerPostId,
        publishedAt: now,
        errorMessage: null,
        updatedAt: now,
      })
      .where(and(eq(socialPosts.id, params.postId), eq(socialPosts.tenantId, params.tenantId)));

    auditLogger.log({
      eventType: "social_publishing_post_published",
      userId: params.userId,
      metadata: {
        tenantId: params.tenantId,
        pageId: context.page.id,
        postId: params.postId,
        providerPostId,
        provider: context.page.provider,
      },
    });

    return toSummaryRow({
      id: context.post.id,
      pageId: context.post.pageId,
      pageName: context.page.pageName,
      provider: context.page.provider,
      metadata: context.post.metadata,
      providerPostId,
      status: "published",
      contentText: context.post.contentText,
      contentLink: context.post.contentLink,
      mediaRefs: context.post.mediaRefs,
      scheduledAt: context.post.scheduledAt,
      publishedAt: now,
      errorMessage: null,
      createdAt: context.post.createdAt,
      updatedAt: now,
    });
  } catch (error) {
    if (error instanceof TRPCError) {
      throw error;
    }

    const message = error instanceof Error ? error.message : String(error);
    await db
      .update(socialPosts)
      .set({
        status: "failed",
        errorMessage: message,
        updatedAt: now,
      })
      .where(and(eq(socialPosts.id, params.postId), eq(socialPosts.tenantId, params.tenantId)));

    auditLogger.log({
      eventType: "social_publishing_publish_failed",
      userId: params.userId,
      metadata: {
        tenantId: params.tenantId,
        pageId: context.page.id,
        postId: params.postId,
        errorMessage: message,
        provider: context.page.provider,
      },
    });

    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message,
    });
  }
}

export async function schedulePublishingPost(params: {
  tenantId: string;
  userId: number;
  postId: number;
  scheduledAt: string;
}): Promise<SocialPublishingPostSummary> {
  const context = await loadPostContext(params.postId, params.tenantId, params.userId);
  const targetPlatform = context.page.provider === "threads"
    ? "threads"
    : context.post.metadata?.targetPlatform === "instagram" ? "instagram" : "facebook";
  if (!["draft", "failed"].includes(normalizePublishingStatus(context.post.status))) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Only draft posts can be scheduled",
    });
  }
  if (!context.page.selectedForPublishing || context.page.status !== "active") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Page is not ready for publishing",
    });
  }
  if (context.page.provider === "tiktok") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "TikTok does not support scheduled publishing yet",
    });
  }
  assertPagePublishingReady(context);

  await validateLegacyCommercialPublish({
    tenantId: params.tenantId,
    userId: params.userId,
    entityRef: `social-post:${context.post.id}`,
    platform: targetPlatform,
    contentText: context.post.contentText,
    contentLink: context.post.contentLink,
    mediaRefs: context.post.mediaRefs,
    metadata: context.post.metadata,
    updatedAt: context.post.updatedAt,
  });

  let scheduledAtDate = parseScheduledAt(params.scheduledAt);
  const db = await resolveDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  }

  if (context.page.provider === "meta" && targetPlatform === "facebook") {
    scheduledAtDate = await resolveFacebookPageScheduledAt(db, {
      tenantId: params.tenantId,
      pageId: context.page.id,
      requestedAt: scheduledAtDate,
      excludePostId: context.post.id,
    });
  }

  const now = new Date();
  await db
    .update(socialPosts)
    .set({
      status: "scheduled",
      scheduledAt: scheduledAtDate,
      errorMessage: null,
      updatedAt: now,
    })
    .where(and(eq(socialPosts.id, params.postId), eq(socialPosts.tenantId, params.tenantId)));

  auditLogger.log({
    eventType: "social_publishing_post_scheduled",
    userId: params.userId,
    metadata: {
      tenantId: params.tenantId,
      pageId: context.page.id,
      postId: params.postId,
      scheduledAt: scheduledAtDate.toISOString(),
    },
  });

  return toSummaryRow({
    id: context.post.id,
    pageId: context.post.pageId,
    pageName: context.page.pageName,
    provider: context.page.provider,
    providerPostId: context.post.providerPostId,
    status: "scheduled",
    contentText: context.post.contentText,
    contentLink: context.post.contentLink,
    mediaRefs: context.post.mediaRefs,
    scheduledAt: scheduledAtDate,
    publishedAt: context.post.publishedAt,
    errorMessage: null,
    createdAt: context.post.createdAt,
    updatedAt: now,
  });
}

export async function cancelScheduledPublishingPost(params: {
  tenantId: string;
  userId: number;
  postId: number;
}): Promise<SocialPublishingPostSummary> {
  const context = await loadPostContext(params.postId, params.tenantId, params.userId);
  if (normalizePublishingStatus(context.post.status) !== "scheduled") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Only scheduled posts can be cancelled",
    });
  }

  const db = await resolveDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  }

  const now = new Date();
  await db
    .update(socialPosts)
    .set({
      status: "draft",
      scheduledAt: null,
      errorMessage: null,
      updatedAt: now,
    })
    .where(and(eq(socialPosts.id, params.postId), eq(socialPosts.tenantId, params.tenantId)));

  auditLogger.log({
    eventType: "social_publishing_post_canceled",
    userId: params.userId,
    metadata: {
      tenantId: params.tenantId,
      pageId: context.page.id,
      postId: params.postId,
    },
  });

  return toSummaryRow({
    id: context.post.id,
    pageId: context.post.pageId,
    pageName: context.page.pageName,
    provider: context.page.provider,
    providerPostId: context.post.providerPostId,
    status: "draft",
    contentText: context.post.contentText,
    contentLink: context.post.contentLink,
    mediaRefs: context.post.mediaRefs,
    scheduledAt: null,
    publishedAt: context.post.publishedAt,
    errorMessage: null,
    createdAt: context.post.createdAt,
    updatedAt: now,
  });
}

export async function listPublishingPosts(params: {
  tenantId: string;
  userId: number;
  pageId?: number;
  status?: SocialPublishingStatus;
  cursor?: string | null;
  limit?: number;
}): Promise<SocialPublishingListResponse> {
  const db = await resolveDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  }

  const cursor = parsePublishingPostCursor(params.cursor);
  const limit = params.limit ?? 20;
  const conditions = [eq(socialPosts.tenantId, params.tenantId)];
  if (params.pageId !== undefined) {
    conditions.push(eq(socialPosts.pageId, params.pageId));
  }
  if (params.status) {
    const publicationState = sql`COALESCE(${socialPosts.metadata}->>'videoPublicationStatus', ${socialPosts.metadata}->>'photoPublicationStatus')`;
    const autoReviewSource = sql`${socialPosts.metadata}->>'source' IN ('marketplace_auto_review_reels', 'marketplace_auto_review_photo_post')`;
    const manualHandoff = sql`(
      json_typeof(${socialPosts.metadata}->'manualHandoff') = 'object'
      OR (${autoReviewSource} AND ${socialPosts.metadata}->'snapshot'->>'affiliateMode' = 'manual_native')
      OR (${socialPosts.status} <> 'published' AND ${autoReviewSource} AND ${socialPosts.metadata}->>'affiliateLinkStatus' = 'manual_handoff')
    )`;
    switch (params.status) {
      case "publishing":
        conditions.push(sql`${autoReviewSource} AND ${publicationState} IN ('queued', 'preflight', 'token_check', 'uploading', 'processing', 'publish_requested')`);
        break;
      case "reconciling":
        conditions.push(sql`${autoReviewSource} AND (${publicationState} = 'reconciling' OR (${socialPosts.status} = 'published' AND ${socialPosts.providerPostId} IS NULL AND COALESCE(${socialPosts.metadata}->'manualPost'->>'method', '') <> 'manual')) AND NOT ${manualHandoff}`);
        break;
      case "needs_action":
        conditions.push(sql`${autoReviewSource} AND ${publicationState} IN ('needs_connection', 'needs_user_action') AND NOT ${manualHandoff}`);
        break;
      case "manual_handoff":
        conditions.push(manualHandoff);
        break;
      case "draft":
        conditions.push(and(
          eq(socialPosts.status, "draft"),
          sql`NOT COALESCE(${autoReviewSource} AND ${publicationState} IN ('queued', 'preflight', 'token_check', 'uploading', 'processing', 'publish_requested', 'reconciling', 'needs_connection', 'needs_user_action'), FALSE)`,
          sql`NOT COALESCE(${manualHandoff}, FALSE)`,
        )!);
        break;
      default:
        conditions.push(eq(socialPosts.status, params.status));
        break;
    }
  }
  if (cursor) {
    conditions.push(cursor.id === null
      ? lt(socialPosts.createdAt, cursor.createdAt)
      : or(
        lt(socialPosts.createdAt, cursor.createdAt),
        and(eq(socialPosts.createdAt, cursor.createdAt), lt(socialPosts.id, cursor.id)),
      )!);
  }

  const rows = await db
    .select({
      id: socialPosts.id,
      pageId: socialPosts.pageId,
      pageName: socialPages.pageName,
      provider: socialProviderConnections.provider,
      status: socialPosts.status,
      metadata: socialPosts.metadata,
      pageTenantId: socialPages.tenantId,
      contentText: socialPosts.contentText,
      contentLink: socialPosts.contentLink,
      mediaRefs: socialPosts.mediaRefs,
      providerPostId: socialPosts.providerPostId,
      scheduledAt: socialPosts.scheduledAt,
      publishedAt: socialPosts.publishedAt,
      errorMessage: socialPosts.errorMessage,
      createdAt: socialPosts.createdAt,
      updatedAt: socialPosts.updatedAt,
    })
    .from(socialPosts)
    .leftJoin(socialPages, eq(socialPosts.pageId, socialPages.id))
    .leftJoin(socialProviderConnections, eq(socialPages.connectionId, socialProviderConnections.id))
    .where(and(
      ...conditions,
      eq(socialPages.tenantId, params.tenantId),
      eq(socialProviderConnections.tenantId, params.tenantId),
      eq(socialProviderConnections.userId, params.userId),
    ))
    .orderBy(desc(socialPosts.createdAt), desc(socialPosts.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const lastRow = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
  const nextCursor = lastRow ? `${lastRow.createdAt.toISOString()}|${lastRow.id}` : null;

  return {
    items: pageRows.map(toSummaryRow),
    nextCursor,
    hasMore,
  };
}

export async function listPublishingCalendarPosts(params: {
  tenantId: string;
  userId: number;
  pageId?: number;
  autoReviewOnly?: boolean;
  from: Date;
  to: Date;
}): Promise<SocialPublishingCalendarPost[]> {
  if (!(params.from instanceof Date) || Number.isNaN(params.from.getTime()) ||
      !(params.to instanceof Date) || Number.isNaN(params.to.getTime()) ||
      params.to <= params.from || params.to.getTime() - params.from.getTime() > 32 * 24 * 60 * 60 * 1000) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a valid calendar range of 32 days or less." });
  }

  const db = await resolveDb();
  if (!db) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
  }

  const nativeConditions = [
    eq(socialPosts.tenantId, params.tenantId),
    eq(socialPages.tenantId, params.tenantId),
    eq(socialProviderConnections.tenantId, params.tenantId),
    eq(socialProviderConnections.userId, params.userId),
    eq(socialPosts.status, "scheduled"),
    gte(socialPosts.scheduledAt, params.from),
    lt(socialPosts.scheduledAt, params.to),
    isNotNull(socialPosts.scheduledAt),
  ];
  if (params.pageId !== undefined) nativeConditions.push(eq(socialPosts.pageId, params.pageId));
  if (params.autoReviewOnly) {
    nativeConditions.push(sql`${socialPosts.metadata}->>'source' IN ('marketplace_auto_review_reels', 'marketplace_auto_review_photo_post')`);
  }

  const nativeRows = await db
    .select({
      id: socialPosts.id,
      pageId: socialPosts.pageId,
      pageName: socialPages.pageName,
      provider: socialProviderConnections.provider,
      pageTenantId: socialPages.tenantId,
      status: socialPosts.status,
      metadata: socialPosts.metadata,
      contentText: socialPosts.contentText,
      contentLink: socialPosts.contentLink,
      mediaRefs: socialPosts.mediaRefs,
      scheduledAt: socialPosts.scheduledAt,
    })
    .from(socialPosts)
    .innerJoin(socialPages, eq(socialPosts.pageId, socialPages.id))
    .innerJoin(socialProviderConnections, eq(socialPages.connectionId, socialProviderConnections.id))
    .where(and(...nativeConditions))
    .orderBy(asc(socialPosts.scheduledAt), asc(socialPosts.id))
    .limit(500);

  const uploadRows = params.pageId === undefined && !params.autoReviewOnly ? await db
    .select({
      id: uploadPostJobs.id,
      profileId: uploadPostJobs.profileId,
      platform: uploadPostJobs.platform,
      status: uploadPostJobs.status,
      metadata: uploadPostJobs.metadata,
      contentText: uploadPostJobs.contentText,
      contentLink: uploadPostJobs.contentLink,
      mediaRefs: uploadPostJobs.mediaRefs,
      scheduledAt: uploadPostJobs.scheduledAt,
      profileName: uploadPostProfiles.displayName,
      profilePageId: uploadPostProfiles.platformPageId,
    })
    .from(uploadPostJobs)
    .leftJoin(uploadPostProfiles, and(
      eq(uploadPostJobs.profileId, uploadPostProfiles.id),
      eq(uploadPostProfiles.tenantId, params.tenantId),
      eq(uploadPostProfiles.userId, params.userId),
    ))
    .where(and(
      eq(uploadPostJobs.tenantId, params.tenantId),
      eq(uploadPostJobs.userId, params.userId),
      inArray(uploadPostJobs.status, ["scheduled", "queued"]),
      gte(uploadPostJobs.scheduledAt, params.from),
      lt(uploadPostJobs.scheduledAt, params.to),
      isNotNull(uploadPostJobs.scheduledAt),
    ))
    .orderBy(asc(uploadPostJobs.scheduledAt), asc(uploadPostJobs.id))
    .limit(500) : [];

  const productReferences = new Set<string>();
  const videoArtifactIds = new Set<string>();
  for (const row of [...nativeRows, ...uploadRows]) {
    const metadata = metadataRecord(row.metadata);
    const annotations = calendarAnnotations(metadata, jsonText(metadata.source), calendarMediaType(jsonText(metadata.source), row.mediaRefs, metadata));
    if (!annotations.productName && annotations.productId && /^[a-zA-Z0-9_-]{1,64}$/.test(annotations.productId)) {
      productReferences.add(annotations.productId);
    }
    if (metadata.source === "marketplace_auto_review_reels") {
      const artifactId = jsonText(metadata.finalVideoArtifactId);
      if (artifactId) videoArtifactIds.add(artifactId);
    }
  }
  const productNames = new Map<string, string>();
  if (productReferences.size > 0) {
    const products = await db
      .select({ id: marketplaceProducts.id, productName: marketplaceProducts.productName })
      .from(marketplaceProducts)
      .where(and(
        inArray(marketplaceProducts.id, [...productReferences]),
        eq(marketplaceProducts.userId, params.userId),
        marketplaceOwnerTenantScope(marketplaceProducts.tenantId, params.tenantId),
      ));
    for (const product of products) productNames.set(product.id, product.productName);
  }

  const videoPreviewUrls = new Map<string, string>();
  if (videoArtifactIds.size > 0) {
    const artifacts = await db
      .select({ id: workerArtifacts.id, storageRef: workerArtifacts.storageRef })
      .from(workerArtifacts)
      .innerJoin(workerJobs, eq(workerArtifacts.workerJobId, workerJobs.id))
      .where(and(
        inArray(workerArtifacts.id, [...videoArtifactIds]),
        eq(workerArtifacts.artifactType, "remotion_render_mp4"),
        eq(workerJobs.tenantId, params.tenantId),
        eq(workerJobs.requestedByUserId, params.userId),
        eq(workerJobs.jobType, "remotion_render_video"),
        inArray(workerJobs.status, ["completed", "succeeded"]),
        sql`${workerJobs.outputJson}->'outputArtifactRef'->>'artifactId' = ${workerArtifacts.id}`,
      ))
      .limit(500);
    for (const artifact of artifacts) {
      if (!artifact.storageRef) continue;
      const previewUrl = safeCalendarMediaPreviewUrl(
        `/api/storage/files/${artifact.storageRef.split("/").map(encodeURIComponent).join("/")}`,
        "video",
      );
      if (previewUrl) videoPreviewUrls.set(artifact.id, previewUrl);
    }
  }

  const nativeItems: SocialPublishingCalendarPost[] = nativeRows.flatMap(row => {
    if (!row.scheduledAt) return [];
    const metadata = metadataRecord(row.metadata);
    const source = jsonText(metadata.source);
    const mediaRefs = Array.isArray(row.mediaRefs) ? row.mediaRefs : null;
    const mediaType = calendarMediaType(source, mediaRefs, metadata);
    const annotations = calendarAnnotations(metadata, source, mediaType);
    return [{
      id: row.id,
      gateway: "native",
      channelId: `page:${row.pageId}`,
      channelName: row.pageName || `Page ${row.pageId}`,
      provider: row.provider || "meta",
      status: row.status,
      mediaType,
      contentType: annotations.contentType,
      mediaFormat: annotations.mediaFormat,
      productName: annotations.productName || productNames.get(annotations.productId ?? "") || null,
      mediaPreviewUrl: mediaType === "image"
        ? (row.pageTenantId ? photoPreviewUrl(metadata, row.pageTenantId) : null) ?? safeCalendarMediaPreviewUrl(mediaRefs?.[0] ?? null, mediaType)
        : mediaType === "video"
          ? videoPreviewUrls.get(jsonText(metadata.finalVideoArtifactId) ?? "") ?? safeCalendarMediaPreviewUrl(mediaRefs?.[0] ?? null, mediaType)
          : null,
      contentText: row.contentText,
      contentLink: row.contentLink,
      scheduledAt: row.scheduledAt,
    }];
  });

  const uploadItems: SocialPublishingCalendarPost[] = uploadRows.flatMap(row => {
    if (!row.scheduledAt) return [];
    const metadata = metadataRecord(row.metadata);
    const source = jsonText(metadata.source);
    const mediaRefs = Array.isArray(row.mediaRefs) ? row.mediaRefs : null;
    const mediaType = calendarMediaType(source, mediaRefs, metadata);
    const annotations = calendarAnnotations(metadata, source, mediaType);
    return [{
      id: row.id,
      gateway: "upload_post",
      channelId: `upload:${row.profileId ?? row.platform}`,
      channelName: row.profileName || row.profilePageId || row.platform,
      provider: row.platform,
      status: row.status,
      mediaType,
      contentType: annotations.contentType,
      mediaFormat: annotations.mediaFormat,
      productName: annotations.productName || productNames.get(annotations.productId ?? "") || null,
      mediaPreviewUrl: safeCalendarMediaPreviewUrl(mediaRefs?.[0] ?? null, mediaType),
      contentText: row.contentText,
      contentLink: row.contentLink,
      scheduledAt: row.scheduledAt,
    }];
  });

  return [...nativeItems, ...uploadItems].sort((left, right) =>
    left.scheduledAt.getTime() - right.scheduledAt.getTime() || left.channelName.localeCompare(right.channelName),
  );
}
