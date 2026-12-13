import { describe, expect, it } from "vitest";

import {
  assertSocialGrowthKeywordEvidenceMetrics,
  buildSocialGrowthProductKeywordSuggestions,
  classifySocialGrowthProductOpportunity,
  evaluateSocialGrowthCategorySaturation,
  resolveSocialGrowthEffectiveProductControl,
} from "./productIntelligence";

describe("Social Growth product intelligence", () => {
  it("keeps a product-wide exclusion effective over a page override", () => {
    const control = resolveSocialGrowthEffectiveProductControl([
      {
        pageId: null,
        state: "excluded",
        reason: "Do not promote",
        snoozedUntil: null,
      },
      {
        pageId: 12,
        state: "active",
        reason: null,
        snoozedUntil: null,
      },
    ]);

    expect(control).toMatchObject({
      state: "excluded",
      scope: "product",
      reason: "Do not promote",
    });
  });

  it("allows a page-level pause to override a product-wide pause", () => {
    const control = resolveSocialGrowthEffectiveProductControl([
      {
        pageId: null,
        state: "paused",
        reason: "Seasonal pause",
        snoozedUntil: null,
      },
      {
        pageId: 12,
        state: "active",
        reason: null,
        snoozedUntil: null,
      },
    ]);

    expect(control).toMatchObject({ state: "active", scope: "page" });
  });

  it("turns an expired pause into active without erasing the saved reason", () => {
    const control = resolveSocialGrowthEffectiveProductControl(
      [
        {
          pageId: 12,
          state: "paused",
          reason: "Wait for restock",
          snoozedUntil: new Date("2026-01-01T00:00:00.000Z"),
        },
      ],
      new Date("2026-02-01T00:00:00.000Z")
    );

    expect(control).toMatchObject({
      state: "active",
      scope: "page",
      reason: "Wait for restock",
    });
  });

  it("distinguishes an existing production failure from product suitability", () => {
    const result = classifySocialGrowthProductOpportunity({
      product: {
        id: "product-1",
        productName: "Tea maker",
        productCategory: "Kitchen",
        brand: "Demo",
        status: "active",
        updatedAt: new Date("2026-12-09T00:00:00.000Z"),
      },
      inventoryState: "new_to_page",
      failedProductionRunCount: 2,
      lastActivityAt: null,
      control: {
        state: "active",
        scope: "default",
        reason: null,
        snoozedUntil: null,
      },
      suitability: "strong_match",
    });

    expect(result.recommendation).toBe("try_new_product");
    expect(result.suitability).toBe("strong_match");
    expect(result.failedProductionRunCount).toBe(2);
  });

  it("reduces output and suggests non-commerce content only with sufficient saturation evidence", () => {
    const saturated = evaluateSocialGrowthCategorySaturation({
      productionPostCount: 8,
      productionShare: 0.4,
      categoryPerformance: {
        metrics: { views: { median: 50, sampleCount: 4 } },
      },
      pagePerformance: {
        metrics: { views: { median: 100, sampleCount: 12 } },
      },
    });

    expect(saturated).toMatchObject({
      status: "saturated",
      productionPostCount: 8,
      categoryMedianViews: 50,
      pageMedianViews: 100,
      categoryViewSampleCount: 4,
      pageViewSampleCount: 12,
    });
    const result = classifySocialGrowthProductOpportunity({
      product: {
        id: "product-1",
        productName: "Tea maker",
        productCategory: "Kitchen",
        brand: "Demo",
        status: "active",
        updatedAt: new Date("2026-12-09T00:00:00.000Z"),
      },
      inventoryState: "new_to_page",
      failedProductionRunCount: 0,
      lastActivityAt: null,
      control: {
        state: "active",
        scope: "default",
        reason: null,
        snoozedUntil: null,
      },
      suitability: "strong_match",
      categorySaturation: saturated,
    });
    expect(result.recommendation).toBe("reduce_category_output");
    expect(result.additionalRecommendation).toBe("create_non_commerce_content");

    expect(
      evaluateSocialGrowthCategorySaturation({
        productionPostCount: 8,
        productionShare: 0.4,
        categoryPerformance: {
          metrics: { views: { median: 50, sampleCount: 2 } },
        },
        pagePerformance: {
          metrics: { views: { median: 100, sampleCount: 12 } },
        },
      }).status
    ).toBe("unknown");
  });

  it("creates deterministic Thai keyword ideas without claiming popularity", () => {
    const ideas = buildSocialGrowthProductKeywordSuggestions(
      {
        productName: "เครื่องชงชา",
        productCategory: "อุปกรณ์ครัว",
        brand: "บ้านชา",
      },
      "th-TH"
    );

    expect(ideas.map(item => item.keyword)).toContain("เครื่องชงชา รีวิว");
    expect(ideas.every(item => item.field.length > 0)).toBe(true);
  });

  it("rejects popularity metrics on generated keyword hypotheses", () => {
    expect(() =>
      assertSocialGrowthKeywordEvidenceMetrics({
        sourceKind: "llm_hypothesis",
        observedMetrics: { resultCount: 12 },
      })
    ).toThrow(/cannot include measured popularity/);
  });
});
