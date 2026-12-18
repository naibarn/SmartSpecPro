import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => {
  return {
    mockGetDb: vi.fn(),
    mockVerifyPageAccess: vi.fn(),
    mockDecrypt: vi.fn(),
    mockAuditLog: vi.fn(),
  };
});

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

vi.mock("../../db", () => ({
  getDb: mocks.mockGetDb,
}));

vi.mock("../socialAccessService", () => ({
  verifyPageAccess: mocks.mockVerifyPageAccess,
}));

vi.mock("../crypto", () => ({
  decrypt: mocks.mockDecrypt,
}));

vi.mock("../auditLogger", () => ({
  auditLogger: {
    log: mocks.mockAuditLog,
  },
}));

import {
  cancelScheduledPublishingPost,
  createPublishingDraft,
  listPublishingPages,
  listPublishingPosts,
  listPublishingCalendarPosts,
  listPublishingCalendarPages,
  publishPublishingPostNow,
  getPublishingHistorySummary,
  resolveSocialPublishingPostStatus,
  listPublishingHistoryPages,
  schedulePublishingPost,
} from "../socialPublishingService";

function createSelectChain(rows: any[]) {
  const chain: any = {};
  chain.from = vi.fn(() => chain);
  chain.innerJoin = vi.fn(() => chain);
  chain.leftJoin = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.then = vi.fn((resolve: (value: any[]) => unknown, reject: (reason?: unknown) => unknown) =>
    Promise.resolve(rows).then(resolve, reject),
  );
  chain.limit = vi.fn(async (count?: number) => {
    if (typeof count === "number") {
      return rows.slice(0, count);
    }
    return rows;
  });
  return chain;
}

function createInsertChain(rows: any[]) {
  const returning = vi.fn(async () => rows);
  const values = vi.fn(() => ({ returning }));
  return { values };
}

function createUpdateChain() {
  const where = vi.fn(async () => undefined);
  const set = vi.fn(() => ({ where }));
  return { set };
}

function createAutoReviewPublishingDb() {
  return {
    select: vi.fn(() => createSelectChain([{
      id: 44,
      tenantId: "tenant-1",
      pageId: 7,
      provider: "meta",
      providerPostId: null,
      status: "draft",
      contentText: "Product demonstration",
      contentLink: "https://shopee.co.th/product/1/2",
      mediaRefs: [],
      metadata: { source: "marketplace_auto_review_reels", productRef: "marketplace-product-1" },
      scheduledAt: null,
      publishedAt: null,
      errorMessage: null,
      createdAt: new Date("2026-03-24T12:00:00.000Z"),
      updatedAt: new Date("2026-03-24T12:00:00.000Z"),
      pageTenantId: "tenant-1",
      providerPageId: "page-7",
      pageName: "Main Page",
      pageCategory: "Business",
      pageStatus: "active",
      selectedForPublishing: true,
      pageMetadata: { canCreateContent: true },
      grantedScopes: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"],
      connectionMetadata: { permissionVerificationStatus: "verified" },
      encryptedPageAccessToken: "encrypted-token",
      tokenExpiresAt: null,
    }])),
    update: vi.fn(() => createUpdateChain()),
    insert: vi.fn(),
  };
}

describe("socialPublishingService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.PYTHON_BACKEND_URL = "http://python.test";
    process.env.SMARTSPEC_WEB_GATEWAY_TOKEN = "test-internal-token";
    delete process.env.SMARTAIHUB_COMPLIANCE_CORE_URL;
    delete process.env.SMARTAIHUB_COMPLIANCE_SERVICE_KEY;
    vi.spyOn(Date, "now").mockReturnValue(new Date("2026-03-24T12:15:00.000Z").getTime());
    mocks.mockGetDb.mockReset();
    mockFetch.mockReset();
    mocks.mockDecrypt.mockReturnValue("decrypted-token");
    mocks.mockVerifyPageAccess.mockResolvedValue({
      id: 7,
      tenantId: "tenant-1",
      connectionId: 11,
      provider: "meta",
      providerPageId: "page-7",
      pageName: "Main Page",
      pageCategory: "Business",
      status: "active",
      selectedForPublishing: true,
      encryptedPageAccessToken: "encrypted-token",
      tokenExpiresAt: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("aggregates confirmed Auto Review reels and photo posts by date and page", async () => {
    const db = {
      execute: vi.fn()
        .mockResolvedValueOnce([
          { page_id: 7, page_name: "Main Page", video_count: "2", image_count: "1" },
          { page_id: 8, page_name: "Support Page", video_count: "1", image_count: "0" },
        ])
        .mockResolvedValueOnce([
          { post_day: "2026-03-24", page_id: 7, page_name: "Main Page", video_count: "1", image_count: "1" },
          { post_day: "2026-03-24", page_id: 8, page_name: "Support Page", video_count: "1", image_count: "0" },
        ])
        .mockResolvedValueOnce([{
          history_total: "12",
          draft_count: "2",
          scheduled_count: "2",
          publishing_count: "1",
          reconciling_count: "1",
          needs_action_count: "1",
          manual_handoff_count: "0",
          published_count: "4",
          failed_count: "1",
        }]),
    };
    mocks.mockGetDb.mockReturnValue(db);

    const result = await getPublishingHistorySummary({
      tenantId: "tenant-1",
      userId: 42,
      dateFrom: "2026-03-01",
      dateTo: "2026-03-31",
      timezone: "Asia/Bangkok",
    });

    const queries = db.execute.mock.calls.map(([query]) => new PgDialect().sqlToQuery(query));
    expect(queries).toHaveLength(3);
    for (const query of queries) {
      expect(query.sql).toContain('pc."userId"');
      expect(query.params).toContain(42);
    }

    expect(result.allTime).toEqual({ videoCount: 3, imageCount: 1, total: 4 });
    expect(result.historyTotalCount).toBe(12);
    expect(result.statusCounts).toEqual({
      draft: 2,
      scheduled: 2,
      publishing: 1,
      reconciling: 1,
      needs_action: 1,
      manual_handoff: 0,
      published: 4,
      failed: 1,
    });
    expect(result.period).toEqual({ videoCount: 2, imageCount: 1, total: 3 });
    expect(result.allTimeByPage).toEqual([
      { pageId: 7, pageName: "Main Page", videoCount: 2, imageCount: 1, total: 3 },
      { pageId: 8, pageName: "Support Page", videoCount: 1, imageCount: 0, total: 1 },
    ]);
    expect(result.daily).toEqual([
      {
        date: "2026-03-24",
        videoCount: 2,
        imageCount: 1,
        total: 3,
        byPage: [
          { pageId: 7, pageName: "Main Page", videoCount: 1, imageCount: 1, total: 2 },
          { pageId: 8, pageName: "Support Page", videoCount: 1, imageCount: 0, total: 1 },
        ],
      },
    ]);
    expect(db.execute).toHaveBeenCalledTimes(3);
  });

  it("lists scheduled image and video posts with safe previews and product labels", async () => {
    const nativeScheduledAt = new Date("2026-03-25T09:00:00.000Z");
    const uploadScheduledAt = new Date("2026-03-25T09:30:00.000Z");
    const db = {
      select: vi.fn()
        .mockImplementationOnce(() => createSelectChain([{
          id: 301,
          pageId: 7,
          pageName: "Main Page",
          provider: "meta",
          pageTenantId: "tenant-1",
          status: "scheduled",
          metadata: { source: "manual_social_publishing", mediaType: "image", contentType: "product_review", productName: "Smart Bottle" },
          contentText: "A scheduled image post",
          contentLink: null,
          mediaRefs: ["https://cdn.example.com/post-image.jpg"],
          scheduledAt: nativeScheduledAt,
        }]))
        .mockImplementationOnce(() => createSelectChain([{
          id: 302,
          profileId: 9,
          platform: "facebook",
          status: "scheduled",
          metadata: { source: "manual_social_publishing", mediaType: "video", contentType: "documentary", compositionMode: "split_screen_video", productName: "Smart Bottle" },
          contentText: "A scheduled video post",
          contentLink: null,
          mediaRefs: ["https://cdn.example.com/post-video.mp4"],
          scheduledAt: uploadScheduledAt,
          profileName: "Brand Page",
          profilePageId: "brand-page",
        }])),
    };
    mocks.mockGetDb.mockReturnValue(db);

    const result = await listPublishingCalendarPosts({
      tenantId: "tenant-1",
      userId: 42,
      from: new Date("2026-03-23T00:00:00.000Z"),
      to: new Date("2026-03-30T00:00:00.000Z"),
    });

    expect(result).toEqual([
      expect.objectContaining({
        id: 301,
        gateway: "native",
        mediaType: "image",
        mediaFormat: "image",
        productName: "Smart Bottle",
        mediaPreviewUrl: "https://cdn.example.com/post-image.jpg",
        contentType: "product_review",
        scheduledAt: nativeScheduledAt,
      }),
      expect.objectContaining({
        id: 302,
        gateway: "upload_post",
        mediaType: "video",
        mediaFormat: "split_screen_video",
        productName: "Smart Bottle",
        mediaPreviewUrl: "https://cdn.example.com/post-video.mp4",
        contentType: "documentary",
        scheduledAt: uploadScheduledAt,
      }),
    ]);
  });

  it("previews composed Reels by their final artifact even when it belongs to a different render job", async () => {
    const artifactId = "composed-video-artifact";
    const artifactStorageRef = "marketplace-auto-review/tenant-1/run-1/render/composed-video.mp4";
    const nativeSelect = createSelectChain([{
      id: 303,
      pageId: 7,
      pageName: "Main Page",
      provider: "meta",
      pageTenantId: "tenant-1",
      status: "scheduled",
      metadata: {
        source: "marketplace_auto_review_reels",
        finalVideoArtifactId: artifactId,
        renderWorkerJobId: "source-render-job",
        snapshot: { compositionArtifactId: artifactId, compositionMode: "split_screen" },
      },
      contentText: "A composed Reel",
      contentLink: null,
      mediaRefs: null,
      scheduledAt: new Date("2026-03-25T09:00:00.000Z"),
    }]);
    const artifactSelect = createSelectChain([{
      id: artifactId,
      workerJobId: "composed-render-job",
      storageRef: artifactStorageRef,
    }]);
    const db = {
      select: vi.fn()
        .mockReturnValueOnce(nativeSelect)
        .mockReturnValueOnce(artifactSelect),
    };
    mocks.mockGetDb.mockReturnValue(db);

    const result = await listPublishingCalendarPosts({
      tenantId: "tenant-1",
      userId: 42,
      pageId: 7,
      from: new Date("2026-03-23T00:00:00.000Z"),
      to: new Date("2026-03-30T00:00:00.000Z"),
    });

    expect(result[0]).toMatchObject({
      id: 303,
      mediaType: "video",
      mediaPreviewUrl: `/api/storage/files/${artifactStorageRef.split("/").map(encodeURIComponent).join("/")}`,
    });
    const artifactQuery = new PgDialect().sqlToQuery(artifactSelect.where.mock.calls[0][0]);
    expect(artifactQuery.sql).toContain('"worker_jobs"."outputJson"');
    expect(artifactQuery.sql).toContain('"worker_jobs"."jobType"');
    expect(artifactQuery.params).not.toContain("source-render-job");
  });

  it("rejects invalid dates and timezones before querying history", async () => {
    const db = { execute: vi.fn() };
    mocks.mockGetDb.mockReturnValue(db);

    await expect(getPublishingHistorySummary({
      tenantId: "tenant-1",
      userId: 42,
      dateFrom: "2026-02-30",
      dateTo: "2026-03-01",
      timezone: "Asia/Bangkok",
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(getPublishingHistorySummary({
      tenantId: "tenant-1",
      userId: 42,
      dateFrom: "2026-03-01",
      dateTo: "2026-03-31",
      timezone: "Not/A-Timezone",
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.execute).not.toHaveBeenCalled();
  });

  it("does not display unconfirmed Auto Review delivery as published", () => {
    expect(resolveSocialPublishingPostStatus({
      status: "draft",
      providerPostId: null,
      metadata: { source: "marketplace_auto_review_reels", videoPublicationStatus: "processing" },
    })).toBe("publishing");
    expect(resolveSocialPublishingPostStatus({
      status: "draft",
      providerPostId: null,
      metadata: { source: "marketplace_auto_review_photo_post", photoPublicationStatus: "needs_user_action" },
    })).toBe("needs_action");
    expect(resolveSocialPublishingPostStatus({
      status: "published",
      providerPostId: null,
      metadata: { source: "marketplace_auto_review_reels" },
    })).toBe("reconciling");
    expect(resolveSocialPublishingPostStatus({
      status: "published",
      providerPostId: "fb-post-1",
      metadata: {
        source: "marketplace_auto_review_reels",
        snapshot: { affiliateMode: "first_comment" },
        affiliateLinkStatus: "manual_handoff",
      },
    })).toBe("published");
  });

  it("createPublishingDraft inserts a draft for the tenant and logs the action", async () => {
    const db = {
      select: vi.fn(),
      insert: vi.fn(() => createInsertChain([
        {
          id: 44,
          pageId: 7,
          provider: "meta",
          providerPostId: null,
          status: "draft",
          contentText: "Hello world",
          contentLink: "https://example.com",
          mediaRefs: null,
          scheduledAt: null,
          publishedAt: null,
          errorMessage: null,
          createdAt: new Date("2026-03-24T12:00:00.000Z"),
          updatedAt: new Date("2026-03-24T12:00:00.000Z"),
        },
      ])),
      update: vi.fn(() => createUpdateChain()),
    };
    mocks.mockGetDb.mockReturnValue(db);

    const result = await createPublishingDraft({
      tenantId: "tenant-1",
      userId: 42,
      pageId: 7,
      contentText: "Hello world",
      contentLink: "https://example.com",
    });

    expect(result.status).toBe("draft");
    expect(mocks.mockVerifyPageAccess).toHaveBeenCalledWith(7, 42, "tenant-1", "tenant-1");
    expect(db.insert).toHaveBeenCalled();
    expect(mocks.mockAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      eventType: "social_publishing_draft_created",
      userId: 42,
    }));
  });

  it("binds an explicitly selected tenant-owned product to a draft for final compliance checks", async () => {
    const insertChain = createInsertChain([{
      id: 45,
      pageId: 7,
      provider: "meta",
      providerPostId: null,
      status: "draft",
      contentText: "Product post",
      contentLink: null,
      mediaRefs: null,
      metadata: { source: "manual_social_publishing", complianceProductRef: "product-1", isCommercial: true },
      scheduledAt: null,
      publishedAt: null,
      errorMessage: null,
      createdAt: new Date("2026-12-01T12:00:00.000Z"),
      updatedAt: new Date("2026-12-01T12:00:00.000Z"),
    }]);
    const ownershipQuery = createSelectChain([{ id: "product-1" }]);
    const db = {
      select: vi.fn(() => ownershipQuery),
      insert: vi.fn(() => insertChain),
      update: vi.fn(() => createUpdateChain()),
    };
    mocks.mockGetDb.mockReturnValue(db);

    await createPublishingDraft({
      tenantId: "tenant-1",
      userId: 42,
      pageId: 7,
      contentText: "Product post",
      complianceProductRef: "product-1",
    });

    expect(db.select).toHaveBeenCalled();
    expect(insertChain.values).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        source: "manual_social_publishing",
        complianceProductRef: "product-1",
        isCommercial: true,
      }),
    }));
  });

  it("rejects a product reference the current tenant user does not own", async () => {
    const db = {
      select: vi.fn(() => createSelectChain([])),
      insert: vi.fn(() => createInsertChain([])),
      update: vi.fn(() => createUpdateChain()),
    };
    mocks.mockGetDb.mockReturnValue(db);

    await expect(createPublishingDraft({
      tenantId: "tenant-1",
      userId: 42,
      pageId: 7,
      contentText: "Product post",
      complianceProductRef: "other-tenant-product",
    })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("publishPublishingPostNow calls Python and stores the provider post id", async () => {
    const db = {
      select: vi.fn(() => createSelectChain([
        {
          id: 44,
          tenantId: "tenant-1",
          pageId: 7,
          provider: "meta",
          providerPostId: null,
          status: "draft",
          contentText: "Hello world",
          contentLink: "https://example.com",
          scheduledAt: null,
          publishedAt: null,
          errorMessage: null,
          createdAt: new Date("2026-03-24T12:00:00.000Z"),
          updatedAt: new Date("2026-03-24T12:00:00.000Z"),
          pageTenantId: "tenant-1",
          providerPageId: "page-7",
          pageName: "Main Page",
          pageCategory: "Business",
          pageStatus: "active",
          selectedForPublishing: true,
          pageMetadata: { canCreateContent: true },
          grantedScopes: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"],
          connectionMetadata: { permissionVerificationStatus: "verified" },
          encryptedPageAccessToken: "encrypted-token",
          tokenExpiresAt: null,
        },
      ])),
      update: vi.fn(() => createUpdateChain()),
      insert: vi.fn(),
    };
    mocks.mockGetDb.mockReturnValue(db);
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ id: "post-123" }), { status: 200 }));

    const result = await publishPublishingPostNow({
      tenantId: "tenant-1",
      userId: 42,
      postId: 44,
    });

    expect(result.status).toBe("published");
    expect(result.providerPostId).toBe("post-123");
    expect(mocks.mockDecrypt).toHaveBeenCalledWith("encrypted-token");
    expect(new URL(mockFetch.mock.calls[0][0]).pathname).toBe("/api/internal/social/publish");
    expect(mockFetch.mock.calls[0][1]).toEqual(expect.objectContaining({ method: "POST" }));
    expect(mocks.mockAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      eventType: "social_publishing_post_published",
      userId: 42,
    }));
  });

  it("fails closed before provider dispatch for Auto Review commercial content when Core is unavailable", async () => {
    mocks.mockGetDb.mockReturnValue(createAutoReviewPublishingDb());

    await expect(publishPublishingPostNow({ tenantId: "tenant-1", userId: 42, postId: 44 }))
      .rejects.toThrow("ยังตรวจสอบการโฆษณาสินค้าไม่ได้");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("does not schedule Auto Review commercial content without a current Core check", async () => {
    mocks.mockGetDb.mockReturnValue(createAutoReviewPublishingDb());

    await expect(schedulePublishingPost({
      tenantId: "tenant-1",
      userId: 42,
      postId: 44,
      scheduledAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    })).rejects.toThrow("ยังตรวจสอบการโฆษณาสินค้าไม่ได้");
  });

  it("publishPublishingPostNow rejects when Facebook Page access is missing", async () => {
    const db = {
      select: vi.fn(() => createSelectChain([
        {
          id: 44,
          tenantId: "tenant-1",
          pageId: 7,
          provider: "meta",
          providerPostId: null,
          status: "draft",
          contentText: "Hello world",
          contentLink: "https://example.com",
          scheduledAt: null,
          publishedAt: null,
          errorMessage: null,
          createdAt: new Date("2026-03-24T12:00:00.000Z"),
          updatedAt: new Date("2026-03-24T12:00:00.000Z"),
          pageTenantId: "tenant-1",
          providerPageId: "page-7",
          pageName: "Main Page",
          pageCategory: "Business",
          pageStatus: "active",
          selectedForPublishing: true,
          encryptedPageAccessToken: null,
          encryptedAccessToken: "encrypted-token",
          tokenExpiresAt: null,
          connectionTokenExpiresAt: new Date("2026-03-24T13:00:00.000Z"),
        },
      ])),
      update: vi.fn(() => createUpdateChain()),
      insert: vi.fn(),
    };
    mocks.mockGetDb.mockReturnValue(db);

    await expect(
      publishPublishingPostNow({
        tenantId: "tenant-1",
        userId: 42,
        postId: 44,
      }),
    ).rejects.toThrow("Facebook Page access is missing");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("publishPublishingPostNow marks the post as failed when Python rejects the publish", async () => {
    const db = {
      select: vi.fn(() => createSelectChain([
        {
          id: 44,
          tenantId: "tenant-1",
          pageId: 7,
          provider: "meta",
          providerPostId: null,
          status: "draft",
          contentText: "Hello world",
          contentLink: null,
          mediaRefs: null,
          scheduledAt: null,
          publishedAt: null,
          errorMessage: null,
          createdAt: new Date("2026-03-24T12:00:00.000Z"),
          updatedAt: new Date("2026-03-24T12:00:00.000Z"),
          pageTenantId: "tenant-1",
          providerPageId: "page-7",
          pageName: "Main Page",
          pageCategory: "Business",
          pageStatus: "active",
          selectedForPublishing: true,
          pageMetadata: { canCreateContent: true },
          grantedScopes: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"],
          connectionMetadata: { permissionVerificationStatus: "verified" },
          encryptedPageAccessToken: "encrypted-token",
          tokenExpiresAt: null,
        },
      ])),
      update: vi.fn(() => createUpdateChain()),
      insert: vi.fn(),
    };
    mocks.mockGetDb.mockReturnValue(db);
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ detail: "Meta rejected the post" }), { status: 502 }),
    );

    await expect(
      publishPublishingPostNow({
        tenantId: "tenant-1",
        userId: 42,
        postId: 44,
      }),
    ).rejects.toThrow("Meta rejected the post");

    expect(mocks.mockAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      eventType: "social_publishing_publish_failed",
    }));
  });

  it("schedulePublishingPost validates the requested window and sets the status to scheduled", async () => {
    const db = {
      select: vi.fn(() => createSelectChain([
        {
          id: 44,
          tenantId: "tenant-1",
          pageId: 7,
          provider: "meta",
          providerPostId: null,
          status: "draft",
          contentText: "Hello world",
          contentLink: null,
          mediaRefs: null,
          scheduledAt: null,
          publishedAt: null,
          errorMessage: null,
          createdAt: new Date("2026-03-24T12:00:00.000Z"),
          updatedAt: new Date("2026-03-24T12:00:00.000Z"),
          pageTenantId: "tenant-1",
          providerPageId: "page-7",
          pageName: "Main Page",
          pageCategory: "Business",
          pageStatus: "active",
          selectedForPublishing: true,
          pageMetadata: { canCreateContent: true },
          grantedScopes: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"],
          connectionMetadata: { permissionVerificationStatus: "verified" },
          encryptedPageAccessToken: "encrypted-token",
          tokenExpiresAt: null,
        },
      ])),
      update: vi.fn(() => createUpdateChain()),
      insert: vi.fn(),
    };
    mocks.mockGetDb.mockReturnValue(db);

    const scheduledAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const result = await schedulePublishingPost({
      tenantId: "tenant-1",
      userId: 42,
      postId: 44,
      scheduledAt,
    });

    expect(result.status).toBe("scheduled");
    expect(mocks.mockAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      eventType: "social_publishing_post_scheduled",
    }));
  });

  it("moves a Facebook post 35–40 minutes after a nearby scheduled post on the same Page", async () => {
    const requestedAt = new Date(Date.now() + 60 * 60 * 1000);
    const updateSet = vi.fn(() => ({ where: vi.fn(async () => undefined) }));
    const db = {
      select: vi.fn()
        .mockImplementationOnce(() => createSelectChain([{
          id: 44,
          tenantId: "tenant-1",
          pageId: 7,
          provider: "meta",
          providerPostId: null,
          status: "draft",
          contentText: "Hello world",
          contentLink: null,
          mediaRefs: null,
          scheduledAt: null,
          publishedAt: null,
          errorMessage: null,
          createdAt: new Date("2026-03-24T12:00:00.000Z"),
          updatedAt: new Date("2026-03-24T12:00:00.000Z"),
          pageTenantId: "tenant-1",
          providerPageId: "page-7",
          pageName: "Main Page",
          pageCategory: "Business",
          pageStatus: "active",
          selectedForPublishing: true,
          pageMetadata: { canCreateContent: true },
          grantedScopes: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"],
          connectionMetadata: { permissionVerificationStatus: "verified" },
          encryptedPageAccessToken: "encrypted-token",
          tokenExpiresAt: null,
        }]))
        .mockImplementationOnce(() => createSelectChain([{ scheduledAt: requestedAt }])) ,
      update: vi.fn(() => ({ set: updateSet })),
    };
    mocks.mockGetDb.mockReturnValue(db);

    const result = await schedulePublishingPost({
      tenantId: "tenant-1",
      userId: 42,
      postId: 44,
      scheduledAt: requestedAt.toISOString(),
    });

    const actualScheduledAt = result.scheduledAt!;
    expect(actualScheduledAt.getTime() - requestedAt.getTime()).toBeGreaterThanOrEqual(35 * 60_000);
    expect(actualScheduledAt.getTime() - requestedAt.getTime()).toBeLessThanOrEqual(40 * 60_000);
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ scheduledAt: actualScheduledAt }));
    expect(mocks.mockAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ scheduledAt: actualScheduledAt.toISOString() }),
    }));
  });

  it("schedulePublishingPost rejects when Facebook Page access is missing", async () => {
    const db = {
      select: vi.fn(() => createSelectChain([
        {
          id: 44,
          tenantId: "tenant-1",
          pageId: 7,
          provider: "meta",
          providerPostId: null,
          status: "draft",
          contentText: "Hello world",
          contentLink: null,
          mediaRefs: null,
          scheduledAt: null,
          publishedAt: null,
          errorMessage: null,
          createdAt: new Date("2026-03-24T12:00:00.000Z"),
          updatedAt: new Date("2026-03-24T12:00:00.000Z"),
          pageTenantId: "tenant-1",
          providerPageId: "page-7",
          pageName: "Main Page",
          pageCategory: "Business",
          pageStatus: "active",
          selectedForPublishing: true,
          encryptedPageAccessToken: null,
          encryptedAccessToken: "encrypted-token",
          tokenExpiresAt: null,
          connectionTokenExpiresAt: new Date("2026-05-24T13:00:00.000Z"),
        },
      ])),
      update: vi.fn(() => createUpdateChain()),
      insert: vi.fn(),
    };
    mocks.mockGetDb.mockReturnValue(db);

    await expect(
      schedulePublishingPost({
        tenantId: "tenant-1",
        userId: 42,
        postId: 44,
        scheduledAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      }),
    ).rejects.toThrow("Facebook Page access is missing");
  });

  it("schedulePublishingPost rejects a past scheduledAt", async () => {
    const db = {
      select: vi.fn(() => createSelectChain([
        {
          id: 44,
          tenantId: "tenant-1",
          pageId: 7,
          provider: "meta",
          providerPostId: null,
          status: "draft",
          contentText: "Hello world",
          contentLink: null,
          scheduledAt: null,
          publishedAt: null,
          errorMessage: null,
          createdAt: new Date("2026-03-24T12:00:00.000Z"),
          updatedAt: new Date("2026-03-24T12:00:00.000Z"),
          pageTenantId: "tenant-1",
          providerPageId: "page-7",
          pageName: "Main Page",
          pageCategory: "Business",
          pageStatus: "active",
          selectedForPublishing: true,
          pageMetadata: { canCreateContent: true },
          grantedScopes: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"],
          connectionMetadata: { permissionVerificationStatus: "verified" },
          encryptedPageAccessToken: "encrypted-token",
          tokenExpiresAt: null,
        },
      ])),
      update: vi.fn(() => createUpdateChain()),
      insert: vi.fn(),
    };
    mocks.mockGetDb.mockReturnValue(db);

    await expect(
      schedulePublishingPost({
        tenantId: "tenant-1",
        userId: 42,
        postId: 44,
        scheduledAt: new Date(Date.now() - 60_000).toISOString(),
      }),
    ).rejects.toThrow("scheduledAt must be at least 10 minutes in the future");
  });

  it("listPublishingPosts returns a paginated history window", async () => {
    const rows = [
      {
        id: 44,
        pageId: 7,
        pageName: "Main Page",
        provider: "meta",
        status: "published",
        contentText: "Hello world",
        contentLink: "https://example.com",
        mediaRefs: null,
        providerPostId: "post-123",
        scheduledAt: null,
        publishedAt: new Date("2026-03-24T12:00:00.000Z"),
        errorMessage: null,
        createdAt: new Date("2026-03-24T12:00:00.000Z"),
        updatedAt: new Date("2026-03-24T12:00:00.000Z"),
      },
      {
        id: 43,
        pageId: 7,
        pageName: "Main Page",
        provider: "meta",
        status: "draft",
        contentText: "Draft",
        contentLink: null,
        mediaRefs: null,
        providerPostId: null,
        scheduledAt: null,
        publishedAt: null,
        errorMessage: null,
        createdAt: new Date("2026-03-24T11:00:00.000Z"),
        updatedAt: new Date("2026-03-24T11:00:00.000Z"),
      },
    ];
    const selectChain = createSelectChain(rows);
    const db = {
      select: vi.fn(() => selectChain),
      update: vi.fn(() => createUpdateChain()),
      insert: vi.fn(),
    };
    mocks.mockGetDb.mockReturnValue(db);

    const result = await listPublishingPosts({
      tenantId: "tenant-1",
      userId: 42,
      status: "published",
      limit: 1,
    });

    const query = new PgDialect().sqlToQuery(selectChain.where.mock.calls[0][0]);
    expect(query.sql).toContain('"social_provider_connections"."userId"');
    expect(query.params).toContain(42);

    expect(result.items).toHaveLength(1);
    expect(result.items[0].status).toBe("published");
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe("2026-03-24T12:00:00.000Z|44");
  });

  it("lists historical Facebook pages independently of current publish readiness", async () => {
    const selectChain = createSelectChain([
        { id: 7, pageName: "Main Page", providerPageId: "page-7" },
        { id: 9, pageName: null, providerPageId: "page-9" },
      ]);
    const db = { selectDistinct: vi.fn(() => selectChain) };
    mocks.mockGetDb.mockReturnValue(db);

    const result = await listPublishingHistoryPages("tenant-1", 42);

    const query = new PgDialect().sqlToQuery(selectChain.where.mock.calls[0][0]);
    expect(query.sql).toContain('"social_provider_connections"."userId"');
    expect(query.params).toContain(42);

    expect(result).toEqual([
      { id: 7, pageName: "Main Page", label: "Main Page" },
      { id: 9, pageName: null, label: "Page page-9" },
    ]);
  });

  it("projects Auto Review photo posts with safe previews and Facebook permalinks", async () => {
    const db = {
      select: vi.fn(() => createSelectChain([{
        id: 45,
        pageId: 7,
        pageName: "Main Page",
        provider: "meta",
        status: "published",
        metadata: {
          source: "marketplace_auto_review_photo_post",
          autoReviewRunId: "run-1",
          selectedPhotoVariant: "caption_source",
          imageStorageKey: "marketplace-auto-review/tenant-1/run-1/media/image/social-post-run-1-caption_source-" + "a".repeat(64) + ".png",
          permalink: "https://www.facebook.com/story/123",
        },
        pageTenantId: "tenant-1",
        contentText: "Photo caption",
        contentLink: null,
        mediaRefs: null,
        providerPostId: "story-123",
        scheduledAt: null,
        publishedAt: new Date("2026-03-24T12:00:00.000Z"),
        errorMessage: null,
        createdAt: new Date("2026-03-24T12:00:00.000Z"),
        updatedAt: new Date("2026-03-24T12:00:00.000Z"),
      }])),
    };
    mocks.mockGetDb.mockReturnValue(db);

    const result = await listPublishingPosts({ tenantId: "tenant-1", userId: 42, limit: 10 });

    expect(result.items[0]).toMatchObject({
      mediaType: "image",
      source: "marketplace_auto_review_photo_post",
      autoReviewRunId: "run-1",
      permalink: "https://www.facebook.com/story/123",
      mediaPreviewUrl: "/api/storage/files/marketplace-auto-review/tenant-1/run-1/media/image/social-post-run-1-caption_source-" + "a".repeat(64) + ".png",
    });
  });

  it("cancelScheduledPublishingPost resets a scheduled post back to draft", async () => {
    const db = {
      select: vi.fn(() => createSelectChain([
        {
          id: 44,
          tenantId: "tenant-1",
          pageId: 7,
          provider: "meta",
          providerPostId: null,
          status: "scheduled",
          contentText: "Hello world",
          contentLink: null,
          mediaRefs: null,
          scheduledAt: new Date("2026-03-24T13:00:00.000Z"),
          publishedAt: null,
          errorMessage: null,
          createdAt: new Date("2026-03-24T12:00:00.000Z"),
          updatedAt: new Date("2026-03-24T12:00:00.000Z"),
          pageTenantId: "tenant-1",
          providerPageId: "page-7",
          pageName: "Main Page",
          pageCategory: "Business",
          pageStatus: "active",
          selectedForPublishing: true,
          pageMetadata: { canCreateContent: true },
          grantedScopes: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"],
          connectionMetadata: { permissionVerificationStatus: "verified" },
          encryptedPageAccessToken: "encrypted-token",
          tokenExpiresAt: new Date("2026-03-24T13:00:00.000Z"),
        },
      ])),
      update: vi.fn(() => createUpdateChain()),
      insert: vi.fn(),
    };
    mocks.mockGetDb.mockReturnValue(db);

    const result = await cancelScheduledPublishingPost({
      tenantId: "tenant-1",
      userId: 42,
      postId: 44,
    });

    expect(result.status).toBe("draft");
    expect(mocks.mockAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      eventType: "social_publishing_post_canceled",
    }));
  });

  it("listPublishingPages returns only active publishing-enabled pages", async () => {
    const db = {
      select: vi.fn(() => createSelectChain([
        {
          id: 7,
          providerPageId: "page-7",
          pageName: "Main Page",
          pageCategory: "Business",
          provider: "meta",
          status: "active",
          selectedForPublishing: true,
          encryptedPageAccessToken: "encrypted-token",
          encryptedAccessToken: "encrypted-provider-token",
          tokenExpiresAt: null,
          connectionTokenExpiresAt: null,
          grantedScopes: ["pages_show_list", "pages_manage_posts", "pages_read_engagement", "pages_manage_engagement"],
          pageMetadata: { canCreateContent: true },
          connectionMetadata: { permissionVerificationStatus: "verified" },
        },
      ])),
      update: vi.fn(() => createUpdateChain()),
      insert: vi.fn(),
    };
    mocks.mockGetDb.mockReturnValue(db);

    const pages = await listPublishingPages("tenant-1", 42);

    expect(pages).toEqual([
      expect.objectContaining({
        id: 7,
        label: "Main Page",
        status: "active",
        publishingReady: true,
        firstCommentReady: true,
        publishingIssueCode: "ready",
        publishingIssue: null,
      }),
    ]);
  });

  it("lists all connected pages for calendar filtering without changing publishing eligibility", async () => {
    const selectChain = createSelectChain([
      {
        id: 9,
        providerPageId: "page-9",
        pageName: "Quiet Page",
        pageCategory: null,
        provider: "meta",
        status: "inactive",
        selectedForPublishing: false,
        encryptedPageAccessToken: null,
        encryptedAccessToken: "encrypted-provider-token",
        tokenExpiresAt: null,
        connectionTokenExpiresAt: null,
        grantedScopes: [],
        pageMetadata: {},
        connectionMetadata: {},
      },
    ]);
    const db = {
      select: vi.fn(() => selectChain),
      update: vi.fn(() => createUpdateChain()),
      insert: vi.fn(),
    };
    mocks.mockGetDb.mockReturnValue(db);

    const pages = await listPublishingCalendarPages("tenant-1", 42);

    expect(pages).toEqual([expect.objectContaining({ id: 9, label: "Quiet Page", status: "inactive" })]);
    const query = new PgDialect().sqlToQuery(selectChain.where.mock.calls[0][0]);
    expect(query.sql).toContain('"social_pages"."tenantId"');
    expect(query.sql).toContain('"social_provider_connections"."userId"');
    const whereClause = query.sql.split(" WHERE ")[1] ?? "";
    expect(whereClause).not.toContain('"social_pages"."selectedForPublishing"');
    expect(whereClause).not.toContain('"social_pages"."status"');
    expect(query.params).toContain("tenant-1");
    expect(query.params).toContain(42);
  });
});
