import { describe, expect, it, vi } from "vitest";

const workerJobMocks = vi.hoisted(() => ({
  enqueue: vi.fn(),
  enqueueInTransaction: vi.fn(),
  findByIdempotencyKey: vi.fn(),
}));

vi.mock("../marketplaceAutoReviewWorkerJob", async importOriginal => {
  const actual = await importOriginal<
    typeof import("../marketplaceAutoReviewWorkerJob")
  >();
  return {
    ...actual,
    enqueueMarketplaceAutoReviewWorkerJob: workerJobMocks.enqueue,
    enqueueMarketplaceAutoReviewWorkerJobInTransaction:
      workerJobMocks.enqueueInTransaction,
    findMarketplaceAutoReviewWorkerJobByIdempotencyKey:
      workerJobMocks.findByIdempotencyKey,
  };
});

const databaseMocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../../db", () => ({ getDb: databaseMocks.getDb }));

import { assertStagedVideoPromptImageReadyForTest } from "../marketplaceAutoReviewStagedCheckpointRouterService";

describe("staged video prompt product-fidelity review", () => {
  const mismatchInput = {
    shotId: 5,
    shot: {
      imageArtifactUrl: "https://example.test/shot-5.png",
      imageArtifactHash: "image-hash-5",
      productFidelity: {
        verdict: "mismatch",
        reason: "components",
        imageArtifactHash: "image-hash-5",
      },
    },
    checkpoints: [
      {
        kind: "image_result",
        shotId: 5,
        state: "awaiting",
        contentHash: "image-hash-5",
      },
    ],
    allowAwaitingImageResult: true,
    allowProductFidelityReview: true,
  };

  it("allows a prompt to use the current image while its product-fidelity review is pending", () => {
    expect(() => assertStagedVideoPromptImageReadyForTest(mismatchInput)).not.toThrow();
  });

  it("keeps the product-fidelity hold for operations that create video media", () => {
    const renderInput = { ...mismatchInput, allowProductFidelityReview: false };
    expect(() => assertStagedVideoPromptImageReadyForTest(renderInput)).toThrow(
      "staged_product_fidelity_review_required"
    );
  });
});
