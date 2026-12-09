import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import * as marketplaceAutoReviewService from "../../services/marketplaceAutoReviewService";
import * as marketplaceAutoReviewWorkerJob from "../../services/marketplaceAutoReviewWorkerJob";

import {
  AUTO_CONTINUATION_RECOVERY_STATUSES,
  buildStagedProviderPollAdmission,
  buildStagedRenderReconcileAdmission,
  isMarketplaceAutoReviewAdvanceOutboxJobType,
  selectMarketplaceAutoReviewRunsFairly,
  runMarketplaceAutoReviewJob,
} from "../marketplaceAutoReviewJob";

function runsWithPrefix(prefix: string, count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${index}`,
  }));
}

function createEmptySchedulerDb() {
  const chain = {
    from: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: async () => [],
  };
  return {
    select: () => chain,
  };
}

describe("marketplaceAutoReviewJob", () => {
  it("keeps continuations in the bounded scan when provider queues are full", () => {
    const selected = selectMarketplaceAutoReviewRunsFairly({
      automaticStagedRuns: runsWithPrefix("continuation", 50),
      stagedProviderPollRuns: runsWithPrefix("provider", 25),
      stagedFinalRenderRuns: runsWithPrefix("render", 25),
      otherActiveRuns: runsWithPrefix("other", 50),
      runLimit: 50,
    });

    expect(selected).toHaveLength(50);
    expect(new Set(selected.map(run => run.id)).size).toBe(50);
    expect(selected.some(run => run.id.startsWith("continuation-"))).toBe(true);
    expect(selected.some(run => run.id.startsWith("provider-"))).toBe(true);
    expect(selected.some(run => run.id.startsWith("render-"))).toBe(true);
    expect(selected.some(run => run.id.startsWith("other-"))).toBe(true);
  });

  it("deduplicates runs that are eligible in more than one scheduler lane", () => {
    const selected = selectMarketplaceAutoReviewRunsFairly({
      automaticStagedRuns: [{ id: "shared" }, { id: "continuation" }],
      stagedProviderPollRuns: [{ id: "shared" }, { id: "provider" }],
      stagedFinalRenderRuns: [{ id: "render" }],
      otherActiveRuns: [{ id: "other" }],
      runLimit: 5,
    });

    expect(selected.map(run => run.id)).toEqual([
      "shared",
      "provider",
      "render",
      "other",
      "continuation",
    ]);
  });

  it("keeps paused automatic continuations in the scheduler recovery scan", () => {
    expect(AUTO_CONTINUATION_RECOVERY_STATUSES).toContain("running");
    expect(AUTO_CONTINUATION_RECOVERY_STATUSES).toContain("paused_error");
    expect(AUTO_CONTINUATION_RECOVERY_STATUSES).toContain("completed");
  });

  it("keeps staged provider poll admissions identical inside one poll bucket", () => {
    const input = {
      runId: "mar_staged_provider_run",
      pollTargets: [
        {
          shotId: 8,
          stage: "video" as const,
          taskId: "video-task-shot-8",
          submittedAt: Date.parse("2026-11-10T06:22:02.589Z"),
        },
      ],
    };
    const first = buildStagedProviderPollAdmission({
      ...input,
      now: new Date("2026-11-12T12:16:34.000Z"),
    });
    const laterInBucket = buildStagedProviderPollAdmission({
      ...input,
      now: new Date("2026-11-12T12:18:34.000Z"),
    });

    expect(laterInBucket).toEqual(first);
    expect(first).not.toHaveProperty("scheduledAt");
    expect(first.idempotencyKey).toContain(":provider-poll:v2:");
  });

  it("uses a new idempotency key after the next staged provider poll bucket", () => {
    const input = {
      runId: "mar_staged_provider_run",
      pollTargets: [
        {
          shotId: 8,
          stage: "video" as const,
          taskId: "video-task-shot-8",
          submittedAt: Date.parse("2026-11-10T06:22:02.589Z"),
        },
      ],
    };
    const first = buildStagedProviderPollAdmission({
      ...input,
      now: new Date("2026-11-12T12:16:34.000Z"),
    });
    const nextBucket = buildStagedProviderPollAdmission({
      ...input,
      now: new Date("2026-11-12T12:31:34.000Z"),
    });

    expect(nextBucket.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(nextBucket.operation.operationId).not.toBe(
      first.operation.operationId
    );
  });

  it("admits final render reconciliation without shot targets", () => {
    const first = buildStagedRenderReconcileAdmission({
      runId: "mar_staged_render_run",
      renderJobId: "render-worker-1",
      now: new Date("2026-11-25T12:00:00.000Z"),
    });
    const laterInBucket = buildStagedRenderReconcileAdmission({
      runId: "mar_staged_render_run",
      renderJobId: "render-worker-1",
      now: new Date("2026-11-25T12:00:30.000Z"),
    });
    const nextBucket = buildStagedRenderReconcileAdmission({
      runId: "mar_staged_render_run",
      renderJobId: "render-worker-1",
      now: new Date("2026-11-25T12:01:00.000Z"),
    });

    expect(first).toEqual(laterInBucket);
    expect(first.operation).toEqual(expect.objectContaining({
      operation: "advance_run",
      runId: "mar_staged_render_run",
      reconcileOnly: true,
    }));
    expect(first.operation).not.toHaveProperty("targetShotIds");
    expect(nextBucket.idempotencyKey).not.toBe(first.idempotencyKey);
  });

  it("keeps a new media task on the fast poll cadence beside an old task", () => {
    const admission = buildStagedProviderPollAdmission({
      runId: "mar_staged_provider_run",
      pollTargets: [
        {
          shotId: 8,
          stage: "video",
          taskId: "old-video-task",
          submittedAt: Date.parse("2026-11-10T06:22:02.589Z"),
        },
        {
          shotId: 7,
          stage: "image",
          taskId: "new-image-task",
          submittedAt: Date.parse("2026-11-12T12:07:08.150Z"),
        },
      ],
      now: new Date("2026-11-12T12:08:34.000Z"),
    });

    expect(admission.operation.operationId).toContain(":60000:");
    expect(admission.operation.targetShotIds).toEqual([7, 8]);
  });

  it("only claims auto-review advance outbox jobs", () => {
    expect(isMarketplaceAutoReviewAdvanceOutboxJobType("advance_run")).toBe(
      true
    );
    expect(isMarketplaceAutoReviewAdvanceOutboxJobType("initialize_run")).toBe(
      true
    );
    expect(
      isMarketplaceAutoReviewAdvanceOutboxJobType(
        "provider_reconciliation_recovery"
      )
    ).toBe(true);
    expect(
      isMarketplaceAutoReviewAdvanceOutboxJobType("hyperframes_render")
    ).toBe(false);
    expect(
      isMarketplaceAutoReviewAdvanceOutboxJobType("hyperframes_finalize")
    ).toBe(false);
  });

  it("claims and dispatches background sequential image-edit reconciliation jobs", () => {
    const source = readFileSync(
      new URL("../marketplaceAutoReviewJob.ts", import.meta.url),
      "utf8"
    );
    expect(source).toContain(
      'MARKETPLACE_AUTO_REVIEW_SEQUENTIAL_IMAGE_EDIT_RECONCILIATION_JOB_TYPE'
    );
    expect(source).toContain(
      "reconcileMarketplaceAutoReviewSequentialShotImageEdit("
    );
  });

  it("does not enqueue generic advance jobs for user-driven staged checkpoints", async () => {
    const queueAdvance = vi.spyOn(
      marketplaceAutoReviewService,
      "queueMarketplaceAutoReviewAdvance"
    );
    let limitCall = 0;
    const stagedRun = {
      id: "mar_staged_run",
      userId: 1,
      tenantId: "tenant-1",
      status: "running",
      updatedAt: new Date("2026-11-11T00:00:00.000Z"),
      metadataJson: {
        planningArchitecture: "staged_two_skill_v2",
        planReview: { status: "awaiting" },
        initializationControl: { status: "completed" },
      },
    };
    const chain = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: async () => {
        limitCall += 1;
        return limitCall === 1 ? [] : limitCall === 2 ? [stagedRun] : [];
      },
    };

    try {
      await runMarketplaceAutoReviewJob({
        db: { select: () => chain },
        runHyperframesWorker: async () => ({
          processed: 0,
          disabled: false,
          runtimeDeferred: false,
        }),
      });
      expect(queueAdvance).not.toHaveBeenCalled();
    } finally {
      queueAdvance.mockRestore();
    }
  });

  it("queues a targeted worker reconciliation for staged media tasks without artifacts", async () => {
    const enqueueWorkerJob = vi.spyOn(
      marketplaceAutoReviewWorkerJob,
      "enqueueMarketplaceAutoReviewWorkerJob"
    );
    let limitCall = 0;
    const stagedRun = {
      id: "mar_staged_provider_run",
      userId: 1,
      tenantId: "tenant-1",
      status: "waiting_provider",
      updatedAt: new Date("2026-11-11T00:00:00.000Z"),
      currentStage: "image_generation",
      stageIndex: 5,
      metadataJson: {
        planningArchitecture: "staged_two_skill_v2",
        planReview: { status: "awaiting" },
        initializationControl: { status: "completed" },
        stagedSequentialStoryboard: {
          shots: [
            {
              shotId: 4,
              imageArtifactHash: null,
              imageArtifactUrl: null,
            },
          ],
        },
        stagedPipeline: {
          tasks: {
            "image:4": {
              taskId: "media-task-shot-4",
              status: "submitted",
            },
          },
        },
      },
    };
    const chain = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: async () => {
        limitCall += 1;
        return limitCall === 1 ? [] : limitCall === 2 ? [stagedRun] : [];
      },
    };

    try {
      await runMarketplaceAutoReviewJob({
        db: { select: () => chain },
        runHyperframesWorker: async () => ({
          processed: 0,
          disabled: false,
          runtimeDeferred: false,
        }),
      });

      expect(enqueueWorkerJob).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: "tenant-1",
          userId: 1,
          runId: stagedRun.id,
          operation: expect.objectContaining({
            operation: "advance_run",
            runId: stagedRun.id,
            targetShotIds: [4],
            reconcileOnly: true,
            operationId: expect.stringMatching(/^staged_provider_poll:/),
          }),
          idempotencyKey: expect.stringContaining(":provider-poll:v2:"),
          priority: expect.any(Number),
        })
      );
      expect(enqueueWorkerJob).toHaveBeenCalledWith(
        expect.not.objectContaining({ scheduledAt: expect.anything() })
      );
    } finally {
      enqueueWorkerJob.mockRestore();
    }
  });

  it("queues final Remotion render reconciliation with no shot targets", async () => {
    const enqueueWorkerJob = vi.spyOn(
      marketplaceAutoReviewWorkerJob,
      "enqueueMarketplaceAutoReviewWorkerJob"
    );
    let limitCall = 0;
    const stagedRun = {
      id: "mar_staged_render_run",
      userId: 1,
      tenantId: "tenant-1",
      status: "waiting_provider",
      currentStage: "render",
      resultLibraryItemId: null,
      updatedAt: new Date("2026-11-25T12:00:00.000Z"),
      metadataJson: {
        planningArchitecture: "staged_two_skill_v2",
        initializationControl: { status: "completed" },
        renderEngine: "remotion_queue",
        renderJobId: "render-worker-1",
        stagedRenderManifestHash: "manifest-hash",
        stagedPipeline: { tasks: {} },
      },
    };
    const chain = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: async () => {
        limitCall += 1;
        return limitCall === 5 ? [stagedRun] : [];
      },
    };

    try {
      await runMarketplaceAutoReviewJob({
        db: {
          select: () => chain,
          update: () => ({ set: () => ({ where: async () => undefined }) }),
        },
        runHyperframesWorker: async () => ({
          processed: 0,
          disabled: false,
          runtimeDeferred: false,
        }),
      });

      expect(enqueueWorkerJob).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: "tenant-1",
          userId: 1,
          runId: stagedRun.id,
          operation: expect.objectContaining({
            operation: "advance_run",
            runId: stagedRun.id,
            reconcileOnly: true,
          }),
          idempotencyKey: expect.stringContaining(":render-reconcile:v1:"),
        })
      );
      const admission = enqueueWorkerJob.mock.calls[0]?.[0];
      expect(admission?.operation).not.toHaveProperty("targetShotIds");
    } finally {
      enqueueWorkerJob.mockRestore();
    }
  });

  it("bridges final Remotion render reconciliation during worker queue-only ticks", async () => {
    const enqueueWorkerJob = vi.spyOn(
      marketplaceAutoReviewWorkerJob,
      "enqueueMarketplaceAutoReviewWorkerJob"
    );
    let limitCall = 0;
    const stagedRun = {
      id: "mar_staged_render_bridge_run",
      userId: 1,
      tenantId: "tenant-1",
      status: "waiting_provider",
      currentStage: "render",
      resultLibraryItemId: null,
      updatedAt: new Date("2026-11-25T12:00:00.000Z"),
      metadataJson: {
        planningArchitecture: "staged_two_skill_v2",
        initializationControl: { status: "completed" },
        renderEngine: "remotion_queue",
        renderJobId: "render-worker-bridge-1",
        stagedPipeline: { tasks: {} },
      },
    };
    const chain = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: async () => {
        limitCall += 1;
        return limitCall === 5 ? [stagedRun] : [];
      },
    };

    try {
      await runMarketplaceAutoReviewJob({
        db: {
          select: () => chain,
          update: () => ({ set: () => ({ where: async () => undefined }) }),
        },
        queueBridgeOnly: true,
      });

      expect(enqueueWorkerJob).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: "tenant-1",
          userId: 1,
          runId: stagedRun.id,
          operation: expect.objectContaining({
            operation: "advance_run",
            runId: stagedRun.id,
            reconcileOnly: true,
          }),
          idempotencyKey: expect.stringContaining(":render-reconcile:v1:"),
        })
      );
      const admission = enqueueWorkerJob.mock.calls[0]?.[0];
      expect(admission?.operation).not.toHaveProperty("targetShotIds");
    } finally {
      enqueueWorkerJob.mockRestore();
    }
  });

  it("dispatches durable initialization with an atomic claim, heartbeat, and exhausted-run failure", () => {
    const source = readFileSync(
      new URL("../marketplaceAutoReviewJob.ts", import.meta.url),
      "utf8"
    );
    expect(source).toMatch(/\.where\(\s*and\(/);
    expect(source).toContain(".returning()");
    expect(source).toContain('job.jobType === "initialize_run"');
    expect(source).toContain("initializeMarketplaceAutoReviewRun(");
    expect(source).toContain("heartbeatTimer = setInterval(");
    expect(source).toContain("failMarketplaceAutoReviewInitialization(");
    expect(source).toContain(
      "eq(marketplaceAutoReviewOutboxJobs.lockedBy, workerLockId)"
    );
  });

  it("runs the HyperFrames worker as part of the in-process scheduler tick", async () => {
    const calls: unknown[] = [];
    const result = await runMarketplaceAutoReviewJob({
      db: createEmptySchedulerDb(),
      runHyperframesWorker: async options => {
        calls.push(options);
        return {
          processed: 2,
          disabled: false,
          runtimeDeferred: false,
        };
      },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ limit: 25 });
    expect(result).toMatchObject({
      scannedRuns: 0,
      processedOutboxJobs: 0,
      processedHyperframesJobs: 2,
      hyperframesRuntimeDeferred: false,
      hyperframesWorkerDisabled: false,
    });
  });
});
