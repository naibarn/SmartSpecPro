/**
 * Marketplace Auto Review — read-only extension-facing service.
 *
 * Backs the Chrome extension side panel's "Auto Review" tab. Mirrors the
 * Drama Series extension read pattern in `verticalDramaExtensionReadService.ts`
 * and `server/routes/marketplaceCapture.ts`: every query is scoped to the
 * caller's `(tenantId, userId)`, ownership is verified before returning any
 * row, and an unowned id resolves to a 404 (never a 403, to avoid disclosing
 * existence of another tenant's/user's data).
 *
 * This service is READ-ONLY — it never inserts, updates, or deletes rows.
 */

import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { getDb, type DrizzleDB } from "../db";
import {
  marketplaceAutoReviewRuns,
  marketplaceCaptureAssets,
  marketplaceProductImages,
  marketplaceProducts,
} from "../../drizzle/schema";
import { getStagedAutoReviewCheckpointState } from "./marketplaceAutoReviewStagedCheckpointRouterService";
import { marketplaceMediaUrl } from "./marketplaceMediaUrl";
import { marketplaceOwnerTenantScope } from "./marketplaceTenantScope";
import { listMarketplaceProductVideos } from "./marketplaceProductVideoService";

interface ExtensionAuth {
  userId: number;
  tenantId?: string;
}

function tenantAccessClause(auth: ExtensionAuth) {
  const tenantId = auth.tenantId?.trim();
  // Extension auth is tenant-bound. Returning a false predicate here keeps
  // this service fail-closed even if a caller bypasses the route guard.
  if (!tenantId) return sql`false`;
  return or(
    eq(marketplaceAutoReviewRuns.tenantId, tenantId),
    isNull(marketplaceAutoReviewRuns.tenantId),
  );
}

function toStringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Resolve a scoped set of productIds -> { productName, thumbnailUrl }, in a small fixed number of queries. */
async function loadProductSummaries(
  db: DrizzleDB,
  auth: ExtensionAuth,
  productIds: string[],
): Promise<Map<string, { productName: string; thumbnailUrl: string | null }>> {
  const map = new Map<string, { productName: string; thumbnailUrl: string | null }>();
  const uniqueProductIds = Array.from(new Set(productIds));
  if (uniqueProductIds.length === 0) return map;

  const productRows = await db
    .select({
      id: marketplaceProducts.id,
      productName: marketplaceProducts.productName,
      coverImageAssetId: marketplaceProducts.coverImageAssetId,
    })
    .from(marketplaceProducts)
    .where(and(
      inArray(marketplaceProducts.id, uniqueProductIds),
      eq(marketplaceProducts.userId, auth.userId),
      marketplaceOwnerTenantScope(marketplaceProducts.tenantId, auth.tenantId),
    ));

  const coverAssetIds = productRows
    .map((row) => row.coverImageAssetId)
    .filter((id): id is string => Boolean(id));
  const coverUrlByAssetId = new Map<string, string | null>();
  if (coverAssetIds.length > 0) {
    const assetRows = await db
      .select({ id: marketplaceCaptureAssets.id, url: marketplaceCaptureAssets.url, storageKey: marketplaceCaptureAssets.storageKey })
      .from(marketplaceCaptureAssets)
      .where(and(
        inArray(marketplaceCaptureAssets.id, coverAssetIds),
        eq(marketplaceCaptureAssets.userId, auth.userId),
        marketplaceOwnerTenantScope(marketplaceCaptureAssets.tenantId, auth.tenantId),
      ));
    for (const row of assetRows) coverUrlByAssetId.set(row.id, marketplaceMediaUrl(row.storageKey, row.url));
  }

  const productIdsMissingCover = productRows
    .filter((row) => !row.coverImageAssetId || !coverUrlByAssetId.get(row.coverImageAssetId))
    .map((row) => row.id);
  const fallbackUrlByProductId = new Map<string, string | null>();
  if (productIdsMissingCover.length > 0) {
    const imageRows = await db
      .select({
        productId: marketplaceProductImages.productId,
        url: marketplaceProductImages.url,
        storageKey: marketplaceProductImages.storageKey,
        captureAssetId: marketplaceProductImages.captureAssetId,
      })
      .from(marketplaceProductImages)
      .where(inArray(marketplaceProductImages.productId, productIdsMissingCover))
      .orderBy(asc(marketplaceProductImages.productId), asc(marketplaceProductImages.sortOrder));
    const imageAssetIds = Array.from(new Set(imageRows.map((row) => row.captureAssetId).filter(Boolean))) as string[];
    const imageAssets = imageAssetIds.length > 0
      ? await db.select({
        id: marketplaceCaptureAssets.id,
        storageKey: marketplaceCaptureAssets.storageKey,
        url: marketplaceCaptureAssets.url,
      }).from(marketplaceCaptureAssets).where(and(
        inArray(marketplaceCaptureAssets.id, imageAssetIds),
        eq(marketplaceCaptureAssets.userId, auth.userId),
        marketplaceOwnerTenantScope(marketplaceCaptureAssets.tenantId, auth.tenantId),
      ))
      : [];
    const imageAssetById = new Map(imageAssets.map((asset) => [asset.id, asset]));
    for (const row of imageRows) {
      const asset = row.captureAssetId ? imageAssetById.get(row.captureAssetId) : undefined;
      if (!fallbackUrlByProductId.has(row.productId)) {
        fallbackUrlByProductId.set(row.productId, marketplaceMediaUrl(asset?.storageKey ?? row.storageKey, row.url || asset?.url));
      }
    }
  }

  for (const row of productRows) {
    const coverUrl = row.coverImageAssetId ? coverUrlByAssetId.get(row.coverImageAssetId) ?? null : null;
    const thumbnailUrl = coverUrl ?? fallbackUrlByProductId.get(row.id) ?? null;
    map.set(row.id, { productName: row.productName, thumbnailUrl });
  }
  return map;
}

function countShotMediaProgress(metadataJson: unknown): {
  generatedImageCount: number | null;
  uploadedVideoCount: number | null;
  shotsTotal: number | null;
} {
  const stagedStoryboard = record(record(metadataJson).stagedSequentialStoryboard);
  if (!Array.isArray(stagedStoryboard.shots)) {
    return {
      generatedImageCount: null,
      uploadedVideoCount: null,
      shotsTotal: null,
    };
  }
  const shots = stagedStoryboard.shots;
  return {
    generatedImageCount: shots.filter((shot) => {
      const item = record(shot);
      return [item.imageArtifactHash, item.imageArtifactUrl].some(
        (value) => typeof value === "string" && Boolean(value.trim()),
      );
    }).length,
    uploadedVideoCount: shots.filter((shot) => {
      const item = record(shot);
      return [item.videoArtifactHash, item.videoArtifactUrl].some(
        (value) => typeof value === "string" && Boolean(value.trim()),
      );
    }).length,
    shotsTotal: shots.length,
  };
}

function productlessProjectStorySummary(metadataJson: unknown): string | null {
  const metadata = record(metadataJson);
  const stagedPipeline = record(metadata.stagedPipeline);
  const stagedStoryboard = record(metadata.stagedSequentialStoryboard);
  const legacyStoryboard = record(metadata.sequentialStoryboard);
  const stagedShots = Array.isArray(stagedStoryboard.shots) ? stagedStoryboard.shots : [];
  const legacyShots = Array.isArray(legacyStoryboard.shots) ? legacyStoryboard.shots : [];
  const firstStagedShot = record(stagedShots[0]);
  const firstLegacyShot = record(legacyShots[0]);

  const candidates = [
    record(stagedPipeline.plan).storySummary,
    record(metadata.concept).storySummary,
    legacyStoryboard.storySummary,
    firstStagedShot.storySummary,
    firstStagedShot.title,
    firstLegacyShot.storySummary,
    firstLegacyShot.title,
  ];
  return candidates.find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim() ?? null;
}

function productlessProjectFirstShotImageUrl(metadataJson: unknown): string | null {
  const metadata = record(metadataJson);
  const stagedStoryboard = record(metadata.stagedSequentialStoryboard);
  const legacyStoryboard = record(metadata.sequentialStoryboard);
  const stagedShots = Array.isArray(stagedStoryboard.shots) ? stagedStoryboard.shots : [];
  const legacyShots = Array.isArray(legacyStoryboard.shots) ? legacyStoryboard.shots : [];
  const firstStagedImageUrl = toStringOrNull(record(stagedShots[0]).imageArtifactUrl)?.trim();
  const firstLegacyImageUrl = toStringOrNull(record(legacyShots[0]).imageArtifactUrl)?.trim();
  return firstStagedImageUrl || firstLegacyImageUrl || null;
}

/* -------------------------------------------------------------------------- */
/* 1. List auto review projects                                              */
/* -------------------------------------------------------------------------- */

export interface AutoReviewProjectSummary {
  id: string;
  productId: string;
  productName: string;
  hasProduct: boolean;
  storySummary: string | null;
  thumbnailUrl: string | null;
  status: string;
  generatedImageCount: number | null;
  uploadedVideoCount: number | null;
  shotsTotal: number | null;
  updatedAt: Date;
  createdAt: Date;
}

export async function listMarketplaceAutoReviewProjectsForExtension(
  auth: ExtensionAuth,
  input: {
    query?: string;
    limit?: number;
    seriesId?: string;
    pendingOnly?: boolean;
  },
): Promise<{ projects: AutoReviewProjectSummary[] }> {
  const db = getDb();
  const limit = Math.min(Math.max(Number(input.limit ?? 30) || 30, 1), 50);

  const runRows = await db
    .select({
      id: marketplaceAutoReviewRuns.id,
      productId: marketplaceAutoReviewRuns.productId,
      status: marketplaceAutoReviewRuns.status,
      metadataJson: marketplaceAutoReviewRuns.metadataJson,
      updatedAt: marketplaceAutoReviewRuns.updatedAt,
      createdAt: marketplaceAutoReviewRuns.createdAt,
    })
    .from(marketplaceAutoReviewRuns)
    .where(and(
      eq(marketplaceAutoReviewRuns.userId, auth.userId),
      tenantAccessClause(auth),
    ))
    .orderBy(desc(marketplaceAutoReviewRuns.updatedAt));

  const requestedSeriesId = String(input.seriesId ?? "").trim();
  const seriesRunRows = requestedSeriesId
    ? runRows.filter((row) => {
        const references = record(row.metadataJson).customReferenceManifest;
        return Array.isArray(references) && references.some((reference) => {
          const item = record(reference);
          return item.role === "character" && String(item.vdSeriesId ?? "").trim() === requestedSeriesId;
        });
      })
    : runRows;

  const matchingRunRows = input.pendingOnly
    ? seriesRunRows.filter((row) => {
        const progress = countShotMediaProgress(row.metadataJson);
        return (
          progress.generatedImageCount !== null &&
          progress.uploadedVideoCount !== null &&
          progress.shotsTotal !== null &&
          progress.shotsTotal > 0 &&
          progress.generatedImageCount >= progress.shotsTotal &&
          progress.uploadedVideoCount < progress.shotsTotal
        );
      })
    : seriesRunRows;

  const productSummaryById = await loadProductSummaries(
    db,
    auth,
    matchingRunRows
      .map((row) => row.productId)
      .filter((productId): productId is string => Boolean(productId)),
  );

  const query = String(input.query ?? "").trim().toLowerCase();
  const projects = matchingRunRows
    .map((row): AutoReviewProjectSummary => {
      const hasProduct = Boolean(row.productId);
      const product = row.productId
        ? productSummaryById.get(row.productId)
        : undefined;
      const { generatedImageCount, uploadedVideoCount, shotsTotal } = countShotMediaProgress(row.metadataJson);
      const storySummary = hasProduct ? null : productlessProjectStorySummary(row.metadataJson);
      return {
        id: row.id,
        productId: row.productId ?? "N/A",
        productName: product?.productName ?? (row.productId ? "" : "ไม่มีสินค้า"),
        hasProduct,
        storySummary,
        thumbnailUrl: product?.thumbnailUrl ?? (hasProduct ? null : productlessProjectFirstShotImageUrl(row.metadataJson)),
        status: row.status,
        generatedImageCount,
        uploadedVideoCount,
        shotsTotal,
        updatedAt: row.updatedAt,
        createdAt: row.createdAt,
      };
    })
    .filter((project) => !query || [
      project.productName,
      project.storySummary,
      project.id,
      project.status,
    ].join(" ").toLowerCase().includes(query))
    .slice(0, limit);

  return { projects };
}

/* -------------------------------------------------------------------------- */
/* 2. Single project shot detail                                             */
/* -------------------------------------------------------------------------- */

export interface AutoReviewShot {
  shotId: number;
  title: string | null;
  storySummary: string | null;
  dialogue: string | null;
  imagePrompt: string | null;
  videoPrompt: string | null;
  imageArtifactUrl: string | null;
  videoArtifactUrl: string | null;
  productPreviewVideo: {
    id: string;
    fileName: string;
    durationMs: number;
    url: string;
  } | null;
  state: string;
  castInShot?: string[] | null;
  characterReferenceIndices?: number[];
  productReferenceUrls?: string[];
}

export interface AutoReviewProjectDetail {
  id: string;
  productId: string;
  productName: string;
  productImageUrl: string | null;
  productVideos: Array<{
    id: string;
    fileName: string;
    durationMs: number;
    sizeBytes: number;
    createdAt: Date;
    url: string;
  }>;
  referenceImages: Array<{
    index: number;
    url: string;
    role: string;
    label: string | null;
    active: boolean;
    characterName?: string;
    characterRole?: string;
    vdCharacterId?: string;
  }>;
  status: string;
  updatedAt: Date;
  shots: AutoReviewShot[];
}

export async function getMarketplaceAutoReviewProjectForExtension(
  auth: ExtensionAuth,
  runId: string,
): Promise<{ project: AutoReviewProjectDetail }> {
  const db = getDb();

  const [run] = await db
    .select({
      id: marketplaceAutoReviewRuns.id,
      productId: marketplaceAutoReviewRuns.productId,
      status: marketplaceAutoReviewRuns.status,
      updatedAt: marketplaceAutoReviewRuns.updatedAt,
      metadataJson: marketplaceAutoReviewRuns.metadataJson,
    })
    .from(marketplaceAutoReviewRuns)
    .where(and(
      eq(marketplaceAutoReviewRuns.id, runId),
      eq(marketplaceAutoReviewRuns.userId, auth.userId),
      tenantAccessClause(auth),
    ))
    .limit(1);
  if (!run) {
    throw Object.assign(new Error("Auto review project not found"), { status: 404, code: "not_found" });
  }

  const product = run.productId
    ? (await loadProductSummaries(db, auth, [run.productId])).get(run.productId)
    : undefined;
  const productVideos = product && run.productId
    ? (await listMarketplaceProductVideos(run.productId, auth)).filter(
      (video): video is typeof video & { url: string } => typeof video.url === "string" && video.url.length > 0,
    )
    : [];
  const productVideoById = new Map(productVideos.map((video) => [video.id, video]));

  const checkpointState = await getStagedAutoReviewCheckpointState(runId, {
    userId: auth.userId,
    tenantId: auth.tenantId,
  });
  if (checkpointState.metadataInitializationPending === true) {
    throw Object.assign(new Error("Auto review plan is still initializing"), {
      status: 409,
      code: "initialization_pending",
    });
  }
  const referenceImages = checkpointState.referenceManifest
    .filter((entry) => entry.role === "product" || entry.role === "character")
    .map((entry) => ({
      index: Number(entry.index),
      url: entry.url,
      role: entry.role,
      label: typeof entry.label === "string" ? entry.label : null,
      active: entry.active,
      ...(typeof entry.characterName === "string" ? { characterName: entry.characterName } : {}),
      ...(typeof entry.characterRole === "string" ? { characterRole: entry.characterRole } : {}),
      ...(typeof entry.vdCharacterId === "string" ? { vdCharacterId: entry.vdCharacterId } : {}),
    }));
  const runMetadata = record(run.metadataJson);
  const stagedPipeline = record(runMetadata.stagedPipeline);
  const plan = record(stagedPipeline.plan);
  const planCast = Array.isArray(plan.cast) ? plan.cast.map(record) : [];
  const productImageUrl = referenceImages.find((entry) => entry.role === "product" && entry.active)?.url
    ?? referenceImages.find((entry) => entry.role === "product")?.url
    ?? product?.thumbnailUrl
    ?? null;

  const shots: AutoReviewShot[] = checkpointState.shots.map((shot): AutoReviewShot => {
    const productPreviewVideoId = toStringOrNull((shot as any).productPreviewVideoId)?.trim() ?? "";
    const productPreviewVideo = productPreviewVideoId ? productVideoById.get(productPreviewVideoId) : undefined;
    const castInShot = Array.isArray(shot.castInShot)
      ? shot.castInShot.filter((castId): castId is string => typeof castId === "string")
      : null;
    const castIds = new Set(castInShot ?? []);
    const characterReferenceIndices = planCast
      .filter((member) => typeof member.castId === "string" && castIds.has(member.castId))
      .map((member) => Number(member.imageIndex))
      .filter((index) => Number.isInteger(index) && referenceImages.some((image) => image.index === index));
    return {
      shotId: Number(shot.shotId),
      title: toStringOrNull(shot.title),
      storySummary: toStringOrNull(shot.storySummary),
      dialogue: toStringOrNull(shot.dialogue),
      imagePrompt: toStringOrNull(shot.imagePrompt),
      videoPrompt: toStringOrNull(shot.videoPrompt),
      imageArtifactUrl: toStringOrNull(shot.imageArtifactUrl),
      videoArtifactUrl: toStringOrNull(shot.videoArtifactUrl),
      productPreviewVideo: productPreviewVideo?.url ? {
        id: productPreviewVideo.id,
        fileName: productPreviewVideo.fileName,
        durationMs: productPreviewVideo.durationMs,
        url: productPreviewVideo.url,
      } : null,
      state: String(shot.state),
      castInShot,
      characterReferenceIndices,
      productReferenceUrls: Array.isArray(shot.productReferenceUrls)
        ? shot.productReferenceUrls.filter((url): url is string => typeof url === "string" && url.trim().length > 0)
        : [],
    };
  });

  return {
    project: {
      id: run.id,
      productId: run.productId ?? "N/A",
      productName:
        product?.productName ??
        (run.productId ? "" : "ไม่มีสินค้า · Visual Entertainment"),
      productImageUrl,
      productVideos,
      referenceImages,
      status: run.status,
      updatedAt: run.updatedAt,
      shots,
    },
  };
}
