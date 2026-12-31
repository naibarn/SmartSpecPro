import { describe, expect, it } from "vitest";
import {
  normalizeMarketplaceAutoReviewContentMode,
  normalizeMarketplaceAutoReviewTipsKnowledgeConfig,
} from "./emotionalDirection";

describe("Tips & Knowledge Commerce settings", () => {
  it("recognizes the new mode without changing the existing modes", () => {
    expect(
      normalizeMarketplaceAutoReviewContentMode("tips_knowledge_commerce")
    ).toBe("tips_knowledge_commerce");
    expect(normalizeMarketplaceAutoReviewContentMode("product_review")).toBe(
      "product_review"
    );
    expect(normalizeMarketplaceAutoReviewContentMode("product_inspired")).toBe(
      "product_inspired"
    );
  });

  it("uses the specified defaults for missing or unknown optional settings", () => {
    expect(normalizeMarketplaceAutoReviewTipsKnowledgeConfig(undefined)).toEqual({
      subTone: "auto",
      topicCount: 3,
      ctaStrategy: "no_sales_cta",
    });
    expect(
      normalizeMarketplaceAutoReviewTipsKnowledgeConfig({
        subTone: "not-a-subtone",
        topicCount: 4,
        ctaStrategy: "not-a-cta",
      })
    ).toEqual({
      subTone: "auto",
      topicCount: 3,
      ctaStrategy: "no_sales_cta",
    });
  });

  it("keeps the idea count at three while preserving creative choices", () => {
    expect(
      normalizeMarketplaceAutoReviewTipsKnowledgeConfig({
        subTone: "problem_solving",
        topicCount: 10,
        ctaStrategy: "follow_for_more_tips",
      })
    ).toEqual({
      subTone: "problem_solving",
      topicCount: 3,
      ctaStrategy: "follow_for_more_tips",
    });
  });

  it("accepts the curiosity-to-related-product sub-tone", () => {
    expect(
      normalizeMarketplaceAutoReviewTipsKnowledgeConfig({
        subTone: "curiosity_product_story",
      }).subTone
    ).toBe("curiosity_product_story");
  });
});
