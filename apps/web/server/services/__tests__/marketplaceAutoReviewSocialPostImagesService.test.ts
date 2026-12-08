import { beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";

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
    "PRODUCT BRAND FIDELITY: Preserve only brand marks visible on the supplied product reference. Do not add brand marks absent from that product.",
  MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD:
    "SOCIAL IMAGE LAYOUT GUARD: Keep the header and corners free of branding and icon marks. If ad copy is used, place only generic, unbranded plain text in the lower third.",
  generateMarketplaceSocialImagePrompt:
    mocks.generateMarketplaceSocialImagePrompt,
  reviewMarketplaceSocialPostImageBrandMarks:
    mocks.reviewMarketplaceSocialPostImageBrandMarks,
}));

import {
  MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE,
  MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD,
} from "../marketplaceAutoReviewSocialImagePromptSkillRunner";
import { generateMarketplaceSocialPostImage } from "../marketplaceAutoReviewSocialPostImagesService";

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

  it("reserves the chosen image model cost and sends every job reference with the saved caption", async () => {
    const result = await generateMarketplaceSocialPostImage(params);

    expect(result).toMatchObject({
      imageStorageKey: "marketplace-auto-review/generated.jpg",
      modelId: "image-model-a",
      aspectRatio: "4:5",
      imageCreditsUsed: 30,
      promptCreditsUsed: 15,
      brandReview: { status: "pass", reason: "No extra marks found." },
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
          "PRODUCT BRAND FIDELITY: Preserve only brand marks visible on the supplied product reference. Do not add brand marks absent from that product."
        ),
        negativePrompt: expect.stringContaining(
          "branding or icon marks in the header or corners"
        ),
        extraParams: expect.objectContaining({
          __auto_review_run_id: "mar_run_1",
          __unit_id: "social-post-social-set-1-product_reference",
        }),
      }),
      "worker-media-token"
    );
    expect(mocks.generateImageAsync.mock.calls[0][0].prompt).toContain(
      "PRODUCT REFERENCE LOCK: Reference images 1, 2 are the only source of truth for the exact product and packaging."
    );
    expect(mocks.generateImageAsync.mock.calls[0][0].negativePrompt).toContain(
      "standalone brand names, logos, or store marks outside product packaging"
    );
    expect(
      mocks.reviewMarketplaceSocialPostImageBrandMarks
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        generatedImageUrl:
          "/api/storage/files/marketplace-auto-review/generated.jpg",
        productReferenceUrls: params.sources.map(source => source.imageUrl),
      })
    );
    expect(mocks.refundCredits).not.toHaveBeenCalled();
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
    expect(providerRequest.prompt).toContain("genuine transparent alpha background");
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

  it("keeps a generated overlay artifact when brand review is temporarily unavailable", async () => {
    mocks.reviewMarketplaceSocialPostImageBrandMarks.mockRejectedValueOnce(
      new Error("vision provider connection reset")
    );

    await expect(
      generateMarketplaceSocialPostImage({
        ...params,
        aspectRatio: "9:16",
        transparentOverlay: true,
      })
    ).rejects.toMatchObject({
      name: "MarketplaceSocialPostImageFailure",
      message: "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
      generatedArtifact: {
        imageStorageKey: "marketplace-auto-review/prepared-overlay.png",
        taskId: "media-task-1",
        modelId: "image-model-a",
        aspectRatio: "9:16",
        brandReviewStatus: "unavailable",
      },
    });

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
      "PRODUCT BRAND FIDELITY: Preserve only brand marks visible on the supplied product reference. Do not add brand marks absent from that product."
    );
    expect(mocks.deductCredits).toHaveBeenCalledTimes(1);
    expect(mocks.deductCredits).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 30, sourceType: "media_image" })
    );
  });

  it("rebuilds a saved prompt that still names the brand and requests a header logo", async () => {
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

    expect(mocks.generateMarketplaceSocialImagePrompt).toHaveBeenCalledOnce();
    const submittedPrompt = mocks.generateImageAsync.mock.calls[0][0].prompt;
    expect(submittedPrompt).not.toContain("GOOJODOQ");
    expect(submittedPrompt).not.toContain("top-left");
    expect(submittedPrompt).toContain(
      MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE
    );
  });

  it("removes product brand and header-logo cues from a fresh model prompt", async () => {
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
    expect(request.prompt).not.toContain("GOOJODOQ");
    expect(request.prompt).not.toContain("Daily Cream");
    expect(request.prompt).not.toContain("top-left");
    expect(request.prompt).toContain(
      "Keep the header and corners free of branding and icon marks"
    );
    expect(request.negativePrompt).not.toContain("GOOJODOQ");
    expect(request.negativePrompt).toContain(
      "logo-like symbols outside packaging"
    );
  });

  it("rejects generated images when visual review finds an extra brand mark", async () => {
    mocks.reviewMarketplaceSocialPostImageBrandMarks.mockResolvedValueOnce({
      status: "reject",
      reason: "An extra logo is visible in the header.",
      creditsUsed: 3,
    });

    await expect(
      generateMarketplaceSocialPostImage(params)
    ).rejects.toMatchObject({
      name: "MarketplaceSocialPostImageFailure",
      message: "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_REJECTED",
      promptCreditsUsed: 15,
      imageCreditsUsed: 30,
    });
    expect(
      mocks.ensureMarketplaceAutoReviewTaskResultDurable
    ).toHaveBeenCalledOnce();
  });

  it("rejects a model without the requested portrait ratio before charging", async () => {
    mocks.dbSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [
            { aspectRatios: ["1:1", "16:9"], configJson: null },
          ],
        }),
      }),
    });

    await expect(generateMarketplaceSocialPostImage(params)).rejects.toThrow(
      "MARKETPLACE_SOCIAL_POST_IMAGE_ASPECT_RATIO_UNSUPPORTED"
    );
    expect(mocks.deductCredits).not.toHaveBeenCalled();
  });

  it("rejects a model that cannot accept every job reference before charging", async () => {
    mocks.resolveAdBannerImageModelPricing.mockResolvedValueOnce({
      modelId: "image-model-a",
      creditCost: 30,
      maxReferenceImages: 1,
      configJson: null,
    });

    await expect(generateMarketplaceSocialPostImage(params)).rejects.toThrow(
      "MARKETPLACE_SOCIAL_POST_IMAGE_REFERENCE_LIMIT"
    );
    expect(mocks.hasEnoughCredits).not.toHaveBeenCalled();
    expect(mocks.deductCredits).not.toHaveBeenCalled();
  });

  it("rejects image models with no declared portrait ratio", async () => {
    mocks.dbSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [{ aspectRatios: [], configJson: null }],
        }),
      }),
    });

    await expect(generateMarketplaceSocialPostImage(params)).rejects.toThrow(
      "MARKETPLACE_SOCIAL_POST_IMAGE_ASPECT_RATIO_UNSUPPORTED"
    );
    expect(mocks.deductCredits).not.toHaveBeenCalled();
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
