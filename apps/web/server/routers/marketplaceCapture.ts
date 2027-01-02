import { hookIntensitySchema, openingHookSchema } from "../../shared/marketplaceAutoReview/visualHooks";
import crypto from "crypto";
import { mkdtemp, open, rm, stat } from "fs/promises";
import { createWriteStream } from "fs";
import { nanoid } from "nanoid";
import os from "os";
import path from "path";
import { pipeline } from "stream/promises";
import { TRPCError } from "@trpc/server";
import { getAppRuntimeConfig } from "../services/appRuntimeConfig";
import { z } from "zod";
import { STORYBOARD_VIDEO_PROMPT_MAX_CHARS } from "../../shared/storyboardPromptBudget";
import { MARKETPLACE_PRODUCT_COMPLIANCE_CATEGORIES } from "../../shared/marketplaceProductClassification";
import { AutoReviewCreativePresetSelectionSchema } from "../../shared/hyperframes/autoReviewCreativePresets";
import { HyperframesFinalCompositeSubtitlePresetSchema } from "../../shared/hyperframes/runtimeApiSchemas";
import {
  formatSocialGrowthAutoReviewGuidance,
  socialGrowthAutoReviewContextSchema,
} from "@shared/socialGrowth";
import {
  MARKETPLACE_CHARACTER_CAST_MAX,
  MARKETPLACE_CHARACTER_CAST_ROLES,
  MARKETPLACE_CHARACTER_DESCRIPTOR_MAX,
  MarketplaceCharacterCastInputSchema,
} from "../../shared/hyperframes/characterCast";
import { MARKETPLACE_START_FRAME_PROMPT_STYLES } from "../../shared/marketplaceCapture/startFramePromptStyle";
import {
  GEMINI_OMNI_MAX_IMAGE_UPLOAD_BYTES,
  GEMINI_OMNI_MAX_VIDEO_UPLOAD_BYTES,
} from "../../shared/geminiOmni";
import { adminProcedure, protectedProcedure, router } from "../_core/trpc";
import {
  signBearerToken,
  verifyBearerToken,
  verifyBearerTokenIgnoringExpiration,
} from "../_core/tokens";
import {
  assertR2StorageActive,
  storageDelete,
  storageHeadFile,
  storagePresignPut,
  storagePut,
  storageResolveUrl,
  storageStreamFile,
} from "../storage";
import { bRollEffectSchema, bRollIdSchema, bRollUploadSchema } from "../../shared/marketplaceAutoReview/bRoll";
import { animationStyleSchema, directedStyleSchema } from "../../shared/marketplaceAutoReview/animationStyles";
import { legacyMotionChange, legacyMotionState, saveLegacyMotion } from "../services/marketplaceLegacyMotion";
import { beginBRoll, completeBRoll, resolveBRoll } from "../services/marketplaceBRoll";
import { probeDurationSeconds } from "../services/verticalDramaEpisodeVideoAssembly";
import {
  assertMarketplaceProductVideoAccess,
  createMarketplaceProductVideo,
  deleteMarketplaceProductVideo,
  listMarketplaceProductVideos,
} from "../services/marketplaceProductVideoService";
import { STAGED_OVERLAY_ANCHORS } from "../services/marketplaceAutoReviewStagedRemotionRender";
import { generateMarketplaceStoryAnimationOptions, suggestMarketplaceAnimationInstruction } from "../services/marketplaceAutoReviewStoryAnimationDirector";
import { storyOverlaySchema } from "../../shared/marketplaceAutoReview/storyOverlays";
import {
  MARKETPLACE_STORY_ANIMATION_TEMPLATE_IDS,
  storyAnimationLayoutSchema,
} from "../../shared/marketplaceAutoReview/storyAnimation";
import {
  attachMarketplaceAutoReviewJobPreviews,
  listMarketplaceAutoReviewRunPages,
  listMarketplaceAutoReviewRunSeries,
} from "../services/marketplaceAutoReviewJobPreviewService";
import {
  generateVisualEntertainmentIdeas,
  visualEntertainmentIdeaResponseSchema,
} from "../services/visualEntertainmentIdeaGenerator";
import {
  generateDocumentaryVisualExplainerIdeas,
  documentaryVisualExplainerIdeaResponseSchema,
} from "../services/documentaryVisualExplainerIdeaGenerator";
import {
  DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_DOMAINS,
  DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_FORMATS,
} from "../../shared/marketplaceAutoReview/documentaryVisualExplainer";
import { MARKETPLACE_AUTO_REVIEW_CONTENT_MODES } from "../../shared/marketplaceAutoReview/emotionalDirection";
import { issueMarketplaceExtensionToken } from "../services/marketplaceExtensionAuthService";
import {
  getMarketplaceCaptureForUser,
  getMarketplaceCandidateBatchForUser,
  listMarketplaceCandidateBatchesForUser,
  listMarketplaceCapturesForUser,
  saveMarketplaceCaptureDraftEdits,
  discardMarketplaceCapture,
  retryMarketplaceCaptureImageMirror,
  getMarketplaceCaptureAdminOverview,
} from "../services/marketplaceCaptureService";
import { analyzeMarketplaceCapture } from "../services/marketplaceExtractionService";
import { VisualImageSearchUnavailableError } from "../services/vectorize-search";
import {
  addMarketplaceProductComplianceEvidence,
  createMarketplaceComplianceEvidenceUpload,
  getMarketplaceProductComplianceAdminDetail,
  getMarketplaceProductComplianceEvidenceReviewUrl,
  getMarketplaceProductComplianceProfile,
  listMarketplaceProductComplianceOptions,
  listMarketplaceProductComplianceAdminQueue,
  recheckMarketplaceProductCompliance,
  saveMarketplaceProductComplianceClassification,
  suggestMarketplaceProductClassification,
  verifyMarketplaceProductClassification,
  verifyMarketplaceProductComplianceEvidence,
} from "../services/marketplaceProductComplianceService";
import { LegacyComplianceClient } from "../services/legacyComplianceClient";
import {
  listLegacyComplianceMediaScans,
  requestLegacyComplianceMediaScans,
} from "../services/legacyComplianceMediaScanService";
import { compliancePolicyActionSchema, compliancePolicyCandidateSchema } from "./complianceAdminSchemas";
import {
  addMarketplaceProductImageFromUrl,
  confirmMarketplaceCapture,
  createManualMarketplaceProduct,
  deleteMarketplaceProduct,
  getMarketplaceProductWithAccess,
  getMarketplaceShareSettings,
  listMarketplaceProductImagesForMediaStudio,
  listMarketplaceProductsWithAccess,
  removeMarketplaceProductImage,
  saveMarketplaceShareSetting,
  searchSimilarMarketplaceProductsByImage,
  setMarketplaceProductHeroImage,
  setMarketplaceProductImageAutoReviewAngle,
  updateMarketplaceProductDetails,
  updateMarketplaceProductAffiliateLinks,
} from "../services/marketplaceProductService";
import {
  enqueueMarketplaceProductCaptionVariants,
  getMarketplaceProductCaptionJob,
} from "../services/marketplaceProductSocialCaptionJobs";
import {
  submitStagedAutoReviewFinalRender,
  approveMarketplaceAutoReviewPlanReview,
  cancelMarketplaceAutoReviewRun,
  getMarketplaceAutoReviewRun,
  listMarketplaceAutoReviewRuns,
  listMarketplaceAutoReviewRunProducts,
  queueMarketplaceAutoReviewAdvance,
  resolveMarketplaceAutoReviewRunawayReview,
  regenerateMarketplaceAutoReviewSequentialShot,
  generateMarketplaceAutoReviewSequentialShotPrompt,
  saveMarketplaceAutoReviewSequentialLanguagePlan,
  editMarketplaceAutoReviewSequentialShotImage,
  acceptMarketplaceAutoReviewSequentialShotImageEdit,
  discardMarketplaceAutoReviewSequentialShotImageEdit,
  requestMarketplaceAutoReviewPlanRedraft,
  saveMarketplaceAutoReviewSequentialShotOverride,
  selectMarketplaceAutoReviewImageAttemptForStoryboardReview,
  selectMarketplaceAutoReviewSequentialShotAlternate,
  enqueueMarketplaceAutoReviewRun,
  deleteMarketplaceAutoReviewRun,
  updateMarketplaceAutoReviewPlanShotDialogue,
  startMarketplaceAutoReviewDraftQualityQc,
  startMarketplaceAutoReviewDraftQualityQcRepair,
  selectMarketplaceAutoReviewDraftQualityQcRepair,
} from "../services/marketplaceAutoReviewService";
import {
  acceptStagedAutoReviewImage,
  approveStagedAutoReviewCheckpoint,
  editStagedAutoReviewAudioPlan,
  editStagedAutoReviewFinalAssembly,
  editStagedAutoReviewShot,
  detectStagedAutoReviewShotPeople,
  generateStagedAutoReviewSocialCaption,
  prepareStagedAutoReviewSocialPostAdCopy,
  generateStagedAutoReviewSocialPhotoPostCaptions,
  generateStagedAutoReviewSocialPostImages,
  generateStagedAutoReviewShotPrompt,
  getStagedAutoReviewCheckpointState,
  retryStagedAutoReviewInitialization,
  startStagedAutoReviewBulkGeneration,
  rejectStagedAutoReviewCheckpoint,
  redraftStagedAutoReviewPlan,
  retryStagedAutoReviewShot,
  retryStagedAutoReviewAudioPlan,
  retryStagedAutoReviewFinalAssembly,
  updateStagedAutoReviewFinalRenderSettings,
  updateStagedAutoReviewReferenceManifest,
  updateStagedAutoReviewShotCast,
  updateStagedAutoReviewShotProductReferences,
  updateStagedAutoReviewShotProductPreviewVideo,
  uploadStagedAutoReviewShotMedia,
} from "../services/marketplaceAutoReviewStagedCheckpointRouterService";
import { resumeStagedAutoReviewAutomation } from "../services/marketplaceAutoReviewAutomation";
import {
  applyMarketplaceClaimResolution,
  analyzeMarketplaceProductInsights,
  buildBasicStorytellingHandoffFromCapture,
  enhanceMarketplaceProductDescription,
  generateMarketplaceServerInsight,
  getMarketplaceInsightReadableForUser,
  getMarketplaceInsightForUser,
  listMarketplaceInsightsByCapture,
  listMarketplaceInsightsByProduct,
  syncMarketplaceInsight,
} from "../services/marketplaceInsightService";
import { resolveTenantIdVarchar } from "../services/tenantContext";
import { listDramaSeriesCharactersForPicker } from "../services/verticalDramaExtensionReadService";
import {
  analyzeMarketplaceCaptureSchema,
  marketplaceCaptureInsightSyncSchema,
  marketplaceClaimResolutionSchema,
  marketplaceConfirmProductSchema,
  productReferenceCategorySchema,
  marketplaceServerInsightGenerationSchema,
} from "@shared/marketplaceCapture";
import {
  CancelHyperframesRenderJobInputSchema,
  CancelHyperframesRenderJobOutputSchema,
  CreateHyperframesFinalCompositeInputSchema,
  CreateHyperframesFinalCompositeOutputSchema,
  CreateHyperframesPreviewInputSchema,
  CreateHyperframesPreviewOutputSchema,
  GetAutoStoryboardReviewPlanInputSchema,
  GetAutoStoryboardReviewPlanOutputSchema,
  GetVideoSegmentPlanPreviewInputSchema,
  GetVideoSegmentPlanPreviewOutputSchema,
  GetHyperframesRenderJobInputSchema,
  GetHyperframesRenderJobOutputSchema,
  ListHyperframesCreativePresetsInputSchema,
  ListHyperframesCreativePresetsOutputSchema,
  ListHyperframesTemplatesInputSchema,
  ListHyperframesTemplatesOutputSchema,
  RepairHyperframesRenderJobInputSchema,
  RepairHyperframesRenderJobOutputSchema,
  SaveHyperframesRenderToLibraryInputSchema,
  SaveHyperframesRenderToLibraryOutputSchema,
  MarketplaceAutoReviewCreativeDirectionInputSchema,
  StartAutoStoryboardReviewInputSchema,
  StartAutoStoryboardReviewOutputSchema,
} from "@shared/hyperframes/runtimeApiSchemas";
import {
  HYPERFRAMES_MARKETPLACE_CONTRACT_VERSION,
  HyperframesRenderStatusProjectionSchema,
} from "@shared/hyperframes/contracts";
import {
  cancelPreviewMatchCaptureJobInputSchema,
  createPreviewMatchFinalCompositeCaptureInputSchema,
  getPreviewMatchCaptureJobInputSchema,
  previewMatchCaptureJobOutputSchema,
} from "@shared/storyboardPreviewMatchCapture";
import {
  cancelHyperframesRenderJobForApi,
  createHyperframesFinalCompositeForApi,
  createHyperframesPreviewForApi,
  getAutoStoryboardReviewPlanForApi,
  getVideoSegmentPlanPreviewForApi,
  getHyperframesRenderJobForApi,
  listHyperframesCreativePresetsForApi,
  listHyperframesTemplatesForApi,
  repairHyperframesRenderJobForApi,
  saveHyperframesRenderToLibraryForApi,
  startAutoStoryboardReviewForApi,
} from "../services/hyperframesRuntimeApiService";
import {
  cancelPreviewMatchCaptureJobForApi,
  createPreviewMatchFinalCompositeCaptureForApi,
  getPreviewMatchCaptureJobForApi,
} from "../services/storyboardPreviewMatchCaptureService";
import {
  defaultHyperframesOperatorAuditSink,
  cancelHyperframesRenderAsOperator,
  disableHyperframesTemplateWithAuditAsOperator,
  enableHyperframesTemplateWithAuditAsOperator,
  inspectHyperframesRenderAsOperator,
  replayHyperframesDeadLetterByIdAsOperator,
} from "../services/hyperframesOperatorService";
import { readHyperframesFeatureFlagsForTenant } from "../services/hyperframesFeatureAccessService";
import { resolveSocialGrowthAutoReviewContext } from "../services/socialGrowth/autoReviewContext";

const mcpTransportMetadataSchema = z
  .object({
    transport: z.enum(["gateway_api", "mcp"]),
    connectionId: z.string().max(64).optional(),
    mcpConnectionId: z.string().max(64).optional(),
    sharedGroupId: z.number().int().optional(),
    approvalId: z.string().max(128).optional(),
    mcpApprovalId: z.string().max(128).optional(),
    idempotencyKey: z.string().max(128).optional(),
  })
  .optional()
  .nullable();

function authFromCtx(ctx: any) {
  const userId = Number(ctx.user?.id);
  const tenantId =
    resolveTenantIdVarchar(ctx.tenantId, ctx.user?.currentTenantId) ??
    undefined;
  return { userId, tenantId };
}

async function bRollOwner(ctx: any, runId: string) {
  const auth = authFromCtx(ctx);
  if (!auth.tenantId) throw new TRPCError({ code: "FORBIDDEN" });
  await getMarketplaceAutoReviewRun(runId, auth);
  return { runId, tenantId: auth.tenantId, userId: auth.userId };
}

function requireComplianceTenantId(ctx: any): string {
  const tenantId = authFromCtx(ctx).tenantId;
  if (!tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "Tenant context is required" });
  return tenantId;
}

const VISUAL_SEARCH_MAX_BYTES = 5 * 1024 * 1024;
const MARKETPLACE_STORY_ANIMATION_PARAMS_SCHEMA = z
  .record(z.string(), z.unknown())
  .refine(value => JSON.stringify(value).length <= 20_000, "Animation parameters exceed the 20KB limit");
const visualSearchMimeTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

function hasImageMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === "image/png") {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === "image/jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8;
  }
  if (mimeType === "image/webp") {
    return (
      buffer.slice(0, 4).toString("ascii") === "RIFF" &&
      buffer.slice(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

function decodeVisualSearchImage(input: {
  imageBase64: string;
  mimeType: string;
}): Buffer {
  const mimeType = input.mimeType.trim().toLowerCase();
  if (!visualSearchMimeTypes.has(mimeType)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "รองรับเฉพาะรูป PNG, JPEG หรือ WebP",
    });
  }
  const cleaned = input.imageBase64
    .replace(/^data:image\/(?:png|jpeg|jpg|webp);base64,/i, "")
    .replace(/\s+/g, "");
  if (!cleaned) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "ไม่พบข้อมูลรูปภาพ" });
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned) || cleaned.length % 4 !== 0) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "ข้อมูลรูปภาพไม่ใช่ base64 ที่ถูกต้อง",
    });
  }
  const buffer = Buffer.from(cleaned, "base64");
  if (!buffer.length) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "ไม่สามารถอ่านรูปภาพได้",
    });
  }
  if (buffer.length > VISUAL_SEARCH_MAX_BYTES) {
    throw new TRPCError({
      code: "PAYLOAD_TOO_LARGE",
      message: "รูปภาพต้องมีขนาดไม่เกิน 5MB",
    });
  }
  if (!hasImageMagicBytes(buffer, mimeType)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "ชนิดไฟล์รูปภาพไม่ตรงกับข้อมูลจริง",
    });
  }
  return buffer;
}

export function decodeVisualSearchImageForTest(input: {
  imageBase64: string;
  mimeType: string;
}): Buffer {
  return decodeVisualSearchImage(input);
}

const marketplaceAffiliateUrlsSchema = z.array(
  z.string().trim().max(4096).url().refine((value) => /^https?:\/\//i.test(value), {
    message: "Affiliate links must use http or https",
  })
).max(10);

const editableProductDetailsSchema = z.object({
  productName: z.string().trim().min(1).max(500),
  descriptionText: z.string().max(80_000).optional().nullable(),
  priceCurrent: z
    .union([z.string().max(64), z.number()])
    .optional()
    .nullable(),
  commissionRatePercent: z
    .union([z.string().max(64), z.number()])
    .optional()
    .nullable(),
  productPageUrl: z.string().trim().max(4096).optional().nullable(),
  soldCountText: z.string().trim().max(128).optional().nullable(),
  capturedCategoryText: z.string().trim().max(300).optional().nullable(),
  shopName: z.string().trim().max(300).optional().nullable(),
  productCategory: productReferenceCategorySchema.optional().nullable(),
  ratingScore: z
    .union([z.string().max(64), z.number()])
    .optional()
    .nullable(),
  reviewCountText: z.string().trim().max(128).optional().nullable(),
  affiliateUrl: z.string().trim().max(4096).optional().nullable(),
  affiliateUrls: marketplaceAffiliateUrlsSchema.optional(),
});

const manualProductSchema = editableProductDetailsSchema.extend({
  platform: z.enum(["shopee", "tiktok_shop"]).default("shopee"),
  sourceUrl: z.string().trim().max(4096).optional().nullable(),
});

const visualProductSearchSchema = z.object({
  imageBase64: z
    .string()
    .min(1)
    .max(Math.ceil(VISUAL_SEARCH_MAX_BYTES * 1.4)),
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  limit: z.number().int().min(1).max(50).optional().default(24),
  ownerOnly: z.boolean().optional().default(false),
  platform: z.enum(["all", "shopee", "tiktok_shop"]).optional().default("all"),
});

async function operatorAuthFromCtx(ctx: any) {
  const auth = authFromCtx(ctx);
  const flags = await readHyperframesFeatureFlagsForTenant(auth);
  return {
    ...auth,
    role: typeof ctx.user?.role === "string" ? ctx.user.role : undefined,
    operatorEnabled: flags.operatorEnabled,
  };
}

const hyperframesDelegatedOperatorRoles = new Set([
  "owner",
  "operator",
  "support",
]);

const hyperframesOperatorProcedure = protectedProcedure.use(
  async ({ ctx, next }) => {
    const role = typeof ctx.user?.role === "string" ? ctx.user.role : "";
    const adminLike = role === "admin" || role === "system_agent";
    const flags = await readHyperframesFeatureFlagsForTenant(authFromCtx(ctx));
    const delegated =
      flags.operatorEnabled && hyperframesDelegatedOperatorRoles.has(role);

    if (!adminLike && !delegated) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "HyperFrames operator permission required",
      });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }
);

const HyperframesOperatorAuditEventSchema = z
  .object({
    action: z.string().min(1).max(160),
    userId: z.number().int(),
    tenantId: z.string().min(1).max(160),
    renderJobId: z.string().min(1).max(160).nullable().optional(),
    productId: z.string().min(1).max(160).nullable().optional(),
    runId: z.string().min(1).max(160).nullable().optional(),
    templateId: z.string().min(1).max(160).nullable().optional(),
    reason: z.string().max(1200).nullable().optional(),
    redacted: z.literal(true),
  })
  .strict();

const HyperframesOperatorAuditPersistenceSchema = z
  .object({
    persisted: z.boolean(),
    auditLoggerPersisted: z.boolean(),
    dbPersisted: z.boolean(),
    errorMessage: z.string().max(1200).optional(),
    audit: HyperframesOperatorAuditEventSchema,
  })
  .strict();

const HyperframesOperatorInspectOutputSchema = z
  .object({
    contractVersion: z.literal(HYPERFRAMES_MARKETPLACE_CONTRACT_VERSION),
    render: HyperframesRenderStatusProjectionSchema,
    diagnostics: z.array(z.string().max(1200)).default([]),
    redacted: z.literal(true),
    operatorReplayToken: z.string().min(8).max(160).nullable().optional(),
    auditPersistence: HyperframesOperatorAuditPersistenceSchema,
  })
  .strict();

const HyperframesOperatorCancelOutputSchema = z
  .object({
    contractVersion: z.literal(HYPERFRAMES_MARKETPLACE_CONTRACT_VERSION),
    render: HyperframesRenderStatusProjectionSchema,
    auditPersistence: HyperframesOperatorAuditPersistenceSchema,
  })
  .strict();

const HyperframesDeadLetterReplayOutputSchema = z
  .object({
    contractVersion: z.literal(HYPERFRAMES_MARKETPLACE_CONTRACT_VERSION),
    replayable: z.literal(true),
    nextStatus: z.literal("queued"),
    replayGuard: z
      .object({
        compositionInputHashCurrent: z.literal(true),
        replayTokenVerified: z.literal(true),
        templateEnabled: z.literal(true),
        templateApproved: z.literal(true),
        featureAccessReady: z.literal(true).nullable(),
        reasonCaptured: z.literal(true),
      })
      .strict(),
    transition: z.object({ updated: z.boolean() }).strict(),
    audit: HyperframesOperatorAuditEventSchema,
    auditPersistence: HyperframesOperatorAuditPersistenceSchema,
  })
  .strict();

const HyperframesTemplateOperatorOutputSchema = z
  .object({
    contractVersion: z.literal(HYPERFRAMES_MARKETPLACE_CONTRACT_VERSION),
    templateId: z.string().min(1).max(160),
    disabled: z.boolean().optional(),
    enabled: z.boolean().optional(),
    audit: HyperframesOperatorAuditEventSchema,
    auditPersistence: HyperframesOperatorAuditPersistenceSchema,
  })
  .strict();

const STAGED_SHOT_MEDIA_ALLOWED_EXTENSIONS = new Set([
  "jpg", "jpeg", "png", "gif", "webp", "svg", "mp4", "webm", "mov", "avi",
]);

type MarketplaceProductVideoUploadClaims = {
  productId: string;
  storageKey: string;
  fileName: string;
  fileType: string;
  fileSizeBytes: number;
  durationMs: number;
};

async function verifyMarketplaceProductVideoUploadToken(token: string, ctx: any) {
  let decoded: Record<string, any>;
  try {
    decoded = await verifyBearerToken(token) as Record<string, any>;
  } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid or expired product video upload token" });
  }
  const auth = authFromCtx(ctx);
  const claims = decoded as Record<string, any> & MarketplaceProductVideoUploadClaims;
  if (
    decoded.type !== "marketplace_product_video_upload" ||
    Number(decoded.userId ?? decoded.sub) !== auth.userId ||
    decoded.tenantId !== auth.tenantId ||
    typeof claims.productId !== "string" ||
    typeof claims.storageKey !== "string" ||
    !claims.storageKey.startsWith(`marketplace-product-videos/${claims.productId}/${auth.userId}/`) ||
    typeof claims.fileName !== "string" ||
    claims.fileType !== "video/mp4" ||
    !Number.isInteger(claims.fileSizeBytes) ||
    !Number.isInteger(claims.durationMs) ||
    claims.durationMs < 1 || claims.durationMs > 30_000
  ) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid product video upload token" });
  }
  return claims;
}

async function probeMarketplaceProductVideoDuration(storageKey: string) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "marketplace-product-video-"));
  try {
    const filePath = path.join(directory, "preview.mp4");
    const stored = await storageStreamFile(storageKey);
    if (!stored) throw new TRPCError({ code: "BAD_REQUEST", message: "Uploaded MP4 is missing" });
    await pipeline(stored.stream as any, createWriteStream(filePath));
    const fileStat = await stat(filePath);
    if (fileStat.size < 12 || fileStat.size > GEMINI_OMNI_MAX_VIDEO_UPLOAD_BYTES) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Uploaded MP4 is missing or invalid" });
    }
    const fileHandle = await open(filePath, "r");
    const prefix = Buffer.alloc(12);
    try { await fileHandle.read(prefix, 0, 12, 0); } finally { await fileHandle.close(); }
    if (!(prefix[4] === 0x66 && prefix[5] === 0x74 && prefix[6] === 0x79 && prefix[7] === 0x70)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Only valid MP4 files are supported" });
    }
    const durationSeconds = await probeDurationSeconds(filePath);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 30) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Product video must be 30 seconds or shorter" });
    }
    return { durationMs: Math.ceil(durationSeconds * 1000), sizeBytes: fileStat.size };
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}

type StagedShotMediaUploadClaims = {
  runId: string;
  shotId: number;
  stage: "image" | "video";
  storageKey: string;
  fileName: string;
  fileType: string;
  fileSizeBytes: number;
  expectedStateDigest: string;
  expectedShotRevision: number;
  expectedPlanRevision: number;
  idempotencyKey: string;
};

async function verifyStagedShotMediaUploadToken(
  token: string,
  ctx: any,
  ignoreExpiration = false
): Promise<StagedShotMediaUploadClaims> {
  let decoded: Record<string, any>;
  try {
    decoded = await (ignoreExpiration
      ? verifyBearerTokenIgnoringExpiration(token)
      : verifyBearerToken(token)) as Record<string, any>;
  } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid or expired shot media upload token" });
  }

  const auth = authFromCtx(ctx);
  const claims = decoded as Record<string, any> & StagedShotMediaUploadClaims;
  if (
    decoded.type !== "marketplace_shot_media_upload" ||
    Number(decoded.userId ?? decoded.sub) !== auth.userId ||
    decoded.tenantId !== auth.tenantId ||
    typeof claims.runId !== "string" ||
    !Number.isInteger(claims.shotId) ||
    !["image", "video"].includes(claims.stage) ||
    typeof claims.storageKey !== "string" ||
    !claims.storageKey.startsWith(`marketplace-auto-review/${claims.runId}/manual-uploads/${claims.shotId}-${claims.stage}-`) ||
    typeof claims.fileName !== "string" ||
    typeof claims.fileType !== "string" ||
    !Number.isInteger(claims.fileSizeBytes) ||
    !Number.isInteger(claims.expectedShotRevision) ||
    !Number.isInteger(claims.expectedPlanRevision) ||
    typeof claims.expectedStateDigest !== "string" ||
    typeof claims.idempotencyKey !== "string"
  ) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid shot media upload token" });
  }
  return claims;
}

function validateStagedShotMediaUploadMetadata(input: {
  fileName: string;
  fileType: string;
  fileSizeBytes: number;
  stage: "image" | "video";
}) {
  const fileType = input.fileType.trim().toLowerCase().split(";", 1)[0];
  const maxBytes = input.stage === "video"
    ? GEMINI_OMNI_MAX_VIDEO_UPLOAD_BYTES
    : GEMINI_OMNI_MAX_IMAGE_UPLOAD_BYTES;
  const ext = (input.fileName.split(".").pop() || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
  if (
    !fileType.startsWith(input.stage === "video" ? "video/" : "image/") ||
    input.fileSizeBytes < 1 || input.fileSizeBytes > maxBytes ||
    !STAGED_SHOT_MEDIA_ALLOWED_EXTENSIONS.has(ext)
  ) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid shot media upload type, extension, or size" });
  }
  return { fileType, ext };
}

async function readStagedShotMediaPrefix(storageKey: string): Promise<Buffer> {
  const stored = await storageStreamFile(storageKey, "bytes=0-11");
  if (!stored) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of stored.stream as any) {
    const bytes = Buffer.from(chunk);
    const remaining = 12 - length;
    if (remaining <= 0) break;
    const part = bytes.subarray(0, remaining);
    chunks.push(part);
    length += part.length;
    if (length >= 12) break;
  }
  return Buffer.concat(chunks, length);
}

function hasValidStagedShotMediaMagicBytes(
  stage: "image" | "video",
  prefix: Buffer
) {
  if (stage === "image") {
    return (
      (prefix[0] === 0xff && prefix[1] === 0xd8) ||
      (prefix[0] === 0x89 && prefix[1] === 0x50) ||
      (prefix[0] === 0x47 && prefix[1] === 0x49) ||
      (prefix[0] === 0x52 && prefix[1] === 0x49 && prefix[2] === 0x46 && prefix[3] === 0x46) ||
      prefix[0] === 0x3c
    );
  }
  return (
    (prefix[4] === 0x66 && prefix[5] === 0x74 && prefix[6] === 0x79 && prefix[7] === 0x70) ||
    (prefix[0] === 0x1a && prefix[1] === 0x45 && prefix[2] === 0xdf && prefix[3] === 0xa3) ||
    (prefix[0] === 0x52 && prefix[1] === 0x49 && prefix[2] === 0x46 && prefix[3] === 0x46)
  );
}

async function isStagedShotMediaAttached(
  claims: StagedShotMediaUploadClaims,
  ctx: any
) {
  try {
    const state = await getStagedAutoReviewCheckpointState(
      claims.runId,
      authFromCtx(ctx)
    );
    const shot = state.shots.find(item => item.shotId === claims.shotId);
    const attachedUrl = claims.stage === "image"
      ? shot?.imageArtifactUrl
      : shot?.videoArtifactUrl;
    return typeof attachedUrl === "string" &&
      attachedUrl.includes(encodeURI(claims.storageKey));
  } catch {
    // If attachment state cannot be read, keep the object. A false negative
    // here could delete media after the metadata commit succeeded.
    return true;
  }
}

function autoReviewRuntimeFromCtx(ctx: any) {
  const userId = Number(ctx.user?.id);
  const tenantId =
    resolveTenantIdVarchar(ctx.tenantId, ctx.user?.currentTenantId) ??
    undefined;
  const fallbackToken =
    Number.isFinite(userId) && userId > 0
      ? signBearerToken(
          {
            sub: String(userId),
            type: "access",
            user_id: userId,
            tenantId,
            scopes: ["media:generate"],
            jti: `marketplace_auto_review_${Date.now()}_${crypto.randomBytes(12).toString("hex")}`,
          },
          "6h"
        )
      : undefined;
  return {
    userToken: ctx.userToken || fallbackToken,
    publicUrl: ctx.publicUrl,
    externalOperationalRecoveryEvidence:
      ctx.externalOperationalRecoveryEvidence ??
      ctx.autoReviewOperationalRecoveryEvidence ??
      null,
  };
}

export const marketplaceCaptureRouter = router({
  adminOverview: adminProcedure.query(async () =>
    getMarketplaceCaptureAdminOverview()
  ),

  issueExtensionToken: protectedProcedure
    .input(
      z
        .object({
          origin: z.string().max(300).optional(),
          extensionId: z.string().max(160).optional(),
          deviceId: z.string().max(80).optional(),
        })
        .optional()
        .default({})
    )
    .mutation(async ({ input, ctx }) => {
      return issueMarketplaceExtensionToken({
        ...authFromCtx(ctx),
        origin: input.origin ?? null,
        extensionId: input.extensionId ?? null,
        deviceId: input.deviceId ?? null,
      });
    }),

  listCaptures: protectedProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(100).optional().default(30),
        })
        .optional()
        .default({})
    )
    .query(async ({ input, ctx }) =>
      listMarketplaceCapturesForUser(authFromCtx(ctx), input.limit)
    ),

  getCapture: protectedProcedure
    .input(z.object({ captureId: z.string().min(1).max(64) }))
    .query(async ({ input, ctx }) =>
      getMarketplaceCaptureForUser(input.captureId, authFromCtx(ctx))
    ),

  retryImageMirror: protectedProcedure
    .input(z.object({ captureId: z.string().min(1).max(64) }))
    .mutation(async ({ input, ctx }) =>
      retryMarketplaceCaptureImageMirror(input.captureId, authFromCtx(ctx))
    ),

  listInsightsByCapture: protectedProcedure
    .input(z.object({ captureId: z.string().min(1).max(64) }))
    .query(async ({ input, ctx }) =>
      listMarketplaceInsightsByCapture(input.captureId, authFromCtx(ctx))
    ),

  listInsightsByProduct: protectedProcedure
    .input(z.object({ productId: z.string().min(1).max(64) }))
    .query(async ({ input, ctx }) =>
      listMarketplaceInsightsByProduct(input.productId, authFromCtx(ctx))
    ),

  getInsight: protectedProcedure
    .input(z.object({ insightId: z.string().min(1).max(64) }))
    .query(async ({ input, ctx }) =>
      getMarketplaceInsightReadableForUser(input.insightId, authFromCtx(ctx))
    ),

  syncInsight: protectedProcedure
    .input(marketplaceCaptureInsightSyncSchema)
    .mutation(async ({ input, ctx }) =>
      syncMarketplaceInsight(input, authFromCtx(ctx))
    ),

  generateServerInsight: protectedProcedure
    .input(marketplaceServerInsightGenerationSchema)
    .mutation(async ({ input, ctx }) =>
      generateMarketplaceServerInsight(input, authFromCtx(ctx))
    ),

  resolveInsightClaim: protectedProcedure
    .input(marketplaceClaimResolutionSchema)
    .mutation(async ({ input, ctx }) =>
      applyMarketplaceClaimResolution(input, authFromCtx(ctx))
    ),

  getStorytellingHandoff: protectedProcedure
    .input(z.object({ captureId: z.string().min(1).max(64) }))
    .query(async ({ input, ctx }) => {
      const auth = authFromCtx(ctx);
      const insights = await listMarketplaceInsightsByCapture(
        input.captureId,
        auth
      );
      const syncedHandoff = insights.find(
        insight => insight.insightType === "storytelling_handoff"
      );
      return (
        syncedHandoff?.payloadJson ??
        buildBasicStorytellingHandoffFromCapture(input.captureId, auth)
      );
    }),

  analyzeCapture: protectedProcedure
    .input(
      z.object({
        captureId: z.string().min(1).max(64),
        analyze: analyzeMarketplaceCaptureSchema.optional().default({}),
      })
    )
    .mutation(async ({ input, ctx }) =>
      analyzeMarketplaceCapture(
        input.captureId,
        input.analyze,
        authFromCtx(ctx)
      )
    ),

  confirmCapture: protectedProcedure
    .input(
      z.object({
        captureId: z.string().min(1).max(64),
        data: marketplaceConfirmProductSchema,
      })
    )
    .mutation(async ({ input, ctx }) => {
      const auth = authFromCtx(ctx);
      const confirmed = await confirmMarketplaceCapture(input.captureId, input.data, auth);
      if (auth.tenantId && confirmed.productId) {
        try {
          await recheckMarketplaceProductCompliance({
            tenantId: auth.tenantId,
            userId: auth.userId,
            productId: confirmed.productId,
          });
        } catch {
          // Intake review is non-blocking; product and capture artifacts remain saved.
          console.warn("[marketplaceCompliance] product intake check deferred", { productId: confirmed.productId });
        }
      }
      return confirmed;
    }),

  getProductComplianceProfile: protectedProcedure
    .input(z.object({ productId: z.string().trim().min(1).max(64) }))
    .query(async ({ input, ctx }) => getMarketplaceProductComplianceProfile({
      ...authFromCtx(ctx),
      productId: input.productId,
    })),

  suggestProductClassification: protectedProcedure
    .input(z.object({ productId: z.string().trim().min(1).max(64) }).strict())
    .mutation(async ({ input, ctx }) => suggestMarketplaceProductClassification({
      ...authFromCtx(ctx),
      productId: input.productId,
    })),

  listComplianceProductOptions: protectedProcedure
    .query(async ({ ctx }) => {
      const result = await listMarketplaceProductComplianceOptions({
        ...authFromCtx(ctx),
        tenantId: requireComplianceTenantId(ctx),
        limit: 100,
      });
      return result.items;
    }),

  searchComplianceProductOptions: protectedProcedure
    .input(z.object({
      limit: z.number().int().min(1).max(50).optional().default(20),
      cursor: z.string().trim().max(512).nullable().optional().default(null),
      query: z.string().trim().max(120).optional(),
    }).optional().default({}))
    .query(async ({ input, ctx }) => listMarketplaceProductComplianceOptions({
      ...authFromCtx(ctx),
      tenantId: requireComplianceTenantId(ctx),
      ...input,
    })),

  saveProductComplianceClassification: protectedProcedure
    .input(z.object({
      productId: z.string().trim().min(1).max(64),
      categoryId: z.string().trim().max(96).nullable(),
      productIdentity: z.object({
        brand: z.string().trim().max(256).optional(),
        sku: z.string().trim().max(256).optional(),
        model: z.string().trim().max(256).optional(),
        intendedUse: z.string().trim().max(1000).optional(),
        registrationNumber: z.string().trim().max(256).optional(),
      }).strict(),
    }).strict())
    .mutation(async ({ input, ctx }) => saveMarketplaceProductComplianceClassification({
      ...authFromCtx(ctx),
      ...input,
    })),

  createProductComplianceEvidenceUpload: protectedProcedure
    .input(z.object({
      productId: z.string().trim().min(1).max(64),
      fileName: z.string().trim().min(1).max(180),
      contentType: z.enum(["application/pdf", "image/jpeg", "image/png"]),
      fileSizeBytes: z.number().int().positive().max(15 * 1024 * 1024),
    }).strict())
    .mutation(async ({ input, ctx }) => createMarketplaceComplianceEvidenceUpload({
      ...authFromCtx(ctx),
      ...input,
    })),

  addProductComplianceEvidence: protectedProcedure
    .input(z.object({
      productId: z.string().trim().min(1).max(64),
      evidenceType: z.enum([
        "PRODUCT_LABEL",
        "PRODUCT_REGISTRATION",
        "PRODUCT_AUTHORIZATION",
        "ADVERTISING_LICENSE",
        "DISTRIBUTOR_AUTHORIZATION",
        "CLAIM_SUBSTANTIATION",
        "OTHER_OFFICIAL_DOCUMENT",
      ]),
      storageKey: z.string().trim().min(1).max(512),
      digest: z.string().regex(/^[a-f0-9]{64}$/),
      jurisdiction: z.string().trim().max(16).optional(),
      platform: z.string().trim().max(64).nullable().optional(),
      mediaType: z.string().trim().max(64).nullable().optional(),
      licenseeRef: z.string().trim().max(192).nullable().optional(),
      validFrom: z.string().datetime().nullable().optional(),
      validUntil: z.string().datetime().nullable().optional(),
    }).strict())
    .mutation(async ({ input, ctx }) => addMarketplaceProductComplianceEvidence({
      ...authFromCtx(ctx),
      ...input,
    })),

  recheckProductCompliance: protectedProcedure
    .input(z.object({ productId: z.string().trim().min(1).max(64) }).strict())
    .mutation(async ({ input, ctx }) => recheckMarketplaceProductCompliance({
      ...authFromCtx(ctx),
      productId: input.productId,
    })),

  listComplianceMediaScans: protectedProcedure
    .input(z.object({
      mediaRefs: z.array(z.string().trim().min(1).max(2048)).max(10),
    }).strict())
    .query(async ({ input, ctx }) => listLegacyComplianceMediaScans({
      tenantId: requireComplianceTenantId(ctx),
      userId: authFromCtx(ctx).userId,
      mediaRefs: input.mediaRefs,
    })),

  requestComplianceMediaScans: protectedProcedure
    .input(z.object({
      mediaRefs: z.array(z.string().trim().min(1).max(2048)).min(1).max(10),
      processingConsentAccepted: z.literal(true),
    }).strict())
    .mutation(async ({ input, ctx }) => requestLegacyComplianceMediaScans({
      tenantId: requireComplianceTenantId(ctx),
      userId: authFromCtx(ctx).userId,
      mediaRefs: input.mediaRefs,
      processingConsentAccepted: input.processingConsentAccepted,
    })),

  getProductComplianceAdminDetail: adminProcedure
    .input(z.object({ tenantId: z.string().trim().min(1).max(36), productId: z.string().trim().min(1).max(64) }).strict())
    .query(async ({ input }) => getMarketplaceProductComplianceAdminDetail(input)),

  listProductComplianceReviewQueue: adminProcedure
    .input(z.object({ limit: z.number().int().positive().max(100).optional() }).strict().default({}))
    .query(async ({ input }) => listMarketplaceProductComplianceAdminQueue(input)),

  getProductComplianceEvidenceReviewUrl: adminProcedure
    .input(z.object({
      tenantId: z.string().trim().min(1).max(36),
      productId: z.string().trim().min(1).max(64),
      evidenceId: z.string().trim().min(1).max(36),
    }).strict())
    .mutation(async ({ input, ctx }) => getMarketplaceProductComplianceEvidenceReviewUrl({
      ...input,
      actorUserId: ctx.user.id,
    })),

  verifyProductComplianceEvidence: adminProcedure
    .input(z.object({
      tenantId: z.string().trim().min(1).max(36),
      productId: z.string().trim().min(1).max(64),
      evidenceId: z.string().trim().min(1).max(36),
      reason: z.string().trim().min(10).max(1000),
    }).strict())
    .mutation(async ({ input, ctx }) => verifyMarketplaceProductComplianceEvidence({
      ...input,
      actorUserId: ctx.user.id,
    })),

  verifyProductComplianceClassification: adminProcedure
    .input(z.object({
      tenantId: z.string().trim().min(1).max(36),
      productId: z.string().trim().min(1).max(64),
      categoryId: z.string().trim().min(1).max(96),
      reason: z.string().trim().min(10).max(1000),
    }).strict())
    .mutation(async ({ input, ctx }) => verifyMarketplaceProductClassification({
      ...input,
      actorUserId: ctx.user.id,
    })),

  listCompliancePolicyAdminRegistry: adminProcedure
    .query(async ({ ctx }) => new LegacyComplianceClient().listPolicyAdminRegistry(requireComplianceTenantId(ctx))),

  createCompliancePolicyCandidate: adminProcedure
    .input(compliancePolicyCandidateSchema)
    .mutation(async ({ input, ctx }) => new LegacyComplianceClient().createPolicyCandidate(
      requireComplianceTenantId(ctx),
      ctx.user.id,
      input,
    )),

  activateCompliancePolicy: adminProcedure
    .input(compliancePolicyActionSchema)
    .mutation(async ({ input, ctx }) => new LegacyComplianceClient().activatePolicy(
      requireComplianceTenantId(ctx),
      ctx.user.id,
      input.packId,
      input.version,
      input.reason,
    )),

  rollbackCompliancePolicy: adminProcedure
    .input(compliancePolicyActionSchema)
    .mutation(async ({ input, ctx }) => new LegacyComplianceClient().rollbackPolicy(
      requireComplianceTenantId(ctx),
      ctx.user.id,
      input.packId,
      input.version,
      input.reason,
    )),

  saveDraftEdits: protectedProcedure
    .input(
      z.object({
        captureId: z.string().min(1).max(64),
        data: marketplaceConfirmProductSchema,
      })
    )
    .mutation(async ({ input, ctx }) =>
      saveMarketplaceCaptureDraftEdits(
        input.captureId,
        input.data,
        authFromCtx(ctx)
      )
    ),

  discardCapture: protectedProcedure
    .input(z.object({ captureId: z.string().min(1).max(64) }))
    .mutation(async ({ input, ctx }) =>
      discardMarketplaceCapture(input.captureId, authFromCtx(ctx))
    ),

  listProducts: protectedProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(100).optional().default(30),
          cursor: z.string().optional().nullable(),
          ownerOnly: z.boolean().optional().default(false),
          platform: z
            .enum(["all", "shopee", "tiktok_shop"])
            .optional()
            .default("all"),
          query: z.string().trim().max(160).optional(),
          nameKeywords: z.string().trim().max(500).optional(),
          category: z.string().trim().max(160).optional(),
          aiCategory: z.enum([...MARKETPLACE_PRODUCT_COMPLIANCE_CATEGORIES, "UNCLASSIFIED"] as const).optional(),
          sortMode: z
            .enum(["recommended", "sold", "rating", "updated"])
            .optional()
            .default("updated"),
        })
        .optional()
        .default({})
    )
    .query(async ({ input, ctx }) =>
      listMarketplaceProductsWithAccess(authFromCtx(ctx), input)
    ),

  searchSimilarProductsByImage: protectedProcedure
    .input(visualProductSearchSchema)
    .mutation(async ({ input, ctx }) => {
      const imageBuffer = decodeVisualSearchImage(input);
      try {
        return await searchSimilarMarketplaceProductsByImage(authFromCtx(ctx), {
          imageBuffer,
          limit: input.limit,
          ownerOnly: input.ownerOnly,
          platform: input.platform,
        });
      } catch (error) {
        if (error instanceof VisualImageSearchUnavailableError) {
          throw new TRPCError({
            code: "SERVICE_UNAVAILABLE",
            message: error.message,
          });
        }
        throw error;
      }
    }),

  listProductImages: protectedProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(30).optional().default(30),
          cursor: z.string().optional().nullable(),
          ownerOnly: z.boolean().optional().default(false),
          platform: z
            .enum(["all", "shopee", "tiktok_shop"])
            .optional()
            .default("all"),
          query: z.string().trim().max(160).optional(),
          productId: z.string().min(1).max(64).optional().nullable(),
        })
        .optional()
        .default({})
    )
    .query(async ({ input, ctx }) =>
      listMarketplaceProductImagesForMediaStudio(authFromCtx(ctx), input)
    ),

  getShareSettings: protectedProcedure.query(async ({ ctx }) =>
    getMarketplaceShareSettings(authFromCtx(ctx))
  ),

  saveShareSetting: protectedProcedure
    .input(
      z.object({
        platform: z.enum(["shopee", "tiktok_shop"]),
        enabled: z.boolean().default(true),
        groupIds: z.array(z.number().int().positive()).max(20).default([]),
        permission: z.enum(["read", "read_update"]).default("read_update"),
      })
    )
    .mutation(async ({ input, ctx }) =>
      saveMarketplaceShareSetting(input, authFromCtx(ctx))
    ),

  listCandidateBatches: protectedProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(100).optional().default(30),
        })
        .optional()
        .default({})
    )
    .query(async ({ input, ctx }) =>
      listMarketplaceCandidateBatchesForUser(authFromCtx(ctx), input.limit)
    ),

  getCandidateBatch: protectedProcedure
    .input(z.object({ batchId: z.string().min(1).max(64) }))
    .query(async ({ input, ctx }) =>
      getMarketplaceCandidateBatchForUser(input.batchId, authFromCtx(ctx))
    ),

  getProduct: protectedProcedure
    .input(z.object({ productId: z.string().min(1).max(64) }))
    .query(async ({ input, ctx }) =>
      getMarketplaceProductWithAccess(input.productId, authFromCtx(ctx))
    ),

  legacyMotion: protectedProcedure.input(z.object({ runId: z.string().min(1).max(64) }).strict())
    .query(({ input, ctx }) => legacyMotionState(input.runId, authFromCtx(ctx))),
  saveLegacyMotion: protectedProcedure.input(legacyMotionChange)
    .mutation(({ input, ctx }) => saveLegacyMotion(input, authFromCtx(ctx))),
  exportLegacyMotion: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(64), digest: z.string().length(32) }).strict())
    .mutation(async ({ input, ctx }) => {
      await legacyMotionState(input.runId, authFromCtx(ctx), {
        digest: input.digest, publicUrl: (await getAppRuntimeConfig()).publicUrl,
      });
      return { submitted: true };
    }),

  beginBRollUpload: protectedProcedure.input(bRollUploadSchema)
    .mutation(async ({input,ctx}) => beginBRoll(await bRollOwner(ctx,input.runId),input.mime,input.bytes)),
  completeBRollUpload: protectedProcedure
    .input(z.object({runId:z.string().min(1).max(64), uploadId:z.string().uuid()}).strict())
    .mutation(async ({input,ctx}) => completeBRoll(await bRollOwner(ctx,input.runId),input.uploadId)),
  previewBRoll: protectedProcedure
    .input(z.object({runId:z.string().min(1).max(64), id:bRollIdSchema}).strict())
    .query(async ({input,ctx}) => resolveBRoll(await bRollOwner(ctx,input.runId),input.id)),

  listProductPreviewVideos: protectedProcedure
    .input(z.object({ productId: z.string().min(1).max(64) }).strict())
    .query(async ({ input, ctx }) =>
      listMarketplaceProductVideos(input.productId, authFromCtx(ctx))
    ),

  beginProductPreviewVideoUpload: protectedProcedure
    .input(z.object({
      productId: z.string().min(1).max(64),
      fileName: z.string().min(1).max(255),
      fileSizeBytes: z.number().int().positive().max(GEMINI_OMNI_MAX_VIDEO_UPLOAD_BYTES),
      durationMs: z.number().int().min(1).max(30_000),
    }).strict())
    .mutation(async ({ input, ctx }) => {
      const auth = authFromCtx(ctx);
      await assertMarketplaceProductVideoAccess(input.productId, auth);
      await assertR2StorageActive();
      const fileName = input.fileName.replace(/[\u0000-\u001f\\/]+/g, "_");
      const key = `marketplace-product-videos/${input.productId}/${auth.userId}/${nanoid(20)}.mp4`;
      const presigned = await storagePresignPut(key, "video/mp4", input.fileSizeBytes);
      if (!presigned) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Direct video upload is unavailable" });
      const uploadToken = signBearerToken({
        sub: String(auth.userId), userId: auth.userId, tenantId: auth.tenantId,
        type: "marketplace_product_video_upload", productId: input.productId,
        storageKey: presigned.key, fileName, fileType: "video/mp4",
        fileSizeBytes: input.fileSizeBytes, durationMs: input.durationMs,
      }, "1h");
      return { uploadUrl: presigned.url, uploadToken, requiredHeaders: { "Content-Type": "video/mp4" } };
    }),

  completeProductPreviewVideoUpload: protectedProcedure
    .input(z.object({ uploadToken: z.string().min(1).max(4096) }).strict())
    .mutation(async ({ input, ctx }) => {
      const claims = await verifyMarketplaceProductVideoUploadToken(input.uploadToken, ctx);
      try {
        const head = await storageHeadFile(claims.storageKey);
        if (!head || head.contentLength !== claims.fileSizeBytes || (head.contentType && head.contentType.toLowerCase().split(";", 1)[0] !== "video/mp4")) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Uploaded MP4 is missing or has an invalid size" });
        }
        const probed = await probeMarketplaceProductVideoDuration(claims.storageKey);
        await assertMarketplaceProductVideoAccess(claims.productId, authFromCtx(ctx));
        const video = await createMarketplaceProductVideo({
          id: `mpv_${nanoid(24)}`,
          productId: claims.productId,
          userId: authFromCtx(ctx).userId,
          tenantId: authFromCtx(ctx).tenantId,
          storageKey: claims.storageKey,
          fileName: claims.fileName,
          durationMs: probed.durationMs,
          sizeBytes: probed.sizeBytes,
        });
        return video;
      } catch (error) {
        await storageDelete(claims.storageKey).catch(() => false);
        throw error;
      }
    }),

  deleteProductPreviewVideo: protectedProcedure
    .input(z.object({ videoId: z.string().min(1).max(64) }).strict())
    .mutation(async ({ input, ctx }) => deleteMarketplaceProductVideo(input.videoId, authFromCtx(ctx))),

  generateProductSocialCaptions: protectedProcedure
    .input(
      z
        .object({
          productId: z.string().trim().min(1).max(64),
          requestIdempotencyKey: z.string().uuid(),
        })
        .strict(),
    )
    .mutation(async ({ input, ctx }) => {
      const auth = authFromCtx(ctx);
      if (!auth.tenantId) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Tenant context is required",
        });
      }
      return enqueueMarketplaceProductCaptionVariants({
        ...auth,
        tenantId: auth.tenantId,
        ...input,
      });
    }),

  getProductSocialCaptionJob: protectedProcedure
    .input(
      z
        .object({
          productId: z.string().trim().min(1).max(64),
          jobId: z.string().trim().min(1).max(64).optional(),
        })
        .strict(),
    )
    .query(async ({ input, ctx }) => {
      const auth = authFromCtx(ctx);
      if (!auth.tenantId) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Tenant context is required",
        });
      }
      return getMarketplaceProductCaptionJob({
        ...auth,
        tenantId: auth.tenantId,
        ...input,
      });
    }),

  createManualProduct: protectedProcedure
    .input(manualProductSchema)
    .mutation(async ({ input, ctx }) =>
      createManualMarketplaceProduct(input, authFromCtx(ctx))
    ),

  updateProductDetails: protectedProcedure
    .input(
      z.object({
        productId: z.string().min(1).max(64),
        data: editableProductDetailsSchema,
      })
    )
    .mutation(async ({ input, ctx }) =>
      updateMarketplaceProductDetails(
        input.productId,
        input.data,
        authFromCtx(ctx)
      )
    ),

  updateProductAffiliateLinks: protectedProcedure
    .input(z.object({
      productId: z.string().min(1).max(64),
      affiliateUrls: marketplaceAffiliateUrlsSchema,
    }))
    .mutation(async ({ input, ctx }) =>
      updateMarketplaceProductAffiliateLinks(
        input.productId,
        input.affiliateUrls,
        authFromCtx(ctx),
      )
    ),

  enhanceProductDescription: protectedProcedure
    .input(z.object({ productId: z.string().min(1).max(64) }))
    .mutation(async ({ input, ctx }) =>
      enhanceMarketplaceProductDescription(input.productId, authFromCtx(ctx))
    ),

  analyzeProductInsights: protectedProcedure
    .input(z.object({ productId: z.string().min(1).max(64) }))
    .mutation(async ({ input, ctx }) =>
      analyzeMarketplaceProductInsights(input.productId, authFromCtx(ctx))
    ),

  addProductImageFromUrl: protectedProcedure
    .input(
      z.object({
        productId: z.string().min(1).max(64),
        url: z.string().min(1).max(4096),
        type: z
          .enum(["main", "description", "review", "related_excluded"])
          .optional()
          .default("main"),
        title: z.string().max(255).optional().nullable(),
        source: z.string().max(128).optional().nullable(),
        originalSourceUrl: z.string().max(4096).optional().nullable(),
        metadata: z.record(z.unknown()).optional(),
      })
    )
    .mutation(async ({ input, ctx }) =>
      addMarketplaceProductImageFromUrl(input, authFromCtx(ctx))
    ),

  removeProductImage: protectedProcedure
    .input(
      z.object({
        productId: z.string().min(1).max(64),
        imageId: z.string().min(1).max(64),
      })
    )
    .mutation(async ({ input, ctx }) =>
      removeMarketplaceProductImage(input, authFromCtx(ctx))
    ),

  setProductHeroImage: protectedProcedure
    .input(
      z.object({
        productId: z.string().min(1).max(64),
        imageId: z.string().min(1).max(64),
      })
    )
    .mutation(async ({ input, ctx }) =>
      setMarketplaceProductHeroImage(input, authFromCtx(ctx))
    ),

  setProductImageAutoReviewAngle: protectedProcedure
    .input(
      z.object({
        productId: z.string().min(1).max(64),
        imageId: z.string().min(1).max(64),
        selected: z.boolean(),
        angleLabel: z.enum([
          "front",
          "back",
          "side",
          "top",
          "base",
          "detail",
          "package",
          "parts_diagram",
          "scale",
          "other",
        ]).optional().nullable(),
      })
    )
    .mutation(async ({ input, ctx }) =>
      setMarketplaceProductImageAutoReviewAngle(input, authFromCtx(ctx))
    ),

  startAutoReview: protectedProcedure
    .input(
      z.object({
        productId: z.string().min(1).max(64),
        idempotencyKey: z.string().trim().min(1).max(192).optional(),
        socialGrowthContext: socialGrowthAutoReviewContextSchema.optional(),
        additionalIdeaGuidance: z.string().trim().max(4000).optional(),
        creativeDirection: MarketplaceAutoReviewCreativeDirectionInputSchema.optional(),
        hybridShotPlanning: z.boolean().optional(),
        allowBasicVideoFallback: z.boolean().optional(),
        generateVideo: z.boolean().optional(),
        workflowMode: z.enum(["standard", "job_workbench"]).optional(),
        creationIntent: z
          .enum(["storyboard", "video", "auto_review_video"])
          .optional()
          .nullable(),
        outputMode: z
          .enum(["storyboard_images", "full_video"]),
        frameStrategy: z
          .enum([
            "auto",
            "storyboard_3x3_split",
            "video_shot_start_stop",
            "sequential_shot_storyboard",
          ]),
        // Feature 136 section 13 (§4 deliverable 2) — optional cinematic
        // prompt style layer for the sequential storyboard's start-frame /
        // video prompts (section-01 `frameStrategy` precedent: additive,
        // nothing else in this procedure changes). No `.default()` — an
        // absent value keeps today's `evidence_product` behavior with zero
        // wire-shape change for every existing caller.
        startFramePromptStyle: z
          .enum(MARKETPLACE_START_FRAME_PROMPT_STYLES)
          .optional(),
        audioStrategy: z
          .enum([
            "auto",
            "native_video_audio",
            "separate_tts_voiceover",
            "silent",
          ]),
        summaryLanguage: z.enum(["th", "en"]).optional(),
        dialogueLanguage: z.enum(["th", "en"]).optional(),
        promptLanguage: z.enum(["th", "en"]).optional(),
        shotCount: z.number().int().min(7).max(9),
        overlayTextMode: z
          .enum(["no_text", "allow_text"]),
        imageModel: z
          .string()
          .min(1)
          .max(120),
        videoModel: z.string().trim().min(1).max(120).optional(),
        qualityMode: z
          .enum(["fast_draft", "balanced", "premium_strict_qa"])
          .optional()
          .nullable(),
        visionQaModel: z.string().min(1).max(120).optional().nullable(),
        motionDirection: z.string().trim().min(1).max(2000).optional(),
        characterPresenceMode: z
          .enum(["auto", "every_frame", "most_frames"])
          .optional(),
        // Creation-time drama casting (planning/marketplace-flexible-shots-
        // and-creation-casting/plan.md, W2). Top-level, same convention as
        // `characterPresenceMode`/`motionDirection` above. Absent = today's
        // byte-identical behavior (no manifest seeding at all).
        characterCast: MarketplaceCharacterCastInputSchema,
        transportMetadata: mcpTransportMetadataSchema,
        referenceAnchors: z
          .object({
            schemaVersion: z.number().int().positive().optional(),
            creationIntent: z
              .enum(["storyboard", "video", "auto_review_video"])
              .optional()
              .nullable(),
            characterMode: z
              .enum([
                "product_only",
                "hands_only",
                "described_character",
                "uploaded_reference",
              ])
              .optional(),
            characterBrief: z.string().min(1).max(2000).optional(),
            characterPreset: z
              .union([
                z.string().max(4000),
                z.record(z.unknown()),
                z.array(z.unknown()),
              ])
              .optional(),
            reviewFormat: z.enum(["drama_tie_in"]).optional().nullable(),
            contentMode: z.unknown().optional(),
            productDemoMode: z.enum(["auto", "required", "none"]).optional(),
            visualStyle: z
              .enum([
                "supernatural",
                "magic",
                "futuristic",
                "graphic_explainer",
              ])
              .optional()
              .nullable(),
            targetAudience: z.string().trim().max(1200).optional(),
            creationInputs: z
              .object({
                topic: z.string().trim().max(1200).nullable().optional(),
                researchContext: z.string().trim().max(500).nullable().optional(),
                knowledgeFormats: z
                  .array(z.string().trim().min(1).max(80))
                  .max(20)
                  .optional(),
                knowledgeDomains: z
                  .array(z.string().trim().min(1).max(80))
                  .max(60)
                  .optional(),
                mascot: z.string().trim().max(200).nullable().optional(),
                creativeFormats: z
                  .array(z.string().trim().min(1).max(120))
                  .max(20)
                  .optional(),
                narrativeDynamics: z
                  .array(z.string().trim().min(1).max(120))
                  .max(30)
                  .optional(),
                additionalGuidance: z.string().trim().max(3000).nullable().optional(),
                selectedIdeaGuidance: z.string().trim().max(3000).nullable().optional(),
              })
              .optional()
              .nullable(),
            reviewTone: z
              .enum([
                "warm_honest",
                "funny_light",
                "irritated_problem",
                "energetic_excited",
                "empathetic_soft",
                "expert_confident",
                "straight_serious",
                "product_education",
                "product_sales_direct",
                "product_field_demo_review",
              ])
              .optional()
              .nullable(),
            // Creative-only and optional; malformed EDE metadata is ignored
            // during normalization and cannot reject the legacy start path.
            hookIntensity: hookIntensitySchema.optional(),
            hookConceptCount: z.union([z.literal(3), z.literal(5)]).optional(),
            emotionalDirection: z.unknown().optional(),
            storytellingStructure: z
              .enum([
                "hook_problem_emotion_insight_solution_result_cta",
                "hook_problem_insight_proof_cta",
                "product_review_situation_problem_try_result_fit",
                "product_problem_feature_solution_proof_fit",
                "before_after_bridge",
                "pas",
                "aida",
                "relatable_story",
                "problem_struggle_solution_transformation",
                "product_sales_direct_feature_demo_proof_fit_cta",
                "product_field_demo_proof_fit_cta",
              ])
              .optional()
              .nullable(),
            creativePresets: z
              .array(AutoReviewCreativePresetSelectionSchema)
              .max(8)
              .optional(),
            // Staged pipeline only. This exact duration sets story pacing
            // and dialogue timing. Final video generation requires a model
            // that supports the selected duration. Omitted defaults to 10s.
            shotDurationSeconds: z
              .union([
                z.literal(6),
                z.literal(8),
                z.literal(10),
                z.literal(15),
                z.literal(20),
                z.literal(30),
              ])
              .optional(),
            // Staged pipeline only. A fixed shot count (2..18), or "auto" to
            // let the story-arc LLM choose within that range based on the
            // product's content and the selected per-shot duration. Omitted
            // = the default of 4 shots. Legacy (non-staged) runs
            // ignore this field entirely and remain capped at 9 server-side.
            shotCount: z
              .union([z.literal("auto"), z.number().int().min(2).max(18)])
              .optional(),
            // Staged pipeline only — the LLM that authors the story plan and
            // runs the storyboard skill. Omitted = "อัตโนมัติ", which resolves
            // from the admin-curated RECOMMENDED set server-side
            // (`planning/marketplace-four-character-cast/plan.md`).
            storyPlanningModel: z.string().min(1).max(120).optional(),
            requiredRoles: z
              .array(z.enum(["product", "character", "environment"]))
              .optional(),
            lockPolicy: z.record(z.unknown()).optional(),
            productImageUrl: z.string().min(1).max(4096).optional().nullable(),
            productImageId: z.string().max(160).optional().nullable(),
            productImageRef: z.string().max(512).optional().nullable(),
            productImageSource: z.string().max(128).optional().nullable(),
            productImageSourceUrl: z.string().max(4096).optional().nullable(),
            productImageStorageKey: z.string().max(1024).optional().nullable(),
            productImageHash: z.string().max(256).optional().nullable(),
            productImageIndex: z.number().int().optional().nullable(),
            characterImageUrl: z
              .string()
              .min(1)
              .max(4096)
              .optional()
              .nullable(),
            characterImageRef: z.string().max(512).optional().nullable(),
            characterImageSource: z.string().max(128).optional().nullable(),
            characterImageUploadKey: z.string().max(1024).optional().nullable(),
            characterImageHash: z.string().max(256).optional().nullable(),
            characterImageFileName: z.string().max(512).optional().nullable(),
            characterImageFileType: z.string().max(160).optional().nullable(),
            characterImageFileSizeBytes: z
              .number()
              .int()
              .nonnegative()
              .optional()
              .nullable(),
            environmentImageUrl: z
              .string()
              .min(1)
              .max(4096)
              .optional()
              .nullable(),
            environmentImageRef: z.string().max(512).optional().nullable(),
            environmentImageSource: z.string().max(128).optional().nullable(),
            environmentImageUploadKey: z
              .string()
              .max(1024)
              .optional()
              .nullable(),
            environmentImageHash: z.string().max(256).optional().nullable(),
            environmentImageFileName: z.string().max(512).optional().nullable(),
            environmentImageFileType: z.string().max(160).optional().nullable(),
            environmentImageFileSizeBytes: z
              .number()
              .int()
              .nonnegative()
              .optional()
              .nullable(),
            auditMetadata: z.record(z.unknown()).optional(),
            fileEvidence: z.record(z.unknown()).optional(),
            sourceRefs: z.array(z.string().max(512)).max(50).optional(),
            // Feature 136 (section 02, §5.2) — multi-angle product reference
            // layer for the `sequential_shot_storyboard` strategy. Additive
            // and optional; unrelated to (and never written into) the
            // existing single-anchor `productReferenceAssetPack`.
            productAngleImages: z
              .array(
                z.object({
                  url: z.string().min(1).max(4096),
                  ref: z.string().max(512),
                  hash: z.string().max(256).optional().nullable(),
                  storageKey: z.string().max(1024).optional().nullable(),
                  source: z.enum([
                    "marketplace_product_image",
                    "upload",
                    "library",
                  ]),
                  // Optional (checkbox-selection UX): a selected image with
                  // NO label is a normal supporting angle (attached to the
                  // provider like any other), not evidence-only. Only
                  // "package" / "parts_diagram" stay evidence-only, and only
                  // when the label is explicitly set to one of those values.
                  angleLabel: z
                    .enum([
                      "front",
                      "back",
                      "side",
                      "top",
                      "base",
                      "detail",
                      "package",
                      "parts_diagram",
                      "scale",
                      "other",
                    ])
                    .optional(),
                })
              )
              .max(8)
              .optional(),
          })
          .passthrough()
          .optional()
          .nullable(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const auth = authFromCtx(ctx);
      const { socialGrowthContext, ...startInput } = input;
      let effectiveInput = startInput;
      if (socialGrowthContext) {
        if (!auth.tenantId) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Tenant context is required for Social Growth preparation." });
        }
        const verifiedContext = await resolveSocialGrowthAutoReviewContext({
          tenantId: auth.tenantId,
          userId: auth.userId,
          dailyActionId: socialGrowthContext.dailyActionId,
          productId: input.productId,
        });
        const anchors = startInput.referenceAnchors ?? {};
        effectiveInput = {
          ...startInput,
          idempotencyKey: `social-growth:${verifiedContext.dailyActionId}`,
          additionalIdeaGuidance: [
            startInput.additionalIdeaGuidance?.trim(),
            formatSocialGrowthAutoReviewGuidance(verifiedContext),
          ].filter(Boolean).join("\n\n").slice(0, 4000),
          referenceAnchors: {
            ...anchors,
            auditMetadata: {
              ...(anchors.auditMetadata ?? {}),
              socialGrowth: verifiedContext,
            },
          },
        };
      }
      return enqueueMarketplaceAutoReviewRun(
        effectiveInput,
        auth,
        autoReviewRuntimeFromCtx(ctx)
      );
    }),

  getAutoStoryboardReviewPlan: protectedProcedure
    .input(GetAutoStoryboardReviewPlanInputSchema)
    .output(GetAutoStoryboardReviewPlanOutputSchema)
    .query(async ({ input, ctx }) =>
      getAutoStoryboardReviewPlanForApi({
        productId: input.productId,
        includeTemplates: input.includeTemplates,
        overrides: input.overrides,
        stagedShotCount: input.stagedShotCount,
        workflowMode: input.workflowMode,
        auth: authFromCtx(ctx),
      })
    ),

  getVideoSegmentPlanPreview: protectedProcedure
    .input(GetVideoSegmentPlanPreviewInputSchema)
    .output(GetVideoSegmentPlanPreviewOutputSchema)
    .query(async ({ input, ctx }) =>
      getVideoSegmentPlanPreviewForApi({
        productId: input.productId,
        overrides: input.overrides,
        transportMetadata: input.transportMetadata,
        referenceAnchors: input.referenceAnchors,
        auth: authFromCtx(ctx),
      })
    ),

  startAutoStoryboardReview: protectedProcedure
    .input(StartAutoStoryboardReviewInputSchema)
    .output(StartAutoStoryboardReviewOutputSchema)
    .mutation(async ({ input, ctx }) => {
      const auth = authFromCtx(ctx);
      let referenceAnchors = input.referenceAnchors;
      let idempotencyKey = input.idempotencyKey;
      let additionalIdeaGuidance = input.additionalIdeaGuidance;
      let resolvedSocialGrowthContext = undefined as
        | typeof input.socialGrowthContext
        | undefined;
      if (input.socialGrowthContext) {
        if (!auth.tenantId) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Tenant context is required for Social Growth preparation." });
        }
        const verifiedContext = await resolveSocialGrowthAutoReviewContext({
          tenantId: auth.tenantId,
          userId: auth.userId,
          dailyActionId: input.socialGrowthContext.dailyActionId,
          productId: input.productId,
        });
        resolvedSocialGrowthContext = verifiedContext;
        const anchors = referenceAnchors ?? {};
        referenceAnchors = {
          ...anchors,
          auditMetadata: {
            ...(anchors.auditMetadata ?? {}),
            socialGrowth: verifiedContext,
          },
        };
        idempotencyKey = `social-growth:${verifiedContext.dailyActionId}`;
        additionalIdeaGuidance = [
          input.additionalIdeaGuidance?.trim(),
          formatSocialGrowthAutoReviewGuidance(verifiedContext),
        ].filter(Boolean).join("\n\n").slice(0, 4000);
      }
      return startAutoStoryboardReviewForApi({
        productId: input.productId,
        expectedPlanHash: input.expectedPlanHash,
        idempotencyKey,
        overrides: input.overrides,
        workflowMode: input.workflowMode,
        creativeDirection: input.creativeDirection,
        ...(input.hybridShotPlanning ? { hybridShotPlanning: true } : {}),
        allowBasicVideoFallback: input.allowBasicVideoFallback,
        generateVideo: input.generateVideo,
        summaryLanguage: input.summaryLanguage,
        dialogueLanguage: input.dialogueLanguage,
        promptLanguage: input.promptLanguage,
        additionalIdeaGuidance,
        useSelectedVisualEntertainmentIdea:
          input.useSelectedVisualEntertainmentIdea,
        transportMetadata: input.transportMetadata,
        referenceAnchors,
        socialGrowthContext: resolvedSocialGrowthContext,
        auth,
        runtime: autoReviewRuntimeFromCtx(ctx),
      });
    }),

  createHyperframesPreview: protectedProcedure
    .input(CreateHyperframesPreviewInputSchema)
    .output(CreateHyperframesPreviewOutputSchema)
    .mutation(async ({ input, ctx }) =>
      createHyperframesPreviewForApi({
        productId: input.productId,
        runId: input.runId,
        expectedCompositionInputHash: input.expectedCompositionInputHash,
        auth: authFromCtx(ctx),
      })
    ),

  createHyperframesFinalComposite: protectedProcedure
    .input(CreateHyperframesFinalCompositeInputSchema)
    .output(CreateHyperframesFinalCompositeOutputSchema)
    .mutation(async ({ input, ctx }) =>
      createHyperframesFinalCompositeForApi({
        productId: input.productId,
        runId: input.runId,
        expectedCompositionInputHash: input.expectedCompositionInputHash,
        renderIntent: input.renderIntent,
        compositionMode: input.compositionMode,
        config: input.config,
        auth: authFromCtx(ctx),
      })
    ),

  createPreviewMatchFinalCompositeCapture: protectedProcedure
    .input(createPreviewMatchFinalCompositeCaptureInputSchema)
    .output(previewMatchCaptureJobOutputSchema)
    .mutation(async ({ input, ctx }) =>
      createPreviewMatchFinalCompositeCaptureForApi({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  getPreviewMatchCaptureJob: protectedProcedure
    .input(getPreviewMatchCaptureJobInputSchema)
    .output(previewMatchCaptureJobOutputSchema)
    .query(async ({ input, ctx }) =>
      getPreviewMatchCaptureJobForApi({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  cancelPreviewMatchCaptureJob: protectedProcedure
    .input(cancelPreviewMatchCaptureJobInputSchema)
    .output(previewMatchCaptureJobOutputSchema)
    .mutation(async ({ input, ctx }) =>
      cancelPreviewMatchCaptureJobForApi({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  getHyperframesRenderJob: protectedProcedure
    .input(GetHyperframesRenderJobInputSchema)
    .output(GetHyperframesRenderJobOutputSchema)
    .query(async ({ input, ctx }) =>
      getHyperframesRenderJobForApi({
        renderJobId: input.renderJobId,
        productId: input.productId,
        runId: input.runId,
        auth: authFromCtx(ctx),
      })
    ),

  repairHyperframesRenderJob: protectedProcedure
    .input(RepairHyperframesRenderJobInputSchema)
    .output(RepairHyperframesRenderJobOutputSchema)
    .mutation(async ({ input, ctx }) =>
      repairHyperframesRenderJobForApi({
        renderJobId: input.renderJobId,
        productId: input.productId,
        runId: input.runId,
        actionId: input.actionId,
        actionType: input.actionType,
        expectedCompositionInputHash: input.expectedCompositionInputHash,
        auth: authFromCtx(ctx),
      })
    ),

  listHyperframesTemplates: protectedProcedure
    .input(ListHyperframesTemplatesInputSchema)
    .output(ListHyperframesTemplatesOutputSchema)
    .query(async ({ input, ctx }) =>
      listHyperframesTemplatesForApi({
        includeDisabled: input.includeDisabled,
        compositionMode: input.compositionMode,
        renderIntent: input.renderIntent,
        auth: authFromCtx(ctx),
      })
    ),

  listHyperframesCreativePresets: protectedProcedure
    .input(ListHyperframesCreativePresetsInputSchema)
    .output(ListHyperframesCreativePresetsOutputSchema)
    .query(async ({ input, ctx }) =>
      listHyperframesCreativePresetsForApi({
        includeDisabled: input.includeDisabled,
        includeCandidate: input.includeCandidate,
        category: input.category,
        auth: authFromCtx(ctx),
      })
    ),

  cancelHyperframesRenderJob: protectedProcedure
    .input(CancelHyperframesRenderJobInputSchema)
    .output(CancelHyperframesRenderJobOutputSchema)
    .mutation(async ({ input, ctx }) =>
      cancelHyperframesRenderJobForApi({
        renderJobId: input.renderJobId,
        productId: input.productId,
        runId: input.runId,
        auth: authFromCtx(ctx),
      })
    ),

  saveHyperframesRenderToLibrary: protectedProcedure
    .input(SaveHyperframesRenderToLibraryInputSchema)
    .output(SaveHyperframesRenderToLibraryOutputSchema)
    .mutation(async ({ input, ctx }) =>
      saveHyperframesRenderToLibraryForApi({
        productId: input.productId,
        runId: input.runId,
        renderJobId: input.renderJobId,
        idempotencyKey: input.idempotencyKey,
        auth: authFromCtx(ctx),
      })
    ),

  inspectHyperframesRenderDiagnostics: hyperframesOperatorProcedure
    .input(
      z.object({
        renderJobId: z.string().min(1).max(128),
        productId: z.string().min(1).max(64).optional(),
        runId: z.string().min(1).max(64).optional(),
      })
    )
    .output(HyperframesOperatorInspectOutputSchema as z.ZodTypeAny)
    .query(async ({ input, ctx }) =>
      inspectHyperframesRenderAsOperator({
        auth: await operatorAuthFromCtx(ctx),
        renderJobId: input.renderJobId,
        productId: input.productId,
        runId: input.runId,
        auditSink: defaultHyperframesOperatorAuditSink,
      })
    ),

  cancelHyperframesRenderJobAsOperator: hyperframesOperatorProcedure
    .input(
      z.object({
        renderJobId: z.string().min(1).max(128),
        productId: z.string().min(1).max(64).optional(),
        runId: z.string().min(1).max(64).optional(),
        reason: z.string().trim().min(6).max(500).optional(),
      })
    )
    .output(HyperframesOperatorCancelOutputSchema as z.ZodTypeAny)
    .mutation(async ({ input, ctx }) =>
      cancelHyperframesRenderAsOperator({
        auth: await operatorAuthFromCtx(ctx),
        renderJobId: input.renderJobId,
        productId: input.productId,
        runId: input.runId,
        reason: input.reason,
        auditSink: defaultHyperframesOperatorAuditSink,
      })
    ),

  replayHyperframesDeadLetter: hyperframesOperatorProcedure
    .input(
      z.object({
        renderJobId: z.string().min(1).max(128),
        productId: z.string().min(1).max(64).optional(),
        runId: z.string().min(1).max(64).optional(),
        currentCompositionInputHash: z.string().min(6).max(128),
        replayToken: z.string().min(8).max(160),
        reason: z.string().trim().min(6).max(500),
      })
    )
    .output(HyperframesDeadLetterReplayOutputSchema as z.ZodTypeAny)
    .mutation(async ({ input, ctx }) => {
      const auth = await operatorAuthFromCtx(ctx);
      const flags = await readHyperframesFeatureFlagsForTenant(auth);
      return replayHyperframesDeadLetterByIdAsOperator({
        auth,
        renderJobId: input.renderJobId,
        productId: input.productId,
        runId: input.runId,
        currentCompositionInputHash: input.currentCompositionInputHash,
        replayToken: input.replayToken,
        reason: input.reason,
        access: {
          featureEnabled: flags.enabled,
          tenantAllowed: flags.tenantAllowed,
          workerEnabled: flags.workerEnabled,
          operatorEnabled: flags.operatorEnabled,
          canReplayAsOperator: true,
          complianceBlocked: false,
        },
        auditSink: defaultHyperframesOperatorAuditSink,
      });
    }),

  disableHyperframesTemplate: hyperframesOperatorProcedure
    .input(
      z.object({
        templateId: z.string().min(1).max(160),
        reason: z.string().min(1).max(500),
      })
    )
    .output(HyperframesTemplateOperatorOutputSchema as z.ZodTypeAny)
    .mutation(async ({ input, ctx }) =>
      disableHyperframesTemplateWithAuditAsOperator({
        auth: await operatorAuthFromCtx(ctx),
        templateId: input.templateId,
        reason: input.reason,
        auditSink: defaultHyperframesOperatorAuditSink,
      })
    ),

  enableHyperframesTemplate: hyperframesOperatorProcedure
    .input(z.object({ templateId: z.string().min(1).max(160) }))
    .output(HyperframesTemplateOperatorOutputSchema as z.ZodTypeAny)
    .mutation(async ({ input, ctx }) =>
      enableHyperframesTemplateWithAuditAsOperator({
        auth: await operatorAuthFromCtx(ctx),
        templateId: input.templateId,
        auditSink: defaultHyperframesOperatorAuditSink,
      })
    ),

  getAutoReviewRun: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(64) }))
    .output(z.any())
    .query(async ({ input, ctx }) => {
      const auth = authFromCtx(ctx);
      const run = await getMarketplaceAutoReviewRun(input.runId, auth);
      if (run?.metadataJson?.planningArchitecture === "staged_two_skill_v2") {
        await getStagedAutoReviewCheckpointState(input.runId, auth);
        return getMarketplaceAutoReviewRun(input.runId, auth);
      }
      return run;
    }),

  listAutoReviewRuns: protectedProcedure
    .input(
      z
        .object({
          productId: z.string().min(1).max(64).optional(),
          productKeyword: z.string().trim().min(1).max(120).optional(),
          seriesId: z.string().regex(/^\d+$/).max(20).optional(),
          pageId: z.number().int().positive().optional(),
          socialChannel: z.enum(["facebook", "instagram"]).optional(),
          contentMode: z.enum(MARKETPLACE_AUTO_REVIEW_CONTENT_MODES).optional(),
          includeProductShowcase: z.boolean().optional(),
          excludeProductReview: z.boolean().optional(),
          scheduledOnly: z.boolean().optional(),
          limit: z.number().int().min(1).max(50).optional().default(10),
          cursor: z.number().int().min(0).max(1_000_000).optional().default(0),
          summary: z.boolean().optional().default(false),
        })
        .optional()
        .default({})
    )
    .output(z.array(z.any()))
    .query(async ({ input, ctx }) => {
      const auth = authFromCtx(ctx);
      const runs = await listMarketplaceAutoReviewRuns(input, auth);
      return input?.summary
        ? attachMarketplaceAutoReviewJobPreviews(runs, auth)
        : runs;
    }),

  listAutoReviewRunProducts: protectedProcedure
    .input(z.void())
    .output(
      z.array(
        z.object({
          productId: z.string(),
          productName: z.string().nullable(),
        })
      )
    )
    .query(async ({ ctx }) => {
      const auth = authFromCtx(ctx);
      return listMarketplaceAutoReviewRunProducts(auth);
    }),

  listAutoReviewRunSeries: protectedProcedure
    .input(z.void())
    .output(
      z.array(
        z.object({
          seriesId: z.string(),
          seriesName: z.string(),
        })
      )
    )
    .query(async ({ ctx }) =>
      listMarketplaceAutoReviewRunSeries(authFromCtx(ctx))
    ),

  listAutoReviewRunPages: protectedProcedure
    .input(z.void())
    .output(
      z.array(
        z.object({
          pageId: z.number().int().positive(),
          pageName: z.string().nullable(),
        })
      )
    )
    .query(async ({ ctx }) =>
      listMarketplaceAutoReviewRunPages(authFromCtx(ctx))
    ),

  advanceAutoReviewRun: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(64) }))
    .mutation(async ({ input, ctx }) => {
      await queueMarketplaceAutoReviewAdvance(
        input.runId,
        authFromCtx(ctx),
        autoReviewRuntimeFromCtx(ctx),
        1_000
      );
      return { success: true, runId: input.runId, status: "queued" };
    }),

  selectAutoReviewImageAttemptForStoryboardReview: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        attempt: z.number().int().positive().max(20),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      selectMarketplaceAutoReviewImageAttemptForStoryboardReview(
        input,
        authFromCtx(ctx)
      )
    ),

  // Feature 136 (section 08, §6.1) — additive, sequential-shot-storyboard
  // only. Re-runs exactly one of the 9 sequential units through the
  // existing image submit -> QA -> repair machinery; the media `userToken`
  // is required to submit, so runtime is threaded through like `advanceAuto
  // ReviewRun`.
  regenerateAutoReviewSequentialShot: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().min(1).max(30),
        refreshPrompt: z.boolean().optional().default(false),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      regenerateMarketplaceAutoReviewSequentialShot(
        input,
        authFromCtx(ctx),
        autoReviewRuntimeFromCtx(ctx)
      )
    ),

  // Feature 136 (section 08, §6.1) — additive. Validates and persists a user
  // edit (dialogue / image prompt / video prompt) at
  // `metadataJson.sequentialStoryboard.shotOverrides[shotId]`; no provider
  // spend, so no runtime/userToken needed.
  saveAutoReviewSequentialShotOverride: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().min(1).max(9),
        dialogue: z.string().trim().max(2000).optional(),
        visualSummary: z.string().trim().max(2000).optional(),
        startFrameImagePrompt: z.string().trim().max(4000).optional(),
        videoPrompt: z.string().trim().max(STORYBOARD_VIDEO_PROMPT_MAX_CHARS).optional(),
        cameraBeats: z
          .array(
            z.object({
              beatId: z.number().int().positive(),
              durationSeconds: z.number().positive().max(10),
              camera: z.string().trim().min(1).max(500),
              movement: z.string().trim().min(1).max(800),
              action: z.string().trim().min(1).max(1200),
              transition: z.string().trim().max(160),
            })
          )
          .max(4)
          .optional(),
        clear: z.boolean().optional().default(false),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      saveMarketplaceAutoReviewSequentialShotOverride(input, authFromCtx(ctx))
    ),

  // Prompt-only repair for a legacy or staged sequential run. This calls the
  // single-shot prompt skill and persists only the selected prompt field; it
  // never submits an image/video provider job or spends media credits.
  generateAutoReviewSequentialShotPrompt: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().min(1).max(9),
        stage: z.enum(["image", "video", "summary", "dialogue"]),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      generateMarketplaceAutoReviewSequentialShotPrompt(
        input,
        authFromCtx(ctx),
        { publicUrl: ctx.publicUrl }
      )
    ),

  saveAutoReviewSequentialLanguagePlan: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        summaryLanguage: z.enum(["th", "en"]),
        dialogueLanguage: z.enum(["th", "en"]),
        promptLanguage: z.enum(["th", "en"]),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      saveMarketplaceAutoReviewSequentialLanguagePlan(input, authFromCtx(ctx))
    ),

  editAutoReviewSequentialShotImage: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().min(1).max(50),
        instruction: z.string().trim().min(1).max(2000),
        idempotencyKey: z.string().trim().min(8).max(200),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      editMarketplaceAutoReviewSequentialShotImage(
        input,
        authFromCtx(ctx),
        autoReviewRuntimeFromCtx(ctx)
      )
    ),

  acceptAutoReviewSequentialShotImageEdit: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().min(1).max(50),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      acceptMarketplaceAutoReviewSequentialShotImageEdit(
        input,
        authFromCtx(ctx),
        autoReviewRuntimeFromCtx(ctx)
      )
    ),

  discardAutoReviewSequentialShotImageEdit: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().min(1).max(50),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      discardMarketplaceAutoReviewSequentialShotImageEdit(
        input,
        authFromCtx(ctx)
      )
    ),

  // Marketplace spare-image repair — swaps a sequential shot's live frame
  // URL to an already-generated, already-paid-for alternate from a
  // non-selected image-attempt wave (surfaced via `getAutoReviewRun`'s
  // `metadataJson.sequentialShotAlternates`). No provider call, no credit
  // spend. Same ownership/tenant-flag/run-status guard as the neighbouring
  // regenerate/save procedures above.
  selectAutoReviewSequentialShotAlternate: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().min(1).max(9),
        attempt: z.number().int().positive().max(20),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      selectMarketplaceAutoReviewSequentialShotAlternate(
        input,
        authFromCtx(ctx)
      )
    ),

  cancelAutoReviewRun: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(64) }))
    .mutation(async ({ input, ctx }) =>
      cancelMarketplaceAutoReviewRun(
        input.runId,
        authFromCtx(ctx),
        autoReviewRuntimeFromCtx(ctx)
      )
    ),

  resolveAutoReviewRunawayReview: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        decision: z.enum(["continue_once", "stop"]),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      resolveMarketplaceAutoReviewRunawayReview(
        input.runId,
        input.decision,
        authFromCtx(ctx),
        autoReviewRuntimeFromCtx(ctx)
      )
    ),

  // Marketplace text-plan review gate (planning/marketplace-storyboard-text-
  // gate) — "ยืนยัน สร้างภาพ". Releases the mandatory awaiting_plan_review
  // hold and lets the existing background advance loop schedule the first
  // image attempt. Same ownership/tenant guard as the neighbouring
  // regenerate/save/select procedures above (via `reloadRun` inside the
  // service function); the media `userToken` is required to actually submit
  // once released, so runtime is threaded through like `advanceAutoReviewRun`.
  approveAutoReviewPlanReview: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(64) }))
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      approveMarketplaceAutoReviewPlanReview(
        input,
        authFromCtx(ctx),
        autoReviewRuntimeFromCtx(ctx)
      )
    ),

  startAutoReviewDraftQualityQc: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        maxImprovementRounds: z.number().int().min(0).max(5).optional(),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      startMarketplaceAutoReviewDraftQualityQc(input, authFromCtx(ctx))
    ),

  startAutoReviewDraftQualityQcRepair: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(64) }))
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      startMarketplaceAutoReviewDraftQualityQcRepair(
        input,
        authFromCtx(ctx),
      )
    ),

  selectAutoReviewDraftQualityQcRepair: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(64) }))
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      selectMarketplaceAutoReviewDraftQualityQcRepair(
        input,
        authFromCtx(ctx),
      )
    ),

  // Marketplace text-plan review gate — "ให้ AI ร่างใหม่". Text cost only:
  // re-authors concept_story + prompt_plan (see
  // `requestMarketplaceAutoReviewPlanRedraft` for why prompt_plan cannot be
  // re-run standalone), folds `notes` in as correction guidance, then
  // re-enters the same hold with the fresh plan. Never touches
  // image_generation or image credits.
  requestAutoReviewPlanRedraft: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        notes: z.string().trim().max(2000).optional(),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      requestMarketplaceAutoReviewPlanRedraft(
        input,
        authFromCtx(ctx),
        autoReviewRuntimeFromCtx(ctx)
      )
    ),

  // Marketplace text-plan review gate — inline per-shot DIALOGUE correction
  // while the run holds at `awaiting_plan_review` (design item 2,
  // planning/marketplace-storyboard-text-gate/plan.md). Edits
  // `metadataJson.sequentialStoryboard.shots[shotId-1].dialogue` directly —
  // NOT `shotOverrides` (that slot is the separate POST-approval per-shot
  // regeneration mechanism and is unreachable while this gate holds). Same
  // ownership/precondition guard as `approveAutoReviewPlanReview` /
  // `requestAutoReviewPlanRedraft` (`assertMarketplaceAutoReviewAwaitingPlan
  // Review`, checked inside the service function), so an edit after
  // approval — or on a non-sequential run — fails closed with BAD_REQUEST.
  // No provider/credit call, so — like `saveAutoReviewSequentialShotOverride`
  // — no runtime threading is needed.
  updateAutoReviewPlanShotDialogue: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().min(1).max(9),
        dialogue: z.string().trim().max(2000),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      updateMarketplaceAutoReviewPlanShotDialogue(input, authFromCtx(ctx))
    ),

  getStagedAutoReviewCheckpointState: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(64) }))
    .output(z.any())
    .query(async ({ input, ctx }) =>
      getStagedAutoReviewCheckpointState(input.runId, authFromCtx(ctx))
    ),

  retryStagedAutoReviewInitialization: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(64) }).strict())
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      retryStagedAutoReviewInitialization({
        runId: input.runId,
        auth: authFromCtx(ctx),
      })
    ),

  resumeStagedAutoReviewAutomation: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        expectedStateDigest: z.string().min(1).max(256),
        expectedContinuationUpdatedAt: z.string().min(1).max(64),
      }).strict()
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      resumeStagedAutoReviewAutomation({
        ...input,
        ...authFromCtx(ctx),
      })
    ),

  approveStagedAutoReviewCheckpoint: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        checkpointId: z.string().min(1).max(128),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
        expected: z.object({
          revision: z.number().int().positive(),
          contentHash: z.string().min(1).max(256),
          model: z.string().min(1).max(160),
          provider: z.string().min(1).max(160),
          safetyVerdict: z.string().min(1).max(160),
          referenceManifestHash: z.string().min(1).max(256),
          estimatedCredits: z.number().finite().nonnegative(),
        }),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      approveStagedAutoReviewCheckpoint({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  rejectStagedAutoReviewCheckpoint: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        checkpointId: z.string().min(1).max(128),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
        reasonCode: z.string().min(1).max(160),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      rejectStagedAutoReviewCheckpoint({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  editStagedAutoReviewShot: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        // The staged service validates this against the run's persisted shots.
        // Keep the router independent of the legacy 9-shot storyboard limit.
        shotId: z.number().int().min(1).optional(),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
        storySummary: z.string().trim().max(4000).optional(),
        approvedShotAction: z.string().trim().min(1).max(420).optional(),
        dialogue: z.string().trim().max(320).optional(),
        imagePrompt: z.string().trim().max(4000).optional(),
        videoPrompt: z.string().trim().max(STORYBOARD_VIDEO_PROMPT_MAX_CHARS).optional(),
        speakerVisualBindings: z.record(z.string().trim().min(1).max(120), z.string().trim().min(1).max(40)).optional(),
        emotionalDirectionOverride: z.unknown().optional(),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      editStagedAutoReviewShot({ ...input, auth: authFromCtx(ctx) })
    ),

  detectStagedAutoReviewShotPeople: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().min(1).max(30),
        expectedImageArtifactHash: z.string().trim().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      detectStagedAutoReviewShotPeople({
        ...input,
        auth: authFromCtx(ctx),
        runtime: { publicUrl: ctx.publicUrl },
      })
    ),

  generateStagedAutoReviewSocialCaption: protectedProcedure
    .input(
      z
        .object({
          runId: z.string().min(1).max(64),
          sourceType: z.enum(["product", "shot"]),
          referenceIndex: z.number().int().min(1).max(100).optional(),
          shotId: z.number().int().min(1).max(30).optional(),
          // Legacy clients may still send this; caption generation now guards
          // the selected source with its source hash instead of the whole run.
          expectedStateDigest: z.string().min(1).max(256).optional(),
          idempotencyKey: z.string().min(8).max(200),
        })
        .strict()
        .refine(
          input =>
            input.sourceType === "product"
              ? input.referenceIndex !== undefined && input.shotId === undefined
              : input.shotId !== undefined &&
                input.referenceIndex === undefined,
          {
            message:
              "Caption source must identify one product image or one shot",
          }
        )
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      generateStagedAutoReviewSocialCaption({
        ...input,
        auth: authFromCtx(ctx),
        runtime: { publicUrl: ctx.publicUrl },
      })
    ),

  generateVisualEntertainmentIdeas: protectedProcedure
    .input(
      z
        .object({
          productId: z.string().trim().min(1).max(64).optional(),
          requestId: z.string().trim().min(8).max(120),
          variationSeed: z.string().trim().min(8).max(160),
          language: z.enum(["th", "en"]),
          topic: z.string().max(1200).default(""),
          researchScope: z.string().trim().max(500).default(""),
          creativeFormats: z
            .array(z.string().trim().min(1).max(100))
            .max(24)
            .default([]),
          availableCreativeFormats: z
            .array(z.string().trim().min(1).max(100))
            .max(24)
            .default([]),
          narrativeDynamics: z
            .array(z.string().trim().min(1).max(100))
            .max(24)
            .default([]),
          availableNarrativeDynamics: z
            .array(z.string().trim().min(1).max(100))
            .max(24)
            .default([]),
          additionalGuidance: z.string().max(3000).default(""),
          priorIdeaTitles: z
            .array(z.string().trim().min(1).max(160))
            .max(24)
            .default([]),
          characters: z
            .array(
              z
                .object({
                  characterName: z.string().trim().min(1).max(120),
                  characterRole: z.enum(MARKETPLACE_CHARACTER_CAST_ROLES).optional(),
                  descriptor: z
                    .string()
                    .trim()
                    .max(MARKETPLACE_CHARACTER_DESCRIPTOR_MAX)
                    .optional(),
                })
                .strict()
            )
            .max(MARKETPLACE_CHARACTER_CAST_MAX)
            .default([]),
        })
        .strict()
    )
    .output(visualEntertainmentIdeaResponseSchema)
    .mutation(async ({ input, ctx }) => {
      const auth = authFromCtx(ctx);
      const tenantId = auth.tenantId;
      if (!Number.isSafeInteger(auth.userId) || !tenantId) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Tenant context is required to generate story ideas",
        });
      }

      let productContext: {
        name: string;
        category?: string | null;
        description?: string | null;
      } | null = null;
      if (input.productId) {
        let productResult;
        try {
          productResult = await getMarketplaceProductWithAccess(
            input.productId,
            auth
          );
        } catch (error) {
          if (error instanceof Error && error.message === "Product not found") {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Selected product is unavailable",
            });
          }
          throw error;
        }
        productContext = {
          name: productResult.product.productName,
          category:
            productResult.product.capturedCategoryText ??
            productResult.product.productCategory ??
            null,
          description: productResult.product.descriptionText ?? null,
        };
      }

      return generateVisualEntertainmentIdeas({
        userId: auth.userId,
        tenantId,
        requestId: input.requestId,
        variationSeed: input.variationSeed,
        language: input.language,
        topic: input.topic,
        creativeFormats: input.creativeFormats,
        availableCreativeFormats: input.availableCreativeFormats,
        narrativeDynamics: input.narrativeDynamics,
        availableNarrativeDynamics: input.availableNarrativeDynamics,
        additionalGuidance: input.additionalGuidance,
        priorIdeaTitles: input.priorIdeaTitles,
        characters: input.characters,
        product: productContext,
      });
    }),

  generateDocumentaryVisualExplainerIdeas: protectedProcedure
    .input(
      z
        .object({
          requestId: z.string().trim().min(8).max(120),
          language: z.enum(["th", "en"]),
          topic: z.string().max(1200).default(""),
          researchScope: z.string().trim().max(500).default(""),
          knowledgeFormats: z
            .array(z.string().trim().min(1).max(80))
            .max(DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_FORMATS.length)
            .default([]),
          knowledgeDomains: z
            .array(z.string().trim().min(1).max(80))
            .max(DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_DOMAINS.length)
            .default([]),
          priorIdeaTitles: z
            .array(z.string().trim().min(1).max(180))
            .max(24)
            .default([]),
          mascot: z
            .object({
              name: z.string().trim().min(1).max(120),
              descriptor: z.string().trim().max(500).optional(),
            })
            .strict()
            .nullable()
            .default(null),
        })
        .strict()
        .superRefine((value, context) => {
          value.knowledgeFormats.forEach((format, index) => {
            if (!DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_FORMATS.some(item => item.id === format)) {
              context.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["knowledgeFormats", index],
                message: "Unsupported documentary knowledge format",
              });
            }
          });
          value.knowledgeDomains.forEach((domain, index) => {
            if (!DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_DOMAINS.some(item => item.id === domain)) {
              context.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["knowledgeDomains", index],
                message: "Unsupported documentary knowledge domain",
              });
            }
          });
          if (new Set(value.knowledgeFormats).size !== value.knowledgeFormats.length) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["knowledgeFormats"],
              message: "Knowledge formats must be unique",
            });
          }
          if (new Set(value.knowledgeDomains).size !== value.knowledgeDomains.length) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["knowledgeDomains"],
              message: "Knowledge domains must be unique",
            });
          }
        })
    )
    .output(documentaryVisualExplainerIdeaResponseSchema)
    .mutation(async ({ input, ctx }) => {
      const auth = authFromCtx(ctx);
      if (!Number.isSafeInteger(auth.userId) || !auth.tenantId) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Tenant context is required to generate explainer ideas",
        });
      }
      try {
        return await generateDocumentaryVisualExplainerIdeas({
          userId: auth.userId,
          tenantId: auth.tenantId,
          requestId: input.requestId,
          language: input.language,
          topic: input.topic,
          researchScope: input.researchScope,
          knowledgeFormats: input.knowledgeFormats,
          knowledgeDomains: input.knowledgeDomains,
          priorIdeaTitles: input.priorIdeaTitles,
          mascot: input.mascot,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (
          [
            "no_web_search_model_available",
            "web_search_provider_unavailable",
            "native_web_search_not_available",
          ].some(reason => message.includes(reason))
        ) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "documentary_visual_explainer_web_search_unavailable",
          });
        }
        if (
          [
            "DOCUMENTARY_RESEARCH_SOURCES_UNAVAILABLE",
            "DOCUMENTARY_RESEARCH_SOURCES_UNVERIFIED",
            "DOCUMENTARY_RESEARCH_FACTS_UNVERIFIED",
          ].some(reason => message.includes(reason))
        ) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "documentary_visual_explainer_sources_unavailable",
          });
        }
        throw error;
      }
    }),

  generateStagedAutoReviewSocialPhotoPostCaptions: protectedProcedure
    .input(
      z
        .object({
          runId: z.string().min(1).max(64),
          variants: z
            .array(
              z.enum([
                "caption_source",
                "character_reference",
                "product_reference",
              ])
            )
            .min(1)
            .max(3)
            .refine(values => new Set(values).size === values.length, {
              message: "variants must be unique",
            }),
          // Older open pages send this workflow-wide digest. Keep it optional
          // for compatibility; caption generation validates source-specific hashes.
          expectedStateDigest: z.string().min(1).max(256).optional(),
          requestIdempotencyKey: z.string().min(8).max(200),
        })
        .strict()
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      generateStagedAutoReviewSocialPhotoPostCaptions({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  prepareStagedAutoReviewSocialPostAdCopy: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        expectedStateDigest: z.string().min(1).max(256),
        modelId: z.string().trim().min(1).max(200),
        aspectRatio: z.enum(["1:1", "3:4", "4:5", "9:16"]),
        variants: z
          .array(
            z.enum([
              "caption_source",
              "character_reference",
              "product_reference",
              "carousel_1", "carousel_2", "carousel_3",
              "carousel_4", "carousel_5", "carousel_6",
            ])
          )
          .min(1)
          .max(6)
          .refine(values => new Set(values).size === values.length, {
            message: "variants must be unique",
          }),
      }).strict()
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      prepareStagedAutoReviewSocialPostAdCopy({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  generateStagedAutoReviewSocialPostImages: protectedProcedure
    .input(
      z
        .object({
          runId: z.string().min(1).max(64),
          batchId: z.string().trim().min(1).max(100),
          expectedStateDigest: z.string().min(1).max(256),
          expectedRequestHash: z.string().trim().min(1).max(256).optional(),
          requestIdempotencyKey: z.string().min(8).max(200),
          modelId: z.string().trim().min(1).max(200),
          aspectRatio: z.enum(["1:1", "3:4", "4:5", "9:16"]),
          imageSet: z.enum(["social_post", "video_overlay"]).optional(),
          carouselTotal: z.union([z.literal(4), z.literal(5), z.literal(6)]).optional(),
          reviewExistingImages: z.boolean().optional(),
          replaceCompletedVariants: z.boolean().optional(),
          repairInstructions: z
            .record(
              z.enum([
                "caption_source",
                "character_reference",
                "product_reference",
              "carousel_1", "carousel_2", "carousel_3",
              "carousel_4", "carousel_5", "carousel_6",
              ]),
              z.string().trim().max(500)
            )
            .optional(),
          adCopyOverrides: z
            .record(
              z.enum([
                "caption_source",
                "character_reference",
                "product_reference",
                "carousel_1", "carousel_2", "carousel_3",
                "carousel_4", "carousel_5", "carousel_6",
              ]),
              z.object({
                headline: z.string().trim().max(160),
                supporting: z.string().trim().max(500),
                points: z.array(z.string().trim().max(180)).max(3),
                cta: z.string().trim().max(120),
              }).strict()
            )
            .optional(),
          variants: z
            .array(
              z.enum([
                "caption_source",
                "character_reference",
                "product_reference",
                "carousel_1", "carousel_2", "carousel_3",
                "carousel_4", "carousel_5", "carousel_6",
              ])
            )
            .min(1)
            .max(6)
            .refine(values => new Set(values).size === values.length, {
              message: "variants must be unique",
            }),
        })
        .strict()
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      generateStagedAutoReviewSocialPostImages({
        ...input,
        auth: authFromCtx(ctx),
        runtime: { publicUrl: ctx.publicUrl },
      })
    ),

  generateStagedAutoReviewShotPrompt: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().min(1).max(30),
        stage: z.enum(["image", "video"]),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
        // New capability — optional free-text per-shot instruction for
        // AI-assisted prompt adjustment. Frontend dialog wiring is a
        // separate task; the backend accepts and threads it through now.
        instruction: z.string().trim().max(2000).optional(),
        model: z.string().trim().max(128).optional(),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      generateStagedAutoReviewShotPrompt({
        ...input,
        auth: authFromCtx(ctx),
        runtime: { publicUrl: ctx.publicUrl },
      })
    ),

  acceptStagedAutoReviewImage: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        checkpointId: z.string().min(1).max(128),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
        expected: z.object({
          revision: z.number().int().positive(),
          contentHash: z.string().min(1).max(256),
          model: z.string().min(1).max(160),
          provider: z.string().min(1).max(160),
          safetyVerdict: z.string().min(1).max(160),
          referenceManifestHash: z.string().min(1).max(256),
          estimatedCredits: z.number().finite().nonnegative(),
        }),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      acceptStagedAutoReviewImage({ ...input, auth: authFromCtx(ctx) })
    ),

  retryStagedAutoReviewShot: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        // The staged service checks that this shot belongs to the project.
        shotId: z.number().int().min(1),
        stage: z.enum(["image", "video"]),
        autoApprove: z.boolean().optional(),
        model: z.string().trim().min(1).max(200).optional(),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      retryStagedAutoReviewShot({ ...input, auth: authFromCtx(ctx) })
    ),

  startStagedAutoReviewBulkGeneration: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
        targets: z
          .array(
            z.object({
              shotId: z.number().int().min(1).max(30),
              stage: z.enum(["image", "video"]),
              model: z.string().trim().max(200).optional(),
              promptModel: z.string().trim().max(128).optional(),
              refreshPrompt: z.boolean().optional(),
              promptOnly: z.boolean().optional(),
              replaceExisting: z.boolean().optional(),
            }).strict()
          )
          .min(1)
          .max(30),
      }).strict()
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      startStagedAutoReviewBulkGeneration({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  initStagedAutoReviewShotMediaUpload: protectedProcedure
    .input(z.object({
      runId: z.string().min(1).max(64),
      // The handler validates this against the run's persisted shot list.
      shotId: z.number().int().min(1),
      stage: z.enum(["image", "video"]),
      fileName: z.string().min(1).max(255),
      fileType: z.string().min(1).max(100),
      fileSizeBytes: z.number().int().positive(),
      expectedStateDigest: z.string().min(1).max(256),
      idempotencyKey: z.string().min(8).max(200),
    }).strict())
    .mutation(async ({ input, ctx }) => {
      const { fileType, ext } = validateStagedShotMediaUploadMetadata(input);
      const auth = authFromCtx(ctx);
      const state = await getStagedAutoReviewCheckpointState(input.runId, auth);
      if (state.stateDigest !== input.expectedStateDigest) {
        throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
      }
      const shot = state.shots.find(item => item.shotId === input.shotId);
      if (!shot || !Number.isInteger(shot.revision)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "staged_invalid_shot_contract" });
      }

      await assertR2StorageActive();
      const safeFileName = input.fileName.replace(/[\u0000-\u001f\\/]+/g, "_");
      const key = `marketplace-auto-review/${input.runId}/manual-uploads/${input.shotId}-${input.stage}-${nanoid(16)}.${ext}`;
      const presigned = await storagePresignPut(key, fileType, input.fileSizeBytes);
      if (!presigned) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Direct R2 upload is unavailable for the active storage provider",
        });
      }
      const uploadToken = signBearerToken({
        sub: String(auth.userId),
        userId: auth.userId,
        tenantId: auth.tenantId,
        type: "marketplace_shot_media_upload",
        runId: input.runId,
        shotId: input.shotId,
        stage: input.stage,
        storageKey: presigned.key,
        fileName: safeFileName,
        fileType,
        fileSizeBytes: input.fileSizeBytes,
        expectedStateDigest: input.expectedStateDigest,
        expectedShotRevision: shot.revision,
        expectedPlanRevision: state.planRevision,
        idempotencyKey: input.idempotencyKey,
      }, "1h");
      return {
        uploadUrl: presigned.url,
        uploadToken,
        requiredHeaders: { "Content-Type": fileType },
      };
    }),

  completeStagedAutoReviewShotMediaUpload: protectedProcedure
    .input(z.object({ uploadToken: z.string().min(1).max(4096) }).strict())
    .mutation(async ({ input, ctx }) => {
      const claims = await verifyStagedShotMediaUploadToken(input.uploadToken, ctx);
      try {
        const head = await storageHeadFile(claims.storageKey);
        if (
          !head ||
          head.contentLength !== claims.fileSizeBytes ||
          (head.contentType && head.contentType.toLowerCase().split(";", 1)[0] !== claims.fileType)
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Uploaded shot media is missing or has an invalid type/size",
          });
        }
        const prefix = await readStagedShotMediaPrefix(claims.storageKey);
        if (!hasValidStagedShotMediaMagicBytes(claims.stage, prefix)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "File content does not match claimed media type" });
        }
        const url = await storageResolveUrl(claims.storageKey);
        if (!url) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Uploaded shot media cannot be resolved from storage" });
        }
        return await uploadStagedAutoReviewShotMedia({
          runId: claims.runId,
          shotId: claims.shotId,
          stage: claims.stage,
          url,
          expectedStateDigest: claims.expectedStateDigest,
          expectedShotRevision: claims.expectedShotRevision,
          expectedPlanRevision: claims.expectedPlanRevision,
          idempotencyKey: claims.idempotencyKey,
          auth: authFromCtx(ctx),
        });
      } catch (error) {
        if (!(await isStagedShotMediaAttached(claims, ctx))) {
          await storageDelete(claims.storageKey).catch(() => false);
        }
        throw error;
      }
    }),

  abortStagedAutoReviewShotMediaUpload: protectedProcedure
    .input(z.object({ uploadToken: z.string().min(1).max(4096) }).strict())
    .mutation(async ({ input, ctx }) => {
      const claims = await verifyStagedShotMediaUploadToken(
        input.uploadToken,
        ctx,
        true
      );
      if (await isStagedShotMediaAttached(claims, ctx)) {
        return { aborted: false, alreadyAttached: true };
      }
      await storageDelete(claims.storageKey).catch(() => false);
      return { aborted: true, alreadyAttached: false };
    }),

  uploadStagedAutoReviewShotMedia: protectedProcedure
    .input(
      z
        .object({
          runId: z.string().min(1).max(64),
          // The staged service validates this against the run's persisted shots.
          shotId: z.number().int().min(1),
          stage: z.enum(["image", "video"]),
          fileName: z.string().min(1).max(255),
          fileType: z.string().min(1).max(100),
          fileBase64: z.string().min(1),
          expectedStateDigest: z.string().min(1).max(256),
          idempotencyKey: z.string().min(8).max(200),
        })
        .refine(
          v =>
            v.stage === "image"
              ? v.fileType.toLowerCase().startsWith("image/")
              : v.fileType.toLowerCase().startsWith("video/"),
          {
            message:
              "File type must match the target slot (image/* for the image slot, video/* for the video slot)",
          }
        )
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) => {
      // Belt-and-suspenders: the zod .refine above already rejects a
      // mismatched file-type/stage combination before this handler runs
      // (BAD_REQUEST via tRPC's own input-validation error), but re-check
      // explicitly so this procedure never depends solely on that refine
      // wording for its safety guarantee.
      const expectedPrefix = input.stage === "image" ? "image/" : "video/";
      if (!input.fileType.toLowerCase().startsWith(expectedPrefix)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            input.stage === "image"
              ? "Only image/* uploads are supported for the image slot"
              : "Only video/* uploads are supported for the video slot",
        });
      }

      const parts = input.fileBase64.split(",", 2);
      const b64 = parts.length === 2 ? parts[1] : input.fileBase64;
      const buf = Buffer.from(b64, "base64");
      const isVideoUpload = input.stage === "video";
      const max = isVideoUpload
        ? GEMINI_OMNI_MAX_VIDEO_UPLOAD_BYTES
        : GEMINI_OMNI_MAX_IMAGE_UPLOAD_BYTES;
      if (buf.length > max) {
        const maxMb = Math.round(max / 1024 / 1024);
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `File too large (max ${maxMb}MB)`,
        });
      }

      // Whitelist allowed extensions (mirrors ai.upload in ../../routers.ts)
      const ALLOWED_EXTENSIONS = new Set([
        "jpg",
        "jpeg",
        "png",
        "gif",
        "webp",
        "svg",
        "mp4",
        "webm",
        "mov",
        "avi",
      ]);
      const ext = (input.fileName.split(".").pop() || "")
        .replace(/[^a-zA-Z0-9]/g, "")
        .toLowerCase();
      if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `File extension .${ext} is not allowed. Allowed: ${[...ALLOWED_EXTENSIONS].join(", ")}`,
        });
      }

      // Validate magic bytes match claimed MIME type (mirrors ai.upload)
      const magicBytes = buf.slice(0, 12);
      const isValidImage =
        (magicBytes[0] === 0xff && magicBytes[1] === 0xd8) || // JPEG
        (magicBytes[0] === 0x89 && magicBytes[1] === 0x50) || // PNG
        (magicBytes[0] === 0x47 && magicBytes[1] === 0x49) || // GIF
        (magicBytes[0] === 0x52 &&
          magicBytes[1] === 0x49 &&
          magicBytes[2] === 0x46 &&
          magicBytes[3] === 0x46) || // WEBP (RIFF)
        magicBytes[0] === 0x3c; // SVG (<)
      const isValidVideo =
        (magicBytes[4] === 0x66 &&
          magicBytes[5] === 0x74 &&
          magicBytes[6] === 0x79 &&
          magicBytes[7] === 0x70) || // MP4/MOV (ftyp)
        (magicBytes[0] === 0x1a &&
          magicBytes[1] === 0x45 &&
          magicBytes[2] === 0xdf &&
          magicBytes[3] === 0xa3) || // WEBM (EBML)
        (magicBytes[0] === 0x52 &&
          magicBytes[1] === 0x49 &&
          magicBytes[2] === 0x46 &&
          magicBytes[3] === 0x46); // AVI (RIFF)

      if (input.stage === "image" && !isValidImage) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "File content does not match claimed image type",
        });
      }
      if (input.stage === "video" && !isValidVideo) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "File content does not match claimed video type",
        });
      }

      const auth = authFromCtx(ctx);
      const id = nanoid(10);
      const key = `marketplace-auto-review/${input.runId}/manual-uploads/${input.shotId}-${input.stage}-${id}${ext ? "." + ext : ""}`;
      await assertR2StorageActive();
      const { url } = await storagePut(key, buf, input.fileType);

      return uploadStagedAutoReviewShotMedia({
        runId: input.runId,
        shotId: input.shotId,
        stage: input.stage,
        url,
        expectedStateDigest: input.expectedStateDigest,
        idempotencyKey: input.idempotencyKey,
        auth,
      });
    }),

  editStagedAutoReviewAudioPlan: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
        text: z.string().trim().min(1).max(4000),
        language: z.string().trim().min(1).max(12).optional(),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      editStagedAutoReviewAudioPlan({ ...input, auth: authFromCtx(ctx) })
    ),

  redraftStagedAutoReviewPlan: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
        notes: z.string().trim().max(1200).optional(),
        model: z.string().trim().max(128).optional(),
        selectedConcept: z
          .object({
            conceptId: z.string().trim().min(1).max(120),
            title: z.string().trim().min(1).max(160),
            angle: z.string().trim().min(1).max(4000),
            storySummary: z.string().trim().min(1).max(4000),
            dialoguePreview: z.string().trim().min(40).max(6000),
            openingHook: openingHookSchema.optional(),
            storyDraft: z.string().trim().min(1).max(4000).optional(),
            dialogueDraft: z.string().trim().min(1).max(8000).optional(),
          })
          .optional(),
        autoContinuation: z
          .object({
            imageModel: z.string().trim().min(1).max(200).optional(),
            promptModel: z.string().trim().min(1).max(128).optional(),
          })
          .strict()
          .optional(),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      redraftStagedAutoReviewPlan({ ...input, auth: authFromCtx(ctx) })
    ),

  editStagedAutoReviewFinalAssembly: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
        shotOrder: z.array(z.number().int().min(1).max(9)).length(9),
        includeAudio: z.boolean(),
        subtitlePresetId: HyperframesFinalCompositeSubtitlePresetSchema.optional(),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      editStagedAutoReviewFinalAssembly({ ...input, auth: authFromCtx(ctx) })
    ),

  retryStagedAutoReviewAudioPlan: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      retryStagedAutoReviewAudioPlan({ ...input, auth: authFromCtx(ctx) })
    ),

  /**
   * Drag-and-drop / file-picker upload for the final-render image overlay.
   * Returns ONLY a storage URL — it deliberately does not touch run metadata,
   * so the client drops the URL into the settings form and the user still has
   * to press "บันทึกการตั้งค่า render". Mirrors
   * `uploadStagedAutoReviewShotMedia`'s validation (size cap, extension
   * allowlist, magic-byte check) rather than trusting the browser's
   * `fileType`.
   */
  uploadStagedAutoReviewOverlayImage: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        fileName: z.string().min(1).max(255),
        fileType: z.string().min(1).max(100),
        fileBase64: z.string().min(1),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) => {
      if (!input.fileType.toLowerCase().startsWith("image/")) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "overlay_upload_not_an_image",
        });
      }
      const parts = input.fileBase64.split(",", 2);
      const buf = Buffer.from(
        parts.length === 2 ? parts[1] : input.fileBase64,
        "base64"
      );
      if (buf.length > GEMINI_OMNI_MAX_IMAGE_UPLOAD_BYTES) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `overlay_upload_too_large:${Math.round(GEMINI_OMNI_MAX_IMAGE_UPLOAD_BYTES / 1024 / 1024)}MB`,
        });
      }
      const ext = (input.fileName.split(".").pop() || "")
        .replace(/[^a-zA-Z0-9]/g, "")
        .toLowerCase();
      const ALLOWED = new Set(["jpg", "jpeg", "png", "webp", "svg"]);
      if (ext && !ALLOWED.has(ext)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `overlay_upload_bad_extension:${ext}`,
        });
      }
      const magic = buf.slice(0, 12);
      const isValidImage =
        (magic[0] === 0xff && magic[1] === 0xd8) || // JPEG
        (magic[0] === 0x89 && magic[1] === 0x50) || // PNG
        (magic[0] === 0x52 &&
          magic[1] === 0x49 &&
          magic[2] === 0x46 &&
          magic[3] === 0x46) || // WEBP (RIFF)
        magic[0] === 0x3c; // SVG (<)
      if (!isValidImage) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "overlay_upload_content_mismatch",
        });
      }
      const key = `marketplace-auto-review/${input.runId}/overlay/${nanoid(10)}${ext ? "." + ext : ""}`;
      await assertR2StorageActive();
      const { url } = await storagePut(key, buf, input.fileType);
      return { url };
    }),

  updateStagedAutoReviewFinalRenderSettings: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
        settings: z.object({
          subtitlePresetId:
            HyperframesFinalCompositeSubtitlePresetSchema.optional(),
          aiDisclosureEnabled: z.boolean().optional(),
          silenceTrimEnabled: z.boolean().optional(),
          barcodeBlurEnabled: z.boolean().optional(),
          overlayText: z
            .object({
              content: z.string().max(2000),
              position: z.enum(STAGED_OVERLAY_ANCHORS).default("top_center"),
              fontSizePx: z.number().int().min(12).max(200).default(56),
              color: z.string().trim().min(1).max(32).default("#ffffff"),
              fontWeight: z.enum(["normal", "bold"]).default("bold"),
              opacity: z.number().min(0.05).max(1).default(1),
            })
            .nullable()
            .optional(),
          overlayImage: z
            .object({
              url: z.string().trim().max(4096),
              position: z.enum(STAGED_OVERLAY_ANCHORS).default("bottom_right"),
              widthPercent: z.number().min(5).max(60).default(22),
              opacity: z.number().min(0.05).max(1).default(1),
              fit: z.enum(["contain", "cover"]).default("contain"),
            })
            .nullable()
            .optional(),
          productVideoOverlays: z.array(z.object({
            shotId: z.number().int().min(1),
            videoId: z.string().min(1).max(64),
            effect: bRollEffectSchema.optional(),
            xPercent: z.number().min(0).max(99),
            yPercent: z.number().min(0).max(99),
            widthPercent: z.number().min(1).max(100),
            heightPercent: z.number().min(1).max(100),
          }).strict().refine(item => item.xPercent + item.widthPercent <= 100 && item.yPercent + item.heightPercent <= 100, "Product video overlay must fit within the frame")).max(30).optional(),
          storyAnimations: z.array(z.object({
            shotId: z.number().int().min(1),
            enabled: z.boolean(),
            text: z.string().max(42),
            instruction: z.string().max(1200).optional(),
            templateId: z.enum(MARKETPLACE_STORY_ANIMATION_TEMPLATE_IDS).optional(),
            templateParams: MARKETPLACE_STORY_ANIMATION_PARAMS_SCHEMA.optional(),
            previewConfig: z.record(z.string(), z.unknown()).optional(),
            layout: storyAnimationLayoutSchema.optional(),
            motion: z.object({
              intensity: z.enum(["low", "medium", "high"]),
              camera: z.string().trim().min(1).max(80),
            }).strict().optional(),
            skillSlug: z.string().max(100).optional(),
          }).strict()).max(30).optional(),
          productVideoOverlayChange: z.object({
            shotId: z.number().int().min(1),
            layout: z.object({
              shotId: z.number().int().min(1),
              videoId: z.string().min(1).max(64),
              effect: bRollEffectSchema.optional(),
              xPercent: z.number().min(0).max(99),
              yPercent: z.number().min(0).max(99),
              widthPercent: z.number().min(1).max(100),
              heightPercent: z.number().min(1).max(100),
            }).strict().refine(item => item.xPercent + item.widthPercent <= 100 && item.yPercent + item.heightPercent <= 100, "Product video overlay must fit within the frame").nullable(),
          }).strict().refine(change => !change.layout || change.layout.shotId === change.shotId, "Product video overlay shot ID must match").optional(),
          storyAnimationChange: z.object({
            shotId: z.number().int().min(1),
            enabled: z.boolean(),
            text: z.string().max(42),
            instruction: z.string().max(1200).optional(),
            templateId: z.enum(MARKETPLACE_STORY_ANIMATION_TEMPLATE_IDS).optional(),
            templateParams: MARKETPLACE_STORY_ANIMATION_PARAMS_SCHEMA.optional(),
            previewConfig: z.record(z.string(), z.unknown()).optional(),
            layout: storyAnimationLayoutSchema.optional(),
            motion: z.object({
              intensity: z.enum(["low", "medium", "high"]),
              camera: z.string().trim().min(1).max(80),
            }).strict().optional(),
            skillSlug: z.string().max(100).optional(),
          }).strict().optional(),
        }),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      updateStagedAutoReviewFinalRenderSettings({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  suggestStagedAutoReviewAnimationInstruction: protectedProcedure
    .input(z.object({
      runId: z.string().min(1).max(64),
      shotId: z.number().int().positive(),
      styleId: animationStyleSchema.optional(),
    }).strict())
    .mutation(async ({ input, ctx }) =>
      suggestMarketplaceAnimationInstruction({
        ...input,
        auth: authFromCtx(ctx),
        publicUrl: (await getAppRuntimeConfig()).publicUrl,
      })
    ),

  generateStagedAutoReviewStoryAnimationOptions: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().positive(),
        instruction: z.string().trim().max(1200),
        preset: storyOverlaySchema.optional(),
        styleId: directedStyleSchema.optional(),
        shuffle: z.boolean().optional(),
        hookTiming: z.boolean().optional(),
      }).strict()
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      generateMarketplaceStoryAnimationOptions({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  submitStagedAutoReviewFinalRender: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(64), recheckDraft: z.boolean().optional() }))
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      submitStagedAutoReviewFinalRender({
        ...input,
        auth: authFromCtx(ctx),
        runtime: { publicUrl: (await getAppRuntimeConfig()).publicUrl },
      })
    ),

  retryStagedAutoReviewFinalAssembly: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        expectedStateDigest: z.string().min(1).max(256),
        idempotencyKey: z.string().min(8).max(200),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      retryStagedAutoReviewFinalAssembly({ ...input, auth: authFromCtx(ctx) })
    ),

  /**
   * Per-shot cast presence + look overrides
   * (`planning/marketplace-four-character-cast/plan.md` §6). Free, no credits —
   * a plain data patch on one shot's persisted state, mirroring Vertical
   * Drama's own `setShotCharacterReference`. Both fields are optional so the
   * caller can change presence and looks independently.
   */
  updateStagedAutoReviewShotCast: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().positive(),
        castInShot: z.array(z.string().min(1).max(32)).max(16).optional(),
        castLooks: z
          .record(
            z.object({
              url: z.string().min(1).max(2048),
              portraitAssetId: z.string().max(64).optional(),
              vdCharacterId: z.string().max(64).optional(),
              variantLabel: z.string().max(64).optional(),
            })
          )
          .optional(),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      updateStagedAutoReviewShotCast({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  updateStagedAutoReviewShotProductReferences: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        shotId: z.number().int().positive(),
        productReferenceUrls: z.array(z.string().trim().min(1)).min(1).max(5).nullable(),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      updateStagedAutoReviewShotProductReferences({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  updateStagedAutoReviewShotProductPreviewVideo: protectedProcedure
    .input(z.object({
      runId: z.string().min(1).max(64),
      shotId: z.number().int().positive(),
      productPreviewVideoId: z.string().trim().min(1).max(64).nullable(),
    }).strict())
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      updateStagedAutoReviewShotProductPreviewVideo({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  updateStagedAutoReviewReferenceManifest: protectedProcedure
    .input(
      z.object({
        runId: z.string().min(1).max(64),
        referenceManifest: z.array(
          z.object({
            index: z.number().int().positive(),
            url: z.string().min(1),
            role: z.string().trim().min(1),
            label: z.string().optional(),
            active: z.boolean(),
            productBundle: z.boolean().optional(),
            characterName: z.string().max(120).optional(),
            characterRole: z.enum(MARKETPLACE_CHARACTER_CAST_ROLES).optional(),
            vdCharacterId: z.string().max(64).optional(),
            // Look-family root + label, so a per-shot look switcher can find a
            // character's sibling looks (planning/marketplace-four-character-
            // cast/plan.md §4). Absent for uploaded characters, which have no
            // looks at all.
            vdBaseCharacterId: z.string().max(64).optional(),
            variantLabel: z.string().max(64).optional(),
            vdSeriesId: z.string().max(64).optional(),
            portraitAssetId: z.string().max(64).optional(),
            ageRange: z.string().max(64).nullable().optional(),
            depictsMinor: z.boolean().optional(),
            descriptor: z.string().max(400).optional(),
          })
        ),
      })
    )
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      updateStagedAutoReviewReferenceManifest({
        ...input,
        auth: authFromCtx(ctx),
      })
    ),

  listDramaCharactersForPicker: protectedProcedure
    .input(z.object({ seriesId: z.string().min(1).max(64) }))
    .output(z.any())
    .query(async ({ input, ctx }) =>
      listDramaSeriesCharactersForPicker(
        authFromCtx(ctx) as { userId: number; tenantId: string },
        { seriesId: input.seriesId }
      )
    ),

  /**
   * Delete one Auto Review job. Ownership-scoped; dependent rows cascade in
   * the schema. Media already generated stays in the user's Media library.
   */
  deleteAutoReviewRun: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(64) }))
    .output(z.any())
    .mutation(async ({ input, ctx }) =>
      deleteMarketplaceAutoReviewRun(input.runId, authFromCtx(ctx))
    ),

  deleteProduct: protectedProcedure
    .input(z.object({ productId: z.string().min(1).max(64) }))
    .mutation(async ({ input, ctx }) =>
      deleteMarketplaceProduct(input.productId, authFromCtx(ctx))
    ),

  listQualityPlanningModels: protectedProcedure.query(async () => {
    const { getDb } = await import("../db");
    const { eq, inArray } = await import("drizzle-orm");
    const { llmProviders, modelProviderMap } = await import("../../drizzle/schema");
    const { loadEnabledLlmModelRows } = await import("../services/enabledLlmModels");

    const db = await getDb();
    if (!db) return [];

    const rows = (await loadEnabledLlmModelRows()).filter(
      row =>
        row.catalogEligibility == null ||
        row.catalogEligibility === "public-chat" ||
        row.catalogEligibility === "manual-only"
    );
    if (rows.length === 0) {
      return [] as Array<{ modelId: string; label: string }>;
    }

    type QualityPlanningModelLabelRow = {
      modelId: string;
      modelName: string;
      providerName: string;
      providerDisplayName: string;
    };
    const modelIds = rows.map(row => row.modelId);
    const labelRows: QualityPlanningModelLabelRow[] = await db
      .select({
        modelId: modelProviderMap.modelId,
        modelName: modelProviderMap.modelName,
        providerName: llmProviders.providerName,
        providerDisplayName: llmProviders.displayName,
      })
      .from(modelProviderMap)
      .innerJoin(llmProviders, eq(modelProviderMap.providerId, llmProviders.id))
      .where(inArray(modelProviderMap.modelId, modelIds));

    const labelByModelId = new Map<string, QualityPlanningModelLabelRow>(
      labelRows.map(row => [row.modelId, row])
    );

    return rows.map(row => {
      const labelRow = labelByModelId.get(row.modelId);
      const providerLabel =
        labelRow?.providerDisplayName ||
        labelRow?.providerName ||
        row.providerName;
      const modelLabel = labelRow?.modelName || row.modelId;
      return {
        modelId: row.modelId,
        label: `${providerLabel} — ${modelLabel}`,
      };
    });
  }),
});
