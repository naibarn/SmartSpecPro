import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetTenantFeatureFlag,
  mockResolveTenantIdVarchar,
  mockListPublishingPages,
  mockListPublishingHistoryPages,
  mockGetPublishingHistorySummary,
  mockCreatePublishingDraft,
  mockPublishPublishingPostNow,
  mockSchedulePublishingPost,
  mockListPublishingPosts,
  mockListPublishingCalendarPosts,
  mockCancelScheduledPublishingPost,
} = vi.hoisted(() => {
  process.env.SMARTSPEC_WEB_GATEWAY_TOKEN = "test-internal-token";
  return {
    mockGetTenantFeatureFlag: vi.fn(),
    mockResolveTenantIdVarchar: vi.fn(() => "tenant-1"),
    mockListPublishingPages: vi.fn(),
    mockListPublishingHistoryPages: vi.fn(),
    mockGetPublishingHistorySummary: vi.fn(),
    mockCreatePublishingDraft: vi.fn(),
    mockPublishPublishingPostNow: vi.fn(),
    mockSchedulePublishingPost: vi.fn(),
    mockListPublishingPosts: vi.fn(),
    mockListPublishingCalendarPosts: vi.fn(),
    mockCancelScheduledPublishingPost: vi.fn(),
  };
});

vi.mock("../../services/featureFlags", () => ({
  getTenantFeatureFlag: mockGetTenantFeatureFlag,
}));

vi.mock("../../services/tenantContext", () => ({
  resolveTenantIdVarchar: mockResolveTenantIdVarchar,
}));

vi.mock("../../services/socialPublishingService", () => ({
  listPublishingPages: mockListPublishingPages,
  listPublishingHistoryPages: mockListPublishingHistoryPages,
  getPublishingHistorySummary: mockGetPublishingHistorySummary,
  createPublishingDraft: mockCreatePublishingDraft,
  publishPublishingPostNow: mockPublishPublishingPostNow,
  schedulePublishingPost: mockSchedulePublishingPost,
  listPublishingPosts: mockListPublishingPosts,
  listPublishingCalendarPosts: mockListPublishingCalendarPosts,
  cancelScheduledPublishingPost: mockCancelScheduledPublishingPost,
}));

import { socialPublishingRouter } from "../socialPublishing";

function createCaller(user: any = {
  id: 42,
  openId: "user-open-id",
  email: "user@example.com",
  name: "Meta User",
  role: "user",
  createdAt: new Date(),
  updatedAt: new Date(),
  lastSignedIn: new Date(),
  currentTenantId: "tenant-1",
}) {
  return socialPublishingRouter.createCaller({
    user,
    tenantId: "tenant-1",
    userToken: null,
    privateVaultToken: null,
    publicUrl: "https://example.com",
    req: {
      ip: "127.0.0.1",
      headers: {},
      protocol: "https",
    } as any,
    res: {} as any,
  });
}

describe("socialPublishingRouter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetTenantFeatureFlag.mockResolvedValue(true);
    mockResolveTenantIdVarchar.mockReturnValue("tenant-1");
    mockListPublishingPages.mockResolvedValue([]);
    mockListPublishingHistoryPages.mockResolvedValue([]);
    mockGetPublishingHistorySummary.mockResolvedValue({ historyTotalCount: 0, statusCounts: {}, allTime: {}, allTimeByPage: [], period: {}, daily: [] });
    mockCreatePublishingDraft.mockResolvedValue({ id: 44, status: "draft" });
    mockPublishPublishingPostNow.mockResolvedValue({ id: 44, status: "published" });
    mockSchedulePublishingPost.mockResolvedValue({ id: 44, status: "scheduled" });
    mockListPublishingPosts.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    mockListPublishingCalendarPosts.mockResolvedValue([]);
    mockCancelScheduledPublishingPost.mockResolvedValue({ id: 44, status: "draft" });
  });

  it("lists publishing pages for the tenant", async () => {
    const caller = createCaller();
    await caller.listPages();

    expect(mockListPublishingPages).toHaveBeenCalledWith("tenant-1", 42);
  });

  it("loads publishing history for the connected user", async () => {
    const caller = createCaller();
    await caller.listHistoryPages();
    await caller.historySummary({ dateFrom: "2026-11-01", dateTo: "2026-11-30", timezone: "Asia/Bangkok" });
    await caller.listPosts({ limit: 10 });

    expect(mockListPublishingHistoryPages).toHaveBeenCalledWith("tenant-1", 42);
    expect(mockGetPublishingHistorySummary).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      pageId: undefined,
      dateFrom: "2026-11-01",
      dateTo: "2026-11-30",
      timezone: "Asia/Bangkok",
    });
    expect(mockListPublishingPosts).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      pageId: undefined,
      status: undefined,
      cursor: undefined,
      limit: 10,
    });
  });

  it("creates drafts with tenant-scoped identity", async () => {
    const caller = createCaller();
    await caller.createDraft({
      pageId: 7,
      contentText: "Hello world",
      contentLink: "https://example.com",
    });

    expect(mockCreatePublishingDraft).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      pageId: 7,
      targetPlatform: "facebook",
      contentText: "Hello world",
      contentLink: "https://example.com",
      mediaRefs: null,
      complianceProductRef: null,
    });
  });

  it("publishes an existing draft now", async () => {
    const caller = createCaller();
    await caller.publishNow({ postId: 44 });

    expect(mockPublishPublishingPostNow).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      postId: 44,
    });
  });

  it("schedules a post", async () => {
    const caller = createCaller();
    await caller.schedulePost({
      postId: 44,
      scheduledAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    });

    expect(mockSchedulePublishingPost).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      postId: 44,
      scheduledAt: expect.any(String),
    });
  });

  it("lists posts with filters", async () => {
    const caller = createCaller();
    await caller.listPosts({
      pageId: 7,
      status: "published",
      limit: 10,
    });

    expect(mockListPublishingPosts).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      pageId: 7,
      status: "published",
      cursor: undefined,
      limit: 10,
    });
  });

  it("lists scheduled calendar posts with tenant, user, page, and date scope", async () => {
    const caller = createCaller();
    const from = "2026-12-14T00:00:00.000Z";
    const to = "2026-12-21T00:00:00.000Z";
    await caller.listCalendarPosts({ pageId: 7, from, to });

    expect(mockListPublishingCalendarPosts).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      pageId: 7,
      from: new Date(from),
      to: new Date(to),
    });
  });

  it("accepts Auto Review lifecycle statuses in history filters", async () => {
    const caller = createCaller();
    await caller.listPosts({ status: "reconciling", limit: 10 });

    expect(mockListPublishingPosts).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      pageId: undefined,
      status: "reconciling",
      cursor: undefined,
      limit: 10,
    });
  });

  it("cancels a scheduled post", async () => {
    const caller = createCaller();
    await caller.cancelScheduledPost({ postId: 44 });

    expect(mockCancelScheduledPublishingPost).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      postId: 44,
    });
  });

  it("rejects callers when the feature flag is disabled", async () => {
    mockGetTenantFeatureFlag.mockResolvedValue(false);
    const caller = createCaller();

    await expect(caller.listPages()).rejects.toThrow("Meta Channels are disabled for this tenant");
    await expect(caller.createDraft({ pageId: 7, contentText: "Hello" })).rejects.toThrow("Meta Channels are disabled for this tenant");
  });
});
