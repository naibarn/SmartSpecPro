import { beforeEach, describe, expect, it, vi } from "vitest";
import { callLLMStructured } from "../callLLMStructured";
import {
  buildStagedPlanView,
  generateStagedStoryArcPlanWithLLM,
} from "../marketplaceAutoReviewStoryArcPlanner";

vi.mock("../callLLMStructured", () => ({
  callLLMStructured: vi.fn(),
}));
vi.mock("../skillRegistry", () => ({
  syncSingleSkillIfChanged: vi.fn().mockResolvedValue({ synced: false }),
  getSkillByIdAsync: vi.fn().mockResolvedValue({
    systemPrompt: "Use skill authored natural dialogue and concepts-first flow.",
  }),
}));

const concepts = [
  {
    conceptId: "idea-1",
    title: "Problem first",
    angle: "Start with the buyer's pain point",
    storySummary: "Show a problem, then demonstrate product evidence.",
    dialoguePreview: "พิมพ์ชนก: ขวดนี้พกไปทำงานสะดวกดีนะ\nธีร์: ฝาเปิดปิดยังไง?\nพิมพ์ชนก: หมุนตรงนี้ แล้วดูข้อมูลบนฉลากได้เลย",
  },
  {
    conceptId: "idea-2",
    title: "Daily use",
    angle: "Follow a real use case",
    storySummary: "Show the product in an everyday routine.",
    dialoguePreview: "พิมพ์ชนก: เช้านี้ฉันพกขวดมาเอง\nธีร์: น้ำหนักเป็นยังไงตอนใส่กระเป๋า?\nพิมพ์ชนก: เบาดี แล้วความจุก็ตรงตามที่ระบุไว้",
  },
  {
    conceptId: "idea-3",
    title: "Fact check",
    angle: "Review only supported product details",
    storySummary: "Compare visible details with the product specifications.",
    dialoguePreview: "ธีร์: บนรายละเอียดเขียนว่า 500 มิลลิลิตร\nพิมพ์ชนก: ใช่ วัสดุเป็นสเตนเลสตามข้อมูลสินค้า\nธีร์: งั้นรีวิวตามข้อมูลนี้ได้เลย",
  },
];

const planData = {
  storySummary: "A complete nine-shot marketplace review.",
  conceptOptions: concepts,
  selectedConceptId: "idea-1",
  shots: Array.from({ length: 9 }, (_, index) => ({
    shotId: index + 1,
    title: `Shot ${index + 1}`,
    storySummary: `Beat ${index + 1}`,
    visualSummary: `Visual ${index + 1}`,
    dialogue: `Line ${index + 1}`,
  })),
};

describe("generateStagedStoryArcPlanWithLLM concepts", () => {
  const mockCallLLMStructured = vi.mocked(callLLMStructured);

  beforeEach(() => {
    mockCallLLMStructured.mockReset();
    mockCallLLMStructured.mockImplementation(async request => {
      const userMessage = JSON.parse(request.userMessage) as {
        shotsToReview?: Array<{ shotId: number }>;
      };
      if (userMessage.shotsToReview) {
        return {
          data: {
            reviews: userMessage.shotsToReview.map(({ shotId }) => ({
              shotId,
              verdict: "natural",
              issue: "none",
            })),
          },
          modelId: "planning-test-model",
          providerName: "test-provider",
        } as never;
      }
      return {
        data: planData,
        modelId: "planning-test-model",
        providerName: "test-provider",
      } as never;
    });
  });

  it("returns three review concepts and includes the product brief and specs in the LLM input", async () => {
    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-ideas",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-ideas",
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        description: "A leak-resistant bottle for commuting.",
        specs: { volume: "500 ml", material: "stainless steel" },
        imageUrls: [],
      },
      conceptsOnly: true,
    });

    expect(plan.source).toBe("llm_story_arc");
    expect(plan.title).toMatch(/^Review concepts/);
    expect(plan.conceptOptions).toEqual(concepts);
    expect(plan.selectedConceptId).toBeUndefined();
    expect(plan.shots).toEqual([]);
    const call = mockCallLLMStructured.mock.calls[0]?.[0] as {
      userMessage: string;
      systemPrompt: string;
    };
    expect(call.systemPrompt).toContain("skill authored natural dialogue");
    expect(JSON.parse(call.userMessage)).toMatchObject({
      productDescription: "A leak-resistant bottle for commuting.",
      productSpecs: { volume: "500 ml", material: "stainless steel" },
    });
    expect(call).toMatchObject({
      maxRetries: 1,
      disableProviderFallbacks: true,
    });
  });

  it("authors category-led content ideas and carries content mode into the plan view", async () => {
    const emotionalDirection = {
      primaryEmotion: "curiosity",
    } as const;
    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-content-ideas",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-content-ideas",
      product: {
        productId: "product-perfume",
        productName: "Vanilla Frost Perfume",
        description: "A vanilla scented hair perfume serum.",
        specs: { scent: "vanilla" },
        imageUrls: [],
      },
      contentMode: "product_inspired",
      emotionalDirection,
      conceptsOnly: true,
    });

    const call = mockCallLLMStructured.mock.calls.at(-1)?.[0] as {
      userMessage: string;
      systemPrompt: string;
    };
    expect(plan.title).toMatch(/^Content ideas/);
    expect(plan.contentMode).toBe("product_inspired");
    expect(plan.emotionalDirection).toMatchObject(emotionalDirection);
    expect(plan.emotionalDirection).not.toHaveProperty("contentMode");
    expect(buildStagedPlanView(plan)).toMatchObject({
      contentMode: "product_inspired",
    });
    expect(call.systemPrompt).toContain("PRODUCT-INSPIRED CONTENT MODE");
    expect(call.systemPrompt).toContain("broad product category");
    expect(call.systemPrompt).toContain("The exact product, brand, or SKU may be mentioned");
    expect(call.systemPrompt).toContain("it is optional in every scene");
    expect(call.systemPrompt).toMatch(
      /the broad product category must remain the central topic/i
    );
    expect(call.systemPrompt).toMatch(
      /a related attribute such as scent is only a subtopic when tied back to that category/i
    );
    expect(call.systemPrompt.indexOf("PRODUCT-INSPIRED CONTENT MODE")).toBeLessThan(
      call.systemPrompt.indexOf("Use skill authored natural dialogue")
    );
    expect(JSON.parse(call.userMessage)).toMatchObject({
      contentMode: "product_inspired",
      emotionalDirection,
    });
  });

  it("creates the requested number of Tips & Knowledge topics and keeps the selected strategy in the prompt", async () => {
    const tips = [
      ["Pack a leak-proof commuter bottle", "Prepare a bottle for a bag without spills"],
      ["Clean a reusable bottle safely", "Rinse the lid and bottle parts after daily use"],
      ["Keep water cool on a commute", "Use shade and timing to keep a drink cool"],
      ["Choose bottle size for a day trip", "Match bottle capacity to outing length"],
      ["Build a simple hydration reminder", "Pair a drink break with an everyday routine"],
    ].map(([title, summary], index) => ({
      conceptId: `tip-${index + 1}`,
      title,
      angle: `A distinct practical lesson: ${summary}`,
      storySummary: `A useful explanation and demonstration about ${summary}. The viewer leaves with a practical next step.`,
      dialoguePreview: `Host: ${summary}. Guest: That gives me a practical way to use this tip in everyday life without buying anything new.`,
    }));
    mockCallLLMStructured.mockResolvedValueOnce({
      data: { ...planData, conceptOptions: tips, selectedConceptId: undefined, shots: undefined },
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);

    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-tips-ideas",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-tips-ideas",
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        description: "A reusable bottle for commuting.",
        specs: { volume: "500 ml" },
        imageUrls: [],
      },
      contentMode: "tips_knowledge_commerce",
      tipsKnowledgeConfig: {
        subTone: "life_hacks",
        topicCount: 5,
        ctaStrategy: "follow_for_more_tips",
      },
      conceptsOnly: true,
    });

    const call = mockCallLLMStructured.mock.calls.at(-1)?.[0] as {
      userMessage: string;
      systemPrompt: string;
      zodSchema: { safeParse: (value: unknown) => { success: boolean } };
    };
    expect(plan.contentMode).toBe("tips_knowledge_commerce");
    expect(plan.conceptOptions).toHaveLength(5);
    expect(call.zodSchema.safeParse({ conceptOptions: tips }).success).toBe(true);
    expect(call.systemPrompt).toContain("TIPS & KNOWLEDGE COMMERCE");
    expect(call.systemPrompt).toContain("follow_for_more_tips");
    expect(call.systemPrompt).not.toContain("REVIEW IDEA VARIETY: Give all three");
    expect(JSON.parse(call.userMessage)).toMatchObject({
      contentMode: "tips_knowledge_commerce",
      tipsKnowledge: {
        subTone: "life_hacks",
        topicCount: 5,
        ctaStrategy: "follow_for_more_tips",
      },
    });
  });

  it("reads the previous nested content-mode field for already-created runs", async () => {
    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-legacy-nested-content-mode",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-legacy-nested-content-mode",
      product: {
        productId: "product-perfume",
        productName: "Vanilla Frost Perfume",
        imageUrls: [],
      },
      emotionalDirection: {
        contentMode: "product_inspired",
        primaryEmotion: "curiosity",
      },
      conceptsOnly: true,
    });

    expect(plan.contentMode).toBe("product_inspired");
    expect(plan.title).toMatch(/^Content ideas/);
  });

  it("preserves product-review mode for legacy concept requests", async () => {
    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-legacy-review-mode",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-legacy-review-mode",
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        imageUrls: [],
      },
      conceptsOnly: true,
    });

    expect(plan.title).toMatch(/^Review concepts/);
    expect(plan.emotionalDirection).toBeUndefined();
    expect(buildStagedPlanView(plan)).toMatchObject({
      contentMode: "product_review",
    });
    const call = mockCallLLMStructured.mock.calls.at(-1)?.[0] as {
      userMessage: string;
      systemPrompt: string;
    };
    expect(JSON.parse(call.userMessage)).toMatchObject({
      contentMode: "product_review",
    });
    expect(call.systemPrompt).not.toContain("PRODUCT-INSPIRED CONTENT MODE");
  });

  it("anchors product-inspired shower-care ideas to the category, not scent alone", async () => {
    await generateStagedStoryArcPlanWithLLM({
      runId: "run-content-body-wash-ideas",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-content-body-wash",
      product: {
        productId: "product-body-wash",
        productName: "ครีมอาบน้ำ กลิ่นดอกไม้สดชื่น",
        description: "ครีมอาบน้ำสำหรับทำความสะอาดผิวกาย กลิ่นหอมดอกไม้",
        specs: { scent: "floral" },
        imageUrls: [],
      },
      contentMode: "product_inspired",
      conceptsOnly: true,
    });

    const call = mockCallLLMStructured.mock.calls.at(-1)?.[0] as {
      userMessage: string;
      systemPrompt: string;
    };
    expect(JSON.parse(call.userMessage)).toMatchObject({
      productName: "ครีมอาบน้ำ กลิ่นดอกไม้สดชื่น",
      productDescription: "ครีมอาบน้ำสำหรับทำความสะอาดผิวกาย กลิ่นหอมดอกไม้",
      contentMode: "product_inspired",
    });
    expect(call.systemPrompt).toMatch(
      /the broad product category must remain the central topic/i
    );
    expect(call.systemPrompt).toMatch(
      /a related attribute such as scent is only a subtopic when tied back to that category/i
    );
    expect(call.systemPrompt).toMatch(
      /For body wash, discuss bathing or body-wash choices/i
    );
  });

  it("gives product reviews a strong truthful hook and an affirmative fit recommendation", async () => {
    await generateStagedStoryArcPlanWithLLM({
      runId: "run-review-strong-hook",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-review-strong-hook",
      product: {
        productId: "product-body-wash",
        productName: "ครีมอาบน้ำ กลิ่นดอกไม้สดชื่น",
        description: "ครีมอาบน้ำสำหรับทำความสะอาดผิวกาย กลิ่นหอมดอกไม้",
        specs: { scent: "floral" },
        imageUrls: [],
      },
      reviewTone: "หงุดหงิดกับปัญหา",
      conceptsOnly: true,
    });

    const call = mockCallLLMStructured.mock.calls.at(-1)?.[0] as {
      systemPrompt: string;
    };
    expect(call.systemPrompt).toContain(
      "Open with a strong, attention-grabbing hook"
    );
    expect(call.systemPrompt).toContain(
      "resolve into a clear, affirmative recommendation for the audience it fits"
    );
    expect(call.systemPrompt).toContain(
      "Do not imply the product or its label is untrustworthy without evidence"
    );
    expect(call.systemPrompt).toMatch(
      /natural spoken recommendations are allowed/i
    );
  });

  it("varies concept prompts by run and asks for specific, selectable idea descriptions", async () => {
    const sharedInput = {
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      product: {
        productId: "product-body-wash",
        productName: "ครีมอาบน้ำ กลิ่นดอกไม้สดชื่น",
        description: "ครีมอาบน้ำสำหรับทำความสะอาดผิวกาย กลิ่นหอมดอกไม้",
        specs: { scent: "floral" },
        imageUrls: [],
      },
      contentMode: "product_review" as const,
      usedReviewConcepts: [],
      conceptsOnly: true,
    };

    await generateStagedStoryArcPlanWithLLM({
      ...sharedInput,
      runId: "run-ideas-variation-a",
      referenceManifestHash: "refs-ideas-variation-a",
    });
    await generateStagedStoryArcPlanWithLLM({
      ...sharedInput,
      runId: "run-ideas-variation-b",
      referenceManifestHash: "refs-ideas-variation-b",
    });

    const firstCall = mockCallLLMStructured.mock.calls[0]?.[0] as {
      systemPrompt: string;
      userMessage: string;
    };
    const secondCall = mockCallLLMStructured.mock.calls[1]?.[0] as {
      userMessage: string;
    };
    const firstInput = JSON.parse(firstCall.userMessage);
    const secondInput = JSON.parse(secondCall.userMessage);
    expect(firstInput.creativeVariationSeed).toMatch(/^[a-f0-9]{12}$/);
    expect(secondInput.creativeVariationSeed).toMatch(/^[a-f0-9]{12}$/);
    expect(firstInput.creativeVariationSeed).not.toBe(
      secondInput.creativeVariationSeed
    );
    expect(firstInput.usedReviewConcepts).toEqual([]);
    expect(firstCall.systemPrompt).toContain("CONCEPT OPTION DETAIL");
    expect(firstCall.systemPrompt).toContain("2-4 concrete sentences");
    expect(firstCall.systemPrompt).toContain(
      "hook, what happens or gets demonstrated, the supported evidence or category insight"
    );
    expect(firstCall.systemPrompt).toContain(
      "materially different review angles"
    );
    expect(firstCall.systemPrompt).toContain(
      "Use creativeVariationSeed only as a variation cue"
    );
  });

  it("does not require a full-story summary in concepts-only output", async () => {
    await generateStagedStoryArcPlanWithLLM({
      runId: "run-concepts-schema",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-concepts-schema",
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        imageUrls: [],
      },
      conceptsOnly: true,
    });

    const call = mockCallLLMStructured.mock.calls[0]?.[0] as {
      zodSchema: { safeParse: (value: unknown) => { success: boolean } };
    };
    expect(call.zodSchema.safeParse({ conceptOptions: concepts }).success).toBe(
      true
    );
  });

  it("normalizes omitted story summaries and shot ids from a confirmed concept draft", async () => {
    const selectedConcept = concepts[0];
    const incompletePlan = {
      conceptOptions: concepts,
      selectedConceptId: selectedConcept.conceptId,
      shots: planData.shots.map(({ title, visualSummary, dialogue }) => ({
        title,
        visualSummary,
        productInShot: false,
        movementDirection: "Hold on the bottle while the presenter gestures.",
        dialogue,
      })),
    };
    mockCallLLMStructured.mockResolvedValueOnce({
      data: incompletePlan,
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);

    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-selected-concept-normalized",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-selected-normalized",
      selectedConcept,
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        imageUrls: [],
      },
    });

    const call = mockCallLLMStructured.mock.calls[0]?.[0] as {
      zodSchema: { safeParse: (value: unknown) => { success: boolean } };
    };
    expect(call.zodSchema.safeParse(incompletePlan).success).toBe(true);
    expect(plan.storySummary).toContain("Shot 1");
    expect(plan.shots.map(shot => shot.shotId)).toEqual(
      Array.from({ length: 9 }, (_, index) => index + 1)
    );
    expect(plan.shots[0]?.storySummary).toBe("Visual 1");
  });

  it("bounds long marketplace descriptions to the planner's 500-character contract", async () => {
    const longDescription = "รายละเอียดสินค้า ".repeat(100);
    await generateStagedStoryArcPlanWithLLM({
      runId: "run-long-description",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-long-description",
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        description: longDescription,
        specs: { volume: "500 ml" },
        imageUrls: [],
      },
      conceptsOnly: true,
    });

    const call = mockCallLLMStructured.mock.calls[0]?.[0] as {
      userMessage: string;
    };
    expect(JSON.parse(call.userMessage).productDescription).toHaveLength(500);
  });

  it("rejects missing model provenance instead of labeling the response with the requested model", async () => {
    mockCallLLMStructured.mockResolvedValueOnce({
      data: planData,
      providerName: "test-provider",
    } as never);

    await expect(
      generateStagedStoryArcPlanWithLLM({
        runId: "run-missing-model-provenance",
        userId: 7,
        tenantId: "tenant-1",
        model: "planning-test-model",
        referenceManifestHash: "refs-missing-model-provenance",
        product: {
          productId: "product-1",
          productName: "Travel bottle",
          description: "A leak-resistant bottle for commuting.",
          imageUrls: [],
        },
      })
    ).rejects.toThrow("STAGED_STORY_PLAN_PROVIDER_PROVENANCE_MISSING");
  });

  it("keeps the user's selected idea when drafting the full story", async () => {
    const selectedConcept = {
      conceptId: "idea-2",
      title: "Daily use",
      angle: "Follow a real use case",
      storySummary: "Show the product in an everyday routine.",
      dialoguePreview: "พิมพ์ชนก: เช้านี้ฉันพกขวดมาเอง\nธีร์: น้ำหนักเป็นยังไงตอนใส่กระเป๋า?\nพิมพ์ชนก: เบาดี แล้วความจุก็ตรงตามที่ระบุไว้",
    };
    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-ideas-selected",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-selected",
      selectedConcept,
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        description: "A leak-resistant bottle for commuting.",
        imageUrls: [],
      },
    });

    expect(plan.selectedConceptId).toBe("idea-2");
    expect(
      plan.conceptOptions?.find(option => option.conceptId === "idea-2")
    ).toEqual(selectedConcept);
  });

  it("surfaces the skill error without returning a deterministic plan", async () => {
    mockCallLLMStructured.mockRejectedValueOnce(
      new Error("provider unavailable")
    );

    await expect(
      generateStagedStoryArcPlanWithLLM({
        runId: "run-ideas-error",
        userId: 7,
        tenantId: "tenant-1",
        model: "planning-test-model",
        referenceManifestHash: "refs-error",
        product: {
          productId: "product-1",
          productName: "Travel bottle",
          description: "A leak-resistant bottle for commuting.",
          imageUrls: [],
        },
      })
    ).rejects.toThrow("STAGED_STORY_PLAN_SKILL_FAILED:provider unavailable");
  });
});
