import { describe, expect, it } from "vitest";
import { marketplaceAutoReviewRecoveryPriority } from "../marketplaceAutoReviewJob";

describe("marketplace Auto Review recovery scan priority", () => {
  it("always scans running continuations before paused or completed rows", () => {
    expect(marketplaceAutoReviewRecoveryPriority("running")).toBeLessThan(
      marketplaceAutoReviewRecoveryPriority("paused_error")
    );
    expect(marketplaceAutoReviewRecoveryPriority("running")).toBeLessThan(
      marketplaceAutoReviewRecoveryPriority("completed")
    );
    expect(marketplaceAutoReviewRecoveryPriority("unknown")).toBe(2);
  });
});
