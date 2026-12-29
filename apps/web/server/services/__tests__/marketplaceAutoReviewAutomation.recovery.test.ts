import { describe, expect, it, vi } from "vitest";
import {
  STAGED_HUMAN_APPROVAL_POLICY,
  STAGED_PLANNING_ARCHITECTURE,
  STAGED_PLANNING_ARCHITECTURE_VERSION,
} from "@shared/marketplaceAutoReview/stagedContracts";
import {
  marketplaceAutoReviewRuns,
  marketplaceAutoReviewStages,
  workerJobs,
} from "../../../drizzle/schema";

import {
  missingApprovedVideoPromptShots,
  canAutoResumeContinuation,
  nextAutomaticRecoveryAttempt,
  getCompletedContinuationRecoveryStage,
  canRebaseCompletedContinuationPlan,
  isPromptReady,
  resolveStagedStoryConceptForResume,
  reconcileStagedAutoReviewAutomation,
} from "../marketplaceAutoReviewAutomation";
import * as workerService from "../marketplaceAutoReviewWorkerJob";
import { buildStagedCheckpoint } from "../marketplaceAutoReviewStoryArcPlanner";
import {
  detectStagedAutoReviewShotPeople,
  generateStagedAutoReviewShotPrompt,
  startStagedAutoReviewBulkGeneration,
} from "../marketplaceAutoReviewStagedCheckpointRouterService";

vi.mock("../marketplaceAutoReviewStagedCheckpointRouterService", () => ({
  buildStagedApprovalExpectation: vi.fn(input => input),
  approveStagedAutoReviewCheckpoint: vi.fn(),
  detectStagedAutoReviewShotPeople: vi.fn(),
  generateStagedAutoReviewShotPrompt: vi.fn(),
  redraftStagedAutoReviewPlan: vi.fn(),
  startStagedAutoReviewBulkGeneration: vi.fn(),
}));

describe("resuming a failed staged story draft", () => {
  it("reuses the failed worker selection and falls back to the recommended idea", () => {
    const recommendedIdea = {
      conceptId: "review-default",
      title: "แนวทางแนะนำ",
      angle: "เริ่มจากกิจวัตรจริง",
      storySummary: "เรื่องย่อของแนวคิดที่แนะนำ",
      dialoguePreview: "ตัวอย่างบทสนทนา",
    };
    const savedIdea = {
      conceptId: "review-commute-odor",
      title: "กลับจากข้างนอก แล้วกลิ่นกายมาจากไหน",
      angle: "เล่าจากกิจวัตรจริง",
      storySummary: "ตรวจสอบปัญหาหลังเดินทางกลับบ้าน",
      dialoguePreview: "ตัวอย่างบทสนทนา",
    };
    const plan = {
      selectedConceptId: null,
      shots: [],
      conceptOptions: [recommendedIdea, savedIdea],
    };

    expect(
      resolveStagedStoryConceptForResume(plan, "review-commute-odor"),
    ).toEqual(savedIdea);
    expect(resolveStagedStoryConceptForResume(plan, "missing-idea")).toEqual(
      recommendedIdea
    );
  });
});

describe("staged prompt checkpoint readiness", () => {
  it("accepts the approved checkpoint matching the current prompt even when a newer revision appears first", () => {
    const shot = {
      shotId: 2,
      imagePrompt: "Current image prompt",
      imagePromptHash: "current-prompt-hash",
    };
    const checkpoints = [
      {
        kind: "image_prompt",
        shotId: 2,
        state: "approved",
        revision: 3,
        contentHash: "newer-but-different-hash",
      },
      {
        kind: "image_prompt",
        shotId: 2,
        state: "approved",
        revision: 2,
        contentHash: "current-prompt-hash",
      },
    ];

    expect(isPromptReady(shot, checkpoints, "image")).toBe(true);
  });
});

function imageResultRun(status: "running" | "paused_error" | null) {
  const auth = { runId: "review-run", userId: 7, tenantId: "tenant-1" };
  const now = new Date("2026-11-29T03:00:00Z");
  const checkpoint = buildStagedCheckpoint({
    checkpointId: "image-result-1",
    kind: "image_result",
    shotId: 1,
    revision: 2,
    contentHash: "current-image",
    model: "image-model",
    provider: "image-provider",
    estimatedCredits: 0,
    referenceManifestHash: "current-references",
  });
  const shot = {
    shotId: 1,
    revision: 3,
    state: "image_result_awaiting",
    storySummary: "Product reveal",
    dialogue: "ธีร์: สวัสดี",
    imagePromptHash: "image-prompt",
    imageArtifactHash: "current-image",
    imageArtifactUrl: "/shot.png",
    videoPromptHash: null,
    videoArtifactHash: null,
  };
  const row = {
    id: auth.runId,
    userId: auth.userId,
    tenantId: auth.tenantId,
    status: "running",
    updatedAt: now,
    metadataJson: {
      planningArchitecture: STAGED_PLANNING_ARCHITECTURE,
      planningArchitectureVersion: STAGED_PLANNING_ARCHITECTURE_VERSION,
      humanApprovalPolicy: STAGED_HUMAN_APPROVAL_POLICY,
      planReview: {
        required: true,
        status: "approved",
        planRevision: 2,
        approvedRevision: 2,
        redraftCount: 0,
        lastOperationId: null,
      },
      stagedSequentialStoryboard: {
        storyPlanStatus: "approved",
        planRevision: 2,
        storyPlanHash: "story",
        referenceManifestHash: "current-references",
        shots: [shot],
        reviewCheckpoints: [checkpoint],
      },
      stagedPipeline: {
        plan: {
          planRevision: 2,
          referenceManifestHash: "current-references",
          cast: [{ castId: "lead", name: "ธีร์", role: "lead", depictsMinor: false }],
        },
        tasks: { "image:1": { status: "completed" } },
        autoContinuation: status
          ? {
              schemaVersion: 1,
              status,
              stage: "images",
              planRevision: 2,
              imageModel: "image-model",
              startedAt: now.toISOString(),
              updatedAt: now.toISOString(),
              ...(status === "paused_error"
                ? { errorCode: "image_results_incomplete", failedAt: now.toISOString() }
                : {}),
            }
          : null,
      },
    },
  };
  const stageRows = [
    "video_generation",
    "audio_generation",
    "video_edit",
    "render",
    "library_finalize",
  ].map((stageKey, index) => ({ id: index + 1, runId: auth.runId, stageKey, status: "queued" }));
  const workerReads: unknown[][] = [];
  const projectedWorkerReads: unknown[][] = [];
  const db = {
    select(projection?: unknown) {
      return {
        from(table: unknown) {
          const limit = async () => table === marketplaceAutoReviewRuns
            ? [row]
            : table === workerJobs
              ? projection &&
                typeof projection === "object" &&
                Object.keys(projection).length === 1 &&
                "id" in projection
                ? projectedWorkerReads.shift() ?? []
                : workerReads.shift() ?? []
              : [];
          return { where: () => ({ limit, orderBy: () => ({ limit }) }) };
        },
      };
    },
    update(table: unknown) {
      return {
        set: (patch: Partial<typeof row>) => ({
          where: () => ({
            returning: async () => {
              if (table === marketplaceAutoReviewRuns) {
                return [Object.assign(row, patch)];
              }
              if (table === marketplaceAutoReviewStages) {
                return stageRows.map(stage => Object.assign(stage, patch));
              }
              return [];
            },
          }),
        }),
      };
    },
  };
  return { auth, db, row, workerReads, projectedWorkerReads, stageRows };
}

function imagePromptRun(status: "running" | "paused_error") {
  const fixture = imageResultRun(status);
  const continuation = fixture.row.metadataJson.stagedPipeline.autoContinuation;
  Object.assign(continuation, {
    stage: "image_prompts",
    planRevision: 2,
    imageModel: "image-model",
    errorCode: status === "paused_error" ? "image_prompt_generation_failed" : undefined,
    workerJobIds: {},
  });
  return fixture;
}

function videoPromptStateDriftRun() {
  const fixture = imageResultRun("paused_error");
  const continuation = fixture.row.metadataJson.stagedPipeline.autoContinuation!;
  Object.assign(continuation, {
    stage: "video_prompts",
    errorCode: "video_prompt_generation_failed",
    workerJobIds: { videoPromptsByShot: { "1": "failed-prompt" } },
  });
  Object.assign(fixture.row.metadataJson.stagedSequentialStoryboard.reviewCheckpoints[0], {
    state: "approved",
    approvedHash: "current-image",
  });
  Object.assign(fixture.row.metadataJson.stagedSequentialStoryboard.shots[0], {
    state: "image_result_approved",
    speakerVisualBindings: { ธีร์: "person-1" },
    speakerVisualBindingsImageHash: "current-image",
  });
  Object.assign(fixture.row.metadataJson.stagedPipeline, {
    promptGeneration: {
      "person_detection:1": {
        sourceImageHash: "current-image",
        detectedPeople: [{ id: "person-1", appearance: "person" }],
      },
    },
  });
  return fixture;
}

describe("automatic image results", () => {
  it("continues with the exact generated image without waiting for a creative review", async () => {
    vi.clearAllMocks();
    const { auth, db, row } = imageResultRun("running");
    // Older resumes recorded this map. Auto-continuation approves the exact
    // integrity-matched artifact and ignores this stale field.
    row.metadataJson.stagedPipeline.autoContinuation.workerJobIds = {
      acceptedImageResultsByShot: {
        "1": {
          imageArtifactHash: "current-image",
          acceptedByUserId: 7,
        },
      },
    };

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "running",
      stage: "video_prompts",
    });
    expect(row.metadataJson.stagedSequentialStoryboard.shots[0]).toMatchObject({
      state: "image_result_approved",
      imageArtifactHash: "current-image",
    });
    expect(row.metadataJson.stagedSequentialStoryboard.reviewCheckpoints[0]).toMatchObject({
      state: "approved",
      contentHash: "current-image",
      approvedHash: "current-image",
      approvedByUserId: 7,
    });
    expect(detectStagedAutoReviewShotPeople).not.toHaveBeenCalled();
  });

  it("pauses a failed image batch on state drift instead of reusing its worker", async () => {
    vi.clearAllMocks();
    const { auth, db, row } = imageResultRun("running");
    const metadata = row.metadataJson;
    Object.assign(metadata.stagedSequentialStoryboard.shots[0], {
      imageArtifactHash: null,
      imageArtifactUrl: null,
      state: "image_prompt_awaiting",
    });
    Object.assign(metadata.stagedPipeline.autoContinuation, {
      stage: "images",
      workerJobIds: { images: "failed-image" },
    });
    const lookup = vi.spyOn(workerService, "findMarketplaceAutoReviewWorkerJobByIdempotencyKey")
      .mockResolvedValueOnce({ id: "failed-image", status: "failed", errorMessage: "staged_state_drift" });

    try {
      await reconcileStagedAutoReviewAutomation({ ...auth, db });
      expect(lookup).toHaveBeenCalledWith(db, auth.tenantId, expect.stringContaining(":images:missing-1:"));
    } finally {
      lookup.mockRestore();
    }
    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "paused_error",
      errorCode: "automatic_state_changed",
    });
    expect(startStagedAutoReviewBulkGeneration).not.toHaveBeenCalled();
  });

  it("automatically dispatches the next shot without waiting for wardrobe approval", async () => {
    vi.clearAllMocks();
    const { auth, db, row } = imageResultRun("running");
    const metadata = row.metadataJson;
    const previousShot = metadata.stagedSequentialStoryboard.shots[0];
    const nextShot = {
      ...previousShot,
      shotId: 2,
      revision: 3,
      state: "image_prompt_awaiting",
      castInShot: ["lead"],
      imagePrompt: "A complete image prompt for the next storyboard shot.",
      imagePromptHash: "next-prompt-hash",
      imageArtifactHash: null,
      imageArtifactUrl: null,
    };
    metadata.stagedSequentialStoryboard.shots.push(nextShot);
    metadata.stagedSequentialStoryboard.reviewCheckpoints.push(
      buildStagedCheckpoint({
        checkpointId: "image-prompt-2",
        kind: "image_prompt",
        shotId: 2,
        revision: 3,
        contentHash: "next-prompt-hash",
        model: "image-model",
        provider: "image-provider",
        estimatedCredits: 20,
        referenceManifestHash: "current-references",
        autoApprove: { userId: 7 },
      })
    );
    metadata.stagedPipeline.plan.cast[0].storyWardrobeContinuity = true;
    metadata.stagedPipeline.plan.shots = [
      { shotId: 1, castInShot: ["lead"] },
      { shotId: 2, castInShot: ["lead"] },
    ];
    Object.assign(metadata.stagedPipeline.autoContinuation, {
      status: "running",
      stage: "images",
      workerJobIds: {
        images: null,
        imageResultRecoveryAttempts: 0,
      },
    });
    vi.mocked(startStagedAutoReviewBulkGeneration).mockResolvedValueOnce({
      workerJobId: "next-image-bulk-job",
    } as Awaited<ReturnType<typeof startStagedAutoReviewBulkGeneration>>);

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    expect(startStagedAutoReviewBulkGeneration).toHaveBeenCalledWith(
      expect.objectContaining({
        targets: [expect.objectContaining({ shotId: 2, stage: "image" })],
      })
    );
    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "running",
      stage: "images",
      workerJobIds: {
        images: "next-image-bulk-job",
        imageResultRecoveryAttempts: 0,
      },
    });
    expect(row.metadataJson.stagedPipeline.autoContinuation.waitingFor).toBeUndefined();
  });

  it("queues the next eligible shot when the wardrobe reference is generated, without approval", async () => {
    vi.clearAllMocks();
    const { auth, db, row } = imageResultRun("running");
    const metadata = row.metadataJson;
    const previousShot = metadata.stagedSequentialStoryboard.shots[0];
    previousShot.imageArtifactUrl = "https://example.com/shot.png";
    metadata.stagedSequentialStoryboard.shots.push({
      ...previousShot,
      shotId: 2,
      revision: 3,
      state: "image_prompt_awaiting",
      castInShot: ["lead"],
      imagePrompt: "A complete image prompt for the next storyboard shot.",
      imagePromptHash: "next-prompt-hash",
      imageArtifactHash: null,
      imageArtifactUrl: null,
    });
    metadata.stagedPipeline.plan.cast[0].storyWardrobeContinuity = true;
    metadata.stagedPipeline.plan.shots = [
      { shotId: 1, castInShot: ["lead"] },
      { shotId: 2, castInShot: ["lead"] },
    ];
    Object.assign(metadata.stagedPipeline.autoContinuation, {
      status: "running",
      waitingFor: "wardrobe_reference_approval",
      waitingShotIds: [2],
      waitingOnShotIds: [1],
      workerJobIds: {
        images: null,
        imageResultRecoveryAttempts: 0,
      },
    });
    vi.mocked(startStagedAutoReviewBulkGeneration).mockResolvedValueOnce({
      workerJobId: "next-image-bulk-job",
    } as Awaited<ReturnType<typeof startStagedAutoReviewBulkGeneration>>);

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    expect(startStagedAutoReviewBulkGeneration).toHaveBeenCalledWith(
      expect.objectContaining({
        targets: [expect.objectContaining({ shotId: 2, stage: "image" })],
      })
    );
    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "running",
      stage: "images",
      workerJobIds: {
        images: "next-image-bulk-job",
        imageResultRecoveryAttempts: 0,
        imageDispatchEpoch: 1,
      },
    });
    expect(row.metadataJson.stagedPipeline.autoContinuation.waitingFor).toBeUndefined();
  });

  it("moves past image review when the last wardrobe-waiting image is approved", async () => {
    vi.clearAllMocks();
    const { auth, db, row } = imageResultRun("running");
    const metadata = row.metadataJson;
    const firstShot = metadata.stagedSequentialStoryboard.shots[0];
    const secondShot = {
      ...firstShot,
      shotId: 2,
      state: "image_result_approved",
      imageArtifactHash: "second-image",
      imageArtifactUrl: "/shot-2.png",
    };
    const secondCheckpoint = buildStagedCheckpoint({
      checkpointId: "image-result-2",
      kind: "image_result",
      shotId: 2,
      revision: 2,
      contentHash: "second-image",
      model: "image-model",
      provider: "image-provider",
      estimatedCredits: 0,
      referenceManifestHash: "current-references",
    });
    for (const checkpoint of [
      metadata.stagedSequentialStoryboard.reviewCheckpoints[0],
      secondCheckpoint,
    ]) {
      Object.assign(checkpoint, {
        state: "approved",
        approvedHash: checkpoint.contentHash,
        approvedByUserId: auth.userId,
        approvedAt: "2026-11-29T03:00:00.000Z",
      });
    }
    metadata.stagedSequentialStoryboard.shots.push(secondShot);
    metadata.stagedSequentialStoryboard.reviewCheckpoints.push(
      secondCheckpoint
    );
    metadata.stagedPipeline.plan.shots = [
      { shotId: 1, castInShot: ["lead"] },
      { shotId: 2, castInShot: ["lead"] },
    ];
    metadata.stagedPipeline.autoContinuation.waitingFor =
      "wardrobe_reference_approval";
    metadata.stagedPipeline.autoContinuation.waitingShotIds = [2];
    metadata.stagedPipeline.autoContinuation.waitingOnShotIds = [1];

    // Reproduce the real optimistic-concurrency guard: clearing the wait
    // writes a newer run version, so a second write based on the old row must
    // fail instead of silently losing the stage transition.
    let runWrites = 0;
    const guardedDb = {
      ...db,
      update(table: unknown) {
        const update = db.update(table);
        if (table !== marketplaceAutoReviewRuns) return update;
        runWrites += 1;
        if (runWrites === 1) return update;
        return {
          set: () => ({ where: () => ({ returning: async () => [] }) }),
        };
      },
    };

    await reconcileStagedAutoReviewAutomation({ ...auth, db: guardedDb });

    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "running",
      stage: "video_prompts",
    });
    expect(
      row.metadataJson.stagedPipeline.autoContinuation.waitingFor
    ).toBeUndefined();
  });

  it("leaves a wardrobe wait and retries when an image provider task fails", async () => {
    vi.clearAllMocks();
    const { auth, db, row } = imageResultRun("running");
    const metadata = row.metadataJson;
    Object.assign(metadata.stagedSequentialStoryboard.reviewCheckpoints[0], {
      state: "approved",
      approvedHash: "current-image",
      approvedByUserId: 7,
      approvedAt: "2026-11-29T03:00:00.000Z",
      estimatedCredits: 20,
    });
    const previousShot = metadata.stagedSequentialStoryboard.shots[0];
    previousShot.imageArtifactUrl = "https://example.com/shot.png";
    metadata.stagedSequentialStoryboard.shots.push({
      ...previousShot,
      shotId: 2,
      revision: 3,
      state: "image_prompt_awaiting",
      castInShot: ["lead"],
      imagePrompt: "A complete image prompt for the next storyboard shot.",
      imagePromptHash: "next-prompt-hash",
      imageArtifactHash: null,
      imageArtifactUrl: null,
    });
    metadata.stagedPipeline.plan.cast[0].storyWardrobeContinuity = true;
    metadata.stagedPipeline.plan.shots = [
      { shotId: 1, castInShot: ["lead"] },
      { shotId: 2, castInShot: ["lead"] },
    ];
    metadata.stagedPipeline.tasks["image:2"] = {
      status: "failed",
      taskId: "failed-provider-task",
    };
    Object.assign(metadata.stagedPipeline.autoContinuation, {
      status: "running",
      waitingFor: "wardrobe_reference_approval",
      waitingShotIds: [2],
      waitingOnShotIds: [1],
      workerJobIds: { images: null, imageResultRecoveryAttempts: 0 },
    });
    vi.mocked(startStagedAutoReviewBulkGeneration).mockResolvedValueOnce({
      workerJobId: "replacement-image-job",
    } as Awaited<ReturnType<typeof startStagedAutoReviewBulkGeneration>>);

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    expect(startStagedAutoReviewBulkGeneration).toHaveBeenCalledWith(
      expect.objectContaining({
        targets: [expect.objectContaining({ shotId: 2, stage: "image" })],
      })
    );
    expect(row.metadataJson.stagedPipeline.autoContinuation.waitingFor).toBeUndefined();
    expect(row.metadataJson.stagedPipeline.autoContinuation.workerJobIds).toMatchObject({
      images: "replacement-image-job",
      imageResultRecoveryAttempts: 1,
    });
  });

  it.each(["running", "paused_error"] as const)(
    "starts video prompts immediately and skips separate speaker matching when prompt generation binds speakers for a %s continuation",
    async status => {
      vi.clearAllMocks();
      const { auth, db, row } = imageResultRun(status);
      row.metadataJson.generateVideo = true;
      Object.assign(
        row.metadataJson.stagedSequentialStoryboard.reviewCheckpoints[0],
        {
          state: "approved",
          approvedHash: "current-image",
          approvedByUserId: 7,
          approvedAt: "2026-11-29T03:00:00.000Z",
        }
      );
      const tick = () => reconcileStagedAutoReviewAutomation({ ...auth, db });
      const storyboard = () => row.metadataJson.stagedSequentialStoryboard;
      const continuation = () => row.metadataJson.stagedPipeline.autoContinuation;
      vi.mocked(generateStagedAutoReviewShotPrompt).mockResolvedValueOnce({
        workerJobId: "prompt-job",
      } as Awaited<ReturnType<typeof generateStagedAutoReviewShotPrompt>>);

      await tick();
      expect(continuation()).toMatchObject({ status: "running", stage: "video_prompts" });
      expect(continuation()?.errorCode).toBeUndefined();
      expect(storyboard().shots[0]).toMatchObject({
        state: "image_result_approved",
        imageArtifactHash: "current-image",
        imageArtifactUrl: "/shot.png",
      });
      expect(storyboard().reviewCheckpoints[0]).toMatchObject({
        state: "approved",
        approvedHash: "current-image",
        approvedByUserId: 7,
      });

      await tick();
      expect(detectStagedAutoReviewShotPeople).not.toHaveBeenCalled();
      expect(generateStagedAutoReviewShotPrompt).toHaveBeenCalledWith(
        expect.objectContaining({ shotId: 1, stage: "video" })
      );
      Object.assign(storyboard().shots[0], {
        videoPrompt: "SPEAKER VISUAL MAP FOR THIS SHOT: ธีร์: person-1",
        videoPromptHash: "video-prompt",
        speakerVisualBindings: { ธีร์: "person-1" },
        speakerVisualBindingsImageHash: "current-image",
      });
      storyboard().reviewCheckpoints.push(buildStagedCheckpoint({
        checkpointId: "video-prompt-1",
        kind: "video_prompt",
        shotId: 1,
        revision: 3,
        contentHash: "video-prompt",
        autoApprove: { userId: 7 },
      }));

      await tick();
      expect(continuation()).toMatchObject({ status: "running", stage: "video_generation" });
      expect(startStagedAutoReviewBulkGeneration).not.toHaveBeenCalled();
    }
  );

  it("runs speaker matching only after a generated video prompt has no complete map, then regenerates that shot's prompt", async () => {
    vi.clearAllMocks();
    const { auth, db, row } = imageResultRun("running");
    const storyboard = row.metadataJson.stagedSequentialStoryboard;
    const shot = storyboard.shots[0];
    Object.assign(storyboard.reviewCheckpoints[0], {
      state: "approved",
      approvedHash: "current-image",
      approvedByUserId: auth.userId,
      approvedAt: "2026-11-29T03:00:00.000Z",
    });
    row.metadataJson.stagedPipeline.autoContinuation.stage = "video_prompts";
    Object.assign(shot, {
      state: "video_prompt_awaiting",
      videoPrompt: "SPEAKER VISUAL MAP FOR THIS SHOT: PENDING USER REVIEW",
      videoPromptHash: "initial-video-prompt",
    });
    storyboard.reviewCheckpoints.push(buildStagedCheckpoint({
      checkpointId: "initial-video-prompt-1",
      kind: "video_prompt",
      shotId: 1,
      revision: 3,
      contentHash: "initial-video-prompt",
      autoApprove: { userId: auth.userId },
    }));
    vi.mocked(detectStagedAutoReviewShotPeople).mockResolvedValueOnce({
      workerJobId: "speaker-match-job",
    } as Awaited<ReturnType<typeof detectStagedAutoReviewShotPeople>>);
    vi.mocked(generateStagedAutoReviewShotPrompt).mockResolvedValueOnce({
      workerJobId: "refreshed-video-prompt-job",
    } as Awaited<ReturnType<typeof generateStagedAutoReviewShotPrompt>>);

    await reconcileStagedAutoReviewAutomation({ ...auth, db });
    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "running",
      stage: "speaker_matching",
    });
    await reconcileStagedAutoReviewAutomation({ ...auth, db });
    expect(detectStagedAutoReviewShotPeople).toHaveBeenCalledWith(
      expect.objectContaining({ shotId: 1, expectedImageArtifactHash: "current-image" })
    );

    Object.assign(shot, {
      speakerVisualBindings: { ธีร์: "person-1" },
      speakerVisualBindingsImageHash: "current-image",
      videoPrompt: null,
      videoPromptHash: null,
    });
    storyboard.reviewCheckpoints = storyboard.reviewCheckpoints.filter(
      checkpoint => checkpoint.kind !== "video_prompt"
    );
    await reconcileStagedAutoReviewAutomation({ ...auth, db });
    expect(row.metadataJson.stagedPipeline.autoContinuation.stage).toBe("video_prompts");

    await reconcileStagedAutoReviewAutomation({ ...auth, db });
    expect(generateStagedAutoReviewShotPrompt).toHaveBeenCalledWith(
      expect.objectContaining({ shotId: 1, stage: "video" })
    );
  });

  it.each(["video_prompts", "video_generation"] as const)(
    "completes at saved video prompts when automatic clip generation is off at %s",
    async stage => {
      vi.clearAllMocks();
      const { auth, db, row, stageRows } = imageResultRun("running");
      row.outputMode = "full_video";
      row.metadataJson.generateVideo = false;
      row.metadataJson.stagedPipeline.autoContinuation.stage = stage;
      const shot = row.metadataJson.stagedSequentialStoryboard.shots[0];
      shot.state = "image_result_approved";
      Object.assign(shot, {
        videoPrompt: "Camera pushes toward the product as the character smiles.",
        videoPromptHash: "video-prompt-hash",
        speakerVisualBindings: { ธีร์: "person-1" },
        speakerVisualBindingsImageHash: "current-image",
      });
      Object.assign(
        row.metadataJson.stagedSequentialStoryboard.reviewCheckpoints[0],
        {
          state: "approved",
          approvedHash: "current-image",
          approvedByUserId: auth.userId,
          approvedAt: "2026-11-29T03:00:00.000Z",
        },
      );
      row.metadataJson.stagedSequentialStoryboard.reviewCheckpoints.push(
        buildStagedCheckpoint({
          checkpointId: "video-prompt-1",
          kind: "video_prompt",
          shotId: 1,
          revision: 3,
          contentHash: "video-prompt-hash",
          model: "prompt-model",
          provider: "prompt-provider",
          estimatedCredits: 0,
          referenceManifestHash: "current-references",
          autoApprove: { userId: auth.userId },
        })
      );

      await reconcileStagedAutoReviewAutomation({ ...auth, db });

      expect(row.status).toBe("completed");
      expect(row.metadataJson).toMatchObject({
        generateVideo: false,
        videoGenerationMode: "prompts_only",
        stagedPipeline: {
          autoContinuation: {
            status: "completed",
            stage: "complete",
            safeMessage: expect.stringContaining("หยุดก่อนสร้างคลิป"),
          },
        },
      });
      expect(row.resultJson).toMatchObject({
        promptOnly: true,
        videoPromptsReadyCount: 1,
        videoClipUrls: [],
      });
      expect(stageRows.every(stage => stage.status === "skipped")).toBe(true);
      expect(startStagedAutoReviewBulkGeneration).not.toHaveBeenCalled();
    }
  );

  it("does not generate clips when the run has no explicit generateVideo choice", async () => {
    vi.clearAllMocks();
    const { auth, db, row, stageRows } = imageResultRun("running");
    row.outputMode = "full_video";
    delete row.metadataJson.generateVideo;
    row.metadataJson.stagedPipeline.autoContinuation.stage = "video_prompts";
    const shot = row.metadataJson.stagedSequentialStoryboard.shots[0];
    shot.state = "image_result_approved";
    Object.assign(shot, {
      videoPrompt: "Camera moves gently toward the product.",
      videoPromptHash: "video-prompt-hash",
      speakerVisualBindings: { ธีร์: "person-1" },
      speakerVisualBindingsImageHash: "current-image",
    });
    Object.assign(row.metadataJson.stagedSequentialStoryboard.reviewCheckpoints[0], {
      state: "approved",
      approvedHash: "current-image",
      approvedByUserId: auth.userId,
      approvedAt: "2026-11-29T03:00:00.000Z",
    });
    row.metadataJson.stagedSequentialStoryboard.reviewCheckpoints.push(
      buildStagedCheckpoint({
        checkpointId: "video-prompt-1",
        kind: "video_prompt",
        shotId: 1,
        revision: 3,
        contentHash: "video-prompt-hash",
        model: "prompt-model",
        provider: "prompt-provider",
        estimatedCredits: 0,
        referenceManifestHash: "current-references",
        autoApprove: { userId: auth.userId },
      })
    );

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    expect(row.status).toBe("completed");
    expect(row.metadataJson).toMatchObject({
      generateVideo: false,
      videoGenerationMode: "prompts_only",
      stagedPipeline: {
        autoContinuation: { status: "completed", stage: "complete" },
      },
    });
    expect(row.resultJson).toMatchObject({ promptOnly: true, videoClipUrls: [] });
    expect(stageRows.every(stage => stage.status === "skipped")).toBe(true);
    expect(startStagedAutoReviewBulkGeneration).not.toHaveBeenCalled();
  });

  it.each(["manual", "stale image", "rejected image", "revised plan"] as const)(
    "leaves the image approval unchanged for %s",
    async scenario => {
      const { auth, db, row } = imageResultRun(scenario === "manual" ? null : "paused_error");
      const storyboard = row.metadataJson.stagedSequentialStoryboard;
      const checkpoint = storyboard.reviewCheckpoints[0];
      if (scenario === "stale image") checkpoint.contentHash = "previous-image";
      if (scenario === "rejected image") checkpoint.state = "rejected";
      if (scenario === "revised plan") storyboard.planRevision = 3;
      await reconcileStagedAutoReviewAutomation({ ...auth, db });
      expect(row.metadataJson.stagedSequentialStoryboard.reviewCheckpoints[0]).toEqual(checkpoint);
      expect(row.metadataJson.stagedPipeline.autoContinuation?.status).toBe(
        scenario === "manual" ? undefined : "paused_error"
      );
    }
  );

  it("continues after a late image result arrives after the automatic retry limit", async () => {
    const { auth, db, row } = imageResultRun("paused_error");
    const continuation = row.metadataJson.stagedPipeline.autoContinuation!;
    continuation.errorCode = "image_generation_failed";
    continuation.workerJobIds = {
      images: "failed-image-generation",
      imageResultRecoveryAttempts: 2,
    };

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "running",
      stage: "video_prompts",
    });
    expect(row.metadataJson.stagedSequentialStoryboard.shots[0].state).toBe(
      "image_result_approved"
    );
    expect(startStagedAutoReviewBulkGeneration).not.toHaveBeenCalled();
  });

  it("queues another bounded image recovery after two failed recovery attempts", async () => {
    vi.clearAllMocks();
    const { auth, db, row, workerReads } = imageResultRun("paused_error");
    const continuation = row.metadataJson.stagedPipeline.autoContinuation!;
    continuation.status = "running";
    continuation.errorCode = undefined;
    continuation.workerJobIds = {
      images: "failed-image-generation",
      imageResultRecoveryAttempts: 2,
    };
    const shot = row.metadataJson.stagedSequentialStoryboard.shots[0];
    shot.imageArtifactHash = null;
    shot.imageArtifactUrl = null;
    row.metadataJson.stagedPipeline.tasks["image:1"] = {
      status: "failed",
      taskId: "failed-image-task",
    };
    workerReads.push([], [{ status: "failed" }]);
    vi.mocked(startStagedAutoReviewBulkGeneration).mockResolvedValueOnce({
      workerJobId: "image-recovery-3",
    } as Awaited<ReturnType<typeof startStagedAutoReviewBulkGeneration>>);

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    expect(startStagedAutoReviewBulkGeneration).toHaveBeenCalledWith(
      expect.objectContaining({
        targets: [expect.objectContaining({ shotId: 1, stage: "image" })],
      })
    );
    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "running",
      workerJobIds: {
        images: "image-recovery-3",
        imageResultRecoveryAttempts: 3,
      },
    });
  });

  it("still pauses after the bounded image recovery budget is exhausted", async () => {
    vi.clearAllMocks();
    const { auth, db, row, workerReads } = imageResultRun("paused_error");
    const continuation = row.metadataJson.stagedPipeline.autoContinuation!;
    continuation.status = "running";
    continuation.errorCode = undefined;
    continuation.workerJobIds = {
      images: "failed-image-generation",
      imageResultRecoveryAttempts: 4,
    };
    const shot = row.metadataJson.stagedSequentialStoryboard.shots[0];
    shot.imageArtifactHash = null;
    shot.imageArtifactUrl = null;
    row.metadataJson.stagedPipeline.tasks["image:1"] = {
      status: "failed",
      taskId: "failed-image-task",
    };
    workerReads.push([], [{ status: "failed" }]);

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    expect(startStagedAutoReviewBulkGeneration).not.toHaveBeenCalled();
    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "paused_error",
      errorCode: "image_generation_failed",
    });
  });

  it("resumes a stalled run after a user story edit that kept the existing image", async () => {
    const { auth, db, row } = imageResultRun("paused_error");
    const metadata = row.metadataJson;
    Object.assign(metadata.planReview, {
      status: "awaiting",
      planRevision: 3,
      approvedRevision: null,
    });
    Object.assign(metadata.stagedPipeline.plan, {
      planRevision: 3,
      storyPlanHash: "edited-story",
    });
    Object.assign(
      metadata.stagedSequentialStoryboard.reviewCheckpoints[0],
      {
        state: "approved",
        approvedHash: "current-image",
        approvedByUserId: 7,
        approvedAt: "2026-11-29T03:00:00.000Z",
      }
    );
    Object.assign(metadata.stagedSequentialStoryboard, {
      planRevision: 3,
      storyPlanHash: "edited-story",
      storyPlanStatus: "awaiting",
    });
    metadata.stagedSequentialStoryboard.reviewCheckpoints.push(buildStagedCheckpoint({
      checkpointId: "edited-story-checkpoint",
      kind: "story_plan",
      revision: 3,
      contentHash: "edited-story",
      model: "user-edit",
      provider: "user",
      estimatedCredits: 0,
      referenceManifestHash: "current-references",
    }));

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "running",
      stage: "video_prompts",
      planRevision: 3,
    });
    expect(row.metadataJson.planReview).toMatchObject({
      status: "approved",
      approvedRevision: 3,
    });
    expect(row.metadataJson.stagedSequentialStoryboard.reviewCheckpoints.map(item => item.state))
      .toEqual(["approved", "approved"]);
    expect(row.metadataJson.stagedSequentialStoryboard.shots[0].imageArtifactHash)
      .toBe("current-image");
  });
});

describe("automatic image prompt recovery", () => {
  it("advances from a stale paused error when the approved prompt checkpoints are already complete", async () => {
    const { auth, db, row } = imagePromptRun("paused_error");
    const shot = row.metadataJson.stagedSequentialStoryboard.shots[0];
    Object.assign(shot, {
      imagePrompt: "A complete vertical 9:16 product image prompt with @Image1 reference, camera framing and lighting. Do not add text, captions, or subtitles.",
      imagePromptHash: "approved-image-prompt",
    });
    row.metadataJson.stagedSequentialStoryboard.reviewCheckpoints.push({
      ...buildStagedCheckpoint({
        checkpointId: "approved-image-prompt-1",
        kind: "image_prompt",
        shotId: 1,
        revision: 3,
        contentHash: "approved-image-prompt",
        model: "prompt-model",
        provider: "prompt-provider",
        estimatedCredits: 0,
        referenceManifestHash: "current-references",
        autoApprove: { userId: auth.userId },
      }),
      state: "approved",
    });
    row.metadataJson.stagedPipeline.autoContinuation.workerJobIds = {
      imagePromptRecoveryAttemptsByShot: { "1": 2 },
    };

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "running",
      stage: "images",
      errorCode: undefined,
      failedAt: undefined,
    });
  });

  it("retries a failed legacy bulk prompt job as a per-shot durable worker job", async () => {
    const { auth, db, row, workerReads } = imagePromptRun("paused_error");
    row.metadataJson.stagedPipeline.autoContinuation.workerJobIds = {
      imagePrompts: "legacy-failed-bulk-job",
    };
    workerReads.push(
      [{ id: "legacy-failed-bulk-job", status: "failed", errorMessage: "MARKETPLACE_IMAGE_PROMPT_GENERATION_FAILED:shot:1" }],
      []
    );
    vi.mocked(generateStagedAutoReviewShotPrompt).mockResolvedValueOnce({
      workerJobId: "image-prompt-retry-job",
    } as Awaited<ReturnType<typeof generateStagedAutoReviewShotPrompt>>);

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    expect(generateStagedAutoReviewShotPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: auth.runId,
        shotId: 1,
        stage: "image",
        idempotencyKey: expect.stringContaining("image-prompt-retry-1-r3-1"),
      })
    );
    expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
      status: "running",
      stage: "image_prompts",
      errorCode: undefined,
      workerJobIds: {
        imagePromptsByShot: { "1": "image-prompt-retry-job" },
        imagePromptRecoveryAttemptsByShot: { "1": 1 },
      },
    });
  });
});

it.each(["missing", "failed"] as const)(
  "reconciles a %s one-time recovery for a prompt blocked by stored viewer-side labels",
  async recoveryStatus => {
    vi.clearAllMocks();
    const { auth, db, row, workerReads } = imageResultRun("paused_error");
    const metadata = row.metadataJson;
    Object.assign(metadata.stagedPipeline.autoContinuation!, {
      stage: "video_prompts",
      errorCode: "video_prompt_generation_failed",
      workerJobIds: { videoPromptsByShot: { "1": "failed-prompt" } },
    });
    Object.assign(metadata.stagedPipeline, {
      promptGeneration: {
        "person_detection:1": {
          sourceImageHash: "current-image",
          detectedPeople: [{ id: "person-1", appearance: "runner on viewer-left" }],
        },
      },
    });
    Object.assign(metadata.stagedSequentialStoryboard.shots[0], {
      speakerVisualBindings: { ธีร์: "person-1" },
      speakerVisualBindingsImageHash: "current-image",
    });
    Object.assign(metadata.stagedSequentialStoryboard.reviewCheckpoints[0], {
      state: "approved",
      approvedHash: "current-image",
    });
    workerReads.push(
      [{ id: "failed-prompt", status: "failed", errorMessage: "MARKETPLACE_VIDEO_PROMPT_SKILL_OUTPUT_INCOMPLETE:shot-1" }],
      recoveryStatus === "failed" ? [{ id: "failed-recovery", status: "failed" }] : []
    );
    vi.mocked(generateStagedAutoReviewShotPrompt).mockResolvedValueOnce({
      workerJobId: "recovered-prompt",
    } as Awaited<ReturnType<typeof generateStagedAutoReviewShotPrompt>>);

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    const continuation = row.metadataJson.stagedPipeline.autoContinuation;
    if (recoveryStatus === "failed") {
      expect(generateStagedAutoReviewShotPrompt).not.toHaveBeenCalled();
      expect(continuation?.status).toBe("paused_error");
      return;
    }
    expect(generateStagedAutoReviewShotPrompt).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ shotId: 1, stage: "video" })
    );
    expect(continuation).toMatchObject({
      status: "running",
      stage: "video_prompts",
      workerJobIds: { videoPromptsByShot: { "1": "recovered-prompt" } },
    });
  }
);

it("waits for an active bulk generation before recovering stale per-shot prompts", async () => {
  vi.clearAllMocks();
  const { auth, db, row, workerReads, projectedWorkerReads } = videoPromptStateDriftRun();
  const continuation = row.metadataJson.stagedPipeline.autoContinuation!;
  workerReads.push([
    { id: "failed-prompt", status: "failed", errorMessage: "staged_state_drift" },
  ]);
  projectedWorkerReads.push([{ id: "active-bulk-generation" }]);

  await reconcileStagedAutoReviewAutomation({ ...auth, db });

  expect(generateStagedAutoReviewShotPrompt).not.toHaveBeenCalled();
  expect(continuation.status).toBe("paused_error");
  expect(projectedWorkerReads).toHaveLength(0);
});

it("does not enqueue per-shot prompts while a bulk generation is active", async () => {
  vi.clearAllMocks();
  const { auth, db, row, projectedWorkerReads } = videoPromptStateDriftRun();
  const continuation = row.metadataJson.stagedPipeline.autoContinuation!;
  Object.assign(continuation, {
    status: "running",
    errorCode: undefined,
    failedAt: undefined,
    workerJobIds: {},
  });
  projectedWorkerReads.push([{ id: "active-bulk-generation" }]);

  await reconcileStagedAutoReviewAutomation({ ...auth, db });

  expect(generateStagedAutoReviewShotPrompt).not.toHaveBeenCalled();
  expect(projectedWorkerReads).toHaveLength(0);
  expect(continuation.status).toBe("running");
});

it("retries a stale per-shot prompt after bulk generation has settled", async () => {
  vi.clearAllMocks();
  const { auth, db, row, workerReads, projectedWorkerReads } = videoPromptStateDriftRun();
  projectedWorkerReads.push([], []);
  workerReads.push(
    [{ id: "failed-prompt", status: "failed", errorMessage: "staged_state_drift" }],
    [{ id: "failed-prompt", status: "failed", errorMessage: "staged_state_drift" }],
    [],
  );
  vi.mocked(generateStagedAutoReviewShotPrompt).mockResolvedValueOnce({
    workerJobId: "recovered-prompt",
  } as Awaited<ReturnType<typeof generateStagedAutoReviewShotPrompt>>);

  await reconcileStagedAutoReviewAutomation({ ...auth, db });
  expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
    status: "running",
    stage: "video_prompts",
    errorCode: undefined,
  });

  await reconcileStagedAutoReviewAutomation({ ...auth, db });

  expect(generateStagedAutoReviewShotPrompt).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      runId: auth.runId,
      shotId: 1,
      stage: "video",
      idempotencyKey: expect.stringContaining("video-prompt-retry-1-current-image-1"),
    })
  );
  expect(row.metadataJson.stagedPipeline.autoContinuation).toMatchObject({
    status: "running",
    stage: "video_prompts",
    workerJobIds: {
      videoPromptsByShot: { "1": "recovered-prompt" },
      videoPromptRecoveryAttemptsByShot: { "1": 1 },
    },
  });
});

it.each(["missing", "failed"] as const)(
  "reconciles a %s one-time recovery for fully unattributed approved dialogue",
  async recoveryStatus => {
    vi.clearAllMocks();
    const { auth, db, row, workerReads } = imageResultRun("paused_error");
    const metadata = row.metadataJson;
    Object.assign(metadata.stagedPipeline.autoContinuation!, {
      stage: "video_prompts",
      errorCode: "video_prompt_generation_failed",
      workerJobIds: { videoPromptsByShot: { "1": "failed-prompt" } },
    });
    metadata.stagedSequentialStoryboard.shots[0].dialogue =
      "ปิดฝาไว้ก็ช่วยให้อาหารสดใหม่ได้นานขึ้นนะ";
    Object.assign(metadata.stagedSequentialStoryboard.reviewCheckpoints[0], {
      state: "approved",
      approvedHash: "current-image",
    });
    workerReads.push(
      [{
        id: "failed-prompt",
        status: "failed",
        errorMessage: "MARKETPLACE_VIDEO_PROMPT_APPROVED_DIALOGUE_INVALID",
      }],
      recoveryStatus === "failed" ? [{ id: "failed-dialogue-recovery", status: "failed" }] : []
    );
    vi.mocked(generateStagedAutoReviewShotPrompt).mockReset().mockResolvedValueOnce({
      workerJobId: "recovered-dialogue-prompt",
    } as Awaited<ReturnType<typeof generateStagedAutoReviewShotPrompt>>);

    await reconcileStagedAutoReviewAutomation({ ...auth, db });

    const continuation = row.metadataJson.stagedPipeline.autoContinuation;
    if (recoveryStatus === "failed") {
      expect(generateStagedAutoReviewShotPrompt).not.toHaveBeenCalled();
      expect(continuation?.status).toBe("paused_error");
      return;
    }
    expect(generateStagedAutoReviewShotPrompt).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ shotId: 1, stage: "video" })
    );
    expect(continuation).toMatchObject({
      status: "running",
      stage: "video_prompts",
      workerJobIds: { videoPromptsByShot: { "1": "recovered-dialogue-prompt" } },
    });
  }
);

describe("missingApprovedVideoPromptShots", () => {
  it("returns only approved-image shots whose video prompt checkpoint is missing or stale", () => {
    const shots = [
      { shotId: 1, imageArtifactHash: "image-1", imageArtifactUrl: "/1.png" },
      { shotId: 2, imageArtifactHash: "image-2", imageArtifactUrl: "/2.png" },
      { shotId: 3, imageArtifactHash: "image-3", imageArtifactUrl: "/3.png" },
      { shotId: 4, imageArtifactHash: "", imageArtifactUrl: "" },
    ];
    const checkpoints = [
      {
        kind: "image_result",
        shotId: 1,
        state: "approved",
        contentHash: "image-1",
      },
      {
        kind: "video_prompt",
        shotId: 1,
        state: "approved",
        contentHash: "video-1",
      },
      {
        kind: "image_result",
        shotId: 2,
        state: "approved",
        contentHash: "image-2",
      },
      {
        kind: "video_prompt",
        shotId: 2,
        state: "approved",
        contentHash: "previous-video",
      },
      {
        kind: "image_result",
        shotId: 3,
        state: "approved",
        contentHash: "image-3",
      },
    ];

    expect(
      missingApprovedVideoPromptShots(
        shots.map((shot, index) => ({
          ...shot,
          ...(index === 0
            ? { videoPrompt: "ready", videoPromptHash: "video-1" }
            : {}),
          ...(index === 1
            ? { videoPrompt: "stale", videoPromptHash: "stale-video" }
            : {}),
        })),
        checkpoints
      ).map(shot => shot.shotId)
    ).toEqual([2, 3]);
  });
});

describe("nextAutomaticRecoveryAttempt", () => {
  it("allows at most two replacement jobs after the initial worker job", () => {
    expect(nextAutomaticRecoveryAttempt(0)).toBe(1);
    expect(nextAutomaticRecoveryAttempt(1)).toBe(2);
    expect(nextAutomaticRecoveryAttempt(2)).toBeNull();
    expect(nextAutomaticRecoveryAttempt(-1)).toBe(1);
  });
});

describe("canAutoResumeContinuation", () => {
  it("resumes one paused automatic-step failure but leaves other and exhausted failures paused", () => {
    expect(
      canAutoResumeContinuation({
        status: "paused_error",
        errorCode: "automatic_step_failed",
        workerJobIds: { automaticRecoveryAttempts: 0 },
      })
    ).toBe(true);
    expect(
      canAutoResumeContinuation({
        status: "paused_error",
        errorCode: "automatic_step_failed",
        workerJobIds: { automaticRecoveryAttempts: 1 },
      })
    ).toBe(false);
    expect(
      canAutoResumeContinuation({
        status: "paused_error",
        errorCode: "speaker_matching_failed",
        workerJobIds: { automaticRecoveryAttempts: 0 },
      })
    ).toBe(false);
  });
});

describe("completed continuation recovery", () => {
  it("reopens directly at video prompts when speaker matching was incomplete", () => {
    const shots = [
      {
        shotId: 1,
        dialogue: "เวลาสระผมให้เด็ก",
        imageArtifactHash: "image-1",
        imageArtifactUrl: "/1.png",
      },
    ];
    const checkpoints = [
      {
        kind: "image_result",
        shotId: 1,
        state: "approved",
        contentHash: "image-1",
      },
    ];

    expect(
      getCompletedContinuationRecoveryStage({
        shots,
        checkpoints,
        cast: [
          { castId: "lead", name: "ธีร์", role: "lead", depictsMinor: false },
          {
            castId: "child",
            name: "ภูมิ",
            role: "supporting",
            depictsMinor: true,
          },
        ],
      })
    ).toBe("video_prompts");
  });

  it("does not reopen completed work when every approved image has a valid video prompt", () => {
    expect(
      getCompletedContinuationRecoveryStage({
        shots: [
          {
            shotId: 1,
            dialogue: "ธีร์: สวัสดี",
            imageArtifactHash: "image-1",
            imageArtifactUrl: "/1.png",
            speakerVisualBindings: { ธีร์: "person-1" },
            speakerVisualBindingsImageHash: "image-1",
            videoPrompt: "move",
            videoPromptHash: "video-1",
          },
        ],
        checkpoints: [
          {
            kind: "image_result",
            shotId: 1,
            state: "approved",
            contentHash: "image-1",
          },
          {
            kind: "video_prompt",
            shotId: 1,
            state: "approved",
            contentHash: "video-1",
          },
        ],
        cast: [
          { castId: "lead", name: "ธีร์", role: "lead", depictsMinor: false },
        ],
      })
    ).toBeNull();
  });
});

describe("completed continuation plan recovery", () => {
  it("allows one rebase only after the completed run was reopened and images are approved", () => {
    expect(
      canRebaseCompletedContinuationPlan({
        completedRecoveryAttempts: 1,
        planMismatchRecoveryAttempts: 0,
        allImagesApproved: true,
      })
    ).toBe(true);
    expect(
      canRebaseCompletedContinuationPlan({
        completedRecoveryAttempts: 0,
        planMismatchRecoveryAttempts: 0,
        allImagesApproved: true,
      })
    ).toBe(false);
    expect(
      canRebaseCompletedContinuationPlan({
        completedRecoveryAttempts: 1,
        planMismatchRecoveryAttempts: 1,
        allImagesApproved: true,
      })
    ).toBe(false);
    expect(
      canRebaseCompletedContinuationPlan({
        completedRecoveryAttempts: 1,
        planMismatchRecoveryAttempts: 0,
        allImagesApproved: false,
      })
    ).toBe(false);
  });
});
