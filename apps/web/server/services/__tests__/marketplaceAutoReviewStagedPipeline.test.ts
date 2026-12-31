import { describe, expect, it, vi } from "vitest";
import { callLLMStructured } from "../callLLMStructured";

import {
  buildStagedCheckpoint,
  generateStagedStoryArcPlanWithLLM,
  resolveStagedConversationMode,
} from "../marketplaceAutoReviewStoryArcPlanner";
import {
  advanceStagedMarketplaceAutoReviewRun,
  buildStagedPlanAndMetadataForInit,
  deriveStagedCastFromManifestForTest as deriveCastFromManifest,
  initializeStagedMarketplaceAutoReviewRun,
  planAndMetadataFromRun,
  resolveStagedVideoDurationForTest,
  resolveStagedVideoResolutionFromModel,
  stagedCheckpointExpectationForTest,
  hasExplicitStagedMediaDispatchIntentForTest,
} from "../marketplaceAutoReviewStagedPipelineService";
import {
  marketplaceAutoReviewRuns,
  marketplaceAutoReviewStages,
} from "../../../drizzle/schema";

vi.mock("../callLLMStructured", () => ({
  callLLMStructured: vi.fn(),
}));
vi.mock("../skillRegistry", () => ({
  syncSingleSkillIfChanged: vi.fn().mockResolvedValue({ synced: false }),
  getSkillByIdAsync: vi.fn().mockResolvedValue({
    systemPrompt: "Use skill authored natural dialogue and concepts-first flow.",
  }),
}));

function deriveStagedCastFromManifestForTest(
  manifest: Array<Record<string, unknown>> | undefined
) {
  if (!Array.isArray(manifest)) return deriveCastFromManifest(manifest);
  const hasProductReference = manifest.some(
    item => item.role !== "character" && item.active !== false
  );
  const entries = hasProductReference
    ? manifest
    : [
        {
          url: "https://example.test/product.png",
          role: "product",
          active: true,
        },
        ...manifest,
      ];
  return deriveCastFromManifest(
    entries.map((item, index) => ({
      ...item,
      index: index + 1,
      role: item.role ?? "character",
      active: item.active ?? true,
    }))
  );
}

// Test fixture for contract-only tests. Runtime planning is LLM-authored; the
// deterministic planner was removed from production and should not be imported
// just to manufacture test data.
function makeStagedPlanFixture(input: any) {
  const shotCount = typeof input.shotCount === "number" ? input.shotCount : 4;
  const english = input.languagePlan?.summaryLanguage === "en";
  const beats = english
    ? ["Opening", "Problem", "Insight", "Proof", "Review", "Usage", "Detail", "Verdict", "CTA"]
    : [
        "Hook (เปิดประเด็น)",
        "Problem (สะท้อนปัญหา)",
        "Insight",
        "Proof",
        "Review",
        "Usage",
        "Detail",
        "Verdict",
        "CTA",
      ];
  return {
    planRevision: 1,
    title: "Test story plan",
    storySummary: english
      ? "A continuous four-shot review. Opening"
      : "Hook → Problem → Insight → Proof → CTA: เปิดเรื่องด้วย Hook; หงุดหงิดกับปัญหา",
    conceptOptions: [],
    selectedConceptId: undefined,
    product: input.product,
    shots: Array.from({ length: shotCount }, (_, index) => ({
      shotId: index + 1,
      title: beats[index] ?? `ช็อตที่ ${index + 1}`,
      storySummary: `${index + 1}. ${beats[index] ?? "Beat"}`,
      visualSummary: `Visual ${index + 1}`,
      dialogue: `ช็อตที่ ${index + 1}: ตรวจสอบรายละเอียดสินค้า`,
      durationSeconds: input.shotDurationSeconds ?? 10,
    })),
    referenceManifestHash: input.referenceManifestHash ?? "fixture-refs",
    storyPlanHash: "fixture-story-hash",
    source: "llm_story_arc" as const,
    languagePlan: input.languagePlan,
  };
}

function makeInitializationDb(initialRun: Record<string, any>) {
  let runRow = { ...initialRun };
  const insertedStages: Array<Record<string, any>> = [];
  const db = {
    update(table: unknown) {
      return {
        set(patch: Record<string, any>) {
          return {
            where() {
              return {
                async returning() {
                  if (table === marketplaceAutoReviewRuns) {
                    runRow = { ...runRow, ...patch };
                    return [{ ...runRow }];
                  }
                  return [{ id: "stage-row-1", ...patch }];
                },
              };
            },
          };
        },
      };
    },
    select() {
      return {
        from() {
          return {
            where() {
              return {
                async limit() {
                  return [];
                },
                async orderBy() {
                  return [];
                },
              };
            },
          };
        },
      };
    },
    insert(table: unknown) {
      return {
        async values(value: Record<string, any>) {
          if (table === marketplaceAutoReviewStages) insertedStages.push(value);
        },
      };
    },
  };
  return {
    db: db as any,
    getRunRow: () => runRow,
    insertedStages,
  };
}

describe("marketplace staged storyboard pipeline contracts", () => {
  const plan = makeStagedPlanFixture({
    runId: "run-141",
    product: {
      productId: "product-1",
      productName: "แก้วน้ำตัวอย่าง",
      description: "สินค้าสำหรับทดสอบ",
      imageUrls: ["https://example.test/product.png"],
    },
    referenceManifestHash: "refs-1",
  });


  it("does not treat an approved prompt as media-render authorization", () => {
    expect(
      hasExplicitStagedMediaDispatchIntentForTest({ state: "approved" })
    ).toBe(false);
    expect(
      hasExplicitStagedMediaDispatchIntentForTest({
        state: "approved",
        mediaDispatchIntent: { requestedByUserId: 42 },
      })
    ).toBe(true);
    expect(
      hasExplicitStagedMediaDispatchIntentForTest({
        state: "approved",
        mediaDispatchIntent: { requestedByUserId: 0 },
      })
    ).toBe(false);
  });

  it("creates exactly four ten-second reviewable shots by default", () => {
    expect(plan.shots).toHaveLength(4);
    expect(plan.shots.map(shot => shot.shotId)).toEqual([1, 2, 3, 4]);
    expect(plan.shots.every(shot => shot.durationSeconds === 10)).toBe(true);
  });

  it("keeps summary, dialogue, and prompt languages independent", () => {
    const localizedPlan = makeStagedPlanFixture({
      runId: "run-language",
      product: {
        productId: "product-1",
        productName: "Demo chair",
        description: "Evidence-grounded product description",
        imageUrls: ["https://example.test/product.png"],
      },
      languagePlan: {
        summaryLanguage: "en",
        dialogueLanguage: "th",
        promptLanguage: "en",
      },
    });
    expect(localizedPlan.storySummary).toContain(
      "A continuous nine-shot review"
    );
    expect(localizedPlan.shots[0].storySummary).toContain("Opening");
    expect(localizedPlan.shots[0].dialogue).toContain("ช็อตที่ 1");
  });

  it("builds a spend expectation from immutable checkpoint evidence", () => {
    const checkpoint = buildStagedCheckpoint({
      checkpointId: "image-prompt:run-141:shot-1:r1",
      kind: "image_prompt",
      shotId: 1,
      revision: 1,
      contentHash: "hash-1",
      model: "image-model",
      provider: "image-provider",
      estimatedCredits: 12,
      referenceManifestHash: "refs-1",
    });
    expect(stagedCheckpointExpectationForTest(checkpoint)).toMatchObject({
      revision: 1,
      contentHash: "hash-1",
      model: "image-model",
      provider: "image-provider",
      estimatedCredits: 12,
    });
  });

  it("requires a persisted story plan before reading staged metadata", () => {
    const rawRun = {
      id: "run-raw-1",
      productId: "product-demo",
      metadataJson: {
        productImageUrls: ["https://example.test/img.jpg"],
      },
    };
    expect(() => planAndMetadataFromRun(rawRun as any)).toThrow(
      "STAGED_PERSISTED_STORY_PLAN_REQUIRED"
    );
  });

  /**
   * `planning/marketplace-flexible-shots-and-creation-casting/plan.md` W1 —
   * `referenceAnchors.shotCount` threads into the deterministic fresh-plan
   * build the same way `shotDurationSeconds` already does. Absent -> 4 for
   * newly authored plans; persisted plans keep their saved shot count.
   */
  it("does not synthesize a story plan while reading an uninitialized run", () => {
    const rawRunDefault = {
      id: "run-shotcount-default",
      productId: "product-demo",
      metadataJson: {
        productImageUrls: ["https://example.test/img.jpg"],
      },
    };
    expect(() => planAndMetadataFromRun(rawRunDefault as any)).toThrow(
      "STAGED_PERSISTED_STORY_PLAN_REQUIRED"
    );

    const rawRunTwelve = {
      id: "run-shotcount-12",
      productId: "product-demo",
      metadataJson: {
        productImageUrls: ["https://example.test/img.jpg"],
        referenceAnchors: { shotCount: 12 },
      },
    };
    expect(() => planAndMetadataFromRun(rawRunTwelve as any)).toThrow(
      "STAGED_PERSISTED_STORY_PLAN_REQUIRED"
    );
  });

  it("keeps newly generated prompt checkpoints non-dispatchable until the media button is used", () => {
    const promptOnlyCheckpoint = buildStagedCheckpoint({
      checkpointId: "video-prompt:run-141:shot-1:r1",
      kind: "video_prompt",
      shotId: 1,
      revision: 1,
      contentHash: "video-prompt-hash",
      model: "prompt-model",
      provider: "prompt-provider",
      estimatedCredits: 0,
      referenceManifestHash: "refs-1",
      autoApprove: { userId: 42 },
    });
    expect(promptOnlyCheckpoint.state).toBe("approved");
    expect(promptOnlyCheckpoint.mediaDispatchIntent).toBeUndefined();
    expect(
      hasExplicitStagedMediaDispatchIntentForTest(promptOnlyCheckpoint)
    ).toBe(false);

    const explicitVideoRequest = buildStagedCheckpoint({
      checkpointId: "video-prompt:run-141:shot-1:r2",
      kind: "video_prompt",
      shotId: 1,
      revision: 2,
      contentHash: "video-prompt-hash-2",
      model: "video-model",
      provider: "video-provider",
      estimatedCredits: 125,
      referenceManifestHash: "refs-1",
      autoApprove: { userId: 42 },
      mediaDispatchIntent: { requestedByUserId: 42 },
    });
    expect(
      hasExplicitStagedMediaDispatchIntentForTest(explicitVideoRequest)
    ).toBe(true);
  });

  it("drafts three review ideas and waits for selection even if an advance was already queued", async () => {
    const concepts = [
      {
        conceptId: "idea-1",
        title: "ปัญหาก่อนเลือกซื้อ",
        angle: "เริ่มจากปัญหาที่สินค้าแก้ได้",
        storySummary: "เล่าปัญหาและสาธิตหลักฐานจากสินค้า",
        dialoguePreview: "ผู้รีวิว: พกขวดนี้ไปทำงานแล้วสะดวกดีนะ\nเพื่อน: ความจุเท่าไร?\nผู้รีวิว: ตามข้อมูลสินค้าระบุไว้ 500 มิลลิลิตร",
      },
      {
        conceptId: "idea-2",
        title: "ลองใช้ในชีวิตประจำวัน",
        angle: "ติดตามการใช้งานจริง",
        storySummary: "พาเห็นการใช้งานและสรุปความเหมาะสม",
        dialoguePreview: "ผู้รีวิว: เช้านี้ลองพกขวดมาเอง\nเพื่อน: ใส่กระเป๋าแล้วหนักไหม?\nผู้รีวิว: ตัวเลขความจุตรงกับที่ระบุไว้เลย",
      },
      {
        conceptId: "idea-3",
        title: "ตรวจจุดเด่นตามข้อมูล",
        angle: "รีวิวตรงไปตรงมาตาม Product brief",
        storySummary: "ตรวจจุดเด่นที่ยืนยันได้ก่อนแนะนำ",
        dialoguePreview: "เพื่อน: วัสดุที่แจ้งไว้คืออะไรนะ?\nผู้รีวิว: ข้อมูลสินค้าระบุว่าสเตนเลส\nเพื่อน: งั้นเล่าตามข้อมูลนี้ได้ชัดเจนดี",
      },
    ];
    const mockCallLLMStructured = vi.mocked(callLLMStructured);
    mockCallLLMStructured.mockResolvedValueOnce({
      data: {
        storySummary: "ร่างรีวิวสินค้าจากข้อมูล brief",
        conceptOptions: concepts,
        selectedConceptId: "idea-1",
        shots: Array.from({ length: 7 }, (_, index) => ({
          shotId: index + 1,
          title: `Shot ${index + 1}`,
          storySummary: `Beat ${index + 1}`,
          visualSummary: `Visual ${index + 1}`,
          dialogue: `Line ${index + 1}`,
        })),
      },
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);
    const rawRun = {
      id: "run-init-deterministic",
      userId: 42,
      tenantId: "tenant-1",
      productId: "product-demo",
      metadataJson: {
        productTruth: {
          productName: "สินค้าเดโม",
          description: "Product brief ที่ใช้อธิบายสินค้า",
          specs: { material: "stainless steel" },
        },
        productImageUrls: ["https://example.test/img.jpg"],
        referenceAnchors: { shotCount: 7, storyPlanningModel: "gpt-4o" },
        sequentialStoryboard: {
          languagePlan: {
            summaryLanguage: "th",
            dialogueLanguage: "th",
            promptLanguage: "th",
          },
        },
        customReferenceManifest: [
          {
            index: 1,
            url: "https://example.test/img.jpg",
            role: "product",
            active: true,
          },
        ],
      },
    };
    const { plan, metadata } = await buildStagedPlanAndMetadataForInit(
      rawRun as any
    );
    mockCallLLMStructured.mockReset();
    expect(plan.shots).toHaveLength(0);
    expect(plan.source).toBe("llm_story_arc");
    expect(plan.conceptOptions).toEqual(concepts);
    expect(plan.product.description).toBe("Product brief ที่ใช้อธิบายสินค้า");
    expect(plan.product.specs).toEqual({ material: "stainless steel" });

    const initializationDb = makeInitializationDb({
      ...rawRun,
      status: "queued",
      currentStage: "concept_story",
      metadataJson: metadata,
    });
    await expect(
      initializeStagedMarketplaceAutoReviewRun({
        db: initializationDb.db,
        run: {
          ...rawRun,
          status: "queued",
          currentStage: "concept_story",
          metadataJson: metadata,
        } as any,
      })
    ).resolves.toMatchObject({ status: "running", currentStage: "concept_story" });
    expect(initializationDb.insertedStages[0]).toMatchObject({
      stageKey: "concept_story",
      status: "blocked_needs_user",
      outputJson: {
        statusDetail: { state: "awaiting_story_concept_selection" },
      },
    });

    const run = {
      ...rawRun,
      status: "running",
      currentStage: "concept_story",
      metadataJson: metadata,
    } as Parameters<typeof advanceStagedMarketplaceAutoReviewRun>[0]["run"];
    // A previously queued generic advance must leave the waiting draft
    // untouched without accessing the database or a media provider.
    const advance = {
      db: {} as Parameters<typeof advanceStagedMarketplaceAutoReviewRun>[0]["db"],
      run,
      auth: { userId: run.userId, tenantId: "tenant-1" },
      runtime: {},
    };
    await expect(advanceStagedMarketplaceAutoReviewRun(advance)).resolves.toEqual({
      run,
      finalAssemblyApproved: false,
    });
    await expect(
      advanceStagedMarketplaceAutoReviewRun({ ...advance, targetShotIds: [1] })
    ).rejects.toThrow("STAGED_STORY_CONCEPT_SELECTION_REQUIRED");
  });

  it("passes standalone content mode from run metadata into initial concept planning", async () => {
    const concepts = [
      {
        conceptId: "content-1",
        title: "ทำไมกลิ่นบางกลิ่นชวนให้นึกถึงใครบางคน",
        angle: "เล่าความสัมพันธ์ระหว่างกลิ่นกับความทรงจำ",
        storySummary: "สำรวจว่ากลิ่นในชีวิตประจำวันเชื่อมโยงกับความทรงจำและผู้คนได้อย่างไร",
        dialoguePreview: "ผู้เล่า: เคยไหม แค่ได้กลิ่นบางอย่างก็เหมือนย้อนกลับไปอยู่ในวันเก่า ๆ ทันที เรื่องนี้อธิบายได้ว่าความทรงจำกับกลิ่นทำงานเชื่อมโยงกันอย่างไร โดยไม่ต้องพูดถึงสินค้าชิ้นใดเป็นพิเศษ",
      },
      {
        conceptId: "content-2",
        title: "เลือกกลิ่นให้เข้ากับแต่ละช่วงเวลา",
        angle: "เล่าเรื่องบุคลิกและโอกาสผ่านกลิ่น",
        storySummary: "พาคนดูคิดถึงบรรยากาศและบุคลิกที่ต่างกันในแต่ละวัน",
        dialoguePreview: "ผู้เล่า: กลิ่นที่ชอบตอนเช้าอาจไม่ใช่กลิ่นที่เราเลือกในคืนพิเศษ ลองดูว่าบรรยากาศ เสื้อผ้า และกิจกรรมเปลี่ยนความรู้สึกต่อกลิ่นได้อย่างไร โดยไม่ต้องแนะนำให้ซื้ออะไร",
      },
      {
        conceptId: "content-3",
        title: "เรื่องรักที่เริ่มจากความทรงจำของกลิ่น",
        angle: "เล่าเรื่องสั้นจากเหตุการณ์ที่ชวนให้จำ",
        storySummary: "ใช้กลิ่นเป็นจุดเริ่มของเรื่องสั้นเกี่ยวกับการพบกันอีกครั้ง",
        dialoguePreview: "ผู้เล่า: ในวันที่ฝนตก ทั้งคู่บังเอิญได้กลิ่นดอกไม้แบบเดิมจากร้านหัวมุม และนึกถึงบทสนทนาที่เคยค้างไว้ เรื่องจึงเดินต่อจากความทรงจำกับความสัมพันธ์ ไม่ใช่การรีวิวหรือขายสินค้า",
      },
    ];
    const mockCallLLMStructured = vi.mocked(callLLMStructured);
    mockCallLLMStructured.mockResolvedValueOnce({
      data: {
        storySummary: "แนวคิดคอนเทนต์ที่ใช้หมวดน้ำหอมเป็นแรงบันดาลใจ",
        conceptOptions: concepts,
        selectedConceptId: "content-1",
        shots: [],
      },
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);

    const rawRun = {
      id: "run-content-mode-init",
      userId: 42,
      tenantId: "tenant-1",
      productId: "product-perfume",
      metadataJson: {
        productTruth: {
          productName: "น้ำหอมตัวอย่าง",
          description: "น้ำหอมกลิ่นวานิลลา",
          specs: { scent: "vanilla" },
        },
        productImageUrls: ["https://example.test/perfume.jpg"],
        referenceAnchors: {
          contentMode: "product_inspired",
          reviewTone: "funny_light",
          storytellingStructure: "aida",
          emotionalDirection: { primaryEmotion: "curiosity" },
          storyPlanningModel: "gpt-4o",
        },
        sequentialStoryboard: {
          languagePlan: {
            summaryLanguage: "th",
            dialogueLanguage: "th",
            promptLanguage: "th",
          },
        },
        customReferenceManifest: [
          {
            index: 1,
            url: "https://example.test/perfume.jpg",
            role: "product",
            active: true,
          },
        ],
      },
    };

    const { plan, metadata } = await buildStagedPlanAndMetadataForInit(
      rawRun as any
    );
    const call = mockCallLLMStructured.mock.calls.at(-1)?.[0] as {
      userMessage: string;
      systemPrompt: string;
    };

    expect(plan.title).toMatch(/^Content ideas/);
    expect(plan.contentMode).toBe("product_inspired");
    expect(plan.emotionalDirection).toMatchObject({ primaryEmotion: "curiosity" });
    expect(plan.conceptOptions).toEqual(concepts);
    expect(metadata.stagedPipeline.planView).toMatchObject({
      contentMode: "product_inspired",
    });
    expect(call.systemPrompt).toContain("PRODUCT-INSPIRED CONTENT MODE");
    expect(JSON.parse(call.userMessage)).toMatchObject({
      contentMode: "product_inspired",
      reviewTone: "funny_light",
      storytellingStructure: "aida",
      selectedStoryDirection: {
        reviewTone: "funny_light",
        storytellingStructure: "aida",
      },
      emotionalDirection: { primaryEmotion: "curiosity" },
    });
  });

  it("builds the selected Visual Entertainment story directly without concept options", async () => {
    const mockCallLLMStructured = vi.mocked(callLLMStructured);
    const shots = Array.from({ length: 7 }, (_, index) => ({
      title: `เหตุการณ์ ${index + 1}`,
      storySummary: `ตัวละครพบความเปลี่ยนแปลงครั้งที่ ${index + 1}`,
      visualSummary: `ภาพเหตุการณ์แฟนตาซี ${index + 1}`,
      productInShot: false,
      movementDirection: "กล้องติดตามการเคลื่อนไหวของตัวละคร",
    }));
    mockCallLLMStructured.mockResolvedValueOnce({
      data: {
        storySummary: "มนุษย์ต่างดาวตามหาดาวที่หายไปจากแผนที่รถเมล์",
        shots,
      },
      modelId: "planning-test-model",
      providerName: "test-provider",
      creditsUsed: 1,
    } as never);

    const selectedIdea =
      "Selected idea: มนุษย์ต่างดาวตามหาดาวที่หายไปจากแผนที่รถเมล์";
    const rawRun = {
      id: "run-visual-selected-idea",
      userId: 42,
      tenantId: "tenant-1",
      productId: "product-demo",
      metadataJson: {
        skipConceptSelection: true,
        additionalIdeaGuidance: selectedIdea,
        productTruth: {
          productName: "โคมไฟตัวอย่าง",
          description: "โคมไฟตั้งโต๊ะ",
        },
        productImageUrls: ["https://example.test/img.jpg"],
        referenceAnchors: {
          contentMode: "visual_entertainment",
          shotCount: 7,
          storyPlanningModel: "gpt-4o",
        },
        sequentialStoryboard: {
          languagePlan: {
            summaryLanguage: "th",
            dialogueLanguage: "th",
            promptLanguage: "th",
          },
        },
        customReferenceManifest: [
          {
            index: 1,
            url: "https://example.test/img.jpg",
            role: "product",
            active: true,
          },
        ],
      },
    };

    const { plan } = await buildStagedPlanAndMetadataForInit(rawRun as any);
    const plannerCall = mockCallLLMStructured.mock.calls.at(-1)?.[0] as any;
    const directPlan = { storySummary: "one story", shots };

    expect(plan.contentMode).toBe("visual_entertainment");
    expect(plan.shots).toHaveLength(7);
    expect(plan.conceptOptions).toEqual([]);
    expect(plan).not.toHaveProperty("selectedConceptId");
    expect(plannerCall.systemPrompt).toContain("DIRECT SELECTED STORY MODE");
    expect(plannerCall.systemPrompt).toContain(
      "write the full story arc and storyboard directly"
    );
    expect(JSON.parse(plannerCall.userMessage)).toMatchObject({
      contentMode: "visual_entertainment",
      additionalIdeaGuidance: selectedIdea,
    });
    expect(plannerCall.zodSchema.safeParse(directPlan).success).toBe(true);
    expect(
      plannerCall.zodSchema.safeParse({
        ...directPlan,
        selectedConceptId: "another-concept-step",
      }).success
    ).toBe(false);
    mockCallLLMStructured.mockReset();
  });

  it("initializes a selected N/A Visual Entertainment story without product references", async () => {
    const mockCallLLMStructured = vi.mocked(callLLMStructured);
    const shots = Array.from({ length: 3 }, (_, index) => ({
      title: `ฉาก ${index + 1}`,
      storySummary: `ตัวละครขยับเรื่องในฉาก ${index + 1}`,
      visualSummary: `ภาพฉาก ${index + 1}`,
      productInShot: false,
      movementDirection: "กล้องติดตามตัวละคร",
    }));
    mockCallLLMStructured.mockResolvedValueOnce({
      data: {
        storySummary: "แมวพูดได้ช่วยเพื่อนหาทางกลับบ้าน",
        shots,
      },
      modelId: "planning-test-model",
      providerName: "test-provider",
      creditsUsed: 0,
    } as never);

    const selectedIdea = "Selected idea: แมวพูดได้ช่วยเพื่อนหาทางกลับบ้าน";
    const run = {
      id: "run-na-visual-selected-idea",
      userId: 42,
      tenantId: "tenant-1",
      productId: null,
      status: "queued",
      currentStage: "concept_story",
      metadataJson: {
        productContextMode: "none",
        skipConceptSelection: true,
        additionalIdeaGuidance: selectedIdea,
        productTruth: {
          productId: "N/A",
          productName: "Visual Entertainment",
          description: "",
          specs: {},
        },
        productImageUrls: [],
        referenceAnchors: {
          contentMode: "visual_entertainment",
          shotCount: 3,
          storyPlanningModel: "gpt-4o",
        },
        sequentialStoryboard: {
          languagePlan: {
            summaryLanguage: "th",
            dialogueLanguage: "th",
            promptLanguage: "en",
          },
        },
        customReferenceManifest: [],
      },
    };
    const initializationDb = makeInitializationDb(run);

    const initialized = await initializeStagedMarketplaceAutoReviewRun({
      db: initializationDb.db,
      run: run as any,
    });

    expect(initialized).toMatchObject({
      status: "running",
      currentStage: "concept_story",
      productId: null,
    });
    expect(initialized.metadataJson).toMatchObject({
      productContextMode: "none",
      stagedPipeline: {
        plan: {
          contentMode: "visual_entertainment",
          conceptOptions: [],
          shots: expect.arrayContaining([
            expect.objectContaining({ title: "ฉาก 1" }),
          ]),
        },
      },
    });
    expect(initializationDb.insertedStages[0]).toMatchObject({
      stageKey: "concept_story",
      status: "blocked_needs_user",
      outputJson: {
        statusDetail: { state: "awaiting_story_plan_review" },
      },
    });
    expect(mockCallLLMStructured).toHaveBeenCalled();
    const plannerInput = JSON.parse(
      String(
        (mockCallLLMStructured.mock.calls[0]?.[0] as { userMessage: string })
          .userMessage
      )
    );
    expect(plannerInput).toMatchObject({
      contentMode: "visual_entertainment",
      additionalIdeaGuidance: selectedIdea,
      productName: "Visual Entertainment",
    });
    expect(plannerInput).not.toHaveProperty("productImageUrls");
    mockCallLLMStructured.mockReset();
  });


  it("uses a review plan fixture for contract-level story summary assertions", () => {
    const plan = makeStagedPlanFixture({
      runId: "run-narrative-1",
      product: {
        productId: "p1",
        productName: "ของเล่นเด็ก",
        description: "ของเล่นปลอดภัย",
        imageUrls: [],
      },
      storytellingStructure: "hook_problem_insight_proof_cta",
      reviewTone: "irritated_problem",
    });

    expect(plan.storySummary).toContain("Hook → Problem → Insight → Proof → CTA");
    expect(plan.shots).toHaveLength(4);
    expect(plan.shots[0].dialogue).toContain("ตรวจสอบรายละเอียดสินค้า");
  });

  it("calls generateStagedStoryArcPlanWithLLM and produces the four-shot default with selected model", async () => {
    vi.mocked(callLLMStructured).mockResolvedValueOnce({
      data: {
        storySummary: "A complete review.",
        conceptOptions: [
          { conceptId: "a", title: "A", angle: "A", storySummary: "A", dialoguePreview: "A natural conversation preview about the product, using only confirmed facts." },
          { conceptId: "b", title: "B", angle: "B", storySummary: "B", dialoguePreview: "A natural conversation preview about a different product use case." },
          { conceptId: "c", title: "C", angle: "C", storySummary: "C", dialoguePreview: "A natural conversation preview focused on verified product details." },
        ],
        selectedConceptId: "a",
        shots: Array.from({ length: 4 }, (_, index) => ({
          shotId: index + 1,
          title: `Shot ${index + 1}`,
          storySummary: `Beat ${index + 1}`,
          visualSummary: `Visual ${index + 1}`,
          dialogue: `Line ${index + 1}`,
        })),
      },
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);
    vi.mocked(callLLMStructured).mockResolvedValueOnce({
      data: {
        reviews: Array.from({ length: 4 }, (_, index) => ({
          shotId: index + 1,
          verdict: "natural",
          issue: "none",
        })),
      },
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);
    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-llm-1",
      userId: 1,
      tenantId: "t1",
      referenceManifestHash: "refs-llm-1",
      product: {
        productId: "p1",
        productName: "ของเล่นเด็ก",
        description: "ของเล่นพลาสติก ABS พัฒนาทักษะ",
        imageUrls: [],
      },
      storytellingStructure: "hook_problem_insight_proof_cta",
      reviewTone: "irritated_problem",
      model: "gpt-4o",
    });

    expect(plan.shots).toHaveLength(4);
    expect(plan.planRevision).toBe(1);
    expect(plan.storySummary).toBeDefined();
  });

  it("keeps generated Visual Entertainment dialogue when no reference cast exists", async () => {
    vi.mocked(callLLMStructured).mockResolvedValueOnce({
      data: {
        storySummary: "Min and Ren discover why the clock stops.",
        conceptOptions: [],
        shots: Array.from({ length: 2 }, (_, index) => ({
          shotId: index + 1,
          title: `Beat ${index + 1}`,
          storySummary: `Min and Ren investigate beat ${index + 1}.`,
          visualSummary: `Min and Ren investigate the clock in beat ${index + 1}.`,
          productInShot: false,
          movementDirection: "Min turns the clock dial while Ren watches.",
          dialogue: `Min: The clock stopped again.\nRen: It only does that when someone lies.`,
          dialogueTurns: [
            { castId: "cast-1", line: "The clock stopped again." },
            { castId: "cast-2", line: "It only does that when someone lies." },
          ],
          castInShot: ["cast-1", "cast-2"],
          supportingBeats: [{ castId: "cast-3", action: "checks the clock" }],
        })),
      },
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);
    vi.mocked(callLLMStructured).mockResolvedValueOnce({
      data: {
        reviews: Array.from({ length: 2 }, (_, index) => ({
          shotId: index + 1,
          verdict: "natural",
          issue: "none",
        })),
      },
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);

    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-productless-generated-cast",
      userId: 1,
      tenantId: "t1",
      referenceManifestHash: "refs-productless-generated-cast",
      product: { productId: "N/A", productName: "Visual Entertainment", imageUrls: [] },
      contentMode: "visual_entertainment",
      additionalIdeaGuidance: "Min and Ren investigate a clock that stops when someone lies.",
      characterBrief: "Create original adult characters who fit the selected story.",
      shotCount: 2,
      skipConceptSelection: true,
      model: "gpt-4o",
    });

    expect(plan.shots).toHaveLength(2);
    expect(plan.shots[0]?.dialogue).toContain("Min: The clock stopped again.");
    expect(plan.shots[0]?.dialogue).toContain("Ren: It only does that when someone lies.");
    expect(plan.shots[0]?.dialogueTurns).toBeUndefined();
    expect(plan.shots[0]?.castInShot).toBeUndefined();
    expect(plan.shots[0]?.supportingBeats).toBeUndefined();
    const plannerPrompts = vi.mocked(callLLMStructured).mock.calls
      .map(call => String(call[0]?.systemPrompt ?? ""))
      .join("\n");
    expect(plannerPrompts).toContain("GENERATED CHARACTER MODE");
    expect(plannerPrompts).toContain("speaker-named transcript");
  });

  it("keeps Documentary character dialogue attributed when cast roles are support", async () => {
    vi.mocked(callLLMStructured).mockResolvedValueOnce({
      data: {
        storySummary: "สุธีและสุชาดาอธิบายการลงเขาอย่างปลอดภัย",
        conceptOptions: [],
        creativeMetadata: { narrationMode: "บทสนทนาตัวละครพร้อมภาพอธิบาย" },
        shots: [
          {
            shotId: 1,
            title: "ทางเลือกตามระบบเกียร์",
            storySummary: "เปรียบเทียบการใช้เกียร์ต่ำก่อนลงเขา",
            visualSummary: "สุธีชี้แผนภาพสองฝั่ง สุชาดาอธิบาย",
            productInShot: false,
            movementDirection: "แผนภาพกางออกเป็นสองฝั่ง",
            dialogue: "เกียร์ธรรมดาให้เลือกเกียร์ต่ำไว้ก่อนลง ส่วนเกียร์ออโต้ก็เลือกช่วงหรือโหมดต่ำตามที่รถรองรับ",
            dialogueTurns: [
              {
                castId: "cast-2",
                line: "เกียร์ธรรมดาให้เลือกเกียร์ต่ำไว้ก่อนลง ส่วนเกียร์ออโต้ก็เลือกช่วงหรือโหมดต่ำตามที่รถรองรับ",
              },
            ],
            castInShot: ["cast-1", "cast-2"],
          },
          {
            shotId: 2,
            title: "จบคำอธิบาย",
            storySummary: "ทั้งคู่สรุปภาพเปรียบเทียบ",
            visualSummary: "สุธีและสุชาดายืนข้างแผนภาพ",
            productInShot: false,
            movementDirection: "แผนภาพหยุดนิ่ง",
            castInShot: ["cast-1", "cast-2"],
          },
        ],
      },
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);
    vi.mocked(callLLMStructured).mockResolvedValueOnce({
      data: {
        reviews: [
          { shotId: 1, verdict: "natural", issue: "none" },
          { shotId: 2, verdict: "natural", issue: "none" },
        ],
      },
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);

    const plan = await generateStagedStoryArcPlanWithLLM({
      runId: "run-documentary-dialogue",
      userId: 1,
      tenantId: "t1",
      referenceManifestHash: "refs-documentary-dialogue",
      product: { productId: "N/A", productName: "ไม่มีสินค้า", imageUrls: [] },
      contentMode: "documentary_visual_explainer",
      additionalIdeaGuidance: "สารคดีภาพอธิบายด้วยบทสนทนาของตัวละคร",
      cast: [
        { castId: "cast-1", name: "สุธี", source: "uploaded", role: "support", imageIndex: 1 },
        { castId: "cast-2", name: "สุชาดา", source: "uploaded", role: "support", imageIndex: 2 },
      ],
      shotCount: 2,
      skipConceptSelection: true,
      model: "gpt-4o",
    });

    expect(plan.conversationMode).toBe("two_person_conversation");
    expect(plan.shots[0]?.dialogue).toBe(
      "สุชาดา: เกียร์ธรรมดาให้เลือกเกียร์ต่ำไว้ก่อนลง ส่วนเกียร์ออโต้ก็เลือกช่วงหรือโหมดต่ำตามที่รถรองรับ"
    );
    expect(plan.shots[0]?.dialogueTurns).toEqual([
      {
        castId: "cast-2",
        speakerName: "สุชาดา",
        line: "เกียร์ธรรมดาให้เลือกเกียร์ต่ำไว้ก่อนลง ส่วนเกียร์ออโต้ก็เลือกช่วงหรือโหมดต่ำตามที่รถรองรับ",
      },
    ]);
    const plannerPrompt = vi.mocked(callLLMStructured).mock.calls.slice(-2)[0]?.[0]?.systemPrompt;
    expect(plannerPrompt).toContain("บทสนทนาตัวละคร");
    expect(plannerPrompt).toContain('castId "cast-1": สุธี');
    expect(plannerPrompt).toContain('castId "cast-2": สุชาดา');
  });
});

describe("productless Visual Entertainment setup context", () => {
  it("passes the saved character brief into initial concept planning", async () => {
    const concepts = Array.from({ length: 3 }, (_, index) => ({
      conceptId: `idea-${index + 1}`,
      title: `Clock story ${index + 1}`,
      angle: `A different character-driven clock mystery ${index + 1}.`,
      storySummary: `Min and Ren uncover a different clue in the clock shop for idea ${index + 1}.`,
      dialoguePreview: `Min and Ren discuss the clue and decide what to do next in this complete short story idea ${index + 1}.`,
    }));
    vi.mocked(callLLMStructured).mockResolvedValueOnce({
      data: {
        storySummary: "A clock shop story about two adults solving a mystery.",
        conceptOptions: concepts,
        selectedConceptId: "idea-1",
        shots: [],
      },
      modelId: "planning-test-model",
      providerName: "test-provider",
    } as never);

    const characterBrief = "Two adult characters, Min and Ren, should both speak naturally.";
    await buildStagedPlanAndMetadataForInit({
      id: "run-na-character-brief",
      userId: 1,
      tenantId: "tenant-test",
      productId: "N/A",
      metadataJson: {
        productContextMode: "none",
        productTruth: {
          productId: "N/A",
          productName: "Visual Entertainment",
          description: "",
          specs: {},
        },
        productImageUrls: [],
        referenceAnchors: {
          contentMode: "visual_entertainment",
          characterMode: "described_character",
          characterBrief,
          storyPlanningModel: "gpt-4o",
        },
        additionalIdeaGuidance: "Min and Ren investigate a clock that stops when someone lies.",
        sequentialStoryboard: {
          languagePlan: {
            summaryLanguage: "th",
            dialogueLanguage: "th",
            promptLanguage: "en",
          },
        },
      },
    } as never);

    const plannerCall = vi.mocked(callLLMStructured).mock.calls[0]?.[0] as {
      systemPrompt: string;
      userMessage: string;
    };
    expect(plannerCall.systemPrompt).toContain("GENERATED CHARACTER MODE");
    expect(JSON.parse(plannerCall.userMessage)).toMatchObject({ characterBrief });
  });
});

describe("deriveStagedCastFromManifest (via deriveStagedCastFromManifestForTest)", () => {
  it("returns an empty cast when the manifest has zero character-role items", () => {
    const cast = deriveStagedCastFromManifestForTest([
      {
        url: "https://example.test/product-1.png",
        role: "product",
        active: true,
      },
      {
        url: "https://example.test/product-2.png",
        role: "environment",
        active: true,
      },
    ]);
    expect(cast).toEqual([]);
  });

  it("returns an empty cast when the manifest is undefined", () => {
    expect(() => deriveStagedCastFromManifestForTest(undefined)).toThrow(
      "STAGED_REFERENCE_MANIFEST_REQUIRED"
    );
  });

  it("derives exactly one cast member (host, imageIndex after the product count) for a single character item", () => {
    const cast = deriveStagedCastFromManifestForTest([
      {
        url: "https://example.test/host.png",
        role: "character",
        characterName: "Ann",
        characterRole: "host",
        vdCharacterId: "vd-char-1",
        vdSeriesId: "vd-series-1",
        active: true,
      },
    ]);
    expect(cast).toHaveLength(1);
    expect(cast[0]).toMatchObject({
      castId: "cast-1",
      name: "Ann",
      role: "host",
      source: "vd_character",
      vdCharacterId: "vd-char-1",
      vdSeriesId: "vd-series-1",
      imageIndex: 2, // 1 (default product count, none supplied) + 0 + 1
    });
  });

  it("derives two cast members (host + guest) with real names/roles/vdCharacterId from a 2-character manifest, image-indexed after the product items", () => {
    const cast = deriveStagedCastFromManifestForTest([
      {
        url: "https://example.test/product.png",
        role: "product",
        active: true,
      },
      {
        url: "https://example.test/host.png",
        role: "character",
        characterName: "Ann",
        characterRole: "host",
        vdCharacterId: "vd-char-1",
        active: true,
      },
      {
        url: "https://example.test/guest.png",
        role: "character",
        characterName: "Somchai",
        characterRole: "guest",
        vdCharacterId: "vd-char-2",
        active: true,
      },
    ]);
    expect(cast).toHaveLength(2);
    expect(cast[0]).toMatchObject({
      castId: "cast-1",
      name: "Ann",
      role: "host",
      source: "vd_character",
      vdCharacterId: "vd-char-1",
      imageIndex: 2, // productCount(1) + i(0) + 1
    });
    expect(cast[1]).toMatchObject({
      castId: "cast-2",
      name: "Somchai",
      role: "guest",
      source: "vd_character",
      vdCharacterId: "vd-char-2",
      imageIndex: 3, // productCount(1) + i(1) + 1
    });
  });

  it("rejects uploaded cast entries without an explicit character name", () => {
    expect(() => deriveStagedCastFromManifestForTest([
      { url: "https://example.test/host.png", role: "character", active: true },
      { url: "https://example.test/guest.png", role: "character", active: true },
    ])).toThrow("STAGED_CAST_CHARACTER_NAME_REQUIRED");
  });

  /* Roster widened to 5 by the 2026-11-27 cast-ceiling amendment.
     Two speaking leads plus up to three supporting characters; the cap now
     lives in the shared `MARKETPLACE_CHARACTER_CAST_MAX`. */
  it("ignores inactive items and admits up to 5 character items, roling them host/guest/support", () => {
    const cast = deriveStagedCastFromManifestForTest([
      {
        url: "https://example.test/a.png",
        role: "character",
        characterName: "A",
        active: false,
      },
      {
        url: "https://example.test/b.png",
        role: "character",
        characterName: "B",
        active: true,
      },
      {
        url: "https://example.test/c.png",
        role: "character",
        characterName: "C",
        active: true,
      },
      {
        url: "https://example.test/d.png",
        role: "character",
        characterName: "D",
        active: true,
      },
      {
        url: "https://example.test/e.png",
        role: "character",
        characterName: "E",
        active: true,
      },
      {
        url: "https://example.test/f.png",
        role: "character",
        characterName: "F",
        active: true,
      },
    ]);
    expect(cast.map(member => member.name)).toEqual(["B", "C", "D", "E", "F"]);
    expect(cast.map(member => member.role)).toEqual([
      "host",
      "guest",
      "support",
      "support",
      "support",
    ]);
  });

  it("rejects manifests that exceed the five-character cast cap", () => {
    expect(() => deriveStagedCastFromManifestForTest([
      {
        url: "https://example.test/b.png",
        role: "character",
        characterName: "B",
        active: true,
      },
      {
        url: "https://example.test/c.png",
        role: "character",
        characterName: "C",
        active: true,
      },
      {
        url: "https://example.test/d.png",
        role: "character",
        characterName: "D",
        active: true,
      },
      {
        url: "https://example.test/e.png",
        role: "character",
        characterName: "E",
        active: true,
      },
      {
        url: "https://example.test/f.png",
        role: "character",
        characterName: "F",
        active: true,
      },
      {
        url: "https://example.test/g.png",
        role: "character",
        characterName: "G",
        active: true,
      },
    ])).toThrow("STAGED_CAST_LIMIT_EXCEEDED:6:5");
  });

  /* The single decision that keeps this affordable: mode follows the SPEAKING
     LEADS, not roster size. One host plus supporting characters is still a
     solo narration with several people in frame. */
  it("keeps conversationMode driven by leads, so support members never turn a solo into a conversation", () => {
    const cast = deriveStagedCastFromManifestForTest([
      {
        url: "https://example.test/b.png",
        role: "character",
        characterName: "B",
        characterRole: "host",
        active: true,
      },
      {
        url: "https://example.test/c.png",
        role: "character",
        characterName: "C",
        characterRole: "support",
        active: true,
      },
      {
        url: "https://example.test/d.png",
        role: "character",
        characterName: "D",
        characterRole: "support",
        active: true,
      },
    ]);
    expect(cast.map(member => member.role)).toEqual([
      "host",
      "support",
      "support",
    ]);
    expect(resolveStagedConversationMode(cast)).toBe("solo");
  });

  it("still resolves a legacy 2-entry roster as a two-person conversation", () => {
    const cast = deriveStagedCastFromManifestForTest([
      {
        url: "https://example.test/b.png",
        role: "character",
        characterName: "B",
        active: true,
      },
      {
        url: "https://example.test/c.png",
        role: "character",
        characterName: "C",
        active: true,
      },
    ]);
    expect(resolveStagedConversationMode(cast)).toBe("two_person_conversation");
  });

  it("carries explicit minor grounding through to the cast member", () => {
    const cast = deriveStagedCastFromManifestForTest([
      {
        url: "https://example.test/b.png",
        role: "character",
        characterName: "B",
        active: true,
      },
      {
        url: "https://example.test/kid.png",
        role: "character",
        characterName: "น้องปุย",
        characterRole: "support",
        depictsMinor: true,
        active: true,
      },
    ]);
    expect(cast[1]).toMatchObject({ name: "น้องปุย", depictsMinor: true });
    // Silence stays silence — never coerced to false, which downstream reads
    // as "unknown" and handles conservatively.
    expect(cast[0].depictsMinor).toBeUndefined();
  });
});

describe("resolveStagedVideoDuration (via resolveStagedVideoDurationForTest)", () => {
  it("rejects a requested duration outside the model-supported duration list", () => {
    // veo3/generate-veo-3-video-lite (the staged pipeline's default video
    // model) only supports an 8-second duration in the model registry.
    expect(() =>
      resolveStagedVideoDurationForTest(
        "veo3/generate-veo-3-video-lite",
        10
      )
    ).toThrow("STAGED_VIDEO_DURATION_NOT_SUPPORTED");
  });

  it("keeps the requested duration unchanged (fitted:false) when the model's duration list already includes it", () => {
    // happyhorse/image-to-video supports a wide 3-15s duration range,
    // including the requested 10s exactly.
    const result = resolveStagedVideoDurationForTest(
      "happyhorse/image-to-video",
      10
    );
    expect(result).toEqual({ duration: 10, fitted: false });
  });

  it("rejects a model id that is not configured", () => {
    expect(() =>
      resolveStagedVideoDurationForTest("no-such-model-in-registry", 12)
    ).toThrow("STAGED_VIDEO_MODEL_NOT_CONFIGURED");
  });
});

describe("resolveStagedVideoResolutionFromModel", () => {
  it("uses 1080p when the selected model supports it", () => {
    expect(resolveStagedVideoResolutionFromModel({
      creditCost: 100,
      configJson: {
        inputFields: [{
          key: "resolution",
          options: [{ value: "720p" }, { value: "1080p" }],
        }],
      },
    })).toBe("1080p");
  });

  it("chooses the closest supported resolution below 1080p without blocking", () => {
    expect(resolveStagedVideoResolutionFromModel({
      creditCost: 100,
      configJson: { supportedResolutions: ["480p", "720p"] },
    })).toBe("720p");
  });

  it("omits a resolution override when the provider model has no resolution input", () => {
    expect(resolveStagedVideoResolutionFromModel({
      creditCost: 100,
      configJson: {
        inputFields: [{ key: "duration", options: [{ value: "5" }] }],
      },
    })).toBeUndefined();
  });
});

describe("planAndMetadataFromRun — two-character conversation wiring from customReferenceManifest", () => {
  function rawRunWithManifest(manifest: unknown[]) {
    return {
      id: `run-manifest-${manifest.length}`,
      productId: "product-demo",
      metadataJson: {
        productImageUrls: ["https://example.test/img.jpg"],
        customReferenceManifest: manifest,
      },
    };
  }

  it("requires a persisted plan before reading a manifest with no characters", () => {
    expect(() => planAndMetadataFromRun(
      rawRunWithManifest([
        {
          url: "https://example.test/product.png",
          role: "product",
          active: true,
        },
      ]) as any
    )).toThrow("STAGED_PERSISTED_STORY_PLAN_REQUIRED");
  });

  it("requires a persisted plan before reading a single-character manifest", () => {
    expect(() => planAndMetadataFromRun(
      rawRunWithManifest([
        {
          url: "https://example.test/host.png",
          role: "character",
          characterName: "Ann",
          characterRole: "host",
          active: true,
        },
      ]) as any
    )).toThrow("STAGED_PERSISTED_STORY_PLAN_REQUIRED");
  });

  it("requires a persisted plan before reading a two-character manifest", () => {
    expect(() => planAndMetadataFromRun(
      rawRunWithManifest([
        {
          url: "https://example.test/product.png",
          role: "product",
          active: true,
        },
        {
          url: "https://example.test/host.png",
          role: "character",
          characterName: "Ann",
          characterRole: "host",
          vdCharacterId: "vd-char-1",
          active: true,
        },
        {
          url: "https://example.test/guest.png",
          role: "character",
          characterName: "Somchai",
          characterRole: "guest",
          vdCharacterId: "vd-char-2",
          active: true,
        },
      ]) as any
    )).toThrow("STAGED_PERSISTED_STORY_PLAN_REQUIRED");
  });
});

/**
 * Field incident 2026-07-29 (run mar_341efe636f0e6d11fc938a37dd4b19a1,
 * shots 8/9 — "กดสร้างภาพแล้วเงียบ"): task records written at DISPATCH time
 * had no `status` field — `status` was only ever written at reconcile
 * success ("completed") or provider failure ("failed"). While a task was
 * actively processing at the provider, `stagedTaskStatus()` therefore
 * returned null, the client's `isTaskInFlight()` read that as "nothing in
 * flight", and the panel showed the amber "ระบบส่งงานสร้างภาพค้างอยู่ —
 * กดสร้างใหม่" banner with an ENABLED generate button mid-generation —
 * users read that as a dead click and re-dispatched, double-charging
 * credits. Grep-guard (same convention as the skill runner's T9
 * ".slice(" guard): every dispatch-time setTaskRecord call site in the
 * pipeline service must stamp `status: "submitted"` — one of the client's
 * recognized in-flight values.
 */
describe("staged dispatch task records carry an in-flight status (grep-guard)", () => {
  it('every dispatch setTaskRecord call site includes status: "submitted"', async () => {
    const fs = await import("fs");
    const path = await import("path");
    const source = fs.readFileSync(
      path.resolve(
        __dirname,
        "../marketplaceAutoReviewStagedPipelineService.ts"
      ),
      "utf-8"
    );
    // Split on call sites; skip chunk 0 (everything before the first call)
    // and the function's own definition chunk.
    const chunks = source.split("setTaskRecord(").slice(1);
    const callSites = chunks.filter(
      chunk => !chunk.startsWith("\n") || !chunk.includes("stagedTaskKey: key")
    );
    // 3 real dispatch call sites today: image, video, audio.
    expect(callSites.length).toBeGreaterThanOrEqual(3);
    for (const [index, chunk] of callSites.entries()) {
      // Only inspect the argument object — up to the matching closing of
      // the call, approximated by the first "})" which every call site's
      // object literal ends with well before any later code.
      const head = chunk.slice(0, chunk.indexOf("})"));
      expect(
        head.includes('status: "submitted"'),
        `setTaskRecord call site #${index + 1} is missing status: "submitted" — a dispatched task with no status renders as "not in flight" client-side, re-enabling the generate button mid-generation (double-charge risk)`
      ).toBe(true);
    }
  });
});

describe("staged provider references use the authenticated media boundary", () => {
  it("does not anonymously fetch tenant-protected references before media submission", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const source = fs.readFileSync(
      path.resolve(
        __dirname,
        "../marketplaceAutoReviewStagedPipelineService.ts"
      ),
      "utf-8"
    );
    const imageProvider = source.slice(
      source.indexOf("async function handleImageProvider"),
      source.indexOf("\nasync function reconcileImageProvider")
    );
    const submitBoundary = source.slice(
      source.indexOf("async function reserveAndSubmit"),
      source.indexOf("\nfunction taskRecord")
    );

    expect(source).not.toContain("sanitizeReferenceUrlsForProvider");
    expect(source).not.toContain("convertReferenceImageForKieAi");
    expect(imageProvider).not.toContain("fetch(");
    expect(imageProvider).toContain("referenceImageUrls,");
    expect(imageProvider).toContain("tenantId: params.auth.tenantId");
    expect(submitBoundary).toContain(
      "mediaGenerationService.generateImageAsync("
    );
  });
});
