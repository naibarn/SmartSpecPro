import { describe, expect, it } from "vitest";
import {
  buildStagedVideoPrompt,
  type StagedStoryArcPlan,
} from "../marketplaceAutoReviewStoryArcPlanner";
import { buildMarketplaceAutoReviewCreativeAttribution } from "../marketplaceAutoReviewCreativeAttribution";
import { buildSocialCreativeAttribution } from "../socialAnalyticsService";

function makePlan(
  overrides: Partial<StagedStoryArcPlan> = {},
): StagedStoryArcPlan {
  return {
    planRevision: 2,
    title: "The moon orders noodles",
    storySummary: "A deadpan robot follows an absurd instruction from the moon.",
    contentMode: "visual_entertainment",
    product: {
      productId: "product-1",
      productName: "Everyday mug",
      imageUrls: ["https://example.test/product.png"],
    },
    cast: [{
      castId: "character-robot-7",
      name: "Milo",
      source: "uploaded",
      role: "supporting",
      imageIndex: 1,
    }],
    creativeMetadata: {
      creativeFormat: "Custom AI-generated absurdist comedy",
      narrativePattern: "deadpan escalation with an emotional reversal",
      hookType: "unexpected instruction from the moon",
      comedyStyle: "surreal deadpan",
      narrationMode: "visual-only storytelling",
      plotStructure: "the visual problem escalates, then resolves as a quiet friendship beat",
      visualEvents: ["moonlight turns into a staircase", "the mug gently floats"],
      pageDnaSnapshotId: "dna-snapshot-23",
      experimentId: "experiment-absurd-4",
      durationSeconds: 26,
    },
    shots: [{
      shotId: 1,
      title: "A strange delivery",
      storySummary: "Milo sees a noodle bowl descend from the moon.",
      visualSummary: "Milo watches a bowl drift down through moonlight.",
      dialogue: "",
      durationSeconds: 13,
    }],
    referenceManifestHash: "reference-hash",
    storyPlanHash: "story-plan-hash",
    source: "llm_story_arc",
    authoring: { model: "test-model", provider: "test", creditsUsed: 0 },
    ...overrides,
  };
}

describe("Auto Review attraction creative metadata", () => {
  it("carries open-ended surreal format and visual-only direction into the video prompt", () => {
    const plan = makePlan();
    const prompt = buildStagedVideoPrompt({ plan, shot: plan.shots[0]! });

    expect(prompt).toContain("Custom AI-generated absurdist comedy");
    expect(prompt).toContain("surreal deadpan");
    expect(prompt).toContain("visual-only storytelling");
    expect(prompt).toContain("moonlight turns into a staircase");
    expect(prompt).toContain("no dialogue or narration and no lip-sync");
    expect(prompt).not.toContain("Approved dialogue (must not be rewritten):");
  });

  it("projects persisted creative, character, Page DNA and render facts to analytics", () => {
    const creativeAttribution = buildMarketplaceAutoReviewCreativeAttribution({
      creativeDirection: { mode: "auto", format: "product_cinematic", hook: "visual_reveal" },
      stagedPipeline: { planView: makePlan() },
      renderArtifactProbe: { durationSeconds: 26 },
      actualProductionCost: 12,
    });

    expect(creativeAttribution).toMatchObject({
      format: "Custom AI-generated absurdist comedy",
      creativeFormat: "Custom AI-generated absurdist comedy",
      hookType: "unexpected instruction from the moon",
      comedyStyle: "surreal deadpan",
      narrationMode: "visual-only storytelling",
      characterIds: ["character-robot-7"],
      durationSeconds: 26,
      productionCost: 12,
      experimentId: "experiment-absurd-4",
      pageDnaSnapshotId: "dna-snapshot-23",
    });

    const result = buildSocialCreativeAttribution({
      socialPostId: 77,
      providerPostId: "fb-77",
      metadata: {
        source: "marketplace_auto_review_reels",
        autoReviewRunId: "run-77",
        creativeAttribution,
      },
      metrics: { views: 250, likes: 22, comments: null, shares: 9 },
    });
    expect(result).toMatchObject({
      creativeFormat: "Custom AI-generated absurdist comedy",
      narrativePattern: "deadpan escalation with an emotional reversal",
      comedyStyle: "surreal deadpan",
      narrationMode: "visual-only storytelling",
      characterIds: ["character-robot-7"],
      durationSeconds: 26,
      productionCost: 12,
      experimentId: "experiment-absurd-4",
      pageDnaSnapshotId: "dna-snapshot-23",
      metrics: { views: 250, shares: 9 },
    });
    expect(result.metricCoverage.unavailable).toContain("watchTime");
  });

  it("keeps absent creative and performance data absent", () => {
    const result = buildSocialCreativeAttribution({
      socialPostId: 78,
      providerPostId: "fb-78",
      metadata: {
        source: "marketplace_auto_review_photo_post",
        autoReviewRunId: "run-78",
        creativeAttribution: { basis: "persisted_run_creative_metadata" },
      },
      metrics: { views: null, likes: null, comments: null, shares: null },
    });
    expect(result).not.toHaveProperty("creativeFormat");
    expect(result).not.toHaveProperty("experimentId");
    expect(result.metrics).toEqual({ views: null, likes: null, comments: null, shares: null });
  });
});
