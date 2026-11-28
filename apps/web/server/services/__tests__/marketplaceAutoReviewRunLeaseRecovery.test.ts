import { describe, expect, it } from "vitest";
import { isMarketplaceAutoReviewAdvanceClaimableForTest } from "../marketplaceAutoReviewService";

describe("marketplace Auto Review advance lease recovery", () => {
  it("allows an explicit retry to claim a run blocked pending user action", () => {
    expect(
      isMarketplaceAutoReviewAdvanceClaimableForTest("blocked_needs_user")
    ).toBe(true);
  });

  it("keeps terminal runs ineligible for advance claims", () => {
    expect(
      isMarketplaceAutoReviewAdvanceClaimableForTest("completed")
    ).toBe(false);
    expect(
      isMarketplaceAutoReviewAdvanceClaimableForTest("failed")
    ).toBe(false);
    expect(
      isMarketplaceAutoReviewAdvanceClaimableForTest("cancelled")
    ).toBe(false);
  });
});
