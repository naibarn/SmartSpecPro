import { describe, expect, it } from "vitest";
import {
  buildStagedVideoPrompt,
  type StagedStoryArcPlan,
} from "../marketplaceAutoReviewStoryArcPlanner";

describe("Visual Entertainment story prompt", () => {
  it("preserves the cinematic event, optional product presence, audio direction, and music rights", () => {
    const plan: StagedStoryArcPlan = {
      planRevision: 1,
      title: "The red flower",
      storySummary: "A quiet street encounter ends with an unexpected reveal.",
      contentMode: "visual_entertainment",
      creativeMetadata: {
        visualEntertainmentFormat: "romantic micro drama",
        visualEventTypes: ["unexpected reveal", "emotional reaction"],
        audioMode: "music-driven",
        musicDirection: "soft score synchronized to the walk",
        soundDesignDirection: "rain and distant street ambience",
      },
      product: {
        productId: "product-1",
        productName: "Black handbag",
        imageUrls: ["https://example.test/product.png"],
      },
      shots: [
        {
          shotId: 1,
          title: "The reveal",
          storySummary: "A red flower appears as the heroine turns.",
          visualSummary: "A red flower appears in the heroine's hand as she turns.",
          dialogue: "",
          durationSeconds: 10,
          productInShot: false,
        },
      ],
      referenceManifestHash: "reference-hash",
      storyPlanHash: "story-plan-hash",
      source: "llm_story_arc",
      authoring: { model: "test-model", provider: "test-provider", creditsUsed: 1 },
      languagePlan: {
        dialogueLanguage: "en",
        summaryLanguage: "en",
        promptLanguage: "en",
      },
    };

    const prompt = buildStagedVideoPrompt({ plan, shot: plan.shots[0]! });

    expect(prompt).toContain("cinematic visual-entertainment short");
    expect(prompt).toContain("unexpected reveal, emotional reaction");
    expect(prompt).toContain("Audio mode: music-driven");
    expect(prompt).toContain("rights-cleared");
    expect(prompt).toContain("does not show the attached product");
    expect(prompt).not.toContain("product-review video");
  });
});
