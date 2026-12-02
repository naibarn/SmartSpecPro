import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createControlPlaneJob: vi.fn(),
  listPagesForDailyAnalyticsSweep: vi.fn(),
  getTenantFeatureFlag: vi.fn(),
}));

vi.mock("../services/jobControlPlaneGateway", () => ({
  createControlPlaneJob: mocks.createControlPlaneJob,
}));
vi.mock("../services/socialAnalyticsService", () => ({
  listPagesForDailyAnalyticsSweep: mocks.listPagesForDailyAnalyticsSweep,
  SOCIAL_ANALYTICS_DAILY_SWEEP_JOB_TYPE: "social.analytics.daily_sweep",
  SOCIAL_ANALYTICS_REQUIRED_SCOPES: ["read_insights", "pages_read_engagement"],
  SOCIAL_ANALYTICS_SYNC_JOB_TYPE: "social.analytics.sync",
}));
vi.mock("../services/featureFlags", () => ({
  getTenantFeatureFlag: mocks.getTenantFeatureFlag,
}));

import { enqueueDailySocialAnalyticsSyncs } from "./socialAnalyticsJob";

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
