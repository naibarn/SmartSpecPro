import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createControlPlaneJob: vi.fn(),
  getTenantFeatureFlag: vi.fn(),
  resolveTenantIdVarchar: vi.fn(),
  listSocialAnalyticsPages: vi.fn(),
  recordSocialViolationFeedback: vi.fn(),
}));

vi.mock("../../services/jobControlPlaneGateway", () => ({
  createControlPlaneJob: mocks.createControlPlaneJob,
}));
vi.mock("../../services/featureFlags", () => ({
  getTenantFeatureFlag: mocks.getTenantFeatureFlag,
}));
vi.mock("../../services/tenantContext", () => ({
  resolveTenantIdVarchar: mocks.resolveTenantIdVarchar,
}));
vi.mock("../../services/socialAnalyticsService", () => ({
  defaultSocialAnalyticsDateRange: () => ({
    dateFrom: "2026-11-26",
    dateTo: "2026-12-02",
  }),
  getSocialAnalyticsDashboard: vi.fn(),
  getSocialAnalyticsSyncStatus: vi.fn(),
  listSocialAnalyticsPages: mocks.listSocialAnalyticsPages,
  recordSocialViolationFeedback: mocks.recordSocialViolationFeedback,
  SOCIAL_ANALYTICS_SYNC_JOB_TYPE: "social.analytics.sync",
}));

import { socialAnalyticsRouter } from "../socialAnalytics";

function createCaller() {
  return socialAnalyticsRouter.createCaller({
    user: {
      id: 42,
      openId: "user-open-id",
      email: "user@example.com",
      name: "Meta User",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
      currentTenantId: "tenant-1",
    },
    tenantId: "tenant-1",
    userToken: null,
    privateVaultToken: null,
    publicUrl: "https://example.com",
    req: { ip: "127.0.0.1", headers: {}, protocol: "https" } as any,
    res: {} as any,
  });
}

describe("socialAnalyticsRouter requestSync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getTenantFeatureFlag.mockResolvedValue(true);
    mocks.resolveTenantIdVarchar.mockReturnValue("tenant-1");
    mocks.listSocialAnalyticsPages.mockResolvedValue([
      { id: 10, canAnalyze: true, missingScopes: [] },
    ]);
    mocks.createControlPlaneJob.mockResolvedValue({
      jobId: "job-1",
      status: "queued",
    });
  });

  it("accepts a manual sync into the durable queue while worker capacity is busy", async () => {
    const caller = createCaller();

    await caller.requestSync({ pageId: 10 });

    expect(mocks.createControlPlaneJob).toHaveBeenCalledWith(
      expect.objectContaining({
        definition: expect.objectContaining({
          jobType: "social.analytics.sync",
          activeDedupeKey: "social-analytics:10:user:42",
        }),
        createOptions: { admissionMode: "durable_queue" },
      })
    );
  });

  it("records user evidence against only the current tenant's publishing receipt", async () => {
    mocks.recordSocialViolationFeedback.mockResolvedValue({
      socialPostId: 44,
      runId: "run-44",
      verificationStatus: "unverified",
    });

    await expect(
      createCaller().recordViolationFeedback({
        pageId: 10,
        socialPostId: 44,
        source: "user_evidence",
        category: "misleading_claim",
        evidenceRef: "https://example.com/evidence/44",
      })
    ).resolves.toMatchObject({ verificationStatus: "unverified" });

    expect(mocks.recordSocialViolationFeedback).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      pageId: 10,
      socialPostId: 44,
      source: "user_evidence",
      category: "misleading_claim",
      evidenceRef: "https://example.com/evidence/44",
    });
  });

  it("does not let a user-submitted report claim platform verification", async () => {
    await expect(
      createCaller().recordViolationFeedback({
        pageId: 10,
        socialPostId: 44,
        source: "platform",
        category: "policy",
      } as any)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.recordSocialViolationFeedback).not.toHaveBeenCalled();
  });
});
