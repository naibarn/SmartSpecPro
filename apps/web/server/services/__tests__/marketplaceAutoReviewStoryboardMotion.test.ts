import { beforeEach, describe, expect, it, vi } from "vitest";
import { callLLMStructured } from "../callLLMStructured";
import {
  buildStagedImagePrompt,
  buildStagedVideoPrompt,
  generateStagedStoryArcPlanWithLLM,
} from "../marketplaceAutoReviewStoryArcPlanner";
import { buildMarketplaceVerticalDramaVideoPromptInput } from "../marketplaceAutoReviewVideoPromptSkillRunner";

vi.mock("../callLLMStructured", () => ({ callLLMStructured: vi.fn() }));
vi.mock("../skillRegistry", () => ({
  syncSingleSkillIfChanged: vi.fn().mockResolvedValue({ synced: false }),
  getSkillByIdAsync: vi.fn().mockResolvedValue({
    systemPrompt: "Use the story skill to author a vivid, natural product story.",
  }),
}));

describe("staged auto review visual motion planning", () => {
  beforeEach(() => {
    vi.mocked(callLLMStructured).mockReset();
    const storyResponse = {
      data: {
        storySummary: "A lively product review told through a real demonstration.",
        conceptOptions: ["1", "2", "3"].map(id => ({
          conceptId: id,
          title: `Idea ${id}`,
          angle: "A visual product demonstration",
          storySummary: "A real use case becomes a playful product test.",
          dialoguePreview:
            "Host: ลองดูตรงนี้สิ\nGuest: อ๋อ พอขยับแบบนี้ก็เห็นจุดเด่นชัดเลย",
        })),
        selectedConceptId: "1",
        shots: Array.from({ length: 9 }, (_, index) => ({
          shotId: index + 1,
          title: `Beat ${index + 1}`,
          storySummary: `The story advances at beat ${index + 1}.`,
          visualSummary: `The host moves the product into the test area at beat ${index + 1}.`,
          cameraDirection: index % 2 ? "handheld close-up tracking right" : "wide shot, then a quick push-in",
          movementDirection: `The host picks up and operates the product for beat ${index + 1}.`,
          transition: "Cut on the movement to the next demonstration.",
          dialogue: `Host: ดูจังหวะนี้นะ ${index + 1}`,
        })),
      },
      modelId: "motion-test-model",
      providerName: "test-provider",
      creditsUsed: 1,
    };
    const dialogueQcResponse = {
      data: {
        reviews: Array.from({ length: 9 }, (_, index) => ({
          shotId: index + 1,
          verdict: "natural",
          issue: "none",
        })),
      },
      modelId: "motion-test-model",
      providerName: "test-provider",
      creditsUsed: 0,
    };
    vi.mocked(callLLMStructured).mockImplementation(async () => {
      const callIndex = vi.mocked(callLLMStructured).mock.calls.length - 1;
      return (callIndex % 2 === 0 ? storyResponse : dialogueQcResponse) as never;
    });
  });

  it("asks the story skill for active, varied visual beats and preserves authored directions", async () => {
    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "motion-plan-test",
      userId: 7,
      tenantId: "tenant-1",
      model: "motion-test-model",
      referenceManifestHash: "motion-refs",
      product: {
        productId: "product-1",
        productName: "เครื่องให้น้ำสัตว์เลี้ยง",
        imageUrls: ["https://example.test/product.png"],
      },
      shotCount: 9,
    });

    const call = vi.mocked(callLLMStructured).mock.calls[0]?.[0] as {
      systemPrompt: string;
    };
    expect(call.systemPrompt).toContain("Keep every shot purposeful and action-led");
    expect(call.systemPrompt).toContain("Persuade through relevant evidence");
    expect(call.systemPrompt).toContain("บทพูดภาษาไทยต้องฟังเหมือนคนคุยกันจริง");
    expect(plan.shots[0]).toMatchObject({
      cameraDirection: "wide shot, then a quick push-in",
      movementDirection: "The host picks up and operates the product for beat 1.",
      transition: "Cut on the movement to the next demonstration.",
    });
  });

  it("adds story-led outfit descriptions only for cast members who opted into wardrobe continuity", async () => {
    await generateStagedStoryArcPlanWithLLM({
      runId: "wardrobe-plan-test",
      userId: 7,
      tenantId: "tenant-1",
      model: "motion-test-model",
      referenceManifestHash: "wardrobe-refs",
      product: {
        productId: "product-1",
        productName: "เครื่องให้น้ำสัตว์เลี้ยง",
        imageUrls: ["https://example.test/product.png"],
      },
      cast: [
        {
          castId: "cast-1",
          name: "โสภา",
          source: "vd_character",
          role: "host",
          wardrobeContext: "casual clothes suitable for a warm home kitchen",
          storyWardrobeContinuity: true,
          storyWardrobeStyle: "thai_traditional",
          imageIndex: 2,
        },
      ],
      shotCount: 9,
    });

    const storyPrompt = vi.mocked(callLLMStructured).mock.calls[0]?.[0] as {
      systemPrompt: string;
      userMessage: string;
    };
    expect(storyPrompt.systemPrompt).toContain("WARDROBE STORY CONTINUITY");
    expect(storyPrompt.systemPrompt).toContain("both the storySummary and visualSummary/action");
    expect(storyPrompt.systemPrompt).toContain(
      "Thai traditional clothing suited to the scene and activity"
    );
    expect(storyPrompt.systemPrompt).toContain(
      "The character portrait is identity-only"
    );
    expect(storyPrompt.systemPrompt).toContain(
      "do not copy clothing, clothing colors, or accessories"
    );
    expect(storyPrompt.systemPrompt).toContain(
      "user-selected wardrobe style overrides clothing shown in character portraits"
    );
    expect(storyPrompt.userMessage).toContain("storyWardrobeContinuity");
    expect(storyPrompt.userMessage).toContain("thai_traditional");
  });

  it("leaves the legacy image prompt unchanged when wardrobe continuity is not selected", () => {
    const plan = {
      planRevision: 1,
      title: "Wardrobe opt-out",
      storySummary: "A character enters a warm kitchen.",
      product: { productId: "p1", productName: "Product", imageUrls: [] },
      shots: [],
      referenceManifestHash: "refs",
      storyPlanHash: "story",
      source: "llm_story_arc" as const,
      authoring: { model: "test", provider: "test", creditsUsed: 0 },
      languagePlan: { summaryLanguage: "en" as const, dialogueLanguage: "en" as const, promptLanguage: "en" as const },
    };
    const shot = {
      shotId: 1,
      title: "Kitchen",
      storySummary: "A character enters a warm kitchen.",
      visualSummary: "A character looks around a warm kitchen.",
      dialogue: "",
      durationSeconds: 10,
    };
    const legacyPrompt = buildStagedImagePrompt({ plan, shot, customManifest: [] });
    const optedOutPrompt = buildStagedImagePrompt({
      plan: {
        ...plan,
        cast: [
          {
            castId: "cast-1",
            name: "โสภา",
            source: "vd_character" as const,
            role: "host" as const,
            storyWardrobeContinuity: false,
            imageIndex: 2,
          },
        ],
      },
      shot,
      customManifest: [],
    });
    expect(optedOutPrompt).toBe(legacyPrompt);
    expect(optedOutPrompt).not.toContain("WARDROBE CONTINUITY:");

    const legacyAutoWardrobePrompt = buildStagedImagePrompt({
      plan: {
        ...plan,
        cast: [
          {
            castId: "cast-1",
            name: "โสภา",
            source: "vd_character" as const,
            role: "host" as const,
            storyWardrobeContinuity: true,
            imageIndex: 2,
          },
        ],
      },
      shot,
      customManifest: [],
    });
    expect(legacyAutoWardrobePrompt).toContain(
      "Choose a concrete outfit for each character that fits the story content"
    );
  });

  it("uses character portraits for identity only when story wardrobe is selected", () => {
    const plan = {
      planRevision: 1,
      title: "Wardrobe identity-only",
      storySummary: "A character prepares a meal in a warm kitchen.",
      product: { productId: "p1", productName: "Product", imageUrls: [] },
      shots: [],
      referenceManifestHash: "refs",
      storyPlanHash: "story",
      source: "llm_story_arc" as const,
      authoring: { model: "test", provider: "test", creditsUsed: 0 },
      languagePlan: {
        summaryLanguage: "en" as const,
        dialogueLanguage: "en" as const,
        promptLanguage: "en" as const,
      },
      cast: [
        {
          castId: "cast-1",
          name: "Sopha",
          source: "vd_character" as const,
          role: "host" as const,
          wardrobeContext: "black business suit from the portrait",
          storyWardrobeContinuity: true,
          storyWardrobeStyle: "thai_traditional" as const,
          imageIndex: 2,
        },
      ],
    };
    const prompt = buildStagedImagePrompt({
      plan,
      shot: {
        shotId: 1,
        title: "Kitchen",
        storySummary: "Sopha cooks in a warm kitchen.",
        visualSummary: "Sopha reaches for garlic beside a glowing cookbook.",
        dialogue: "",
        durationSeconds: 10,
        castInShot: ["cast-1"],
      },
      customManifest: [
        { url: "https://example.test/sopha.png", role: "character", active: true },
      ],
    });

    expect(prompt).toContain("attached character portrait only to preserve face");
    expect(prompt).toContain("Do not copy its clothing");
    expect(prompt).toContain("Thai traditional clothing suited to the scene and activity");
    expect(prompt).not.toContain("black business suit from the portrait");
  });

  it("carries shot-specific action, camera, and transitions into image and video prompts", () => {
    const plan = {
      planRevision: 1,
      title: "Test review",
      storySummary: "A demonstration unfolds.",
      product: { productId: "p1", productName: "Product", imageUrls: [] },
      shots: [],
      referenceManifestHash: "refs",
      storyPlanHash: "story",
      source: "llm_story_arc" as const,
      authoring: { model: "test", provider: "test", creditsUsed: 0 },
      languagePlan: { summaryLanguage: "en" as const, dialogueLanguage: "en" as const, promptLanguage: "en" as const },
    };
    const shot = {
      shotId: 1,
      title: "Demonstration",
      storySummary: "The guest tests the product.",
      visualSummary: "The guest lifts and turns the product toward camera.",
      cameraDirection: "Over-shoulder close-up with a short arc move.",
      movementDirection: "The guest lifts and turns the product to reveal its control.",
      transition: "Match cut on the turning motion.",
      dialogue: "Guest: ดูตรงนี้นะ",
      durationSeconds: 10,
    };

    const imagePrompt = buildStagedImagePrompt({ plan, shot, customManifest: [] });
    const videoPrompt = buildStagedVideoPrompt({ plan, shot });
    for (const prompt of [imagePrompt, videoPrompt]) {
      expect(prompt).toContain(shot.cameraDirection);
      expect(prompt).toContain(shot.movementDirection);
      expect(prompt).toContain(shot.transition);
    }

    const skillInput = buildMarketplaceVerticalDramaVideoPromptInput({
      shotId: shot.shotId,
      shot: { ...shot, dialogue: "" },
      cast: [],
      productName: "Product",
      productFacts: [],
      detectedPeople: [],
      characterPortraits: [],
    });
    expect(skillInput).toContain(shot.cameraDirection);
    expect(skillInput).toContain("APPROVED SHOT ACTION (authoritative)");
    expect(skillInput).toContain(shot.visualSummary);
  });

  it("adds optional emotional direction to the existing story/image/video prompts without an extra story call", async () => {
    const input = {
      runId: "emotional-direction-test",
      userId: 7,
      tenantId: "tenant-1",
      model: "motion-test-model",
      referenceManifestHash: "motion-refs",
      product: {
        productId: "product-1",
        productName: "เครื่องให้น้ำสัตว์เลี้ยง",
        imageUrls: ["https://example.test/product.png"],
      },
      shotCount: 9,
    };
    await generateStagedStoryArcPlanWithLLM(input);
    const baselineCallCount = vi.mocked(callLLMStructured).mock.calls.length;
    const baselineSystemPrompt = (vi.mocked(callLLMStructured).mock.calls[0]?.[0] as { systemPrompt: string }).systemPrompt;
    expect(baselineSystemPrompt).not.toContain("PRODUCT-INSPIRED CONTENT MODE");

    vi.mocked(callLLMStructured).mockClear();
    const plan = await generateStagedStoryArcPlanWithLLM({
      ...input,
      contentMode: "product_inspired",
      emotionalDirection: {
        primaryEmotion: "curiosity",
        deliveryStyle: "friend",
        emotionalArc: "scene_based",
      },
    });

    expect(vi.mocked(callLLMStructured).mock.calls).toHaveLength(baselineCallCount);
    expect(plan.shots).toHaveLength(9);
    expect(plan.shots.map(shot => shot.shotId)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(plan.shots[0]?.emotionalDirection?.shotId).toBe(1);
    expect(plan.shots[0]?.emotionalDirection?.hint).toContain("สีหน้าและสายตา");
    expect(plan.contentMode).toBe("product_inspired");
    const storyPrompt = vi.mocked(callLLMStructured).mock.calls[0]?.[0] as { systemPrompt: string };
    expect(storyPrompt.systemPrompt).toContain("standalone CONTENT video, not a product review");
    expect(storyPrompt.systemPrompt).toContain("it is optional in every scene");
    expect(storyPrompt.systemPrompt).toContain("do not turn scenes into product promotion");

    const basePlan = { ...plan, shots: plan.shots.map(({ emotionalDirection: _direction, ...shot }) => shot) };
    const imageBase = buildStagedImagePrompt({ plan: basePlan, shot: basePlan.shots[0]!, customManifest: [] });
    const videoBase = buildStagedVideoPrompt({ plan: basePlan, shot: basePlan.shots[0]! });
    const imageWithDirection = buildStagedImagePrompt({ plan, shot: plan.shots[0]!, customManifest: [] });
    const inspiredProductImage = buildStagedImagePrompt({
      plan,
      shot: plan.shots[0]!,
      customManifest: [{ url: "https://example.test/product.png", role: "product" }],
    });
    const videoWithDirection = buildStagedVideoPrompt({ plan, shot: plan.shots[0]! });
    expect(imageWithDirection).toContain("อารมณ์");
    expect(videoWithDirection).toContain("อารมณ์");
    expect(imageWithDirection.startsWith(imageBase)).toBe(true);
    expect(videoWithDirection.startsWith(videoBase)).toBe(true);
    expect(inspiredProductImage).toContain("without turning the frame into a sales display");
    expect(videoWithDirection).toMatch(/story-led video|สร้างวีดีโอเล่าเรื่อง/);

    const overriddenShot = {
      ...basePlan.shots[0]!,
      emotionalDirectionOverride: { primaryEmotion: "sophisticated", intensity: 85 },
    };
    expect(buildStagedImagePrompt({ plan: basePlan, shot: overriddenShot, customManifest: [] })).toContain("สุขุม ดูแพง");
    expect(buildStagedVideoPrompt({ plan: basePlan, shot: overriddenShot })).toContain("85/100");
  });

  it("keeps a product-inspired scene product-free when the authored shot does not include it", () => {
    const plan = {
      planRevision: 1,
      title: "Coffee morning story",
      storySummary: "Two friends discuss why the smell of coffee feels comforting in the morning.",
      product: { productId: "p1", productName: "Coffee maker", imageUrls: [] },
      contentMode: "product_inspired" as const,
      shots: [],
      referenceManifestHash: "refs",
      storyPlanHash: "story",
      source: "llm_story_arc" as const,
      authoring: { model: "test", provider: "test", creditsUsed: 0 },
      languagePlan: { summaryLanguage: "en" as const, dialogueLanguage: "en" as const, promptLanguage: "en" as const },
    };
    const shot = {
      shotId: 1,
      title: "Morning aroma",
      storySummary: "A friend remembers the comfort of a familiar morning scent.",
      visualSummary: "Two friends open a kitchen window as morning light enters.",
      movementDirection: "One friend smiles and takes a slow breath.",
      dialogue: "Friend: That smell always reminds me of home.",
      durationSeconds: 10,
    };

    const imagePrompt = buildStagedImagePrompt({
      plan,
      shot,
      customManifest: [{ url: "https://example.test/coffee-maker.png", role: "product" }],
    });
    const videoPrompt = buildStagedVideoPrompt({ plan, shot });

    expect(imagePrompt).toContain("No product reference applies to this shot");
    expect(imagePrompt).toContain("leave the specific product out of frame");
    expect(videoPrompt).toContain("story-led video");
    expect(videoPrompt).not.toContain("product-review video");
  });
});
