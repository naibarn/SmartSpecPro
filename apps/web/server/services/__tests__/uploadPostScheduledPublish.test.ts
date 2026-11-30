import { describe, expect, it, vi } from "vitest";

import { POSTGRES_NODE_JOB_TYPES } from "../../jobs/feature186JobTypes";
import { defaultJobExecutorRegistry } from "../jobExecutorRegistry";
import {
  classifyScheduledUploadPostFailure,
  enqueueDueUploadPostDispatches,
  enqueueScheduledUploadPostDispatch,
} from "../uploadPostService";
import { UploadPostClientError } from "../uploadPostClient";

describe("Upload-Post scheduled publishing control plane", () => {
  it("admits due posts through the canonical worker contract with revision-bound idempotency", async () => {
    const createJob = vi.fn(async () => ({ jobId: "worker-job-1", created: true }));
    const result = await enqueueScheduledUploadPostDispatch({
      tenantId: "tenant-1",
      userId: 44,
      uploadPostJobId: 81,
      expectedUpdatedAt: "2026-11-30T05:00:00.000Z",
      scheduledAt: "2026-11-30T05:10:00.000Z",
      now: new Date("2026-11-30T05:10:01.000Z"),
    }, { createJob: createJob as never });

    expect(result).toEqual({ jobId: "worker-job-1", created: true });
    expect(createJob).toHaveBeenCalledWith(expect.objectContaining({
      context: expect.objectContaining({
        tenantId: "tenant-1",
        actorType: "user",
        actorId: 44,
        idempotencyKey: "upload-post:scheduled-publish:81:1796014800000:1796015400000",
      }),
      definition: expect.objectContaining({
        contractVersion: "feature-186-v1",
        jobType: "social.upload_post.publish",
        scheduledAt: "2026-11-30T05:10:01.000Z",
        input: {
          uploadPostJobId: 81,
          expectedUpdatedAt: "2026-11-30T05:00:00.000Z",
          scheduledAt: "2026-11-30T05:10:00.000Z",
        },
      }),
      createOptions: expect.objectContaining({ runtimeType: "node_job_worker", admissionMode: "durable_queue" }),
    }));
  });

  it("rejects malformed row identities before creating a canonical job", async () => {
    const createJob = vi.fn();
    await expect(enqueueScheduledUploadPostDispatch({
      tenantId: "tenant-1",
      userId: 44,
      uploadPostJobId: 0,
      expectedUpdatedAt: "not-a-date",
      scheduledAt: "2026-11-30T05:10:00.000Z",
    }, { createJob: createJob as never })).rejects.toThrow("UPLOAD_POST_SCHEDULED_DISPATCH_INPUT_INVALID");
    expect(createJob).not.toHaveBeenCalled();
  });

  it("scans only a bounded set of due rows and enqueues them through the canonical dispatcher", async () => {
    const rows = [{
      id: 81,
      tenantId: "tenant-1",
      userId: 44,
      scheduledAt: new Date("2026-11-30T05:10:00.000Z"),
      updatedAt: new Date("2026-11-30T05:00:00.000Z"),
    }];
    const limit = vi.fn(async () => rows);
    const orderBy = vi.fn(() => ({ limit }));
    const where = vi.fn(() => ({ orderBy }));
    const from = vi.fn(() => ({ where }));
    const db = { select: vi.fn(() => ({ from })) };
    const enqueue = vi.fn(async () => ({ jobId: "worker-job-1" }));

    await expect(enqueueDueUploadPostDispatches({
      now: new Date("2026-11-30T05:10:01.000Z"),
      limit: 500,
      db: db as never,
      enqueue: enqueue as never,
    })).resolves.toEqual({ scanned: 1, enqueued: 1 });

    expect(limit).toHaveBeenCalledWith(100);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "tenant-1",
      userId: 44,
      uploadPostJobId: 81,
      scheduledAt: "2026-11-30T05:10:00.000Z",
    }));
  });

  it("registers the sweep and publish handlers on the canonical Node worker", () => {
    for (const jobType of ["social.upload_post.schedule_sweep", "social.upload_post.publish"]) {
      expect(POSTGRES_NODE_JOB_TYPES.has(jobType)).toBe(true);
      expect(defaultJobExecutorRegistry.resolve(jobType, "feature-186-v1")).toMatchObject({ jobType });
    }
  });

  it("retries only a compliance outage before provider dispatch and holds ambiguous provider outcomes for review", () => {
    expect(classifyScheduledUploadPostFailure({
      error: Object.assign(new Error("unavailable"), { cause: { reasonCode: "compliance_unavailable" } }),
      providerRequestStarted: false,
      attempt: 1,
    })).toBe("RETRY_COMPLIANCE");
    expect(classifyScheduledUploadPostFailure({
      error: Object.assign(new Error("unavailable"), { cause: { reasonCode: "compliance_unavailable" } }),
      providerRequestStarted: false,
      attempt: 3,
    })).toBe("COMPLIANCE_FAILED");
    expect(classifyScheduledUploadPostFailure({
      error: new UploadPostClientError("timeout", null),
      providerRequestStarted: true,
      attempt: 1,
    })).toBe("PROVIDER_REVIEW");
    expect(classifyScheduledUploadPostFailure({
      error: new UploadPostClientError("unauthorized", 401),
      providerRequestStarted: true,
      attempt: 1,
    })).toBe("PROVIDER_REJECTED");
    expect(classifyScheduledUploadPostFailure({
      error: new Error("profile missing"),
      providerRequestStarted: false,
      attempt: 1,
    })).toBe("LOCAL_FAILURE");
  });
});
