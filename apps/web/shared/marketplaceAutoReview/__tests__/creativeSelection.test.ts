import { describe, expect, it } from "vitest";
import {
  resolveMarketplaceAutoReviewStorytellingStructure,
} from "../emotionalDirection";
import { isMarketplaceAutoContinuationStale } from "../autoContinuationPresentation";
import {
  canManuallyResumeMarketplaceAutoContinuation,
  marketplaceAutoContinuationFailureCopy,
} from "../autoContinuationPresentation";

describe("Auto Review creative selection", () => {
  it("chooses a direct product sales structure for product reviews when none was chosen", () => {
    expect(
      resolveMarketplaceAutoReviewStorytellingStructure({
        contentMode: "product_review",
        reviewTone: "product_sales_direct",
      })
    ).toBe("product_sales_direct_feature_demo_proof_fit_cta");
  });

  it("pairs product-education tone with a problem-to-verified-feature structure", () => {
    expect(
      resolveMarketplaceAutoReviewStorytellingStructure({
        contentMode: "product_review",
        reviewTone: "product_education",
      })
    ).toBe("product_problem_feature_solution_proof_fit");
    expect(
      resolveMarketplaceAutoReviewStorytellingStructure({
        contentMode: "product_review",
        reviewTone: "product_education",
        storytellingStructure: "aida",
      })
    ).toBe("aida");
    expect(
      resolveMarketplaceAutoReviewStorytellingStructure({
        contentMode: "product_inspired",
        reviewTone: "product_education",
      })
    ).toBeNull();
  });

  it("pairs field-demo review with an evidence-first real-world demonstration structure", () => {
    expect(
      resolveMarketplaceAutoReviewStorytellingStructure({
        contentMode: "product_review",
        reviewTone: "product_field_demo_review",
      })
    ).toBe("product_field_demo_proof_fit_cta");
    expect(
      resolveMarketplaceAutoReviewStorytellingStructure({
        contentMode: "product_review",
        reviewTone: "product_field_demo_review",
        storytellingStructure: "aida",
      })
    ).toBe("aida");
    expect(
      resolveMarketplaceAutoReviewStorytellingStructure({
        contentMode: "product_inspired",
        reviewTone: "product_field_demo_review",
      })
    ).toBeNull();
  });

  it("keeps an explicit structure and does not force sales structure for product-inspired content", () => {
    expect(
      resolveMarketplaceAutoReviewStorytellingStructure({
        contentMode: "product_review",
        reviewTone: "product_sales_direct",
        storytellingStructure: "aida",
      })
    ).toBe("aida");
    expect(
      resolveMarketplaceAutoReviewStorytellingStructure({
        contentMode: "product_inspired",
        reviewTone: "product_sales_direct",
      })
    ).toBeNull();
  });

  it("identifies a stale running continuation without treating fresh work as stalled", () => {
    const now = Date.parse("2026-12-07T07:30:00.000Z");
    expect(
      isMarketplaceAutoContinuationStale({
        status: "running",
        updatedAt: "2026-12-07T07:20:00.000Z",
        now,
      })
    ).toBe(true);
    expect(
      isMarketplaceAutoContinuationStale({
        status: "running",
        updatedAt: "2026-12-07T07:29:00.000Z",
        now,
      })
    ).toBe(false);
    expect(
      isMarketplaceAutoContinuationStale({
        status: "paused_error",
        updatedAt: "2026-12-07T07:00:00.000Z",
        now,
      })
    ).toBe(false);
  });

  it("allows a stale automatic step to resume and explains what happened", () => {
    expect(
      canManuallyResumeMarketplaceAutoContinuation({
        stage: "video_prompts",
        errorCode: "automatic_step_stalled",
      })
    ).toBe(true);
    expect(
      marketplaceAutoContinuationFailureCopy({
        stage: "video_prompts",
        errorCode: "automatic_step_stalled",
      })
    ).toMatchObject({
      safeMessage: expect.stringContaining("ไม่มีงาน Worker ที่กำลังทำงาน"),
      nextAction: expect.stringContaining("ทำต่อจาก Run เดิม"),
    });
  });
});
