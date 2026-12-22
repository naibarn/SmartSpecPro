import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  createControlPlaneJobMock,
  createCanonicalJobInTransactionMock,
  getDbMock,
} = vi.hoisted(() => ({
    createControlPlaneJobMock: vi.fn(),
    createCanonicalJobInTransactionMock: vi.fn(),
    getDbMock: vi.fn(),
  }));

const workerRuntimeMocks = vi.hoisted(() => ({
  advanceRun: vi.fn(),
  createRuntime: vi.fn(),
  generateSocialPostImages: vi.fn(),
  generatePhotoCaptions: vi.fn(),
  reconcileContinuation: vi.fn(),
}));

vi.mock("../jobControlPlaneGateway", () => ({
  createControlPlaneJob: createControlPlaneJobMock,
}));

vi.mock("../jobControlPlane", () => ({
  createCanonicalJobInTransaction: createCanonicalJobInTransactionMock,
}));

vi.mock("../marketplaceAutoReviewService", () => ({
  advanceMarketplaceAutoReviewRun: workerRuntimeMocks.advanceRun,
}));

vi.mock("../marketplaceAutoReviewWorkerRuntime", () => ({
  createMarketplaceAutoReviewWorkerRuntime: workerRuntimeMocks.createRuntime,
}));

vi.mock("../marketplaceAutoReviewAutomation", () => ({
  reconcileStagedAutoReviewAutomation: workerRuntimeMocks.reconcileContinuation,
}));

vi.mock("../../db", () => ({ getDb: getDbMock }));

vi.mock("../marketplaceAutoReviewStagedCheckpointRouterService", () => ({
  generateStagedAutoReviewSocialPostImages:
    workerRuntimeMocks.generateSocialPostImages,
  generateStagedAutoReviewSocialPhotoPostCaptions:
    workerRuntimeMocks.generatePhotoCaptions,
}));

import { validateJobDefinition } from "../jobCanonicalization";
import {
  enqueueMarketplaceAutoReviewWorkerJob,
  marketplaceAutoReviewWorkerInputSchema,
  executeMarketplaceAutoReviewWorkerJob,
} from "../marketplaceAutoReviewWorkerJob";

describe("Marketplace Auto Review worker job admission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getDbMock.mockReset();
    createControlPlaneJobMock.mockResolvedValue({ jobId: "worker-job-1" });
    workerRuntimeMocks.createRuntime.mockResolvedValue({
      publicUrl: "https://app.test",
    });
    workerRuntimeMocks.advanceRun.mockResolvedValue({
      runId: "run-auto-review-1",
    });
    workerRuntimeMocks.generateSocialPostImages.mockResolvedValue({
      status: "completed",
    });
  });

  it("queues and executes one worker operation for selected social post image variants", async () => {
    const operation = {
      operation: "staged_social_post_images_generation" as const,
      runId: "run-social-post-images",
      batchId: "social-batch-1",
      expectedRequestHash: "social-request-hash",
      requestIdempotencyKey: "social-image-request-1",
      modelId: "image-model-a",
      aspectRatio: "4:5" as const,
      variants: [
        "caption_source" as const,
        "character_reference" as const,
        "product_reference" as const,
      ],
    };
    await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId: "tenant-marketplace",
      userId: 42,
      runId: operation.runId,
      idempotencyKey: operation.requestIdempotencyKey,
      operation,
    });
    const [{ definition }] = createControlPlaneJobMock.mock.calls[0];
    expect(definition.input).toMatchObject(operation);
    expect(definition.timeoutPolicy).toEqual({
      softTimeoutMs: 50 * 60_000,
      hardTimeoutMs: 60 * 60_000,
    });
    expect(() => validateJobDefinition(definition)).not.toThrow();
    expect(() =>
      marketplaceAutoReviewWorkerInputSchema.parse({
        ...operation,
        aspectRatio: "1:1",
      })
    ).not.toThrow();

    await executeMarketplaceAutoReviewWorkerJob({
      job: marketplaceAutoReviewWorkerInputSchema.parse(operation),
      tenantId: "tenant-marketplace",
      userId: 42,
      jobId: "worker-social-post-images",
      reportProgress: vi.fn(),
    });

    expect(workerRuntimeMocks.createRuntime).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 42,
        tenantId: "tenant-marketplace",
        runId: operation.runId,
        jobId: "worker-social-post-images",
        schedulerSource: "worker_jobs:staged_social_post_images_generation",
      })
    );
    expect(workerRuntimeMocks.generateSocialPostImages).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: operation.runId,
        batchId: operation.batchId,
        expectedRequestHash: operation.expectedRequestHash,
        modelId: operation.modelId,
        variants: operation.variants,
        workerExecution: true,
      })
    );
    expect(
      workerRuntimeMocks.generateSocialPostImages.mock.calls[0][0]
    ).not.toHaveProperty("characterReferenceIndex");
    expect(
      workerRuntimeMocks.generateSocialPostImages.mock.calls[0][0]
    ).not.toHaveProperty("productReferenceIndex");
  });

  it("queues transparent video overlay generation as its own worker operation", async () => {
    const operation = {
      operation: "staged_social_video_overlays_generation" as const,
      imageSet: "video_overlay" as const,
      runId: "run-video-overlays",
      batchId: "video-overlay-batch-1",
      expectedRequestHash: "video-overlay-request-hash",
      requestIdempotencyKey: "video-overlay-request-1",
      modelId: "transparent-image-model",
      aspectRatio: "9:16" as const,
      reviewExistingImages: true,
      variants: ["caption_source", "product_reference"] as const,
    };
    await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId: "tenant-marketplace",
      userId: 42,
      runId: operation.runId,
      idempotencyKey: operation.requestIdempotencyKey,
      operation,
    });

    const [{ definition }] = createControlPlaneJobMock.mock.calls[0];
    expect(definition.input).toMatchObject(operation);
    expect(() => validateJobDefinition(definition)).not.toThrow();

    await executeMarketplaceAutoReviewWorkerJob({
      job: marketplaceAutoReviewWorkerInputSchema.parse(operation),
      tenantId: "tenant-marketplace",
      userId: 42,
      jobId: "worker-video-overlay-images",
      reportProgress: vi.fn(),
    });

    expect(workerRuntimeMocks.createRuntime).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: operation.runId,
        jobId: "worker-video-overlay-images",
        schedulerSource: "worker_jobs:staged_social_video_overlays_generation",
      })
    );
    expect(workerRuntimeMocks.generateSocialPostImages).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: operation.runId,
        batchId: operation.batchId,
        expectedRequestHash: operation.expectedRequestHash,
        imageSet: "video_overlay",
        aspectRatio: "9:16",
        reviewExistingImages: true,
        variants: operation.variants,
        workerExecution: true,
      })
    );
    expect(() => marketplaceAutoReviewWorkerInputSchema.parse({
      ...operation,
      aspectRatio: "4:5",
    })).toThrow();
  });

  it("queues and executes separate Facebook photo captions for selected image variants", async () => {
    const operation = {
      operation: "staged_social_photo_captions_generation" as const,
      runId: "run-social-photo-captions",
      expectedPhotoRequestHash: "photo-caption-hash",
      requestIdempotencyKey: "photo-caption-request-1",
      variants: ["caption_source", "product_reference"] as const,
    };
    await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId: "tenant-marketplace",
      userId: 42,
      runId: operation.runId,
      idempotencyKey: operation.requestIdempotencyKey,
      operation,
    });

    const [{ definition }] = createControlPlaneJobMock.mock.calls[0];
    expect(definition.input).toMatchObject(operation);
    expect(definition.retryPolicy.maxAttempts).toBe(3);
    expect(() => validateJobDefinition(definition)).not.toThrow();

    await executeMarketplaceAutoReviewWorkerJob({
      job: marketplaceAutoReviewWorkerInputSchema.parse(operation),
      tenantId: "tenant-marketplace",
      userId: 42,
      jobId: "worker-photo-captions",
      reportProgress: vi.fn(),
    });

    expect(workerRuntimeMocks.createRuntime).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: operation.runId,
        jobId: "worker-photo-captions",
        schedulerSource:
          "worker_jobs:staged_social_photo_captions_generation",
      })
    );
    expect(workerRuntimeMocks.generatePhotoCaptions).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: operation.runId,
        expectedPhotoRequestHash: operation.expectedPhotoRequestHash,
        requestIdempotencyKey: operation.requestIdempotencyKey,
        variants: operation.variants,
        workerExecution: true,
      })
    );
  });

  it("accepts dialogue previews when a staged story concept is selected", () => {
    const dialoguePreview =
      "พิมพ์ชนก: วันนี้ลองใช้แล้วรู้สึกสบายผิวขึ้นมาก ธีร์: ดีเลย เล่าให้ฟังหน่อยว่าใช้ยังไง";

    const parsed = marketplaceAutoReviewWorkerInputSchema.parse({
      operation: "staged_story_redraft",
      runId: "run-auto-review-1",
      expectedStateDigest: "state-digest-1",
      requestIdempotencyKey: "request-story-redraft-1",
      selectedConcept: {
        conceptId: "concept-1",
        title: "รีวิวจากประสบการณ์จริง",
        angle: "เล่าความรู้สึกหลังทดลองใช้",
        storySummary: "ตัวละครคุยกันถึงประสบการณ์ใช้สินค้าในชีวิตประจำวัน",
        dialoguePreview,
      },
    });

    expect(parsed).toMatchObject({
      selectedConcept: { dialoguePreview },
    });
  });

  it("omits undefined optional prompt fields before canonical job validation", async () => {
    await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId: "tenant-marketplace",
      userId: 42,
      runId: "run-auto-review-1",
      idempotencyKey: "request-image-prompt-1",
      operation: {
        operation: "staged_prompt_generation",
        runId: "run-auto-review-1",
        shotId: 7,
        stage: "image",
        expectedStateDigest: "state-digest-1",
        requestIdempotencyKey: "request-image-prompt-1",
        instruction: undefined,
        model: undefined,
      },
    });

    const [{ definition }] = createControlPlaneJobMock.mock.calls[0];
    expect(definition.input).toEqual({
      operation: "staged_prompt_generation",
      runId: "run-auto-review-1",
      shotId: 7,
      stage: "image",
      expectedStateDigest: "state-digest-1",
      requestIdempotencyKey: "request-image-prompt-1",
    });
    expect(definition.retryPolicy).toMatchObject({
      maxAttempts: 3,
      baseDelayMs: 5_000,
      maxDelayMs: 5 * 60_000,
    });
    expect(() => validateJobDefinition(definition)).not.toThrow();
  });

  it("queues approved-frame person detection as a durable worker job", async () => {
    await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId: "tenant-marketplace",
      userId: 42,
      runId: "run-person-detection",
      idempotencyKey: "request-person-detection-1",
      operation: {
        operation: "staged_person_detection",
        runId: "run-person-detection",
        shotId: 6,
        expectedImageArtifactHash: "approved-frame-hash",
        requestIdempotencyKey: "request-person-detection-1",
      },
    });

    const [{ definition }] = createControlPlaneJobMock.mock.calls[0];
    expect(definition.input).toEqual({
      operation: "staged_person_detection",
      runId: "run-person-detection",
      shotId: 6,
      expectedImageArtifactHash: "approved-frame-hash",
      requestIdempotencyKey: "request-person-detection-1",
    });
    expect(definition.retryPolicy.maxAttempts).toBe(3);
    expect(() => validateJobDefinition(definition)).not.toThrow();
  });

  it("retries pure bulk prompt generation", async () => {
    await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId: "tenant-marketplace",
      userId: 42,
      runId: "run-auto-review-bulk-prompt",
      idempotencyKey: "request-video-prompt-bulk-1",
      operation: {
        operation: "staged_bulk_generation",
        runId: "run-auto-review-bulk-prompt",
        expectedStateDigest: "state-digest-1",
        requestIdempotencyKey: "request-video-prompt-bulk-1",
        targets: [
          { shotId: 1, stage: "video", promptOnly: true, refreshPrompt: true },
          { shotId: 2, stage: "video", promptOnly: true, refreshPrompt: true },
        ],
      },
    });

    const [{ definition }] = createControlPlaneJobMock.mock.calls[0];
    expect(definition.retryPolicy.maxAttempts).toBe(3);
    expect(() => validateJobDefinition(definition)).not.toThrow();
  });

  it("keeps bulk media dispatch single-attempt", async () => {
    await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId: "tenant-marketplace",
      userId: 42,
      runId: "run-auto-review-media-bulk",
      idempotencyKey: "request-image-dispatch-bulk-1",
      operation: {
        operation: "staged_bulk_generation",
        runId: "run-auto-review-media-bulk",
        expectedStateDigest: "state-digest-1",
        requestIdempotencyKey: "request-image-dispatch-bulk-1",
        targets: [
          { shotId: 1, stage: "image", model: "image-model" },
          { shotId: 2, stage: "image", model: "image-model" },
        ],
      },
    });
    const [{ definition: mediaDefinition }] = createControlPlaneJobMock.mock.calls[0];
    expect(mediaDefinition.retryPolicy.maxAttempts).toBe(1);
    expect(() => validateJobDefinition(mediaDefinition)).not.toThrow();
  });

  it("forwards reconciliation-only polls through advance_run without enabling dispatch", async () => {
    const job = marketplaceAutoReviewWorkerInputSchema.parse({
      operation: "advance_run",
      runId: "run-auto-review-poll",
      targetShotIds: [4],
      reconcileOnly: true,
      operationId: "staged_provider_poll:60000:1:fingerprint",
    });

    await executeMarketplaceAutoReviewWorkerJob({
      job,
      tenantId: "tenant-marketplace",
      userId: 42,
      jobId: "provider-poll-job",
    });

    expect(workerRuntimeMocks.advanceRun).toHaveBeenCalledWith(
      "run-auto-review-poll",
      { userId: 42, tenantId: "tenant-marketplace" },
      { publicUrl: "https://app.test" },
      [4],
      true,
      "staged_provider_poll:60000:1:fingerprint"
    );
  });

  it("reconciles staged auto-continuation after an advance worker completes", async () => {
    workerRuntimeMocks.advanceRun.mockResolvedValueOnce({
      runId: "run-auto-review-continuation",
      metadataJson: {
        planningArchitecture: "staged_two_skill_v2",
        stagedPipeline: {
          autoContinuation: { status: "running", stage: "images" },
        },
      },
    });
    const job = marketplaceAutoReviewWorkerInputSchema.parse({
      operation: "advance_run",
      runId: "run-auto-review-continuation",
    });

    await executeMarketplaceAutoReviewWorkerJob({
      job,
      tenantId: "tenant-marketplace",
      userId: 42,
      jobId: "continuation-advance-job",
    });

    expect(workerRuntimeMocks.reconcileContinuation).toHaveBeenCalledWith({
      runId: "run-auto-review-continuation",
      userId: 42,
      tenantId: "tenant-marketplace",
    });
  });

  it("marks the parent run as needing review when finalization evidence is incomplete", async () => {
    const setMock = vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) }));
    getDbMock.mockResolvedValue({ update: vi.fn(() => ({ set: setMock })) });
    workerRuntimeMocks.advanceRun.mockRejectedValueOnce(
      new Error(
        "Marketplace Auto Review finalize blocked: generated media acceptance envelope is missing or not accepted"
      )
    );
    const job = marketplaceAutoReviewWorkerInputSchema.parse({
      operation: "advance_run",
      runId: "run-auto-review-finalize",
    });

    await expect(
      executeMarketplaceAutoReviewWorkerJob({
        job,
        tenantId: "tenant-marketplace",
        userId: 42,
        jobId: "finalize-blocked-job",
      })
    ).rejects.toThrow("generated media acceptance envelope");

    expect(setMock).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "blocked_needs_user",
        errorMessage: expect.stringContaining("ยืนยันการประกอบ"),
      })
    );
  });

  it("keeps populated model and instruction fields in the durable job input", async () => {
    await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId: "tenant-marketplace",
      userId: 42,
      runId: "run-auto-review-1",
      idempotencyKey: "request-image-prompt-2",
      operation: {
        operation: "staged_prompt_generation",
        runId: "run-auto-review-1",
        shotId: 7,
        stage: "image",
        expectedStateDigest: "state-digest-1",
        requestIdempotencyKey: "request-image-prompt-2",
        instruction: "Keep the product label visible",
        model: "openai/gpt-5.6-sol",
      },
    });

    const [{ definition }] = createControlPlaneJobMock.mock.calls[0];
    expect(definition.input).toMatchObject({
      instruction: "Keep the product label visible",
      model: "openai/gpt-5.6-sol",
    });
    expect(() => validateJobDefinition(definition)).not.toThrow();
  });

  it("persists a per-shot prompt snapshot for safe queued execution", async () => {
    await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId: "tenant-marketplace",
      userId: 42,
      runId: "run-auto-review-1",
      idempotencyKey: "request-image-prompt-3",
      operation: {
        operation: "staged_prompt_generation",
        runId: "run-auto-review-1",
        shotId: 8,
        stage: "image",
        expectedStateDigest: "state-digest-1",
        expectedShotRevision: 4,
        promptContextDigest: "prompt-context-digest-1",
        requestIdempotencyKey: "request-image-prompt-3",
      },
    });

    const [{ definition }] = createControlPlaneJobMock.mock.calls[0];
    expect(definition.input).toMatchObject({
      expectedShotRevision: 4,
      promptContextDigest: "prompt-context-digest-1",
    });
    expect(() => validateJobDefinition(definition)).not.toThrow();
  });

  it("queues per-shot media replacement without unsupported undefined fields", async () => {
    await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId: "tenant-marketplace",
      userId: 42,
      runId: "run-auto-review-1",
      idempotencyKey: "request-image-generation-1",
      operation: {
        operation: "staged_bulk_generation",
        runId: "run-auto-review-1",
        expectedStateDigest: "state-digest-1",
        requestIdempotencyKey: "request-image-generation-1",
        targets: [
          {
            shotId: 1,
            stage: "image",
            model: undefined,
            promptModel: undefined,
            refreshPrompt: undefined,
            promptOnly: undefined,
            replaceExisting: true,
          },
        ],
      },
    });

    const [{ definition }] = createControlPlaneJobMock.mock.calls[0];
    expect(definition.input).toEqual({
      operation: "staged_bulk_generation",
      runId: "run-auto-review-1",
      expectedStateDigest: "state-digest-1",
      requestIdempotencyKey: "request-image-generation-1",
      targets: [{ shotId: 1, stage: "image", replaceExisting: true }],
    });
    expect(() => validateJobDefinition(definition)).not.toThrow();
  });
});
