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

import { projectStagedSocialPostImagesForTest } from "../marketplaceAutoReviewStagedCheckpointRouterService";

describe("staged generated image recovery projection", () => {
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
});
