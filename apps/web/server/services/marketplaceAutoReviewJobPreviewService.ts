import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "../db";
import {
  libraryItems,
  marketplaceCaptureAssets,
  marketplaceAutoReviewRuns,
  marketplaceProductImages,
  marketplaceProducts,
  socialPosts,
  socialPages,
  socialProviderConnections,
  verticalDramaCharacters,
  verticalDramaSeries,
  workerArtifacts,
  workerJobs,
} from "../../drizzle/schema";
import { marketplaceMediaUrl } from "./marketplaceMediaUrl";
import { marketplaceOwnerTenantScope } from "./marketplaceTenantScope";
import {
  normalizeManagedMediaKey,
  parseManagedMediaUrl,
} from "./managedMediaAccessService";

type MarketplaceAutoReviewRunPreviewSource = {
  id?: unknown;
  productId?: unknown;
  resultLibraryItemId?: unknown;
  renderJobId?: unknown;
  [key: string]: unknown;
};

type PreviewAuth = {
  userId: number;
  tenantId?: string;
};

type LibraryMediaRow = {
  id: number;
  sourceUrl: string | null;
  thumbnailUrl: string | null;
  metadata: unknown;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function normalizedIds(values: unknown[]): string[] {
  return Array.from(
    new Set(
      values
        .filter(
          (value): value is string | number =>
            (typeof value === "string" || typeof value === "number") &&
            String(value).trim().length > 0
        )
        .map(value => String(value).trim())
    )
  );
}

export function collectMarketplaceAutoReviewCharacterLineage(metadataValue: unknown): {
  seriesIds: string[];
  characterIds: string[];
} {
  const metadata = record(metadataValue);
  const manifest = Array.isArray(metadata.customReferenceManifest)
    ? metadata.customReferenceManifest.map(record)
    : [];
  const characterEntries = manifest.filter(entry => entry.role === "character");

  return {
    seriesIds: normalizedIds([
      ...(Array.isArray(metadata.characterSeriesIds)
        ? metadata.characterSeriesIds
        : []),
      ...characterEntries.map(entry => entry.vdSeriesId),
    ]),
    characterIds: normalizedIds(
      characterEntries.map(entry => entry.vdCharacterId)
    ),
  };
}

function validDate(value: unknown): Date | null {
  if (
    !(value instanceof Date) &&
    typeof value !== "string" &&
    typeof value !== "number"
  ) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function storagePath(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

function firstText(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function libraryMediaUrl(
  value: unknown,
  metadataValue: unknown,
  keyField: "source_key" | "thumbnail_key"
): string | null {
  const metadata = record(metadataValue);
  const metadataKey =
    metadata[keyField] ??
    metadata[keyField === "source_key" ? "sourceKey" : "thumbnailKey"];
  const rawUrl = typeof value === "string" ? value.trim() : "";
  const parsed = parseManagedMediaUrl(rawUrl);
  const key =
    (typeof metadataKey === "string"
      ? normalizeManagedMediaKey(metadataKey)
      : null) ?? parsed?.key;

  if (key) {
    const prefix =
      parsed?.kind === "upload" ? "/uploads/" : "/api/storage/files/";
    return `${prefix}${storagePath(key)}`;
  }

  // Generated Auto Review videos are normally stored behind the authenticated
  // storage route. Allow a public HTTPS URL only when it contains no bearer or
  // signed query string.
  if (!rawUrl || !/^https:\/\//i.test(rawUrl)) return null;
  try {
    const url = new URL(rawUrl);
    if (url.username || url.password || url.search || url.hash) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Attach only the media needed by job selectors. The input runs have already
 * passed the authenticated run query; product and library lookups are scoped
 * again by the same user and tenant before any media URL is returned.
 */
export async function attachMarketplaceAutoReviewJobPreviews<
  T extends MarketplaceAutoReviewRunPreviewSource,
>(
  runs: T[],
  auth: PreviewAuth
): Promise<
  Array<
    T & {
      productThumbnailUrl: string | null;
      firstShotStartFrameUrl: string | null;
      storySummary: string | null;
      videoPreviewUrl: string | null;
      videoPreviewPosterUrl: string | null;
      characterSeriesNames: string[];
      facebookPublishStatus:
        "published" | "scheduled" | "publishing" | "failed" | "not_published";
      facebookScheduledAt: Date | null;
      awaitingAffiliateComment: boolean;
      facebookPublicationProgress: {
        video: string;
        videoManuallyPosted: boolean;
        videoScheduledAt: Date | null;
        videoPublishedAt: Date | null;
        splitScreenVideo: string;
        splitScreenVideoManuallyPosted: boolean;
        splitScreenVideoScheduledAt: Date | null;
        splitScreenVideoPublishedAt: Date | null;
        photos: { variant: string; status: string; scheduledAt: Date | null }[];
        publishedPhotoCount: number;
        allComplete: boolean;
      };
    }
  >
> {
  const result = runs.map(run => ({
    ...run,
    productThumbnailUrl: null,
    firstShotStartFrameUrl: null,
    storySummary: null,
    videoPreviewUrl: null,
    videoPreviewPosterUrl: null,
    characterSeriesNames: [],
    facebookPublishStatus: "not_published" as const,
    awaitingAffiliateComment: false,
    facebookPublicationProgress: {
      video: "not_published",
      videoManuallyPosted: false,
      videoScheduledAt: null,
      videoPublishedAt: null,
      splitScreenVideo: "not_published",
      splitScreenVideoManuallyPosted: false,
      splitScreenVideoScheduledAt: null,
      splitScreenVideoPublishedAt: null,
      photos: ["caption_source", "character_reference", "product_reference"].map(variant => ({ variant, status: "not_published", scheduledAt: null })),
      publishedPhotoCount: 0,
      allComplete: false,
    },
  }));
  if (runs.length === 0) return result;

  const db = await getDb();
  if (!db) return result;

  const tenantId = auth.tenantId?.trim();
  if (!tenantId) return result;

  const productIds = Array.from(
    new Set(runs.map(run => String(run.productId ?? "").trim()).filter(Boolean))
  );
  const libraryItemIds = Array.from(
    new Set(
      runs
        .map(run => Number(run.resultLibraryItemId))
        .filter(id => Number.isSafeInteger(id) && id > 0)
    )
  );
  const runIds = Array.from(
    new Set(runs.map(run => String(run.id ?? "").trim()).filter(Boolean))
  );
  const manualRunRows = runIds.length
    ? await db
        .select({
          id: marketplaceAutoReviewRuns.id,
          metadataJson: marketplaceAutoReviewRuns.metadataJson,
        })
        .from(marketplaceAutoReviewRuns)
        .where(
          and(
            eq(marketplaceAutoReviewRuns.userId, auth.userId),
            eq(marketplaceAutoReviewRuns.tenantId, tenantId),
            inArray(marketplaceAutoReviewRuns.id, runIds)
          )
        )
    : [];
  const runManualPostById = new Map(manualRunRows.map(row => {
    const metadata = record(row.metadataJson);
    const combinedManualPost = record(metadata.manualCombinedVideoPost);
    const splitScreenManualPost = record(metadata.manualSplitScreenVideoPost);
    return [row.id, {
      combined: combinedManualPost.method === "manual",
      combinedMarkedAt: validDate(combinedManualPost.markedAt),
      splitScreen: splitScreenManualPost.method === "manual",
      splitScreenMarkedAt: validDate(splitScreenManualPost.markedAt),
    }] as const;
  }));
  const runMetadataById = new Map(
    manualRunRows.map(row => [String(row.id), record(row.metadataJson)] as const)
  );
  const storyPreviewByRunId = new Map(
    manualRunRows.map(row => {
      const metadata = record(row.metadataJson);
      const stagedStoryboard = record(metadata.stagedSequentialStoryboard);
      const legacyStoryboard = record(metadata.sequentialStoryboard);
      const stagedShots = Array.isArray(stagedStoryboard.shots)
        ? stagedStoryboard.shots
        : [];
      const legacyShots = Array.isArray(legacyStoryboard.shots)
        ? legacyStoryboard.shots
        : [];
      const firstStagedShot = record(stagedShots[0]);
      const firstLegacyShot = record(legacyShots[0]);
      const stagedPipeline = record(metadata.stagedPipeline);
      const storySummary = firstText(
        record(stagedPipeline.plan).storySummary,
        record(metadata.concept).storySummary,
        legacyStoryboard.storySummary,
        firstStagedShot.storySummary,
        firstStagedShot.title,
        firstLegacyShot.storySummary,
        firstLegacyShot.title
      );
      const firstShotImage = firstText(
        firstStagedShot.imageArtifactUrl,
        firstLegacyShot.imageArtifactUrl,
        Array.isArray(metadata.startFrameUrls) ? metadata.startFrameUrls[0] : null,
        Array.isArray(metadata.storyboardFrameUrls)
          ? metadata.storyboardFrameUrls[0]
          : null
      );
      return [
        String(row.id),
        {
          firstShotStartFrameUrl: libraryMediaUrl(
            firstShotImage,
            null,
            "source_key"
          ),
          storySummary,
        },
      ] as const;
    })
  );
  const renderJobIds = Array.from(
    new Set(
      runs.map(run => String(run.renderJobId ?? "").trim()).filter(Boolean)
    )
  );
  const facebookPostRows = runIds.length
    ? await db
        .select({
          runId: sql<string>`${socialPosts.metadata}->>'autoReviewRunId'`,
          status: socialPosts.status,
          scheduledAt: socialPosts.scheduledAt,
          publishedAt: socialPosts.publishedAt,
          providerPostId: socialPosts.providerPostId,
          metadata: socialPosts.metadata,
          createdAt: socialPosts.createdAt,
        })
        .from(socialPosts)
        .where(
          and(
            eq(socialPosts.tenantId, tenantId),
            eq(socialPosts.createdByUserId, auth.userId),
            inArray(sql<string>`${socialPosts.metadata}->>'source'`, [
              "marketplace_auto_review_reels",
              "marketplace_auto_review_photo_post",
            ]),
            inArray(
              sql<string>`${socialPosts.metadata}->>'autoReviewRunId'`,
              runIds
            )
          )
        )
        .orderBy(desc(socialPosts.createdAt))
    : [];
  const facebookPostsByRunId = new Map<string, typeof facebookPostRows>();
  for (const post of facebookPostRows) {
    if (!post.runId) continue;
    facebookPostsByRunId.set(post.runId, [
      ...(facebookPostsByRunId.get(post.runId) ?? []),
      post,
    ]);
  }
  const characterLineageByRunId = new Map(
    runs.map(run => {
      const runId = String(run.id ?? "").trim();
      const metadata = runMetadataById.get(runId) ?? record(run.metadataJson);
      return [runId, collectMarketplaceAutoReviewCharacterLineage(metadata)] as const;
    })
  );
  const numericCharacterIds = Array.from(
    new Set(
      Array.from(characterLineageByRunId.values()).flatMap(
        lineage => lineage.characterIds
      )
    )
  )
    .map(id => Number(id))
    .filter(id => Number.isSafeInteger(id) && id > 0);
  const selectedCharacterRows = numericCharacterIds.length
    ? await db
        .select({
          id: verticalDramaCharacters.id,
          seriesId: verticalDramaCharacters.seriesId,
        })
        .from(verticalDramaCharacters)
        .where(
          and(
            inArray(verticalDramaCharacters.id, numericCharacterIds),
            eq(verticalDramaCharacters.userId, auth.userId),
            eq(verticalDramaCharacters.tenantId, tenantId)
          )
        )
    : [];
  const seriesIdByCharacterId = new Map(
    selectedCharacterRows.map(character => [
      String(character.id),
      String(character.seriesId),
    ])
  );
  const characterSeriesIdsByRunId = new Map(
    Array.from(characterLineageByRunId, ([runId, lineage]) => [
      runId,
      lineage.seriesIds,
    ] as const)
  );
  for (const [runId, lineage] of characterLineageByRunId) {
    const seriesIds = lineage.characterIds
      .map(id => seriesIdByCharacterId.get(id))
      .filter((id): id is string => Boolean(id));
    characterSeriesIdsByRunId.set(
      runId,
      Array.from(
        new Set([...(characterSeriesIdsByRunId.get(runId) ?? []), ...seriesIds])
      )
    );
  }
  const characterSeriesIds = Array.from(
    new Set(Array.from(characterSeriesIdsByRunId.values()).flat())
  );
  const numericCharacterSeriesIds = characterSeriesIds
    .map(id => Number(id))
    .filter(id => Number.isSafeInteger(id) && id > 0);

  const productRows = productIds.length
    ? await db
        .select({
          productId: marketplaceProducts.id,
          coverImageAssetId: marketplaceProducts.coverImageAssetId,
        })
        .from(marketplaceProducts)
        .where(
          and(
            inArray(marketplaceProducts.id, productIds),
            eq(marketplaceProducts.userId, auth.userId),
            marketplaceOwnerTenantScope(marketplaceProducts.tenantId, tenantId)
          )
        )
    : [];

  const characterSeriesRows = numericCharacterSeriesIds.length
    ? await db
        .select({
          id: verticalDramaSeries.id,
          title: verticalDramaSeries.title,
        })
        .from(verticalDramaSeries)
        .where(
          and(
            inArray(verticalDramaSeries.id, numericCharacterSeriesIds),
            eq(verticalDramaSeries.userId, auth.userId),
            eq(verticalDramaSeries.tenantId, tenantId)
          )
        )
    : [];
  const characterSeriesTitleById = new Map(
    characterSeriesRows.map(series => [String(series.id), series.title.trim()])
  );

  const imageRows = productIds.length
    ? await db
        .select({
          productId: marketplaceProductImages.productId,
          captureAssetId: marketplaceProductImages.captureAssetId,
          storageKey: marketplaceProductImages.storageKey,
          url: marketplaceProductImages.url,
        })
        .from(marketplaceProductImages)
        .where(inArray(marketplaceProductImages.productId, productIds))
        .orderBy(
          asc(marketplaceProductImages.productId),
          asc(marketplaceProductImages.sortOrder),
          asc(marketplaceProductImages.createdAt)
        )
    : [];

  const assetIds = Array.from(
    new Set(
      [
        ...productRows.map(row => row.coverImageAssetId),
        ...imageRows.map(row => row.captureAssetId),
      ].filter((id): id is string => Boolean(id))
    )
  );
  const assetRows = assetIds.length
    ? await db
        .select({
          id: marketplaceCaptureAssets.id,
          storageKey: marketplaceCaptureAssets.storageKey,
          url: marketplaceCaptureAssets.url,
        })
        .from(marketplaceCaptureAssets)
        .where(
          and(
            inArray(marketplaceCaptureAssets.id, assetIds),
            eq(marketplaceCaptureAssets.userId, auth.userId),
            marketplaceOwnerTenantScope(
              marketplaceCaptureAssets.tenantId,
              tenantId
            )
          )
        )
    : [];

  const assetById = new Map(assetRows.map(asset => [asset.id, asset] as const));
  const productById = new Map(
    productRows.map(product => {
      const cover = product.coverImageAssetId
        ? assetById.get(product.coverImageAssetId)
        : null;
      const coverUrl = marketplaceMediaUrl(cover?.storageKey, cover?.url);
      const fallbackImage = imageRows.find(
        image => image.productId === product.productId
      );
      const fallbackAsset = fallbackImage?.captureAssetId
        ? assetById.get(fallbackImage.captureAssetId)
        : null;
      const fallbackUrl = fallbackImage
        ? marketplaceMediaUrl(
            fallbackAsset?.storageKey ?? fallbackImage.storageKey,
            fallbackImage.url || fallbackAsset?.url
          )
        : "";
      return [product.productId, coverUrl || fallbackUrl || null] as const;
    })
  );

  const libraryRows =
    libraryItemIds.length > 0
      ? await db
          .select({
            id: libraryItems.id,
            sourceUrl: libraryItems.sourceUrl,
            thumbnailUrl: libraryItems.thumbnailUrl,
            metadata: libraryItems.metadata,
          })
          .from(libraryItems)
          .where(
            and(
              inArray(libraryItems.id, libraryItemIds),
              eq(libraryItems.tenantId, tenantId),
              eq(libraryItems.ownerUserId, auth.userId),
              eq(libraryItems.itemType, "video"),
              isNull(libraryItems.deletedAt)
            )
          )
      : [];

  // Completed renders can be linked to a run through library metadata before
  // `resultLibraryItemId` is backfilled onto the run row. Resolve those links
  // in one owner/tenant-scoped query so preview availability does not depend
  // on the timing of that backfill.
  const linkedLibraryRows =
    runIds.length > 0
      ? await db
          .select({
            id: libraryItems.id,
            sourceUrl: libraryItems.sourceUrl,
            thumbnailUrl: libraryItems.thumbnailUrl,
            metadata: libraryItems.metadata,
          })
          .from(libraryItems)
          .where(
            and(
              eq(libraryItems.tenantId, tenantId),
              eq(libraryItems.ownerUserId, auth.userId),
              eq(libraryItems.itemType, "video"),
              isNull(libraryItems.deletedAt),
              inArray(
                sql`${libraryItems.metadata}->>'auto_review_run_id'`,
                runIds
              ),
              eq(
                sql`${libraryItems.metadata}->>'source_type'`,
                "marketplace_auto_review_render"
              )
            )
          )
          .orderBy(desc(libraryItems.updatedAt), desc(libraryItems.id))
      : [];
  // Auto Review renders published through the worker pipeline are connected
  // to their run by renderJobId -> worker_artifacts.publishedItemId. These
  // library rows do not necessarily carry auto_review_run_id metadata, so
  // resolve that canonical link under the same tenant and user scope.
  const renderedWorkerLibraryRows =
    renderJobIds.length > 0
      ? await db
          .select({
            renderJobId: workerArtifacts.workerJobId,
            id: libraryItems.id,
            sourceUrl: libraryItems.sourceUrl,
            thumbnailUrl: libraryItems.thumbnailUrl,
            metadata: libraryItems.metadata,
          })
          .from(workerArtifacts)
          .innerJoin(workerJobs, eq(workerJobs.id, workerArtifacts.workerJobId))
          .innerJoin(
            libraryItems,
            eq(libraryItems.id, workerArtifacts.publishedItemId)
          )
          .where(
            and(
              inArray(workerJobs.id, renderJobIds),
              eq(workerJobs.tenantId, tenantId),
              eq(workerJobs.requestedByUserId, auth.userId),
              eq(workerJobs.jobType, "remotion_render_video"),
              eq(workerJobs.status, "completed"),
              eq(workerArtifacts.artifactType, "remotion_render_mp4"),
              eq(libraryItems.tenantId, tenantId),
              eq(libraryItems.ownerUserId, auth.userId),
              eq(libraryItems.itemType, "video"),
              isNull(libraryItems.deletedAt)
            )
          )
          .orderBy(
            desc(workerArtifacts.createdAt),
            desc(libraryItems.updatedAt),
            desc(libraryItems.id)
          )
      : [];
  const libraryById = new Map<number, LibraryMediaRow>();
  for (const item of [...linkedLibraryRows, ...libraryRows]) {
    libraryById.set(item.id, item);
  }
  const libraryByRunId = new Map<string, LibraryMediaRow>();
  for (const item of linkedLibraryRows) {
    const linkedRunId = firstText(record(item.metadata).auto_review_run_id);
    if (linkedRunId && !libraryByRunId.has(linkedRunId)) {
      libraryByRunId.set(linkedRunId, item);
    }
  }
  const libraryByRenderJobId = new Map<string, LibraryMediaRow>();
  for (const item of renderedWorkerLibraryRows) {
    if (!libraryByRenderJobId.has(item.renderJobId)) {
      libraryByRenderJobId.set(item.renderJobId, item);
    }
  }

  return result.map(run => {
    const productId = String(run.productId ?? "").trim();
    const libraryItemId = Number(run.resultLibraryItemId);
    const libraryItem =
      (Number.isSafeInteger(libraryItemId)
        ? libraryById.get(libraryItemId)
        : undefined) ??
      libraryByRunId.get(String(run.id ?? "")) ??
      libraryByRenderJobId.get(String(run.renderJobId ?? "").trim());
    const libraryMetadata = record(libraryItem?.metadata);
    const renderStorage = record(
      libraryMetadata.render_storage_envelope ??
        libraryMetadata.renderStorageEnvelope
    );
    const publishablePackage = record(
      libraryMetadata.publishable_asset_package ??
        libraryMetadata.publishableAssetPackage
    );
    const sourceKey = firstText(
      libraryMetadata.source_key,
      libraryMetadata.sourceKey,
      renderStorage.source_key,
      renderStorage.sourceKey,
      renderStorage.storageKey,
      renderStorage.objectKey,
      publishablePackage.source_key,
      publishablePackage.sourceKey,
      publishablePackage.storageKey
    );
    const posterKey = firstText(
      libraryMetadata.thumbnail_key,
      libraryMetadata.thumbnailKey,
      publishablePackage.thumbnail_key,
      publishablePackage.thumbnailKey
    );
    const mediaMetadata = {
      ...libraryMetadata,
      ...(sourceKey ? { source_key: sourceKey } : {}),
      ...(posterKey ? { thumbnail_key: posterKey } : {}),
    };
    const videoSource = firstText(
      libraryItem?.sourceUrl,
      renderStorage.resultUrl,
      publishablePackage.resultUrl
    );
    const posterSource = firstText(
      libraryItem?.thumbnailUrl,
      publishablePackage.thumbnailUrl
    );
    const facebookPosts = facebookPostsByRunId.get(String(run.id ?? "")) ?? [];
    const videoPosts = facebookPosts.filter(post =>
      record(post.metadata).source === "marketplace_auto_review_reels"
    );
    const combinedVideoPosts = videoPosts.filter(post => {
      const snapshot = record(record(post.metadata).snapshot);
      return typeof snapshot.compositionArtifactId !== "string" ||
        snapshot.compositionMode === "video_ad_overlay";
    });
    const splitScreenVideoPosts = videoPosts.filter(post => {
      const snapshot = record(record(post.metadata).snapshot);
      return typeof snapshot.compositionArtifactId === "string" &&
        snapshot.compositionMode !== "video_ad_overlay";
    });
    const runManualPost = runManualPostById.get(String(run.id ?? ""));
    const manuallyPostedCombinedVideo = runManualPost?.combined === true;
    const manuallyPostedSplitScreenVideo = runManualPost?.splitScreen === true;
    const photoVariants = ["caption_source", "character_reference", "product_reference"] as const;
    const publicationState = (
      posts: typeof videoPosts,
      runManualPost = false,
      runManualPostAt: Date | null = null
    ) => {
      const latestPost = posts[0];
      const metadata = record(latestPost?.metadata);
      const manuallyPosted = runManualPost || posts.some(post => {
        const postMetadata = record(post.metadata);
        return record(postMetadata.manualPost).method === "manual" &&
          postMetadata.videoPublicationStatus === "published";
      });
      const latestStatus = String(metadata.videoPublicationStatus ?? latestPost?.status ?? "not_published");
      return {
        status: manuallyPosted || posts.some(post => post.status === "published" && Boolean(post.providerPostId))
          ? "published"
          : latestStatus === "published"
            ? "reconciling"
            : latestStatus,
        manuallyPosted,
        scheduledAt: latestPost?.scheduledAt instanceof Date ? latestPost.scheduledAt : null,
          publishedAt: posts.find(
            post => post.status === "published" && post.publishedAt instanceof Date
          )?.publishedAt ?? (manuallyPosted ? runManualPostAt : null),
      };
    };
    const combinedVideoPublication = publicationState(
      combinedVideoPosts,
      manuallyPostedCombinedVideo,
      runManualPost?.combinedMarkedAt ?? null
    );
    const splitScreenVideoPublication = publicationState(
      splitScreenVideoPosts,
      manuallyPostedSplitScreenVideo,
      runManualPost?.splitScreenMarkedAt ?? null
    );
    const videoStatus = combinedVideoPublication.status;
    const photoStatuses = photoVariants.map(variant => {
      const matchingPosts = facebookPosts.filter(post => {
        const metadata = record(post.metadata);
        return metadata.source === "marketplace_auto_review_photo_post" &&
          String(metadata.selectedPhotoVariant ?? record(metadata.snapshot).selectedVariant ?? "") === variant;
      });
      const publishedPost = matchingPosts.find(post => post.status === "published" && Boolean(post.providerPostId));
      const latestPhotoPost = matchingPosts[0];
      const metadata = record(latestPhotoPost?.metadata);
      return {
        variant,
        scheduledAt: latestPhotoPost?.scheduledAt instanceof Date ? latestPhotoPost.scheduledAt : null,
        status: publishedPost
          ? "published"
          : String(metadata.photoPublicationStatus ?? latestPhotoPost?.status ?? "not_published") === "published"
            ? "reconciling"
            : String(metadata.photoPublicationStatus ?? latestPhotoPost?.status ?? "not_published"),
      };
    });
    const publishedPhotoCount = photoStatuses.filter(photo => photo.status === "published").length;
    const facebookPublicationProgress = {
      video: videoStatus,
      videoManuallyPosted: combinedVideoPublication.manuallyPosted,
      videoScheduledAt: combinedVideoPublication.scheduledAt,
      videoPublishedAt: combinedVideoPublication.publishedAt,
      splitScreenVideo: splitScreenVideoPublication.status,
      splitScreenVideoManuallyPosted: splitScreenVideoPublication.manuallyPosted,
      splitScreenVideoScheduledAt: splitScreenVideoPublication.scheduledAt,
      splitScreenVideoPublishedAt: splitScreenVideoPublication.publishedAt,
      photos: photoStatuses,
      publishedPhotoCount,
      allComplete: videoStatus === "published" &&
        splitScreenVideoPublication.status === "published" &&
        publishedPhotoCount === photoVariants.length,
    };
    const hasPublishedFacebookPost = facebookPosts.some(post => {
      const metadata = record(post.metadata);
      return (post.status === "published" && Boolean(post.providerPostId)) ||
        (record(metadata.manualPost).method === "manual" &&
          metadata.videoPublicationStatus === "published");
    }) || manuallyPostedCombinedVideo || manuallyPostedSplitScreenVideo;
    const awaitingAffiliateComment = facebookPosts.some(post => {
      if (post.status !== "published" || !post.providerPostId) return false;
      const metadata = record(post.metadata);
      return [
        "pending_confirmation",
        "pending_first_comment",
        "comment_pending_confirmation",
      ].includes(
        String(
          metadata.affiliateCommentStatus ?? metadata.affiliateLinkStatus ?? ""
        )
      );
    });
    const latestPost = facebookPosts[0];
    const latestMetadata = record(latestPost?.metadata);
    const latestPublicationStatus = String(
      latestMetadata.videoPublicationStatus ??
        latestMetadata.photoPublicationStatus ??
        latestPost?.status ??
        ""
    );
    const facebookPublishStatus:
      "published" | "scheduled" | "publishing" | "failed" | "not_published" =
      hasPublishedFacebookPost
        ? "published"
        : latestPublicationStatus === "scheduled"
          ? "scheduled"
          : [
                "queued",
                "preflight",
                "processing",
                "uploading",
                "ready",
                "upload_complete",
                "token_check",
                "publish_requested",
                "reconciling",
              ].includes(latestPublicationStatus)
            ? "publishing"
            : ["failed", "needs_user_action", "needs_connection"].includes(
                  latestPublicationStatus
                )
              ? "failed"
              : "not_published";
    return {
      ...run,
      firstShotStartFrameUrl:
        storyPreviewByRunId.get(String(run.id ?? ""))?.firstShotStartFrameUrl ?? null,
      storySummary:
        storyPreviewByRunId.get(String(run.id ?? ""))?.storySummary ?? null,
      facebookPublishStatus,
      facebookPublicationProgress,
      facebookScheduledAt: facebookPublishStatus === "scheduled" && latestPost?.scheduledAt instanceof Date
        ? latestPost.scheduledAt
        : null,
      awaitingAffiliateComment,
      productThumbnailUrl: productById.get(productId) ?? null,
      characterSeriesNames: (
        characterSeriesIdsByRunId.get(String(run.id ?? "").trim()) ?? []
      )
        .map(id => characterSeriesTitleById.get(id))
        .filter((title): title is string => Boolean(title)),
      videoPreviewUrl: libraryItem
        ? libraryMediaUrl(videoSource, mediaMetadata, "source_key")
        : null,
      videoPreviewPosterUrl: libraryItem
        ? libraryMediaUrl(posterSource, mediaMetadata, "thumbnail_key")
        : null,
    };
  });
}

export async function listMarketplaceAutoReviewRunSeries(auth: PreviewAuth) {
  const tenantId = auth.tenantId?.trim();
  if (!tenantId) return [];

  const db = await getDb();
  if (!db) return [];

  const runs = await db
    .select({ metadataJson: marketplaceAutoReviewRuns.metadataJson })
    .from(marketplaceAutoReviewRuns)
    .where(
      and(
        eq(marketplaceAutoReviewRuns.userId, auth.userId),
        eq(marketplaceAutoReviewRuns.tenantId, tenantId)
      )
    );
  const seriesIds = Array.from(
    new Set(
      runs.flatMap(run => {
        const references = record(run.metadataJson).customReferenceManifest;
        return Array.isArray(references)
          ? references
              .map(reference => record(reference))
              .filter(reference => reference.role === "character")
              .map(reference => reference.vdSeriesId)
              .filter(
                (id): id is string =>
                  typeof id === "string" && Boolean(id.trim())
              )
          : [];
      })
    )
  )
    .map(id => Number(id))
    .filter(id => Number.isSafeInteger(id) && id > 0);
  if (seriesIds.length === 0) return [];

  const series = await db
    .select({ id: verticalDramaSeries.id, title: verticalDramaSeries.title })
    .from(verticalDramaSeries)
    .where(
      and(
        inArray(verticalDramaSeries.id, seriesIds),
        eq(verticalDramaSeries.userId, auth.userId),
        eq(verticalDramaSeries.tenantId, tenantId)
      )
    )
    .orderBy(asc(verticalDramaSeries.title), asc(verticalDramaSeries.id));
  return series.map(item => ({
    seriesId: String(item.id),
    seriesName: item.title.trim(),
  }));
}

export async function listMarketplaceAutoReviewRunPages(auth: PreviewAuth) {
  const tenantId = auth.tenantId?.trim();
  if (!tenantId) return [];

  const db = await getDb();
  if (!db) return [];

  const pages = await db
    .selectDistinct({
      pageId: socialPages.id,
      pageName: socialPages.pageName,
    })
    .from(socialPosts)
    .innerJoin(
      marketplaceAutoReviewRuns,
      and(
        eq(
          marketplaceAutoReviewRuns.id,
          sql<string>`${socialPosts.metadata}->>'autoReviewRunId'`
        ),
        eq(marketplaceAutoReviewRuns.userId, auth.userId),
        eq(marketplaceAutoReviewRuns.tenantId, tenantId)
      )
    )
    .innerJoin(socialPages, eq(socialPages.id, socialPosts.pageId))
    .innerJoin(
      socialProviderConnections,
      eq(socialProviderConnections.id, socialPages.connectionId)
    )
    .where(
      and(
        eq(socialPosts.tenantId, tenantId),
        eq(socialPosts.createdByUserId, auth.userId),
        eq(socialPages.tenantId, tenantId),
        eq(socialProviderConnections.tenantId, tenantId),
        eq(socialProviderConnections.userId, auth.userId),
        inArray(sql<string>`${socialPosts.metadata}->>'source'`, [
          "marketplace_auto_review_reels",
          "marketplace_auto_review_photo_post",
        ]),
        sql`${socialPosts.metadata}->>'autoReviewRunId' IS NOT NULL`
      )
    )
    .orderBy(asc(socialPages.pageName), asc(socialPages.id));

  return pages.map(page => ({
    pageId: page.pageId,
    pageName: firstText(page.pageName),
  }));
}
