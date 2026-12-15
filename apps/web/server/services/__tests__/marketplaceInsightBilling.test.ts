import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const mockExecuteSkillLlmWithFallback = vi.fn();
const mockSettleSkillRun = vi.fn();
const mockSelectBestLlmModel = vi.fn(
  (_requirements: Record<string, boolean>, _rows: unknown[]) => "openai/gpt-4o-mini" as string | null,
);
const mockBuildWebSearchParams = vi.fn((providerFamily: string) =>
  providerFamily === "openrouter"
    ? { bodyParams: { tools: [{ type: "openrouter:web_search" }] }, systemPromptSuffix: "" }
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

  it("repairs malformed web-search JSON with a schema-constrained pass and aggregates charges", async () => {
    mockExecuteSkillLlmWithFallback.mockResolvedValueOnce({
      success: true,
      content: '{"ideas":[',
      modelId: "openai/gpt-5.4-nano",
      provider: { providerName: "openrouter" },
      inputTokens: 100,
      outputTokens: 25,
      rawData: {
        usage: { cost: 0.001 },
        choices: [{
          finish_reason: "length",
          message: { annotations: [
            { url_citation: { url: "https://example.com/rivers", title: "Rivers" } },
            { url_citation: { url: "https://example.com/erosion", title: "Erosion" } },
          ] },
        }],
      },
    }).mockResolvedValueOnce({
      success: true,
      content: '{"ideas":[{"keyFacts":[{"sourceUrls":["https://example.com/rivers"]}],"sources":[{"url":"https://example.com/rivers"},{"url":"https://example.com/erosion"}]}]}',
      modelId: "openai/gpt-4o-mini",
      provider: { providerName: "openrouter" },
      inputTokens: 200,
      outputTokens: 30,
      rawData: { usage: { cost: 0.001 }, choices: [{ finish_reason: "stop" }] },
    });

    const result = await executeMarketplaceStructuredJsonWithWebSearch({
      userId: 7,
      tenantId: "tenant-1",
      skillSlug: "documentary-visual-explainer",
      systemPrompt: "Return structured JSON.",
      userPrompt: "Create three ideas.",
      parse: value => z.object({ ideas: z.array(z.any()) }).parse(value),
      responseJsonSchema: {
        name: "test_research_ideas",
        schema: {
          type: "object",
          properties: {
            ideas: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  keyFacts: { type: "array", items: { type: "object", properties: { sourceUrls: { type: "array", items: { type: "string" } } } } },
                  sources: { type: "array", items: { type: "object", properties: { url: { type: "string" } } } },
                },
              },
            },
          },
          required: ["ideas"],
        },
      },
    });

    expect(result.data.ideas[0].sources).toHaveLength(2);
    expect(result.creditsUsed).toBe(4);
    expect(result.citations).toHaveLength(2);
    expect(mockExecuteSkillLlmWithFallback).toHaveBeenCalledTimes(2);
    expect(mockExecuteSkillLlmWithFallback.mock.calls[0]?.[0].extraBodyParams).toEqual({
      tools: [{ type: "openrouter:web_search" }],
      response_format: { type: "json_object" },
    });
    expect(mockExecuteSkillLlmWithFallback.mock.calls[1]?.[0].extraBodyParams)
      .toMatchObject({ response_format: { type: "json_schema" } });
    expect(mockExecuteSkillLlmWithFallback.mock.calls[1]?.[0].extraBodyParams.response_format.json_schema.schema)
      .toMatchObject({
        properties: {
          ideas: {
            items: {
              properties: {
                sources: { items: { properties: { url: { enum: ["https://example.com/rivers", "https://example.com/erosion"] } } } },
                keyFacts: { items: { properties: { sourceUrls: { items: { enum: ["https://example.com/rivers", "https://example.com/erosion"] } } } } },
              },
            },
          },
        },
      });
    expect(mockExecuteSkillLlmWithFallback.mock.calls[1]?.[0].extraBodyParams)
      .not.toHaveProperty("tools");
    expect(mockExecuteSkillLlmWithFallback.mock.calls[1]?.[0].messages[1]?.content)
      .toContain("previousResponse");
    expect(mockSettleSkillRun).toHaveBeenCalledTimes(2);
  });

  it("routes strict web-search insight requests through the OpenRouter web-search tool", async () => {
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
        extraBodyParams: {
          tools: [{ type: "openrouter:web_search" }],
          response_format: { type: "json_object" },
        },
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
          tools: [{ type: "openrouter:web_search" }],
          response_format: { type: "json_object" },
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
