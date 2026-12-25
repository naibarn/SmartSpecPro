import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { socialPages, socialPosts, socialProviderConnections } from "../../drizzle/schema";
import { getDb } from "../db";
import { decrypt } from "./crypto";
import { createControlPlaneJob } from "./jobControlPlaneGateway";
import { MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_CONTRACT } from "./marketplaceAutoReviewAffiliateCommentContract";
import { readFacebookPagePhoto } from "./facebookPhotoPublishGateway";
import { getFacebookReelStatus } from "./facebookReelsPublishGateway";
import { queueAffiliateCommentForConfirmation } from "./marketplaceAutoReviewAffiliateComment";
import { postAffiliateCommentOnPublishedAutoReview } from "./marketplaceAutoReviewAffiliateCommentService";
import {
  affiliateCommentDueAt,
  affiliateCommentPollDelayMs,
  decideAffiliateCommentFollowup,
  isFacebookReelReadyForAffiliateComment,
} from "./marketplaceAutoReviewAffiliateCommentReadiness";

export const MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_JOB_TYPE = "social.facebook.auto_review.affiliate_comment";
export { MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_CONTRACT } from "./marketplaceAutoReviewAffiliateCommentContract";
const MAX_POLL_ATTEMPTS = 90;

export const marketplaceAutoReviewAffiliateCommentJobInputSchema = z.object({
  postId: z.number().int().positive(),
  format: z.enum(["reels", "photo_post"]),
  runId: z.string().trim().min(1).max(64),
  intentHash: z.string().regex(/^[a-f0-9]{64}$/),
  attempt: z.number().int().min(0).max(MAX_POLL_ATTEMPTS),
  startedAt: z.string().datetime(),
  scheduledAt: z.string().datetime().nullable(),
  publishedAt: z.string().datetime(),
  readySince: z.string().datetime().nullable(),
}).strict();

type FollowupFormat = "reels" | "photo_post";
type FollowupInput = z.infer<typeof marketplaceAutoReviewAffiliateCommentJobInputSchema>;
type FollowupContext = { tenantId: string; userId: number; job: FollowupInput };
type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function commentJobIdempotencyKey(postId: number, attempt: number): string {
  return `marketplace-affiliate-comment:${postId}:check:${attempt}`;
}

export async function enqueueMarketplaceAutoReviewAffiliateCommentCheck(input: {
  tenantId: string;
  userId: number;
  postId: number;
  format: FollowupFormat;
  runId: string;
  intentHash: string;
  attempt: number;
  startedAt: Date;
  readySince: Date | null;
  scheduledAt: Date | null;
  publishedAt: Date;
  nextCheckAt?: Date;
}) {
  const idempotencyKey = commentJobIdempotencyKey(input.postId, input.attempt);
  const scheduledAt = input.nextCheckAt ?? affiliateCommentDueAt(input.scheduledAt, input.publishedAt, input.format);
  return createControlPlaneJob({
    context: {
      tenantId: input.tenantId,
      actorType: "user",
      actorId: input.userId,
      authorizationScope: "marketplace-auto-review:facebook-affiliate-comment",
      correlationId: `marketplace-affiliate-comment:${input.postId}`,
      idempotencyKey,
    },
    definition: {
      contractVersion: MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_CONTRACT,
      jobType: MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_JOB_TYPE,
      executionClass: "short",
      input: {
        postId: input.postId,
        format: input.format,
        runId: input.runId,
        intentHash: input.intentHash,
        attempt: input.attempt,
        startedAt: input.startedAt.toISOString(),
        scheduledAt: input.scheduledAt?.toISOString() ?? null,
        publishedAt: input.publishedAt.toISOString(),
        readySince: input.readySince?.toISOString() ?? null,
      },
      idempotencyKey,
      scheduledAt: scheduledAt.toISOString(),
      retryPolicy: {
        maxAttempts: 1,
        baseDelayMs: 0,
        maxDelayMs: 0,
        jitter: "none",
        deadlineMs: 5 * 60_000,
        allowedErrorClasses: [],
      },
      timeoutPolicy: { softTimeoutMs: 60_000, hardTimeoutMs: 5 * 60_000 },
    },
    createOptions: { runtimeType: "node_job_worker", admissionMode: "durable_queue" },
  });
}

async function persistMetadata(db: Db, input: FollowupContext, metadata: Record<string, unknown>, patch: Record<string, unknown>) {
  Object.assign(metadata, patch);
  const nextMetadata = { ...metadata, ...patch };
  await db.update(socialPosts)
    .set({ metadata: nextMetadata, updatedAt: new Date() })
    .where(and(
      eq(socialPosts.id, input.job.postId),
      eq(socialPosts.tenantId, input.tenantId),
      eq(socialPosts.createdByUserId, input.userId),
    ));
  return nextMetadata;
}

async function scheduleFollowupCheck(input: {
  db: Db;
  context: FollowupContext;
  metadata: Record<string, unknown>;
  attempt: number;
  startedAt: Date;
  readySince: Date | null;
  scheduledAt: Date | null;
  publishedAt: Date;
  nextCheckAt: Date;
  now: Date;
}) {
  if (input.attempt > MAX_POLL_ATTEMPTS) {
    await persistMetadata(input.db, input.context, input.metadata, {
      affiliateCommentStatus: "needs_user_action",
      affiliateCommentFailureCode: "FACEBOOK_PROCESSING_NOT_CONFIRMED",
      affiliateLinkStatus: "manual_handoff",
      affiliateCommentLastCheckedAt: input.now.toISOString(),
    });
    return { status: "needs_user_action" as const };
  }
  const current = input.context.job;
  const job = await enqueueMarketplaceAutoReviewAffiliateCommentCheck({
    tenantId: input.context.tenantId,
    userId: input.context.userId,
    postId: current.postId,
    format: current.format,
    runId: current.runId,
    intentHash: current.intentHash,
    attempt: input.attempt,
    startedAt: input.startedAt,
    readySince: input.readySince,
    scheduledAt: input.scheduledAt,
    publishedAt: input.publishedAt,
    nextCheckAt: input.nextCheckAt,
  });
  await persistMetadata(input.db, input.context, input.metadata, {
    affiliateCommentCheckAttempt: input.attempt,
    affiliateCommentReadySince: input.readySince?.toISOString() ?? null,
    affiliateCommentFollowupJobId: job.jobId,
    affiliateCommentNextCheckAt: input.nextCheckAt.toISOString(),
    affiliateCommentLastCheckedAt: input.now.toISOString(),
  });
  return { status: "waiting_for_facebook" as const, nextCheckAt: input.nextCheckAt.toISOString() };
}

function parseDate(value: unknown): Date | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function hasFacebookCommentPermission(input: {
  page: {
    status: string;
    selectedForPublishing: boolean;
    encryptedPageAccessToken: string | null;
    tokenExpiresAt: Date | null;
  };
  connection: {
    provider: string;
    status: string;
    grantedScopes: string[] | null;
    metadata: unknown;
  };
}): boolean {
  const connectionMetadata = record(input.connection.metadata);
  return input.connection.provider === "meta" &&
    input.connection.status === "active" &&
    connectionMetadata.permissionVerificationStatus === "verified" &&
    Array.isArray(input.connection.grantedScopes) &&
    input.connection.grantedScopes.includes("pages_manage_engagement") &&
    input.page.status === "active" &&
    input.page.selectedForPublishing &&
    Boolean(input.page.encryptedPageAccessToken) &&
    !(input.page.tokenExpiresAt && input.page.tokenExpiresAt.getTime() <= Date.now());
}

/**
 * Called after the main Facebook publish has succeeded. Affiliate comments are
 * deliberately admitted as separate durable work so comment scheduling or a
 * Meta status-read outage can never hold up publishing the post itself.
 */
export async function queueMarketplaceAutoReviewAffiliateCommentAfterPublish(input: {
  tenantId: string;
  userId: number;
  postId: number;
  format: FollowupFormat;
  metadata: Record<string, unknown>;
  affiliateUrl: string | null;
  targetPlatform?: string;
  page: {
    status: string;
    selectedForPublishing: boolean;
    encryptedPageAccessToken: string | null;
    tokenExpiresAt: Date | null;
  };
  connection: {
    provider: string;
    status: string;
    grantedScopes: string[] | null;
    metadata: unknown;
  };
  persist: (patch: Record<string, unknown>) => Promise<void>;
}) {
  if (input.targetPlatform === "instagram" || !input.affiliateUrl) return "not_applicable" as const;
  if (record(input.metadata.snapshot).affiliateMode !== "first_comment") return "not_applicable" as const;

  try {
    const queuedStatus = await queueAffiliateCommentForConfirmation({
      metadata: input.metadata,
      affiliateUrl: input.affiliateUrl,
      persist: input.persist,
    });
    if (queuedStatus === "published" || queuedStatus === "uncertain" || queuedStatus === "not_applicable") return queuedStatus;
    if (queuedStatus === "pending_confirmation") return queuedStatus;

    if (!hasFacebookCommentPermission(input)) {
      const failureCode = input.connection.status === "active"
        ? "META_COMMENT_PERMISSION_MISSING"
        : "META_CONNECTION_UNAVAILABLE";
      await input.persist({
        affiliateCommentStatus: "pending_confirmation",
        affiliateCommentFailureCode: failureCode,
        affiliateLinkStatus: "comment_permission_missing",
      });
      return "pending_confirmation" as const;
    }

    const runId = text(input.metadata.autoReviewRunId);
    const intentHash = text(input.metadata.intentHash);
    const snapshot = record(input.metadata.snapshot);
    const scheduledAt = parseDate(input.metadata.scheduledAt) ?? parseDate(snapshot.scheduledAt);
    const publishedAt = parseDate(input.metadata.publishedAt) ?? new Date();
    if (!runId || !intentHash || !/^[a-f0-9]{64}$/.test(intentHash)) {
      await input.persist({
        affiliateCommentStatus: "needs_user_action",
        affiliateCommentFailureCode: "AFFILIATE_COMMENT_BINDING_MISSING",
        affiliateLinkStatus: "manual_handoff",
      });
      return "needs_user_action" as const;
    }

    const startedAt = affiliateCommentDueAt(scheduledAt, publishedAt, input.format);
    const job = await enqueueMarketplaceAutoReviewAffiliateCommentCheck({
      tenantId: input.tenantId,
      userId: input.userId,
      postId: input.postId,
      format: input.format,
      runId,
      intentHash,
      attempt: 0,
      startedAt,
      readySince: null,
      scheduledAt,
      publishedAt,
    });
    await input.persist({
      affiliateCommentStatus: "waiting_for_facebook",
      affiliateCommentFollowupJobId: job.jobId,
      affiliateCommentCheckAttempt: 0,
      affiliateCommentNextCheckAt: startedAt.toISOString(),
      affiliateCommentFailureCode: null,
      affiliateLinkStatus: "comment_waiting_for_facebook",
    });
    return "waiting_for_facebook" as const;
  } catch {
    // The Facebook post is already published. Preserve that success and leave
    // a user-visible recovery path if the follow-up queue cannot be admitted.
    await input.persist({
      affiliateCommentStatus: "needs_user_action",
      affiliateCommentFailureCode: "AFFILIATE_COMMENT_JOB_ADMISSION_FAILED",
      affiliateLinkStatus: "manual_handoff",
    }).catch(() => undefined);
    return "needs_user_action" as const;
  }
}

export async function executeMarketplaceAutoReviewAffiliateCommentCheck(input: {
  tenantId: string;
  userId: number;
  job: FollowupInput;
}) {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_UNAVAILABLE");
  const [row] = await db.select({ post: socialPosts, page: socialPages, connection: socialProviderConnections })
    .from(socialPosts)
    .innerJoin(socialPages, eq(socialPosts.pageId, socialPages.id))
    .innerJoin(socialProviderConnections, eq(socialPages.connectionId, socialProviderConnections.id))
    .where(and(
      eq(socialPosts.id, input.job.postId),
      eq(socialPosts.tenantId, input.tenantId),
      eq(socialPosts.createdByUserId, input.userId),
      eq(socialPages.tenantId, input.tenantId),
      eq(socialProviderConnections.tenantId, input.tenantId),
      eq(socialProviderConnections.userId, input.userId),
    ))
    .limit(1);
  if (!row) return { status: "not_found" as const };
  const context: FollowupContext = { tenantId: input.tenantId, userId: input.userId, job: input.job };

  const metadata = record(row.post.metadata);
  const snapshot = record(metadata.snapshot);
  const expectedSource = input.job.format === "reels"
    ? "marketplace_auto_review_reels"
    : "marketplace_auto_review_photo_post";
  if (
    metadata.source !== expectedSource ||
    metadata.autoReviewRunId !== input.job.runId ||
    metadata.intentHash !== input.job.intentHash ||
    snapshot.affiliateMode !== "first_comment" ||
    snapshot.targetPlatform === "instagram"
  ) return { status: "not_applicable" as const };

  const commentStatus = text(metadata.affiliateCommentStatus);
  if (commentStatus !== "waiting_for_facebook") return { status: commentStatus ?? "not_queued" };
  const latestAttempt = Number(metadata.affiliateCommentCheckAttempt ?? 0);
  if (input.job.attempt < latestAttempt) return { status: "stale_check" as const };
  const now = new Date();
  const publishedAt = row.post.publishedAt ?? new Date(input.job.publishedAt);
  const scheduledAt = row.post.scheduledAt ?? (input.job.scheduledAt ? new Date(input.job.scheduledAt) : null);
  const earliestDueAt = affiliateCommentDueAt(scheduledAt, publishedAt, input.job.format);
  if (now.getTime() < earliestDueAt.getTime()) {
    return scheduleFollowupCheck({
      db,
      context,
      metadata,
      attempt: input.job.attempt + 1,
      startedAt: new Date(input.job.startedAt),
      readySince: null,
      scheduledAt,
      publishedAt,
      nextCheckAt: earliestDueAt,
      now,
    });
  }

  const connectionMetadata = record(row.connection.metadata);
  const scopes = Array.isArray(row.connection.grantedScopes) ? row.connection.grantedScopes : [];
  const hasCommentPermission = row.connection.provider === "meta" &&
    row.connection.status === "active" &&
    connectionMetadata.permissionVerificationStatus === "verified" &&
    scopes.includes("pages_manage_engagement") &&
    row.page.status === "active" && row.page.selectedForPublishing &&
    Boolean(row.page.encryptedPageAccessToken) &&
    !(row.page.tokenExpiresAt && row.page.tokenExpiresAt.getTime() <= Date.now());
  if (!hasCommentPermission) {
    await persistMetadata(db, context, metadata, {
      affiliateCommentStatus: "pending_confirmation",
      affiliateCommentFailureCode: "META_COMMENT_PERMISSION_MISSING",
      affiliateLinkStatus: "comment_permission_missing",
    });
    return { status: "needs_user_action" as const };
  }

  const accessToken = decrypt(row.page.encryptedPageAccessToken ?? "");
  if (!accessToken) {
    await persistMetadata(db, context, metadata, {
      affiliateCommentStatus: "pending_confirmation",
      affiliateCommentFailureCode: "META_TOKEN_INVALID",
      affiliateLinkStatus: "manual_handoff",
    });
    return { status: "needs_user_action" as const };
  }

  let providerReady = false;
  if (input.job.format === "reels") {
    const videoId = text(metadata.externalVideoId);
    if (videoId) {
      try {
        const providerStatus = await getFacebookReelStatus({
          pageId: row.page.providerPageId,
          videoId,
          accessToken,
        });
        providerReady = isFacebookReelReadyForAffiliateComment({
          status: record(providerStatus.status),
          finishResponse: metadata.finishResponse,
        });
        await persistMetadata(db, context, metadata, {
          affiliateCommentLastStatus: record(providerStatus.status),
          affiliateCommentLastCheckedAt: new Date().toISOString(),
        });
      } catch {
        providerReady = false;
      }
    }
  } else {
    const providerReceipt = record(metadata.providerReceipt);
    const carouselPhotoIds = Array.isArray(providerReceipt.photoIds) ? providerReceipt.photoIds : [];
    const photoId = text(metadata.externalPhotoId) ?? text(carouselPhotoIds[0]);
    if (photoId) {
      try {
        const providerStatus = await readFacebookPagePhoto({
          pageId: row.page.providerPageId,
          photoId,
          accessToken,
        });
        const pageStoryId = text(providerStatus.page_story_id);
        const link = text(providerStatus.link);
        providerReady = Boolean(pageStoryId && link && pageStoryId === row.post.providerPostId);
        await persistMetadata(db, context, metadata, {
          affiliateCommentLastStatus: {
            pageStoryId,
            hasPermalink: Boolean(link),
          },
          affiliateCommentLastCheckedAt: new Date().toISOString(),
        });
      } catch {
        providerReady = false;
      }
    }
  }

  const readySinceValue = text(metadata.affiliateCommentReadySince) ?? input.job.readySince;
  const readySince = readySinceValue ? new Date(readySinceValue) : null;
  const decision = decideAffiliateCommentFollowup({
    format: input.job.format,
    now,
    scheduledAt,
    publishedAt,
    startedAt: new Date(input.job.startedAt),
    readySince,
    attempt: input.job.attempt,
    providerReady,
  });

  if (decision.action === "needs_user_action") {
    await persistMetadata(db, context, metadata, {
      affiliateCommentStatus: "needs_user_action",
      affiliateCommentFailureCode: "FACEBOOK_PROCESSING_NOT_CONFIRMED",
      affiliateLinkStatus: "manual_handoff",
      affiliateCommentLastCheckedAt: now.toISOString(),
    });
    return { status: "needs_user_action" as const };
  }

  if (decision.action === "wait") {
    return scheduleFollowupCheck({
      db,
      context,
      metadata,
      attempt: input.job.attempt + 1,
      startedAt: new Date(input.job.startedAt),
      readySince: decision.readySince,
      scheduledAt,
      publishedAt,
      nextCheckAt: decision.nextCheckAt ?? new Date(now.getTime() + affiliateCommentPollDelayMs(input.job.attempt)),
      now,
    });
  }

  await persistMetadata(db, context, metadata, {
    affiliateCommentReadySince: decision.readySince?.toISOString() ?? null,
    affiliateCommentReadyAt: now.toISOString(),
    affiliateCommentLastCheckedAt: now.toISOString(),
  });
  const result = await postAffiliateCommentOnPublishedAutoReview({
    tenantId: input.tenantId,
    userId: input.userId,
    postId: input.job.postId,
    format: input.job.format === "reels" ? "reels" : "photo_post",
    confirmFacebookProcessingReady: true,
  });
  return { status: result.status };
}
