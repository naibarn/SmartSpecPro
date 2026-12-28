import { describe, expect, it, vi } from "vitest";
import {
  MARKETPLACE_AUTO_REVIEW_CONTENT_MODES,
  MARKETPLACE_AUTO_REVIEW_EMOTIONS,
  appendEmotionalDirectionBestEffort,
  assignSceneEmotionalDirectionsBestEffort,
  buildEmotionalDirectionStoryHintBestEffort,
  normalizeEmotionalDirectionConfig,
  resolveMarketplaceAutoReviewContentMode,
  resolveEmotionalDirectionBestEffort,
} from "../emotionalDirection";

describe("optional Auto Review emotional direction", () => {
  it("keeps stable legacy and new IDs unique", () => {
    const ids = MARKETPLACE_AUTO_REVIEW_EMOTIONS.map(item => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining([
      "warm_honest", "funny_light", "irritated_problem", "energetic_excited",
      "empathetic_soft", "expert_confident", "straight_serious", "product_education", "product_sales_direct", "curiosity",
      "unexpected_discovery", "discovery", "skeptical", "insider_recommendation",
      "fascinated", "playful", "thought_provoking", "relatable", "relief",
      "sophisticated", "delight", "intriguing", "challenge", "admiration",
    ]));
  });

  it("ignores unknown fields, clamps intensity, and removes duplicate secondary emotion", () => {
    expect(normalizeEmotionalDirectionConfig({
      contentMode: "product_inspired",
      primaryEmotion: "curiosity",
      secondaryEmotion: "curiosity",
      intensity: 130.6,
      unsupportedProviderField: true,
    })).toEqual({ primaryEmotion: "curiosity", intensity: 100 });
    expect(resolveMarketplaceAutoReviewContentMode({
      contentMode: "product_inspired",
    })).toBe("product_inspired");
    expect(resolveMarketplaceAutoReviewContentMode({
      contentMode: "visual_entertainment",
    })).toBe("visual_entertainment");
    expect(resolveMarketplaceAutoReviewContentMode({
      legacyEmotionalDirection: { contentMode: "product_inspired" },
    })).toBe("product_inspired");
    expect(buildEmotionalDirectionStoryHintBestEffort({
      contentMode: "product_inspired",
    })).toContain("product-inspired content");
    expect(normalizeEmotionalDirectionConfig({ contentMode: "unknown" })).toBeUndefined();
    expect(normalizeEmotionalDirectionConfig({ intensity: "many" })).toBeUndefined();
    expect(normalizeEmotionalDirectionConfig(null)).toBeUndefined();
  });

  it("keeps every content mode accepted by the shared normalizer", () => {
    expect(MARKETPLACE_AUTO_REVIEW_CONTENT_MODES).toEqual([
      "product_review",
      "product_inspired",
      "tips_knowledge_commerce",
      "visual_entertainment",
      "documentary_visual_explainer",
      "product_showcase",
    ]);
    for (const contentMode of MARKETPLACE_AUTO_REVIEW_CONTENT_MODES) {
      expect(resolveMarketplaceAutoReviewContentMode({ contentMode })).toBe(
        contentMode
      );
    }
  });

  it("uses a deterministic product-aware Auto suggestion when configured", () => {
    const first = resolveEmotionalDirectionBestEffort({
      config: { primaryEmotion: "auto" },
      productName: "น้ำหอมกลิ่นดอกไม้",
      variantSeed: "run-1",
    });
    const same = resolveEmotionalDirectionBestEffort({
      config: { primaryEmotion: "auto" },
      productName: "น้ำหอมกลิ่นดอกไม้",
      variantSeed: "run-1",
    });
    expect(first).toEqual(same);
    expect(["sophisticated", "intriguing", "fascinated"]).toContain(first?.primaryEmotion);
  });

  it("maps only existing shot IDs and keeps their order and count", () => {
    const shots = [
      { shotId: 2, title: "เปิดเรื่อง", storySummary: "Hook" },
      { shotId: 4, title: "สาธิต", storySummary: "Proof" },
      { shotId: 9, title: "ชวนพิจารณา", storySummary: "CTA" },
    ];
    const directions = assignSceneEmotionalDirectionsBestEffort({
      shots,
      config: { primaryEmotion: "curiosity", emotionalArc: "scene_based" },
    });
    expect(directions.map(item => item.shotId)).toEqual([2, 4, 9]);
    expect(directions).toHaveLength(shots.length);
  });

  it("fault-injects direction composition and still calls core once with the base prompt", async () => {
    const coreGeneration = vi.fn(async (prompt: string) => `generated:${prompt}`);
    const basePrompt = "existing prompt";
    const enrichedPrompt = appendEmotionalDirectionBestEffort(basePrompt, () => {
      throw new Error("injected resolver failure");
    });

    await coreGeneration(enrichedPrompt);

    expect(enrichedPrompt).toBe(basePrompt);
    expect(coreGeneration).toHaveBeenCalledTimes(1);
    expect(coreGeneration).toHaveBeenCalledWith(basePrompt);
  });
});
