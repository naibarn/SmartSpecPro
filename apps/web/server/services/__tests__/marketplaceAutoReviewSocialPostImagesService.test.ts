import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { Readable } from "node:stream";
import { createHash } from "node:crypto";

const mocks = vi.hoisted(() => ({
  hasEnoughCredits: vi.fn(),
  deductCredits: vi.fn(),
  refundCredits: vi.fn(),
  resolveEnabledMediaModelSelection: vi.fn(),
  resolveAdBannerImageModelPricing: vi.fn(),
  dbSelect: vi.fn(),
  createInternalTokenFromAuth: vi.fn(),
  generateImageAsync: vi.fn(),
  getTask: vi.fn(),
  ensureMarketplaceAutoReviewTaskResultDurable: vi.fn(),
  generateMarketplaceSocialImagePrompt: vi.fn(),
  reviewMarketplaceSocialPostImageBrandMarks: vi.fn(),
  storagePut: vi.fn(),
  storageStreamFile: vi.fn(),
  prepareMarketplaceAutoReviewVideoOverlayPng: vi.fn(),
}));

vi.mock("../creditService", () => ({
  hasEnoughCredits: mocks.hasEnoughCredits,
  deductCredits: mocks.deductCredits,
  refundCredits: mocks.refundCredits,
}));
vi.mock("../enabledMediaModelSelection", () => ({
  resolveEnabledMediaModelSelection: mocks.resolveEnabledMediaModelSelection,
}));
vi.mock("../verticalDramaAdBanner", () => ({
  resolveAdBannerImageModelPricing: mocks.resolveAdBannerImageModelPricing,
}));
vi.mock("../../db", () => ({
  db: { select: mocks.dbSelect },
}));
vi.mock("../../storage", () => ({
  storagePut: mocks.storagePut,
  storageStreamFile: mocks.storageStreamFile,
}));
vi.mock("../../../drizzle/schema", () => ({
  mediaModels: {
    aspectRatios: "aspectRatios",
    configJson: "configJson",
    modelId: "modelId",
  },
}));
vi.mock("../../_core/tokens", () => ({
  createInternalTokenFromAuth: mocks.createInternalTokenFromAuth,
}));
vi.mock("../mediaGenerationService", () => ({
  mediaGenerationService: {
    generateImageAsync: mocks.generateImageAsync,
    getTask: mocks.getTask,
  },
}));
vi.mock("../marketplaceAutoReviewMediaAssetService", () => ({
  ensureMarketplaceAutoReviewTaskResultDurable:
    mocks.ensureMarketplaceAutoReviewTaskResultDurable,
}));
vi.mock("../marketplaceAutoReviewVideoOverlayImage", () => ({
  prepareMarketplaceAutoReviewVideoOverlayPng:
    mocks.prepareMarketplaceAutoReviewVideoOverlayPng,
}));
vi.mock("../marketplaceAutoReviewSocialImagePromptSkillRunner", () => ({
  MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE:
    "PRODUCT REFERENCE FIDELITY: Preserve the product and its printed label exactly as shown in the supplied reference.",
  MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD:
    "SOCIAL IMAGE LAYOUT GUARD: Keep space for the supplied ad copy without adding extra text.",
  MARKETPLACE_SOCIAL_VIDEO_IMAGE_BRAND_FIDELITY_DIRECTIVE:
    "VIDEO IMAGE BRAND FIDELITY: Preserve the referenced product marks.",
  MARKETPLACE_SOCIAL_VIDEO_IMAGE_LAYOUT_GUARD:
    "VIDEO IMAGE LAYOUT GUARD: Keep the overlay transparent outside the artwork.",
  marketplaceSocialImageBaseVariant: (variant: string) => {
    if (!variant.startsWith("carousel_")) return variant;
    const slide = Number(variant.slice("carousel_".length));
    return ["caption_source", "character_reference", "product_reference"][(slide - 1) % 3] ?? "caption_source";
  },
  generateMarketplaceSocialImagePrompt:
    mocks.generateMarketplaceSocialImagePrompt,
  reviewMarketplaceSocialPostImageBrandMarks:
    mocks.reviewMarketplaceSocialPostImageBrandMarks,
}));

import {
  MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE,
  MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD,
} from "../marketplaceAutoReviewSocialImagePromptSkillRunner";
import {
  generateMarketplaceSocialPostImage,
  isMarketplaceSocialPostAdCopySafe,
  resolveMarketplaceSocialPostImageModel,
} from "../marketplaceAutoReviewSocialPostImagesService";

const params = {
  userId: 7,
  tenantId: "tenant-a",
  runId: "mar_run_1",
  batchId: "social-set-1",
  requestIdempotencyKey: "social-image-request-1",
  modelId: "image-model-a",
  aspectRatio: "4:5" as const,
  variant: "product_reference" as const,
  language: "th" as const,
  caption: "ครีมบำรุงผิวสำหรับทุกวัน",
  product: {
    productName: "Daily Cream",
    description: "Light moisturizer",
    specs: { size: "30 ml" },
  },
  sources: [
    {
      label: "Daily Cream main image",
      imageUrl: "https://media.example.test/product.jpg",
      roles: ["product_reference" as const],
    },
    {
      label: "Daily Cream detail image",
      imageUrl: "https://media.example.test/product-detail.jpg",
      roles: ["product_reference" as const],
    },
  ],
};

describe("Facebook image ad copy safeguards", () => {
  const safeCopy = {
    headline: "ดูรายละเอียดสินค้าก่อนเลือกให้ตรงกับการใช้งาน",
    supporting: "รายละเอียดสินค้าช่วยให้พิจารณารูปแบบและการใช้งานได้ชัดเจนขึ้น ก่อนเลือกให้เข้ากับสิ่งที่กำลังมองหา",
    points: [
      "ข้อมูลอธิบายส่วนประกอบและรูปแบบที่เห็นจากสินค้าอ้างอิง",
      "เลือกอ่านรายละเอียดการใช้งานเพื่อเทียบกับความต้องการในแต่ละวัน",
    ],
    cta: "อ่านข้อมูลสินค้าเพิ่มเติมก่อนตัดสินใจเลือก",
  };

  it("accepts factual copy within each image field's character limit", () => {
    expect(isMarketplaceSocialPostAdCopySafe(safeCopy)).toBe(true);
  });

  it.each([
    "สินค้าเพียง 99 บาท",
    "ลดราคาโปรโมชั่นวันนี้",
    "เห็นผลทันที รับประกัน",
  ])("rejects prohibited claim language: %s", prohibitedText => {
    expect(isMarketplaceSocialPostAdCopySafe({
      ...safeCopy,
      supporting: prohibitedText,
    })).toBe(false);
  });
});

describe("marketplace social post image generation billing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasEnoughCredits.mockResolvedValue(true);
    mocks.deductCredits.mockResolvedValue({});
    mocks.refundCredits.mockResolvedValue({});
    mocks.resolveEnabledMediaModelSelection.mockResolvedValue({
      ok: true,
      modelId: "image-model-a",
    });
    mocks.resolveAdBannerImageModelPricing.mockResolvedValue({
      modelId: "image-model-a",
      creditCost: 30,
      maxReferenceImages: 2,
      configJson: null,
    });
    mocks.dbSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [
            { aspectRatios: ["4:5", "9:16"], configJson: null },
          ],
        }),
      }),
    });
    mocks.createInternalTokenFromAuth.mockReturnValue("worker-media-token");
    mocks.generateImageAsync.mockResolvedValue({
      id: "media-task-1",
      mediaType: "image",
      status: "completed",
      resultUrl: "https://provider.example.test/generated.jpg",
    });
    mocks.getTask.mockResolvedValue({
      id: "media-task-1",
      mediaType: "image",
      status: "completed",
      resultUrl: "https://provider.example.test/generated.jpg",
    });
    mocks.ensureMarketplaceAutoReviewTaskResultDurable.mockResolvedValue({
      durableUrl: "/api/storage/files/marketplace-auto-review/generated.jpg",
      storageKey: "marketplace-auto-review/generated.jpg",
      task: { id: "media-task-1" },
    });
    mocks.storageStreamFile.mockResolvedValue({
      stream: Readable.from([Buffer.from("provider-png")]),
      contentType: "image/png",
      totalLength: Buffer.byteLength("provider-png"),
      isPartial: false,
    });
    mocks.storagePut.mockResolvedValue({
      key: "marketplace-auto-review/prepared-overlay.png",
    });
    mocks.prepareMarketplaceAutoReviewVideoOverlayPng.mockResolvedValue(
      Buffer.from("prepared-transparent-png")
    );
    mocks.generateMarketplaceSocialImagePrompt.mockResolvedValue({
      imagePrompt: "Portrait studio photograph of the referenced product.",
      negativePrompt: "added text, watermark",
      model: "vision-model-a",
      provider: "openrouter",
      creditsUsed: 12,
    });
    mocks.reviewMarketplaceSocialPostImageBrandMarks.mockResolvedValue({
      status: "pass",
      reason: "No extra marks found.",
      creditsUsed: 3,
    });
  });

  it("attempts image generation even when model metadata omits the selected ratio or reference capacity", async () => {
    mocks.resolveAdBannerImageModelPricing.mockResolvedValue({
      modelId: "image-model-a",
      creditCost: 30,
      maxReferenceImages: 0,
      configJson: null,
    });
    mocks.dbSelect.mockReturnValue({
      from: () => ({ where: () => ({ limit: async () => [{ aspectRatios: [], configJson: null }] }) }),
    });

    await expect(resolveMarketplaceSocialPostImageModel({
      modelId: "image-model-a",
      aspectRatio: "9:16",
      transparentOverlay: true,
    })).resolves.toMatchObject({
      modelId: "image-model-a",
      aspectRatio: "9:16",
      creditCost: 30,
    });
  });

  it("reserves the chosen image model cost and sends every job reference with the saved caption", async () => {
    const result = await generateMarketplaceSocialPostImage(params);

    expect(result).toMatchObject({
      imageStorageKey: "marketplace-auto-review/generated.jpg",
      modelId: "image-model-a",
      aspectRatio: "4:5",
      imageCreditsUsed: 30,
      promptCreditsUsed: 15,
      brandReview: { status: "pass" },
    });
    expect(mocks.hasEnoughCredits).toHaveBeenCalledWith(7, 30);
    expect(mocks.deductCredits).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 30,
        tenantId: "tenant-a",
        sourceType: "media_image",
        idempotencyKey: expect.stringContaining(
          "marketplace-social-post-image:"
        ),
      })
    );
    expect(mocks.generateMarketplaceSocialImagePrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        caption: params.caption,
        variant: "product_reference",
        sources: params.sources,
      })
    );
    expect(mocks.generateImageAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "image-model-a",
        strictModelSelection: true,
        numImages: 1,
        aspectRatio: "4:5",
        referenceImageUrls: params.sources.map(source => source.imageUrl),
        preserveReferenceOrder: true,
        prompt: expect.stringContaining(
          "Do not rewrite, replace, remove, invent, redraw, or reposition anything on the product or its packaging"
        ),
        negativePrompt: expect.stringContaining("altered product labels"),
        extraParams: expect.objectContaining({
          __auto_review_run_id: "mar_run_1",
          __unit_id: "social-post-social-set-1-product_reference",
        }),
      }),
      "worker-media-token"
    );
    expect(mocks.generateImageAsync.mock.calls[0][0].prompt).toContain(
      "PRODUCT REFERENCE LOCK: Reference images 1, 2 are the only source of truth for the exact physical product and any packaging shown."
    );
    expect(mocks.generateImageAsync.mock.calls[0][0].prompt).toContain(
      "PRODUCT LABEL LOCK: Keep all printed product and packaging labels exactly as shown in the reference image"
    );
    expect(mocks.reviewMarketplaceSocialPostImageBrandMarks).toHaveBeenCalledOnce();
    expect(mocks.refundCredits).not.toHaveBeenCalled();
  });

  it("appends a free-text repair instruction to the image provider prompt", async () => {
    await generateMarketplaceSocialPostImage({
      ...params,
      requestIdempotencyKey: "social-image-repair-request",
      repairInstruction: "แก้ไขเป็นเด็กใส่เสื้อยืดคอกลม",
    });

    expect(mocks.generateImageAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining(
          "Specific revision request: แก้ไขเป็นเด็กใส่เสื้อยืดคอกลม"
        ),
        referenceImageUrls: params.sources.map(source => source.imageUrl),
      }),
      "worker-media-token"
    );
  });

  it.each([
    ["caption_source", "ATTRACTION / STORY-LED"],
    ["character_reference", "DESIRE / LIFESTYLE-LED"],
    ["product_reference", "CONVERSION / PRODUCT-DETAIL-LED"],
  ] as const)("still submits the %s image when optional prompt writing is unavailable", async (variant, angle) => {
    mocks.generateMarketplaceSocialImagePrompt.mockRejectedValueOnce(
      new Error("prompt model unavailable"),
    );

    const result = await generateMarketplaceSocialPostImage({
      ...params,
      variant,
    });

    expect(result).toMatchObject({
      imageStorageKey: "marketplace-auto-review/generated.jpg",
      promptModel: "social-image-prompt-fallback-v1",
      promptProvider: "deterministic-fallback",
    });
    expect(mocks.generateImageAsync).toHaveBeenCalledOnce();
    expect(mocks.generateImageAsync.mock.calls[0][0].prompt).toContain(angle);
    expect(mocks.generateImageAsync.mock.calls[0][0].prompt).toContain(
      MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE,
    );
    expect(mocks.refundCredits).not.toHaveBeenCalled();
  });

  it("submits and records a square social post image when 1:1 is selected", async () => {
    mocks.dbSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [
            { aspectRatios: ["1:1", "4:5", "9:16"], configJson: null },
          ],
        }),
      }),
    });
    const result = await generateMarketplaceSocialPostImage({
      ...params,
      aspectRatio: "1:1",
    });

    expect(result).toMatchObject({
      aspectRatio: "1:1",
      imageStorageKey: "marketplace-auto-review/generated.jpg",
    });
    expect(mocks.generateImageAsync).toHaveBeenCalledWith(
      expect.objectContaining({ aspectRatio: "1:1" }),
      "worker-media-token"
    );
    expect(mocks.generateMarketplaceSocialImagePrompt).toHaveBeenCalledWith(
      expect.objectContaining({ aspectRatio: "1:1" })
    );
  });

  it("creates transparent overlays with the selected image model without requiring provider-native alpha support", async () => {
    const overlayModelId = "image-model-a";
    const result = await generateMarketplaceSocialPostImage({
      ...params,
      modelId: overlayModelId,
      aspectRatio: "9:16",
      transparentOverlay: true,
    });

    expect(result).toMatchObject({
      modelId: overlayModelId,
      aspectRatio: "9:16",
      imageStorageKey: "marketplace-auto-review/prepared-overlay.png",
    });
    const providerRequest = mocks.generateImageAsync.mock.calls[0][0];
    expect(providerRequest).toMatchObject({
      model: overlayModelId,
      aspectRatio: "9:16",
      outputFormat: "png",
      referenceImageUrls: params.sources.map(source => source.imageUrl),
    });
    expect(providerRequest.prompt).toContain("genuine transparent alpha channel");
    expect(providerRequest.extraParams).not.toHaveProperty("background");
    expect(mocks.prepareMarketplaceAutoReviewVideoOverlayPng).toHaveBeenCalledOnce();
    expect(mocks.storagePut).toHaveBeenCalledWith(
      expect.stringContaining(".png"),
      Buffer.from("prepared-transparent-png"),
      "image/png"
    );
  });

  it("requires an actual product reference before reserving image credits", async () => {
    await expect(
      generateMarketplaceSocialPostImage({
        ...params,
        sources: params.sources.map(source => ({
          ...source,
          roles: ["caption_context" as const],
        })),
      })
    ).rejects.toThrow("MARKETPLACE_SOCIAL_IMAGE_PRODUCT_REFERENCE_REQUIRED");

    expect(mocks.deductCredits).not.toHaveBeenCalled();
    expect(mocks.generateImageAsync).not.toHaveBeenCalled();
  });

  it("refunds the reserved image credits when the provider reports failure", async () => {
    mocks.generateImageAsync.mockResolvedValueOnce({
      id: "media-task-1",
      mediaType: "image",
      status: "failed",
      resultUrl: null,
    });

    await expect(
      generateMarketplaceSocialPostImage(params)
    ).rejects.toMatchObject({
      message: "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_FAILED",
      promptCreditsUsed: 12,
      imageCreditsUsed: 0,
      reusablePrompt: {
        imagePrompt: expect.stringContaining(
          "Portrait studio photograph of the referenced product."
        ),
        model: "vision-model-a",
        provider: "openrouter",
      },
    });
    expect(mocks.refundCredits).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 30, sourceType: "media_image" })
    );
  });

  it("keeps waiting for a provider task that completes after 15 minutes", async () => {
    vi.useFakeTimers();
    const startedAt = Date.now();
    const taskEvents: string[] = [];
    mocks.generateImageAsync.mockResolvedValueOnce({
      id: "slow-media-task",
      mediaType: "image",
      status: "processing",
      resultUrl: null,
    });
    mocks.getTask.mockImplementation(async () => {
      taskEvents.push("polled");
      return {
        id: "slow-media-task",
        mediaType: "image",
        status:
          Date.now() - startedAt >= 17 * 60_000 ? "completed" : "processing",
        resultUrl:
          Date.now() - startedAt >= 17 * 60_000
            ? "https://provider.example.test/slow-generated.jpg"
            : null,
      };
    });

    try {
      const generation = generateMarketplaceSocialPostImage({
        ...params,
        onProviderTaskCreated: async taskId => {
          taskEvents.push(`saved:${taskId}`);
        },
      });
      const result = expect(generation).resolves.toMatchObject({
        imageStorageKey: "marketplace-auto-review/generated.jpg",
        taskId: "slow-media-task",
      });
      await vi.advanceTimersByTimeAsync(18 * 60_000);
      await result;
      expect(mocks.refundCredits).not.toHaveBeenCalled();
      expect(taskEvents[0]).toBe("saved:slow-media-task");
    } finally {
      vi.useRealTimers();
    }
  });

  it("retains the submitted task and reserved credits when the extended wait expires", async () => {
    vi.useFakeTimers();
    mocks.generateImageAsync.mockResolvedValueOnce({
      id: "slow-media-task",
      mediaType: "image",
      status: "processing",
      resultUrl: null,
    });
    mocks.getTask.mockResolvedValue({
      id: "slow-media-task",
      mediaType: "image",
      status: "processing",
      resultUrl: null,
    });

    try {
      const generation = generateMarketplaceSocialPostImage(params);
      const failure = expect(generation).rejects.toMatchObject({
        message: "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_TIMEOUT",
        providerTaskId: "slow-media-task",
        failureStage: "provider_polling",
      });
      await vi.advanceTimersByTimeAsync(46 * 60_000);
      await failure;
      expect(mocks.refundCredits).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("resumes an existing provider task instead of submitting a duplicate", async () => {
    mocks.getTask.mockResolvedValueOnce({
      id: "slow-media-task",
      mediaType: "image",
      status: "completed",
      resultUrl: "https://provider.example.test/slow-generated.jpg",
    });

    const result = await generateMarketplaceSocialPostImage({
      ...params,
      requestIdempotencyKey: "social-image-retry-2",
      reusablePrompt: {
        imagePrompt: "Previously saved image prompt",
        negativePrompt: "watermark",
        model: "vision-model-a",
        provider: "openrouter",
        creditsUsed: 12,
      },
      resumeProviderTask: {
        taskId: "slow-media-task",
        requestIdempotencyKey: "social-image-original-1",
      },
    });

    expect(result.taskId).toBe("slow-media-task");
    expect(mocks.getTask).toHaveBeenCalledWith(
      "slow-media-task",
      "worker-media-token",
      expect.any(Object)
    );
    expect(mocks.generateImageAsync).not.toHaveBeenCalled();
    expect(mocks.hasEnoughCredits).not.toHaveBeenCalled();
    expect(mocks.deductCredits).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: `marketplace-social-post-image:${createHash("sha256")
          .update(
            `tenant-a\nmar_run_1\nsocial-set-1\nsocial-image-original-1\nproduct_reference`
          )
          .digest("hex")}:reserve`,
        amount: 30,
      })
    );
  });

  it("retries transient provider polling errors while the image task is active", async () => {
    vi.useFakeTimers();
    mocks.generateImageAsync.mockResolvedValueOnce({
      id: "slow-media-task",
      mediaType: "image",
      status: "processing",
      resultUrl: null,
    });
    mocks.getTask
      .mockRejectedValueOnce(new Error("HTTP 503 upstream temporarily unavailable"))
      .mockResolvedValueOnce({
        id: "slow-media-task",
        mediaType: "image",
        status: "completed",
        resultUrl: "https://provider.example.test/slow-generated.jpg",
      });

    try {
      const generation = generateMarketplaceSocialPostImage(params);
      const result = expect(generation).resolves.toMatchObject({
        taskId: "slow-media-task",
      });
      await vi.advanceTimersByTimeAsync(30_000);
      await result;
      expect(mocks.getTask).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a completed provider image as unavailable when durable storage fails", async () => {
    mocks.ensureMarketplaceAutoReviewTaskResultDurable.mockRejectedValueOnce(
      new Error("temporary storage transfer failure")
    );

    await expect(
      generateMarketplaceSocialPostImage(params)
    ).rejects.toMatchObject({
      message: "MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE",
      promptCreditsUsed: 12,
      imageCreditsUsed: 30,
    });

    expect(mocks.refundCredits).not.toHaveBeenCalled();
    expect(
      mocks.ensureMarketplaceAutoReviewTaskResultDurable
    ).toHaveBeenCalledOnce();
  });

  it("does not run automatic brand review before returning a generated overlay", async () => {


    const result = await generateMarketplaceSocialPostImage({
      ...params,
      aspectRatio: "9:16",
      transparentOverlay: true,
    });

    expect(result).toMatchObject({
      imageStorageKey: "marketplace-auto-review/prepared-overlay.png",
      brandReview: { status: "not_run" },
    });
    expect(mocks.reviewMarketplaceSocialPostImageBrandMarks).not.toHaveBeenCalled();
    expect(mocks.prepareMarketplaceAutoReviewVideoOverlayPng).toHaveBeenCalledOnce();
    expect(mocks.storagePut).toHaveBeenCalledOnce();
    expect(mocks.refundCredits).not.toHaveBeenCalled();
  });

  it("reuses the saved prompt for a provider retry without running the prompt skill again", async () => {
    const reusablePrompt = {
      imagePrompt: [
        "Portrait studio photograph of the referenced product.",
        MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE,
        MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD,
      ].join("\n\n"),
      negativePrompt: "added text, watermark",
      model: "vision-model-a",
      provider: "openrouter",
      creditsUsed: 12,
    };

    const result = await generateMarketplaceSocialPostImage({
      ...params,
      requestIdempotencyKey: "social-image-retry-1",
      reusablePrompt,
    });

    expect(result.promptCreditsUsed).toBe(15);
    expect(mocks.generateMarketplaceSocialImagePrompt).not.toHaveBeenCalled();
    expect(mocks.generateImageAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining(
          "Portrait studio photograph of the referenced product."
        ),
      }),
      "worker-media-token"
    );
    expect(mocks.generateImageAsync.mock.calls[0][0].prompt).toContain(
      "PRODUCT REFERENCE FIDELITY: Preserve the product and its printed label exactly as shown in the supplied reference."
    );
    expect(mocks.deductCredits).toHaveBeenCalledTimes(1);
    expect(mocks.deductCredits).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 30, sourceType: "media_image" })
    );
  });

  it("removes a stale request to add a logo while preserving the product label", async () => {
    const stalePrompt = {
      imagePrompt: [
        "Add a GOOJODOQ logo in the top-left header above the generic headline.",
        MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE,
        MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD,
      ].join("\n\n"),
      negativePrompt: "watermark",
      model: "vision-model-a",
      provider: "openrouter",
      creditsUsed: 12,
    };

    await generateMarketplaceSocialPostImage({
      ...params,
      requestIdempotencyKey: "social-image-legacy-prompt-retry",
      productBrand: "GOOJODOQ",
      reusablePrompt: stalePrompt,
    });

    expect(mocks.generateMarketplaceSocialImagePrompt).not.toHaveBeenCalled();
    const submittedPrompt = mocks.generateImageAsync.mock.calls[0][0].prompt;
    expect(submittedPrompt).not.toContain("Add a GOOJODOQ logo");
    expect(submittedPrompt).not.toContain("top-left header");
    expect(submittedPrompt).toContain("PRODUCT LABEL LOCK");
  });

  it("removes a fresh request to add a logo and keeps the exact product reference", async () => {
    mocks.generateMarketplaceSocialImagePrompt.mockResolvedValueOnce({
      imagePrompt:
        "A Daily Cream product lifestyle photo showing the GOOJODOQ Y-Fold cover. Add a GOOJODOQ logo in the top-left header above the generic headline.",
      negativePrompt: "GOOJODOQ logo, watermark",
      model: "vision-model-a",
      provider: "openrouter",
      creditsUsed: 12,
    });

    await generateMarketplaceSocialPostImage({
      ...params,
      requestIdempotencyKey: "social-image-brand-firewall",
      productBrand: "GOOJODOQ",
    });

    const request = mocks.generateImageAsync.mock.calls[0][0];
    expect(request.prompt).toContain("GOOJODOQ");
    expect(request.prompt).toContain("Daily Cream");
    expect(request.prompt).not.toContain("logo");
    expect(request.prompt).not.toContain("top-left");
    expect(request.prompt).toContain("printed label text, and printed graphics exactly as shown");
    expect(request.negativePrompt).not.toContain("GOOJODOQ");
    expect(request.negativePrompt).not.toContain("logo");
    expect(request.negativePrompt).toContain("altered product labels");
  });

  it("clears an isolated mark, preserves product pixels and reviews the cleaned file", async () => {
    const data = Buffer.alloc(100 * 100 * 3, 200);
    data.fill(0, 10 * 300, 14 * 300);
    data.fill(42, 60 * 300);
    const png = await sharp(data, { raw: { width: 100, height: 100, channels: 3 } }).png().toBuffer();
    mocks.storageStreamFile.mockResolvedValueOnce({ stream: Readable.from([png]), contentType: "image/png" });
    mocks.storagePut.mockImplementationOnce(async key => ({ key }));
    mocks.reviewMarketplaceSocialPostImageBrandMarks.mockResolvedValueOnce({
      status: "reject", creditsUsed: 3, externalMarks: [[100, 100, 300, 140]],
      protectedProducts: [[300, 600, 900, 990]],
    });
    const result = await generateMarketplaceSocialPostImage(params);
    expect(result.imageStorageKey).toContain("-clean-");
    expect(result.promptCreditsUsed).toBe(18);
    expect(mocks.reviewMarketplaceSocialPostImageBrandMarks).toHaveBeenCalledTimes(2);
    const pixels = await sharp(mocks.storagePut.mock.calls[0][1]).raw().toBuffer();
    expect(pixels[11 * 300 + 60]).toBe(200);
    expect(pixels.subarray(60 * 300)).toEqual(data.subarray(60 * 300));
  });

  it.each(["reject", "uncertain", "unavailable"])("withholds the image when review returns %s", async status => {
    if (status === "unavailable") {
      mocks.reviewMarketplaceSocialPostImageBrandMarks.mockRejectedValueOnce(new Error("offline"));
    } else {
      mocks.reviewMarketplaceSocialPostImageBrandMarks.mockResolvedValueOnce({ status, creditsUsed: 3 });
    }
    await expect(generateMarketplaceSocialPostImage(params)).rejects.toMatchObject({
      failureStage: "brand_review",
      generatedArtifact: null,
      promptCreditsUsed: status === "unavailable" ? 12 : 15,
      imageCreditsUsed: 30,
    });
  });

  it("maps an unsupported portrait ratio to the nearest ratio listed by the selected model", async () => {
    mocks.dbSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [
            { aspectRatios: ["1:1", "3:4", "9:16"], configJson: null },
          ],
        }),
      }),
    });

    await expect(generateMarketplaceSocialPostImage(params)).resolves.toMatchObject({
      imageStorageKey: "marketplace-auto-review/generated.jpg",
      aspectRatio: "3:4",
    });
    expect(mocks.generateImageAsync).toHaveBeenCalledWith(
      expect.objectContaining({ aspectRatio: "3:4" }),
      "worker-media-token",
    );
  });

  it("sends every job reference when model metadata lists a smaller reference limit", async () => {
    mocks.resolveAdBannerImageModelPricing.mockResolvedValueOnce({
      modelId: "image-model-a",
      creditCost: 30,
      maxReferenceImages: 1,
      configJson: null,
    });

    await expect(generateMarketplaceSocialPostImage(params)).resolves.toMatchObject({
      imageStorageKey: "marketplace-auto-review/generated.jpg",
    });
    expect(mocks.generateImageAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        referenceImageUrls: params.sources.map(source => source.imageUrl),
      }),
      "worker-media-token",
    );
  });

  it("does not block generation when a model has no declared portrait ratio", async () => {
    mocks.dbSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [{ aspectRatios: [], configJson: null }],
        }),
      }),
    });

    await expect(generateMarketplaceSocialPostImage(params)).resolves.toMatchObject({
      imageStorageKey: "marketplace-auto-review/generated.jpg",
    });
    expect(mocks.generateImageAsync).toHaveBeenCalledOnce();
  });

  it("rejects a disabled or substituted image model before charging", async () => {
    mocks.resolveEnabledMediaModelSelection.mockResolvedValueOnce({
      ok: true,
      modelId: "substitute-model",
    });

    await expect(generateMarketplaceSocialPostImage(params)).rejects.toThrow(
      "MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_UNAVAILABLE"
    );
    expect(mocks.resolveEnabledMediaModelSelection).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedModel: "image-model-a",
        allowSubstitution: false,
      })
    );
    expect(mocks.deductCredits).not.toHaveBeenCalled();
  });
});
