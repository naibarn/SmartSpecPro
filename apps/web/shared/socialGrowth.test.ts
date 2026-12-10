import { describe, expect, it } from "vitest";

import {
  formatSocialGrowthAutoReviewGuidance,
  socialGrowthAutoReviewContextSchema,
} from "./socialGrowth";

describe("Social Growth Auto Review context", () => {
  it("validates typed action context and formats deterministic prompt guidance", () => {
    const context = socialGrowthAutoReviewContextSchema.parse({
      schemaVersion: 1,
      dailyActionId: "00000000-0000-4000-8000-000000000001",
      pageId: 12,
      productId: "product-12",
      pageDnaSnapshotId: "00000000-0000-4000-8000-000000000002",
      contentObjective: "product_angle_rotation",
      contentKeywords: ["daily moisturizer", "dry skin routine"],
      creativeDirection: {
        angle: "demonstrate a morning routine",
        contentMode: "product_inspired",
        emotionalTone: "warm_honest",
        reviewFormat: null,
        storyStructure: "before_after_bridge",
        characterReferences: ["host-1"],
      },
    });

    expect(formatSocialGrowthAutoReviewGuidance(context)).toBe(
      "Social Growth objective: product_angle_rotation\n" +
      "Priority content keywords: daily moisturizer, dry skin routine\n" +
      "Creative direction: angle: demonstrate a morning routine; contentMode: product_inspired; emotionalTone: warm_honest; storyStructure: before_after_bridge; characterReferences: host-1"
    );
  });

  it("rejects malformed Page and action references", () => {
    expect(() => socialGrowthAutoReviewContextSchema.parse({
      schemaVersion: 1,
      dailyActionId: "not-a-uuid",
      pageId: 0,
      productId: "product-12",
      pageDnaSnapshotId: null,
      contentObjective: "coverage_gap",
      contentKeywords: [],
      creativeDirection: {},
    })).toThrow();
  });
});
