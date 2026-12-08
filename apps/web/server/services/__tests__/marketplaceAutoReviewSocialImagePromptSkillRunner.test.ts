import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  hasEnoughCredits: vi.fn(),
  deductCredits: vi.fn(),
  calculateCreditsForLLMDynamic: vi.fn(),
  getSkillRunCreditCost: vi.fn(),
  executeVisionAwareJsonCallWithRetry: vi.fn(),
  getSkillByIdAsync: vi.fn(),
  syncSingleSkillIfChanged: vi.fn(),
  resolveSkillExecutionPolicy: vi.fn(),
  loadEnabledLlmModelRows: vi.fn(),
}));

vi.mock("../creditService", () => ({
  hasEnoughCredits: mocks.hasEnoughCredits,
  deductCredits: mocks.deductCredits,
  calculateCreditsForLLMDynamic: mocks.calculateCreditsForLLMDynamic,
}));
vi.mock("../skillRevenueBilling", () => ({
  getSkillRunCreditCost: mocks.getSkillRunCreditCost,
}));
vi.mock("../verticalDramaStoryBible", () => ({
  executeVisionAwareJsonCallWithRetry:
    mocks.executeVisionAwareJsonCallWithRetry,
}));
vi.mock("../skillRegistry", () => ({
  getSkillByIdAsync: mocks.getSkillByIdAsync,
  syncSingleSkillIfChanged: mocks.syncSingleSkillIfChanged,
}));
vi.mock("../skillExecutionPolicy", () => ({
  resolveSkillExecutionPolicy: mocks.resolveSkillExecutionPolicy,
}));
vi.mock("../enabledLlmModels", () => ({
  loadEnabledLlmModelRows: mocks.loadEnabledLlmModelRows,
}));

import {
  generateMarketplaceSocialImagePrompt,
  reviewMarketplaceSocialPostImageBrandMarks,
} from "../marketplaceAutoReviewSocialImagePromptSkillRunner";

const skillDir = path.resolve(
  __dirname,
  "../../../skills/social-commerce-post-image-prompt"
);
const canonicalSkillPath = path.join(skillDir, "SKILL.md");
const runtimeSkillPath = path.join(skillDir, "skill.md");

describe("social commerce post image prompt skill", () => {
  it("defines the structured, reference-grounded prompt contract", () => {
    const skillExists = existsSync(canonicalSkillPath);
    expect(skillExists).toBe(true);
    if (!skillExists) return;

    const skill = readFileSync(canonicalSkillPath, "utf8");
    const normalizedSkill = skill.replace(/\s+/g, " ");
    expect(skill).toContain("name: social-commerce-post-image-prompt");
    expect(skill).toContain('"imagePrompt"');
    expect(skill).toContain('"negativePrompt"');
    expect(skill).toContain(
      "same complete reference set for all three variants"
    );
    expect(skill).toContain("one cohesive scene");
    expect(skill).toContain("generic, non-branded product headline");
    expect(normalizedSkill).toContain(
      "Preserve product brand marks only when visibly present on the supplied product reference"
    );
    expect(normalizedSkill).toContain(
      "Never render a product or brand name, logo, wordmark, trademark, or store identity anywhere outside that product or its packaging"
    );
    expect(normalizedSkill).toContain(
      "Do not erase, alter, duplicate, move, or amplify existing product marks"
    );
    expect(normalizedSkill).toContain(
      "If a mark is illegible, omit it rather than inventing or reconstructing it"
    );
    expect(normalizedSkill).toContain(
      "standalone logo or masthead in the top-center/header area"
    );
    expect(normalizedSkill).toContain("OFFICIAL STORE");
    expect(normalizedSkill).toContain(
      "it must not appear in newly generated on-image text"
    );
    expect(normalizedSkill).toContain("verified facts");
    expect(normalizedSkill).toContain("Preserve the product's shape");
    expect(normalizedSkill).toContain(
      "Preserve each referenced character's identity"
    );
    expect(normalizedSkill).toContain("Product claims must come from");
    expect(readFileSync(runtimeSkillPath, "utf8")).toBe(skill);
  });
});

describe("marketplace social image prompt runner billing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasEnoughCredits.mockResolvedValue(true);
    mocks.deductCredits.mockResolvedValue({ creditsUsed: 12 });
    mocks.calculateCreditsForLLMDynamic.mockResolvedValue(12);
    mocks.getSkillRunCreditCost.mockResolvedValue(2);
    mocks.syncSingleSkillIfChanged.mockResolvedValue({});
    mocks.getSkillByIdAsync.mockResolvedValue({
      id: "social-commerce-post-image-prompt",
    });
    mocks.resolveSkillExecutionPolicy.mockResolvedValue({
      modelId: "vision-model-a",
    });
    mocks.loadEnabledLlmModelRows.mockResolvedValue([
      {
        modelId: "vision-model-a",
        providerModelId: "provider/vision-model-a",
        supportsVision: true,
      },
    ]);
    mocks.executeVisionAwareJsonCallWithRetry.mockImplementation(
      async (input: any) => {
        input.onUsage(
          { usage: { prompt_tokens: 120, completion_tokens: 45 } },
          input.model,
          "openrouter"
        );
        return {
          data: {
            imagePrompt:
              "Portrait commercial photography, keep the product recognizable.",
            negativePrompt: "added text, watermark, collage",
          },
          response: { model: "vision-model-a" },
          providerName: "openrouter",
          usedVision: true,
        };
      }
    );
  });

  const input = {
    userId: 7,
    tenantId: "tenant-a",
    publicUrl: "https://smartaihub.app",
    runId: "mar_run_1",
    requestIdempotencyKey: "caption-v3",
    variant: "character_reference" as const,
    language: "th" as const,
    caption: "ครีมบำรุงผิวสำหรับทุกวัน",
    product: {
      productName: "Daily Cream",
      description: "Light moisturizer",
      specs: { size: "30 ml" },
    },
    sources: [
      {
        label: "Mali reference portrait",
        imageUrl: "https://media.example.test/character.jpg",
        roles: ["character_reference" as const],
      },
      {
        label: "Ani reference portrait",
        imageUrl: "https://media.example.test/character-2.jpg",
        roles: ["character_reference" as const],
      },
      {
        label: "Daily Cream product packaging",
        imageUrl: "https://media.example.test/product.jpg",
        roles: ["product_reference" as const],
      },
    ],
    aspectRatio: "4:5" as const,
  };

  it("sends all job references and the caption, then bills actual usage idempotently per variant", async () => {
    const result = await generateMarketplaceSocialImagePrompt(input);

    expect(result).toMatchObject({
      imagePrompt: expect.stringContaining("Portrait commercial photography"),
      negativePrompt: expect.stringContaining("watermark"),
      model: "vision-model-a",
      provider: "openrouter",
      creditsUsed: 12,
    });
    const call = mocks.executeVisionAwareJsonCallWithRetry.mock.calls[0][0];
    expect(call.images).toEqual([
      expect.objectContaining({ url: input.sources[0].imageUrl }),
      expect.objectContaining({ url: input.sources[1].imageUrl }),
      expect.objectContaining({ url: input.sources[2].imageUrl }),
    ]);
    expect(JSON.parse(call.userPromptText).sourceImages).toMatchObject([
      { imageIndex: 1, roles: ["character_reference"] },
      { imageIndex: 2, roles: ["character_reference"] },
      { imageIndex: 3, roles: ["product_reference"] },
    ]);
    expect(call.systemPrompt).toContain(
      "product_reference images define the exact product and package"
    );
    expect(call.hasVision).toBe(true);
    expect(call.disableTextFallback).toBe(true);
    expect(call.disableProviderFallbacks).toBe(true);
    expect(call.userPromptText).toContain(input.caption);
    expect(call.userPromptText).toContain("Ani reference portrait");
    expect(call.userPromptText).toContain("character_reference");
    expect(call.userPromptText).toContain("4:5");
    expect(JSON.parse(call.userPromptText).output.imagePrompt).toContain(
      "generic, non-branded headline"
    );
    expect(JSON.parse(call.userPromptText).output.imagePrompt).toContain(
      "verified product facts"
    );
    expect(JSON.parse(call.userPromptText).output.imagePrompt).toContain(
      "Preserve visible product marks only on the product or packaging"
    );
    expect(JSON.parse(call.userPromptText).output.imagePrompt).toContain(
      "product or brand name must not appear in newly generated on-image text"
    );
    expect(JSON.parse(call.userPromptText)).toMatchObject({
      compositionDirection: expect.stringContaining(
        "naturally interacting with the referenced product"
      ),
    });
    expect(call.systemPrompt).toContain("one cohesive scene");
    expect(call.systemPrompt).toContain(
      "integrate the product with the referenced character"
    );
    expect(call.systemPrompt).toContain(
      "only when visibly present on the supplied product reference"
    );
    expect(call.systemPrompt).toContain(
      "standalone logo or masthead in the top-center/header area"
    );
    expect(call.systemPrompt).toContain(
      "Never render a product or brand name, logo, wordmark, trademark, or store identity anywhere outside that product or its packaging"
    );
    expect(call.systemPrompt).toContain("OFFICIAL STORE");
    expect(call.systemPrompt).toContain("SOCIAL IMAGE LAYOUT GUARD");
    expect(call.systemPrompt).toContain("all four corners free of logos");
    expect(call.systemPrompt).not.toContain(
      "Remove visible brand marks from the references"
    );
    expect(call.systemPrompt).not.toContain("Do not add text");
    expect(mocks.calculateCreditsForLLMDynamic).toHaveBeenCalledWith(
      120,
      45,
      "vision-model-a"
    );
    expect(mocks.deductCredits).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 12,
        tenantId: "tenant-a",
        skillSlug: "social-commerce-post-image-prompt",
        sourceType: "skill",
        idempotencyKey: expect.stringContaining(
          "marketplace-auto-review-social-image:"
        ),
      })
    );
  });

  it("returns a usable prompt when the prompt response did not use vision", async () => {
    mocks.executeVisionAwareJsonCallWithRetry.mockImplementationOnce(
      async (call: any) => {
        call.onUsage(
          { usage: { prompt_tokens: 120, completion_tokens: 45 } },
          call.model,
          "openrouter"
        );
        return {
          data: {
            imagePrompt: "Portrait product scene ready for image generation.",
            negativePrompt: "extra logo outside the product package",
          },
          response: { model: "vision-model-a" },
          providerName: "openrouter",
          usedVision: false,
        };
      }
    );

    await expect(generateMarketplaceSocialImagePrompt(input)).resolves.toMatchObject({
      imagePrompt: "Portrait product scene ready for image generation.",
      model: "vision-model-a",
      provider: "openrouter",
      creditsUsed: 12,
    });
  });

  it("rejects a response without measured token usage instead of guessing a charge", async () => {
    mocks.executeVisionAwareJsonCallWithRetry.mockImplementationOnce(
      async () => ({
        data: {
          imagePrompt: "Portrait product scene.",
          negativePrompt: "text",
        },
        response: { model: "vision-model-a" },
        providerName: "openrouter",
        usedVision: true,
      })
    );

    await expect(generateMarketplaceSocialImagePrompt(input)).rejects.toThrow(
      "MARKETPLACE_SKILL_USAGE_REQUIRED:social-commerce-post-image-prompt"
    );
    expect(mocks.deductCredits).not.toHaveBeenCalled();
  });

  it("bills usage from every same-provider schema-repair attempt", async () => {
    mocks.executeVisionAwareJsonCallWithRetry.mockImplementationOnce(
      async (call: any) => {
        call.onUsage(
          { usage: { prompt_tokens: 120, completion_tokens: 45 } },
          call.model,
          "openrouter"
        );
        call.onUsage(
          { usage: { prompt_tokens: 80, completion_tokens: 30 } },
          call.model,
          "openrouter"
        );
        return {
          data: {
            imagePrompt: "Portrait commercial photography.",
            negativePrompt: "added text, watermark",
          },
          response: { model: "vision-model-a" },
          providerName: "openrouter",
          usedVision: true,
        };
      }
    );

    await generateMarketplaceSocialImagePrompt(input);

    expect(mocks.calculateCreditsForLLMDynamic).toHaveBeenCalledWith(
      200,
      75,
      "vision-model-a"
    );
  });

  it("reports measured credits when a billed schema-repair call still fails", async () => {
    mocks.executeVisionAwareJsonCallWithRetry.mockImplementationOnce(
      async (call: any) => {
        call.onUsage(
          { usage: { prompt_tokens: 120, completion_tokens: 45 } },
          call.model,
          "openrouter"
        );
        throw new Error("Vision-aware response failed schema validation");
      }
    );

    await expect(
      generateMarketplaceSocialImagePrompt(input)
    ).rejects.toMatchObject({
      name: "MarketplaceSocialImagePromptFailure",
      message: "Vision-aware response failed schema validation",
      creditsUsed: 12,
    });
    expect(mocks.deductCredits).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 12 })
    );
  });

  it("reviews generated ads against product references and bills the visual check", async () => {
    mocks.executeVisionAwareJsonCallWithRetry.mockImplementationOnce(
      async (call: any) => {
        call.onUsage(
          { usage: { prompt_tokens: 90, completion_tokens: 20 } },
          call.model,
          "openrouter"
        );
        return {
          data: {
            status: "reject",
            reason: "An extra logo is visible in the header.",
          },
          response: { model: "vision-model-a" },
          providerName: "openrouter",
          usedVision: true,
        };
      }
    );

    const result = await reviewMarketplaceSocialPostImageBrandMarks({
      userId: 7,
      tenantId: "tenant-a",
      publicUrl: "https://smartaihub.app",
      runId: "mar_run_1",
      requestIdempotencyKey: "social-brand-review-1",
      variant: "product_reference",
      generatedImageUrl: "/api/storage/files/generated-ad.png",
      productReferenceUrls: ["https://media.example.test/product.png"],
      productBrand: "Daily Brand",
    });

    expect(result).toEqual({
      status: "reject",
      reason: "An extra logo is visible in the header.",
      creditsUsed: 12,
    });
    const call = mocks.executeVisionAwareJsonCallWithRetry.mock.calls[0][0];
    expect(call.images).toEqual([
      {
        url: "/api/storage/files/generated-ad.png",
        label: "Generated social ad to inspect",
      },
      {
        url: "https://media.example.test/product.png",
        label: "Exact product and packaging reference 1",
      },
    ]);
    expect(JSON.parse(call.userPromptText)).toMatchObject({
      expectedProductBrand: "Daily Brand",
      generatedImageIndex: 1,
      productReferenceImageIndices: [2],
    });
    expect(call.disableTextFallback).toBe(true);
    expect(call.inlineManagedImageIndexes).toEqual([0]);
    expect(mocks.deductCredits).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 12,
        tenantId: "tenant-a",
        skillSlug: "social-commerce-post-image-prompt",
        sourceType: "skill",
        idempotencyKey: expect.stringContaining(
          "marketplace-auto-review-social-image:"
        ),
      })
    );
  });
});
