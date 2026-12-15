import { beforeEach, describe, expect, it, vi } from "vitest";

const mockExecuteSkillLlmWithFallback = vi.fn();
const mockSettleSkillRun = vi.fn();
const mockSelectBestLlmModel = vi.fn(
  (_requirements: Record<string, boolean>, _rows: unknown[]) => "openai/gpt-4o-mini" as string | null,
);
const mockBuildWebSearchParams = vi.fn((providerFamily: string) =>
  providerFamily === "openrouter"
    ? { bodyParams: { plugins: [{ id: "web" }] }, systemPromptSuffix: "" }
    : { bodyParams: {}, systemPromptSuffix: "" },
);

vi.mock("../skillModelFallback", () => ({
  executeSkillLlmWithFallback: (...args: unknown[]) => mockExecuteSkillLlmWithFallback(...args),
}));
vi.mock("../skillRevenueBilling", () => ({
  settleSkillRun: (...args: unknown[]) => mockSettleSkillRun(...args),
}));
vi.mock("../enabledLlmModels", () => ({
  loadEnabledLlmModelRows: vi.fn(async () => [{}]),
}));
vi.mock("../intelligentModelSelector", () => ({
  selectBestLlmModel: (requirements: Record<string, boolean>, rows: unknown[]) =>
    mockSelectBestLlmModel(requirements, rows),
}));
vi.mock("../webSearchToolInjector", () => ({
  buildWebSearchParams: (...args: unknown[]) => mockBuildWebSearchParams(...args as [string]),
  detectProviderFamily: vi.fn(() => "openrouter"),
  supportsNativeWebSearch: vi.fn(() => true),
}));
vi.mock("../llmRouter", () => ({
  getProviderForModel: vi.fn(async () => ({ providerId: 7, providerName: "openrouter" })),
}));

import {
  executeMarketplaceStructuredJsonWithWebSearch,
  generateMarketplaceServerInsight,
} from "../marketplaceInsightService";

function makeSource() {
  return {
    schemaVersion: "1.0" as const,
    platform: "shopee" as const,
    sourceUrl: "https://example.com/product/1",
    capturedAt: new Date().toISOString(),
    pageTitle: "Test product",
    product: { title: "Test product", selectedImageUrls: [] },
    reviews: [],
    comments: [],
    evidence: [],
    payloadHash: "test-hash",
  };
}

describe("marketplace skill billing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExecuteSkillLlmWithFallback.mockResolvedValue({
      success: true,
      content: "{}",
      modelId: "openai/gpt-4o-mini",
      provider: { providerName: "openrouter" },
      inputTokens: 100,
      outputTokens: 50,
      rawData: { usage: { cost: 0.001 } },
    });
    mockSettleSkillRun.mockResolvedValue({
      totalCredits: 2,
      userTransactionId: 1,
      tenantRevenueTransactionId: 2,
      skillRevenueTransactionId: null,
    });
  });

  it("settles one fixed skill run after a successful server insight LLM call", async () => {
    const result = await generateMarketplaceServerInsight(
      {
        extensionVersion: "test",
        insightType: "product_brief",
        source: makeSource(),
      },
      { userId: 7, tenantId: "tenant-1" },
    );

    expect(result.fallbackMode).toBe("llm_gateway");
    expect(mockSettleSkillRun).toHaveBeenCalledTimes(1);
    expect(mockSettleSkillRun).toHaveBeenCalledWith(expect.objectContaining({
      userId: 7,
      tenantId: "tenant-1",
      skillSlug: "marketplace-capture-product-brief",
      metadata: expect.objectContaining({
        model: "openai/gpt-4o-mini",
        provider: "openrouter",
        inputTokens: 100,
        outputTokens: 50,
      }),
    }));
  });

  it("routes strict web-search insight requests through the OpenRouter web plugin", async () => {
    mockSelectBestLlmModel
      .mockReturnValueOnce(null)
      .mockReturnValueOnce(null)
      .mockReturnValueOnce("openai/gpt-4o-mini");

    await executeMarketplaceStructuredJsonWithWebSearch({
      userId: 7,
      tenantId: "tenant-1",
      skillSlug: "documentary-visual-explainer",
      systemPrompt: "Research with current sources.",
      userPrompt: "Find current information.",
      parse: value => value,
    });

    expect(mockSelectBestLlmModel).toHaveBeenNthCalledWith(
      1,
      { supportsJsonMode: true, supportsWebSearch: true },
      expect.any(Array),
    );
    expect(mockSelectBestLlmModel).toHaveBeenNthCalledWith(
      2,
      { supportsStructuredOutputs: true, supportsWebSearch: true },
      expect.any(Array),
    );
    expect(mockSelectBestLlmModel).toHaveBeenNthCalledWith(
      3,
      { supportsWebSearch: true },
      expect.any(Array),
    );
    expect(mockBuildWebSearchParams).toHaveBeenCalledWith("openrouter");
    expect(mockExecuteSkillLlmWithFallback).toHaveBeenCalledWith(
      expect.objectContaining({
        extraBodyParams: { plugins: [{ id: "web" }] },
        maxModelAttempts: 1,
        executionPolicy: expect.objectContaining({
          matchedCapabilities: ["supportsWebSearch"],
          preferredProviderId: 7,
          strictProviderPin: true,
        }),
      }),
    );
  });

  it("uses a model's structured-output capability for web research when JSON Mode is off", async () => {
    mockSelectBestLlmModel.mockReturnValueOnce("openai/gpt-6-luna-pro");

    await executeMarketplaceStructuredJsonWithWebSearch({
      userId: 7,
      tenantId: "tenant-1",
      skillSlug: "documentary-visual-explainer",
      systemPrompt: "Research with current sources and return the requested object.",
      userPrompt: "Find current information.",
      responseJsonSchema: {
        name: "test_research_ideas",
        schema: { type: "object", properties: { ideas: { type: "array" } } },
      },
      parse: value => value,
    });

    expect(mockSelectBestLlmModel).toHaveBeenNthCalledWith(
      1,
      { supportsStructuredOutputs: true, supportsWebSearch: true },
      expect.any(Array),
    );
    expect(mockExecuteSkillLlmWithFallback).toHaveBeenCalledWith(
      expect.objectContaining({
        extraBodyParams: {
          plugins: [{ id: "web" }],
          provider: { require_parameters: true },
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "test_research_ideas",
              strict: true,
              schema: { type: "object", properties: { ideas: { type: "array" } } },
            },
          },
        },
        executionPolicy: expect.objectContaining({
          matchedCapabilities: ["supportsStructuredOutputs", "supportsWebSearch"],
        }),
      }),
    );
  });

  it("fails closed when tenant billing context is missing instead of returning free LLM output", async () => {
    await expect(
      generateMarketplaceServerInsight(
        {
          extensionVersion: "test",
          insightType: "product_brief",
          source: makeSource(),
        },
        { userId: 7 },
      ),
    ).rejects.toThrow("SKILL_BILLING_FAILED");
    expect(mockSettleSkillRun).not.toHaveBeenCalled();
  });

  it("fails closed when settlement itself fails instead of falling back to an unbilled result", async () => {
    mockSettleSkillRun.mockRejectedValueOnce(new Error("credit ledger unavailable"));

    await expect(
      generateMarketplaceServerInsight(
        {
          extensionVersion: "test",
          insightType: "product_brief",
          source: makeSource(),
        },
        { userId: 7, tenantId: "tenant-1" },
      ),
    ).rejects.toThrow("SKILL_BILLING_FAILED: credit ledger unavailable");
  });
});
