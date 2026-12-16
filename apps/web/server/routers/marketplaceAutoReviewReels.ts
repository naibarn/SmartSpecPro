import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { AUTO_REVIEW_PUBLISH_HASHTAG, AUTO_REVIEW_PUBLISH_MAX_HASHTAGS } from "../../shared/marketplaceAutoReview/publishingHashtags";

import { protectedProcedure, router } from "../_core/trpc";
import { socialPosts, workerArtifacts, workerJobs } from "../../drizzle/schema";
import { getTenantFeatureFlag } from "../services/featureFlags";
import {
  getMarketplaceAutoReviewReelsReadiness,
  getMarketplaceAutoReviewReelsComposition,
  reconcileMarketplaceAutoReviewReelsPublication,
  resolveUnstartedReelsPublicationStatus,
  resumeMarketplaceAutoReviewReelsUpload,
  saveMarketplaceAutoReviewReelsDraft,
  startMarketplaceAutoReviewReelsPublish,
  startMarketplaceAutoReviewReelsComposition,
} from "../services/marketplaceAutoReviewReelsService";
import { MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE } from "../services/marketplaceAutoReviewReelsJobContract";
import {
  MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE,
  marketplaceAutoReviewReelsCompositionInputSchema,
} from "../services/marketplaceAutoReviewReelsComposition";
import { resolveTenantIdVarchar } from "../services/tenantContext";
import { getDb } from "../db";
import { postAffiliateCommentOnPublishedAutoReview } from "../services/marketplaceAutoReviewAffiliateCommentService";
import { assertMarketplaceAutoReviewSeriesFacebookPage } from "../services/marketplaceAutoReviewFacebookPagePreferenceService";
import { getMarketplaceAutoReviewUnpublishedDraft } from "../services/marketplaceAutoReviewDraftService";
import { markMarketplaceAutoReviewCombinedVideoManuallyPosted } from "../services/marketplaceAutoReviewManualPostService";

const reelsTenantProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  const tenantId = resolveTenantIdVarchar(ctx.tenantId, ctx.user.currentTenantId);
  if (!tenantId) throw new TRPCError({ code: "BAD_REQUEST", message: "Tenant context is required" });
  return next({ ctx: { ...ctx, tenantId } });
});

const reelsProcedure = reelsTenantProcedure.use(async ({ ctx, next }) => {
  const tenantId = ctx.tenantId;
  if (!await getTenantFeatureFlag("META_CHANNELS_ENABLED", tenantId)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Meta Channels are disabled for this tenant" });
  }
  return next({ ctx });
});

const snapshotSchema = z.object({
  caption: z.string().trim().max(2000),
  hashtags: z.array(z.string().trim().regex(AUTO_REVIEW_PUBLISH_HASHTAG)).max(AUTO_REVIEW_PUBLISH_MAX_HASHTAGS),
  affiliateMode: z.enum(["description", "first_comment", "manual_native", "none"]),
  aiGenerated: z.boolean(),
  commercialDisclosure: z.string().trim().max(500).default(""),
  allowNoAffiliate: z.boolean().optional(),
  compositionArtifactId: z.string().uuid().optional(),
  compositionImageVariant: z.enum(["caption_source", "character_reference", "product_reference"]).optional(),
  compositionMode: z.enum(["split_screen", "video_ad_overlay"]).optional(),
  compositionOverlayPosition: marketplaceAutoReviewReelsCompositionInputSchema.shape.overlayPosition.optional(),
  compositionOverlayScalePercent: marketplaceAutoReviewReelsCompositionInputSchema.shape.overlayScalePercent.optional(),
}).strict();

export const marketplaceAutoReviewReelsRouter = router({
  readiness: reelsProcedure.input(z.object({ runId: z.string().trim().min(1).max(64) }).strict())
    .query(({ ctx, input }) => getMarketplaceAutoReviewReelsReadiness({ tenantId: ctx.tenantId, userId: ctx.user.id, runId: input.runId })),

  composition: reelsProcedure.input(z.object({
    runId: z.string().trim().min(1).max(64),
    imageVariant: marketplaceAutoReviewReelsCompositionInputSchema.shape.imageVariant,
    compositionMode: marketplaceAutoReviewReelsCompositionInputSchema.shape.compositionMode,
    overlayPosition: marketplaceAutoReviewReelsCompositionInputSchema.shape.overlayPosition,
    overlayScalePercent: marketplaceAutoReviewReelsCompositionInputSchema.shape.overlayScalePercent,
  }).strict()).query(({ ctx, input }) => getMarketplaceAutoReviewReelsComposition({
    tenantId: ctx.tenantId, userId: ctx.user.id, ...input,
  })),

  compose: reelsProcedure.input(z.object({
    runId: z.string().trim().min(1).max(64),
    imageVariant: marketplaceAutoReviewReelsCompositionInputSchema.shape.imageVariant,
    compositionMode: marketplaceAutoReviewReelsCompositionInputSchema.shape.compositionMode,
    overlayPosition: marketplaceAutoReviewReelsCompositionInputSchema.shape.overlayPosition,
    overlayScalePercent: marketplaceAutoReviewReelsCompositionInputSchema.shape.overlayScalePercent,
    forceRerender: z.boolean().optional(),
  }).strict()).mutation(({ ctx, input }) => startMarketplaceAutoReviewReelsComposition({
    tenantId: ctx.tenantId, userId: ctx.user.id, ...input,
  })),

  saveDraft: reelsTenantProcedure.input(z.object({
    runId: z.string().trim().min(1).max(64),
    snapshot: snapshotSchema,
  }).strict()).mutation(({ ctx, input }) => saveMarketplaceAutoReviewReelsDraft({
    tenantId: ctx.tenantId,
    userId: ctx.user.id,
    runId: input.runId,
    snapshot: input.snapshot,
  })),

  draft: reelsTenantProcedure.input(z.object({ runId: z.string().trim().min(1).max(64) }).strict())
    .query(({ ctx, input }) => getMarketplaceAutoReviewUnpublishedDraft({
      tenantId: ctx.tenantId,
      userId: ctx.user.id,
      runId: input.runId,
      format: "facebook_reel",
    })),

  publish: reelsProcedure.input(z.object({
    runId: z.string().trim().min(1).max(64),
    pageId: z.number().int().positive(),
    targetPlatform: z.enum(["facebook", "instagram"]).default("facebook"),
    useSeriesPage: z.literal(true).optional(),
    scheduledAt: z.string().datetime().optional(),
    snapshot: snapshotSchema,
  }).strict()).mutation(async ({ ctx, input }) => {
    const { useSeriesPage, ...publication } = input;
    const request = { ...publication, tenantId: ctx.tenantId, userId: ctx.user.id };
    if (useSeriesPage) await assertMarketplaceAutoReviewSeriesFacebookPage(request);
    return startMarketplaceAutoReviewReelsPublish(request);
  }),

  reconcile: reelsProcedure.input(z.object({ postId: z.number().int().positive() }).strict())
    .mutation(({ ctx, input }) => reconcileMarketplaceAutoReviewReelsPublication({
      tenantId: ctx.tenantId,
      userId: ctx.user.id,
      postId: input.postId,
    })),

  resume: reelsProcedure.input(z.object({ postId: z.number().int().positive() }).strict())
    .mutation(({ ctx, input }) => resumeMarketplaceAutoReviewReelsUpload({
      tenantId: ctx.tenantId,
      userId: ctx.user.id,
      postId: input.postId,
    })),

  markCombinedVideoManuallyPosted: reelsTenantProcedure.input(z.object({
    runId: z.string().trim().min(1).max(64),
    videoKind: z.enum(["combined", "split_screen"]).default("combined"),
  }).strict()).mutation(({ ctx, input }) => markMarketplaceAutoReviewCombinedVideoManuallyPosted({
    tenantId: ctx.tenantId,
    userId: ctx.user.id,
    runId: input.runId,
    videoKind: input.videoKind,
  })),

  postAffiliateComment: reelsProcedure.input(z.object({
    postId: z.number().int().positive(),
    confirmNoExistingComment: z.boolean().optional(),
    confirmPendingConfirmation: z.boolean().optional(),
    prepareConfirmation: z.boolean().optional(),
  }).strict())
    .mutation(({ ctx, input }) => postAffiliateCommentOnPublishedAutoReview({
      tenantId: ctx.tenantId, userId: ctx.user.id, postId: input.postId, format: "reels",
      confirmNoExistingComment: input.confirmNoExistingComment,
      confirmPendingConfirmation: input.confirmPendingConfirmation,
      prepareConfirmation: input.prepareConfirmation,
    })),

  history: reelsProcedure.input(z.object({ runId: z.string().trim().min(1).max(64) }).strict())
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
      const rows = await db.select({
        id: socialPosts.id,
        pageId: socialPosts.pageId,
        status: socialPosts.status,
        scheduledAt: socialPosts.scheduledAt,
        contentText: socialPosts.contentText,
        providerPostId: socialPosts.providerPostId,
        publishedAt: socialPosts.publishedAt,
        errorMessage: socialPosts.errorMessage,
        metadata: socialPosts.metadata,
        createdAt: socialPosts.createdAt,
        updatedAt: socialPosts.updatedAt,
      }).from(socialPosts).where(and(
        eq(socialPosts.tenantId, ctx.tenantId),
        eq(socialPosts.createdByUserId, ctx.user.id),
        sql`${socialPosts.metadata}->>'source' = 'marketplace_auto_review_reels'`,
        sql`${socialPosts.metadata}->>'autoReviewRunId' = ${input.runId}`,
      )).orderBy(desc(socialPosts.createdAt));
      const compositionArtifactIds = rows.flatMap(row => {
        const metadata = row.metadata && typeof row.metadata === "object" ? row.metadata as Record<string, unknown> : {};
        const snapshot = metadata.snapshot && typeof metadata.snapshot === "object" ? metadata.snapshot as Record<string, unknown> : {};
        return typeof snapshot.compositionArtifactId === "string" ? [snapshot.compositionArtifactId] : [];
      });
      const compositionArtifactRows = compositionArtifactIds.length ? await db.select({
        artifactId: workerArtifacts.id,
        artifactMetadata: workerArtifacts.metadataJson,
        compositionJobInput: workerJobs.inputJson,
      }).from(workerArtifacts).innerJoin(workerJobs, eq(workerArtifacts.workerJobId, workerJobs.id)).where(and(
        inArray(workerArtifacts.id, compositionArtifactIds),
        eq(workerJobs.tenantId, ctx.tenantId),
        eq(workerJobs.requestedByUserId, ctx.user.id),
        inArray(workerJobs.jobType, [MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE, "remotion_render_video"]),
      )) : [];
      const compositionArtifactById = new Map(compositionArtifactRows.map(artifact => [artifact.artifactId, artifact]));
      const postIds = rows.map(row => String(row.id));
      const linkedJobIds = rows.flatMap(row => {
        const metadata = row.metadata && typeof row.metadata === "object" ? row.metadata as Record<string, unknown> : {};
        return typeof metadata.publishingWorkerJobId === "string" ? [metadata.publishingWorkerJobId] : [];
      });
      const jobLookup = postIds.length ? await db.select({
        id: workerJobs.id,
        status: workerJobs.status,
        startedAt: workerJobs.startedAt,
        inputPostId: sql<string | null>`${workerJobs.inputJson}->>'postId'`,
      }).from(workerJobs).where(and(
        eq(workerJobs.tenantId, ctx.tenantId),
        eq(workerJobs.requestedByUserId, ctx.user.id),
        eq(workerJobs.jobType, MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE),
        linkedJobIds.length
          ? or(inArray(workerJobs.id, linkedJobIds), inArray(sql<string>`${workerJobs.inputJson}->>'postId'`, postIds))
          : inArray(sql<string>`${workerJobs.inputJson}->>'postId'`, postIds),
      )).orderBy(desc(workerJobs.createdAt)) : [];
      const jobById = new Map(jobLookup.map(job => [job.id, job]));
      const jobByPostId = new Map<string, typeof jobLookup[number]>();
      for (const job of jobLookup) {
        if (job.inputPostId && !jobByPostId.has(job.inputPostId)) jobByPostId.set(job.inputPostId, job);
      }
      return rows.map(row => {
        const metadata = row.metadata && typeof row.metadata === "object" ? row.metadata as Record<string, unknown> : {};
        const snapshot = metadata.snapshot && typeof metadata.snapshot === "object" ? metadata.snapshot as Record<string, unknown> : {};
        const compositionArtifactId = typeof snapshot.compositionArtifactId === "string" ? snapshot.compositionArtifactId : null;
        const compositionArtifact = compositionArtifactId ? compositionArtifactById.get(compositionArtifactId) : null;
        const artifactMetadata = compositionArtifact?.artifactMetadata && typeof compositionArtifact.artifactMetadata === "object"
          ? compositionArtifact.artifactMetadata as Record<string, unknown>
          : {};
        const compositionJobInput = compositionArtifact?.compositionJobInput && typeof compositionArtifact.compositionJobInput === "object"
          ? compositionArtifact.compositionJobInput as Record<string, unknown>
          : {};
        const renderProfile = compositionJobInput.renderProfile && typeof compositionJobInput.renderProfile === "object"
          ? compositionJobInput.renderProfile as Record<string, unknown>
          : {};
        const compositionMode = [artifactMetadata.compositionMode, compositionJobInput.compositionMode, snapshot.compositionMode]
          .find(value => value === "split_screen" || value === "video_ad_overlay") ??
          (Number(artifactMetadata.height ?? renderProfile.height) === 1920
            ? "video_ad_overlay"
            : Number(artifactMetadata.height ?? renderProfile.height) === 1080 ? "split_screen" : null);
        const linkedJob = typeof metadata.publishingWorkerJobId === "string"
          ? jobById.get(metadata.publishingWorkerJobId) ?? jobByPostId.get(String(row.id))
          : jobByPostId.get(String(row.id));
        const recoveredStatus = linkedJob ? resolveUnstartedReelsPublicationStatus({
          publicationStatus: String(metadata.videoPublicationStatus ?? row.status),
          jobStatus: String(linkedJob.status),
          jobStartedAt: linkedJob.startedAt,
          hasExternalVideoSession: Boolean(metadata.externalVideoId || metadata.finishRequestedAt),
        }) : null;
        return {
          id: row.id,
          pageId: row.pageId,
          targetPlatform: (metadata.snapshot as Record<string, unknown> | null)?.targetPlatform === "instagram" ? "instagram" as const : "facebook" as const,
          status: recoveredStatus ?? metadata.videoPublicationStatus ?? row.status,
          videoSource: !compositionArtifactId
            ? "original" as const
            : compositionMode === "video_ad_overlay"
              ? "video_with_ad" as const
              : compositionMode === "split_screen"
                ? "split_screen" as const
                : "unknown_composition" as const,
          scheduledAt: row.scheduledAt,
          affiliateLinkStatus: metadata.affiliateLinkStatus ?? "unknown",
          affiliateCommentStatus: metadata.affiliateCommentStatus ?? null,
          commercialDisclosureStatus: metadata.commercialDisclosureStatus ?? "unknown",
          attributionVerificationStatus: metadata.attributionVerificationStatus ?? "unverified",
          providerPostId: row.providerPostId,
          permalink: typeof metadata.permalink === "string" ? metadata.permalink : null,
          canReconcile: typeof metadata.externalVideoId === "string" || typeof metadata.instagramContainerId === "string",
          canResume: typeof metadata.externalVideoId === "string" &&
            ((typeof metadata.instagramContainerId === "string" && typeof metadata.instagramUploadUrl === "string" && !metadata.instagramPublishRequestedAt) ||
              (typeof metadata.uploadUrl === "string" && !metadata.finishRequestedAt)),
          manualHandoff: metadata.manualHandoff ?? null,
          errorMessage: recoveredStatus === "failed"
            ? "งานเผยแพร่หมดอายุก่อนเริ่มอัปโหลด วิดีโอยังไม่ถูกส่งไป Facebook และสามารถลองเผยแพร่ใหม่ได้"
            : row.errorMessage,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          publishedAt: row.publishedAt,
        };
      });
    }),
});
