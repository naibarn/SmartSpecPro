import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../callLLMStructured", () => ({ callLLMStructured: vi.fn() }));
vi.mock("../skillRegistry", () => ({
  syncSingleSkillIfChanged: vi.fn().mockResolvedValue({ synced: false }),
  getSkillByIdAsync: vi.fn().mockResolvedValue({ systemPrompt: "Story skill." }),
}));

import { callLLMStructured } from "../callLLMStructured";
import { generateStagedStoryArcPlanWithLLM } from "../marketplaceAutoReviewStoryArcPlanner";

const conceptOptions = ["one", "two", "three"].map((conceptId, index) => ({
  conceptId,
  title: `Concept ${index + 1}`,
  angle: `A distinct evidence-led angle ${index + 1}`,
  storySummary: `A distinct product story grounded in supplied evidence ${index + 1}`,
  dialoguePreview: `Host: What can the product evidence show us in scenario ${index + 1}?`,
}));

describe("creative direction at the staged story planner seam", () => {
  beforeEach(() => {
    vi.mocked(callLLMStructured).mockReset();
    vi.mocked(callLLMStructured).mockResolvedValue({
      data: { conceptOptions },
      modelId: "test-model",
      providerName: "test-provider",
      creditsUsed: 1,
    } as never);
  });

  it("passes an evidence-grounded opt-in direction to the story skill and persists it in the plan", async () => {
    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "creative-run",
      userId: 1,
      tenantId: "tenant-1",
      model: "test-model",
      referenceManifestHash: "refs",
      conceptsOnly: true,
      creativeDirection: {
        enabled: true,
        format: "product_faq",
        hook: "decision_guide",
      },
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        description: "Leak-resistant bottle for commuting.",
        specs: { volume: "500 ml" },
        imageUrls: ["https://example.test/bottle.png"],
      },
    });

    expect(plan.creativeDirection).toMatchObject({
      format: "product_faq",
      hook: "decision_guide",
      score: 100,
    });
    const call = vi.mocked(callLLMStructured).mock.calls[0]?.[0];
    expect(JSON.parse(String(call?.userMessage))).toMatchObject({
      creativeDirection: { format: "product_faq", hook: "decision_guide" },
    });
    expect(call?.systemPrompt).toContain("creative direction (opt-in)");
  });
});
