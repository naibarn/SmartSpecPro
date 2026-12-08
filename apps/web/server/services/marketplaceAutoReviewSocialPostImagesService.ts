import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { eq } from "drizzle-orm";

import { mediaModels } from "../../drizzle/schema";
import { createInternalTokenFromAuth } from "../_core/tokens";
import { db } from "../db";
import { storagePut, storageStreamFile } from "../storage";
import {
  deductCredits,
  hasEnoughCredits,
  refundCredits,
} from "./creditService";
import { resolveEnabledMediaModelSelection } from "./enabledMediaModelSelection";
import { getStaticModelById } from "./modelRegistry";
import { ensureMarketplaceAutoReviewTaskResultDurable } from "./marketplaceAutoReviewMediaAssetService";
import {
  MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE,
  MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD,
  generateMarketplaceSocialImagePrompt,
  reviewMarketplaceSocialPostImageBrandMarks,
  type MarketplaceSocialImageReferenceRole,
  type MarketplaceSocialImagePromptResult,
  type MarketplaceSocialImageVariant,
} from "./marketplaceAutoReviewSocialImagePromptSkillRunner";
import {
  mediaGenerationService,
  type MediaTask,
} from "./mediaGenerationService";
import { resolveAdBannerImageModelPricing } from "./verticalDramaAdBanner";
import { prepareMarketplaceAutoReviewVideoOverlayPng } from "./marketplaceAutoReviewVideoOverlayImage";
import { resolveTransparentBackgroundCapability } from "../../shared/mediaModelCapabilities";

const IMAGE_TASK_TIMEOUT_MS = 15 * 60_000;
const IMAGE_TASK_POLL_INTERVAL_MS = 2_500;
const LEGACY_BRAND_FREE_PROMPT_MARKER = "MANDATORY BRAND-FREE OUTPUT:";
const PRODUCT_BRAND_NEGATIVE_PROMPT =
  "standalone brand names, logos, or store marks outside product packaging; logo-like symbols outside packaging; branding or icon marks in the header or corners; badges, seals, watermarks, signage, clothing marks, and floating branded graphics outside the exact product or its packaging";
const PRODUCT_BRAND_OR_LAYOUT_CUE =
  /\b(?:logos?|logo[- ]like|wordmarks?|trademarks?|brand(?:ed|ing|s)?|store identity|official store|watermarks?|badges?|seals?|mastheads?|headers?|top[- ](?:left|right|center)|upper[- ](?:left|right|center)|corners?|signage|clothing marks?|floating branded graphics?)\b/i;

export type MarketplaceSocialPostAspectRatio = "4:5" | "9:16";

export type GenerateMarketplaceSocialPostImageInput = {
  userId: number;
  tenantId: string;
  publicUrl?: string | null;
  runId: string;
  batchId: string;
  requestIdempotencyKey: string;
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  transparentOverlay?: boolean;
  variant: MarketplaceSocialImageVariant;
  language: "th" | "en";
  caption: string;
  product: {
    productName: string;
    description?: string | null;
    specs?: Record<string, unknown>;
  };
  productBrand?: string | null;
  reusablePrompt?: MarketplaceSocialImagePromptResult | null;
  repairInstruction?: string;
  sources: Array<{
    label: string;
    imageUrl: string;
    context?: string;
    roles: MarketplaceSocialImageReferenceRole[];
  }>;
  onProgress?: (progress: {
    progress: number;
    stage: string;
    message: string;
  }) => Promise<void>;
};

export type MarketplaceSocialPostImageResult = {
  imageStorageKey: string;
  transparencyVerified?: boolean;
  transparencyErrorCode?: string;
  taskId: string;
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  imageCreditsUsed: number;
  promptCreditsUsed: number;
  imagePrompt: string;
  negativePrompt: string;
  promptModel: string;
  promptProvider: string;
  brandReview: { status: "pass"; reason: string };
};

export type MarketplaceSocialPostImageGeneratedArtifact = {
  imageStorageKey: string;
  transparencyVerified?: boolean;
  transparencyErrorCode?: string;
  taskId: string;
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  imageCreditsUsed: number;
  promptCreditsUsed: number;
  imagePrompt: string;
  negativePrompt: string;
  promptModel: string;
  promptProvider: string;
  brandReviewStatus: "pending" | "pass" | "reject" | "uncertain" | "unavailable";
};

export class MarketplaceSocialPostImageFailure extends Error {
  constructor(
    message: string,
    readonly promptCreditsUsed: number,
    readonly imageCreditsUsed: number,
    readonly reusablePrompt: MarketplaceSocialImagePromptResult | null = null,
    readonly generatedArtifact: MarketplaceSocialPostImageGeneratedArtifact | null = null
  ) {
    super(message);
    this.name = "MarketplaceSocialPostImageFailure";
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function supportedAspectRatios(input: {
  aspectRatios: unknown;
  configJson: unknown;
}): string[] {
  const config = asRecord(input.configJson);
  const configured = Array.isArray(input.aspectRatios)
    ? input.aspectRatios
    : Array.isArray(config.aspectRatios)
      ? config.aspectRatios
      : Array.isArray(config.allowedAspectRatios)
        ? config.allowedAspectRatios
        : [];
  return configured.filter(
    (ratio): ratio is string =>
      typeof ratio === "string" && ratio.trim().length > 0
  );
}

export async function resolveMarketplaceSocialPostImageModel(input: {
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  requiredReferenceCount?: number;
  transparentOverlay?: boolean;
}) {
  const selection = await resolveEnabledMediaModelSelection({
    mediaType: "image",
    requestedModel: input.modelId,
    requireConfiguredProvider: true,
    allowSubstitution: false,
  });
  if (!selection.ok || selection.modelId !== input.modelId) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_UNAVAILABLE");
  }

  const pricing = await resolveAdBannerImageModelPricing(input.modelId);
  const maxReferenceImages = Number(pricing.maxReferenceImages);
  const requiredReferenceCount = Number(input.requiredReferenceCount ?? 1);
  if (
    pricing.modelId !== input.modelId ||
    !Number.isSafeInteger(maxReferenceImages) ||
    maxReferenceImages < 1
  ) {
    throw new Error(
      "MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_NEEDS_REFERENCE_SUPPORT"
    );
  }
  if (
    !Number.isSafeInteger(requiredReferenceCount) ||
    requiredReferenceCount < 1 ||
    requiredReferenceCount > maxReferenceImages
  ) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_REFERENCE_LIMIT");
  }
  const [row] = await db
    .select({
      aspectRatios: mediaModels.aspectRatios,
      configJson: mediaModels.configJson,
    })
    .from(mediaModels)
    .where(eq(mediaModels.modelId, input.modelId))
    .limit(1);
  const staticConfig = asRecord(getStaticModelById(input.modelId)?.configJson);
  const rowConfig = asRecord(row?.configJson);
  const configJson = { ...staticConfig, ...rowConfig };
  const ratios = supportedAspectRatios({
    aspectRatios: row?.aspectRatios,
    configJson: Object.keys(configJson).length > 0 ? configJson : pricing.configJson,
  });
  if (!ratios.includes(input.aspectRatio)) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_ASPECT_RATIO_UNSUPPORTED");
  }
  if (!Number.isFinite(pricing.creditCost) || pricing.creditCost < 0) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_PRICING_INVALID");
  }
  const transparentBackground = input.transparentOverlay
    ? resolveTransparentBackgroundCapability(configJson)
    : null;
  if (input.transparentOverlay && !transparentBackground) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_TRANSPARENCY_UNSUPPORTED");
  }
  return {
    modelId: input.modelId,
    creditCost: pricing.creditCost,
    aspectRatio: input.aspectRatio,
    transparentBackground,
  };
}

function reservationKey(input: GenerateMarketplaceSocialPostImageInput) {
  const digest = createHash("sha256")
    .update(
      `${input.tenantId}\n${input.runId}\n${input.batchId}\n${input.requestIdempotencyKey}\n${input.variant}`
    )
    .digest("hex");
  return `marketplace-social-post-image:${digest}`;
}

function mediaAuditContext(input: GenerateMarketplaceSocialPostImageInput) {
  return {
    userId: input.userId,
    tenantId: input.tenantId,
    traceId: randomUUID(),
    source: "marketplace_auto_review.social_post_image",
    stage: "submission" as const,
  };
}

function reportVariantProgress(input: {
  request: GenerateMarketplaceSocialPostImageInput;
  progress: number;
  message: string;
}) {
  return input.request.onProgress?.({
    progress: input.progress,
    stage: `social_post_image:${input.request.variant}`,
    message: input.message,
  });
}

async function storePreparedVideoOverlay(input: {
  tenantId: string;
  runId: string;
  batchId: string;
  variant: MarketplaceSocialImageVariant;
  sourceStorageKey: string;
}) {
  const source = await storageStreamFile(input.sourceStorageKey);
  if (
    !source ||
    source.isPartial ||
    source.contentType !== "image/png" ||
    (source.totalLength !== undefined && source.totalLength > 10 * 1024 * 1024)
  ) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE");
  }
  const stream = source.stream instanceof Readable
    ? source.stream
    : Readable.fromWeb(source.stream as ReadableStream<Uint8Array>);
  const chunks: Buffer[] = [];
  let byteCount = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    byteCount += bytes.length;
    if (byteCount > 10 * 1024 * 1024) {
      throw new Error("VIDEO_AD_OVERLAY_IMAGE_SIZE_INVALID");
    }
    chunks.push(bytes);
  }
  if (!byteCount || (source.totalLength !== undefined && byteCount !== source.totalLength)) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE");
  }
  const sourcePng = Buffer.concat(chunks);
  let png = sourcePng;
  let transparencyVerified = false;
  let transparencyErrorCode: string | undefined;
  try {
    png = await prepareMarketplaceAutoReviewVideoOverlayPng(sourcePng);
    transparencyVerified = true;
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (
      code !== "VIDEO_AD_OVERLAY_ALPHA_MISSING" &&
      code !== "VIDEO_AD_OVERLAY_BACKGROUND_NOT_TRANSPARENT" &&
      code !== "VIDEO_AD_OVERLAY_ARTWORK_EMPTY"
    ) {
      throw error;
    }
    // Keep a provider-completed image available for user review. The render
    // UI warns that its alpha channel was not verified, but the user decides
    // whether to proceed or regenerate this image.
    transparencyErrorCode = code;
  }
  const checksum = createHash("sha256").update(png).digest("hex");
  const safePart = (value: string) =>
    value.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 100) || "unknown";
  const key = `marketplace-auto-review/${safePart(input.tenantId)}/${safePart(input.runId)}/media/image/social-post-${safePart(input.batchId)}-${input.variant}-${checksum}.png`;
  const stored = await storagePut(key, png, "image/png");
  return {
    storageKey: stored.key,
    durableUrl: `/api/storage/files/${stored.key.split("/").map(encodeURIComponent).join("/")}`,
    transparencyVerified,
    transparencyErrorCode,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replaceExactPhrase(text: string, phrase: string, replacement: string) {
  return text.replace(
    new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(phrase)}(?![\\p{L}\\p{N}])`,
      "giu"
    ),
    replacement
  );
}

function stripKnownProductIdentity(
  text: string,
  productBrand?: string | null,
  productName?: string | null
) {
  let cleaned = text;
  const brand = productBrand?.trim();
  const name = productName?.trim();
  if (brand) cleaned = replaceExactPhrase(cleaned, brand, " ");
  if (name) {
    cleaned = replaceExactPhrase(cleaned, name, " the referenced product ");
  }
  return cleaned;
}

function sanitizePromptBody(
  text: string,
  productBrand?: string | null,
  productName?: string | null
) {
  return stripKnownProductIdentity(text, productBrand, productName)
    .split(/(?<=[.!?])\s+|\n+/u)
    .filter(sentence => !PRODUCT_BRAND_OR_LAYOUT_CUE.test(sentence))
    .map(sentence => sentence.replace(/\s+/gu, " ").trim())
    .filter(Boolean)
    .join(" ")
    .trim();
}

function promptBody(prompt: string) {
  return prompt
    .replace(MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE, "")
    .replace(MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD, "")
    .split(/\n\s*PRODUCT REFERENCE LOCK:/u, 1)[0]
    .trim();
}

function isReusablePromptSafe(
  prompt: MarketplaceSocialImagePromptResult,
  productBrand?: string | null,
  productName?: string | null
) {
  if (
    !prompt.imagePrompt.includes(
      MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE
    ) ||
    !prompt.imagePrompt.includes(MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD) ||
    prompt.imagePrompt.includes(LEGACY_BRAND_FREE_PROMPT_MARKER)
  ) {
    return false;
  }
  const body = promptBody(prompt.imagePrompt);
  return body === sanitizePromptBody(body, productBrand, productName);
}

function ensureProductBrandFidelity(
  prompt: string,
  sources: GenerateMarketplaceSocialPostImageInput["sources"],
  productBrand?: string | null,
  productName?: string | null
): string {
  const cleaned = promptBody(prompt);
  const productReferenceIndices = sources.flatMap((source, index) =>
    source.roles?.includes("product_reference") ? [index + 1] : []
  );
  if (productReferenceIndices.length === 0) {
    throw new Error("MARKETPLACE_SOCIAL_IMAGE_PRODUCT_REFERENCE_REQUIRED");
  }
  const referenceLabel =
    productReferenceIndices.length === 1
      ? `Reference image ${productReferenceIndices[0]}`
      : `Reference images ${productReferenceIndices.join(", ")}`;
  const productReferenceLock = `PRODUCT REFERENCE LOCK: ${referenceLabel} ${productReferenceIndices.length === 1 ? "is" : "are"} the only source of truth for the exact product and packaging. Preserve the same package silhouette, proportions, colors, materials, closure, label layout, and visible product marks in their original placement. Do not substitute, redesign, or create a lookalike. Caption-context images guide the story only; character references identify people only.`;
  const cleanBody = sanitizePromptBody(cleaned, productBrand, productName);
  const fixedInstructions = `${productReferenceLock}\n\n${MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE}\n\n${MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD}`;
  const availablePromptLength = Math.max(
    0,
    6000 - fixedInstructions.length - 2
  );
  const boundedPrompt = cleanBody.slice(0, availablePromptLength).trimEnd();
  return `${boundedPrompt}\n\n${fixedInstructions}`;
}

function ensureProductBrandFidelityNegativePrompt(
  prompt: string,
  productBrand?: string | null,
  productName?: string | null
): string {
  const generated = stripKnownProductIdentity(
    prompt,
    productBrand,
    productName
  ).trim();
  const availableGeneratedLength = Math.max(
    0,
    2000 - PRODUCT_BRAND_NEGATIVE_PROMPT.length - 2
  );
  const boundedGenerated = generated.slice(0, availableGeneratedLength);
  return boundedGenerated
    ? `${PRODUCT_BRAND_NEGATIVE_PROMPT}, ${boundedGenerated}`
    : PRODUCT_BRAND_NEGATIVE_PROMPT;
}

async function waitForImageTask(input: {
  request: GenerateMarketplaceSocialPostImageInput;
  task: MediaTask;
  userToken: string;
}): Promise<MediaTask> {
  const deadline = Date.now() + IMAGE_TASK_TIMEOUT_MS;
  let task = input.task;
  while (["pending", "processing"].includes(task.status)) {
    if (Date.now() > deadline) {
      throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_TIMEOUT");
    }
    await new Promise(resolve =>
      setTimeout(resolve, IMAGE_TASK_POLL_INTERVAL_MS)
    );
    task = await mediaGenerationService.getTask(
      task.id,
      input.userToken,
      mediaAuditContext(input.request)
    );
  }
  if (task.status !== "completed") {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_FAILED");
  }
  return task;
}

export async function generateMarketplaceSocialPostImage(
  input: GenerateMarketplaceSocialPostImageInput
): Promise<MarketplaceSocialPostImageResult> {
  if (
    !input.sources.some(source => source.roles?.includes("product_reference"))
  ) {
    throw new Error("MARKETPLACE_SOCIAL_IMAGE_PRODUCT_REFERENCE_REQUIRED");
  }
  const model = await resolveMarketplaceSocialPostImageModel({
    modelId: input.modelId,
    aspectRatio: input.aspectRatio,
    requiredReferenceCount: input.transparentOverlay
      ? input.sources.filter(source => source.roles?.includes("product_reference")).length
      : input.sources.length,
    transparentOverlay: input.transparentOverlay,
  });
  if (
    model.creditCost > 0 &&
    !(await hasEnoughCredits(input.userId, model.creditCost))
  ) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_INSUFFICIENT_CREDITS");
  }

  const key = reservationKey(input);
  let imageReservationCreated = false;
  let providerCompleted = false;
  let taskId: string | null = null;
  let generatedArtifact: MarketplaceSocialPostImageGeneratedArtifact | null = null;
  let reusablePrompt = input.transparentOverlay ? null : input.reusablePrompt ?? null;
  if (
    reusablePrompt &&
    !isReusablePromptSafe(
      reusablePrompt,
      input.productBrand,
      input.product.productName
    )
  ) {
    reusablePrompt = null;
  }
  let promptCreditsUsed = reusablePrompt?.creditsUsed ?? 0;
  if (model.creditCost > 0) {
    await deductCredits({
      userId: input.userId,
      tenantId: input.tenantId,
      amount: model.creditCost,
      idempotencyKey: `${key}:reserve`,
      description: `Marketplace social post image · ${input.variant} (reserved)`,
      sourceType: "media_image",
      metadata: {
        feature: "marketplace_social_post_images",
        runId: input.runId,
        batchId: input.batchId,
        variant: input.variant,
        modelId: model.modelId,
        aspectRatio: model.aspectRatio,
        type: "reservation",
      },
    });
    imageReservationCreated = true;
  }

  try {
    await reportVariantProgress({
      request: input,
      progress: 10,
      message: "กำลังสร้าง prompt ภาพโฆษณาจาก Caption และภาพอ้างอิง",
    });
    const promptSources = input.transparentOverlay
      ? input.sources.filter(source => source.roles?.includes("product_reference"))
      : input.sources;
    const basePrompt =
      reusablePrompt ??
      (await generateMarketplaceSocialImagePrompt({
        userId: input.userId,
        tenantId: input.tenantId,
        publicUrl: input.publicUrl,
        runId: input.runId,
        requestIdempotencyKey: input.requestIdempotencyKey,
        variant: input.variant,
        language: input.language,
        caption: input.caption,
        product: input.product,
        sources: promptSources,
        aspectRatio: input.aspectRatio,
        transparentOverlay: input.transparentOverlay,
      }));
    const repairInstruction = input.repairInstruction?.trim().slice(0, 500);
    const prompt = repairInstruction
      ? {
          ...basePrompt,
          imagePrompt: `${basePrompt.imagePrompt}\n\nSpecific revision request: ${repairInstruction}`,
        }
      : basePrompt;
    const imagePromptWithBrandLock = ensureProductBrandFidelity(
      prompt.imagePrompt,
      input.sources,
      input.productBrand,
      input.product.productName
    );
    const imagePrompt = input.transparentOverlay
      ? `${imagePromptWithBrandLock}\n\nVIDEO AD OVERLAY: Return a 9:16 PNG with a genuine transparent alpha channel. The artwork is only a compact bottom overlay, no taller than 30% of the full canvas, aligned to the bottom edge. Every pixel outside the isolated product/package, generic copy, and small decorative accents must remain transparent. Do not include people, a room, scenery, table, full-width backdrop, opaque panel/banner, gradient, or frame. Preserve only the product/package marks from its reference and add no logo elsewhere.`
      : imagePromptWithBrandLock;
    const negativePrompt = ensureProductBrandFidelityNegativePrompt(
      prompt.negativePrompt,
      input.productBrand,
      input.product.productName
    );
    reusablePrompt = { ...prompt, imagePrompt, negativePrompt };
    promptCreditsUsed = prompt.creditsUsed;
    const userToken = createInternalTokenFromAuth(
      { userId: input.userId, tenantId: input.tenantId },
      ["media:generate"]
    );
    const unitId = `social-post-${input.batchId}-${input.variant}`;
    const mediaRequestKey = `${key}:render`;
    const auditContext = mediaAuditContext(input);
    await reportVariantProgress({
      request: input,
      progress: 25,
      message: "กำลังส่งภาพไปสร้างและรอผลจากโมเดลภาพ",
    });
    const submittedTask = await mediaGenerationService.generateImageAsync(
      {
        // Product brand fidelity belongs in the main prompt because the
        // selected media provider may ignore the separate negativePrompt.
        prompt: imagePrompt,
        negativePrompt,
        model: model.modelId,
        strictModelSelection: true,
        numImages: 1,
        aspectRatio: model.aspectRatio,
        outputFormat: "png",
        referenceImageUrls: promptSources.map(source => source.imageUrl),
        preserveReferenceOrder: true,
        publicUrl: input.publicUrl ?? undefined,
        controlPlaneOperationKey: mediaRequestKey,
        extraParams: {
          ...(input.transparentOverlay && model.transparentBackground
            ? { [model.transparentBackground.inputKey]: model.transparentBackground.enabledValue }
            : {}),
          __auto_review_run_id: input.runId,
          __unit_id: unitId,
        },
        auditContext,
      },
      userToken
    );
    taskId = submittedTask.id;
    const completedTask = await waitForImageTask({
      request: input,
      task: submittedTask,
      userToken,
    });
    providerCompleted = true;
    let durable: Awaited<
      ReturnType<typeof ensureMarketplaceAutoReviewTaskResultDurable>
    >;
    try {
      durable = await ensureMarketplaceAutoReviewTaskResultDurable({
        tenantId: input.tenantId,
        userId: input.userId,
        task: completedTask,
      });
    } catch {
      throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE");
    }
    if (!durable?.durableUrl?.trim()) {
      throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE");
    }
    const finalImage = input.transparentOverlay
      ? await storePreparedVideoOverlay({
          tenantId: input.tenantId,
          runId: input.runId,
          batchId: input.batchId,
          variant: input.variant,
          sourceStorageKey: durable.storageKey,
        })
      : { storageKey: durable.storageKey, durableUrl: durable.durableUrl, transparencyVerified: undefined, transparencyErrorCode: undefined };
    generatedArtifact = {
      imageStorageKey: finalImage.storageKey,
      transparencyVerified: finalImage.transparencyVerified,
      transparencyErrorCode: finalImage.transparencyErrorCode,
      taskId: completedTask.id,
      modelId: model.modelId,
      aspectRatio: model.aspectRatio,
      imageCreditsUsed: model.creditCost,
      promptCreditsUsed,
      imagePrompt,
      negativePrompt,
      promptModel: prompt.model,
      promptProvider: prompt.provider,
      brandReviewStatus: "pending",
    };
    let brandReview: Awaited<ReturnType<typeof reviewMarketplaceSocialPostImageBrandMarks>>;
    try {
      brandReview = await reviewMarketplaceSocialPostImageBrandMarks({
        userId: input.userId,
        tenantId: input.tenantId,
        publicUrl: input.publicUrl,
        runId: input.runId,
        requestIdempotencyKey: input.requestIdempotencyKey,
        variant: input.variant,
        generatedImageUrl: finalImage.durableUrl,
        productReferenceUrls: input.sources
          .filter(source => source.roles?.includes("product_reference"))
          .map(source => source.imageUrl),
        productBrand: input.productBrand,
      });
    } catch {
      generatedArtifact = { ...generatedArtifact, brandReviewStatus: "unavailable" };
      throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE");
    }
    promptCreditsUsed += brandReview.creditsUsed;
    generatedArtifact = {
      ...generatedArtifact,
      promptCreditsUsed,
      brandReviewStatus: brandReview.status,
    };
    if (brandReview.status !== "pass") {
      throw new Error(
        brandReview.status === "reject"
          ? "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_REJECTED"
          : "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNCERTAIN"
      );
    }
    await reportVariantProgress({
      request: input,
      progress: 95,
      message: "บันทึกภาพสำหรับโพสต์เรียบร้อยแล้ว",
    });
    return {
      imageStorageKey: finalImage.storageKey,
      transparencyVerified: finalImage.transparencyVerified,
      transparencyErrorCode: finalImage.transparencyErrorCode,
      taskId: completedTask.id,
      modelId: model.modelId,
      aspectRatio: model.aspectRatio,
      imageCreditsUsed: model.creditCost,
      promptCreditsUsed,
      imagePrompt,
      negativePrompt,
      promptModel: prompt.model,
      promptProvider: prompt.provider,
      brandReview: { status: "pass", reason: brandReview.reason },
    };
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "name" in error &&
      error.name === "MarketplaceSocialImagePromptFailure" &&
      "creditsUsed" in error &&
      Number.isFinite(Number(error.creditsUsed)) &&
      Number(error.creditsUsed) >= 0
    ) {
      promptCreditsUsed += Number(error.creditsUsed);
    }
    if (generatedArtifact) {
      generatedArtifact = { ...generatedArtifact, promptCreditsUsed };
    }
    if (imageReservationCreated && !providerCompleted) {
      await refundCredits({
        userId: input.userId,
        tenantId: input.tenantId,
        idempotencyKey: `${key}:refund`,
        amount: model.creditCost,
        description: `Marketplace social post image refund · ${input.variant}`,
        sourceType: "media_image",
        metadata: {
          feature: "marketplace_social_post_images",
          runId: input.runId,
          batchId: input.batchId,
          variant: input.variant,
          modelId: model.modelId,
          taskId,
          type: "reservation_refund",
        },
      });
    }
    throw new MarketplaceSocialPostImageFailure(
      error instanceof Error
        ? error.message
        : "MARKETPLACE_SOCIAL_POST_IMAGE_GENERATION_FAILED",
      promptCreditsUsed,
      providerCompleted ? model.creditCost : 0,
      reusablePrompt,
      generatedArtifact
    );
  }
}

export async function reviewMarketplaceSocialPostImageArtifact(
  input: Parameters<typeof reviewMarketplaceSocialPostImageBrandMarks>[0]
) {
  return reviewMarketplaceSocialPostImageBrandMarks(input);
}
