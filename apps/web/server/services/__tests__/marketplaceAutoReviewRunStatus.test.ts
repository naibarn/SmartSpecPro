import { describe, expect, it } from "vitest";
import {
  isMarketplaceAutoReviewAdvanceClaimableForTest,
  isMarketplaceAutoReviewRunAutoScannableForTest,
} from "../marketplaceAutoReviewService";

describe("Marketplace Auto Review user-blocked run status", () => {
  it("leaves input-change blocks out of automatic scans but permits explicit resume", () => {
    expect(
      isMarketplaceAutoReviewRunAutoScannableForTest("blocked_needs_user")
    ).toBe(false);
    expect(
      isMarketplaceAutoReviewAdvanceClaimableForTest("blocked_needs_user")
    ).toBe(true);
    expect(isMarketplaceAutoReviewRunAutoScannableForTest("running")).toBe(
      true
    );
  });
});
