import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createControlPlaneJob: vi.fn(),
  listSocialAnalyticsAgeCheckpointCandidates: vi.fn(),
  listPagesForDailyAnalyticsSweep: vi.fn(),
  getTenantFeatureFlag: vi.fn(),
}));

vi.mock("../services/jobControlPlaneGateway", () => ({
  createControlPlaneJob: mocks.createControlPlaneJob,
}));
vi.mock("../services/socialAnalyticsService", () => ({
  listSocialAnalyticsAgeCheckpointCandidates:
    mocks.listSocialAnalyticsAgeCheckpointCandidates,
  listPagesForDailyAnalyticsSweep: mocks.listPagesForDailyAnalyticsSweep,
  SOCIAL_ANALYTICS_AGE_SWEEP_JOB_TYPE: "social.analytics.age_checkpoint_sweep",
  SOCIAL_ANALYTICS_AGE_SYNC_JOB_TYPE: "social.analytics.age_checkpoint_sync",
  SOCIAL_ANALYTICS_DAILY_SWEEP_JOB_TYPE: "social.analytics.daily_sweep",
  SOCIAL_ANALYTICS_REQUIRED_SCOPES: ["read_insights", "pages_read_engagement"],
  SOCIAL_ANALYTICS_SYNC_JOB_TYPE: "social.analytics.sync",
}));
vi.mock("../services/featureFlags", () => ({
  getTenantFeatureFlag: mocks.getTenantFeatureFlag,
}));

import {
  enqueueDailySocialAnalyticsSyncs,
  enqueueSocialAnalyticsAgeCheckpointSyncs,
} from "./socialAnalyticsJob";

describe("social analytics daily sweep", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.FEATURE_186_SYSTEM_TENANT_ID = "system-tenant";
    mocks.createControlPlaneJob.mockResolvedValue({
      jobId: "job-1",
      created: true,
      status: "queued",
    });
    mocks.getTenantFeatureFlag.mockResolvedValue(true);
    mocks.listSocialAnalyticsAgeCheckpointCandidates.mockResolvedValue({});
  });

  it("queues only active pages with Insights scopes, ANALYZE task, and tenant feature enabled", async () => {
    mocks.listPagesForDailyAnalyticsSweep.mockResolvedValue([
      {
        tenantId: "tenant-ready",
        pageId: 10,
        grantedScopes: ["read_insights", "pages_read_engagement"],
        metadata: { providerPage: { tasks: ["ANALYZE"] } },
      },
      {
        tenantId: "tenant-no-scope",
        pageId: 11,
        grantedScopes: ["pages_read_engagement"],
        metadata: { providerPage: { tasks: ["ANALYZE"] } },
      },
      {
        tenantId: "tenant-no-analyze",
        pageId: 12,
        grantedScopes: ["read_insights", "pages_read_engagement"],
        metadata: { providerPage: { tasks: ["CREATE_CONTENT"] } },
      },
      {
        tenantId: "tenant-disabled",
        pageId: 13,
        grantedScopes: ["read_insights", "pages_read_engagement"],
        metadata: { providerPage: { tasks: ["ANALYZE"] } },
      },
    ]);
    mocks.getTenantFeatureFlag.mockImplementation(
      async (_flag: string, tenantId: string) => tenantId !== "tenant-disabled"
    );

    const result = await enqueueDailySocialAnalyticsSyncs({
      systemTenantId: "system-tenant",
      requestedByUserId: null,
      now: new Date("2026-12-01T03:00:00.000Z"),
    });

    expect(result).toMatchObject({
      scanned: 4,
      enqueued: 1,
      skipped: 3,
      dateFrom: "2026-09-03",
      dateTo: "2026-12-01",
    });
    expect(mocks.createControlPlaneJob).toHaveBeenCalledTimes(1);
    expect(mocks.createControlPlaneJob).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({
          tenantId: "tenant-ready",
          actorType: "system",
        }),
        definition: expect.objectContaining({
          jobType: "social.analytics.sync",
          activeDedupeKey: "social-analytics:10:system",
          input: expect.objectContaining({
            tenantId: "tenant-ready",
            pageId: 10,
          }),
        }),
        createOptions: { admissionMode: "durable_queue" },
      })
    );
  });

  it("rejects user-triggered and wrong-tenant sweep executions", async () => {
    await expect(
      enqueueDailySocialAnalyticsSyncs({
        systemTenantId: "system-tenant",
        requestedByUserId: 7,
      })
    ).rejects.toThrow("SOCIAL_ANALYTICS_SWEEP_SYSTEM_CONTEXT_INVALID");
    await expect(
      enqueueDailySocialAnalyticsSyncs({
        systemTenantId: "other-tenant",
        requestedByUserId: null,
      })
    ).rejects.toThrow("SOCIAL_ANALYTICS_SWEEP_SYSTEM_CONTEXT_INVALID");
    expect(mocks.listPagesForDailyAnalyticsSweep).not.toHaveBeenCalled();
  });
});

describe("social analytics age checkpoint sweep", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.FEATURE_186_SYSTEM_TENANT_ID = "system-tenant";
    mocks.createControlPlaneJob.mockResolvedValue({
      jobId: "job-age",
      created: true,
      status: "queued",
    });
    mocks.getTenantFeatureFlag.mockResolvedValue(true);
  });

  it("chunks targeted captures to 100 posts and queues only eligible pages", async () => {
    mocks.listPagesForDailyAnalyticsSweep.mockResolvedValue([
      {
        tenantId: "tenant-ready",
        pageId: 21,
        grantedScopes: ["read_insights", "pages_read_engagement"],
        metadata: { providerPage: { tasks: ["ANALYZE"] } },
      },
    ]);
    mocks.listSocialAnalyticsAgeCheckpointCandidates.mockResolvedValue({
      "1h": Array.from({ length: 101 }, (_, index) => ({
        postId: `123_${index + 1}`,
        videoId: null,
        publishedAt: "2026-12-13T00:00:00.000Z",
        permalinkUrl: null,
        contentText: null,
        mediaType: "photo",
      })),
    });

    const result = await enqueueSocialAnalyticsAgeCheckpointSyncs({
      systemTenantId: "system-tenant",
      requestedByUserId: null,
      now: new Date("2026-12-13T01:15:00.000Z"),
    });

    expect(result).toEqual({
      scanned: 1,
      candidates: 101,
      enqueued: 2,
      skipped: 0,
    });
    expect(mocks.createControlPlaneJob).toHaveBeenCalledTimes(2);
    const firstInput =
      mocks.createControlPlaneJob.mock.calls[0][0].definition.input;
    const secondInput =
      mocks.createControlPlaneJob.mock.calls[1][0].definition.input;
    expect(firstInput).toMatchObject({ ageCheckpoint: "1h", pageId: 21 });
    expect((firstInput.capturePosts as unknown[]).length).toBe(100);
    expect((secondInput.capturePosts as unknown[]).length).toBe(1);
  });

  it("rejects a user-triggered or wrong-tenant sweep", async () => {
    await expect(
      enqueueSocialAnalyticsAgeCheckpointSyncs({
        systemTenantId: "system-tenant",
        requestedByUserId: 7,
      })
    ).rejects.toThrow("SOCIAL_ANALYTICS_SWEEP_SYSTEM_CONTEXT_INVALID");
    expect(mocks.listPagesForDailyAnalyticsSweep).not.toHaveBeenCalled();
  });
});
