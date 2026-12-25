import { describe, expect, it, vi } from "vitest";

vi.mock("../../db", () => ({ getDb: vi.fn() }));
vi.mock("../marketplaceAutoReviewWorkerJob", async importOriginal => {
  const actual =
    await importOriginal<typeof import("../marketplaceAutoReviewWorkerJob")>();
  return {
    ...actual,
    enqueueMarketplaceAutoReviewWorkerJob: vi.fn(),
    enqueueMarketplaceAutoReviewWorkerJobInTransaction: vi.fn(),
    findMarketplaceAutoReviewWorkerJobByIdempotencyKey: vi.fn(),
  };
});

import {
  isStagedSocialImageAutoRetryableForTest,
  projectStagedSocialPostImagesForTest,
} from "../marketplaceAutoReviewStagedCheckpointRouterService";

describe("staged generated image recovery projection", () => {
  it("preserves the selected square ratio in saved image state", () => {
    const projected = projectStagedSocialPostImagesForTest({
      batchId: "batch-square",
      requestHash: "request-hash-square",
      modelId: "image-model-a",
      aspectRatio: "1:1",
      status: "completed",
      variants: {
        caption_source: {
          status: "completed",
          imageStorageKey:
            "marketplace-auto-review/tenant-1/run-1/media/image/social-post-batch-caption_source-" +
            "b".repeat(64) +
            ".png",
        },
      },
    });

    expect(projected.aspectRatio).toBe("1:1");
    expect(projected.postImageMode).toBe("three_variants");
    expect(projected.carouselTotal).toBeNull();
  });

  it("recovers legacy carousel size and honors a newer ad selection in a mixed batch", () => {
    const batch = {
      batchId: "saved",
      variants: { carousel_5: { status: "completed" } },
    };
    expect(projectStagedSocialPostImagesForTest(batch)).toMatchObject({
      postImageMode: "carousel", carouselTotal: 5,
    });
    expect(projectStagedSocialPostImagesForTest({
      ...batch, postImageMode: "three_variants", carouselTotal: 5,
    })).toMatchObject({ postImageMode: "three_variants", carouselTotal: null });
  });

  it.each([
    "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_FAILED",
    "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_TIMEOUT",
    "MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE",
    "SOCIAL_POST_IMAGE_GENERATION_FAILED",
  ])("automatically retries recoverable image failure %s", errorCode => {
    expect(isStagedSocialImageAutoRetryableForTest(errorCode, 1)).toBe(true);
    expect(isStagedSocialImageAutoRetryableForTest(errorCode, 2)).toBe(true);
    expect(isStagedSocialImageAutoRetryableForTest(errorCode, 3)).toBe(false);
  });

  it("does not retry configuration or credit errors that need user action", () => {
    expect(
      isStagedSocialImageAutoRetryableForTest(
        "MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_UNAVAILABLE",
        1
      )
    ).toBe(false);
    expect(
      isStagedSocialImageAutoRetryableForTest(
        "MARKETPLACE_SOCIAL_POST_IMAGE_INSUFFICIENT_CREDITS",
        1
      )
    ).toBe(false);
  });

  it("keeps a saved overlay visible while brand review is required or running", () => {
    const imageStorageKey =
      "marketplace-auto-review/tenant-1/run-1/media/image/social-post-batch-caption_source-" +
      "a".repeat(64) +
      ".png";

    const projected = projectStagedSocialPostImagesForTest({
      batchId: "batch-1",
      requestHash: "request-hash-1",
      modelId: "image-model-a",
      aspectRatio: "9:16",
      status: "review_required",
      variants: {
        caption_source: {
          status: "running",
          imageStorageKey,
          reviewRequested: true,
          errorCode: "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
        },
      },
    });

    expect(projected.variants.caption_source).toMatchObject({
      status: "review_required",
      imageUrl: `/api/storage/files/${imageStorageKey}`,
      reviewRequested: true,
      errorCode: "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
    });
    expect(projected.status).toBe("review_required");
  });

  it("does not expose a review-required state without a stored image", () => {
    const projected = projectStagedSocialPostImagesForTest({
      batchId: "batch-1",
      requestHash: "request-hash-1",
      modelId: "image-model-a",
      aspectRatio: "9:16",
      status: "failed",
      variants: {
        caption_source: {
          status: "review_required",
          errorCode: "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
        },
      },
    });

    expect(projected.variants.caption_source).toMatchObject({
      status: "failed",
      imageUrl: null,
      errorCode: "SOCIAL_POST_IMAGE_STORAGE_KEY_INVALID",
    });
  });

  it("preserves a safe generation failure stage for diagnosis", () => {
    const projected = projectStagedSocialPostImagesForTest({
      batchId: "batch-1",
      requestHash: "request-hash-1",
      modelId: "image-model-a",
      aspectRatio: "4:5",
      status: "failed",
      variants: {
        product_reference: {
          status: "failed",
          errorCode: "SOCIAL_POST_IMAGE_GENERATION_FAILED",
          failureStage: "prompt_generation",
        },
      },
    });

    expect(projected.variants.product_reference).toMatchObject({
      errorCode: "SOCIAL_POST_IMAGE_GENERATION_FAILED",
      failureStage: "prompt_generation",
    });
  });
});
