import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const workerJobMocks = vi.hoisted(() => ({
  enqueue: vi.fn(),
  enqueueInTransaction: vi.fn(),
  findByIdempotencyKey: vi.fn(),
}));

vi.mock("../marketplaceAutoReviewWorkerJob", async importOriginal => {
  const actual = await importOriginal<
    typeof import("../marketplaceAutoReviewWorkerJob")
  >();
  return {
    ...actual,
    enqueueMarketplaceAutoReviewWorkerJob: workerJobMocks.enqueue,
    enqueueMarketplaceAutoReviewWorkerJobInTransaction:
      workerJobMocks.enqueueInTransaction,
    findMarketplaceAutoReviewWorkerJobByIdempotencyKey:
      workerJobMocks.findByIdempotencyKey,
  };
});

const databaseMocks = vi.hoisted(() => ({ getDb: vi.fn() }));

vi.mock("../../db", () => ({ getDb: databaseMocks.getDb }));

import {
  buildStagedCheckpoint,
  buildStagedPlanView,
} from "../marketplaceAutoReviewStoryArcPlanner";
import { buildStagedStoryArcPlan } from "./fixtures/stagedStoryArcPlan";
import {
  buildMarketplaceAutoReviewImageTaskRecoveryPredicate,
  buildStagedSingleShotRefreshInputForTest as buildSingleShotRefreshInput,
  buildStagedShotPromptContextDigestForTest as buildShotPromptContextDigest,
  classifyStagedDemonstrationTypeForTest,
  computeRetryStagedAutoReviewFinalAssemblyMetadata,
  generateStagedAutoReviewSocialPostImages,
  areAllWorkerTargetsPromptOnlyForTest,
  assertStagedShotMediaSettledBeforePromptApply,
  assertStagedVideoPromptImageReadyForTest,
  assertStagedStoryPlanApprovedForTest,
  executeStagedAutoReviewBulkGeneration,
  isAutoContinuationSpeakerMappingDeferredForTest,
  stagedSpeakerBindingsChangedForTest,
  shouldPreserveStagedSpeakerVisualBindingsForTest,
  startStagedAutoReviewBulkGeneration,
  removeStagedTasksInvalidatedByPromptForTest,
  redraftStagedAutoReviewPlan,
  retryStagedAutoReviewInitialization,
  resolveStagedSocialPostImagesContextForTest,
} from "../marketplaceAutoReviewStagedCheckpointRouterService";
import { stagedMetadataStateDigest } from "../marketplaceAutoReviewStagedCheckpointOperations";
import { buildSequentialSingleShotRefreshContractForTest } from "../productReviewSequentialStoryboardSkillRunner";

function planFixture() {
  return buildStagedStoryArcPlan({
    runId: "run-141",
    product: {
      productId: "product-1",
      productName: "แก้วน้ำตัวอย่าง",
      description: "สินค้าสำหรับทดสอบ",
      imageUrls: ["https://example.test/product.png"],
    },
    referenceManifestHash: "refs-1",
  });
}

describe("staged image task recovery SQL", () => {
  const dialect = new PgDialect();

  it.each([
    { taskIds: ["task-1"], sql: "id::text IN ($1)", params: ["task-1"] },
    {
      taskIds: ["task-1", "task-2"],
      sql: "id::text IN ($1, $2)",
      params: ["task-1", "task-2"],
    },
  ])(
    "binds each recovery task ID as a scalar parameter",
    ({ taskIds, sql, params }) => {
      expect(
        dialect.sqlToQuery(
          buildMarketplaceAutoReviewImageTaskRecoveryPredicate(taskIds)
        )
      ).toMatchObject({ sql, params });
    }
  );

  it("returns a safe predicate for an empty recovery list", () => {
    expect(
      dialect.sqlToQuery(
        buildMarketplaceAutoReviewImageTaskRecoveryPredicate([])
      )
    ).toMatchObject({ sql: "false", params: [] });
  });
});

describe("bulk worker operation projection", () => {
  it("preserves prompt-only classification for multi-shot video prompt jobs", () => {
    expect(
      areAllWorkerTargetsPromptOnlyForTest([
        { shotId: 1, stage: "video", promptOnly: true },
        { shotId: 2, stage: "video", promptOnly: true },
      ])
    ).toBe(true);
    expect(
      areAllWorkerTargetsPromptOnlyForTest([
        { shotId: 1, stage: "video", promptOnly: true },
        { shotId: 2, stage: "video" },
      ])
    ).toBe(false);
    expect(areAllWorkerTargetsPromptOnlyForTest([])).toBe(false);
  });
});

describe("staged initialization retry", () => {
  beforeEach(() => {
    workerJobMocks.enqueueInTransaction.mockReset();
    workerJobMocks.enqueueInTransaction.mockResolvedValue({ jobId: "retry-job" });
    workerJobMocks.findByIdempotencyKey.mockReset();
    workerJobMocks.findByIdempotencyKey.mockResolvedValue({
      id: "failed-job",
      status: "failed",
    });
  });

  it("requeues only the failed run using a fresh idempotency key", async () => {
    const run = {
      id: "mar-retry-1",
      userId: 42,
      tenantId: "tenant-1",
      productId: "product-1",
      status: "failed",
      updatedAt: new Date("2026-12-16T07:00:00.000Z"),
      metadataJson: {
        planningArchitecture: "staged_two_skill_v2",
        initializationControl: {
          schemaVersion: 1,
          status: "running",
          input: { productId: "product-1", outputMode: "full_video" },
        },
      },
    };
    let selectCall = 0;
    let updatePatch: Record<string, any> | null = null;
    const tx: any = {
      select: () => {
        const call = selectCall++;
        return {
          from: () => ({
            where: () => ({
              limit: async () => (call === 0 ? [run] : []),
            }),
          }),
        };
      },
      update: () => ({
        set: (patch: Record<string, any>) => {
          updatePatch = patch;
          return {
            where: () => ({ returning: async () => [{ id: run.id }] }),
          };
        },
      }),
    };
    databaseMocks.getDb.mockResolvedValue({
      transaction: async (callback: (query: any) => Promise<unknown>) =>
        callback(tx),
    });

    const result = await retryStagedAutoReviewInitialization({
      runId: run.id,
      auth: { userId: 42, tenantId: "tenant-1" },
    });

    expect(result).toMatchObject({
      runId: run.id,
      status: "queued",
      manualRetryAttempt: 1,
    });
    expect(updatePatch).toMatchObject({
      status: "running",
      metadataJson: {
        initializationControl: {
          status: "queued",
          manualRetryAttempts: 1,
          workerJobIdempotencyKey:
            `marketplace-auto-review:${run.id}:initialize:v1:manual-retry:1`,
        },
      },
    });
    expect(workerJobMocks.enqueueInTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        admission: expect.objectContaining({
          runId: run.id,
          operation: { operation: "initialize_run", runId: run.id },
          idempotencyKey:
            `marketplace-auto-review:${run.id}:initialize:v1:manual-retry:1`,
        }),
      })
    );
  });

  it("does not retry while any Worker job for the run remains active", async () => {
    const run = {
      id: "mar-retry-active",
      userId: 42,
      tenantId: "tenant-1",
      productId: "product-1",
      status: "failed",
      updatedAt: new Date("2026-12-16T07:00:00.000Z"),
      metadataJson: {
        planningArchitecture: "staged_two_skill_v2",
        initializationControl: {
          schemaVersion: 1,
          status: "running",
          input: { productId: "product-1", outputMode: "full_video" },
        },
      },
    };
    let selectCall = 0;
    const tx: any = {
      select: () => {
        const call = selectCall++;
        return {
          from: () => ({
            where: () => ({
              limit: async () =>
                call === 0 ? [run] : [{ id: "active-job-for-run" }],
            }),
          }),
        };
      },
      update: () => ({ set: () => ({ where: () => ({ returning: async () => [] }) }) }),
    };
    databaseMocks.getDb.mockResolvedValue({
      transaction: async (callback: (query: any) => Promise<unknown>) =>
        callback(tx),
    });

    await expect(
      retryStagedAutoReviewInitialization({
        runId: run.id,
        auth: { userId: 42, tenantId: "tenant-1" },
      })
    ).rejects.toMatchObject({ message: "staged_auto_review_initialization_worker_active" });
    expect(workerJobMocks.enqueueInTransaction).not.toHaveBeenCalled();
  });
});

describe("staged social image brand review recovery", () => {
  it("queues review of an existing social post image for the exact run and batch", async () => {
    const metadata: any = {
      planningArchitecture: "staged_two_skill_v2",
      planningArchitectureVersion: 1,
      humanApprovalPolicy: "all_checkpoints_required",
      planReview: {
        required: true,
        status: "approved",
        planRevision: 1,
        approvedRevision: 1,
        redraftCount: 0,
        lastOperationId: null,
      },
      stagedSequentialStoryboard: {
        storyPlanStatus: "approved",
        planRevision: 1,
        storyPlanHash: "plan-hash-1",
        referenceManifestHash: null,
        shots: [],
        reviewCheckpoints: [],
      },
      stagedPipeline: {
        plan: { product: { productName: "Daily Cream", imageUrls: [] } },
        socialCaption: {
          caption: "A daily skincare routine",
          sourceType: "product",
          referenceIndex: 1,
          postImages: {
            batchId: "post-batch-1",
            requestHash: "pending-hash",
            modelId: "image-model-a",
            aspectRatio: "4:5",
            status: "review_required",
            variants: {
              caption_source: {
                status: "review_required",
                imageStorageKey: `marketplace-auto-review/tenant-1/mar-social-review-1/media/image/social-post-post-batch-1-caption_source-${"a".repeat(64)}.png`,
                sourceLabel: "Daily Cream",
                errorCode:
                  "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
              },
              character_reference: { status: "failed" },
              product_reference: { status: "failed" },
            },
          },
        },
      },
      customReferenceManifest: [
        {
          index: 1,
          role: "product",
          label: "Daily Cream",
          url: "https://example.test/product.png",
          active: true,
        },
      ],
    };
    const run: any = {
      id: "mar-social-review-1",
      userId: 41,
      tenantId: "tenant-1",
      productId: "product-1",
      metadataJson: metadata,
    };
    const parsedMetadata = metadata;
    const context = resolveStagedSocialPostImagesContextForTest({
      run,
      metadata: parsedMetadata,
      modelId: "image-model-a",
      aspectRatio: "4:5",
    });
    metadata.stagedPipeline.socialCaption.postImages.requestHash =
      context.requestHash;

    const tx: any = {
      select: () => ({
        from: () => ({
          where: () => ({
            for: () => ({ limit: async () => [run] }),
          }),
        }),
      }),
      update: () => ({ set: () => ({ where: async () => undefined }) }),
    };
    databaseMocks.getDb.mockResolvedValue({
      select: () => ({
        from: () => ({ where: () => ({ limit: async () => [run] }) }),
      }),
      transaction: (callback: (transaction: any) => Promise<unknown>) =>
        callback(tx),
    });
    workerJobMocks.findByIdempotencyKey.mockResolvedValue(null);
    workerJobMocks.enqueueInTransaction.mockResolvedValue({
      jobId: "social-image-brand-review-job",
    });

    await expect(
      generateStagedAutoReviewSocialPostImages({
        runId: run.id,
        batchId: "post-batch-1",
        expectedStateDigest: stagedMetadataStateDigest(metadata),
        expectedRequestHash: context.requestHash,
        requestIdempotencyKey: "post-image-brand-review-1",
        modelId: "image-model-a",
        aspectRatio: "4:5",
        reviewExistingImages: true,
        variants: ["caption_source"],
        auth: { userId: 41, tenantId: "tenant-1" },
      })
    ).resolves.toMatchObject({
      runId: "mar-social-review-1",
      batchId: "post-batch-1",
      workerJobId: "social-image-brand-review-job",
      operation: "staged_social_post_images_generation",
      status: "queued",
    });
    expect(workerJobMocks.enqueueInTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        admission: expect.objectContaining({
          operation: expect.objectContaining({
            runId: "mar-social-review-1",
            batchId: "post-batch-1",
            reviewExistingImages: true,
            variants: ["caption_source"],
          }),
        }),
      })
    );
  });
});

describe("story concept confirmation recovery", () => {
  beforeEach(() => {
    workerJobMocks.enqueueInTransaction.mockReset();
    workerJobMocks.enqueueInTransaction.mockResolvedValue({ jobId: "job-story" });
    workerJobMocks.findByIdempotencyKey.mockReset();
    workerJobMocks.findByIdempotencyKey.mockResolvedValue(null);
  });

  it("queues automatic story continuation from a failed saved draft without a redraft-count cap", async () => {
    const { run: baseRun, metadata } = fixture({ plan: planFixture() });
    const selectedConcept = {
      conceptId: "idea-1",
      title: "ปัญหาระหว่างเดินทาง",
      angle: "เริ่มจากเหตุการณ์ในชีวิตประจำวัน",
      storySummary: "เพื่อนสองคนแก้ปัญหาเล็ก ๆ ก่อนออกเดินทาง",
      dialoguePreview: "พิม: ลืมน้ำอีกแล้ว\nนัท: ฉันมีขวดสำรอง งั้นไปกันต่อเลย",
      storyDraft: "เพื่อนสองคนกำลังรีบออกจากบ้าน คนหนึ่งลืมน้ำไว้บนโต๊ะ อีกคนช่วยแก้ปัญหาและทั้งคู่ปิดท้ายด้วยมุกสั้น ๆ",
      dialogueDraft: "พิม: ลืมน้ำอีกแล้ว\nนัท: ฉันมีขวดสำรอง\nพิม: วันนี้เธอช่วยชีวิตฉันไว้\nนัท: พรุ่งนี้เธอต้องเตรียมเองแล้วนะ",
    };
    const plan = {
      ...metadata.stagedPipeline.plan,
      shots: [],
      selectedConceptId: null,
      conceptOptions: [selectedConcept],
    };
    metadata.planReview.status = "awaiting" as any;
    metadata.planReview.approvedRevision = null;
    metadata.planReview.redraftCount = 3;
    metadata.stagedSequentialStoryboard.storyPlanStatus = "awaiting" as any;
    metadata.stagedSequentialStoryboard.shots = [];
    metadata.stagedSequentialStoryboard.reviewCheckpoints = [];
    metadata.imageModel = "saved-image-model";
    metadata.stagedPipeline.plan = plan as any;
    metadata.stagedPipeline.planView = buildStagedPlanView(plan as any);
    const run = {
      ...baseRun,
      status: "failed",
      metadataJson: metadata,
      updatedAt: new Date("2026-12-13T00:00:00.000Z"),
    } as any;
    let updatedRow: Record<string, any> | null = null;
    const queryRun = () => ({
      select: () => ({
        from: () => ({
          where: () => ({ limit: async () => [updatedRow ? { ...run, ...updatedRow } : run] }),
        }),
      }),
      update: () => ({
        set: (patch: Record<string, any>) => ({
          where: () => ({ returning: async () => {
            updatedRow = patch;
            return [{ id: run.id }];
          } }),
        }),
      }),
    });
    const db: any = {
      ...queryRun(),
      transaction: async (callback: (tx: any) => Promise<unknown>) =>
        callback(queryRun()),
    };
    databaseMocks.getDb.mockResolvedValue(db);

    const expectedStateDigest = stagedMetadataStateDigest(metadata);
    const result = await redraftStagedAutoReviewPlan({
      runId: run.id,
      expectedStateDigest,
      idempotencyKey: "concept-confirmation-1",
      selectedConcept,
      autoContinuation: {},
      auth: { userId: 42, tenantId: "tenant-1" },
    });

    expect(result).toMatchObject({ status: "queued", workerJobId: "job-story" });
    expect(workerJobMocks.enqueueInTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        admission: expect.objectContaining({
          operation: expect.objectContaining({ selectedConcept }),
        }),
      })
    );
    expect(updatedRow).toMatchObject({
      status: "running",
      currentStage: "concept_story",
      metadataJson: {
        imageModel: "saved-image-model",
        stagedPipeline: {
          autoContinuation: {
            status: "running",
            imageModel: "saved-image-model",
            workerJobIds: { storyDraft: "job-story" },
          },
        },
      },
    });
  });
});

/** Mirrors the fixture pattern used by
 *  marketplaceAutoReviewStagedPipeline.selfHealPersist.test.ts — a plain
 *  in-memory run + metadata object satisfying the shape
 *  `buildStagedSingleShotRefreshInput` actually reads from, without needing
 *  DB mocking (this module never touches the DB itself). */
function fixture(input: {
  plan: ReturnType<typeof planFixture>;
  shotOverrides?: Record<number, { dialogue?: string; storySummary?: string }>;
}) {
  const { plan } = input;
  const storyCheckpoint = buildStagedCheckpoint({
    checkpointId: `story-plan:run-141:r${plan.planRevision}`,
    kind: "story_plan",
    revision: plan.planRevision,
    contentHash: plan.storyPlanHash,
    model: "story-arc",
    provider: "internal-bounded",
    estimatedCredits: 0,
    referenceManifestHash: plan.referenceManifestHash,
  });
  const shots = plan.shots.map(shot => {
    const override = input.shotOverrides?.[shot.shotId];
    return {
      shotId: shot.shotId,
      revision: plan.planRevision,
      state: "story_awaiting" as const,
      storySummary: override?.storySummary ?? shot.storySummary,
      dialogue: override?.dialogue ?? shot.dialogue,
      imagePromptHash: null,
      imageArtifactHash: null,
      videoPromptHash: null,
      videoArtifactHash: null,
    };
  });
  const planWithOverrides = {
    ...plan,
    shots: plan.shots.map(shot => {
      const override = input.shotOverrides?.[shot.shotId];
      return override
        ? {
            ...shot,
            dialogue: override.dialogue ?? shot.dialogue,
            storySummary: override.storySummary ?? shot.storySummary,
          }
        : shot;
    }),
  };
  const metadata = {
    sequentialStoryboard: {
      languagePlan: plan.languagePlan,
    },
    customReferenceManifest: [
      {
        index: 1,
        role: "product",
        label: "product",
        url: "https://example.test/product.png",
        active: true,
      },
    ],
    planningArchitecture: "staged_two_skill_v2" as const,
    planningArchitectureVersion: 1 as const,
    humanApprovalPolicy: "all_checkpoints_required" as const,
    planReview: {
      required: true as const,
      status: "approved" as const,
      planRevision: plan.planRevision,
      approvedRevision: plan.planRevision,
      redraftCount: 0,
      lastOperationId: null,
    },
    stagedSequentialStoryboard: {
      storyPlanStatus: "approved" as const,
      planRevision: plan.planRevision,
      storyPlanHash: plan.storyPlanHash,
      referenceManifestHash: plan.referenceManifestHash,
      shots,
      reviewCheckpoints: [storyCheckpoint],
    },
    stagedPipeline: {
      plan: planWithOverrides,
      planView: buildStagedPlanView(planWithOverrides),
      tasks: {},
      audioPlan: null,
      finalAssembly: null,
    },
  };
  const run = {
    id: "run-141",
    userId: 42,
    tenantId: "tenant-1",
    productId: "product-1",
  };
  return { run: run as any, metadata: metadata as any };
}

function buildStagedSingleShotRefreshInputForTest(
  input: Parameters<typeof buildSingleShotRefreshInput>[0]
) {
  return buildSingleShotRefreshInput({
    ...input,
    tenantId: input.tenantId ?? "tenant-1",
  });
}

function buildStagedShotPromptContextDigestForTest(
  input: Parameters<typeof buildShotPromptContextDigest>[0]
) {
  return buildShotPromptContextDigest({
    ...input,
    tenantId: input.tenantId ?? "tenant-1",
  });
}

describe("staged prompt replacement task invalidation", () => {
  it("detaches only the replaced video's active task and keeps sibling media jobs", () => {
    const tasks = removeStagedTasksInvalidatedByPromptForTest(
      {
        tasks: {
          "image:1": { status: "completed" },
          "video:1": { status: "submitted" },
          "image:2": { status: "processing" },
          "video:2": { status: "submitted" },
        },
      },
      [{ shotId: 1, stage: "video" }]
    );

    expect(Object.keys(tasks).sort()).toEqual([
      "image:1",
      "image:2",
      "video:2",
    ]);
  });

  it("detaches both image and video tasks when replacing an image prompt", () => {
    const tasks = removeStagedTasksInvalidatedByPromptForTest(
      {
        tasks: {
          "image:1": { status: "submitted" },
          "video:1": { status: "processing" },
          "image:2": { status: "submitted" },
          "video:2": { status: "submitted" },
        },
      },
      [{ shotId: 1, stage: "image" }]
    );

    expect(Object.keys(tasks).sort()).toEqual(["image:2", "video:2"]);
  });
});

describe("staged media dispatch story approval gate", () => {
  it("rejects an awaiting current story checkpoint even if the legacy summary says approved", () => {
    const metadata = fixture({ plan: planFixture() }).metadata;
    const currentCheckpoint =
      metadata.stagedSequentialStoryboard.reviewCheckpoints[0];
    metadata.stagedSequentialStoryboard.reviewCheckpoints = [
      {
        ...currentCheckpoint,
        checkpointId: "story-plan:run-141:r2",
        revision: currentCheckpoint.revision + 1,
        state: "awaiting",
      },
      {
        ...currentCheckpoint,
        state: "approved",
        approvedHash: metadata.stagedSequentialStoryboard.storyPlanHash,
        approvedByUserId: 42,
        approvedAt: new Date().toISOString(),
      },
    ];

    expect(() => assertStagedStoryPlanApprovedForTest(metadata)).toThrow(
      "staged_story_plan_not_approved"
    );
  });

  it("rejects legacy approval when there is no current story checkpoint", () => {
    const metadata = fixture({ plan: planFixture() }).metadata;
    metadata.stagedSequentialStoryboard.reviewCheckpoints = [];
    metadata.planReview.status = "approved";

    expect(() => assertStagedStoryPlanApprovedForTest(metadata)).toThrow(
      "staged_story_plan_not_approved"
    );
  });

  it("allows media dispatch after the current story checkpoint is approved", () => {
    const metadata = fixture({ plan: planFixture() }).metadata;
    metadata.stagedSequentialStoryboard.reviewCheckpoints[0] = {
      ...metadata.stagedSequentialStoryboard.reviewCheckpoints[0],
      state: "approved",
      approvedHash: metadata.stagedSequentialStoryboard.storyPlanHash,
      approvedByUserId: 42,
      approvedAt: new Date().toISOString(),
    };
    metadata.planReview.status = "awaiting";

    expect(() => assertStagedStoryPlanApprovedForTest(metadata)).not.toThrow();
  });
});

describe("automatic speaker mapping deferral", () => {
  it("treats a missing per-shot warning as a deferred mapping during video prompt generation", () => {
    expect(
      isAutoContinuationSpeakerMappingDeferredForTest({
        metadata: {
          stagedPipeline: {
            autoContinuation: {
              status: "running",
              stage: "video_prompts",
              planRevision: 2,
              workerJobIds: {},
            },
          },
        },
        plan: { cast: [], shots: [] } as any,
        shot: {
          shotId: 1,
          imageArtifactHash: "approved-image-hash",
          dialogue: "Host: Let me show this product.",
        },
      })
    ).toBe(true);
  });
});

describe("speaker binding detection idempotency", () => {
  it("keeps a current video prompt when repeat detection returns the same mapping", () => {
    expect(
      stagedSpeakerBindingsChangedForTest({
        imageArtifactHash: "image-1",
        nextBindings: { Aurora: "person-1", Nanny: "person-2" },
        nextSourceHash: "source-1",
        shot: {
          speakerVisualBindings: { Aurora: "person-1", Nanny: "person-2" },
          speakerVisualBindingsImageHash: "image-1",
          speakerVisualBindingsMatchType: "auto",
          speakerVisualBindingsSourceHash: "source-1",
          videoPrompt: "already generated",
        },
      })
    ).toBe(false);
  });

  it("invalidates a video prompt when the mapping or image changes", () => {
    const shot = {
      speakerVisualBindings: { Aurora: "person-1", Nanny: "person-2" },
      speakerVisualBindingsImageHash: "image-1",
      speakerVisualBindingsMatchType: "auto",
      speakerVisualBindingsSourceHash: "source-1",
    };
    expect(
      stagedSpeakerBindingsChangedForTest({
        imageArtifactHash: "image-1",
        nextBindings: { Aurora: "person-2", Nanny: "person-1" },
        nextSourceHash: "source-1",
        shot,
      })
    ).toBe(true);
    expect(
      stagedSpeakerBindingsChangedForTest({
        imageArtifactHash: "image-2",
        nextBindings: shot.speakerVisualBindings,
        nextSourceHash: "source-1",
        shot,
      })
    ).toBe(true);
  });

  it("preserves a mapping used by the prompt when generation returns no new detection", () => {
    expect(
      shouldPreserveStagedSpeakerVisualBindingsForTest({
        existingBindings: { Aurora: "person-1", Nanny: "person-2" },
      })
    ).toBe(true);
  });

  it("preserves an existing mapping when fresh detections still contain its people", () => {
    expect(
      shouldPreserveStagedSpeakerVisualBindingsForTest({
        existingBindings: { Aurora: "person-1", Nanny: "person-2" },
        detectedPeople: [{ id: "person-1" }, { id: "person-2" }],
      })
    ).toBe(true);
  });

  it("clears a mapping only when fresh detections no longer contain a mapped person", () => {
    expect(
      shouldPreserveStagedSpeakerVisualBindingsForTest({
        existingBindings: { Aurora: "person-1", Nanny: "person-2" },
        detectedPeople: [{ id: "person-1" }],
      })
    ).toBe(false);
  });
});

describe("staged video prompt image prerequisite", () => {
  it("rejects before enqueue when the shot has no approved image artifact", () => {
    expect(() =>
      assertStagedVideoPromptImageReadyForTest({
        shotId: 1,
        shot: { imageArtifactUrl: null, imageArtifactHash: null },
        checkpoints: [],
      })
    ).toThrow("staged_video_prompt_requires_approved_image:shot-1");
  });

  it("allows prompt generation only with the current approved image artifact", () => {
    expect(() =>
      assertStagedVideoPromptImageReadyForTest({
        shotId: 1,
        shot: {
          imageArtifactUrl: "https://example.test/shot-1.png",
          imageArtifactHash: "image-hash-1",
        },
        checkpoints: [{
          checkpointId: "image-result:run-141:shot-1:r1",
          kind: "image_result",
          shotId: 1,
          state: "approved",
          contentHash: "image-hash-1",
        }],
      })
    ).not.toThrow();
  });

  it("rejects an approved checkpoint for a different image artifact", () => {
    expect(() =>
      assertStagedVideoPromptImageReadyForTest({
        shotId: 1,
        shot: {
          imageArtifactUrl: "https://example.test/shot-1-new.png",
          imageArtifactHash: "new-image-hash",
        },
        checkpoints: [
          {
            shotId: 1,
            kind: "image_result",
            state: "approved",
            contentHash: "old-image-hash",
          },
        ],
      })
    ).toThrow("staged_video_prompt_requires_approved_image:shot-1");
  });
});

describe("computeRetryStagedAutoReviewFinalAssemblyMetadata — retry clears dead render refs", () => {
  function metadataWithFinalAssemblyCheckpoint() {
    const finalAssemblyCheckpoint = buildStagedCheckpoint({
      checkpointId: "final_assembly:run-1:r1",
      kind: "final_assembly",
      revision: 1,
      contentHash: "hash-1",
      model: "internal",
      provider: "internal-bounded",
      estimatedCredits: 0,
      referenceManifestHash: "refs-1",
    });
    return {
      planningArchitecture: "staged_two_skill_v2" as const,
      planningArchitectureVersion: 1 as const,
      humanApprovalPolicy: "all_checkpoints_required" as const,
      planReview: {
        required: true as const,
        status: "approved" as const,
        planRevision: 1,
        approvedRevision: 1,
        redraftCount: 0,
        lastOperationId: null,
      },
      stagedSequentialStoryboard: {
        storyPlanStatus: "approved" as const,
        planRevision: 1,
        storyPlanHash: "hash-1",
        referenceManifestHash: "refs-1",
        shots: [],
        reviewCheckpoints: [finalAssemblyCheckpoint],
      },
      stagedPipeline: { finalAssembly: { status: "failed" } },
      // Top-level render refs left behind by a failed Remotion render —
      // this is exactly the bug (F-final-render-retry-loop): retrying
      // MUST clear these or the next advance re-polls the same dead job.
      renderJobId: "job-dead-123",
      renderEngine: "remotion_queue",
      renderSubmittedAt: 1700000000000,
    } as any;
  }

  it("clears renderJobId/renderEngine/renderSubmittedAt from the returned metadata", () => {
    const metadata = metadataWithFinalAssemblyCheckpoint();
    const result = computeRetryStagedAutoReviewFinalAssemblyMetadata(metadata);
    expect((result.metadata as any).renderJobId).toBeUndefined();
    expect((result.metadata as any).renderEngine).toBeUndefined();
    expect((result.metadata as any).renderSubmittedAt).toBeUndefined();
    expect(!("renderJobId" in (result.metadata as any))).toBe(true);
  });

  it("still clears stagedPipeline.finalAssembly and supersedes the checkpoint", () => {
    const metadata = metadataWithFinalAssemblyCheckpoint();
    const result = computeRetryStagedAutoReviewFinalAssemblyMetadata(metadata);
    expect((result.metadata as any).stagedPipeline.finalAssembly).toBeNull();
    const checkpoint =
      result.metadata.stagedSequentialStoryboard.reviewCheckpoints[0];
    expect(checkpoint.state).toBe("superseded");
  });

  it("throws BAD_REQUEST when there is no non-superseded final_assembly checkpoint", () => {
    const metadata = metadataWithFinalAssemblyCheckpoint();
    metadata.stagedSequentialStoryboard.reviewCheckpoints = [];
    expect(() =>
      computeRetryStagedAutoReviewFinalAssemblyMetadata(metadata)
    ).toThrow();
  });
});

describe("Fix B — demonstration_type dispatch heuristic (marketplace auto-review shot sentiment)", () => {
  it("classifies clearly negative/problem dialogue as problem_solution", () => {
    expect(
      classifyStagedDemonstrationTypeForTest(
        "เฮ้อ! เบื่อจริงกับของเล่นลูกที่ซื้อมาแป๊บเดียวก็แตก แถมขอบยังคมกริบ อันตรายไปหมด"
      )
    ).toBe("problem_solution");
    expect(
      classifyStagedDemonstrationTypeForTest(
        "This chair broke after one week, quite dangerous"
      )
    ).toBe("problem_solution");
  });

  it("keeps neutral dialogue as usage_demo", () => {
    expect(
      classifyStagedDemonstrationTypeForTest(
        "ช็อตนี้พาไปดูฟังก์ชันหลักของแก้วน้ำ ใช้งานง่ายและสวยงาม"
      )
    ).toBe("usage_demo");
    expect(
      classifyStagedDemonstrationTypeForTest(
        "This shot shows the main feature in daily use"
      )
    ).toBe("usage_demo");
  });
});

describe("buildStagedSingleShotRefreshInput — staged single-shot regenerate contract", () => {
  it("builds an N/A Visual Entertainment prompt context with no reference assets", () => {
    const basePlan = planFixture();
    const plan = {
      ...basePlan,
      contentMode: "visual_entertainment" as const,
      product: {
        productId: "N/A",
        productName: "Visual Entertainment",
        description: "",
        imageUrls: [],
      },
      shots: basePlan.shots.map(shot => ({
        ...shot,
        productInShot: false,
        storySummary: "Min and Ren investigate a clock that stops when someone lies.",
        visualSummary: "Two adults investigate an unusual clock in a repair shop.",
      })),
    };
    const { run: baseRun, metadata } = fixture({ plan: plan as any });
    const run = { ...baseRun, productId: null };
    metadata.productContextMode = "none" as any;
    metadata.productId = "N/A" as any;
    metadata.customReferenceManifest = [] as any;
    metadata.stagedPipeline.plan = plan as any;

    const refreshInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
    });

    expect(refreshInput.referenceManifest).toEqual([]);
    expect(refreshInput.skillVisionUrls).toEqual([]);
    expect(refreshInput.shotContract.product_in_shot).toBe(false);
  });

  it("still requires references for product-backed prompt contexts", () => {
    const { run, metadata } = fixture({ plan: planFixture() });
    metadata.customReferenceManifest = undefined as any;

    expect(() => buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
    })).toThrow("STAGED_REFERENCE_MANIFEST_REQUIRED");
  });

  it("keeps a queued shot prompt valid when only another shot's generated prompt changes", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({ plan });
    const originalDigest = buildStagedShotPromptContextDigestForTest({
      run,
      metadata,
      shotId: 1,
    });
    const otherShotPromptCompleted = JSON.parse(JSON.stringify(metadata));
    const otherShot =
      otherShotPromptCompleted.stagedSequentialStoryboard.shots.find(
        (shot: any) => shot.shotId === 2
      );
    otherShot.revision += 1;
    otherShot.imagePrompt = "Generated prompt for shot 2";

    expect(
      buildStagedShotPromptContextDigestForTest({
        run,
        metadata: otherShotPromptCompleted,
        shotId: 1,
      })
    ).toBe(originalDigest);
  });

  it("invalidates a queued shot prompt when that shot's generation context changes", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({ plan });
    const originalDigest = buildStagedShotPromptContextDigestForTest({
      run,
      metadata,
      shotId: 1,
    });
    const changedShot = JSON.parse(JSON.stringify(metadata));
    changedShot.stagedPipeline.plan.shots[0].dialogue = "บทพูดที่แก้ไขแล้ว";
    changedShot.stagedSequentialStoryboard.shots[0].revision += 1;

    expect(
      buildStagedShotPromptContextDigestForTest({
        run,
        metadata: changedShot,
        shotId: 1,
      })
    ).not.toBe(originalDigest);
  });

  it("requires the approved shot image before preparing a video prompt context", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({ plan });
    expect(() =>
      buildStagedShotPromptContextDigestForTest({
        run,
        metadata,
        shotId: 1,
        stage: "video",
      })
    ).toThrow("STAGED_APPROVED_SHOT_IMAGE_REQUIRED:1");
  });

  it("keeps a queued video prompt valid when the same shot's old video render settles", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({ plan });
    metadata.stagedSequentialStoryboard.shots[0].imageArtifactUrl =
      "https://example.test/shots/shot-1-approved.png";
    metadata.stagedSequentialStoryboard.shots[0].imageArtifactHash =
      "approved-image-hash";
    metadata.stagedPipeline.tasks["video:1"] = {
      taskId: "provider-task-1",
      status: "submitted",
    };
    const originalDigest = buildStagedShotPromptContextDigestForTest({
      run,
      metadata,
      shotId: 1,
      stage: "video",
    });
    const settledVideoRender = JSON.parse(JSON.stringify(metadata));
    settledVideoRender.stagedPipeline.tasks["video:1"] = {
      taskId: "provider-task-1",
      status: "completed",
    };
    settledVideoRender.stagedSequentialStoryboard.shots[0].videoArtifactHash =
      "old-video-artifact-hash";

    expect(
      buildStagedShotPromptContextDigestForTest({
        run,
        metadata: settledVideoRender,
        shotId: 1,
        stage: "video",
      })
    ).toBe(originalDigest);
  });

  it("selects problem_solution for a shot with problem/defect dialogue and usage_demo for a neutral shot", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({
      plan,
      shotOverrides: {
        1: {
          dialogue:
            "เฮ้อ! เบื่อจริงกับของเล่นลูกที่ซื้อมาแป๊บเดียวก็แตก แถมขอบยังคมกริบ อันตรายไปหมด",
        },
      },
    });

    const problemShotInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
    });
    expect(problemShotInput.shotContract.demonstration_type).toBe(
      "problem_solution"
    );

    const neutralShotInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 2,
    });
    expect(neutralShotInput.shotContract.demonstration_type).toBe("usage_demo");
  });

  it("includes the plan shot's storySummary in the contract sent to the skill (Fix C)", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({
      plan,
      shotOverrides: {
        1: { storySummary: "เรื่องราวช็อตที่ผู้ใช้แก้ไขเอง: ทดสอบ Fix C" },
      },
    });

    const refreshInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
    });
    expect(refreshInput.shotContract.story_summary).toBe(
      "เรื่องราวช็อตที่ผู้ใช้แก้ไขเอง: ทดสอบ Fix C"
    );
  });

  it("threads a supplied free-text instruction into userInstruction, and omits it when absent", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({ plan });

    const withInstruction = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
      instruction: "มีเด็กชาวไทยอายุ 8 เดือนในฉาก",
    });
    expect(withInstruction.userInstruction).toBe(
      "มีเด็กชาวไทยอายุ 8 เดือนในฉาก"
    );

    const withoutInstruction = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
    });
    expect(withoutInstruction.userInstruction).toBeNull();
  });

  it("uses the previous approved appearance as a wardrobe reference only for opted-in cast", () => {
    const basePlan = planFixture();
    const plan = {
      ...basePlan,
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
      shots: basePlan.shots.map(shot => ({ ...shot, castInShot: ["cast-1"] })),
    };
    const { run, metadata } = fixture({ plan: plan as any });
    metadata.stagedPipeline.plan = plan as any;
    metadata.customReferenceManifest.push({
      index: 2,
      role: "character",
      label: "โสภา",
      characterName: "โสภา",
      characterRole: "host",
      url: "https://example.test/sopha.png",
      active: true,
    });
    metadata.stagedSequentialStoryboard.shots[0].imageArtifactUrl =
      "https://example.test/shots/shot-1-approved.png";

    const refreshInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 2,
      stage: "image",
    });
    const wardrobeReference = refreshInput.referenceManifest.at(-1);
    expect(wardrobeReference).toMatchObject({
      index: 3,
      role: "previous_shot_wardrobe_reference",
      url: "https://example.test/shots/shot-1-approved.png",
    });
    expect(refreshInput.skillVisionUrls.at(-1)).toBe(
      "https://example.test/shots/shot-1-approved.png"
    );
    expect(refreshInput.userInstruction).toContain("@Image3");
    expect(refreshInput.userInstruction).toContain("same outfit");
    expect(refreshInput.userInstruction).toContain(
      "authoritative wardrobe reference"
    );
    expect(refreshInput.userInstruction).toContain(
      "do not copy clothing from the attached character portrait"
    );
  });

  it("overrides attached portrait clothing with the selected story wardrobe on first appearance", () => {
    const basePlan = planFixture();
    const plan = {
      ...basePlan,
      cast: [
        {
          castId: "cast-1",
          name: "โสภา",
          source: "vd_character" as const,
          role: "host" as const,
          wardrobeContext: "ชุดสูทสีดำจากภาพตัวละคร",
          storyWardrobeContinuity: true,
          storyWardrobeStyle: "thai_traditional" as const,
          imageIndex: 2,
        },
      ],
      shots: basePlan.shots.map(shot => ({ ...shot, castInShot: ["cast-1"] })),
    };
    const { run, metadata } = fixture({ plan: plan as any });
    metadata.stagedPipeline.plan = plan as any;
    metadata.customReferenceManifest.push({
      index: 2,
      role: "character",
      label: "โสภา",
      characterName: "โสภา",
      characterRole: "host",
      url: "https://example.test/sopha.png",
      active: true,
    });

    const refreshInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
      stage: "image",
    });

    expect(refreshInput.userInstruction).toContain("identity reference");
    expect(refreshInput.userInstruction).toContain("Do not copy its outfit");
    expect(refreshInput.userInstruction).toContain(
      "Thai traditional clothing suited to the scene and activity"
    );
    expect(refreshInput.referenceManifest).toHaveLength(2);
    expect(refreshInput.referenceManifest.at(-1)?.role).toBe("character");
  });

  it("keeps legacy prompt references unchanged when wardrobe continuity is absent", () => {
    const { run, metadata } = fixture({ plan: planFixture() });
    metadata.stagedSequentialStoryboard.shots[0].imageArtifactUrl =
      "https://example.test/shots/shot-1-approved.png";

    const refreshInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 2,
      stage: "image",
    });
    expect(refreshInput.referenceManifest).toHaveLength(1);
    expect(refreshInput.skillVisionUrls).toEqual([
      "https://example.test/product.png",
    ]);
    expect(refreshInput.userInstruction).toBeNull();
  });

  it("passes the selected LLM model through to the single-shot skill runner", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({ plan });
    metadata.stagedSequentialStoryboard.shots[0].imageArtifactUrl =
      "https://example.test/shots/shot-1-approved.png";
    metadata.stagedSequentialStoryboard.shots[0].imageArtifactHash =
      "approved-image-hash";

    const refreshInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
      stage: "video",
      model: "openai/gpt-5.6-sol",
    });

    expect(refreshInput.model).toBe("openai/gpt-5.6-sol");
    expect(refreshInput.skillVisionUrls).not.toContain(
      "https://example.test/shot-1.png"
    );
    expect(refreshInput.shotContract.dialogue).toBeTruthy();
  });

  it("ends up in the actual system-prompt contract sent to the skill runner", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({ plan });

    const refreshInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
      instruction: "มีเด็กชาวไทยอายุ 8 เดือนในฉาก",
    });
    const contract = buildSequentialSingleShotRefreshContractForTest(
      refreshInput as any
    );
    expect(contract).toContain("## User-Requested Adjustment");
    expect(contract).toContain("มีเด็กชาวไทยอายุ 8 เดือนในฉาก");

    const refreshInputNoInstruction = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
    });
    const contractNoInstruction =
      buildSequentialSingleShotRefreshContractForTest(
        refreshInputNoInstruction as any
      );
    expect(contractNoInstruction).not.toContain("## User-Requested Adjustment");
  });
});

describe("buildStagedSingleShotRefreshInput — video-stage grounds in the approved shot image (independent video generation)", () => {
  function withShotImageArtifactUrl(
    metadata: ReturnType<typeof fixture>["metadata"],
    shotId: number,
    imageArtifactUrl: string
  ) {
    return {
      ...metadata,
      stagedSequentialStoryboard: {
        ...metadata.stagedSequentialStoryboard,
        shots: metadata.stagedSequentialStoryboard.shots.map((shot: any) =>
          shot.shotId === shotId ? { ...shot, imageArtifactUrl } : shot
        ),
      },
    };
  }

  it("stage: 'video' appends the shot's approved imageArtifactUrl to skillVisionUrls and referenceManifest", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({ plan });
    const withImage = withShotImageArtifactUrl(
      metadata,
      1,
      "https://example.test/shots/shot-1-approved.png"
    );

    const refreshInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata: withImage,
      shotId: 1,
      stage: "video",
    });

    expect(refreshInput.skillVisionUrls).toContain(
      "https://example.test/shots/shot-1-approved.png"
    );
    const approvedEntry = refreshInput.referenceManifest.find(
      entry => entry.role === "approved_shot_image"
    );
    expect(approvedEntry).toBeDefined();
    expect(approvedEntry?.url).toBe(
      "https://example.test/shots/shot-1-approved.png"
    );
  });

  it("adds the Vertical Drama style speaker-to-face contract when video refresh has labeled cast portraits", () => {
    const plan = buildStagedStoryArcPlan({
      runId: "run-video-speaker-binding",
      product: {
        productId: "product-1",
        productName: "Demo product",
        description: "Evidence-grounded description",
        imageUrls: ["https://example.test/product.png"],
      },
      cast: [
        {
          castId: "cast-1",
          name: "Ann",
          source: "uploaded",
          role: "host",
          imageIndex: 2,
        },
        {
          castId: "cast-2",
          name: "Somchai",
          source: "uploaded",
          role: "guest",
          imageIndex: 3,
        },
      ],
    });
    const editedDialogue =
      "Ann: The edited host line is canonical.\nSomchai: The edited guest line is canonical.";
    const base = fixture({
      plan,
      shotOverrides: { 1: { dialogue: editedDialogue } },
    });
    const metadata = {
      ...base.metadata,
      customReferenceManifest: [
        {
          index: 1,
          url: "https://example.test/product.png",
          role: "product",
          active: true,
        },
        {
          index: 2,
          url: "https://example.test/ann.png",
          role: "character",
          characterName: "Ann",
          characterRole: "host",
          active: true,
        },
        {
          index: 3,
          url: "https://example.test/somchai.png",
          role: "character",
          characterName: "Somchai",
          characterRole: "guest",
          active: true,
        },
      ],
    };
    const withImage = withShotImageArtifactUrl(
      metadata as any,
      1,
      "https://example.test/shots/shot-1-approved.png"
    );
    const refreshInput = buildStagedSingleShotRefreshInputForTest({
      run: base.run,
      metadata: withImage as any,
      shotId: 1,
      stage: "video",
    });
    const contract = buildSequentialSingleShotRefreshContractForTest(
      refreshInput as any
    );

    expect(refreshInput.shotContract.dialogue).toBe(editedDialogue);
    expect(contract).toContain("Ann: The edited host line is canonical.");
    expect(contract).toContain("Somchai: The edited guest line is canonical.");
    for (const turn of plan.shots[0].dialogueTurns ?? []) {
      expect(contract).not.toContain(turn.line);
    }
    expect(contract).toContain(
      "## Video Dialogue Source and Speaker-to-Face Binding"
    );
    expect(contract).toContain(
      "shotContract.dialogue is the ONLY canonical spoken script"
    );
    expect(contract).toContain("@Image2 = Ann (host)");
    expect(contract).toContain("@Image3 = Somchai (guest)");
    expect(contract).toContain(
      "inspect the approved_shot_image and compare each visible face"
    );
    expect(contract).toContain("SPEAKER VISUAL MAP FOR THIS SHOT:");
    expect(contract).toContain("repeat the exact visual anchor from the map");
    expect(contract).toContain(
      "Do not use cast IDs or @ImageN tags as the final video's identity cue"
    );
    expect(contract).toContain("Only the matched speaker moves their mouth");
    expect(contract).toContain(
      "the renderer receives the accepted shot image as its visual source"
    );
  });

  it("stage: 'image' does NOT include the approved shot image, even when one already exists (image generation stays independent of video state)", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({ plan });
    const withImage = withShotImageArtifactUrl(
      metadata,
      1,
      "https://example.test/shots/shot-1-approved.png"
    );

    const refreshInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata: withImage,
      shotId: 1,
      stage: "image",
    });

    expect(refreshInput.skillVisionUrls).not.toContain(
      "https://example.test/shots/shot-1-approved.png"
    );
    expect(
      refreshInput.referenceManifest.find(
        entry => entry.role === "approved_shot_image"
      )
    ).toBeUndefined();
  });

  it("omitting stage entirely behaves exactly like stage: 'image' (no approved-image entry) — an image-stage call never requires any video-specific state", () => {
    const plan = planFixture();
    // No imageArtifactUrl set anywhere — an image-only shot must still build
    // a valid refresh input; image generation is never coupled to a prior
    // video action or any video-specific field.
    const { run, metadata } = fixture({ plan });

    const refreshInput = buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
    });

    expect(
      refreshInput.referenceManifest.find(
        entry => entry.role === "approved_shot_image"
      )
    ).toBeUndefined();
  });

  it("requires an approved shot image before video prompt generation", () => {
    const plan = planFixture();
    const { run, metadata } = fixture({ plan });

    expect(() => buildStagedSingleShotRefreshInputForTest({
      run,
      metadata,
      shotId: 1,
      stage: "video",
    })).toThrow("STAGED_APPROVED_SHOT_IMAGE_REQUIRED:1");
  });
});
