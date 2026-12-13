import { describe, expect, it } from "vitest";

import {
  formatSocialGrowthAutoReviewGuidance,
  socialGrowthAutoReviewContextSchema,
  socialGrowthApproveDailyPlanDaySchema,
  socialGrowthAutomationSettingsSchema,
} from "./socialGrowth";

describe("Social Growth Auto Review context", () => {
  it("accepts the configured daily preparation limit of ten and rejects larger values", () => {
    const base = {
      pageId: 12,
      enabled: true,
      prepareContent: true,
      maxPreparationsPerDay: 10,
      maxEstimatedCreditsPerDay: 10_000,
    };
    expect(socialGrowthAutomationSettingsSchema.parse(base).maxPreparationsPerDay).toBe(10);
    expect(() => socialGrowthAutomationSettingsSchema.parse({
      ...base,
      maxPreparationsPerDay: 11,
    })).toThrow();
  });

  it("supports an optional bounded selection of actions for day approval", () => {
    const request = {
      pageId: 12,
      planId: "00000000-0000-4000-8000-000000000001",
      localDate: "2026-12-11",
      requestId: "00000000-0000-4000-8000-000000000002",
    };
    expect(socialGrowthApproveDailyPlanDaySchema.parse(request)).toEqual(request);
    expect(socialGrowthApproveDailyPlanDaySchema.parse({
      ...request,
      actionIds: ["00000000-0000-4000-8000-000000000003"],
    }).actionIds).toHaveLength(1);
    expect(() => socialGrowthApproveDailyPlanDaySchema.parse({
      ...request,
      actionIds: ["not-a-uuid"],
    })).toThrow();
    expect(() => socialGrowthApproveDailyPlanDaySchema.parse({
      ...request,
      actionIds: Array.from({ length: 11 }, (_, index) =>
        `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`
      ),
    })).toThrow();
  });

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
      pageStrategy: {
        pageIdentity: "เรื่องดีมาเล่า",
        channelConcept: "Vertical drama that builds audience attachment",
        dramaUniverse: "The existing family drama universe and cast relationships",
        naturalProductIntegration: "Use products as props within character stories, without price-led reviews",
        ownerInstructions: "Keep the established series identity",
      },
    });

    const guidance = formatSocialGrowthAutoReviewGuidance(context);
    expect(guidance).toContain("Social Growth objective: product_angle_rotation");
    expect(guidance).toContain("Priority content keywords: daily moisturizer, dry skin routine");
    expect(guidance).toContain("characterReferences: host-1");
    expect(guidance).toContain("Owner-declared Page identity: เรื่องดีมาเล่า");
    expect(guidance).toContain("Preserve the owner's Drama Universe");
    expect(guidance).toContain("Do not replace that identity because production history contains many product posts");
    expect(guidance).toContain("leave series or cast unassigned");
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
