import { describe, expect, it } from "vitest";
import { defaultJobExecutorRegistry } from "../jobExecutorRegistry";
import { MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE } from "../marketplaceAutoReviewReelsJobContract";

describe("Marketplace Auto Review Reels job registration", () => {
  it("loads the composition service and registers its worker without a circular initialization failure", () => {
    expect(defaultJobExecutorRegistry.has(MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE, "feature-186-v1")).toBe(true);
  });
});
