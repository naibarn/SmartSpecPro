import { createHash } from "node:crypto";
import { accessSync, constants, createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { AUTO_REVIEW_PUBLISH_HASHTAG, AUTO_REVIEW_PUBLISH_MAX_HASHTAGS } from "../../shared/marketplaceAutoReview/publishingHashtags";
import { resolveMarketplaceAutoReviewContentMode } from "../../shared/marketplaceAutoReview/emotionalDirection";

import {
  libraryItems,
  marketplaceAutoReviewRuns,
  marketplaceProductAffiliateLinks,
  marketplaceProducts,
  socialPages,
  socialPosts,
  socialProviderConnections,
  workerArtifacts,
  workerJobs,
} from "../../drizzle/schema";
import { getDb, type DrizzleDB } from "../db";
import { decrypt } from "./crypto";
import { createControlPlaneJob } from "./jobControlPlaneGateway";
import { buildMarketplaceAutoReviewPublishJobKeys, parseMarketplaceAutoReviewScheduledAt, toFacebookScheduledPublishTime } from "./marketplaceAutoReviewPublishJobKeys";
import {
  finishFacebookReelUpload,
  getFacebookReelStatus,
  startFacebookReelUpload,
  uploadFacebookReelBinary,
} from "./facebookReelsPublishGateway";
import {
  createInstagramReelContainer,
  getInstagramReelContainerStatus,
  publishInstagramReelContainer,
  uploadInstagramReelBinary,
} from "./instagramReelsPublishGateway";
import { queueMarketplaceAutoReviewAffiliateCommentAfterPublish } from "./marketplaceAutoReviewAffiliateCommentJob";
import { buildMarketplaceAutoReviewCreativeAttribution } from "./marketplaceAutoReviewCreativeAttribution";
import { resolveFacebookPageScheduledAt } from "./facebookPageSchedule";
import { MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE } from "./marketplaceAutoReviewReelsJobContract";
import { assertR2StorageActive, storagePutFromPath, storageStreamFile } from "../storage";
import { resolveExternalMediaReferenceUrls } from "./mediaGenerationService";
import { queueRemotionRenderVideoJob } from "./workerSchedulerService";
import {
  REMOTION_RENDER_VIDEO_PLATFORM_CONTRACT_VERSION,
  REMOTION_RENDER_VIDEO_OBJECT_POSITION_CONTRACT_VERSION,
  REMOTION_RENDER_VIDEO_RENDERER_POLICY_VERSION,
  type RemotionRenderVideoWorkerInput,
} from "../../shared/workerRuntime";
import { RemotionTemplateConfigSchema } from "../../shared/remotion/layerTemplateSchemas";
import {
  buildMarketplaceAutoReviewReelsCompositionFfmpegArgs,
  MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_CONTRACT,
  MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE,
  MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_COMPOSITION_CONTRACT,
  MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_SPLIT_COMPOSITION_CONTRACT,
  MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_SPLIT_V4_COMPOSITION_CONTRACT,
  MARKETPLACE_REELS_COMPOSITION_ARTIFACT_TYPE,
  MARKETPLACE_REELS_DEFAULT_OVERLAY_POSITION,
  MARKETPLACE_REELS_DEFAULT_OVERLAY_SCALE_PERCENT,
  MARKETPLACE_REELS_LEGACY_SPLIT_IMAGE_FIT_POLICY,
  MARKETPLACE_REELS_LEGACY_COMMERCE_SPLIT_IMAGE_FIT_POLICY,
  MARKETPLACE_REELS_PREVIOUS_SPLIT_IMAGE_FIT_POLICY,
  MARKETPLACE_REELS_PREVIOUS_SPLIT_V4_IMAGE_FIT_POLICY,
  MARKETPLACE_REELS_OVERLAY_POSITIONS,
  MARKETPLACE_REELS_SPLIT_IMAGE_FIT_POLICY,
  MARKETPLACE_REELS_V2_SPLIT_IMAGE_FIT_POLICY,
  buildMarketplaceReelsSplitScreenVisualLayers,
  marketplaceAutoReviewReelsCompositionInputSchema,
  marketplaceReelsOverlayLayerGeometry,
  marketplaceReelsSplitHeaderHeightPercent,
  marketplaceReelsSplitImageLayerGeometry,
  type MarketplaceSocialPostAspectRatio,
  type MarketplaceAutoReviewReelsCompositionInput,
  type MarketplaceReelsOverlayPosition,
} from "./marketplaceAutoReviewReelsComposition";
import {
  saveMarketplaceAutoReviewUnpublishedDraft,
} from "./marketplaceAutoReviewDraftService";
import {
  resolveMarketplaceAutoReviewPhotoVariant,
  resolveMarketplaceAutoReviewVideoOverlayVariant,
} from "./marketplaceAutoReviewPhotoPostService";

export { MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE } from "./marketplaceAutoReviewReelsJobContract";
const MARKETPLACE_REELS_CONTRACT_VERSION = "feature-186-v1";
const MAX_REELS_BYTES = 1024 * 1024 * 1024;
const MAX_REELS_DURATION_SECONDS = 90;
const MAX_REELS_COMPOSITION_SOURCE_DURATION_SECONDS = MAX_REELS_DURATION_SECONDS + 5;
const ACTIVE_JOB_STATUSES = ["pending", "queued", "leased", "claimed", "preparing", "running", "waiting_external", "retry_scheduled", "uploading", "publishing", "indexing"] as const;
const affiliateModeSchema = z.enum(["description", "first_comment", "manual_native", "none"]);
const ACTIVE_REELS_PUBLISH_STATES = new Set([
  "queued", "scheduled", "preflight", "token_check", "uploading", "processing", "publish_requested", "reconciling",
]);

export type AffiliatePublishMode = z.infer<typeof affiliateModeSchema>;
export type ReelsPublishState = "queued" | "scheduled" | "preflight" | "needs_connection" | "token_check" | "uploading" | "processing" | "publish_requested" | "reconciling" | "published" | "needs_user_action" | "failed" | "cancelled";

export function resolveUnstartedReelsPublicationStatus(input: {
  publicationStatus: string;
  jobStatus: string;
  jobStartedAt: Date | null;
  hasExternalVideoSession: boolean;
}): ReelsPublishState | null {
  if (!ACTIVE_REELS_PUBLISH_STATES.has(input.publicationStatus)) return null;
  if (!["failed", "expired", "canceled", "cancelled"].includes(input.jobStatus)) return null;
  if (input.hasExternalVideoSession) return "needs_user_action";
  return input.jobStartedAt ? null : "failed";
}

const publishSnapshotSchema = z.object({
  caption: z.string().trim().min(1).max(2000),
  hashtags: z.array(z.string().trim().regex(AUTO_REVIEW_PUBLISH_HASHTAG)).max(AUTO_REVIEW_PUBLISH_MAX_HASHTAGS),
  affiliateMode: affiliateModeSchema,
  aiGenerated: z.boolean().default(true),
  commercialDisclosure: z.string().trim().max(500).default(""),
  allowNoAffiliate: z.boolean().optional(),
  compositionArtifactId: z.string().uuid().optional(),
  compositionImageVariant: z.enum(["caption_source", "character_reference", "product_reference"]).optional(),
  compositionMode: z.enum(["split_screen", "video_ad_overlay"]).optional(),
  compositionOverlayPosition: z.enum(MARKETPLACE_REELS_OVERLAY_POSITIONS).optional(),
  compositionOverlayScalePercent: z.number().int().min(25).max(100).multipleOf(5).optional(),
}).strict();

type RunMetadata = Record<string, any>;
type Db = DrizzleDB;

async function queueAndPublishReelsAffiliateComment(input: {
  db: Db;
  postId: number;
  tenantId: string;
  userId: number;
  metadata: RunMetadata;
  affiliateUrl: string | null;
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
}) {
  if (record(input.metadata.snapshot).targetPlatform === "instagram") return "not_applicable" as const;
  if (record(input.metadata.snapshot).affiliateMode !== "first_comment") return null;
  return queueMarketplaceAutoReviewAffiliateCommentAfterPublish({
    tenantId: input.tenantId,
    userId: input.userId,
    postId: input.postId,
    format: "reels",
    metadata: input.metadata,
    affiliateUrl: input.affiliateUrl,
    targetPlatform: "facebook",
    page: input.page,
    connection: input.connection,
    persist: async patch => {
      Object.assign(input.metadata, patch);
      await input.db.update(socialPosts)
        .set({ metadata: input.metadata, updatedAt: new Date() })
        .where(and(
          eq(socialPosts.id, input.postId),
          eq(socialPosts.tenantId, input.tenantId),
          eq(socialPosts.createdByUserId, input.userId),
        ));
    },
  });
}

function record(value: unknown): RunMetadata {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RunMetadata : {};
}

function nonemptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function hashJson(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function resolveSocialImageAspectRatio(
  metadataValue: unknown,
  compositionMode: MarketplaceAutoReviewReelsCompositionInput["compositionMode"],
): MarketplaceSocialPostAspectRatio {
  const staged = record(record(metadataValue).stagedPipeline);
  const socialCaption = record(staged.socialCaption);
  const imageSet = compositionMode === "video_ad_overlay"
    ? record(socialCaption.videoOverlays)
    : record(socialCaption.postImages);
  const value = imageSet.aspectRatio;
  return value === "1:1" || value === "4:5" || value === "9:16"
    ? value
    : "4:5";
}

function resolveOverlayCopyLanguage(caption: string): "th" | "en" {
  return /[\u0e00-\u0e7f]/.test(caption) ? "th" : "en";
}

export function composeFacebookReelsDescription(snapshot: {
  caption: string;
  hashtags: string[];
  commercialDisclosure: string;
  affiliateUrl?: string | null;
}): string {
  return [snapshot.caption, snapshot.hashtags.join(" "), snapshot.commercialDisclosure, snapshot.affiliateUrl]
    .filter(Boolean)
    .join("\n\n");
}

export function hashFacebookReelsContentSnapshot(value: unknown): string {
  return hashJson(value);
}

export function resolveMarketplaceReelsCompositionContractVersion(usesImageObjectPosition: boolean) {
  return usesImageObjectPosition
    ? REMOTION_RENDER_VIDEO_OBJECT_POSITION_CONTRACT_VERSION
    : REMOTION_RENDER_VIDEO_PLATFORM_CONTRACT_VERSION;
}

export function isMarketplaceReelsCompositionWorkerInputCompatible(
  workerInputValue: unknown,
  compositionMode: MarketplaceAutoReviewReelsCompositionInput["compositionMode"],
) {
  const workerInput = record(workerInputValue);
  const template = record(workerInput.remotionTemplate);
  const layers = Array.isArray(template.layers) ? template.layers.map(record) : [];
  const usesImageObjectPosition = layers.some(
    layer => layer.type === "image" && layer.objectPosition !== undefined,
  );
  const expectedContract = resolveMarketplaceReelsCompositionContractVersion(
    compositionMode === "video_ad_overlay",
  );
  return workerInput.platformContractVersion === expectedContract &&
    resolveMarketplaceReelsCompositionContractVersion(usesImageObjectPosition) === expectedContract;
}

function fail(code: string, message: string, status: "PRECONDITION_FAILED" | "NOT_FOUND" | "BAD_REQUEST" | "INTERNAL_SERVER_ERROR" = "PRECONDITION_FAILED"): never {
  throw new TRPCError({ code: status, message: `${code}: ${message}` });
}

async function resolveDb(): Promise<Db> {
  const db = await getDb();
  if (!db) fail("DATABASE_UNAVAILABLE", "Publishing is temporarily unavailable", "INTERNAL_SERVER_ERROR");
  return db;
}

async function loadAuthoritativePackage(input: {
  db: Db;
  tenantId: string;
  userId: number;
  runId: string;
  compositionArtifactId?: string;
  compositionImageVariant?: MarketplaceAutoReviewReelsCompositionInput["imageVariant"];
  compositionMode?: MarketplaceAutoReviewReelsCompositionInput["compositionMode"];
  compositionOverlayPosition?: MarketplaceReelsOverlayPosition;
  compositionOverlayScalePercent?: number;
}) {
  const [run] = await input.db.select().from(marketplaceAutoReviewRuns).where(and(
    eq(marketplaceAutoReviewRuns.id, input.runId),
    eq(marketplaceAutoReviewRuns.tenantId, input.tenantId),
    eq(marketplaceAutoReviewRuns.userId, input.userId),
  )).limit(1);
  if (!run) fail("AUTO_REVIEW_RUN_NOT_FOUND", "The Auto Review run is unavailable", "NOT_FOUND");
  if (run.outputMode !== "full_video" || !run.renderJobId) {
    fail("FINAL_VIDEO_NOT_READY", "ยังไม่มีไฟล์วิดีโอรวมของงานนี้");
  }
  if (!run.productId) {
    fail("PRODUCT_LINK_REQUIRED", "คลิปนี้ไม่ได้ผูกกับสินค้า จึงไม่มี Product Basket สำหรับเผยแพร่แบบ Affiliate");
  }

  const runMetadata = record(run.metadataJson);
  const referenceAnchors = record(runMetadata.referenceAnchors);
  const contentMode = resolveMarketplaceAutoReviewContentMode({
    contentMode: referenceAnchors.contentMode,
    legacyEmotionalDirection: referenceAnchors.emotionalDirection,
  });
  if (Object.keys(record(runMetadata.privateRenderDraft)).length > 0) {
    fail(
      "PRIVATE_RENDER_DRAFT_PROMOTION_REQUIRED",
      "This render is available only as a private draft until its promotion proof is refreshed",
    );
  }
  const staged = record(runMetadata.stagedPipeline);
  const savedSocialCaption = record(staged.socialCaption);
  // The publish form can carry an edited caption even when older runs do not
  // have the social caption copied into stagedPipeline metadata.
  const caption = nonemptyString(savedSocialCaption.caption) ?? "";
  const reelOverlayData = record(savedSocialCaption.reelOverlay);
  const reelOverlayHeadline = nonemptyString(reelOverlayData.headline);
  const reelOverlay = reelOverlayHeadline
    ? {
        headline: reelOverlayHeadline.slice(0, 96),
        detail: nonemptyString(reelOverlayData.detail)?.slice(0, 96) ?? "",
      }
    : null;
  const hashtags = Array.isArray(savedSocialCaption.hashtags)
    ? savedSocialCaption.hashtags
        .filter((tag: unknown): tag is string => typeof tag === "string")
        .slice(0, 20)
        .map((tag: string) => `#${tag.replace(/^#+/, "")}`)
    : [];
  const [product] = await input.db.select({
    id: marketplaceProducts.id,
    productName: marketplaceProducts.productName,
    brand: marketplaceProducts.brand,
    productCategory: marketplaceProducts.productCategory,
  })
    .from(marketplaceProducts).where(and(
      eq(marketplaceProducts.id, run.productId),
      eq(marketplaceProducts.userId, input.userId),
      eq(marketplaceProducts.tenantId, input.tenantId),
    )).limit(1);
  if (!product) fail("PRODUCT_OWNERSHIP_MISMATCH", "Product ownership could not be verified");
  const [affiliate] = await input.db.select({ affiliateUrl: marketplaceProductAffiliateLinks.affiliateUrl })
    .from(marketplaceProductAffiliateLinks).where(and(
      eq(marketplaceProductAffiliateLinks.productId, run.productId),
      eq(marketplaceProductAffiliateLinks.userId, input.userId),
      eq(marketplaceProductAffiliateLinks.tenantId, input.tenantId),
      isNotNull(marketplaceProductAffiliateLinks.affiliateUrl),
      sql`length(trim(${marketplaceProductAffiliateLinks.affiliateUrl})) > 0`,
    )).orderBy(sql`${marketplaceProductAffiliateLinks.updatedAt} DESC`).limit(1);
  const affiliateUrl = nonemptyString(affiliate?.affiliateUrl);

  // The render's own artifact is the publishing source of truth. Storyboard
  // review, QA receipts and Library packaging can settle on their own timeline.
  const [renderJob] = await input.db.select({ id: workerJobs.id, inputJson: workerJobs.inputJson, outputJson: workerJobs.outputJson }).from(workerJobs).where(and(
    eq(workerJobs.id, run.renderJobId),
    eq(workerJobs.tenantId, input.tenantId),
    eq(workerJobs.requestedByUserId, input.userId),
    eq(workerJobs.jobType, "remotion_render_video"),
    inArray(workerJobs.status, ["completed", "succeeded"]),
  )).limit(1);
  if (!renderJob) fail("FINAL_VIDEO_NOT_READY", "ยังไม่มีไฟล์วิดีโอรวมของงานนี้ที่เรนเดอร์เสร็จ");
  const finalRef = record(record(renderJob.outputJson).outputArtifactRef);
  const finalArtifactId = nonemptyString(finalRef.artifactId);
  const finalStorageRef = nonemptyString(finalRef.storageRef);
  const artifacts = await input.db.select().from(workerArtifacts).where(and(
    eq(workerArtifacts.workerJobId, renderJob.id),
    eq(workerArtifacts.artifactType, "remotion_render_mp4"),
    finalArtifactId ? eq(workerArtifacts.id, finalArtifactId) : undefined,
    finalStorageRef ? eq(workerArtifacts.storageRef, finalStorageRef) : undefined,
  )).limit(2);
  const [artifact] = artifacts;
  if (artifacts.length !== 1 || !artifact?.storageRef || /^https?:\/\//i.test(artifact.storageRef)) {
    fail("PRIVATE_RENDER_ARTIFACT_UNAVAILABLE", "ยังไม่พบไฟล์ MP4 ของวิดีโอรวมที่ใช้ส่งไป Facebook ได้");
  }
  const artifactMetadata = record(artifact.metadataJson);
  const expectedChecksum = nonemptyString(artifactMetadata.checksumSha256)?.toLowerCase() ?? null;
  const expectedSize = Number(artifactMetadata.sizeBytes ?? 0);
  const contentType = nonemptyString(artifactMetadata.contentType) ?? "video/mp4";
  if (!expectedChecksum || !/^[a-f0-9]{64}$/.test(expectedChecksum) || !Number.isSafeInteger(expectedSize) || expectedSize <= 0 || expectedSize > MAX_REELS_BYTES || contentType !== "video/mp4") {
    fail("RENDER_ARTIFACT_INTEGRITY_METADATA_MISSING", "ข้อมูลยืนยันไฟล์วิดีโอรวมไม่ครบ");
  }
  let selectedArtifact = artifact;
  let selectedExpectedChecksum = expectedChecksum;
  let selectedExpectedSize = expectedSize;
  let composition: Record<string, any> | null = null;
  if (input.compositionArtifactId) {
    const [candidate] = await input.db.select().from(workerArtifacts).where(and(
      eq(workerArtifacts.id, input.compositionArtifactId),
    )).limit(1);
    if (!candidate?.storageRef || /^https?:\/\//i.test(candidate.storageRef)) {
      fail("REELS_COMPOSITION_ARTIFACT_NOT_FOUND", "Split-screen Reel ยังไม่พร้อมใช้งาน", "NOT_FOUND");
    }
    const [compositionJob] = await input.db.select({
      id: workerJobs.id,
      status: workerJobs.status,
      tenantId: workerJobs.tenantId,
      requestedByUserId: workerJobs.requestedByUserId,
      jobType: workerJobs.jobType,
      inputJson: workerJobs.inputJson,
      outputJson: workerJobs.outputJson,
    }).from(workerJobs).where(eq(workerJobs.id, candidate.workerJobId)).limit(1);
    if (
      !compositionJob || compositionJob.tenantId !== input.tenantId ||
      compositionJob.requestedByUserId !== input.userId ||
      !["completed", "succeeded"].includes(String(compositionJob.status))
    ) {
      fail("REELS_COMPOSITION_ARTIFACT_SCOPE_MISMATCH", "วิดีโอที่ render ไม่ตรงกับผู้ใช้หรืองานนี้");
    }

    let currentImage:
      | ReturnType<typeof resolveMarketplaceAutoReviewPhotoVariant>
      | ReturnType<typeof resolveMarketplaceAutoReviewVideoOverlayVariant>;
    if (candidate.artifactType === MARKETPLACE_REELS_COMPOSITION_ARTIFACT_TYPE) {
      composition = record(candidate.metadataJson);
      if (
        compositionJob.jobType !== MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE ||
        nonemptyString(record(compositionJob.outputJson).artifactId) !== candidate.id ||
        composition.runId !== run.id || composition.sourceVideoArtifactId !== artifact.id ||
        composition.sourceVideoChecksum !== expectedChecksum || composition.sourceRenderWorkerJobId !== renderJob.id
      ) {
        fail("REELS_COMPOSITION_ARTIFACT_SCOPE_MISMATCH", "Split-screen Reel ไม่ตรงกับวิดีโอรวมของงานนี้");
      }
      const legacyMode = composition.compositionMode === "video_ad_overlay"
        ? "video_ad_overlay"
        : "split_screen";
      const legacyVariant = composition.imageVariant;
      if (!["caption_source", "character_reference", "product_reference"].includes(String(legacyVariant))) {
        fail("REELS_COMPOSITION_IMAGE_MISMATCH", "ข้อมูลภาพของ Reel ไม่ถูกต้อง");
      }
      try {
        currentImage = legacyMode === "video_ad_overlay"
          ? resolveMarketplaceAutoReviewVideoOverlayVariant(run.metadataJson, {
              tenantId: input.tenantId,
              runId: run.id,
              variant: legacyVariant as "caption_source" | "character_reference" | "product_reference",
            })
          : resolveMarketplaceAutoReviewPhotoVariant(run.metadataJson, {
              tenantId: input.tenantId,
              runId: run.id,
              variant: legacyVariant as "caption_source" | "character_reference" | "product_reference",
            });
      } catch {
        fail("REELS_COMPOSITION_IMAGE_MISMATCH", "รูปที่ใช้สร้างวิดีโอโฆษณาไม่มีแล้ว กรุณา render ใหม่");
      }
    } else if (candidate.artifactType === "remotion_render_mp4") {
      const workerInput = record(compositionJob.inputJson);
      const profile = record(workerInput.renderProfile);
      const compositionMode = Number(profile.height) === 1920 ? "video_ad_overlay" : "split_screen";
      const parsedProjectId = parseDesktopReelsCompositionProjectId(workerInput.videoProjectId);
      const overlayPosition = parsedProjectId?.overlayPosition;
      const overlayScalePercent = parsedProjectId?.overlayScalePercent;
      const variants = ["caption_source", "character_reference", "product_reference"] as const;
      const splitImageAspectRatio = resolveSocialImageAspectRatio(run.metadataJson, compositionMode);
      const splitCopyLanguage = resolveOverlayCopyLanguage(caption);
      let matchedVariant: typeof variants[number] | null = null;
      let matchedImage:
        | ReturnType<typeof resolveMarketplaceAutoReviewPhotoVariant>
        | ReturnType<typeof resolveMarketplaceAutoReviewVideoOverlayVariant>
        | null = null;
      let matchedInputFingerprint: string | null = null;
      let matchedSplitVisualPolicy = "legacy_blur_fill";
      for (const variant of variants) {
        try {
          const image = compositionMode === "video_ad_overlay"
            ? resolveMarketplaceAutoReviewVideoOverlayVariant(run.metadataJson, { tenantId: input.tenantId, runId: run.id, variant })
            : resolveMarketplaceAutoReviewPhotoVariant(run.metadataJson, { tenantId: input.tenantId, runId: run.id, variant });
          const fingerprintBase = {
            runId: run.id,
            sourceVideoArtifactId: artifact.id,
            sourceVideoChecksum: expectedChecksum,
            imageVariant: variant,
            imageStorageKey: image.storageKey,
            productName: product.productName,
            productBrand: product.brand,
            productCategory: product.productCategory,
          };
          const legacySplitFingerprintCandidates = pkg.reelOverlay
            ? []
            : [
                {
                  fingerprint: compositionInputFingerprint({
                    ...fingerprintBase,
                    imageAspectRatio: splitImageAspectRatio,
                    copyLanguage: splitCopyLanguage,
                    splitOverlayCopy: caption,
                    splitImageFitPolicy: MARKETPLACE_REELS_PREVIOUS_SPLIT_V4_IMAGE_FIT_POLICY,
                    compositionContract: MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_SPLIT_V4_COMPOSITION_CONTRACT,
                  }),
                  visualPolicy: "legacy_commerce_bands_v4",
                },
                {
                  fingerprint: compositionInputFingerprint({
                    ...fingerprintBase,
                    imageAspectRatio: splitImageAspectRatio,
                    copyLanguage: splitCopyLanguage,
                    splitOverlayCopy: caption,
                    splitImageFitPolicy: MARKETPLACE_REELS_PREVIOUS_SPLIT_IMAGE_FIT_POLICY,
                    compositionContract: MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_SPLIT_COMPOSITION_CONTRACT,
                  }),
                  visualPolicy: "legacy_commerce_bands_v3",
                },
                {
                  fingerprint: compositionInputFingerprint({
                    ...fingerprintBase,
                    imageAspectRatio: splitImageAspectRatio,
                    copyLanguage: splitCopyLanguage,
                    splitImageFitPolicy: MARKETPLACE_REELS_V2_SPLIT_IMAGE_FIT_POLICY,
                    compositionContract: MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_COMPOSITION_CONTRACT,
                  }),
                  visualPolicy: "legacy_commerce_bands_v2",
                },
                {
                  fingerprint: compositionInputFingerprint({
                    ...fingerprintBase,
                    productName: undefined,
                    productBrand: undefined,
                    productCategory: undefined,
                    imageAspectRatio: splitImageAspectRatio,
                    copyLanguage: splitCopyLanguage,
                    splitImageFitPolicy: MARKETPLACE_REELS_LEGACY_COMMERCE_SPLIT_IMAGE_FIT_POLICY,
                    compositionContract: MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_COMPOSITION_CONTRACT,
                  }),
                  visualPolicy: "legacy_commerce_bands_v1",
                },
                {
                  fingerprint: compositionInputFingerprint({
                    ...fingerprintBase,
                    productName: undefined,
                    productBrand: undefined,
                    productCategory: undefined,
                    splitImageFitPolicy: MARKETPLACE_REELS_LEGACY_SPLIT_IMAGE_FIT_POLICY,
                    compositionContract: MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_COMPOSITION_CONTRACT,
                  }),
                  visualPolicy: "legacy_blur_fill",
                },
              ];
          const fingerprintCandidates = compositionMode === "split_screen"
            ? [
                {
                  fingerprint: compositionInputFingerprint({
                    ...fingerprintBase,
                    imageAspectRatio: splitImageAspectRatio,
                    copyLanguage: splitCopyLanguage,
                    splitOverlayCopy: caption,
                    splitReelOverlayCopy: pkg.reelOverlay ?? undefined,
                  }),
                  visualPolicy: MARKETPLACE_REELS_SPLIT_IMAGE_FIT_POLICY,
                },
                ...legacySplitFingerprintCandidates,
              ]
            : [{
            fingerprint: compositionInputFingerprint({
              ...fingerprintBase,
              compositionMode,
            ...(compositionMode === "video_ad_overlay" && overlayPosition && overlayScalePercent !== undefined
              ? { overlayPosition, overlayScalePercent }
              : {}),
            ...(compositionMode === "video_ad_overlay" && !overlayPosition ? { legacyOverlayLayout: true } : {}),
            }),
            visualPolicy: "legacy_blur_fill",
          }];
          const matchedFingerprint = fingerprintCandidates.find(candidate =>
            workerInput.videoProjectId === desktopCompositionProjectId({
              inputFingerprint: candidate.fingerprint,
              compositionMode,
              imageVariant: variant,
              overlayPosition,
              overlayScalePercent,
            })
          );
          if (matchedFingerprint) {
            matchedVariant = variant;
            matchedImage = image;
            matchedInputFingerprint = matchedFingerprint.fingerprint;
            matchedSplitVisualPolicy = matchedFingerprint.visualPolicy;
            break;
          }
        } catch {
          // Other variants may be absent; only the one bound to this job matters.
        }
      }
      const manifest = record(workerInput.assetManifest);
      const sources = Array.isArray(manifest.sources) ? manifest.sources.map(record) : [];
      const videoSource = sources.find(source => source.role === "video");
      const imageSource = sources.find(source => source.role === "image");
      const remotionArtifactMetadata = record(candidate.metadataJson);
      const remotionChecksum = nonemptyString(remotionArtifactMetadata.checksumSha256)?.toLowerCase() ?? "";
      const remotionSize = Number(remotionArtifactMetadata.sizeBytes ?? 0);
      const expectedWidth = 1080;
      const expectedHeight = compositionMode === "video_ad_overlay" ? 1920 : 1080;
      const traceId = `marketplace-reels-compose:${run.id}:${matchedInputFingerprint ?? ""}:a${String(workerInput.projectRevision ?? "")}`;
      if (
        compositionJob.jobType !== "remotion_render_video" ||
        nonemptyString(record(compositionJob.outputJson).outputArtifactRef && record(record(compositionJob.outputJson).outputArtifactRef).artifactId) !== candidate.id ||
        !matchedVariant || !matchedImage || !matchedInputFingerprint ||
        Number(profile.width) !== expectedWidth || Number(profile.height) !== expectedHeight ||
        workerInput.traceId !== traceId ||
        videoSource?.sha256 !== expectedChecksum || !imageSource || !/^[a-f0-9]{64}$/i.test(String(imageSource.sha256 ?? "")) ||
        !/^[a-f0-9]{64}$/.test(remotionChecksum) || !Number.isSafeInteger(remotionSize) || remotionSize <= 0 || remotionSize > MAX_REELS_BYTES ||
        (remotionArtifactMetadata.contentType ?? remotionArtifactMetadata.mimeType) !== "video/mp4"
      ) {
        fail("REELS_COMPOSITION_ARTIFACT_SCOPE_MISMATCH", "ไฟล์ Desktop render ไม่ตรงกับภาพหรือวิดีโอต้นทางของงานนี้");
      }
      currentImage = matchedImage;
      composition = {
        runId: run.id,
        inputFingerprint: matchedInputFingerprint,
        splitVisualPolicy: matchedSplitVisualPolicy,
        sourceVideoArtifactId: artifact.id,
        sourceVideoChecksum: expectedChecksum,
        sourceRenderWorkerJobId: renderJob.id,
        imageVariant: matchedVariant,
        compositionMode,
        ...(overlayPosition ? { overlayPosition } : {}),
        ...(overlayScalePercent !== undefined ? { overlayScalePercent } : {}),
        imageStorageKey: matchedImage.storageKey,
        imageChecksum: imageSource.sha256,
        checksumSha256: remotionChecksum,
        sizeBytes: remotionSize,
        contentType: "video/mp4",
        width: expectedWidth,
        height: expectedHeight,
      };
    } else {
      fail("REELS_COMPOSITION_ARTIFACT_NOT_FOUND", "ไฟล์ render สำหรับโพสต์นี้ไม่พร้อมใช้งาน", "NOT_FOUND");
    }

    const compositionMode = composition!.compositionMode === "video_ad_overlay"
      ? "video_ad_overlay"
      : "split_screen";
    if (input.compositionMode && input.compositionMode !== compositionMode) {
      fail("REELS_COMPOSITION_MODE_MISMATCH", "ชนิดวิดีโอที่เลือกไม่ตรงกับไฟล์ที่ render ไว้");
    }
    const imageVariant = composition!.imageVariant;
    if (input.compositionImageVariant && input.compositionImageVariant !== imageVariant) {
      fail("REELS_COMPOSITION_IMAGE_MISMATCH", "ภาพที่เลือกไม่ตรงกับ Reel ที่ render ไว้");
    }
    if (compositionMode === "video_ad_overlay" && (
      input.compositionOverlayPosition && composition!.overlayPosition !== input.compositionOverlayPosition ||
      input.compositionOverlayScalePercent !== undefined && composition!.overlayScalePercent !== input.compositionOverlayScalePercent
    )) {
      fail("REELS_COMPOSITION_LAYOUT_MISMATCH", "ตำแหน่งหรือขนาดภาพโฆษณาไม่ตรงกับวิดีโอที่ render ไว้");
    }
    if (currentImage.storageKey !== composition!.imageStorageKey || !/^[a-f0-9]{64}$/.test(String(composition!.imageChecksum ?? ""))) {
      fail("REELS_COMPOSITION_IMAGE_MISMATCH", "รูปโพสต์เปลี่ยนไปแล้ว กรุณา render Split-screen Reel ใหม่");
    }
    selectedArtifact = candidate;
    selectedExpectedChecksum = nonemptyString(composition!.checksumSha256)?.toLowerCase() ?? "";
    selectedExpectedSize = Number(composition!.sizeBytes ?? 0);
    const expectedHeight = compositionMode === "video_ad_overlay" ? 1920 : 1080;
    if (!/^[a-f0-9]{64}$/.test(selectedExpectedChecksum) || !Number.isSafeInteger(selectedExpectedSize) || selectedExpectedSize <= 0 || selectedExpectedSize > MAX_REELS_BYTES || composition!.contentType !== "video/mp4" || composition!.width !== 1080 || composition!.height !== expectedHeight) {
      fail("REELS_COMPOSITION_INTEGRITY_METADATA_MISSING", "ข้อมูลยืนยันไฟล์ Split-screen Reel ไม่ครบ");
    }
    composition!.compositionMode = compositionMode;
  }
  return {
    run, product, caption, reelOverlay, hashtags, affiliateUrl, contentMode, renderJob,
    artifact: selectedArtifact,
    expectedChecksum: selectedExpectedChecksum,
    expectedSize: selectedExpectedSize,
    sourceArtifact: artifact,
    sourceChecksum: expectedChecksum,
    composition,
  };
}

function compositionInputFingerprint(input: {
  runId: string;
  sourceVideoArtifactId: string;
  sourceVideoChecksum: string;
  imageVariant: string;
  imageStorageKey: string;
  imageAspectRatio?: MarketplaceSocialPostAspectRatio;
  copyLanguage?: "th" | "en";
  splitOverlayCopy?: string;
  splitReelOverlayCopy?: { headline: string; detail: string };
  productName?: string;
  productBrand?: string | null;
  productCategory?: string | null;
  splitImageFitPolicy?: string;
  compositionContract?: string;
  compositionMode?: MarketplaceAutoReviewReelsCompositionInput["compositionMode"];
  overlayPosition?: MarketplaceReelsOverlayPosition;
  overlayScalePercent?: number;
  legacyOverlayLayout?: boolean;
}) {
  const mode = input.compositionMode ?? "split_screen";
  return hashJson({
    version: input.compositionContract ?? (mode === "split_screen"
      ? MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_CONTRACT
      : MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_COMPOSITION_CONTRACT),
    runId: input.runId,
    sourceVideoArtifactId: input.sourceVideoArtifactId,
    sourceVideoChecksum: input.sourceVideoChecksum,
    imageVariant: input.imageVariant,
    imageStorageKey: input.imageStorageKey,
    ...(mode === "split_screen" ? {
      splitImageFitPolicy: input.splitImageFitPolicy ?? MARKETPLACE_REELS_SPLIT_IMAGE_FIT_POLICY,
      ...(input.imageAspectRatio ? { splitImageAspectRatio: input.imageAspectRatio } : {}),
      ...(input.copyLanguage ? { splitOverlayCopyLanguage: input.copyLanguage } : {}),
      ...(input.splitOverlayCopy ? { splitOverlayCopy: input.splitOverlayCopy } : {}),
      ...(input.splitReelOverlayCopy ? { splitReelOverlayCopy: input.splitReelOverlayCopy } : {}),
      ...(input.productName ? {
        productPresentation: {
          productName: input.productName,
          productBrand: input.productBrand ?? null,
          productCategory: input.productCategory ?? null,
        },
      } : {}),
    } : {}),
    ...(mode === "video_ad_overlay" ? {
      compositionMode: mode,
      ...(!input.legacyOverlayLayout ? {
        overlayPosition: input.overlayPosition ?? MARKETPLACE_REELS_DEFAULT_OVERLAY_POSITION,
        overlayScalePercent: input.overlayScalePercent ?? MARKETPLACE_REELS_DEFAULT_OVERLAY_SCALE_PERCENT,
      } : {}),
    } : {}),
  });
}

function storedMediaUrl(storageKey: string) {
  return `/api/storage/files/${storageKey.split("/").map(encodeURIComponent).join("/")}`;
}

function safeTaskPart(value: string) {
  return value.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 96) || "unknown";
}

function desktopCompositionProjectId(input: {
  inputFingerprint: string;
  compositionMode: MarketplaceAutoReviewReelsCompositionInput["compositionMode"];
  imageVariant: MarketplaceAutoReviewReelsCompositionInput["imageVariant"];
  overlayPosition?: MarketplaceReelsOverlayPosition;
  overlayScalePercent?: number;
}) {
  const base = `marketplace-reels:${input.inputFingerprint}`;
  if (input.compositionMode !== "video_ad_overlay" || !input.overlayPosition || input.overlayScalePercent === undefined) return base;
  return `${base}:ad:${input.imageVariant}:${input.overlayPosition}:${input.overlayScalePercent}`;
}

function parseDesktopReelsCompositionProjectId(value: unknown): {
  inputFingerprint: string;
  imageVariant?: MarketplaceAutoReviewReelsCompositionInput["imageVariant"];
  overlayPosition?: MarketplaceReelsOverlayPosition;
  overlayScalePercent?: number;
} | null {
  if (typeof value !== "string") return null;
  const match = value.match(/^marketplace-reels:([a-f0-9]{64})(?::ad:(caption_source|character_reference|product_reference):(bottom_center|bottom_left|bottom_right|top_left|top_center|top_right):(\d{2,3}))?$/);
  if (!match) return null;
  if (!match[2]) return { inputFingerprint: match[1] };
  const scalePercent = Number(match[4]);
  if (scalePercent < 25 || scalePercent > 100 || scalePercent % 5 !== 0) return null;
  return {
    inputFingerprint: match[1],
    imageVariant: match[2] as MarketplaceAutoReviewReelsCompositionInput["imageVariant"],
    overlayPosition: match[3] as MarketplaceReelsOverlayPosition,
    overlayScalePercent: scalePercent,
  };
}

function isActiveRemotionJobStatus(status: unknown) {
  return ["pending", "queued", "leased", "claimed", "preparing", "running", "uploading", "publishing", "indexing", "waiting_external", "retry_scheduled"].includes(String(status));
}

async function enqueueDesktopReelsComposition(input: {
  tenantId: string;
  userId: number;
  source: Awaited<ReturnType<typeof loadCompositionSource>>;
  attempt: number;
}) {
  const stagedImage = await stageCompositionImage(input.source.image.storageKey);
  try {
    const [videoUrl, imageUrl] = await resolveExternalMediaReferenceUrls(
      [storedMediaUrl(input.source.artifact.storageRef), storedMediaUrl(input.source.image.storageKey)],
      { tenantId: input.tenantId, userId: input.userId },
    ) ?? [];
    if (!videoUrl || !imageUrl) {
      fail("REELS_COMPOSITION_ASSET_URL_FAILED", "เตรียมไฟล์ต้นทางสำหรับ Desktop render ไม่สำเร็จ");
    }

    const sourceInput = record(input.source.renderJob.inputJson);
    const sourceProfile = record(sourceInput.renderProfile);
    const fps = Number(sourceProfile.fps);
    const sourceDurationInFrames = Number(sourceInput.durationInFrames);
    if (!Number.isSafeInteger(fps) || fps < 12 || fps > 60 || !Number.isSafeInteger(sourceDurationInFrames) || sourceDurationInFrames < 1) {
      fail("REELS_SOURCE_DURATION_UNAVAILABLE", "ไม่พบความยาววิดีโอต้นทางสำหรับส่ง render ไป Desktop");
    }
    const durationInFrames = Math.min(sourceDurationInFrames, MAX_REELS_DURATION_SECONDS * fps);
    const compositionMode = input.source.compositionMode;
    const overlayPosition = input.source.overlayPosition;
    const overlayScalePercent = input.source.overlayScalePercent;
    const splitHeaderHeightPercent = marketplaceReelsSplitHeaderHeightPercent({
      caption: input.source.caption,
      language: input.source.copyLanguage,
      productName: input.source.product.productName,
      productCategory: input.source.product.productCategory,
      reelOverlayCopy: input.source.reelOverlay,
    });
    const splitVisualLayers = compositionMode === "split_screen"
      ? buildMarketplaceReelsSplitScreenVisualLayers({
          durationInFrames,
          imageAspectRatio: input.source.imageAspectRatio,
          imageVariant: input.source.image.variant,
          language: input.source.copyLanguage,
          caption: input.source.caption,
          productName: input.source.product.productName,
          brand: input.source.product.brand,
          productCategory: input.source.product.productCategory,
          reelOverlayCopy: input.source.reelOverlay,
          headerHeightPercent: splitHeaderHeightPercent,
        })
      : [];
    const width = 1080;
    const height = compositionMode === "video_ad_overlay" ? 1920 : 1080;
    const videoLayer = compositionMode === "video_ad_overlay"
      ? { x: 0, y: 0, width: 100, height: 100 }
      : { x: 0, y: 0, width: 50, height: 100 };
    const splitImageLayer = marketplaceReelsSplitImageLayerGeometry(
      input.source.imageAspectRatio,
      splitHeaderHeightPercent,
    );
    // Keep the full image panel below the readable top banner and flush to the bottom edge.
    const imageLayer = compositionMode === "video_ad_overlay"
      ? {
          ...marketplaceReelsOverlayLayerGeometry({ position: overlayPosition, scalePercent: overlayScalePercent }),
          fit: "cover" as const,
        }
      : {
          ...splitImageLayer,
        };
    const template = RemotionTemplateConfigSchema.parse({
      id: `marketplace-reels-${compositionMode}-${input.source.inputFingerprint.slice(0, 16)}`,
      name: compositionMode === "video_ad_overlay" ? "Marketplace Reel with Ad Overlay" : "Marketplace Split-screen Reel",
      width,
      height,
      fps,
      durationInFrames,
      layers: [
        {
          id: "source-video",
          type: "video",
          startFrame: 0,
          durationFrames: durationInFrames,
          ...videoLayer,
          rotationDeg: 0,
          opacity: 1,
          zIndex: 0,
          src: videoUrl,
          trimStartSec: 0,
          volume: 1,
          muted: false,
        },
        ...splitVisualLayers,
        {
          id: "advertising-image",
          type: "image",
          startFrame: 0,
          durationFrames: durationInFrames,
          ...imageLayer,
          rotationDeg: 0,
          opacity: 1,
          zIndex: 10,
          src: imageUrl,
          fit: imageLayer.fit,
          ...(compositionMode === "video_ad_overlay" ? { objectPosition: "center bottom" as const } : {}),
        },
      ],
    });
    const usesImageObjectPosition = template.layers.some(
      layer => layer.type === "image" && Boolean(layer.objectPosition),
    );
    const traceId = `marketplace-reels-compose:${input.source.run.id}:${input.source.inputFingerprint}:a${input.attempt}`;
    const workerInput: RemotionRenderVideoWorkerInput = {
      kind: "remotion_render_video",
      schemaVersion: 1,
      platformContractVersion: resolveMarketplaceReelsCompositionContractVersion(usesImageObjectPosition),
      rendererPolicyVersion: REMOTION_RENDER_VIDEO_RENDERER_POLICY_VERSION,
      videoProjectId: desktopCompositionProjectId({
        inputFingerprint: input.source.inputFingerprint,
        compositionMode,
        imageVariant: input.source.image.variant,
        overlayPosition,
        overlayScalePercent,
      }),
      projectRevision: input.attempt,
      traceId,
      renderProfile: {
        profile: "final",
        width,
        height,
        fps,
        codec: "h264",
        loudnessNormalize: false,
        burnInAssCaptions: false,
      },
      remotionTemplate: template,
      compositionId: "GenericTemplate",
      assetManifest: {
        sources: [
          { role: "video", url: videoUrl, sha256: input.source.expectedChecksum },
          { role: "image", url: imageUrl, sha256: stagedImage.checksum },
        ],
      },
      postPasses: [],
      segmentPlan: null,
      remotionTemplateHash: hashJson(template),
      durationInFrames,
    };
    const { created, job } = await queueRemotionRenderVideoJob({
      ...workerInput,
      tenantId: input.tenantId,
      requestedByUserId: input.userId,
      executionTarget: "desktop_worker",
      idempotencyKey: `marketplace-reels-compose:${input.source.inputFingerprint}:${input.attempt}`,
    });
    return { created, job };
  } finally {
    await rm(stagedImage.directory, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function getDesktopReelsCompositionState(input: {
  db: Db;
  tenantId: string;
  userId: number;
  source: Awaited<ReturnType<typeof loadCompositionSource>>;
}) {
  const jobs = await input.db.select({
    id: workerJobs.id,
    status: workerJobs.status,
    inputJson: workerJobs.inputJson,
    outputJson: workerJobs.outputJson,
    progressJson: workerJobs.progressJson,
    errorCode: workerJobs.errorCode,
    failureReason: workerJobs.failureReason,
    workerId: workerJobs.workerId,
    createdAt: workerJobs.createdAt,
  }).from(workerJobs).where(and(
    eq(workerJobs.tenantId, input.tenantId),
    eq(workerJobs.requestedByUserId, input.userId),
    eq(workerJobs.jobType, "remotion_render_video"),
    sql`${workerJobs.inputJson}->>'videoProjectId' = ${desktopCompositionProjectId({
      inputFingerprint: input.source.inputFingerprint,
      compositionMode: input.source.compositionMode,
      imageVariant: input.source.image.variant,
      overlayPosition: input.source.overlayPosition,
      overlayScalePercent: input.source.overlayScalePercent,
    })}`,
  )).orderBy(desc(workerJobs.createdAt)).limit(10);

  const compatibleJobs = jobs.filter(job =>
    isMarketplaceReelsCompositionWorkerInputCompatible(
      job.inputJson,
      input.source.compositionMode,
    ),
  );

  for (const job of jobs.filter(item => ["completed", "succeeded"].includes(String(item.status)))) {
    const output = record(job.outputJson);
    const outputRef = record(output.outputArtifactRef);
    const artifactId = nonemptyString(outputRef.artifactId);
    const [artifact] = artifactId ? await input.db.select().from(workerArtifacts).where(and(
      eq(workerArtifacts.id, artifactId),
      eq(workerArtifacts.workerJobId, job.id),
      eq(workerArtifacts.artifactType, "remotion_render_mp4"),
    )).limit(1) : [];
    const metadata = record(artifact?.metadataJson);
    const workerInput = record(job.inputJson);
    const profile = record(workerInput.renderProfile);
    const mode = Number(profile.height) === 1920 ? "video_ad_overlay" : "split_screen";
    const expectedHeight = mode === "video_ad_overlay" ? 1920 : 1080;
    const sources = Array.isArray(record(workerInput.assetManifest).sources)
      ? (record(workerInput.assetManifest).sources as unknown[]).map(record)
      : [];
    const videoSource = sources.find(source => source.role === "video");
    const imageSource = sources.find(source => source.role === "image");
    const checksum = nonemptyString(metadata.checksumSha256)?.toLowerCase() ?? "";
    const sizeBytes = Number(metadata.sizeBytes ?? 0);
    const expectedTraceId = `marketplace-reels-compose:${input.source.run.id}:${input.source.inputFingerprint}:a${String(workerInput.projectRevision ?? "")}`;
    if (
      !artifact?.storageRef || /^https?:\/\//i.test(artifact.storageRef) ||
      workerInput.traceId !== expectedTraceId ||
      Number(profile.width) !== 1080 || Number(profile.height) !== expectedHeight ||
      videoSource?.sha256 !== input.source.expectedChecksum ||
      !imageSource || !/^[a-f0-9]{64}$/i.test(String(imageSource.sha256 ?? "")) ||
      !/^[a-f0-9]{64}$/.test(checksum) || !Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_REELS_BYTES ||
      (metadata.contentType ?? metadata.mimeType) !== "video/mp4"
    ) continue;
    return {
      state: "completed" as const,
      jobId: job.id,
      artifactId: artifact.id,
      videoUrl: storedMediaUrl(artifact.storageRef),
      width: 1080,
      height: expectedHeight,
      durationSeconds: Number(workerInput.durationInFrames) / Math.max(1, Number(profile.fps)),
      imageVariant: input.source.image.variant,
      compositionMode: mode,
      ...(mode === "video_ad_overlay" ? {
        overlayPosition: input.source.overlayPosition,
        overlayScalePercent: input.source.overlayScalePercent,
      } : {}),
      inputFingerprint: input.source.inputFingerprint,
      workerId: job.workerId,
    };
  }

  const active = compatibleJobs.find(job => isActiveRemotionJobStatus(job.status));
  if (active) {
    const progress = record(active.progressJson);
    return {
      state: "running" as const,
      jobId: active.id,
      progress: Math.max(0, Math.min(99, Number(progress.progress ?? progress.percent ?? 0))),
      stage: nonemptyString(progress.stage) ?? "queued",
      imageVariant: input.source.image.variant,
      compositionMode: input.source.compositionMode,
      inputFingerprint: input.source.inputFingerprint,
      workerId: active.workerId,
    };
  }
  const latest = compatibleJobs[0] ?? jobs[0];
  if (!latest) return null;
  return {
    state: "failed" as const,
    jobId: latest.id,
    errorCode: nonemptyString(latest.errorCode) ?? (
      compatibleJobs.includes(latest)
        ? "REELS_COMPOSITION_FAILED"
        : "REELS_COMPOSITION_RUNTIME_CONTRACT_UNSUPPORTED"
    ),
    failureReason: nonemptyString(latest.failureReason),
    imageVariant: input.source.image.variant,
    compositionMode: input.source.compositionMode,
    inputFingerprint: input.source.inputFingerprint,
    workerId: latest.workerId,
  };
}

async function loadCompositionSource(input: {
  db: Db;
  tenantId: string;
  userId: number;
  runId: string;
  imageVariant: MarketplaceAutoReviewReelsCompositionInput["imageVariant"];
  compositionMode?: MarketplaceAutoReviewReelsCompositionInput["compositionMode"];
  overlayPosition?: MarketplaceReelsOverlayPosition;
  overlayScalePercent?: number;
}) {
  const pkg = await loadAuthoritativePackage(input);
  const compositionMode = input.compositionMode ?? "split_screen";
  const overlayPosition = input.overlayPosition ?? MARKETPLACE_REELS_DEFAULT_OVERLAY_POSITION;
  const overlayScalePercent = input.overlayScalePercent ?? MARKETPLACE_REELS_DEFAULT_OVERLAY_SCALE_PERCENT;
  let image:
    | ReturnType<typeof resolveMarketplaceAutoReviewPhotoVariant>
    | ReturnType<typeof resolveMarketplaceAutoReviewVideoOverlayVariant>;
  try {
    image = compositionMode === "video_ad_overlay"
      ? resolveMarketplaceAutoReviewVideoOverlayVariant(pkg.run.metadataJson, {
          tenantId: input.tenantId,
          runId: pkg.run.id,
          variant: input.imageVariant,
        })
      : resolveMarketplaceAutoReviewPhotoVariant(pkg.run.metadataJson, {
          tenantId: input.tenantId,
          runId: pkg.run.id,
          variant: input.imageVariant,
        });
  } catch {
    fail("REELS_COMPOSITION_IMAGE_NOT_READY", "เลือกรูปที่สร้างเสร็จแล้วก่อนเรนเดอร์วิดีโอโฆษณา", "PRECONDITION_FAILED");
  }
  const imageAspectRatio = resolveSocialImageAspectRatio(pkg.run.metadataJson, compositionMode);
  const copyLanguage = resolveOverlayCopyLanguage(pkg.caption);
  return {
    ...pkg,
    image,
    imageAspectRatio,
    copyLanguage,
    inputFingerprint: compositionInputFingerprint({
      runId: pkg.run.id,
      sourceVideoArtifactId: pkg.artifact.id,
      sourceVideoChecksum: pkg.expectedChecksum,
      imageVariant: image.variant,
      imageStorageKey: image.storageKey,
      productName: pkg.product.productName,
      productBrand: pkg.product.brand,
      productCategory: pkg.product.productCategory,
      ...(compositionMode === "split_screen" ? { splitOverlayCopy: pkg.caption } : {}),
      ...(compositionMode === "split_screen" && pkg.reelOverlay
        ? { splitReelOverlayCopy: pkg.reelOverlay }
        : {}),
      ...(compositionMode === "split_screen" ? { imageAspectRatio, copyLanguage } : {}),
      ...(compositionMode === "video_ad_overlay" ? { compositionMode, overlayPosition, overlayScalePercent } : {}),
    }),
    compositionMode,
    overlayPosition,
    overlayScalePercent,
  };
}

export async function getMarketplaceAutoReviewReelsComposition(input: {
  tenantId: string;
  userId: number;
  runId: string;
  imageVariant: MarketplaceAutoReviewReelsCompositionInput["imageVariant"];
  compositionMode?: MarketplaceAutoReviewReelsCompositionInput["compositionMode"];
  overlayPosition?: MarketplaceReelsOverlayPosition;
  overlayScalePercent?: number;
}) {
  const db = await resolveDb();
  const source = await loadCompositionSource({ db, ...input });
  const desktopState = await getDesktopReelsCompositionState({
    db,
    tenantId: input.tenantId,
    userId: input.userId,
    source,
  });
  if (desktopState) return desktopState;
  const jobs = await db.select({
    id: workerJobs.id,
    status: workerJobs.status,
    inputJson: workerJobs.inputJson,
    outputJson: workerJobs.outputJson,
    progressJson: workerJobs.progressJson,
    errorCode: workerJobs.errorCode,
    failureReason: workerJobs.failureReason,
    createdAt: workerJobs.createdAt,
  }).from(workerJobs).where(and(
    eq(workerJobs.tenantId, input.tenantId),
    eq(workerJobs.requestedByUserId, input.userId),
    eq(workerJobs.jobType, MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE),
    sql`${workerJobs.inputJson}->>'inputFingerprint' = ${source.inputFingerprint}`,
  )).orderBy(desc(workerJobs.createdAt)).limit(10);

  const completedJob = jobs.find(job => ["completed", "succeeded"].includes(String(job.status)));
  if (completedJob) {
    const output = record(completedJob.outputJson);
    const artifactId = nonemptyString(output.artifactId);
    const [artifact] = artifactId ? await db.select().from(workerArtifacts).where(and(
      eq(workerArtifacts.id, artifactId),
      eq(workerArtifacts.workerJobId, completedJob.id),
      eq(workerArtifacts.artifactType, MARKETPLACE_REELS_COMPOSITION_ARTIFACT_TYPE),
    )).limit(1) : [];
    const metadata = record(artifact?.metadataJson);
    if (
      artifact?.storageRef &&
      metadata.inputFingerprint === source.inputFingerprint &&
      metadata.sourceVideoArtifactId === source.artifact.id &&
      metadata.imageStorageKey === source.image.storageKey
    ) {
      return {
        state: "completed" as const,
        jobId: completedJob.id,
        artifactId: artifact.id,
        videoUrl: storedMediaUrl(artifact.storageRef),
        width: Number(metadata.width ?? 1080),
        height: Number(metadata.height ?? 1080),
        durationSeconds: Number(metadata.durationSeconds ?? 0),
        imageVariant: source.image.variant,
        compositionMode: source.compositionMode,
        inputFingerprint: source.inputFingerprint,
      };
    }
  }

  const latest = jobs[0];
  if (!latest) return { state: "not_started" as const, imageVariant: source.image.variant, compositionMode: source.compositionMode, inputFingerprint: source.inputFingerprint };
  if (["pending", "queued", "leased", "claimed", "preparing", "running", "uploading", "publishing", "indexing", "waiting_external", "retry_scheduled"].includes(String(latest.status))) {
    const progress = record(latest.progressJson);
    return {
      state: "running" as const,
      jobId: latest.id,
      progress: Math.max(0, Math.min(99, Number(progress.progress ?? 0))),
      stage: nonemptyString(progress.stage) ?? "queued",
      imageVariant: source.image.variant,
      compositionMode: source.compositionMode,
      inputFingerprint: source.inputFingerprint,
    };
  }
  return {
    state: "failed" as const,
    jobId: latest.id,
    errorCode: nonemptyString(latest.errorCode) ?? "REELS_COMPOSITION_FAILED",
    imageVariant: source.image.variant,
    compositionMode: source.compositionMode,
    inputFingerprint: source.inputFingerprint,
  };
}

export async function startMarketplaceAutoReviewReelsComposition(input: {
  tenantId: string;
  userId: number;
  runId: string;
  imageVariant: MarketplaceAutoReviewReelsCompositionInput["imageVariant"];
  compositionMode?: MarketplaceAutoReviewReelsCompositionInput["compositionMode"];
  overlayPosition?: MarketplaceReelsOverlayPosition;
  overlayScalePercent?: number;
  forceRerender?: boolean;
}) {
  const db = await resolveDb();
  const source = await loadCompositionSource({ db, ...input });
  const existingState = input.forceRerender ? null : await getDesktopReelsCompositionState({
    db,
    tenantId: input.tenantId,
    userId: input.userId,
    source,
  });
  if (existingState && existingState.state !== "failed") {
    return { jobId: existingState.jobId, state: existingState.state, reused: true, workerId: existingState.workerId };
  }
  const jobs = await db.select({
    id: workerJobs.id,
    status: workerJobs.status,
    inputJson: workerJobs.inputJson,
    workerId: workerJobs.workerId,
    createdAt: workerJobs.createdAt,
  }).from(workerJobs).where(and(
    eq(workerJobs.tenantId, input.tenantId),
    eq(workerJobs.requestedByUserId, input.userId),
    eq(workerJobs.jobType, "remotion_render_video"),
    sql`${workerJobs.inputJson}->>'videoProjectId' = ${desktopCompositionProjectId({
      inputFingerprint: source.inputFingerprint,
      compositionMode: source.compositionMode,
      imageVariant: source.image.variant,
      overlayPosition: source.overlayPosition,
      overlayScalePercent: source.overlayScalePercent,
    })}`,
  )).orderBy(desc(workerJobs.createdAt)).limit(10);
  const attempt = Math.max(0, ...jobs.map(job => Number(record(job.inputJson).projectRevision ?? 0))) + 1;
  if (attempt > 10) fail("REELS_COMPOSITION_RETRY_LIMIT", "งาน render นี้ลองครบ 10 ครั้งแล้ว กรุณาสร้างวิดีโอใหม่ก่อนลองอีกครั้ง");
  const queued = await enqueueDesktopReelsComposition({
    tenantId: input.tenantId,
    userId: input.userId,
    source,
    attempt,
  });
  return {
    jobId: queued.job.id,
    state: String(queued.job.status),
    reused: !queued.created,
    workerId: queued.job.workerId,
  };
}

function resolveFfmpeg(): string {
  const candidates = [
    process.env.FFMPEG_PATH,
    "/usr/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    join(homedir(), ".local/bin/ffmpeg"),
  ];
  return candidates.find(candidate => {
    if (!candidate) return false;
    try {
      accessSync(candidate, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }) ?? "ffmpeg";
}

async function stageCompositionImage(storageKey: string) {
  const stored = await storageStreamFile(storageKey);
  if (!stored || stored.isPartial || stored.contentType !== "image/png" || !stored.totalLength || stored.totalLength > 10 * 1024 * 1024) {
    fail("REELS_COMPOSITION_IMAGE_UNAVAILABLE", "ไม่สามารถอ่านภาพโพสต์ที่เลือกได้");
  }
  const directory = await mkdtemp(join(tmpdir(), "marketplace-reels-image-"));
  const filePath = join(directory, "selected-poster.png");
  const digest = createHash("sha256");
  let byteCount = 0;
  const meter = new Transform({ transform(chunk, _encoding, callback) { byteCount += chunk.length; digest.update(chunk); callback(null, chunk); } });
  const source = stored.stream instanceof Readable ? stored.stream : Readable.fromWeb(stored.stream as ReadableStream<Uint8Array>);
  try {
    await pipeline(source, meter, createWriteStream(filePath, { flags: "wx" }));
    const bytes = await readFile(filePath);
    if (byteCount !== stored.totalLength || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
      fail("REELS_COMPOSITION_IMAGE_INVALID", "ไฟล์ภาพโพสต์ที่เลือกไม่ใช่ PNG ที่สมบูรณ์");
    }
    return { directory, filePath, checksum: digest.digest("hex"), sizeBytes: byteCount };
  } catch (error) {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

async function runFfmpeg(args: string[]) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(resolveFfmpeg(), args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("REELS_COMPOSITION_TIMEOUT"));
    }, 35 * 60_000);
    child.stderr?.on("data", chunk => {
      stderr = `${stderr}${chunk.toString()}`.slice(-4000);
    });
    child.on("error", error => {
      clearTimeout(timeout);
      reject(error);
    });
    child.on("close", code => {
      clearTimeout(timeout);
      if (code === 0) resolve();
      else reject(new Error(`REELS_COMPOSITION_FFMPEG_FAILED:${String(code)}:${stderr.slice(-1200)}`));
    });
  });
}

async function checksumPath(filePath: string) {
  const digest = createHash("sha256");
  let sizeBytes = 0;
  for await (const chunk of createReadStream(filePath)) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    digest.update(buffer);
    sizeBytes += buffer.length;
  }
  return { checksum: digest.digest("hex"), sizeBytes };
}

export async function executeMarketplaceAutoReviewReelsComposition(input: {
  tenantId: string;
  userId: number;
  jobId: string;
  data: MarketplaceAutoReviewReelsCompositionInput;
  reportProgress?: (progress: { progress: number; stage: string }) => void | Promise<void>;
}) {
  const workerInput = marketplaceAutoReviewReelsCompositionInputSchema.parse(input.data);
  const db = await resolveDb();
  const source = await loadCompositionSource({
    db,
    tenantId: input.tenantId,
    userId: input.userId,
    runId: workerInput.runId,
    imageVariant: workerInput.imageVariant,
    compositionMode: workerInput.compositionMode,
    overlayPosition: workerInput.overlayPosition,
    overlayScalePercent: workerInput.overlayScalePercent,
  });
  if (
    source.artifact.id !== workerInput.sourceVideoArtifactId ||
    source.expectedChecksum !== workerInput.sourceVideoChecksum ||
    source.inputFingerprint !== workerInput.inputFingerprint ||
    createHash("sha256").update(source.image.storageKey).digest("hex") !== workerInput.imageStorageIdentity
  ) {
    fail("REELS_COMPOSITION_SOURCE_CHANGED", "วิดีโอหรือรูปโพสต์เปลี่ยนไปแล้ว กรุณาสั่ง render ใหม่");
  }
  const [existing] = await db.select().from(workerArtifacts).where(and(
    eq(workerArtifacts.workerJobId, input.jobId),
    eq(workerArtifacts.artifactType, MARKETPLACE_REELS_COMPOSITION_ARTIFACT_TYPE),
  )).limit(1);
  if (existing && record(existing.metadataJson).inputFingerprint === workerInput.inputFingerprint) {
    return { artifactId: existing.id, storageRef: existing.storageRef, inputFingerprint: workerInput.inputFingerprint };
  }

  await input.reportProgress?.({ progress: 5, stage: "verify_sources" });
  const stagedVideo = await stageAndInspectArtifact({
    storageRef: source.artifact.storageRef,
    expectedSize: source.expectedSize,
    expectedChecksum: source.expectedChecksum,
    maxDurationSeconds: MAX_REELS_COMPOSITION_SOURCE_DURATION_SECONDS,
  });
  const outputDurationSeconds = Math.min(stagedVideo.duration, MAX_REELS_DURATION_SECONDS);
  let stagedImage: Awaited<ReturnType<typeof stageCompositionImage>> | null = null;
  let workDirectory: string | null = null;
  try {
    stagedImage = await stageCompositionImage(source.image.storageKey);
    await input.reportProgress?.({ progress: 20, stage: "compose_video" });
    workDirectory = await mkdtemp(join(tmpdir(), "marketplace-reels-compose-"));
    const isVideoAdOverlay = workerInput.compositionMode === "video_ad_overlay";
    const outputPath = join(workDirectory, isVideoAdOverlay ? "video-with-ad.mp4" : "split-screen-reel.mp4");
    await runFfmpeg(buildMarketplaceAutoReviewReelsCompositionFfmpegArgs({
      videoPath: stagedVideo.filePath,
      imagePath: stagedImage.filePath,
      outputPath,
      durationSeconds: outputDurationSeconds,
      compositionMode: workerInput.compositionMode,
      ...(workerInput.compositionMode === "video_ad_overlay" ? {
        overlayPosition: source.overlayPosition,
        overlayScalePercent: source.overlayScalePercent,
      } : {}),
    }));
    await input.reportProgress?.({ progress: 85, stage: "store_artifact" });
    const output = await checksumPath(outputPath);
    if (!output.sizeBytes || output.sizeBytes > MAX_REELS_BYTES) {
      fail("REELS_COMPOSITION_OUTPUT_INVALID", "ไฟล์ Split-screen Reel มีขนาดไม่ถูกต้อง");
    }
    const storageKey = `marketplace-auto-review/${safeTaskPart(input.tenantId)}/${safeTaskPart(workerInput.runId)}/media/reels/split/${safeTaskPart(input.jobId)}.mp4`;
    await assertR2StorageActive();
    const stored = await storagePutFromPath(storageKey, outputPath, "video/mp4");
    const outputAspectRatio = isVideoAdOverlay ? "9:16" : "1:1";
    const stagedOutput = await stageAndInspectArtifact({
      storageRef: stored.key,
      expectedSize: output.sizeBytes,
      expectedChecksum: output.checksum,
      aspectRatio: outputAspectRatio,
    });
    try {
      const expectedHeight = isVideoAdOverlay ? 1920 : 1080;
      if (
        stagedOutput.width !== 1080 ||
        stagedOutput.height !== expectedHeight ||
        Math.abs(stagedOutput.duration - outputDurationSeconds) > 1.25
      ) {
        fail("REELS_COMPOSITION_OUTPUT_PROBE_MISMATCH", "ผล render ไม่ตรงสัดส่วน 1:1 หรือความยาวเป้าหมายของวิดีโอ");
      }
    } finally {
      await rm(stagedOutput.directory, { recursive: true, force: true }).catch(() => undefined);
    }

    const metadata = {
      runId: workerInput.runId,
      inputFingerprint: workerInput.inputFingerprint,
      sourceVideoArtifactId: source.artifact.id,
      sourceVideoChecksum: source.expectedChecksum,
      sourceRenderWorkerJobId: source.renderJob.id,
      imageVariant: source.image.variant,
      compositionMode: workerInput.compositionMode,
      imageStorageKey: source.image.storageKey,
      imageChecksum: stagedImage.checksum,
      checksumSha256: output.checksum,
      sizeBytes: output.sizeBytes,
      contentType: "video/mp4",
      width: stagedOutput.width,
      height: stagedOutput.height,
      durationSeconds: stagedOutput.duration,
      frameRate: stagedOutput.frameRate,
      hasAudio: stagedOutput.hasAudio,
      composition: isVideoAdOverlay ? "video_with_ad_overlay" : "video_left_poster_right",
      aspectRatio: outputAspectRatio,
    };
    const [inserted] = await db.insert(workerArtifacts).values({
      workerJobId: input.jobId,
      artifactType: MARKETPLACE_REELS_COMPOSITION_ARTIFACT_TYPE,
      storageRef: stored.key,
      metadataJson: metadata,
    }).onConflictDoNothing().returning({ id: workerArtifacts.id, storageRef: workerArtifacts.storageRef });
    const artifact = inserted ?? (await db.select({ id: workerArtifacts.id, storageRef: workerArtifacts.storageRef }).from(workerArtifacts).where(and(
      eq(workerArtifacts.workerJobId, input.jobId),
      eq(workerArtifacts.storageRef, stored.key),
    )).limit(1))[0];
    if (!artifact) throw new Error("REELS_COMPOSITION_ARTIFACT_NOT_PERSISTED");
    await input.reportProgress?.({ progress: 100, stage: "completed" });
    return { artifactId: artifact.id, storageRef: artifact.storageRef, inputFingerprint: workerInput.inputFingerprint };
  } finally {
    await rm(stagedVideo.directory, { recursive: true, force: true }).catch(() => undefined);
    if (stagedImage) await rm(stagedImage.directory, { recursive: true, force: true }).catch(() => undefined);
    if (workDirectory) await rm(workDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function getMarketplaceAutoReviewReelsReadiness(input: {
  tenantId: string;
  userId: number;
  runId: string;
}) {
  const db = await resolveDb();
  const pkg = await loadAuthoritativePackage({ db, ...input }).catch(error => ({
    error: error instanceof TRPCError ? error.message : "Publishing readiness could not be determined",
    canListPages: error instanceof TRPCError && error.code === "PRECONDITION_FAILED",
  }));
  if ("error" in pkg && !pkg.canListPages) return { ready: false, reason: pkg.error, pages: [], finalArtifactId: null, finalVideoUrl: null };
  const pages = (await (await import("./socialPublishingService")).listPublishingPages(input.tenantId, input.userId))
    .filter(page => page.provider === "meta");
  if ("error" in pkg) return { ready: false, reason: pkg.error, pages, finalArtifactId: null, finalVideoUrl: null };
  const hasPage = pages.some(page => page.publishingReady);
  return {
    ready: hasPage,
    reason: hasPage ? null : "Connect a Facebook Page and enable publishing in Social Channels",
    pages,
    savedCaption: pkg.caption,
    savedHashtags: pkg.hashtags,
    hasAffiliateLink: Boolean(pkg.affiliateUrl),
    contentMode: pkg.contentMode,
    finalArtifactId: pkg.artifact.id,
    finalVideoUrl: storedMediaUrl(pkg.artifact.storageRef),
  };
}

export async function saveMarketplaceAutoReviewReelsDraft(input: {
  tenantId: string;
  userId: number;
  runId: string;
  snapshot: z.infer<typeof publishSnapshotSchema>;
}) {
  const snapshot = publishSnapshotSchema.parse(input.snapshot);
  return saveMarketplaceAutoReviewUnpublishedDraft({
    tenantId: input.tenantId,
    userId: input.userId,
    runId: input.runId,
    format: "facebook_reel",
    snapshot,
  });
}

export async function startMarketplaceAutoReviewReelsPublish(input: {
  tenantId: string;
  userId: number;
  runId: string;
  pageId: number;
  targetPlatform?: "facebook" | "instagram";
  scheduledAt?: string;
  snapshot: z.infer<typeof publishSnapshotSchema>;
}) {
  const targetPlatform = input.targetPlatform ?? "facebook";
  const snapshot = publishSnapshotSchema.parse(input.snapshot);
  let scheduledAt = parseMarketplaceAutoReviewScheduledAt(input.scheduledAt);
  if (scheduledAt && snapshot.affiliateMode === "manual_native") fail("MANUAL_HANDOFF_CANNOT_BE_SCHEDULED", "Manual Facebook product tagging cannot be scheduled", "BAD_REQUEST");
  if (scheduledAt && scheduledAt.getTime() < Date.now() + 30 * 60_000) {
    fail("SCHEDULED_AT_TOO_SOON", "ตั้งเวลา Reel ล่วงหน้าอย่างน้อย 30 นาที เพื่อให้ Facebook รับไฟล์และจัดคิวได้ทัน", "BAD_REQUEST");
  }
  const db = await resolveDb();
  const pkg = await loadAuthoritativePackage({
    db, tenantId: input.tenantId, userId: input.userId, runId: input.runId,
    compositionArtifactId: snapshot.compositionArtifactId,
    compositionImageVariant: snapshot.compositionImageVariant,
    compositionMode: snapshot.compositionMode,
    compositionOverlayPosition: snapshot.compositionOverlayPosition,
    compositionOverlayScalePercent: snapshot.compositionOverlayScalePercent,
  });
  const isCombinedVideo =
    !snapshot.compositionArtifactId || snapshot.compositionMode === "video_ad_overlay";
  const manualVideoPostMarker = record(
    record(pkg.run.metadataJson)[
      isCombinedVideo ? "manualCombinedVideoPost" : "manualSplitScreenVideoPost"
    ]
  );
  if (
    manualVideoPostMarker.method === "manual"
  ) {
    fail(
      "REEL_SOURCE_ALREADY_PUBLISHED",
      `วิดีโอ${isCombinedVideo ? "รวม" : "แบ่งจอ"}นี้ถูกทำเครื่องหมายว่าโพสต์เองแล้ว จึงไม่สามารถเข้าคิวโพสต์ซ้ำได้`,
      "PRECONDITION_FAILED"
    );
  }
  const { listPublishingPages } = await import("./socialPublishingService");
  const selectedPageReadiness = (await listPublishingPages(input.tenantId, input.userId))
    .find(page => page.id === input.pageId);
  if (!selectedPageReadiness?.publishingReady || selectedPageReadiness.provider !== "meta") {
    fail("FACEBOOK_PAGE_NOT_READY", selectedPageReadiness?.publishingIssue ?? "Select an active Facebook Page with verified publishing permission");
  }
  if (scheduledAt && targetPlatform === "facebook") {
    scheduledAt = await resolveFacebookPageScheduledAt(db, {
      tenantId: input.tenantId,
      pageId: input.pageId,
      requestedAt: scheduledAt,
    });
  }
  const affiliateMode = !pkg.affiliateUrl && (
      targetPlatform === "facebook" && pkg.contentMode === "product_inspired" ||
      pkg.contentMode === "tips_knowledge_commerce"
    ) &&
      ["description", "first_comment"].includes(snapshot.affiliateMode)
    ? "none"
    : snapshot.affiliateMode;
  // First-comment permission is checked after publishing; the user's mode selection authorizes the comment.
  if (["description", "first_comment"].includes(affiliateMode) && !pkg.affiliateUrl) fail("AFFILIATE_LINK_MISSING", "No canonical affiliate URL is stored for this product");
  const sourcePublicationRows = await db.select({
    id: socialPosts.id,
    status: socialPosts.status,
    metadata: socialPosts.metadata,
  }).from(socialPosts).where(and(
    eq(socialPosts.tenantId, input.tenantId),
    eq(socialPosts.pageId, input.pageId),
    sql`${socialPosts.metadata}->>'source' = 'marketplace_auto_review_reels'`,
    sql`${socialPosts.metadata}->>'autoReviewRunId' = ${pkg.run.id}`,
    snapshot.compositionArtifactId
      ? sql`${socialPosts.metadata}->'snapshot'->>'compositionArtifactId' IS NOT NULL`
      : sql`${socialPosts.metadata}->'snapshot'->>'compositionArtifactId' IS NULL`,
    ...(snapshot.compositionArtifactId
      ? [sql`COALESCE(${socialPosts.metadata}->'snapshot'->>'compositionMode', 'split_screen') = ${snapshot.compositionMode ?? "split_screen"}`]
      : []),
    sql`COALESCE(${socialPosts.metadata}->'snapshot'->>'targetPlatform', 'facebook') = ${targetPlatform}`,
  )).orderBy(desc(socialPosts.createdAt));
  const sameSourceRows = sourcePublicationRows;
  const sourcePostIds = sameSourceRows.map(row => String(row.id));
  const sourceJobs = sourcePostIds.length ? await db.select({
    id: workerJobs.id,
    status: workerJobs.status,
    startedAt: workerJobs.startedAt,
    inputPostId: sql<string | null>`${workerJobs.inputJson}->>'postId'`,
  }).from(workerJobs).where(and(
    eq(workerJobs.tenantId, input.tenantId),
    eq(workerJobs.requestedByUserId, input.userId),
    eq(workerJobs.jobType, MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE),
    inArray(sql<string>`${workerJobs.inputJson}->>'postId'`, sourcePostIds),
  )).orderBy(desc(workerJobs.createdAt)) : [];
  const sourceJobByPostId = new Map<string, typeof sourceJobs[number]>();
  for (const job of sourceJobs) {
    if (job.inputPostId && !sourceJobByPostId.has(job.inputPostId)) sourceJobByPostId.set(job.inputPostId, job);
  }
  for (const row of sameSourceRows) {
    const metadata = record(row.metadata);
    const linkedJob = typeof metadata.publishingWorkerJobId === "string"
      ? sourceJobs.find(job => job.id === metadata.publishingWorkerJobId) ?? sourceJobByPostId.get(String(row.id))
      : sourceJobByPostId.get(String(row.id));
    const storedStatus = String(metadata.videoPublicationStatus ?? row.status);
    const recoveredStatus = linkedJob ? resolveUnstartedReelsPublicationStatus({
      publicationStatus: storedStatus,
      jobStatus: String(linkedJob.status),
      jobStartedAt: linkedJob.startedAt,
      hasExternalVideoSession: Boolean(metadata.externalVideoId || metadata.finishRequestedAt),
    }) : null;
    const status = recoveredStatus ?? storedStatus;
    if (status === "published") {
      fail("REEL_SOURCE_ALREADY_PUBLISHED", "วิดีโอชนิดนี้เผยแพร่บน Facebook Page ที่เลือกแล้ว ไม่สามารถส่งซ้ำได้", "PRECONDITION_FAILED");
    }
    if (ACTIVE_REELS_PUBLISH_STATES.has(status) || status === "needs_user_action") {
      fail("REEL_SOURCE_PUBLICATION_IN_PROGRESS", "วิดีโอชนิดนี้มีงานเผยแพร่ค้างอยู่ กรุณาตรวจสอบสถานะเดิมก่อนส่งซ้ำ", "PRECONDITION_FAILED");
    }
  }
  const canonical = {
    tenantId: input.tenantId,
    userId: input.userId,
    runId: pkg.run.id,
    productId: pkg.run.productId,
    finalVideoArtifactId: pkg.artifact.id,
    artifactChecksum: pkg.expectedChecksum,
    renderWorkerJobId: pkg.renderJob.id,
    ...(snapshot.compositionArtifactId ? { compositionArtifactId: snapshot.compositionArtifactId } : {}),
    ...(snapshot.compositionArtifactId ? {
      compositionImageVariant: snapshot.compositionImageVariant,
      compositionMode: snapshot.compositionMode ?? "split_screen",
      ...(snapshot.compositionMode === "video_ad_overlay" ? {
        compositionOverlayPosition: snapshot.compositionOverlayPosition,
        compositionOverlayScalePercent: snapshot.compositionOverlayScalePercent,
      } : {}),
    } : {}),
    caption: snapshot.caption,
    hashtags: snapshot.hashtags,
    affiliateUrl: affiliateMode === "none" ? null : pkg.affiliateUrl,
    targetPageId: input.pageId,
    targetPlatform,
    affiliateMode,
    aiGenerated: snapshot.aiGenerated,
    commercialDisclosure: snapshot.commercialDisclosure,
    publicationFormat: targetPlatform === "instagram" ? "instagram_reel" : "facebook_reel",
    scheduledAt: scheduledAt?.toISOString() ?? null,
    scheduleDispatchMode: scheduledAt ? "LOCAL_COMPLIANCE_GATE" : null,
  };
  const intentHash = hashJson(canonical);
  const [existing] = await db.select().from(socialPosts).where(and(
    eq(socialPosts.tenantId, input.tenantId),
    eq(socialPosts.pageId, input.pageId),
    sql`${socialPosts.metadata}->>'source' = 'marketplace_auto_review_reels'`,
    sql`${socialPosts.metadata}->>'intentHash' = ${intentHash}`,
  )).limit(1);
  const existingMetadata = record(existing?.metadata);
  const existingPublicationStatus = String(existingMetadata.videoPublicationStatus ?? "queued");
  const [priorPublishJob] = existing ? await db.select({
    status: workerJobs.status,
    startedAt: workerJobs.startedAt,
  }).from(workerJobs).where(and(
    eq(workerJobs.tenantId, input.tenantId),
    eq(workerJobs.requestedByUserId, input.userId),
    eq(workerJobs.jobType, MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE),
    existingMetadata.publishingWorkerJobId
      ? eq(workerJobs.id, String(existingMetadata.publishingWorkerJobId))
      : sql`${workerJobs.inputJson}->>'postId' = ${String(existing.id)}`,
  )).orderBy(desc(workerJobs.createdAt)).limit(1) : [];
  const recoveredQueueStatus = priorPublishJob ? resolveUnstartedReelsPublicationStatus({
    publicationStatus: existingPublicationStatus,
    jobStatus: String(priorPublishJob.status),
    jobStartedAt: priorPublishJob.startedAt,
    hasExternalVideoSession: Boolean(existingMetadata.externalVideoId || existingMetadata.finishRequestedAt),
  }) : null;
  const retryableWithoutExternalSession = Boolean(
    existing && (
      (["failed", "needs_connection"].includes(existingPublicationStatus) && !existingMetadata.externalVideoId) ||
      recoveredQueueStatus === "failed" ||
      (existingMetadata.failureCode === "COMMERCIAL_PUBLISH_REVIEW_REQUIRED" && !existingMetadata.finishRequestedAt)
    ) && affiliateMode !== "manual_native"
  );
  const needsQueueRepair = Boolean(existing && existingPublicationStatus === "queued" && !existingMetadata.publishingWorkerJobId && affiliateMode !== "manual_native");
  if (existing && !retryableWithoutExternalSession && !needsQueueRepair) {
    return { postId: existing.id, status: existingPublicationStatus, intentHash };
  }
  const publishAttempt = retryableWithoutExternalSession
    ? Math.min(10, Math.max(1, Number(existingMetadata.publishAttempt ?? 1) + 1))
    : Math.max(1, Number(existingMetadata.publishAttempt ?? 1));

  const description = composeFacebookReelsDescription({
    caption: snapshot.caption,
    hashtags: snapshot.hashtags,
    commercialDisclosure: snapshot.commercialDisclosure,
    affiliateUrl: affiliateMode === "description" ? canonical.affiliateUrl : null,
  });
  const newMetadata = {
    source: "marketplace_auto_review_reels",
    autoReviewRunId: pkg.run.id,
    productId: pkg.run.productId,
    finalVideoArtifactId: pkg.artifact.id,
    artifactChecksum: pkg.expectedChecksum,
    renderWorkerJobId: pkg.renderJob.id,
    intentHash,
    publishAttempt,
    snapshot: canonical,
    creativeAttribution: buildMarketplaceAutoReviewCreativeAttribution(pkg.run.metadataJson),
    ...(existingMetadata.failureCode === "COMMERCIAL_PUBLISH_REVIEW_REQUIRED" && !existingMetadata.finishRequestedAt
      ? { externalVideoId: existingMetadata.externalVideoId, uploadUrl: existingMetadata.uploadUrl }
      : {}),
    videoPublicationStatus: (scheduledAt ? "scheduled" : "queued") satisfies ReelsPublishState,
    ...(scheduledAt ? { scheduledAt: scheduledAt.toISOString() } : {}),
    ...(scheduledAt ? { scheduleDispatchMode: "LOCAL_COMPLIANCE_GATE" } : {}),
    affiliateLinkStatus: canonical.affiliateUrl ? (affiliateMode === "first_comment" ? "pending_first_comment" : "pending") : "none",
    commercialDisclosureStatus: snapshot.commercialDisclosure ? "included_in_description" : "not_provided",
    attributionVerificationStatus: "unverified",
    aiDisclosure: snapshot.aiGenerated,
    reconciliation: { state: "not_started" },
  };
  let post: { id: number } | undefined;
  if (existing) {
    [post] = await db.update(socialPosts).set({
        status: scheduledAt ? "scheduled" : "draft",
        scheduledAt,
        contentText: description,
        contentLink: affiliateMode === "description" ? canonical.affiliateUrl : null,
        errorMessage: null,
        metadata: newMetadata,
        updatedAt: new Date(),
      }).where(eq(socialPosts.id, existing.id)).returning({ id: socialPosts.id });
  } else {
    try {
      [post] = await db.insert(socialPosts).values({
        tenantId: input.tenantId,
        pageId: input.pageId,
        status: scheduledAt ? "scheduled" : "draft",
        scheduledAt,
        contentText: description,
        contentLink: affiliateMode === "description" ? canonical.affiliateUrl : null,
        mediaRefs: null,
        createdByUserId: input.userId,
        metadata: newMetadata,
      }).returning({ id: socialPosts.id });
    } catch (error) {
      if ((error as { code?: unknown })?.code !== "23505") throw error;
      const [concurrentIntent] = await db.select({ id: socialPosts.id, metadata: socialPosts.metadata }).from(socialPosts).where(and(
        eq(socialPosts.tenantId, input.tenantId),
        eq(socialPosts.pageId, input.pageId),
        sql`${socialPosts.metadata}->>'source' = 'marketplace_auto_review_reels'`,
        sql`${socialPosts.metadata}->>'intentHash' = ${intentHash}`,
      )).limit(1);
      if (!concurrentIntent) throw error;
      return { postId: concurrentIntent.id, status: record(concurrentIntent.metadata).videoPublicationStatus ?? "queued", intentHash };
    }
  }
  if (!post) fail("SOCIAL_POST_CREATE_FAILED", "Could not create publishing intent", "INTERNAL_SERVER_ERROR");

  if (affiliateMode === "manual_native") {
    const [libraryItem] = pkg.run.resultLibraryItemId
      ? await db.select({ id: libraryItems.id }).from(libraryItems).where(and(
          eq(libraryItems.id, pkg.run.resultLibraryItemId),
          eq(libraryItems.tenantId, input.tenantId),
          eq(libraryItems.ownerUserId, input.userId),
          eq(libraryItems.itemType, "video"),
          eq(libraryItems.visibility, "private"),
          isNull(libraryItems.deletedAt),
          sql`${libraryItems.metadata}->>'source_type' = 'marketplace_auto_review_render'`,
          sql`${libraryItems.metadata}->>'auto_review_run_id' = ${pkg.run.id}`,
          sql`${libraryItems.metadata}->>'media_job_id' = ${pkg.renderJob.id}`,
        )).limit(1)
      : [];
    const metadata = {
      source: "marketplace_auto_review_reels",
      autoReviewRunId: pkg.run.id,
      productId: pkg.run.productId,
      finalVideoArtifactId: pkg.artifact.id,
      artifactChecksum: pkg.expectedChecksum,
      renderWorkerJobId: pkg.renderJob.id,
      intentHash,
      snapshot: canonical,
      videoPublicationStatus: "needs_user_action" satisfies ReelsPublishState,
      affiliateLinkStatus: "manual_handoff",
      commercialDisclosureStatus: snapshot.commercialDisclosure ? "prepared_for_manual_handoff" : "not_provided",
      attributionVerificationStatus: "unverified",
      aiDisclosure: snapshot.aiGenerated,
      manualHandoff: {
        state: "prepared",
        ...(libraryItem ? { libraryItemId: libraryItem.id } : {}),
        affiliateUrl: pkg.affiliateUrl,
        instructions: libraryItem
          ? `เปิดวิดีโอรวมใน Library แล้วใช้เครื่องมือสร้าง Reel ของ ${targetPlatform === "instagram" ? "Instagram" : "Facebook"} เพื่อติดแท็กสินค้าและเปิดเผยความสัมพันธ์เชิงพาณิชย์ก่อนเผยแพร่`
          : `ดาวน์โหลดวิดีโอรวมจากงาน Auto Review นี้ แล้วใช้เครื่องมือสร้าง Reel ของ ${targetPlatform === "instagram" ? "Instagram" : "Facebook"} เพื่อติดแท็กสินค้าและเปิดเผยความสัมพันธ์เชิงพาณิชย์ก่อนเผยแพร่`,
      },
    };
    await db.update(socialPosts).set({
      contentText: composeFacebookReelsDescription({
        caption: snapshot.caption,
        hashtags: snapshot.hashtags,
        commercialDisclosure: snapshot.commercialDisclosure,
      }),
      contentLink: pkg.affiliateUrl,
      metadata,
      updatedAt: new Date(),
    }).where(eq(socialPosts.id, post.id));
    return { postId: post.id, status: "needs_user_action" as const, intentHash, manualHandoff: true };
  }

  try {
    const jobKeys = buildMarketplaceAutoReviewPublishJobKeys({ format: "reels", intentHash, attempt: publishAttempt, purpose: "publish" });
    const job = await createControlPlaneJob({
      context: {
        tenantId: input.tenantId,
        actorType: "user",
        actorId: input.userId,
      authorizationScope: targetPlatform === "instagram"
        ? "marketplace-auto-review:instagram-reels-publish"
        : "marketplace-auto-review:facebook-reels-publish",
        correlationId: `marketplace-reels:${pkg.run.id}`,
        idempotencyKey: jobKeys.idempotencyKey,
      },
      definition: {
        contractVersion: MARKETPLACE_REELS_CONTRACT_VERSION,
        jobType: MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE,
        executionClass: "long",
        input: { postId: post.id, runId: pkg.run.id, intentHash },
        ...(scheduledAt ? { scheduledAt: scheduledAt.toISOString() } : {}),
        idempotencyKey: jobKeys.idempotencyKey,
        activeDedupeKey: jobKeys.activeDedupeKey,
        // Keep the whole job single-attempt; replay after a Meta request can duplicate a post.
        // Transient storage reads retry inside preflight, before a Meta session starts.
        retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, jitter: "bounded", deadlineMs: 30 * 60_000, allowedErrorClasses: [] },
        timeoutPolicy: { softTimeoutMs: 15 * 60_000, hardTimeoutMs: 30 * 60_000 },
        // Instagram shares the existing Meta Reel worker path; do not add a
        // separate capability that would leave jobs waiting for a new worker.
        requiredCapabilities: { runtime: "node_job_worker", provider: "meta", format: "facebook_reel" },
      },
      createOptions: { runtimeType: "node_job_worker", admissionMode: "durable_queue" },
    });
    const metadata = record((await db.select({ metadata: socialPosts.metadata }).from(socialPosts).where(eq(socialPosts.id, post.id)).limit(1))[0]?.metadata);
    await db.update(socialPosts).set({ metadata: { ...metadata, publishingWorkerJobId: job.jobId }, updatedAt: new Date() }).where(eq(socialPosts.id, post.id));
    return { postId: post.id, jobId: job.jobId, status: scheduledAt ? "scheduled" as const : "queued" as const, intentHash };
  } catch (error) {
    await db.update(socialPosts).set({
      status: "failed",
      errorMessage: "Publishing job could not be queued. Retry from this run; no Facebook post was requested.",
      metadata: { ...newMetadata, videoPublicationStatus: "failed", failureCode: "JOB_ADMISSION_FAILED" },
      updatedAt: new Date(),
    }).where(eq(socialPosts.id, post.id));
    throw error;
  }
}

export function selectExecutableFfprobe(
  candidates: Array<string | undefined>,
  canExecute: (candidate: string) => boolean = candidate => {
    try {
      accessSync(candidate, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  },
): string {
  return candidates.find(candidate => candidate && canExecute(candidate)) ?? "ffprobe";
}

const MEDIA_STORAGE_READ_MAX_ATTEMPTS = 2;
const MEDIA_STORAGE_READ_RETRY_BASE_DELAY_MS = 250;
const TRANSIENT_MEDIA_STORAGE_ERROR_CODES = new Set([
  "ECONNABORTED",
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "ERR_STREAM_PREMATURE_CLOSE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "RequestTimeout",
  "SlowDown",
  "Throttling",
  "ServiceUnavailable",
]);

type MarketplaceReelsPreflightFailureCode =
  | "MEDIA_STORAGE_READ_FAILED"
  | "MEDIA_STORAGE_READ_INTERRUPTED"
  | "MEDIA_PREFLIGHT_FFPROBE_UNAVAILABLE"
  | "MEDIA_PREFLIGHT_FFPROBE_FAILED"
  | "MEDIA_PREFLIGHT_INVALID"
  | "MEDIA_PREFLIGHT_TIMEOUT";

class MarketplaceReelsMediaPreflightError extends Error {
  readonly code: MarketplaceReelsPreflightFailureCode;
  readonly stage: "storage_read" | "ffprobe";
  readonly retryable: boolean;
  readonly attempts: number;
  readonly bytesRead?: number;
  readonly durationMs?: number;
  readonly exitCode?: number | null;

  constructor(input: {
    code: MarketplaceReelsPreflightFailureCode;
    stage: "storage_read" | "ffprobe";
    retryable: boolean;
    attempts: number;
    bytesRead?: number;
    durationMs?: number;
    exitCode?: number | null;
  }) {
    super(input.code);
    this.name = "MarketplaceReelsMediaPreflightError";
    this.code = input.code;
    this.stage = input.stage;
    this.retryable = input.retryable;
    this.attempts = input.attempts;
    this.bytesRead = input.bytesRead;
    this.durationMs = input.durationMs;
    this.exitCode = input.exitCode;
  }
}

function errorChain(value: unknown): Record<string, unknown>[] {
  const chain: Record<string, unknown>[] = [];
  let current: unknown = value;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth += 1) {
    const candidate = current as Record<string, unknown>;
    chain.push(candidate);
    current = candidate.cause;
  }
  return chain;
}

function nestedBytesRead(error: unknown): number | undefined {
  for (const candidate of errorChain(error)) {
    const value = Number(candidate.bytesRead);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  return undefined;
}

export function isTransientMediaStorageReadError(error: unknown): boolean {
  return errorChain(error).some(candidate => {
    const code = String(candidate.code ?? candidate.Code ?? "");
    const name = String(candidate.name ?? "");
    const message = String(candidate.message ?? "").toLowerCase();
    const stack = String(candidate.stack ?? "");
    const response = candidate.$metadata && typeof candidate.$metadata === "object"
      ? candidate.$metadata as Record<string, unknown>
      : {};
    const statusCode = Number(response.httpStatusCode);

    return TRANSIENT_MEDIA_STORAGE_ERROR_CODES.has(code) ||
      [408, 425, 429, 500, 502, 503, 504].includes(statusCode) ||
      ["TimeoutError", "RequestTimeout", "SlowDown", "Throttling", "ServiceUnavailable"].includes(name) ||
      /socket hang up|connection reset|connection closed|premature close|timed out/.test(message) ||
      (message === "aborted" && /TLSSocket\.socketCloseListener/.test(stack));
  });
}

export async function retryTransientMediaStorageRead<T>(
  operation: (attempt: number) => Promise<T>,
  options: {
    sleep?: (milliseconds: number) => Promise<void>;
    onRetry?: (input: { attempt: number; maxAttempts: number; bytesRead?: number }) => void;
  } = {},
): Promise<{ value: T; attempts: number; durationMs: number }> {
  const sleep = options.sleep ?? (milliseconds => new Promise<void>(resolve => setTimeout(resolve, milliseconds)));
  const startedAt = Date.now();

  for (let attempt = 1; attempt <= MEDIA_STORAGE_READ_MAX_ATTEMPTS; attempt += 1) {
    try {
      return { value: await operation(attempt), attempts: attempt, durationMs: Date.now() - startedAt };
    } catch (error) {
      if (error instanceof TRPCError) throw error;

      const retryable = isTransientMediaStorageReadError(error);
      const bytesRead = nestedBytesRead(error);
      if (retryable && attempt < MEDIA_STORAGE_READ_MAX_ATTEMPTS) {
        options.onRetry?.({ attempt, maxAttempts: MEDIA_STORAGE_READ_MAX_ATTEMPTS, bytesRead });
        const jitterMs = Math.floor(Math.random() * 101);
        await sleep(MEDIA_STORAGE_READ_RETRY_BASE_DELAY_MS * attempt + jitterMs);
        continue;
      }

      throw new MarketplaceReelsMediaPreflightError({
        code: retryable ? "MEDIA_STORAGE_READ_INTERRUPTED" : "MEDIA_STORAGE_READ_FAILED",
        stage: "storage_read",
        retryable,
        attempts: attempt,
        bytesRead,
        durationMs: Date.now() - startedAt,
      });
    }
  }

  throw new MarketplaceReelsMediaPreflightError({
    code: "MEDIA_STORAGE_READ_FAILED",
    stage: "storage_read",
    retryable: false,
    attempts: MEDIA_STORAGE_READ_MAX_ATTEMPTS,
    durationMs: Date.now() - startedAt,
  });
}

function preflightFailureDetails(error: unknown): {
  code: string;
  stage: string;
  retryable: boolean;
  attempts: number;
  bytesRead?: number;
  durationMs?: number;
  exitCode?: number | null;
  userMessage: string;
} {
  const codedError = error instanceof TRPCError
    ? error.message.match(/^([A-Z0-9_]+):/)?.[1]
    : undefined;
  const typedError = error instanceof MarketplaceReelsMediaPreflightError ? error : null;
  const code = typedError?.code ?? codedError ?? "MEDIA_PREFLIGHT_FAILED";
  const stageByCode: Record<string, string> = {
    RENDER_ARTIFACT_STORAGE_MISMATCH: "storage_metadata",
    RENDER_ARTIFACT_INTEGRITY_FAILED: "integrity_check",
    FACEBOOK_REELS_MEDIA_UNSUPPORTED: "media_validation",
  };
  const stage = typedError?.stage ?? stageByCode[code] ??
    (code.startsWith("RENDER_ARTIFACT") ? "artifact_validation" :
      code.startsWith("MEDIA_PREFLIGHT") ? "ffprobe" : "preflight");
  const userMessages: Record<string, string> = {
    MEDIA_STORAGE_READ_INTERRUPTED: "The final video could not be read from storage after an automatic retry. No Facebook upload was started. Check storage availability, then retry publishing.",
    MEDIA_STORAGE_READ_FAILED: "The final video could not be read from storage. No Facebook upload was started. Check storage availability, then retry publishing.",
    MEDIA_PREFLIGHT_TIMEOUT: "The final video took too long to inspect. No Facebook upload was started. Check the render, then retry publishing.",
    MEDIA_PREFLIGHT_FFPROBE_UNAVAILABLE: "Video inspection is unavailable on the publishing worker. No Facebook upload was started; contact support.",
    MEDIA_PREFLIGHT_FFPROBE_FAILED: "The final video could not be inspected. No Facebook upload was started. Render the video again, then retry publishing.",
    MEDIA_PREFLIGHT_INVALID: "The final video could not be inspected. No Facebook upload was started. Render the video again, then retry publishing.",
    FACEBOOK_REELS_MEDIA_UNSUPPORTED: "The final video does not meet Facebook Reel format requirements. No Facebook upload was started.",
    RENDER_ARTIFACT_STORAGE_MISMATCH: "The stored final video is missing or its file metadata changed. No Facebook upload was started. Render the video again, then retry publishing.",
    RENDER_ARTIFACT_INTEGRITY_FAILED: "The final video's size or checksum did not match its verified metadata. No Facebook upload was started. Render the video again, then retry publishing.",
    RENDER_ARTIFACT_INTEGRITY_METADATA_MISSING: "The final video is missing verified file metadata. No Facebook upload was started. Render the video again, then retry publishing.",
  };
  const userMessage = userMessages[code] ?? "The final video failed the publishing preflight. No Facebook upload was started.";

  return {
    code,
    stage,
    retryable: typedError?.retryable ?? false,
    attempts: typedError?.attempts ?? 1,
    ...(typedError?.bytesRead !== undefined ? { bytesRead: typedError.bytesRead } : {}),
    ...(typedError?.durationMs !== undefined ? { durationMs: typedError.durationMs } : {}),
    ...(typedError?.exitCode !== undefined ? { exitCode: typedError.exitCode } : {}),
    userMessage,
  };
}

function resolveFfprobe(): string {
  return selectExecutableFfprobe([
    process.env.FFPROBE_PATH,
    "/usr/bin/ffprobe",
    "/usr/local/bin/ffprobe",
    join(homedir(), ".local/bin/ffprobe"),
  ]);
}

async function stageAndInspectArtifact(input: {
  storageRef: string;
  expectedSize: number;
  expectedChecksum: string;
  aspectRatio?: "9:16" | "1:1";
  maxDurationSeconds?: number;
}) {
  const directory = await mkdtemp(join(tmpdir(), "facebook-reels-"));
  try {
    const stagedRead = await retryTransientMediaStorageRead(async attempt => {
      const stored = await storageStreamFile(input.storageRef);
      if (!stored || stored.isPartial || stored.contentType !== "video/mp4" || stored.totalLength !== input.expectedSize) {
        fail("RENDER_ARTIFACT_STORAGE_MISMATCH", "Private MP4 object size or content type differs from its verified artifact metadata");
      }
      const filePath = join(directory, `final-video-${attempt}.mp4`);
      const digest = createHash("sha256");
      let byteCount = 0;
      const meter = new Transform({ transform(chunk, _encoding, callback) { byteCount += chunk.length; digest.update(chunk); callback(null, chunk); } });
      const source = stored.stream instanceof Readable ? stored.stream : Readable.fromWeb(stored.stream as ReadableStream<Uint8Array>);
      try {
        await pipeline(source, meter, createWriteStream(filePath, { flags: "wx" }));
      } catch (error) {
        await rm(filePath, { force: true }).catch(() => undefined);
        const enrichedError = new Error("Storage object stream interrupted", { cause: error });
        Object.assign(enrichedError, { bytesRead: byteCount });
        throw enrichedError;
      }
      return { filePath, byteCount, checksum: digest.digest("hex") };
    }, {
      onRetry: detail => console.warn("[marketplace-auto-review] retrying final video storage read", {
        stage: "storage_read",
        attempt: detail.attempt,
        maxAttempts: detail.maxAttempts,
        bytesRead: detail.bytesRead ?? 0,
      }),
    });
    const { filePath, byteCount, checksum } = stagedRead.value;
    if (stagedRead.attempts > 1) {
      console.info("[marketplace-auto-review] final video storage read recovered", {
        stage: "storage_read",
        attempts: stagedRead.attempts,
        durationMs: stagedRead.durationMs,
        bytesRead: byteCount,
      });
    }
    if (byteCount !== input.expectedSize || checksum !== input.expectedChecksum || byteCount > MAX_REELS_BYTES) {
      fail("RENDER_ARTIFACT_INTEGRITY_FAILED", "Final video checksum or size verification failed");
    }
    const probeStartedAt = Date.now();
    const probe = await new Promise<Record<string, any>>((resolve, reject) => {
      const child = spawn(resolveFfprobe(), ["-v", "error", "-show_streams", "-show_format", "-of", "json", filePath], { stdio: ["ignore", "pipe", "ignore"] });
      let stdout = "";
      const timeout = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new MarketplaceReelsMediaPreflightError({ code: "MEDIA_PREFLIGHT_TIMEOUT", stage: "ffprobe", retryable: false, attempts: 1, durationMs: Date.now() - probeStartedAt }));
      }, 10_000);
      child.stdout?.on("data", chunk => { stdout += chunk.toString(); });
      child.on("error", error => {
        clearTimeout(timeout);
        const code = (error as NodeJS.ErrnoException).code === "ENOENT"
          ? "MEDIA_PREFLIGHT_FFPROBE_UNAVAILABLE"
          : "MEDIA_PREFLIGHT_FFPROBE_FAILED";
        reject(new MarketplaceReelsMediaPreflightError({ code, stage: "ffprobe", retryable: false, attempts: 1, durationMs: Date.now() - probeStartedAt }));
      });
      child.on("close", code => {
        clearTimeout(timeout);
        if (code !== 0) {
          reject(new MarketplaceReelsMediaPreflightError({ code: "MEDIA_PREFLIGHT_FFPROBE_FAILED", stage: "ffprobe", retryable: false, attempts: 1, durationMs: Date.now() - probeStartedAt, exitCode: code }));
          return;
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new MarketplaceReelsMediaPreflightError({ code: "MEDIA_PREFLIGHT_INVALID", stage: "ffprobe", retryable: false, attempts: 1, durationMs: Date.now() - probeStartedAt }));
        }
      });
    });
    const streams = Array.isArray(probe.streams) ? probe.streams : [];
    const video = streams.find((stream: any) => stream.codec_type === "video");
    const audio = streams.find((stream: any) => stream.codec_type === "audio");
    const width = Number(video?.width);
    const height = Number(video?.height);
    const duration = Number(probe.format?.duration ?? video?.duration);
    const aspectRatio = input.aspectRatio ?? "9:16";
    const expectedAspectRatio = aspectRatio === "1:1" ? 1 : 9 / 16;
    const fpsParts = String(video?.avg_frame_rate ?? "0/1").split("/").map(Number);
    const frameRate = fpsParts[1] ? fpsParts[0] / fpsParts[1] : 0;
    const maxDurationSeconds = input.maxDurationSeconds ?? MAX_REELS_DURATION_SECONDS;
    if (!Number.isFinite(duration) || duration < 3 || duration > maxDurationSeconds) {
      const durationLabel = Number.isFinite(duration) ? `${duration.toFixed(2)} seconds` : "an unknown duration";
      fail("FACEBOOK_REELS_MEDIA_UNSUPPORTED", `Video duration must be 3–${maxDurationSeconds} seconds; received ${durationLabel}`);
    }
    if (
      probe.format?.format_name?.split(",").includes("mp4") !== true || video?.codec_name !== "h264" ||
      width < 540 || height < 960 || Math.abs(width / height - expectedAspectRatio) > 0.01 ||
      frameRate < 23 || frameRate > 61 || (audio && audio.codec_name !== "aac")
    ) fail("FACEBOOK_REELS_MEDIA_UNSUPPORTED", `Video must be H.264 MP4, ${aspectRatio}, with supported frame rate and AAC audio when present`);
    return {
      directory,
      filePath,
      byteCount,
      checksum,
      width,
      height,
      duration,
      frameRate,
      hasAudio: Boolean(audio),
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

function metaText(value: unknown): string | null {
  return nonemptyString(value);
}

export function isFacebookReelPublished(statusValue: unknown): boolean {
  const status = record(statusValue);
  const publishingPhase = record(status.publishing_phase);
  return status.video_status === "published" ||
    status.status === "published" ||
    publishingPhase.publish_status === "published";
}

function isFacebookReelPublicationAccepted(input: {
  status: unknown;
  finishResponse: unknown;
  scheduled: boolean;
}): boolean {
  if (input.scheduled) return false;
  const finishResponse = record(input.finishResponse);
  return isFacebookReelPublished(input.status) ||
    (finishResponse.success === true && Boolean(metaText(finishResponse.post_id)));
}

export function isFacebookReelScheduled(statusValue: unknown): boolean {
  const status = record(statusValue);
  const publishingPhase = record(status.publishing_phase);
  return status.video_status === "scheduled" || status.video_state === "SCHEDULED" ||
    publishingPhase.publish_status === "scheduled";
}

export const marketplaceAutoReviewReelsWorkerInputSchema = z.object({
  postId: z.number().int().positive(),
  runId: z.string().trim().min(1).max(64),
  intentHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export async function reconcileMarketplaceAutoReviewReelsPublication(input: {
  tenantId: string;
  userId: number;
  postId: number;
}) {
  const db = await resolveDb();
  const [row] = await db.select({ post: socialPosts, page: socialPages, connection: socialProviderConnections })
    .from(socialPosts)
    .innerJoin(socialPages, eq(socialPosts.pageId, socialPages.id))
    .innerJoin(socialProviderConnections, eq(socialPages.connectionId, socialProviderConnections.id))
    .where(and(
      eq(socialPosts.id, input.postId), eq(socialPosts.tenantId, input.tenantId),
      eq(socialPosts.createdByUserId, input.userId), eq(socialPages.tenantId, input.tenantId),
      eq(socialProviderConnections.tenantId, input.tenantId), eq(socialProviderConnections.userId, input.userId),
    )).limit(1);
  if (!row) fail("PUBLISH_INTENT_NOT_FOUND", "Publishing intent is unavailable", "NOT_FOUND");
  const metadata = record(row.post.metadata);
  const targetPlatform = record(metadata.snapshot).targetPlatform === "instagram" ? "instagram" : "facebook";
  if (targetPlatform === "instagram") {
    const containerId = nonemptyString(metadata.instagramContainerId);
    if (metadata.source !== "marketplace_auto_review_reels" || !containerId) fail("META_RECONCILIATION_UNAVAILABLE", "No persisted Instagram Reels container is available");
    const accessToken = decrypt(row.page.encryptedPageAccessToken ?? "");
    if (!accessToken) fail("META_RECONNECT_REQUIRED", "Reconnect the Meta Page before checking its status");
    const providerStatus = await getInstagramReelContainerStatus({ containerId, accessToken });
    const state = String(providerStatus.status_code ?? "unknown").toUpperCase();
    const isPublished = state === "PUBLISHED";
    const isProcessing = state === "IN_PROGRESS" || state === "FINISHED";
    const providerPostId = nonemptyString(metadata.instagramMediaId) ?? row.post.providerPostId;
    const nextMetadata = {
      ...metadata,
      externalStatus: providerStatus,
      reconciliation: { state: state.toLowerCase(), checkedAt: new Date().toISOString() },
      videoPublicationStatus: isPublished ? "published" : isProcessing ? "processing" : "needs_user_action",
      ...(isPublished ? { publishedAt: new Date().toISOString() } : {}),
    };
    await db.update(socialPosts).set({
      metadata: nextMetadata,
      status: isPublished ? "published" : isProcessing ? "draft" : "draft",
      providerPostId,
      publishedAt: isPublished ? new Date() : row.post.publishedAt,
      errorMessage: isPublished ? null : row.post.errorMessage,
      updatedAt: new Date(),
    }).where(eq(socialPosts.id, input.postId));
    if (isPublished) {
      await queueAndPublishReelsAffiliateComment({
        db, postId: input.postId, tenantId: input.tenantId, userId: input.userId,
        metadata: nextMetadata, affiliateUrl: nonemptyString(record(metadata.snapshot).affiliateUrl),
        page: row.page, connection: row.connection,
      });
    }
    return { status: nextMetadata.videoPublicationStatus, providerPostId, permalink: null, checkedAt: nextMetadata.reconciliation.checkedAt };
  }
  const videoId = nonemptyString(metadata.externalVideoId);
  if (metadata.source !== "marketplace_auto_review_reels" || !videoId) fail("META_RECONCILIATION_UNAVAILABLE", "No persisted Facebook Reels video ID is available");
  const accessToken = decrypt(row.page.encryptedPageAccessToken ?? "");
  if (!accessToken) fail("META_RECONNECT_REQUIRED", "Reconnect the Facebook Page before checking its status");
  const providerStatus = await getFacebookReelStatus({ pageId: row.page.providerPageId, videoId, accessToken });
  const status = record(providerStatus.status);
  const videoStatus = nonemptyString(status.video_status) ?? "unknown";
  const finishResponse = record(metadata.finishResponse);
  const providerPostId = nonemptyString(providerStatus.post_id) ?? nonemptyString(finishResponse.post_id) ?? nonemptyString(providerStatus.id) ?? row.post.providerPostId;
  const permalink = nonemptyString(providerStatus.permalink_url) ?? nonemptyString(providerStatus.permalink);
  const isScheduled = isFacebookReelScheduled(status);
  const isPublished = isFacebookReelPublicationAccepted({
    status,
    finishResponse,
    scheduled: isScheduled,
  });
  const nextMetadata = {
    ...metadata,
    externalStatus: providerStatus,
    reconciliation: { state: videoStatus, checkedAt: new Date().toISOString() },
    videoPublicationStatus: isPublished ? "published" : isScheduled ? "scheduled" : ["processing", "uploading", "ready", "upload_complete"].includes(videoStatus) ? "processing" : "needs_user_action",
    ...(permalink ? { permalink } : {}),
    ...(isPublished ? { publishedAt: new Date().toISOString() } : {}),
  };
  await db.update(socialPosts).set({
    metadata: nextMetadata,
    status: isPublished ? "published" : isScheduled ? "scheduled" : "draft",
    providerPostId,
    publishedAt: isPublished ? new Date() : row.post.publishedAt,
    errorMessage: isPublished ? null : row.post.errorMessage,
    updatedAt: new Date(),
  }).where(eq(socialPosts.id, input.postId));
  if (isPublished) {
    await queueAndPublishReelsAffiliateComment({
      db,
      postId: input.postId,
      tenantId: input.tenantId,
      userId: input.userId,
      metadata: nextMetadata,
      affiliateUrl: nonemptyString(record(metadata.snapshot).affiliateUrl),
      page: row.page,
      connection: row.connection,
    });
  }
  return {
    status: nextMetadata.videoPublicationStatus,
    providerPostId,
    permalink: permalink ?? null,
    checkedAt: nextMetadata.reconciliation.checkedAt,
  };
}

export async function resumeMarketplaceAutoReviewReelsUpload(input: {
  tenantId: string;
  userId: number;
  postId: number;
}) {
  const db = await resolveDb();
  const [post] = await db.select({ id: socialPosts.id, pageId: socialPosts.pageId, metadata: socialPosts.metadata })
    .from(socialPosts).where(and(
      eq(socialPosts.id, input.postId), eq(socialPosts.tenantId, input.tenantId),
      eq(socialPosts.createdByUserId, input.userId),
    )).limit(1);
  if (!post) fail("PUBLISH_INTENT_NOT_FOUND", "Publishing intent is unavailable", "NOT_FOUND");
  const metadata = record(post.metadata);
  const targetPlatform = record(metadata.snapshot).targetPlatform === "instagram" ? "instagram" : "facebook";
  const hasUploadSession = targetPlatform === "instagram"
    ? Boolean(nonemptyString(metadata.instagramContainerId) && nonemptyString(metadata.instagramUploadUrl))
    : Boolean(nonemptyString(metadata.externalVideoId) && nonemptyString(metadata.uploadUrl));
  if (metadata.source !== "marketplace_auto_review_reels" || !hasUploadSession ||
      (targetPlatform === "instagram" ? metadata.instagramPublishRequestedAt : metadata.finishRequestedAt)) {
    fail("REELS_UPLOAD_NOT_RESUMABLE", "This Reel is not in a safely resumable upload state");
  }
  const attempt = Math.min(10, Math.max(1, Number(metadata.resumeAttempt ?? 0) + 1));
  if (attempt === 10 && Number(metadata.resumeAttempt ?? 0) >= 10) fail("REELS_RESUME_LIMIT_REACHED", "The upload needs manual review before another resume attempt");
  const intentHash = nonemptyString(metadata.intentHash);
  const runId = nonemptyString(metadata.autoReviewRunId);
  if (!intentHash || !runId) fail("REELS_PUBLISH_INTENT_INVALID", "Publishing intent binding is incomplete");
  const nextMetadata = { ...metadata, resumeAttempt: attempt, videoPublicationStatus: "queued", reconciliation: { state: "resume_queued", checkedAt: new Date().toISOString() } };
  await db.update(socialPosts).set({ metadata: nextMetadata, errorMessage: null, updatedAt: new Date() }).where(eq(socialPosts.id, post.id));
  const jobKeys = buildMarketplaceAutoReviewPublishJobKeys({ format: "reels", intentHash, attempt, purpose: "resume" });
  const idempotencyKey = jobKeys.idempotencyKey;
  try {
    const job = await createControlPlaneJob({
      context: {
        tenantId: input.tenantId,
        actorType: "user",
        actorId: input.userId,
        authorizationScope: targetPlatform === "instagram" ? "marketplace-auto-review:instagram-reels-resume" : "marketplace-auto-review:facebook-reels-resume",
        correlationId: `marketplace-reels:${runId}`,
        idempotencyKey,
      },
      definition: {
        contractVersion: MARKETPLACE_REELS_CONTRACT_VERSION,
        jobType: MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE,
        executionClass: "long",
        input: { postId: post.id, runId, intentHash },
        idempotencyKey,
        activeDedupeKey: jobKeys.activeDedupeKey,
        retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, jitter: "bounded", deadlineMs: 30 * 60_000, allowedErrorClasses: [] },
        timeoutPolicy: { softTimeoutMs: 15 * 60_000, hardTimeoutMs: 30 * 60_000 },
        requiredCapabilities: { runtime: "node_job_worker", provider: "meta", format: "facebook_reel", mode: "resume" },
      },
      createOptions: { runtimeType: "node_job_worker", admissionMode: "durable_queue" },
    });
    await db.update(socialPosts).set({ metadata: { ...nextMetadata, publishingWorkerJobId: job.jobId }, updatedAt: new Date() }).where(eq(socialPosts.id, post.id));
    return { postId: post.id, jobId: job.jobId, status: "queued" as const };
  } catch (error) {
    await db.update(socialPosts).set({ metadata: { ...nextMetadata, videoPublicationStatus: "needs_user_action", failureCode: "RESUME_JOB_ADMISSION_FAILED" }, updatedAt: new Date() }).where(eq(socialPosts.id, post.id));
    throw error;
  }
}

export async function executeMarketplaceAutoReviewReelsPublish(input: {
  tenantId: string;
  userId: number;
  postId: number;
  runId: string;
  intentHash: string;
  reportProgress?: (input: Record<string, unknown>) => Promise<void> | void;
}) {
  const db = await resolveDb();
  const [postRow] = await db.select({ post: socialPosts, page: socialPages, connection: socialProviderConnections })
    .from(socialPosts)
    .innerJoin(socialPages, eq(socialPosts.pageId, socialPages.id))
    .innerJoin(socialProviderConnections, eq(socialPages.connectionId, socialProviderConnections.id))
    .where(and(
      eq(socialPosts.id, input.postId), eq(socialPosts.tenantId, input.tenantId),
      eq(socialPages.tenantId, input.tenantId), eq(socialProviderConnections.tenantId, input.tenantId),
      eq(socialProviderConnections.userId, input.userId),
    )).limit(1);
  if (!postRow) fail("PUBLISH_INTENT_NOT_FOUND", "Publishing intent is unavailable", "NOT_FOUND");
  const metadata = record(postRow.post.metadata);
  const snapshot = record(metadata.snapshot);
  if (metadata.source !== "marketplace_auto_review_reels" || metadata.autoReviewRunId !== input.runId || metadata.intentHash !== input.intentHash) fail("PUBLISH_INTENT_SCOPE_MISMATCH", "Publishing intent binding does not match the job");
  if (metadata.videoPublicationStatus === "published") {
    await db.update(socialPosts).set({ status: "published", metadata, updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
    await queueAndPublishReelsAffiliateComment({
      db,
      postId: input.postId,
      tenantId: input.tenantId,
      userId: input.userId,
      metadata,
      affiliateUrl: nonemptyString(record(snapshot).affiliateUrl),
      page: postRow.page,
      connection: postRow.connection,
    });
    return { status: "published", providerPostId: postRow.post.providerPostId };
  }
  const patchMetadata = async (patch: Record<string, unknown>, status?: ReelsPublishState) => {
    const next = { ...metadata, ...patch, ...(status ? { videoPublicationStatus: status } : {}) };
    Object.assign(metadata, next);
    await db.update(socialPosts).set({ metadata: next, updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
  };
  const page = postRow.page;
  const connectionMetadata = record(postRow.connection.metadata);
  const pageMetadata = record(page.metadata);
  const targetPlatform = snapshot.targetPlatform === "instagram" ? "instagram" : "facebook";
  const instagramAccount = record(pageMetadata.instagramBusinessAccount);
  const instagramUserId = metaText(instagramAccount.id);
  const grantedScopes = Array.isArray(postRow.connection.grantedScopes) ? postRow.connection.grantedScopes : [];
  const requiredScopes = targetPlatform === "instagram"
    ? ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement"]
    : ["pages_manage_posts", "pages_read_engagement", "pages_show_list"];
  if (
    connectionMetadata.permissionVerificationStatus !== "verified" ||
    !requiredScopes.every(scope => grantedScopes.includes(scope)) ||
    pageMetadata.canCreateContent !== true
  ) {
    await patchMetadata({ failureCode: "META_PERMISSION_OR_PAGE_TASK_MISSING" }, "needs_connection");
    return { status: "needs_connection" };
  }
  if (page.status !== "active" || !page.selectedForPublishing || !page.encryptedPageAccessToken) {
    await patchMetadata({ failureCode: "FACEBOOK_PAGE_NOT_READY" }, "needs_connection");
    return { status: "needs_connection" };
  }
  const expiresAt = page.tokenExpiresAt;
  if (expiresAt && expiresAt.getTime() <= Date.now()) {
    await patchMetadata({ failureCode: "FACEBOOK_PAGE_TOKEN_EXPIRED" }, "needs_connection");
    return { status: "needs_connection" };
  }
  const accessToken = decrypt(page.encryptedPageAccessToken);
  const providerPageId = page.providerPageId;
  if (!accessToken || !/^\d+$/.test(providerPageId)) {
    await patchMetadata({ failureCode: "FACEBOOK_PAGE_CREDENTIALS_INVALID" }, "needs_connection");
    return { status: "needs_connection" };
  }
  const scheduledAt = nonemptyString(metadata.scheduledAt);
  const localComplianceSchedule = metadata.scheduleDispatchMode === "LOCAL_COMPLIANCE_GATE";
  if (localComplianceSchedule && scheduledAt && Date.parse(scheduledAt) > Date.now()) {
    await patchMetadata({ failureCode: "SCHEDULED_PUBLISH_NOT_DUE" }, "failed");
    await db.update(socialPosts).set({ status: "failed", errorMessage: "Scheduled publishing is waiting for its due time. No Facebook request was made.", updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
    return { status: "failed" };
  }
  const scheduledPublishTime = localComplianceSchedule ? undefined : toFacebookScheduledPublishTime(scheduledAt);
  await patchMetadata({ progress: { stage: "preflight", percent: 5 } }, "preflight");
  let pkg: Awaited<ReturnType<typeof loadAuthoritativePackage>>;
  let inspected: Awaited<ReturnType<typeof stageAndInspectArtifact>>;
  try {
    pkg = await loadAuthoritativePackage({
      db, tenantId: input.tenantId, userId: input.userId, runId: input.runId,
      compositionArtifactId: typeof snapshot.compositionArtifactId === "string" ? snapshot.compositionArtifactId : undefined,
      compositionImageVariant: typeof snapshot.compositionImageVariant === "string"
        ? snapshot.compositionImageVariant as MarketplaceAutoReviewReelsCompositionInput["imageVariant"]
        : undefined,
      compositionMode: typeof snapshot.compositionMode === "string"
        ? snapshot.compositionMode as MarketplaceAutoReviewReelsCompositionInput["compositionMode"]
        : undefined,
      compositionOverlayPosition: typeof snapshot.compositionOverlayPosition === "string"
        ? snapshot.compositionOverlayPosition as MarketplaceReelsOverlayPosition
        : undefined,
      compositionOverlayScalePercent: typeof snapshot.compositionOverlayScalePercent === "number"
        ? snapshot.compositionOverlayScalePercent
        : undefined,
    });
    if (pkg.artifact.id !== snapshot.finalVideoArtifactId || pkg.expectedChecksum !== snapshot.artifactChecksum || pkg.renderJob.id !== snapshot.renderWorkerJobId) fail("PUBLISH_SNAPSHOT_ARTIFACT_CHANGED", "The final artifact changed after this publishing intent was created");
    inspected = await stageAndInspectArtifact({
      storageRef: pkg.artifact.storageRef,
      expectedSize: pkg.expectedSize,
      expectedChecksum: pkg.expectedChecksum,
      aspectRatio: pkg.composition?.compositionMode === "split_screen" ? "1:1" : "9:16",
    });
  } catch (error) {
    const failure = preflightFailureDetails(error);
    console.error("[marketplace-auto-review] final video preflight failed", {
      postId: input.postId,
      runId: input.runId,
      stage: failure.stage,
      code: failure.code,
      retryable: failure.retryable,
      attempts: failure.attempts,
      ...(failure.bytesRead !== undefined ? { bytesRead: failure.bytesRead } : {}),
      ...(failure.durationMs !== undefined ? { durationMs: failure.durationMs } : {}),
      ...(failure.exitCode !== undefined ? { ffprobeExitCode: failure.exitCode } : {}),
    });
    await patchMetadata({
      failureCode: failure.code,
      reconciliation: { state: "not_started", checkedAt: new Date().toISOString() },
    }, "failed");
    await db.update(socialPosts).set({ status: "failed", errorMessage: failure.userMessage, updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
    throw error;
  }
  let offset = 0;
  let externalVideoId = metaText(metadata.externalVideoId);
  let uploadUrl = metaText(metadata.uploadUrl);
  const description = composeFacebookReelsDescription({
    caption: String(snapshot.caption ?? ""),
    hashtags: Array.isArray(snapshot.hashtags) ? snapshot.hashtags.map(String) : [],
    commercialDisclosure: String(snapshot.commercialDisclosure ?? ""),
    affiliateUrl: snapshot.affiliateMode === "description" && typeof snapshot.affiliateUrl === "string" ? snapshot.affiliateUrl : null,
  });
  try {
    await input.reportProgress?.({ progress: 15, stage: "token_check" });
    await patchMetadata({ mediaPreflight: { status: "passed", ...inspected, filePath: undefined, directory: undefined } }, "token_check");
    if (targetPlatform === "instagram") {
      if (!instagramUserId) throw new Error("INSTAGRAM_ACCOUNT_NOT_CONNECTED");
      let containerId = metaText(metadata.instagramContainerId);
      let instagramUploadUrl = metaText(metadata.instagramUploadUrl);
      if (!containerId) {
        await patchMetadata({ reconciliation: { state: "creating_instagram_container" } }, "token_check");
        const session = await createInstagramReelContainer({
          instagramUserId,
          accessToken,
          caption: description,
          isAiGenerated: Boolean(snapshot.aiGenerated),
        });
        containerId = metaText(session.id);
        instagramUploadUrl = metaText(session.upload_url);
        if (!containerId || !instagramUploadUrl) throw new Error("INSTAGRAM_REELS_CONTAINER_UNCONFIRMED");
        externalVideoId = containerId;
        await patchMetadata({
          instagramContainerId: containerId,
          externalVideoId: containerId,
          instagramUploadUrl,
          externalSessionStartedAt: new Date().toISOString(),
          reconciliation: { state: "instagram_container_persisted" },
        }, "uploading");
      } else {
        externalVideoId = containerId;
      }

      const saveInstagramPublished = async (mediaId: string | null, externalStatus: Record<string, unknown>) => {
        await patchMetadata({
          instagramMediaId: mediaId,
          externalStatus,
          publishedAt: new Date().toISOString(),
          reconciliation: { state: "published", checkedAt: new Date().toISOString() },
          videoPublicationStatus: "published",
          affiliateLinkStatus: snapshot.affiliateMode === "description" ? "included_unverified" : snapshot.affiliateMode === "none" ? "none" : snapshot.affiliateMode === "first_comment" ? "pending_first_comment" : "manual_handoff",
          attributionVerificationStatus: "unverified",
        }, "published");
        await db.update(socialPosts).set({
          status: "published",
          providerPostId: mediaId,
          publishedAt: new Date(),
          errorMessage: null,
          updatedAt: new Date(),
        }).where(eq(socialPosts.id, input.postId));
        await queueAndPublishReelsAffiliateComment({
          db,
          postId: input.postId,
          tenantId: input.tenantId,
          userId: input.userId,
          metadata,
          affiliateUrl: nonemptyString(snapshot.affiliateUrl),
          page,
          connection: postRow.connection,
        });
        return { status: "published", providerPostId: mediaId };
      };

      let containerStatus = await getInstagramReelContainerStatus({ containerId, accessToken });
      let statusCode = String(containerStatus.status_code ?? "").toUpperCase();
      if (statusCode === "PUBLISHED") {
        return await saveInstagramPublished(metaText(metadata.instagramMediaId) ?? postRow.post.providerPostId, containerStatus);
      }
      if (statusCode !== "FINISHED" && !metadata.instagramUploadCompletedAt) {
        if (!instagramUploadUrl) throw new Error("INSTAGRAM_REELS_UPLOAD_SESSION_UNCONFIRMED");
        await input.reportProgress?.({ progress: 30, stage: "uploading" });
        await patchMetadata({ upload: { offset: 0, totalBytes: inspected.byteCount } }, "uploading");
        await uploadInstagramReelBinary({
          containerId,
          accessToken,
          uploadUrl: instagramUploadUrl,
          fileSize: inspected.byteCount,
          offset: 0,
          body: Readable.toWeb(createReadStream(inspected.filePath)) as ReadableStream<Uint8Array>,
        });
        await patchMetadata({
          instagramUploadCompletedAt: new Date().toISOString(),
          upload: { offset: inspected.byteCount, totalBytes: inspected.byteCount, completedAt: new Date().toISOString() },
        }, "processing");
      }

      await input.reportProgress?.({ progress: 70, stage: "processing" });
      for (let attempt = 0; attempt < 5; attempt += 1) {
        containerStatus = await getInstagramReelContainerStatus({ containerId, accessToken });
        statusCode = String(containerStatus.status_code ?? "").toUpperCase();
        if (statusCode !== "IN_PROGRESS") break;
        if (attempt < 4) await new Promise(resolve => setTimeout(resolve, 60_000));
      }
      if (statusCode === "PUBLISHED") {
        return await saveInstagramPublished(metaText(metadata.instagramMediaId) ?? postRow.post.providerPostId, containerStatus);
      }
      if (statusCode === "IN_PROGRESS") {
        await patchMetadata({ externalStatus: containerStatus, reconciliation: { state: "processing", checkedAt: new Date().toISOString() } }, "processing");
        return { status: "processing" };
      }
      if (statusCode !== "FINISHED") throw new Error(`INSTAGRAM_REELS_CONTAINER_${statusCode || "STATUS_UNCONFIRMED"}`);

      await patchMetadata({ instagramPublishRequestedAt: new Date().toISOString(), reconciliation: { state: "instagram_publish_requested" } }, "publish_requested");
      let publishResult: Record<string, unknown>;
      try {
        publishResult = await publishInstagramReelContainer({ instagramUserId, containerId, accessToken });
      } catch {
        const afterUncertainPublish = await getInstagramReelContainerStatus({ containerId, accessToken }).catch(() => null);
        if (String(afterUncertainPublish?.status_code ?? "").toUpperCase() === "PUBLISHED") {
          return await saveInstagramPublished(metaText(metadata.instagramMediaId), record(afterUncertainPublish));
        }
        await patchMetadata({ externalStatus: afterUncertainPublish, reconciliation: { state: "publish_uncertain", checkedAt: new Date().toISOString() } }, "reconciling");
        return { status: "reconciling" };
      }
      const mediaId = metaText(publishResult.id);
      await patchMetadata({ instagramMediaId: mediaId, finishResponse: publishResult }, "published");
      return await saveInstagramPublished(mediaId, publishResult);
    }
    if (externalVideoId) {
      const external = await getFacebookReelStatus({ pageId: providerPageId, videoId: externalVideoId, accessToken });
      const externalStatus = record(external.status);
      const postId = metaText(external.post_id) ?? metaText(external.id);
      if (scheduledPublishTime && isFacebookReelScheduled(externalStatus)) {
        await patchMetadata({ externalStatus: external, reconciliation: { state: "scheduled", checkedAt: new Date().toISOString() } }, "scheduled");
        await db.update(socialPosts).set({ status: "scheduled", providerPostId: postId, errorMessage: null, updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
        return { status: "scheduled", providerPostId: postId };
      }
      if (isFacebookReelPublicationAccepted({
        status: externalStatus,
        finishResponse: metadata.finishResponse,
        scheduled: Boolean(scheduledPublishTime),
      })) {
        const finishResponse = record(metadata.finishResponse);
        const publishedPostId = metaText(external.post_id) ?? metaText(finishResponse.post_id) ?? postId ?? postRow.post.providerPostId;
        await patchMetadata({
          externalStatus: external,
          publishedAt: new Date().toISOString(),
          permalink: metaText(external.permalink_url) ?? metaText(external.permalink),
          videoPublicationStatus: "published",
          affiliateLinkStatus: snapshot.affiliateMode === "description" ? "included_unverified" : snapshot.affiliateMode === "none" ? "none" : "manual_handoff",
          attributionVerificationStatus: "unverified",
        });
        await db.update(socialPosts).set({ status: "published", providerPostId: publishedPostId, publishedAt: new Date(), errorMessage: null, updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
        await queueAndPublishReelsAffiliateComment({
          db,
          postId: input.postId,
          tenantId: input.tenantId,
          userId: input.userId,
          metadata,
          affiliateUrl: nonemptyString(snapshot.affiliateUrl),
          page,
          connection: postRow.connection,
        });
        return { status: "published", providerPostId: publishedPostId, permalink: metaText(external.permalink_url) ?? null };
      }
      const uploadPhase = record(externalStatus.uploading_phase);
      const uploadStatus = metaText(uploadPhase.status) ?? metaText(externalStatus.uploading_phase);
      const offsetValue = Number(
        externalStatus.start_offset ?? externalStatus.offset ?? uploadPhase.start_offset ??
        uploadPhase.bytes_transferred ?? uploadPhase.bytes_transfered ?? 0
      );
      if (Number.isSafeInteger(offsetValue) && offsetValue >= 0 && offsetValue < inspected.byteCount) offset = offsetValue;
      if (uploadStatus === "complete" || uploadStatus === "uploaded") offset = inspected.byteCount;
    } else {
      await patchMetadata({ videoPublicationStatus: "token_check", reconciliation: { state: "starting_upload_session" } }, "token_check");
      const session = await startFacebookReelUpload({ pageId: providerPageId, accessToken });
      externalVideoId = metaText(session.video_id);
      uploadUrl = metaText(session.upload_url);
      if (!externalVideoId || !uploadUrl || !/^\d+$/.test(externalVideoId)) {
        await patchMetadata({ reconciliation: { state: "uncertain", reason: "meta_session_response_invalid" } }, "needs_user_action");
        return { status: "needs_user_action" };
      }
      // Persist the Meta session before uploading bytes so worker restarts can
      // resume and uncertain calls are reconciled against the same video ID.
      await patchMetadata({ externalVideoId, uploadUrl, externalSessionStartedAt: new Date().toISOString(), reconciliation: { state: "session_persisted" } }, "uploading");
    }
    if (!externalVideoId || !uploadUrl) {
      // A prior worker may have persisted the video ID but not the upload URL.
      // Status remains authoritative; never create a second session blindly.
      await patchMetadata({ reconciliation: { state: "session_incomplete", checkedAt: new Date().toISOString() } }, "needs_user_action");
      return { status: "needs_user_action" };
    }
    if (offset < inspected.byteCount) {
      await input.reportProgress?.({ progress: 30, stage: "uploading" });
      await patchMetadata({ upload: { offset, totalBytes: inspected.byteCount } }, "uploading");
      const result = await uploadFacebookReelBinary({
        videoId: externalVideoId,
        accessToken,
        uploadUrl,
        fileSize: inspected.byteCount,
        offset,
        body: Readable.toWeb(createReadStream(inspected.filePath)) as ReadableStream<Uint8Array>,
      });
      const uploaded = record(result);
      const accepted = uploaded.success === true || Number(uploaded.start_offset) >= inspected.byteCount || Number(uploaded.offset) >= inspected.byteCount;
      if (!accepted) {
        const status = await getFacebookReelStatus({ pageId: providerPageId, videoId: externalVideoId, accessToken }).catch(() => null);
        const state = record(record(status).status);
        const confirmedOffset = Number(state.start_offset ?? state.offset ?? 0);
        if (!Number.isSafeInteger(confirmedOffset) || confirmedOffset < inspected.byteCount) {
          await patchMetadata({ reconciliation: { state: "upload_uncertain", checkedAt: new Date().toISOString(), confirmedOffset: Number.isFinite(confirmedOffset) ? confirmedOffset : null } }, "needs_user_action");
          return { status: "needs_user_action" };
        }
      }
      await patchMetadata({ upload: { offset: inspected.byteCount, totalBytes: inspected.byteCount, completedAt: new Date().toISOString() } }, "processing");
    }
    await input.reportProgress?.({ progress: 70, stage: "processing" });
    if (metadata.finishRequestedAt) {
      const status = await getFacebookReelStatus({ pageId: providerPageId, videoId: externalVideoId, accessToken });
      const statusResponse = record(status);
      const statusObject = record(statusResponse.status);
      const videoStatus = metaText(statusObject.video_status) ?? "unknown";
      if (scheduledPublishTime && isFacebookReelScheduled(statusObject)) {
        const finishResponse = record(metadata.finishResponse);
        const scheduledPostId = metaText(statusResponse.post_id) ?? metaText(finishResponse.post_id) ?? metaText(statusResponse.id) ?? postRow.post.providerPostId;
        await patchMetadata({ externalStatus: status, reconciliation: { state: "scheduled", checkedAt: new Date().toISOString() } }, "scheduled");
        await db.update(socialPosts).set({ status: "scheduled", providerPostId: scheduledPostId, errorMessage: null, updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
        return { status: "scheduled", providerPostId: scheduledPostId };
      }
      if (isFacebookReelPublicationAccepted({
        status: statusObject,
        finishResponse: metadata.finishResponse,
        scheduled: Boolean(scheduledPublishTime),
      })) {
        const finishResponse = record(metadata.finishResponse);
        const publishedPostId = metaText(finishResponse.post_id) ?? metaText(statusResponse.id) ?? postRow.post.providerPostId;
        await patchMetadata({
          externalStatus: status,
          publishedAt: new Date().toISOString(),
          permalink: metaText(statusResponse.permalink_url) ?? metaText(statusResponse.permalink),
          reconciliation: { state: "published", checkedAt: new Date().toISOString() },
          affiliateLinkStatus: snapshot.affiliateMode === "description" ? "included_unverified" : snapshot.affiliateMode === "none" ? "none" : "manual_handoff",
          attributionVerificationStatus: "unverified",
        }, "published");
        await db.update(socialPosts).set({ status: "published", providerPostId: publishedPostId, publishedAt: new Date(), errorMessage: null, updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
        await queueAndPublishReelsAffiliateComment({
          db,
          postId: input.postId,
          tenantId: input.tenantId,
          userId: input.userId,
          metadata,
          affiliateUrl: nonemptyString(snapshot.affiliateUrl),
          page,
          connection: postRow.connection,
        });
        return { status: "published", providerPostId: publishedPostId, permalink: metaText(statusResponse.permalink_url) ?? null };
      }
      if (["ready", "processing", "upload_complete"].includes(videoStatus)) {
        await patchMetadata({ externalStatus: status, reconciliation: { state: videoStatus, checkedAt: new Date().toISOString() } }, "processing");
        return { status: "processing" };
      }
      await patchMetadata({ reconciliation: { state: "finish_uncertain", checkedAt: new Date().toISOString() } }, "needs_user_action");
      return { status: "needs_user_action" };
    }
    await patchMetadata({ finishRequestedAt: new Date().toISOString(), reconciliation: { state: "finish_requested" } }, "publish_requested");
    let finishResult: Record<string, unknown>;
    try {
      finishResult = await finishFacebookReelUpload({ pageId: providerPageId, videoId: externalVideoId, accessToken, description, isAiGenerated: Boolean(snapshot.aiGenerated), scheduledPublishTime });
    } catch {
      const status = await getFacebookReelStatus({ pageId: providerPageId, videoId: externalVideoId, accessToken }).catch(() => null);
      await patchMetadata({ externalStatus: status, reconciliation: { state: "finish_uncertain", checkedAt: new Date().toISOString() } }, "reconciling");
      return { status: "reconciling" };
    }
    const responsePostId = metaText(finishResult.post_id) ?? metaText(finishResult.id);
    const externalStatus = await getFacebookReelStatus({ pageId: providerPageId, videoId: externalVideoId, accessToken }).catch(() => null);
    const statusObject = record(externalStatus);
    const videoStatus = metaText(record(statusObject.status).video_status) ?? "processing";
    const scheduled = Boolean(scheduledPublishTime);
    const published = isFacebookReelPublicationAccepted({
      status: record(statusObject.status),
      finishResponse: finishResult,
      scheduled,
    });
    await patchMetadata({
      finishResponse: finishResult,
      externalStatus,
      permalink: metaText(finishResult.permalink_url) ?? metaText(statusObject.permalink_url),
      reconciliation: { state: published ? "published" : scheduled ? "scheduled" : "processing", checkedAt: new Date().toISOString() },
      ...(published ? { publishedAt: new Date().toISOString(), videoPublicationStatus: "published", affiliateLinkStatus: snapshot.affiliateMode === "description" ? "included_unverified" : snapshot.affiliateMode === "none" ? "none" : snapshot.affiliateMode === "first_comment" ? "pending_first_comment" : "manual_handoff" } : scheduled ? { videoPublicationStatus: "scheduled" } : {}),
      attributionVerificationStatus: "unverified",
    }, published ? "published" : scheduled ? "scheduled" : "processing");
    await db.update(socialPosts).set({
      status: published ? "published" : scheduled ? "scheduled" : "draft",
      providerPostId: responsePostId,
      publishedAt: published ? new Date() : null,
      errorMessage: null,
      updatedAt: new Date(),
    }).where(eq(socialPosts.id, input.postId));
    if (published) {
      await queueAndPublishReelsAffiliateComment({
        db,
        postId: input.postId,
        tenantId: input.tenantId,
        userId: input.userId,
        metadata,
        affiliateUrl: nonemptyString(snapshot.affiliateUrl),
        page,
        connection: postRow.connection,
      });
    }
    return { status: published ? "published" : scheduled ? "scheduled" : "processing", providerPostId: responsePostId, permalink: metaText(finishResult.permalink_url) };
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    const providerError = error instanceof Error ? error.message : "";
    const connectionIssue = ["META_TOKEN_INVALID", "META_PERMISSION_MISSING"].includes(providerError);
    const terminalStatus: ReelsPublishState = connectionIssue
      ? "needs_connection"
      : externalVideoId ? "needs_user_action" : "failed";
    await patchMetadata({
      failureCode: providerError.slice(0, 120) || "REELS_PUBLISH_FAILED",
      reconciliation: { state: externalVideoId ? "uncertain" : "not_started", checkedAt: new Date().toISOString() },
    }, terminalStatus);
    await db.update(socialPosts).set({
      status: externalVideoId ? "draft" : "failed",
      errorMessage: connectionIssue
        ? `Reconnect the Meta ${targetPlatform === "instagram" ? "account" : "Page"} or grant the required permission, then check status before continuing.`
        : externalVideoId
          ? `${targetPlatform === "instagram" ? "Instagram" : "Facebook"} may have received this video. Check its status before resuming to avoid duplicate publication.`
          : `${targetPlatform === "instagram" ? "Instagram" : "Facebook"} Reels publishing failed before an external video session was created.`,
      updatedAt: new Date(),
    }).where(eq(socialPosts.id, input.postId));
    return { status: terminalStatus };
  } finally {
    await rm(inspected.directory, { recursive: true, force: true }).catch(() => undefined);
  }
}
