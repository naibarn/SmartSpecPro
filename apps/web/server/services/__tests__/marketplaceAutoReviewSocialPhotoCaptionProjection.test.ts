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

vi.mock("../../db", () => ({ getDb: vi.fn() }));

import { projectStagedSocialPhotoCaptionsForTest } from "../marketplaceAutoReviewStagedCheckpointRouterService";

describe("Facebook photo caption projection", () => {
  it("keeps each long-form caption and hashtags separate from Reel data", () => {
    const projected = projectStagedSocialPhotoCaptionsForTest({
      status: "completed",
      variants: {
        caption_source: {
          status: "completed",
          caption: "เรื่องราวของวันหยุดที่เริ่มจากการจัดห้องนอน",
          hashtags: ["แต่งห้องนอน", "ชุดเครื่องนอน"],
          storyAngle: "lifestyle_daily_story",
          sourceLabel: "ภาพจากต้นทาง",
          generatedAt: "2026-11-29T03:00:00.000Z",
          requestIdempotencyKey: "private-key",
          requestHash: "private-hash",
        },
        character_reference: {
          status: "completed",
          caption: "มีใครชอบดูของแต่งบ้านเล่น ๆ เหมือนกันไหม",
          hashtags: ["ของแต่งบ้าน"],
          storyAngle: "conversational_discovery",
        },
        product_reference: {
          status: "failed",
          caption: "",
          hashtags: [],
          errorCode: "provider-internal-detail",
        },
      },
    });

    expect(projected).toMatchObject({
      status: "completed",
      variants: {
        caption_source: {
          status: "completed",
          caption: "เรื่องราวของวันหยุดที่เริ่มจากการจัดห้องนอน",
          hashtags: ["แต่งห้องนอน", "ชุดเครื่องนอน"],
        },
        character_reference: {
          status: "completed",
          caption: "มีใครชอบดูของแต่งบ้านเล่น ๆ เหมือนกันไหม",
        },
        product_reference: { status: "failed", caption: "", hashtags: [] },
      },
    });
    expect(JSON.stringify(projected)).not.toContain("private-key");
    expect(JSON.stringify(projected)).not.toContain("private-hash");
    expect(JSON.stringify(projected)).not.toContain("provider-internal-detail");
  });
});
