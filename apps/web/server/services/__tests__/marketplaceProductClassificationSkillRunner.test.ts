import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  syncSingleSkillIfChanged: vi.fn(),
  getSkillByIdAsync: vi.fn(),
  resolveSkillExecutionPolicy: vi.fn(),
  loadEnabledLlmModelRows: vi.fn(),
  getSkillRunCreditCost: vi.fn(),
  hasEnoughCredits: vi.fn(),
  executeVisionAwareJsonCallWithRetry: vi.fn(),
  calculateCreditsForLLMDynamic: vi.fn(),
  deductCredits: vi.fn(),
}));

vi.mock("../skillRegistry", () => ({
  syncSingleSkillIfChanged: mocks.syncSingleSkillIfChanged,
  getSkillByIdAsync: mocks.getSkillByIdAsync,
}));
vi.mock("../skillExecutionPolicy", () => ({
  resolveSkillExecutionPolicy: mocks.resolveSkillExecutionPolicy,
}));
vi.mock("../enabledLlmModels", () => ({
  loadEnabledLlmModelRows: mocks.loadEnabledLlmModelRows,
}));
vi.mock("../skillRevenueBilling", () => ({
  getSkillRunCreditCost: mocks.getSkillRunCreditCost,
}));
vi.mock("../creditService", () => ({
  hasEnoughCredits: mocks.hasEnoughCredits,
  calculateCreditsForLLMDynamic: mocks.calculateCreditsForLLMDynamic,
  deductCredits: mocks.deductCredits,
}));
vi.mock("../verticalDramaStoryBible", () => ({
  executeVisionAwareJsonCallWithRetry:
    mocks.executeVisionAwareJsonCallWithRetry,
}));

import {
  MARKETPLACE_PRODUCT_CLASSIFIER_SKILL_ID,
  classifyMarketplaceProductWithSkill,
} from "../marketplaceProductClassificationSkillRunner";

describe("classifyMarketplaceProductWithSkill", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.syncSingleSkillIfChanged.mockResolvedValue({ synced: false });
    mocks.getSkillByIdAsync.mockResolvedValue({
      id: MARKETPLACE_PRODUCT_CLASSIFIER_SKILL_ID,
      version: "1.0.0",
    });
    mocks.resolveSkillExecutionPolicy.mockResolvedValue({
      modelId: "vision-model",
    });
    mocks.loadEnabledLlmModelRows.mockResolvedValue([
      { modelId: "vision-model", supportsVision: true },
    ]);
    mocks.getSkillRunCreditCost.mockResolvedValue(2);
    mocks.hasEnoughCredits.mockResolvedValue(true);
    mocks.calculateCreditsForLLMDynamic.mockResolvedValue(1);
    mocks.deductCredits.mockResolvedValue(undefined);
    mocks.executeVisionAwareJsonCallWithRetry.mockImplementation(
      async (input: Record<string, any>) => {
        input.onUsage?.(
          { usage: { prompt_tokens: 100, completion_tokens: 60 } },
          "vision-model",
          "provider"
        );
        return {
          data: {
            categoryId: "COSMETICS",
            productKind: "COSMETIC",
            confidence: "high",
            summary: "A rinse-off body cleansing product.",
            evidence: [
              "The title describes shower cream",
              "The image shows a body wash bottle",
            ],
            uncertainties: ["Registration status is not checked"],
          },
          response: { model: "vision-model" },
          providerName: "provider",
          usedVision: true,
        };
      }
    );
  });

  it("sends the product image, name, and description to the classification skill", async () => {
    const result = await classifyMarketplaceProductWithSkill({
      userId: 17,
      tenantId: "tenant-17",
      productId: "mp-17",
      inputDigest: "a".repeat(64),
      productName: "ครีมอาบน้ำ บำรุงผิวด้วยวิตามิน",
      brand: "Pruekphorn",
      description: "ครีมอาบน้ำสำหรับผิวแพ้ง่าย มีวิตามินบำรุงผิว",
      marketplaceCategoryHint: "Personal Care",
      imageUrls: ["/api/storage/files/tenant-17/product-17/main.jpg"],
    });

    expect(mocks.executeVisionAwareJsonCallWithRetry).toHaveBeenCalledWith(
      expect.objectContaining({
        hasVision: true,
        images: [
          {
            url: "/api/storage/files/tenant-17/product-17/main.jpg",
            label: expect.any(String),
          },
        ],
        userPromptText: expect.stringContaining(
          "ครีมอาบน้ำ บำรุงผิวด้วยวิตามิน"
        ),
        systemPrompt: expect.stringContaining(
          "does not make it a food supplement"
        ),
      })
    );
    expect(
      mocks.executeVisionAwareJsonCallWithRetry.mock.calls[0]?.[0]
        .userPromptText
    ).toContain("ครีมอาบน้ำสำหรับผิวแพ้ง่าย มีวิตามินบำรุงผิว");
    expect(result).toMatchObject({
      suggestion: {
        categoryId: "COSMETICS",
        productKind: "COSMETIC",
        confidence: "high",
      },
      creditsUsed: 1,
    });
    expect(mocks.deductCredits).toHaveBeenCalledWith(
      expect.objectContaining({
        skillSlug: MARKETPLACE_PRODUCT_CLASSIFIER_SKILL_ID,
        sourceType: "skill",
      })
    );
  });

  it("keeps the legal category taxonomy broad while identifying supplements as a food subtype", async () => {
    mocks.executeVisionAwareJsonCallWithRetry.mockImplementationOnce(
      async (input: Record<string, any>) => {
        input.onUsage?.(
          { usage: { prompt_tokens: 100, completion_tokens: 60 } },
          "vision-model",
          "provider"
        );
        return {
          data: {
            categoryId: "FOOD",
            productKind: "FOOD_SUPPLEMENT",
            confidence: "medium",
            summary: "An ingestible supplement product.",
            evidence: [
              "The package identifies the product as a dietary supplement",
            ],
            uncertainties: ["Authorization was not verified"],
          },
          response: { model: "vision-model" },
          providerName: "provider",
          usedVision: true,
        };
      }
    );

    const result = await classifyMarketplaceProductWithSkill({
      userId: 17,
      tenantId: "tenant-17",
      productId: "mp-18",
      inputDigest: "b".repeat(64),
      productName: "Vitamin C capsules",
      description: "Dietary supplement",
      imageUrls: ["https://images.example.com/product.jpg"],
    });

    expect(result.suggestion).toMatchObject({
      categoryId: "FOOD",
      productKind: "FOOD_SUPPLEMENT",
    });
  });

  it("downgrades a text-only classification when the product image is unavailable", async () => {
    const result = await classifyMarketplaceProductWithSkill({
      userId: 17,
      tenantId: "tenant-17",
      productId: "mp-19",
      inputDigest: "c".repeat(64),
      productName: "Body wash",
      description: "Rinse-off body cleanser",
      imageUrls: [],
    });

    expect(mocks.executeVisionAwareJsonCallWithRetry).toHaveBeenCalledWith(
      expect.objectContaining({
        hasVision: false,
        images: [],
      })
    );
    expect(result.suggestion.confidence).toBe("low");
    expect(result.suggestion.uncertainties).toContain(
      "No product image was available; this suggestion uses text only."
    );
  });
});
