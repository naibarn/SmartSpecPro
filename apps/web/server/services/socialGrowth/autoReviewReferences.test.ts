import { describe, expect, it } from "vitest";

import { mergeSocialGrowthAutoReviewReferenceAnchors } from "./autoReviewReferences";

const context = {
  schemaVersion: 1 as const,
  dailyActionId: "7b57573f-829c-49f5-a841-d7c6cb713e44",
  pageId: 7,
  productId: "product-7",
  pageDnaSnapshotId: null,
  contentObjective: "coverage_gap" as const,
  contentKeywords: ["coffee filter"],
  creativeDirection: {
    angle: "morning routine",
    contentMode: "product_inspired",
    emotionalTone: "warm_honest",
    autoReviewContentMode: "product_review" as const,
    autoReviewTone: "warm_honest" as const,
    reviewFormat: "drama_tie_in",
    storyStructure: "problem_struggle_solution_transformation",
    characterReferences: [],
  },
};

describe("Social Growth Auto Review reference anchors", () => {
  it("adds typed context without dropping the product image defaults", () => {
    const result = mergeSocialGrowthAutoReviewReferenceAnchors({
      productDefaults: {
        productImageUrl: "https://cdn.example.test/product.png",
        productImageId: "image-7",
        lockPolicy: { product: "preserve" },
        auditMetadata: { source: "marketplace" },
      },
      provided: { auditMetadata: { userNote: "keep this" } },
      context,
    });

    expect(result).toMatchObject({
      productImageUrl: "https://cdn.example.test/product.png",
      productImageId: "image-7",
      lockPolicy: { product: "preserve" },
      reviewFormat: "drama_tie_in",
      reviewTone: "warm_honest",
      contentMode: "product_review",
      storytellingStructure: "problem_struggle_solution_transformation",
      auditMetadata: {
        source: "marketplace",
        userNote: "keep this",
        socialGrowth: context,
      },
    });
  });

  it("keeps explicit Auto Review anchor choices ahead of recommendation defaults", () => {
    const result = mergeSocialGrowthAutoReviewReferenceAnchors({
      productDefaults: { reviewFormat: null, reviewTone: null },
      provided: {
        reviewFormat: "drama_tie_in",
        reviewTone: "warm_honest",
        contentMode: "tips_knowledge",
        storytellingStructure: "problem_solution",
      },
      context: {
        ...context,
        creativeDirection: {
          ...context.creativeDirection,
          reviewFormat: null,
          contentMode: "product_inspired",
          storyStructure: "problem_struggle_solution_transformation",
        },
      },
    });

    expect(result).toMatchObject({
      reviewFormat: "drama_tie_in",
      reviewTone: "warm_honest",
      contentMode: "tips_knowledge",
      storytellingStructure: "problem_solution",
    });
  });

  it("preserves legacy anchor selection when Social Growth context is absent", () => {
    const provided = {
      productImageUrl: "https://cdn.example.test/selected.png",
    };
    expect(
      mergeSocialGrowthAutoReviewReferenceAnchors({
        productDefaults: {
          productImageUrl: "https://cdn.example.test/default.png",
        },
        provided,
      })
    ).toEqual(provided);
  });
});
