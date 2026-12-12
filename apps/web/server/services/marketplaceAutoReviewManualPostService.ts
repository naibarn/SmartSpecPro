import { TRPCError } from "@trpc/server";
import { and, eq, inArray, sql } from "drizzle-orm";

import { socialPosts, marketplaceAutoReviewRuns, workerJobs } from "../../drizzle/schema";
import { getDb } from "../db";
import { cancelQueuedJobInTransaction } from "./jobControlPlane";
import { JobControlPlaneError } from "./jobControlPlaneTypes";

const MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE = "social.facebook.reels.publish";
const TERMINAL_JOB_STATUSES = new Set([
  "succeeded",
  "completed",
  "failed",
  "expired",
  "cancelled",
  "canceled",
]);
const MANUALLY_MARKABLE_VIDEO_STATES = new Set([
  "scheduled",
  "not_published",
  "not_posted",
  "draft",
  "failed",
  "needs_user_action",
  "needs_connection",
  "cancelled",
  "canceled",
]);
type ManualVideoKind = "combined" | "split_screen";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function isCombinedVideoPost(metadataValue: unknown): boolean {
  const snapshot = record(record(metadataValue).snapshot);
  return typeof snapshot.compositionArtifactId !== "string" ||
    snapshot.compositionMode === "video_ad_overlay";
}

function isSplitScreenVideoPost(metadataValue: unknown): boolean {
  const snapshot = record(record(metadataValue).snapshot);
  return typeof snapshot.compositionArtifactId === "string" &&
    snapshot.compositionMode !== "video_ad_overlay";
}

/**
 * Record the user's confirmation that a review video was posted manually.
 * Any still-queued automatic publish job is cancelled in the same transaction
 * so it cannot duplicate the manual post.
 */
export async function markMarketplaceAutoReviewCombinedVideoManuallyPosted(input: {
  tenantId: string;
  userId: number;
  runId: string;
  videoKind?: ManualVideoKind;
}): Promise<{ runId: string; markedCount: number; alreadyMarked: boolean }> {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  }

  try {
    return await db.transaction(async tx => {
      const videoKind = input.videoKind ?? "combined";
      const markerKey = videoKind === "combined"
        ? "manualCombinedVideoPost"
        : "manualSplitScreenVideoPost";
      const videoLabel = videoKind === "combined" ? "วิดีโอรวม" : "วิดีโอแบ่งจอ";
      const [run] = await tx
        .select({
          id: marketplaceAutoReviewRuns.id,
          metadataJson: marketplaceAutoReviewRuns.metadataJson,
        })
        .from(marketplaceAutoReviewRuns)
        .where(and(
          eq(marketplaceAutoReviewRuns.id, input.runId),
          eq(marketplaceAutoReviewRuns.tenantId, input.tenantId),
          eq(marketplaceAutoReviewRuns.userId, input.userId),
        ))
        .for("update")
        .limit(1);
      if (!run) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Auto Review job not found" });
      }

      const posts = await tx
        .select()
        .from(socialPosts)
        .where(and(
          eq(socialPosts.tenantId, input.tenantId),
          eq(socialPosts.createdByUserId, input.userId),
          sql`${socialPosts.metadata}->>'source' = 'marketplace_auto_review_reels'`,
          sql`${socialPosts.metadata}->>'autoReviewRunId' = ${input.runId}`,
        ))
        .for("update");

      const targetPosts = posts.filter(post => videoKind === "combined"
        ? isCombinedVideoPost(post.metadata)
        : isSplitScreenVideoPost(post.metadata));
      const postsToMark = targetPosts.filter(post => {
        const metadata = record(post.metadata);
        return MANUALLY_MARKABLE_VIDEO_STATES.has(
          String(metadata.videoPublicationStatus ?? post.status)
        );
      });
      const alreadyMarkedPosts = targetPosts.filter(post => {
        const manualPost = record(record(post.metadata).manualPost);
        return manualPost.method === "manual" &&
          String(record(post.metadata).videoPublicationStatus ?? post.status) === "published";
      });
      const runMetadata = record(run.metadataJson);
      const runManualPost = record(runMetadata[markerKey]);
      const alreadyMarkedOnRun = runManualPost.method === "manual";
      const alreadyMarked = alreadyMarkedOnRun || alreadyMarkedPosts.length > 0;

      if (postsToMark.length === 0 && alreadyMarked) {
        return {
          runId: input.runId,
          markedCount: Math.max(alreadyMarkedPosts.length, 1),
          alreadyMarked: true,
        };
      }
      if (postsToMark.length === 0 && targetPosts.length > 0) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `ไม่พบ${videoLabel}ที่ยังไม่โพสต์หรือกำลังตั้งเวลาอยู่`,
        });
      }

      if (targetPosts.some(post => Boolean(post.providerPostId))) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `${videoLabel}นี้ถูกส่งไปยัง Facebook แล้ว กรุณาตรวจสอบสถานะปลายทางก่อน`,
        });
      }

      if (postsToMark.some(post => {
        const metadata = record(post.metadata);
        return Boolean(metadata.externalVideoId || metadata.instagramContainerId || metadata.finishRequestedAt);
      })) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "วิดีโอนี้มีเซสชันอัปโหลดค้างอยู่ กรุณาตรวจสอบสถานะก่อนทำเครื่องหมาย",
        });
      }

      const postIds = postsToMark.map(post => String(post.id));
      const publishJobs = postIds.length ? await tx
        .select({
          id: workerJobs.id,
          status: workerJobs.status,
          postId: sql<string | null>`${workerJobs.inputJson}->>'postId'`,
        })
        .from(workerJobs)
        .where(and(
          eq(workerJobs.tenantId, input.tenantId),
          eq(workerJobs.requestedByUserId, input.userId),
          eq(workerJobs.jobType, MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE),
          inArray(sql<string>`${workerJobs.inputJson}->>'postId'`, postIds),
        )) : [];

      for (const job of publishJobs) {
        if (TERMINAL_JOB_STATUSES.has(String(job.status))) continue;
        await cancelQueuedJobInTransaction({
          query: tx,
          jobId: job.id,
          reason: `marketplace_auto_review_${videoKind}_manually_posted:${job.postId ?? "unknown"}`,
          actionId: `manual-post:${videoKind}:${job.id}`,
          actorId: input.userId,
          scope: {
            tenantId: input.tenantId,
            requestedByUserId: input.userId,
            authorizationScope: "marketplace-auto-review:manual-post",
          },
          requireUnclaimed: true,
        });
      }

      const markedAt = new Date();
      const manualPostMarker = alreadyMarkedOnRun
        ? runManualPost
        : {
            method: "manual",
            markedAt: markedAt.toISOString(),
            markedByUserId: input.userId,
          };
      await tx
        .update(marketplaceAutoReviewRuns)
        .set({
          metadataJson: {
            ...runMetadata,
            [markerKey]: manualPostMarker,
          },
          updatedAt: markedAt,
        })
        .where(eq(marketplaceAutoReviewRuns.id, input.runId));

      for (const post of postsToMark) {
        const metadata = record(post.metadata);
        await tx
          .update(socialPosts)
          .set({
            status: "published",
            scheduledAt: null,
            publishedAt: markedAt,
            errorMessage: null,
            metadata: {
              ...metadata,
              videoPublicationStatus: "published",
              scheduleDispatchMode: "MANUAL_POSTED",
              manualPost: manualPostMarker,
            },
            updatedAt: markedAt,
          })
          .where(eq(socialPosts.id, post.id));
      }

      return {
        runId: input.runId,
        markedCount: Math.max(postsToMark.length + alreadyMarkedPosts.length, 1),
        alreadyMarked: false,
      };
    });
  } catch (error) {
    if (error instanceof JobControlPlaneError && ["ACTIVE_JOB_BLOCKED", "JOB_STATE_CONFLICT"].includes(error.code)) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "คิวโพสต์เริ่มทำงานแล้ว จึงยังทำเครื่องหมายนี้ไม่ได้ กรุณาตรวจสอบสถานะโพสต์ก่อน",
      });
    }
    throw error;
  }
}
