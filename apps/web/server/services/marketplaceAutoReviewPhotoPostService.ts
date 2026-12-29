import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import sharp from "sharp";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { AUTO_REVIEW_PUBLISH_HASHTAG, AUTO_REVIEW_PUBLISH_MAX_HASHTAGS } from "../../shared/marketplaceAutoReview/publishingHashtags";
import { resolveMarketplaceAutoReviewContentMode } from "../../shared/marketplaceAutoReview/emotionalDirection";

import {
  marketplaceAutoReviewRuns,
  marketplaceProductAffiliateLinks,
  marketplaceProducts,
  socialPages,
  socialPosts,
  socialProviderConnections,
  workerJobs,
} from "../../drizzle/schema";
import { getDb, type DrizzleDB } from "../db";
import { storageStreamFile } from "../storage";
import { decrypt } from "./crypto";
import { createControlPlaneJob } from "./jobControlPlaneGateway";
import { buildMarketplaceAutoReviewPublishJobKeys, parseMarketplaceAutoReviewScheduledAt } from "./marketplaceAutoReviewPublishJobKeys";
import { publishFacebookPagePhoto, publishFacebookPagePhotoCarousel, readFacebookPagePhoto } from "./facebookPhotoPublishGateway";
import { queueMarketplaceAutoReviewAffiliateCommentAfterPublish } from "./marketplaceAutoReviewAffiliateCommentJob";
import { buildMarketplaceAutoReviewCreativeAttribution } from "./marketplaceAutoReviewCreativeAttribution";
import { FACEBOOK_PAGE_POST_MIN_LEAD_MS, resolveFacebookPageScheduledAt } from "./facebookPageSchedule";
import {
  saveMarketplaceAutoReviewUnpublishedDraft,
} from "./marketplaceAutoReviewDraftService";

export const MARKETPLACE_AUTO_REVIEW_PHOTO_POST_JOB_TYPE = "social.facebook.photo.publish";
const PHOTO_POST_CONTRACT_VERSION = "feature-187-v1";
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_PHOTO_CAPTION_LENGTH = 2000;
const PHOTO_VARIANTS = [
  "caption_source", "character_reference", "product_reference",
  "carousel_1", "carousel_2", "carousel_3", "carousel_4", "carousel_5", "carousel_6",
] as const;
const affiliateModeSchema = z.enum(["description", "first_comment", "manual_native", "none"]);

export type MarketplaceAutoReviewPhotoVariant = typeof PHOTO_VARIANTS[number];
export type PhotoPublishState = "queued" | "scheduled" | "preflight" | "token_check" | "publish_requested" | "reconciling" | "published" | "needs_connection" | "needs_user_action" | "failed" | "cancelled";

const ACTIVE_PHOTO_PUBLISH_STATES = new Set(["queued", "scheduled", "preflight", "token_check"]);

export function resolveUnstartedPhotoPublicationStatus(input: {
  publicationStatus: string;
  jobStatus: string;
  jobStartedAt: Date | null;
  hasExternalPhotoAttempt: boolean;
}): PhotoPublishState | null {
  if (!ACTIVE_PHOTO_PUBLISH_STATES.has(input.publicationStatus)) return null;
  if (!["failed", "expired", "canceled", "cancelled"].includes(input.jobStatus)) return null;
  if (input.hasExternalPhotoAttempt) return "needs_user_action";
  return input.jobStartedAt ? null : "failed";
}

const snapshotSchema = z.object({
  variant: z.enum(PHOTO_VARIANTS),
  variants: z.array(z.enum(PHOTO_VARIANTS)).min(1).max(10).optional(),
  caption: z.string().trim().min(1).max(2000),
  hashtags: z.array(z.string().trim().regex(AUTO_REVIEW_PUBLISH_HASHTAG)).max(AUTO_REVIEW_PUBLISH_MAX_HASHTAGS),
  affiliateMode: affiliateModeSchema,
  commercialDisclosure: z.string().trim().max(500).default(""),
  allowNoAffiliate: z.boolean().optional(),
}).strict();

type Db = DrizzleDB;
type JsonRecord = Record<string, any>;

async function queueAndPublishPhotoAffiliateComment(input: {
  db: Db;
  postId: number;
  tenantId: string;
  userId: number;
  metadata: JsonRecord;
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
  if (record(input.metadata.snapshot).affiliateMode !== "first_comment") return null;
  return queueMarketplaceAutoReviewAffiliateCommentAfterPublish({
    tenantId: input.tenantId,
    userId: input.userId,
    postId: input.postId,
    format: "photo_post",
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

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function hashJson(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function safeTaskPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 100);
}

function photoPreviewUrl(storageKey: string): string {
  return `/api/storage/files/${storageKey.split("/").map(encodeURIComponent).join("/")}`;
}

export function resolveMarketplaceAutoReviewPhotoVariant(
  metadataJson: unknown,
  input: { tenantId: string; runId: string; variant: MarketplaceAutoReviewPhotoVariant },
) {
  const staged = record(record(metadataJson).stagedPipeline);
  const socialCaption = record(staged.socialCaption);
  const postImages = record(socialCaption.postImages);
  const image = record(record(postImages.variants)[input.variant]);
  const repairInProgressWithPreviousImage =
    image.repairRequested === true &&
    (image.status === "pending" || image.status === "running");
  const imageAvailableForUserReview = image.status === "review_required";
  if (image.status !== "completed" && !imageAvailableForUserReview && !repairInProgressWithPreviousImage) {
    throw new Error("PHOTO_VARIANT_NOT_COMPLETED");
  }
  const storageKey = text(image.imageStorageKey);
  const prefix = `marketplace-auto-review/${safeTaskPart(input.tenantId)}/${safeTaskPart(input.runId)}/media/image/`;
  const name = storageKey?.slice(prefix.length) ?? "";
  const validKey = Boolean(
    storageKey?.startsWith(prefix) &&
    !storageKey.includes("..") &&
    /^social-post-[a-zA-Z0-9_-]+-[a-z0-9_]+-[a-f0-9]{64}\.png$/.test(name) &&
    name.includes(`-${input.variant}-`),
  );
  if (!storageKey || !validKey) throw new Error("PHOTO_VARIANT_SCOPE_MISMATCH");
  const rawErrorCode = text(image.errorCode);
  return {
    variant: input.variant,
    storageKey,
    imageUrl: photoPreviewUrl(storageKey),
    sourceLabel: text(image.sourceLabel) ?? input.variant,
    repairRequested: repairInProgressWithPreviousImage,
    status: imageAvailableForUserReview ? "review_required" as const : "completed" as const,
    errorCode: /^[A-Z0-9_:-]{1,160}$/.test(rawErrorCode ?? "") ? rawErrorCode : null,
  };
}

export function resolveMarketplaceAutoReviewVideoOverlayVariant(
  metadataJson: unknown,
  input: { tenantId: string; runId: string; variant: MarketplaceAutoReviewPhotoVariant },
) {
  const staged = record(record(metadataJson).stagedPipeline);
  const socialCaption = record(staged.socialCaption);
  const overlays = record(socialCaption.videoOverlays);
  const image = record(record(overlays.variants)[input.variant]);
  const previousImageAvailableDuringReview =
    (image.repairRequested === true || image.reviewRequested === true) &&
    (image.status === "pending" || image.status === "running");
  if (
    image.status !== "completed" &&
    image.status !== "review_required" &&
    !previousImageAvailableDuringReview
  ) {
    throw new Error("VIDEO_OVERLAY_VARIANT_NOT_COMPLETED");
  }
  const storageKey = text(image.imageStorageKey);
  const prefix = `marketplace-auto-review/${safeTaskPart(input.tenantId)}/${safeTaskPart(input.runId)}/media/image/`;
  const name = storageKey?.slice(prefix.length) ?? "";
  const validKey = Boolean(
    storageKey?.startsWith(prefix) &&
    !storageKey.includes("..") &&
    /^social-post-[a-zA-Z0-9_-]+-[a-z0-9_]+-[a-f0-9]{64}\.png$/.test(name) &&
    name.includes(`-${input.variant}-`),
  );
  if (!storageKey || !validKey) throw new Error("VIDEO_OVERLAY_VARIANT_SCOPE_MISMATCH");
  return {
    variant: input.variant,
    storageKey,
    imageUrl: photoPreviewUrl(storageKey),
    sourceLabel: text(image.sourceLabel) ?? input.variant,
    transparentTopFraction:
      Number(image.transparentTopFraction) === 0.7 ? (0.7 as const) : null,
  };
}

export function composeFacebookPhotoPostCaption(input: {
  caption: string;
  hashtags: string[];
  commercialDisclosure: string;
  affiliateUrl?: string | null;
}): string {
  return [input.caption, input.hashtags.join(" "), input.commercialDisclosure, input.affiliateUrl]
    .filter(Boolean)
    .join("\n\n");
}

export function assertFacebookPhotoPostCaptionLength(caption: string): string {
  if (caption.length > MAX_PHOTO_CAPTION_LENGTH) fail("PHOTO_CAPTION_TOO_LONG", "The final caption, hashtags, disclosure, and Affiliate URL must fit within 2,000 characters", "BAD_REQUEST");
  return caption;
}

export function hashFacebookPhotoPostIntent(value: unknown): string {
  return hashJson(value);
}

export function hasMarketplaceAutoReviewPhotoPostExternalAttempt(metadataValue: unknown): boolean {
  const metadata = record(metadataValue);
  return Boolean(text(metadata.photoPublishRequestedAt) || text(metadata.externalPhotoId) || metadata.photoPublicationStatus === "published");
}

export function canConfirmMarketplaceAutoReviewPhotoPostAbsent(input: {
  status: string;
  failureCode: unknown;
  externalPhotoId: unknown;
  providerPostId: unknown;
}): boolean {
  return input.status === "needs_user_action" &&
    input.failureCode === "PHOTO_PUBLISH_OUTCOME_UNCERTAIN" &&
    !text(input.externalPhotoId) && !text(input.providerPostId);
}

export function assertMarketplaceAutoReviewPhotoRunOwnership(
  run: unknown,
  expected: { tenantId: string; userId: number },
) {
  const row = record(run);
  if (row.tenantId !== expected.tenantId || Number(row.userId) !== expected.userId) {
    fail("PHOTO_RUN_SCOPE_MISMATCH", "The Auto Review run is outside this user and tenant", "NOT_FOUND");
  }
  return run;
}

export const marketplaceAutoReviewPhotoPostWorkerInputSchema = z.object({
  postId: z.number().int().positive(),
  runId: z.string().trim().min(1).max(64),
  intentHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

function fail(code: string, message: string, trpcCode: "BAD_REQUEST" | "NOT_FOUND" | "PRECONDITION_FAILED" | "INTERNAL_SERVER_ERROR" | "CONFLICT" = "PRECONDITION_FAILED"): never {
  throw new TRPCError({ code: trpcCode, message: `${code}: ${message}` });
}

async function resolveDb(): Promise<Db> {
  const db = await getDb();
  if (!db) fail("DATABASE_UNAVAILABLE", "Photo publishing is temporarily unavailable", "INTERNAL_SERVER_ERROR");
  return db;
}

async function loadPhotoPackage(input: { db: Db; tenantId: string; userId: number; runId: string }) {
  const [run] = await input.db.select().from(marketplaceAutoReviewRuns).where(and(
    eq(marketplaceAutoReviewRuns.id, input.runId),
    eq(marketplaceAutoReviewRuns.tenantId, input.tenantId),
    eq(marketplaceAutoReviewRuns.userId, input.userId),
  )).limit(1);
  if (!run) fail("AUTO_REVIEW_RUN_NOT_FOUND", "The Auto Review run is unavailable", "NOT_FOUND");
  assertMarketplaceAutoReviewPhotoRunOwnership(run, { tenantId: input.tenantId, userId: input.userId });
  const productId = typeof run.productId === "string" && run.productId.trim() && run.productId.trim().toLowerCase() !== "n/a"
    ? run.productId.trim()
    : null;

  const metadata = record(run.metadataJson);
  const referenceAnchors = record(metadata.referenceAnchors);
  const contentMode = resolveMarketplaceAutoReviewContentMode({
    contentMode: referenceAnchors.contentMode,
    legacyEmotionalDirection: referenceAnchors.emotionalDirection,
  });
  const staged = record(metadata.stagedPipeline);
  const socialCaption = record(staged.socialCaption);
  // Use the caption supplied by the publish form for legacy runs that predate
  // persistence of socialCaption in stagedPipeline metadata.
  const caption = text(socialCaption.caption) ?? "";
  const hashtags = Array.isArray(socialCaption.hashtags)
    ? socialCaption.hashtags.filter((tag: unknown): tag is string => typeof tag === "string")
      .slice(0, 20).map((tag: string) => `#${tag.replace(/^#+/, "")}`)
    : [];
  const [product] = productId ? await input.db.select({ id: marketplaceProducts.id }).from(marketplaceProducts).where(and(
    eq(marketplaceProducts.id, productId),
    eq(marketplaceProducts.userId, input.userId),
    eq(marketplaceProducts.tenantId, input.tenantId),
  )).limit(1) : [];
  if (productId && !product) fail("PRODUCT_OWNERSHIP_MISMATCH", "Product ownership could not be verified", "NOT_FOUND");
  const [affiliate] = productId ? await input.db.select({ affiliateUrl: marketplaceProductAffiliateLinks.affiliateUrl })
    .from(marketplaceProductAffiliateLinks).where(and(
      eq(marketplaceProductAffiliateLinks.productId, productId),
      eq(marketplaceProductAffiliateLinks.userId, input.userId),
      eq(marketplaceProductAffiliateLinks.tenantId, input.tenantId),
      isNotNull(marketplaceProductAffiliateLinks.affiliateUrl),
      sql`length(trim(${marketplaceProductAffiliateLinks.affiliateUrl})) > 0`,
    )).orderBy(desc(marketplaceProductAffiliateLinks.updatedAt)).limit(1) : [];
  return {
    run,
    product,
    hasProduct: Boolean(productId),
    caption,
    hashtags,
    affiliateUrl: text(affiliate?.affiliateUrl),
    contentMode,
    runMetadata: metadata,
  };
}

function projectPhotoVariants(metadata: unknown, tenantId: string, runId: string) {
  const postImages = record(record(record(record(metadata).stagedPipeline).socialCaption).postImages);
  const variants = record(postImages.variants);
  return PHOTO_VARIANTS.map(variant => {
    const status = text(record(variants[variant]).status) ?? "pending";
    try {
      const resolved = resolveMarketplaceAutoReviewPhotoVariant(metadata, { tenantId, runId, variant });
      return resolved;
    } catch {
      const entry = record(variants[variant]);
      const rawErrorCode = text(entry.errorCode);
      const errorCode = status === "completed" || status === "review_required"
        ? "SOCIAL_POST_IMAGE_STORAGE_KEY_INVALID"
        : /^[A-Z0-9_:-]{1,160}$/.test(rawErrorCode ?? "")
          ? rawErrorCode
          : status === "failed"
            ? "SOCIAL_POST_IMAGE_GENERATION_FAILED"
            : null;
      return {
        variant,
        status: status === "completed" || status === "review_required" ? "failed" : status,
        imageUrl: null,
        errorCode,
        sourceLabel: text(entry.sourceLabel) ?? variant,
      };
    }
  });
}

export async function getMarketplaceAutoReviewPhotoPostReadiness(input: { tenantId: string; userId: number; runId: string }) {
  const db = await resolveDb();
  const pkg = await loadPhotoPackage({ db, ...input }).catch(error => ({
    error: error instanceof TRPCError ? error.message : "Photo publishing readiness could not be determined",
    canListPages: error instanceof TRPCError && error.code === "PRECONDITION_FAILED",
  }));
  if ("error" in pkg && !pkg.canListPages) return { ready: false, reason: pkg.error, pages: [], imageVariants: [] };
  const pages = (await (await import("./socialPublishingService")).listPublishingPages(input.tenantId, input.userId))
    .filter(page => page.provider === "meta");
  if ("error" in pkg) return { ready: false, reason: pkg.error, pages, imageVariants: [] };
  const imageVariants = projectPhotoVariants(pkg.runMetadata, input.tenantId, pkg.run.id);
  const hasImage = imageVariants.some(image => image.status === "completed" || image.status === "review_required");
  const hasPage = pages.some(page => page.publishingReady);
  return {
    ready: hasImage && hasPage,
    reason: !hasImage ? "Generate at least one completed Auto Review social image" : !hasPage ? "Connect a Facebook Page and enable publishing in Social Channels" : null,
    pages,
    imageVariants,
    savedCaption: pkg.caption,
    savedHashtags: pkg.hashtags,
    hasProduct: pkg.hasProduct,
    hasAffiliateLink: Boolean(pkg.affiliateUrl),
    contentMode: pkg.contentMode,
  };
}

function allowedImageContentType(value: string): boolean {
  return value === "image/png";
}

export async function inspectMarketplaceAutoReviewPhotoImage(bytes: Buffer, contentType: string) {
  if (contentType !== "image/png") fail("PHOTO_ARTIFACT_UNSUPPORTED_TYPE", "Only generated PNG images are supported for this Photo Post");
  if (!Buffer.isBuffer(bytes) || bytes.length <= 0 || bytes.length > MAX_PHOTO_BYTES) fail("PHOTO_ARTIFACT_TOO_LARGE", "The selected image exceeds Facebook's 10 MiB photo limit");
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) || bytes.toString("ascii", 12, 16) !== "IHDR") {
    fail("PHOTO_ARTIFACT_INVALID", "The selected image is not a valid PNG");
  }
  let dimensions: { width?: number; height?: number; format?: string };
  try {
    dimensions = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
  } catch {
    fail("PHOTO_ARTIFACT_INVALID", "The selected image could not be decoded");
  }
  if (dimensions.format !== "png" || !dimensions.width || !dimensions.height) fail("PHOTO_ARTIFACT_INVALID", "The selected image dimensions could not be verified");
  return { contentType: "image/png" as const, size: bytes.length, checksum: createHash("sha256").update(bytes).digest("hex"), width: dimensions.width, height: dimensions.height };
}

async function readAndInspectPhoto(storageKey: string) {
  const stored = await storageStreamFile(storageKey);
  if (!stored || stored.isPartial || !allowedImageContentType(stored.contentType) || stored.totalLength <= 0 || stored.totalLength > MAX_PHOTO_BYTES) {
    fail("PHOTO_ARTIFACT_UNAVAILABLE", "The selected private image is not a supported Facebook photo");
  }
  const stream = stored.stream instanceof Readable ? stored.stream : Readable.fromWeb(stored.stream as ReadableStream<Uint8Array>);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_PHOTO_BYTES || size > stored.totalLength) fail("PHOTO_ARTIFACT_TOO_LARGE", "The selected image exceeds Facebook's 10 MiB photo limit");
    chunks.push(buffer);
  }
  if (size !== stored.totalLength) fail("PHOTO_ARTIFACT_SIZE_MISMATCH", "The selected image was incomplete");
  const bytes = Buffer.concat(chunks, size);
  return { bytes, ...await inspectMarketplaceAutoReviewPhotoImage(bytes, stored.contentType) };
}

async function verifySelectedPage(input: { tenantId: string; userId: number; pageId: number }) {
  const pages = await (await import("./socialPublishingService")).listPublishingPages(input.tenantId, input.userId);
  const selected = pages.find(page => page.id === input.pageId);
  if (!selected?.publishingReady || selected.provider !== "meta") fail("FACEBOOK_PAGE_NOT_READY", selected?.publishingIssue ?? "Select an active Facebook Page with verified publishing permission");
  return selected;
}

export async function saveMarketplaceAutoReviewPhotoPostDraft(input: {
  tenantId: string;
  userId: number;
  runId: string;
  snapshot: z.infer<typeof snapshotSchema>;
}) {
  const snapshot = snapshotSchema.parse(input.snapshot);
  const selectedVariants = snapshot.variants ?? [snapshot.variant];
  if (new Set(selectedVariants).size !== selectedVariants.length || selectedVariants[0] !== snapshot.variant) {
    fail("PHOTO_VARIANTS_INVALID", "The selected Facebook photo set is invalid", "BAD_REQUEST");
  }
  if (selectedVariants.length !== 1 && (selectedVariants.length < 4 || selectedVariants.length > 6)) {
    fail("PHOTO_VARIANTS_INVALID", "Select one image or a carousel of four to six images", "BAD_REQUEST");
  }
  return saveMarketplaceAutoReviewUnpublishedDraft({
    tenantId: input.tenantId,
    userId: input.userId,
    runId: input.runId,
    format: "facebook_photo_post",
    snapshot: { ...snapshot, variants: selectedVariants },
  });
}

export async function startMarketplaceAutoReviewPhotoPost(input: {
  tenantId: string;
  userId: number;
  runId: string;
  pageId: number;
  scheduledAt?: string;
  snapshot: z.infer<typeof snapshotSchema>;
}) {
  const snapshot = snapshotSchema.parse(input.snapshot);
  const selectedVariants = snapshot.variants ?? [snapshot.variant];
  if (new Set(selectedVariants).size !== selectedVariants.length || selectedVariants[0] !== snapshot.variant) {
    fail("PHOTO_VARIANTS_INVALID", "The selected Facebook photo set is invalid", "BAD_REQUEST");
  }
  if (selectedVariants.length !== 1 && (selectedVariants.length < 4 || selectedVariants.length > 6)) {
    fail("PHOTO_VARIANTS_INVALID", "Select one image or a carousel of four to six images", "BAD_REQUEST");
  }
  let scheduledAt = parseMarketplaceAutoReviewScheduledAt(input.scheduledAt);
  const db = await resolveDb();
  const pkg = await loadPhotoPackage({ db, tenantId: input.tenantId, userId: input.userId, runId: input.runId });
  const affiliateMode = !pkg.hasProduct ? "none" : pkg.contentMode === "product_inspired" && !pkg.affiliateUrl &&
      ["description", "first_comment"].includes(snapshot.affiliateMode)
    ? "none"
    : pkg.contentMode === "tips_knowledge_commerce" && !pkg.affiliateUrl &&
        ["description", "first_comment"].includes(snapshot.affiliateMode)
      ? "none"
      : snapshot.affiliateMode;
  if (scheduledAt && affiliateMode === "manual_native") fail("MANUAL_HANDOFF_CANNOT_BE_SCHEDULED", "Manual Facebook product tagging cannot be scheduled", "BAD_REQUEST");
  const images = selectedVariants.map(variant => resolveMarketplaceAutoReviewPhotoVariant(pkg.runMetadata, { tenantId: input.tenantId, runId: pkg.run.id, variant }));
  const image = images[0];
  const selectedPage = await verifySelectedPage(input);
  if (scheduledAt) {
    scheduledAt = await resolveFacebookPageScheduledAt(db, {
      tenantId: input.tenantId,
      pageId: input.pageId,
      requestedAt: scheduledAt,
    });
  }
  // First-comment permission is checked after publishing; the user's mode selection authorizes the comment.
  const inspectedImages = await Promise.all(images.map(item => readAndInspectPhoto(item.storageKey)));
  const inspected = inspectedImages[0];
  if (["description", "first_comment"].includes(affiliateMode) && !pkg.affiliateUrl) fail("AFFILIATE_LINK_MISSING", "No canonical affiliate URL is stored for this product");
  const affiliateUrl = affiliateMode === "none" ? null : pkg.affiliateUrl;
  const publishCaption = assertFacebookPhotoPostCaptionLength(composeFacebookPhotoPostCaption({ caption: snapshot.caption, hashtags: snapshot.hashtags, commercialDisclosure: snapshot.commercialDisclosure, affiliateUrl: affiliateMode === "description" ? pkg.affiliateUrl : null }));
  const canonical = {
    tenantId: input.tenantId,
    userId: input.userId,
    runId: pkg.run.id,
    productId: pkg.product?.id ?? null,
    targetPageId: input.pageId,
    publicationFormat: "facebook_photo_post",
    selectedVariant: snapshot.variant,
    selectedVariants,
    imageStorageKey: image.storageKey,
    imageChecksum: inspected.checksum,
    photoAssets: images.map((item, index) => ({ variant: item.variant, storageKey: item.storageKey, checksum: inspectedImages[index].checksum, sizeBytes: inspectedImages[index].size, contentType: inspectedImages[index].contentType })),
    imageSizeBytes: inspected.size,
    imageContentType: inspected.contentType,
    caption: snapshot.caption,
    hashtags: snapshot.hashtags,
    affiliateUrl,
    affiliateMode,
    commercialDisclosure: snapshot.commercialDisclosure,
    scheduledAt: scheduledAt?.toISOString() ?? null,
    scheduleDispatchMode: scheduledAt ? "LOCAL_COMPLIANCE_GATE" : null,
  };
  const intentHash = hashJson(canonical);
  const source = "marketplace_auto_review_photo_post";
  const whereIntent = and(
    eq(socialPosts.tenantId, input.tenantId),
    eq(socialPosts.pageId, input.pageId),
    sql`${socialPosts.metadata}->>'source' = ${source}`,
    sql`${socialPosts.metadata}->>'intentHash' = ${intentHash}`,
  );
  let [existing] = await db.select().from(socialPosts).where(whereIntent).limit(1);
  let previousIntentJob: { id: string; status: string; startedAt: Date | null } | undefined;
  let previousIntentPostId: number | undefined;
  const previousPhotoIntents = await db.select().from(socialPosts).where(and(
    eq(socialPosts.tenantId, input.tenantId),
    eq(socialPosts.pageId, input.pageId),
    sql`${socialPosts.metadata}->>'source' = ${source}`,
    sql`${socialPosts.metadata}->>'autoReviewRunId' = ${pkg.run.id}`,
  )).orderBy(desc(socialPosts.createdAt)).limit(50);
  const previousPhotoAsset = previousPhotoIntents.find(candidate => {
    const candidateMetadata = record(candidate.metadata);
    const hasAssetIdentity = Boolean(text(candidateMetadata.imageChecksum) || text(candidateMetadata.imageStorageKey));
    return candidateMetadata.imageChecksum === inspected.checksum ||
      candidateMetadata.imageStorageKey === image.storageKey ||
      (!hasAssetIdentity && (!candidateMetadata.selectedPhotoVariant || candidateMetadata.selectedPhotoVariant === snapshot.variant));
  });
  if (previousPhotoAsset) {
    const previous = previousPhotoAsset;
    const previousMetadata = record(previous.metadata);
    const previousStatus = String(previousMetadata.photoPublicationStatus ?? "queued");
    if (hasMarketplaceAutoReviewPhotoPostExternalAttempt(previousMetadata)) {
      fail("PHOTO_POST_PREVIOUS_ATTEMPT_EXISTS", "A Photo Post for this Auto Review run may already have been sent. Check Facebook and its history before creating another post.", "CONFLICT");
    }
    let previousIntentIsRetryable = ["failed", "needs_connection"].includes(previousStatus);
    if (!previousIntentIsRetryable && ACTIVE_PHOTO_PUBLISH_STATES.has(previousStatus)) {
      [previousIntentJob] = await db.select({
        id: workerJobs.id,
        status: workerJobs.status,
        startedAt: workerJobs.startedAt,
      }).from(workerJobs).where(and(
        eq(workerJobs.tenantId, input.tenantId),
        eq(workerJobs.requestedByUserId, input.userId),
        eq(workerJobs.jobType, MARKETPLACE_AUTO_REVIEW_PHOTO_POST_JOB_TYPE),
        sql`${workerJobs.inputJson}->>'postId' = ${String(previous.id)}`,
      )).orderBy(desc(workerJobs.createdAt)).limit(1);
      const recoveredStatus = previousIntentJob ? resolveUnstartedPhotoPublicationStatus({
        publicationStatus: previousStatus,
        jobStatus: previousIntentJob.status,
        jobStartedAt: previousIntentJob.startedAt,
        hasExternalPhotoAttempt: false,
      }) : null;
      previousIntentIsRetryable = recoveredStatus === "failed";
    }
    if (!existing && previousIntentIsRetryable) {
      existing = previous;
      previousIntentPostId = previous.id;
    }
    else fail("PHOTO_POST_INTENT_ALREADY_EXISTS", "A Photo Post intent already exists for this Auto Review run. Check its status before changing the selected image or caption.", "CONFLICT");
  }
  const existingMetadata = record(existing?.metadata);
  const oldState = String(existingMetadata.photoPublicationStatus ?? "queued");
  const priorJobs = existing && previousIntentPostId === existing.id && previousIntentJob ? [previousIntentJob] : existing ? await db.select({
    id: workerJobs.id,
    status: workerJobs.status,
    startedAt: workerJobs.startedAt,
  }).from(workerJobs).where(and(
    eq(workerJobs.tenantId, input.tenantId),
    eq(workerJobs.requestedByUserId, input.userId),
    eq(workerJobs.jobType, MARKETPLACE_AUTO_REVIEW_PHOTO_POST_JOB_TYPE),
    sql`${workerJobs.inputJson}->>'postId' = ${String(existing.id)}`,
  )).orderBy(desc(workerJobs.createdAt)).limit(1) : [];
  const priorJob = priorJobs?.[0];
  const recoveredQueueStatus = priorJob ? resolveUnstartedPhotoPublicationStatus({
    publicationStatus: oldState,
    jobStatus: String(priorJob.status),
    jobStartedAt: priorJob.startedAt,
    hasExternalPhotoAttempt: hasMarketplaceAutoReviewPhotoPostExternalAttempt(existingMetadata),
  }) : null;
  const safeRetry = Boolean(existing && (
    (["failed", "needs_connection"].includes(oldState) && !existingMetadata.photoPublishRequestedAt) ||
    recoveredQueueStatus === "failed"
  ));
  const queueRepair = Boolean(existing && oldState === "queued" && !priorJob && !existingMetadata.publishingWorkerJobId);
  if (existing && !safeRetry && !queueRepair) return { postId: existing.id, status: recoveredQueueStatus ?? oldState, intentHash };
  if (scheduledAt && scheduledAt.getTime() < Date.now() + FACEBOOK_PAGE_POST_MIN_LEAD_MS) {
    fail("SCHEDULED_AT_TOO_SOON", "เวลาที่เลือกใกล้เวลาปัจจุบันเกินไป กรุณาเลือกเวลาใหม่ให้ห่างอย่างน้อย 35 นาที", "BAD_REQUEST");
  }
  const publishAttempt = safeRetry
    ? Math.min(10, Math.max(1, Number(existingMetadata.publishAttempt ?? 1) + 1))
    : Math.max(1, Number(existingMetadata.publishAttempt ?? 1));
  const newMetadata: JsonRecord = {
    source,
    autoReviewRunId: pkg.run.id,
    productId: pkg.product?.id ?? null,
    publicationFormat: "facebook_photo_post",
    intentHash,
    publishAttempt,
    snapshot: canonical,
    creativeAttribution: buildMarketplaceAutoReviewCreativeAttribution(pkg.runMetadata),
    selectedPhotoVariant: snapshot.variant,
    selectedPhotoVariants: selectedVariants,
    imageStorageKey: image.storageKey,
    imageChecksum: inspected.checksum,
    photoAssets: images.map((item, index) => ({ variant: item.variant, storageKey: item.storageKey, checksum: inspectedImages[index].checksum, sizeBytes: inspectedImages[index].size, contentType: inspectedImages[index].contentType })),
    imageSizeBytes: inspected.size,
    imageContentType: inspected.contentType,
    photoPublicationStatus: affiliateMode === "manual_native" ? "needs_user_action" : scheduledAt ? "scheduled" : "queued",
    ...(scheduledAt ? { scheduledAt: scheduledAt.toISOString() } : {}),
    ...(scheduledAt ? { scheduleDispatchMode: "LOCAL_COMPLIANCE_GATE" } : {}),
    affiliateLinkStatus: affiliateUrl ? (affiliateMode === "manual_native" ? "manual_handoff" : affiliateMode === "first_comment" ? "pending_first_comment" : "pending") : "none",
    commercialDisclosureStatus: snapshot.commercialDisclosure ? "included_in_caption" : "not_provided",
    attributionVerificationStatus: "unverified",
    reconciliation: { state: "not_started" },
    ...(affiliateMode === "manual_native" ? { manualHandoff: { state: "prepared", selectedPhotoVariant: snapshot.variant, imageUrl: image.imageUrl, imageUrls: images.map(item => item.imageUrl), affiliateUrl: pkg.affiliateUrl, instructions: "เปิดภาพและข้อความตัวอย่างใน Auto Review แล้วนำภาพทั้งหมดไปเผยแพร่รวมเป็นโพสต์เดียวใน Facebook Page พร้อม native product tag และ commercial partnership disclosure ของ Facebook" } } : {}),
  };
  let post: { id: number } | undefined;
  if (existing) {
    [post] = await db.update(socialPosts).set({ status: scheduledAt ? "scheduled" : "draft", scheduledAt, contentText: publishCaption, contentLink: affiliateMode === "description" ? pkg.affiliateUrl : null, errorMessage: null, metadata: newMetadata, updatedAt: new Date() }).where(eq(socialPosts.id, existing.id)).returning({ id: socialPosts.id });
  } else {
    try {
      [post] = await db.insert(socialPosts).values({ tenantId: input.tenantId, pageId: input.pageId, status: scheduledAt ? "scheduled" : "draft", scheduledAt, contentText: publishCaption, contentLink: affiliateMode === "description" ? pkg.affiliateUrl : null, mediaRefs: null, createdByUserId: input.userId, metadata: newMetadata }).returning({ id: socialPosts.id });
    } catch (error) {
      if ((error as { code?: unknown })?.code !== "23505") throw error;
      const [concurrent] = await db.select({ id: socialPosts.id, metadata: socialPosts.metadata }).from(socialPosts).where(whereIntent).limit(1);
      if (!concurrent) throw error;
      return { postId: concurrent.id, status: record(concurrent.metadata).photoPublicationStatus ?? "queued", intentHash };
    }
  }
  if (!post) fail("SOCIAL_POST_CREATE_FAILED", "Could not create Photo Post intent", "INTERNAL_SERVER_ERROR");
  if (affiliateMode === "manual_native") return { postId: post.id, status: "needs_user_action" as const, intentHash, manualHandoff: true };

  try {
    const jobKeys = buildMarketplaceAutoReviewPublishJobKeys({ format: "photo", intentHash, attempt: publishAttempt, purpose: "publish" });
    const job = await createControlPlaneJob({
      context: { tenantId: input.tenantId, actorType: "user", actorId: input.userId, authorizationScope: "marketplace-auto-review:facebook-photo-publish", correlationId: `marketplace-photo:${pkg.run.id}`, idempotencyKey: jobKeys.idempotencyKey },
      definition: {
        contractVersion: PHOTO_POST_CONTRACT_VERSION,
        jobType: MARKETPLACE_AUTO_REVIEW_PHOTO_POST_JOB_TYPE,
        executionClass: "long",
        input: { postId: post.id, runId: pkg.run.id, intentHash },
        ...(scheduledAt ? { scheduledAt: scheduledAt.toISOString() } : {}),
        idempotencyKey: jobKeys.idempotencyKey,
        activeDedupeKey: jobKeys.activeDedupeKey,
        retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, jitter: "bounded", deadlineMs: 15 * 60_000, allowedErrorClasses: [] },
        timeoutPolicy: { softTimeoutMs: 5 * 60_000, hardTimeoutMs: 10 * 60_000 },
        requiredCapabilities: { runtime: "node_job_worker", provider: "meta", format: "facebook_photo_post" },
      },
      createOptions: { runtimeType: "node_job_worker", admissionMode: "durable_queue" },
    });
    const latest = record((await db.select({ metadata: socialPosts.metadata }).from(socialPosts).where(eq(socialPosts.id, post.id)).limit(1))[0]?.metadata);
    await db.update(socialPosts).set({ metadata: { ...latest, publishingWorkerJobId: job.jobId }, updatedAt: new Date() }).where(eq(socialPosts.id, post.id));
    return { postId: post.id, jobId: job.jobId, status: scheduledAt ? "scheduled" as const : "queued" as const, intentHash };
  } catch (error) {
    await db.update(socialPosts).set({ status: "failed", errorMessage: "Photo publishing job could not be queued. No Facebook photo request was made.", metadata: { ...newMetadata, photoPublicationStatus: "failed", failureCode: "JOB_ADMISSION_FAILED" }, updatedAt: new Date() }).where(eq(socialPosts.id, post.id));
    throw error;
  }
}

function safeFacebookPhotoLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ["facebook.com", "www.facebook.com", "m.facebook.com"].includes(url.hostname) ? url.toString() : null;
  } catch { return null; }
}

export async function reconcileMarketplaceAutoReviewPhotoPost(input: { tenantId: string; userId: number; postId: number }) {
  const db = await resolveDb();
  const [row] = await db.select({ post: socialPosts, page: socialPages, connection: socialProviderConnections }).from(socialPosts)
    .innerJoin(socialPages, eq(socialPosts.pageId, socialPages.id))
    .innerJoin(socialProviderConnections, eq(socialPages.connectionId, socialProviderConnections.id))
    .where(and(eq(socialPosts.id, input.postId), eq(socialPosts.tenantId, input.tenantId), eq(socialPosts.createdByUserId, input.userId), eq(socialPages.tenantId, input.tenantId), eq(socialProviderConnections.tenantId, input.tenantId), eq(socialProviderConnections.userId, input.userId))).limit(1);
  if (!row) fail("PHOTO_POST_NOT_FOUND", "The Photo Post is unavailable", "NOT_FOUND");
  const metadata = record(row.post.metadata);
  if (metadata.source !== "marketplace_auto_review_photo_post") fail("PHOTO_POST_SCOPE_MISMATCH", "This post is not an Auto Review Photo Post");
  const photoId = text(metadata.externalPhotoId);
  if (!photoId) return { postId: row.post.id, status: metadata.photoPublicationStatus ?? "needs_user_action", message: "No Facebook photo ID was saved. Check the Page manually before creating another post." };
  if (!row.page.encryptedPageAccessToken || row.page.status !== "active" || !row.page.selectedForPublishing) fail("FACEBOOK_PAGE_NOT_READY", "Reconnect and enable this Facebook Page");
  const accessToken = decrypt(row.page.encryptedPageAccessToken);
  const result = await readFacebookPagePhoto({ pageId: row.page.providerPageId, photoId, accessToken });
  const providerPostId = text(result.page_story_id);
  const permalink = safeFacebookPhotoLink(result.link);
  if (!providerPostId) return { postId: row.post.id, status: "reconciling", externalPhotoId: photoId, permalink };
  const nextMetadata = { ...metadata, externalPostId: providerPostId, permalink, photoPublicationStatus: "published", reconciliation: { state: "published", checkedAt: new Date().toISOString() } };
  await db.update(socialPosts).set({ status: "published", providerPostId: providerPostId, publishedAt: row.post.publishedAt ?? new Date(), errorMessage: null, metadata: nextMetadata, updatedAt: new Date() }).where(eq(socialPosts.id, row.post.id));
  await queueAndPublishPhotoAffiliateComment({
    db,
    postId: row.post.id,
    tenantId: input.tenantId,
    userId: input.userId,
    metadata: nextMetadata,
    affiliateUrl: text(record(metadata.snapshot).affiliateUrl),
    page: row.page,
    connection: row.connection,
  });
  return { postId: row.post.id, status: "published", providerPostId, permalink };
}

export async function confirmMarketplaceAutoReviewPhotoPostAbsent(input: { tenantId: string; userId: number; postId: number }) {
  const db = await resolveDb();
  const [post] = await db.select().from(socialPosts).where(and(
    eq(socialPosts.id, input.postId),
    eq(socialPosts.tenantId, input.tenantId),
    eq(socialPosts.createdByUserId, input.userId),
  )).limit(1);
  if (!post) fail("PHOTO_POST_NOT_FOUND", "The Photo Post is unavailable", "NOT_FOUND");
  const metadata = record(post.metadata);
  if (
    metadata.source !== "marketplace_auto_review_photo_post" ||
    metadata.photoPublicationStatus !== "needs_user_action" ||
    metadata.failureCode !== "PHOTO_PUBLISH_OUTCOME_UNCERTAIN" ||
    text(metadata.externalPhotoId) || text(post.providerPostId)
  ) {
    fail("PHOTO_POST_NOT_ELIGIBLE_FOR_RETRY", "Only an unconfirmed Photo Post with no Facebook ID can be cleared after checking the Page", "CONFLICT");
  }
  const nextMetadata = {
    ...metadata,
    photoPublishRequestedAt: null,
    photoPublicationStatus: "failed",
    failureCode: "FACEBOOK_POST_ABSENCE_CONFIRMED",
    reconciliation: { state: "not_published_user_confirmed", checkedAt: new Date().toISOString() },
  };
  await db.update(socialPosts).set({
    status: "failed",
    errorMessage: "ตรวจสอบ Facebook แล้วไม่พบโพสต์ สามารถส่งใหม่ได้",
    metadata: nextMetadata,
    updatedAt: new Date(),
  }).where(eq(socialPosts.id, input.postId));
  return { postId: input.postId, status: "failed" as const };
}

export async function executeMarketplaceAutoReviewPhotoPostPublish(input: {
  tenantId: string; userId: number; postId: number; runId: string; intentHash: string;
  reportProgress?: (input: Record<string, unknown>) => Promise<void> | void;
}) {
  const db = await resolveDb();
  const [row] = await db.select({ post: socialPosts, page: socialPages, connection: socialProviderConnections }).from(socialPosts)
    .innerJoin(socialPages, eq(socialPosts.pageId, socialPages.id))
    .innerJoin(socialProviderConnections, eq(socialPages.connectionId, socialProviderConnections.id))
    .where(and(eq(socialPosts.id, input.postId), eq(socialPosts.tenantId, input.tenantId), eq(socialPosts.createdByUserId, input.userId), eq(socialPages.tenantId, input.tenantId), eq(socialProviderConnections.tenantId, input.tenantId), eq(socialProviderConnections.userId, input.userId))).limit(1);
  if (!row) fail("PHOTO_POST_NOT_FOUND", "The Photo Post is unavailable", "NOT_FOUND");
  const metadata = record(row.post.metadata);
  const snapshot = record(metadata.snapshot);
  if (metadata.source !== "marketplace_auto_review_photo_post" || metadata.autoReviewRunId !== input.runId || metadata.intentHash !== input.intentHash) fail("PUBLISH_INTENT_SCOPE_MISMATCH", "Publishing intent binding does not match the job");
  if (metadata.photoPublicationStatus === "published") {
    await queueAndPublishPhotoAffiliateComment({
      db,
      postId: input.postId,
      tenantId: input.tenantId,
      userId: input.userId,
      metadata,
      affiliateUrl: text(record(snapshot).affiliateUrl),
      page: row.page,
      connection: row.connection,
    });
    return { status: "published", providerPostId: row.post.providerPostId };
  }
  const patchMetadata = async (patch: JsonRecord, status?: PhotoPublishState) => {
    const next = { ...metadata, ...patch, ...(status ? { photoPublicationStatus: status } : {}) };
    Object.assign(metadata, next);
    await db.update(socialPosts).set({ metadata: next, updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
  };
  if (metadata.scheduleDispatchMode === "LOCAL_COMPLIANCE_GATE" && typeof metadata.scheduledAt === "string" && Date.parse(metadata.scheduledAt) > Date.now()) {
    await patchMetadata({ failureCode: "SCHEDULED_PUBLISH_NOT_DUE" }, "failed");
    await db.update(socialPosts).set({ status: "failed", errorMessage: "Scheduled publishing is waiting for its due time. No Facebook request was made.", updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
    return { status: "failed" };
  }
  const scopes = Array.isArray(row.connection.grantedScopes) ? row.connection.grantedScopes : [];
  const connectionMetadata = record(row.connection.metadata);
  const pageMetadata = record(row.page.metadata);
  if (connectionMetadata.permissionVerificationStatus !== "verified" || !scopes.includes("pages_manage_posts") || !scopes.includes("pages_read_engagement") || !scopes.includes("pages_show_list") || pageMetadata.canCreateContent !== true) {
    await patchMetadata({ failureCode: "META_PERMISSION_OR_PAGE_TASK_MISSING" }, "needs_connection");
    return { status: "needs_connection" };
  }
  if (row.page.status !== "active" || !row.page.selectedForPublishing || !row.page.encryptedPageAccessToken || (row.page.tokenExpiresAt && row.page.tokenExpiresAt.getTime() <= Date.now())) {
    await patchMetadata({ failureCode: "FACEBOOK_PAGE_NOT_READY" }, "needs_connection");
    return { status: "needs_connection" };
  }
  const accessToken = decrypt(row.page.encryptedPageAccessToken);
  if (!accessToken || row.connection.provider !== "meta" || !/^\d+$/.test(row.page.providerPageId)) {
    await patchMetadata({ failureCode: "FACEBOOK_PAGE_CREDENTIALS_INVALID" }, "needs_connection");
    return { status: "needs_connection" };
  }
  await input.reportProgress?.({ progress: 10, stage: "preflight" });
  let inspectedPhotos: Awaited<ReturnType<typeof readAndInspectPhoto>>[] = [];
  try {
    const [run] = await db.select().from(marketplaceAutoReviewRuns).where(and(eq(marketplaceAutoReviewRuns.id, input.runId), eq(marketplaceAutoReviewRuns.tenantId, input.tenantId), eq(marketplaceAutoReviewRuns.userId, input.userId))).limit(1);
    if (!run) fail("AUTO_REVIEW_RUN_NOT_FOUND", "The Auto Review run is unavailable", "NOT_FOUND");
    const variants = Array.isArray(snapshot.selectedVariants) ? snapshot.selectedVariants : [snapshot.selectedVariant];
    const assets = Array.isArray(metadata.photoAssets) ? metadata.photoAssets : [];
    for (let index = 0; index < variants.length; index += 1) {
      const image = resolveMarketplaceAutoReviewPhotoVariant(run.metadataJson, { tenantId: input.tenantId, runId: input.runId, variant: variants[index] as MarketplaceAutoReviewPhotoVariant });
      const savedAsset = record(assets[index]);
      const expectedStorageKey = text(savedAsset.storageKey) ?? (index === 0 ? metadata.imageStorageKey : null);
      if (image.storageKey !== expectedStorageKey) fail("PHOTO_VARIANT_CHANGED", "A selected Auto Review image changed after the publish intent was created");
      const inspected = await readAndInspectPhoto(image.storageKey);
      const expectedChecksum = text(savedAsset.checksum) ?? (index === 0 ? metadata.imageChecksum : null);
      const expectedSize = Number(savedAsset.sizeBytes ?? metadata.imageSizeBytes);
      if (inspected.checksum !== expectedChecksum || inspected.size !== expectedSize) fail("PHOTO_ARTIFACT_CHANGED", "A selected image changed after the publish intent was created");
      inspectedPhotos.push(inspected);
    }
  } catch (error) {
    await patchMetadata({ failureCode: error instanceof TRPCError ? error.message.slice(0, 120) : "PHOTO_PREFLIGHT_FAILED", reconciliation: { state: "not_started", checkedAt: new Date().toISOString() } }, "failed");
    await db.update(socialPosts).set({ status: "failed", errorMessage: "The selected Auto Review image failed preflight. Auto Review was not changed.", updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
    return { status: "failed" };
  }
  const inspected = inspectedPhotos[0];
  await input.reportProgress?.({ progress: 25, stage: "token_check" });
  const caption = composeFacebookPhotoPostCaption({ caption: String(snapshot.caption ?? ""), hashtags: Array.isArray(snapshot.hashtags) ? snapshot.hashtags.map(String) : [], commercialDisclosure: String(snapshot.commercialDisclosure ?? ""), affiliateUrl: snapshot.affiliateMode === "description" && typeof snapshot.affiliateUrl === "string" ? snapshot.affiliateUrl : null });
  if (caption.length > MAX_PHOTO_CAPTION_LENGTH) {
    await patchMetadata({ failureCode: "PHOTO_CAPTION_TOO_LONG", reconciliation: { state: "not_started", checkedAt: new Date().toISOString() } }, "failed");
    await db.update(socialPosts).set({ status: "failed", errorMessage: "The final Photo Post caption exceeds Meta's character limit. Shorten it and submit again.", updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
    return { status: "failed" };
  }
  await patchMetadata({ photoPublishRequestedAt: new Date().toISOString(), mediaPreflight: { status: "passed", contentType: inspected.contentType, sizeBytes: inspected.size, checksum: inspected.checksum, width: inspected.width, height: inspected.height }, reconciliation: { state: "publish_requested", checkedAt: new Date().toISOString() } }, "publish_requested");
  try {
    const receipt = inspectedPhotos.length > 1
      ? await publishFacebookPagePhotoCarousel({
          pageId: row.page.providerPageId,
          accessToken,
          caption,
          photos: inspectedPhotos.map((photo, index) => ({
            filename: `${input.runId}-${String(snapshot.selectedVariants?.[index] ?? snapshot.selectedVariant)}.png`,
            contentType: photo.contentType,
            body: photo.bytes,
          })),
        })
      : await publishFacebookPagePhoto({ pageId: row.page.providerPageId, accessToken, caption, filename: `${input.runId}-${snapshot.selectedVariant}.png`, contentType: inspected.contentType, fileSize: inspected.size, body: inspected.bytes });
    if (inspectedPhotos.length > 1) {
      const pageStoryId = text(receipt.id);
      if (!pageStoryId) {
        await patchMetadata({ reconciliation: { state: "uncertain", reason: "meta_carousel_post_id_missing", checkedAt: new Date().toISOString() } }, "needs_user_action");
        await db.update(socialPosts).set({ status: "draft", errorMessage: "Facebook may have received this photo set. Check the Page before sending again.", updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
        return { status: "needs_user_action" };
      }
      const permalink = safeFacebookPhotoLink(receipt.permalink_url);
      await patchMetadata({ externalPostId: pageStoryId, providerReceipt: { id: pageStoryId, photoIds: receipt.photo_ids }, permalink, publishedAt: new Date().toISOString(), reconciliation: { state: "published", checkedAt: new Date().toISOString() }, affiliateLinkStatus: snapshot.affiliateMode === "description" ? "included_unverified" : snapshot.affiliateMode === "none" ? "none" : "manual_handoff" }, "published");
      await db.update(socialPosts).set({ status: "published", providerPostId: pageStoryId, publishedAt: new Date(), errorMessage: null, updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
      await queueAndPublishPhotoAffiliateComment({ db, postId: input.postId, tenantId: input.tenantId, userId: input.userId, metadata, affiliateUrl: text(snapshot.affiliateUrl), page: row.page, connection: row.connection });
      return { status: "published", providerPostId: pageStoryId, permalink };
    }
    const photoId = text(receipt.id);
    if (!photoId) {
      await patchMetadata({ reconciliation: { state: "uncertain", reason: "meta_photo_id_missing", checkedAt: new Date().toISOString() } }, "needs_user_action");
      await db.update(socialPosts).set({ status: "draft", errorMessage: "Facebook may have received this photo. Check the Page before sending again.", updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
      return { status: "needs_user_action" };
    }
    await patchMetadata({ externalPhotoId: photoId, externalPostId: text(receipt.post_id), providerReceipt: { id: photoId, postId: text(receipt.post_id) }, permalink: safeFacebookPhotoLink(receipt.permalink_url), reconciliation: { state: "photo_id_saved", checkedAt: new Date().toISOString() } }, "reconciling");
    const status = await readFacebookPagePhoto({ pageId: row.page.providerPageId, photoId, accessToken }).catch(() => null);
    const pageStoryId = text(record(status).page_story_id) ?? text(receipt.post_id);
    const permalink = safeFacebookPhotoLink(record(status).link) ?? safeFacebookPhotoLink(receipt.permalink_url);
    if (!pageStoryId) {
      await patchMetadata({ externalStatus: status, reconciliation: { state: "awaiting_page_story_id", checkedAt: new Date().toISOString() }, permalink }, "reconciling");
      return { status: "reconciling", externalPhotoId: photoId };
    }
    await patchMetadata({ externalStatus: status, externalPostId: pageStoryId, permalink, publishedAt: new Date().toISOString(), reconciliation: { state: "published", checkedAt: new Date().toISOString() }, affiliateLinkStatus: snapshot.affiliateMode === "description" ? "included_unverified" : snapshot.affiliateMode === "none" ? "none" : "manual_handoff" }, "published");
    await db.update(socialPosts).set({ status: "published", providerPostId: pageStoryId, publishedAt: new Date(), errorMessage: null, updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
    await queueAndPublishPhotoAffiliateComment({
      db,
      postId: input.postId,
      tenantId: input.tenantId,
      userId: input.userId,
      metadata,
      affiliateUrl: text(snapshot.affiliateUrl),
      page: row.page,
      connection: row.connection,
    });
    return { status: "published", providerPostId: pageStoryId, permalink };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const connectionIssue = ["META_TOKEN_INVALID", "META_PERMISSION_MISSING"].includes(message);
    if (message === "PHOTO_UPLOAD_REJECTED") {
      await patchMetadata({ photoPublishRequestedAt: null, failureCode: message, reconciliation: { state: "not_published", reason: "internal_upload_rejected", checkedAt: new Date().toISOString() } }, "failed");
      await db.update(socialPosts).set({ status: "failed", errorMessage: "ระบบปฏิเสธไฟล์ภาพก่อนส่งคำขอไป Facebook สามารถลองเผยแพร่ใหม่ได้", updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
      return { status: "failed" };
    }
    await patchMetadata({ failureCode: connectionIssue ? message : "PHOTO_PUBLISH_OUTCOME_UNCERTAIN", reconciliation: { state: connectionIssue ? "connection_required" : "check_page_before_retry", checkedAt: new Date().toISOString() } }, connectionIssue ? "needs_connection" : "needs_user_action");
    await db.update(socialPosts).set({ status: "draft", errorMessage: connectionIssue ? "Reconnect the Facebook Page or restore its publishing permission." : "Facebook may have received this photo. Check the Page before sending again to prevent duplicates.", updatedAt: new Date() }).where(eq(socialPosts.id, input.postId));
    return { status: connectionIssue ? "needs_connection" : "needs_user_action" };
  }
}
