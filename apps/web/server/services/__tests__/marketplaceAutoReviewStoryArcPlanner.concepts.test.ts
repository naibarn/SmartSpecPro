import { beforeEach, describe, expect, it, vi } from "vitest";
import { callLLMStructured } from "../callLLMStructured";
import {
  buildStagedImagePrompt,
  buildStagedPlanView,
  buildStagedVideoPrompt,
  callStagedStoryPlannerWithCapacityRetry,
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
    storyDraft: "During a rushed commute, one friend realizes the drink has spilled inside her bag. The other helps clean up, shows how the bottle closes, and checks the listed material and capacity with her. They continue their walk, ending on a small joke about who forgot the drink this time.",
    dialogueDraft: "พิมพ์ชนก: กระเป๋าเปียกอีกแล้ว ฉันนี่ลืมดูฝาทุกที\nธีร์: ลองเช็กว่าหมุนปิดสุดหรือยัง แล้วดูข้อมูลบนขวดด้วย\nพิมพ์ชนก: วัสดุเขียนว่าสเตนเลส ความจุ 500 มิลลิลิตร\nธีร์: ใช่ เล่าตามที่ระบุไว้ได้เลย\nพิมพ์ชนก: งั้นคราวหน้าฉันรับหน้าที่ถือ ส่วนเธอช่วยเตือนเรื่องฝา",
  },
  {
    conceptId: "idea-2",
    title: "Daily use",
    angle: "Follow a real use case",
    storySummary: "Show the product in an everyday routine.",
    dialoguePreview: "พิมพ์ชนก: เช้านี้ฉันพกขวดมาเอง\nธีร์: น้ำหนักเป็นยังไงตอนใส่กระเป๋า?\nพิมพ์ชนก: เบาดี แล้วความจุก็ตรงตามที่ระบุไว้",
    storyDraft: "Two friends prepare for a day out and compare what each packed. One has brought the bottle along and checks the product information before describing it. Their conversation follows the routine from leaving home to taking a break, ending with both realizing they packed snacks but forgot cups.",
    dialogueDraft: "พิมพ์ชนก: วันนี้ฉันลองพกขวดมาเอง\nธีร์: ใส่กระเป๋าแล้วเป็นยังไงบ้าง\nพิมพ์ชนก: รายละเอียดระบุความจุ 500 มิลลิลิตร แล้วก็ใส่ช่องข้างกระเป๋าได้\nธีร์: ดีเลย เดี๋ยวพักตรงม้านั่งค่อยเติมน้ำ\nพิมพ์ชนก: เราเตรียมขนมมาเต็มเลย แต่ลืมแก้วทั้งคู่",
  },
  {
    conceptId: "idea-3",
    title: "Fact check",
    angle: "Review only supported product details",
    storySummary: "Compare visible details with the product specifications.",
    dialoguePreview: "ธีร์: บนรายละเอียดเขียนว่า 500 มิลลิลิตร\nพิมพ์ชนก: ใช่ วัสดุเป็นสเตนเลสตามข้อมูลสินค้า\nธีร์: งั้นรีวิวตามข้อมูลนี้ได้เลย",
    storyDraft: "The characters disagree about what the bottle is made from, so they pause and check the product listing together. They compare only the visible details with the stated material and capacity. The disagreement turns into a playful fact-checking game and ends with them agreeing to describe only what the listing confirms.",
    dialogueDraft: "ธีร์: อันนี้เป็นแก้วหรือสเตนเลสนะ\nพิมพ์ชนก: อย่าเพิ่งเดา ลองดูข้อมูลสินค้าก่อน\nธีร์: เขียนว่าสเตนเลส แล้วความจุ 500 มิลลิลิตร\nพิมพ์ชนก: งั้นพูดแค่นี้ตามข้อมูลที่มี\nธีร์: ชนะหนึ่งข้อ ไว้ฉันหาข้อมูลต่อเอง",
  },
];

const planData = {
  storySummary: "A complete four-shot marketplace review.",
  conceptOptions: concepts,
  selectedConceptId: "idea-1",
  shots: Array.from({ length: 4 }, (_, index) => ({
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

  it("asks for overlay decisions in the shot plan and rejects invented copy", async () => {
    const overlay = { preset: "doodle", placement: "lower", lines: ["Line 1"] };
    mockCallLLMStructured.mockResolvedValueOnce({
      data: { ...planData, shots: planData.shots.map(shot => ({ ...shot, storyOverlay: overlay })) },
      modelId: "planning-test-model", providerName: "test-provider",
    } as never);
    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-overlays", userId: 7, tenantId: "tenant-1", model: "planning-test-model",
      referenceManifestHash: "refs", shotCount: 4, planStoryAnimations: true,
      product: { productId: "p", productName: "Travel bottle", imageUrls: [] },
    });
    expect(mockCallLLMStructured.mock.calls[0][0].systemPrompt).toContain("storyOverlay");
    expect(plan.shots[0].storyOverlay).toEqual(overlay);
    expect(plan.shots[1].storyOverlay).toBe("none");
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
    expect(call.systemPrompt).toContain("FIRST THREE SECONDS");
    expect(call.systemPrompt).toContain("Vary the hook mechanism across options");
    expect(call.systemPrompt).toContain("PRODUCT REVIEW IDEA VARIETY (Auto direction)");
    expect(call.systemPrompt).not.toContain(
      "Traditional product review is one valid option, not the default format."
    );
    expect(call.systemPrompt).toContain(
      "PRODUCT REVIEW CONCEPT DETAIL (Auto direction)"
    );
    expect(plan.conceptOptions?.[0]).toMatchObject({
      storyDraft: expect.any(String),
      dialogueDraft: expect.any(String),
    });
    expect(JSON.parse(call.userMessage)).toMatchObject({
      productDescription: "A leak-resistant bottle for commuting.",
      productSpecs: { volume: "500 ml", material: "stainless steel" },
    });
    expect(call).toMatchObject({
      maxRetries: 1,
      disableProviderFallbacks: true,
    });
  });

  it("applies the selected product demonstration mode to story planning", async () => {
    const base = {
      runId: "run-product-demo-mode",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-product-demo-mode",
      product: {
        productId: "product-demo",
        productName: "Travel bottle",
        description: "A leak-resistant bottle for commuting.",
        specs: { volume: "500 ml" },
        imageUrls: [],
      },
      conceptsOnly: true,
    } as const;

    await generateStagedStoryArcPlanWithLLM({ ...base, productDemoMode: "required" });
    const requiredPrompt = String(mockCallLLMStructured.mock.calls.at(-1)?.[0].systemPrompt);
    expect(requiredPrompt).toContain("Include at least one shot with a clear, visible, practical demonstration");
    expect(requiredPrompt).toContain("Do not invent product capabilities, results, or claims");

    await generateStagedStoryArcPlanWithLLM({ ...base, productDemoMode: "none" });
    const noDemoPrompt = String(mockCallLLMStructured.mock.calls.at(-1)?.[0].systemPrompt);
    expect(noDemoPrompt).toContain("Do not show hands-on product testing, trying, operating, or demonstrating");
    expect(noDemoPrompt).not.toContain("Include at least one shot with a clear, visible, practical demonstration");
  });

  it("retries a temporary in-flight provider capacity response before failing the story draft", async () => {
    vi.useFakeTimers();
    try {
      mockCallLLMStructured.mockRejectedValueOnce(
        new Error(
          "This request would exceed your available credits given your current in-flight requests",
        ),
      );
      const pending = callStagedStoryPlannerWithCapacityRetry({
        systemPrompt: "system",
        userMessage: "{}",
        model: "planning-test-model",
        zodSchema: { parse: value => value } as never,
        userId: 7,
        tenantId: "tenant-1",
      });

      await vi.advanceTimersByTimeAsync(15_000);
      await expect(pending).resolves.toMatchObject({
        modelId: "planning-test-model",
        providerName: "test-provider",
      });
      expect(mockCallLLMStructured).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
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
    expect(call.systemPrompt).toContain("No invented demonstrations or forced product placement");
    expect(call.systemPrompt).not.toContain("cartoon acrobat");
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

  it("makes product-education tone and evidence-led problem solving a high-priority story direction", async () => {
    await generateStagedStoryArcPlanWithLLM({
      runId: "run-product-education",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-product-education",
      product: {
        productId: "product-bottle",
        productName: "Travel bottle",
        description: "A leak-resistant bottle for commuting.",
        specs: { volume: "500 ml", material: "stainless steel" },
        imageUrls: [],
      },
      reviewTone: "product_education",
      storytellingStructure: "product_problem_feature_solution_proof_fit",
      conceptsOnly: true,
    });

    const call = mockCallLLMStructured.mock.calls.at(-1)?.[0] as {
      systemPrompt: string;
      userMessage: string;
    };
    expect(call.systemPrompt).toContain("EDUCATIONAL PRODUCT REVIEW (selected user direction)");
    expect(call.systemPrompt).toContain("Never invent a feature, problem solved, test, result, or firsthand experience");
    expect(call.systemPrompt).toContain(
      "Keep the actual product and its supported features central."
    );
    expect(call.systemPrompt).toContain("EDUCATIONAL PRODUCT REVIEW CONCEPT VARIETY");
    expect(call.systemPrompt).toContain("EDUCATIONAL PRODUCT REVIEW CONCEPT DETAIL");
    expect(call.systemPrompt).toContain("shipping-origin");
    expect(JSON.parse(call.userMessage)).toMatchObject({
      productName: "Travel bottle",
      productSpecs: { volume: "500 ml", material: "stainless steel" },
      reviewTone: "product_education",
      storytellingStructure: "product_problem_feature_solution_proof_fit",
    });
  });

  it("groups supplied field footage into evidence-backed demo beats", async () => {
    await generateStagedStoryArcPlanWithLLM({
      runId: "run-field-demo-review",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-field-demo-review",
      product: {
        productId: "product-lamp",
        productName: "Outdoor lamp",
        description: "A lamp for outdoor areas.",
        specs: { power: "12 W" },
        imageUrls: [],
      },
      reviewTone: "product_field_demo_review",
      storytellingStructure: "product_field_demo_proof_fit_cta",
      conceptsOnly: true,
    });

    const call = mockCallLLMStructured.mock.calls.at(-1)?.[0] as {
      systemPrompt: string;
      userMessage: string;
    };
    expect(call.systemPrompt).toContain(
      "FIELD DEMONSTRATION & REAL-FOOTAGE REVIEW (selected user direction)",
    );
    expect(call.systemPrompt).toContain("analyze visible moments");
    expect(call.systemPrompt).toContain("Never invent assembly steps");
    expect(JSON.parse(call.userMessage)).toMatchObject({
      productName: "Outdoor lamp",
      reviewTone: "product_field_demo_review",
      storytellingStructure: "product_field_demo_proof_fit_cta",
    });
  });

  it("locks a selected tone and structure through concept generation and storyboard authoring", async () => {
    const base = {
      runId: "run-selected-tone-structure",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-selected-tone-structure",
      product: {
        productId: "product-bottle",
        productName: "Travel bottle",
        description: "A leak-resistant bottle for commuting.",
        specs: { volume: "500 ml", material: "stainless steel" },
        imageUrls: [],
      },
      reviewTone: "funny_light",
      storytellingStructure: "aida",
    } as const;

    await generateStagedStoryArcPlanWithLLM({ ...base, conceptsOnly: true });
    const conceptCall = mockCallLLMStructured.mock.calls.at(-1)?.[0] as {
      systemPrompt: string;
      userMessage: string;
    };
    expect(conceptCall.systemPrompt).toContain(
      "EXPLICIT USER-SELECTED STORY DIRECTION LOCK"
    );
    expect(conceptCall.systemPrompt).toContain(
      "All concept options must follow the same explicit tone and structure."
    );
    expect(conceptCall.systemPrompt).toContain(
      "Selected review tone: funny_light"
    );
    expect(JSON.parse(conceptCall.userMessage)).toMatchObject({
      reviewTone: "funny_light",
      storytellingStructure: "aida",
      selectedStoryDirection: {
        reviewTone: "funny_light",
        storytellingStructure: "aida",
      },
    });

    const storyboardCallIndex = mockCallLLMStructured.mock.calls.length;
    await generateStagedStoryArcPlanWithLLM({
      ...base,
      conceptsOnly: false,
      selectedConcept: concepts[0],
    });
    const storyboardCall = mockCallLLMStructured.mock.calls[storyboardCallIndex]?.[0] as {
      systemPrompt: string;
      userMessage: string;
    };
    expect(storyboardCall.systemPrompt).toContain(
      "EXPLICIT USER-SELECTED STORY DIRECTION LOCK"
    );
    expect(storyboardCall.systemPrompt).toContain(
      "After the user confirms a concept, continue that premise while keeping the same selected tone and structure."
    );
    expect(JSON.parse(storyboardCall.userMessage)).toMatchObject({
      reviewTone: "funny_light",
      storytellingStructure: "aida",
      selectedConcept: { conceptId: "idea-1" },
      selectedStoryDirection: {
        reviewTone: "funny_light",
        storytellingStructure: "aida",
      },
    });
  });

  it("always creates three Tips & Knowledge topics and keeps the selected strategy in the prompt", async () => {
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
      data: { ...planData, conceptOptions: tips.slice(0, 3), selectedConceptId: undefined, shots: undefined },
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
    expect(plan.conceptOptions).toHaveLength(3);
    expect(call.zodSchema.safeParse({ conceptOptions: tips.slice(0, 3) }).success).toBe(true);
    expect(call.zodSchema.safeParse({ conceptOptions: tips }).success).toBe(false);
    expect(call.systemPrompt).toContain("TIPS & KNOWLEDGE COMMERCE");
    expect(call.systemPrompt).toContain("follow_for_more_tips");
    expect(call.systemPrompt).not.toContain("REVIEW IDEA VARIETY: Give all three");
    expect(JSON.parse(call.userMessage)).toMatchObject({
      contentMode: "tips_knowledge_commerce",
      tipsKnowledge: {
        subTone: "life_hacks",
        topicCount: 3,
        ctaStrategy: "follow_for_more_tips",
      },
    });
  });

  it("plans the curiosity-to-product story in order and carries its AI-illustration boundary into media prompts", async () => {
    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-curiosity-product-story",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-curiosity-product-story",
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        description: "A reusable bottle for commuting.",
        specs: { volume: "500 ml" },
        imageUrls: ["https://example.test/travel-bottle.png"],
      },
      contentMode: "tips_knowledge_commerce",
      tipsKnowledgeConfig: {
        subTone: "curiosity_product_story",
        topicCount: 3,
        ctaStrategy: "no_sales_cta",
      },
      conceptsOnly: true,
    });

    const call = mockCallLLMStructured.mock.calls.at(-1)?.[0] as {
      userMessage: string;
      systemPrompt: string;
    };
    expect(call.systemPrompt).toContain("CURIOSITY-TO-RELATED-PRODUCT STORY MODE");
    expect(call.systemPrompt).toContain("Before drafting dialogue, put one short product-link sentence");
    expect(call.systemPrompt).toContain("If the link is not natural, choose a different event or concept");
    expect(call.systemPrompt).toContain(
      "striking image/event → a character's question → one brief supported fact or context"
    );
    expect(call.systemPrompt).toContain("do not have them recite a feature list");
    expect(call.systemPrompt).toContain("never use it as evidence of a product result");
    expect(call.systemPrompt).toContain("information-focused CTA");
    expect(plan.creativeMetadata?.contentSubTone).toBe("curiosity_product_story");
    expect(JSON.parse(call.userMessage)).toMatchObject({
      tipsKnowledge: {
        subTone: "curiosity_product_story",
        ctaStrategy: "no_sales_cta",
      },
    });

    const promptPlan = {
      ...plan,
      shots: [
        {
          shotId: 1,
          title: "A surprising reflection",
          storySummary: "A character asks about an unusual reflection.",
          visualSummary: "The character notices a reflection and asks about it.",
          dialogue: "What made that reflection?",
          durationSeconds: 10,
          productInShot: true,
        },
      ],
    };
    const imagePrompt = buildStagedImagePrompt({
      plan: promptPlan,
      shot: promptPlan.shots[0]!,
      customManifest: [
        {
          url: "https://example.test/travel-bottle.png",
          role: "product",
          active: true,
        },
      ],
    });
    const videoPrompt = buildStagedVideoPrompt({
      plan: promptPlan,
      shot: promptPlan.shots[0]!,
      productReferenceCount: 1,
    });
    expect(imagePrompt).toContain("illustration or reenactment");
    expect(imagePrompt).toContain("realistic size relative to people and surroundings");
    expect(videoPrompt).toContain("not as proof that the event happened");
    expect(videoPrompt).toContain("do not imply unsupported causality");

    const productLinkSentence =
      "The bottle's listed 500 ml capacity is relevant to the character's question about what fits in a day bag.";
    const storyboardPlan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-curiosity-product-story-selected",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-curiosity-product-story-selected",
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        description: "A reusable bottle for commuting.",
        specs: { volume: "500 ml" },
        imageUrls: ["https://example.test/travel-bottle.png"],
      },
      contentMode: "tips_knowledge_commerce",
      tipsKnowledgeConfig: {
        subTone: "curiosity_product_story",
        topicCount: 3,
        ctaStrategy: "no_sales_cta",
      },
      selectedConcept: { ...concepts[0]!, angle: productLinkSentence },
      shotCount: 4,
    });
    expect(storyboardPlan.creativeMetadata?.contentSubTone).toBe(
      "curiosity_product_story"
    );
    expect(storyboardPlan.creativeMetadata?.productIntegrationStrategy).toBe(
      productLinkSentence
    );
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

  it("lets product reviews open with a story hook and keeps recommendations optional", async () => {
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

    const call = [...mockCallLLMStructured.mock.calls]
      .reverse()
      .find(([request]) =>
        String(request.systemPrompt).includes(
          "EXPLICIT USER-SELECTED STORY DIRECTION LOCK"
        )
      )?.[0] as {
      systemPrompt: string;
    };
    expect(call.systemPrompt).toContain(
      "EXPLICIT USER-SELECTED STORY DIRECTION LOCK"
    );
    expect(call.systemPrompt).toContain(
      "SELECTED PRODUCT REVIEW IDEA VARIETY"
    );
    expect(call.systemPrompt).toContain(
      "recommendations and direct selling are optional"
    );
    expect(call.systemPrompt).toContain(
      "Keep the review about a relevant product need, verified product facts"
    );
    expect(call.systemPrompt).toContain(
      "recommendations and direct selling are optional unless the user explicitly selected that style."
    );
  });

  it("uses Drama Universe cast as identity references and prioritizes a clear Visual Entertainment hook", async () => {
    await generateStagedStoryArcPlanWithLLM({
      runId: "run-visual-entertainment-identity-only",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-visual-entertainment-identity-only",
      product: {
        productId: "N/A",
        productName: "Visual Entertainment",
        imageUrls: [],
      },
      contentMode: "visual_entertainment",
      reviewTone: "funny_light",
      storytellingStructure: "relatable_story",
      conceptsOnly: true,
      cast: [{
        castId: "cast-1",
        name: "Pimchanok",
        source: "vd_character",
        vdCharacterId: "character-1",
        vdSeriesId: "series-1",
        role: "host",
        descriptor: "SOURCE_BACKSTORY_MARKER: she was exiled after a family betrayal",
        occupation: "SOURCE_OCCUPATION_MARKER: disgraced executive",
        personality: "SOURCE_PERSONALITY_MARKER: carries guilt about her son",
        relationshipContext: "SOURCE_RELATIONSHIP_MARKER: must reconcile with her rival",
        wardrobeContext: "navy pajamas with cream piping",
        voiceProfile: "SOURCE_VOICE_MARKER: speaks like a guarded heiress",
        ageRange: "adult",
        depictsMinor: false,
        imageIndex: 1,
      }],
      dramaUniverseContext: {
        seriesIds: ["series-1"],
        seriesContext: "SOURCE_SERIES_PLOT_MARKER: season arc about exposing a corrupt rival and a secret twin",
        environmentReferences: [{
          label: "SOURCE_LOCATION_MARKER",
          description: "SOURCE_LOCATION_PLOT_MARKER",
        }],
      },
    });

    const call = mockCallLLMStructured.mock.calls.at(-1)?.[0] as {
      systemPrompt: string;
      userMessage: string;
    };
    const userMessage = JSON.parse(call.userMessage);

    expect(call.systemPrompt).toContain("OPEN WITH A CLEAR WOW");
    expect(call.systemPrompt).toContain("one central unusual idea");
    expect(call.systemPrompt).toContain("playful, curious, charming, or uplifting");
    expect(call.systemPrompt).toContain("STANDALONE CAST IDENTITY LOCK");
    expect(call.systemPrompt).toContain(
      "Selected review tone: funny_light"
    );
    expect(call.systemPrompt).toContain(
      "Selected storytelling structure: relatable_story"
    );
    expect(call.systemPrompt).toContain("Use only the selected reference image for appearance");
    expect(call.systemPrompt).not.toContain("SOURCE_BACKSTORY_MARKER");
    expect(call.systemPrompt).not.toContain("SOURCE_RELATIONSHIP_MARKER");
    expect(userMessage.cast).toEqual([{
      castId: "cast-1",
      name: "Pimchanok",
      role: "host",
      ageRange: "adult",
      depictsMinor: false,
      wardrobeContext: "navy pajamas with cream piping",
      identityReferenceOnly: true,
    }]);
    expect(userMessage).toMatchObject({
      reviewTone: "funny_light",
      storytellingStructure: "relatable_story",
      selectedStoryDirection: {
        reviewTone: "funny_light",
        storytellingStructure: "relatable_story",
      },
    });
    expect(userMessage).not.toHaveProperty("dramaUniverse");
    expect(JSON.stringify(userMessage)).not.toContain("SOURCE_");
  });

  it("varies concepts by run and asks for complete reviewable story and dialogue drafts", async () => {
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
    expect(firstCall.systemPrompt).toContain(
      "PRODUCT REVIEW CONCEPT DETAIL (Auto direction)"
    );
    expect(firstCall.systemPrompt).toContain("storyDraft");
    expect(firstCall.systemPrompt).toContain("dialogueDraft");
    expect(firstCall.systemPrompt).toContain(
      "Use prior concepts as inspiration to explore new opportunities"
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
      Array.from({ length: 4 }, (_, index) => index + 1)
    );
    expect(plan.shots[0]?.storySummary).toBe("Visual 1");
  });

  it("bounds an oversized LLM story summary instead of failing the draft", async () => {
    mockCallLLMStructured.mockResolvedValueOnce({
      data: { ...planData, storySummary: "ก".repeat(501) },
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);

    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-oversized-story-summary",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-oversized-story-summary",
      selectedConcept: concepts[0],
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        imageUrls: [],
      },
    });

    expect(plan.storySummary).toHaveLength(500);
  });

  it("keeps saved concept options when a selected-story redraft omits them", async () => {
    const selectedConcept = concepts[1];
    const storyDraftWithoutConceptOptions = {
      storySummary: "A complete four-shot story from the selected concept.",
      shots: planData.shots.map(({ title, visualSummary, dialogue }) => ({
        title,
        visualSummary,
        productInShot: false,
        movementDirection: "Hold on the bottle while the presenter gestures.",
        dialogue,
      })),
    };
    mockCallLLMStructured.mockResolvedValueOnce({
      data: storyDraftWithoutConceptOptions,
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);

    const resultPromise = generateStagedStoryArcPlanWithLLM({
      runId: "run-selected-story-without-concept-options",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-selected-story-without-options",
      selectedConcept,
      preservedConceptOptions: concepts,
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        imageUrls: [],
      },
    }).then(value => ({ value }), error => ({ error }));

    await vi.waitFor(() =>
      expect(mockCallLLMStructured.mock.calls.length).toBeGreaterThanOrEqual(1)
    );
    const call = mockCallLLMStructured.mock.calls[0]?.[0] as {
      zodSchema: { safeParse: (value: unknown) => { success: boolean } };
    };
    expect(call.zodSchema.safeParse(storyDraftWithoutConceptOptions).success).toBe(
      true
    );

    const result = await resultPromise;
    expect(result).not.toHaveProperty("error");
    expect(result.value?.selectedConceptId).toBe(selectedConcept.conceptId);
    expect(result.value?.conceptOptions).toEqual(concepts);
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

    const prompt = mockCallLLMStructured.mock.calls[0]?.[0].systemPrompt;
    expect(prompt).toContain("Preserve the selected opening");
    expect(prompt).toContain("first shot's visualSummary");
    expect(plan.selectedConceptId).toBe("idea-2");
    expect(
      plan.conceptOptions?.find(option => option.conceptId === "idea-2")
    ).toEqual(selectedConcept);
  });

  it("makes one targeted retry when a fixed storyboard shot count fails schema validation", async () => {
    const schemaError = Object.assign(
      new Error("LLM response failed schema validation"),
      {
        zodErrors: {
          issues: [
            {
              code: "too_small",
              exact: true,
              path: ["shots"],
            },
          ],
        },
      }
    );
    const twelveShotPlan = {
      ...planData,
      shots: Array.from({ length: 12 }, (_, index) => ({
        shotId: index + 1,
        title: `Shot ${index + 1}`,
        storySummary: `Beat ${index + 1}`,
        visualSummary: `Visual ${index + 1}`,
        dialogue: `Line ${index + 1}`,
      })),
    };
    mockCallLLMStructured.mockRejectedValueOnce(schemaError);
    mockCallLLMStructured.mockResolvedValueOnce({
      data: twelveShotPlan,
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);

    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-fixed-shot-count-retry",
      userId: 7,
      tenantId: "tenant-1",
      model: "planning-test-model",
      referenceManifestHash: "refs-fixed-shot-count-retry",
      shotCount: 12,
      selectedConcept: concepts[0],
      product: {
        productId: "product-1",
        productName: "Travel bottle",
        description: "A leak-resistant bottle for commuting.",
        imageUrls: [],
      },
    });

    expect(plan.shots).toHaveLength(12);
    const retryCall = mockCallLLMStructured.mock.calls[1]?.[0] as {
      systemPrompt: string;
      userMessage: string;
      maxRetries: number;
    };
    expect(retryCall.systemPrompt).toContain(
      "exactly 12 objects in the shots array"
    );
    expect(retryCall.userMessage).toContain(
      "numbered sequentially from 1 through 12"
    );
    expect(retryCall.maxRetries).toBe(0);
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
