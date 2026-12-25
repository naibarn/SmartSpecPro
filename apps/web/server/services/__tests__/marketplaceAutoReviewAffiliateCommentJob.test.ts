import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createControlPlaneJob: vi.fn(),
  queueAffiliateCommentForConfirmation: vi.fn(),
  getDb: vi.fn(),
  decrypt: vi.fn(),
  getFacebookReelStatus: vi.fn(),
  readFacebookPagePhoto: vi.fn(),
  postAffiliateCommentOnPublishedAutoReview: vi.fn(),
}));

vi.mock("../jobControlPlaneGateway", () => ({ createControlPlaneJob: mocks.createControlPlaneJob }));
vi.mock("../marketplaceAutoReviewAffiliateComment", () => ({ queueAffiliateCommentForConfirmation: mocks.queueAffiliateCommentForConfirmation }));
vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../crypto", () => ({ decrypt: mocks.decrypt }));
vi.mock("../facebookReelsPublishGateway", () => ({ getFacebookReelStatus: mocks.getFacebookReelStatus }));
vi.mock("../facebookPhotoPublishGateway", () => ({ readFacebookPagePhoto: mocks.readFacebookPagePhoto }));
vi.mock("../marketplaceAutoReviewAffiliateCommentService", () => ({ postAffiliateCommentOnPublishedAutoReview: mocks.postAffiliateCommentOnPublishedAutoReview }));

import {
  enqueueMarketplaceAutoReviewAffiliateCommentCheck,
  executeMarketplaceAutoReviewAffiliateCommentCheck,
  queueMarketplaceAutoReviewAffiliateCommentAfterPublish,
} from "../marketplaceAutoReviewAffiliateCommentJob";
import { affiliateCommentDueAt } from "../marketplaceAutoReviewAffiliateCommentReadiness";

describe("Auto Review affiliate comment follow-up job", () => {
  beforeEach(() => {
    mocks.createControlPlaneJob.mockReset().mockResolvedValue({ jobId: "comment-job-1", created: true });
    mocks.getDb.mockReset();
    mocks.decrypt.mockReset().mockReturnValue("page-token");
    mocks.getFacebookReelStatus.mockReset();
    mocks.readFacebookPagePhoto.mockReset();
    mocks.postAffiliateCommentOnPublishedAutoReview.mockReset().mockResolvedValue({ status: "published" });
    mocks.queueAffiliateCommentForConfirmation.mockReset().mockImplementation(async ({ metadata, persist }) => {
      Object.assign(metadata, { affiliateCommentStatus: "waiting_for_facebook", affiliateLinkStatus: "comment_waiting_for_facebook" });
      await persist({ affiliateCommentStatus: "waiting_for_facebook", affiliateLinkStatus: "comment_waiting_for_facebook" });
      return "waiting_for_facebook";
    });
  });

  it("uses the durable job scheduler after scheduled time plus Facebook processing grace", async () => {
    const scheduledAt = new Date("2026-12-06T04:00:00.000Z");
    const publishedAt = new Date("2026-12-06T04:02:00.000Z");
    await enqueueMarketplaceAutoReviewAffiliateCommentCheck({
      tenantId: "tenant-1",
      userId: 7,
      postId: 42,
      format: "reels",
      runId: "run-42",
      intentHash: "a".repeat(64),
      attempt: 0,
      startedAt: publishedAt,
      readySince: null,
      scheduledAt,
      publishedAt,
    });

    const submitted = mocks.createControlPlaneJob.mock.calls[0][0];
    expect(new Date(submitted.definition.scheduledAt)).toEqual(affiliateCommentDueAt(scheduledAt, publishedAt));
    expect(submitted.definition.input).not.toHaveProperty("accessToken");
    expect(submitted.definition.input).not.toHaveProperty("pageAccessToken");
    expect(submitted.definition.retryPolicy.maxAttempts).toBe(1);
  });

  it("schedules a Photo Post comment check one second after its publish time", async () => {
    const publishedAt = new Date("2026-12-06T04:00:00.000Z");
    await enqueueMarketplaceAutoReviewAffiliateCommentCheck({
      tenantId: "tenant-1",
      userId: 7,
      postId: 42,
      format: "photo_post",
      runId: "run-42",
      intentHash: "a".repeat(64),
      attempt: 0,
      startedAt: publishedAt,
      readySince: null,
      scheduledAt: null,
      publishedAt,
    });

    const submitted = mocks.createControlPlaneJob.mock.calls[0][0];
    expect(new Date(submitted.definition.scheduledAt)).toEqual(affiliateCommentDueAt(null, publishedAt, "photo_post"));
  });

  it("keeps the durable job contract version within worker_jobs storage limit", async () => {
    await enqueueMarketplaceAutoReviewAffiliateCommentCheck({
      tenantId: "tenant-1",
      userId: 7,
      postId: 42,
      format: "reels",
      runId: "run-42",
      intentHash: "a".repeat(64),
      attempt: 0,
      startedAt: new Date("2026-12-06T04:00:00.000Z"),
      readySince: null,
      scheduledAt: null,
      publishedAt: new Date("2026-12-06T04:00:00.000Z"),
    });

    const submitted = mocks.createControlPlaneJob.mock.calls[0][0];
    expect(submitted.definition.contractVersion.length).toBeLessThanOrEqual(40);
  });

  it("uses a deterministic idempotency key for the same comment check attempt", async () => {
    const input = {
      tenantId: "tenant-1",
      userId: 7,
      postId: 42,
      format: "photo_post" as const,
      runId: "run-42",
      intentHash: "b".repeat(64),
      attempt: 3,
      startedAt: new Date("2026-12-06T04:02:00.000Z"),
      readySince: null,
      scheduledAt: null,
      publishedAt: new Date("2026-12-06T04:02:00.000Z"),
      nextCheckAt: new Date("2026-12-06T04:03:00.000Z"),
    };
    await enqueueMarketplaceAutoReviewAffiliateCommentCheck(input);
    await enqueueMarketplaceAutoReviewAffiliateCommentCheck(input);
    expect(mocks.createControlPlaneJob).toHaveBeenCalledTimes(2);
    expect(mocks.createControlPlaneJob.mock.calls[0][0].definition.idempotencyKey)
      .toBe(mocks.createControlPlaneJob.mock.calls[1][0].definition.idempotencyKey);
  });

  it("queues a delayed check and never posts the comment in the publishing worker", async () => {
    vi.useFakeTimers();
    const publishedAt = new Date("2026-12-06T04:00:00.000Z");
    vi.setSystemTime(publishedAt);
    const metadata: Record<string, unknown> = {
      source: "marketplace_auto_review_reels",
      autoReviewRunId: "run-42",
      intentHash: "c".repeat(64),
      snapshot: { affiliateMode: "first_comment", affiliateUrl: "https://shop.example/item" },
      publishedAt: publishedAt.toISOString(),
    };
    const persist = vi.fn(async (patch: Record<string, unknown>) => { Object.assign(metadata, patch); });

    await expect(queueMarketplaceAutoReviewAffiliateCommentAfterPublish({
      tenantId: "tenant-1",
      userId: 7,
      postId: 42,
      format: "reels",
      metadata,
      affiliateUrl: "https://shop.example/item",
      targetPlatform: "facebook",
      page: { status: "active", selectedForPublishing: true, encryptedPageAccessToken: "encrypted", tokenExpiresAt: null },
      connection: { provider: "meta", status: "active", grantedScopes: ["pages_manage_engagement"], metadata: { permissionVerificationStatus: "verified" } },
      persist,
    })).resolves.toBe("waiting_for_facebook");

    const submitted = mocks.createControlPlaneJob.mock.calls[0][0];
    expect(new Date(submitted.definition.scheduledAt)).toEqual(new Date(publishedAt.getTime() + 5 * 60_000));
    expect(metadata).toMatchObject({
      affiliateCommentStatus: "waiting_for_facebook",
      affiliateCommentFollowupJobId: "comment-job-1",
    });
    expect(submitted.definition.input).not.toHaveProperty("affiliateUrl");
    vi.useRealTimers();
  });

  it("keeps the publish path successful if admitting the comment job fails", async () => {
    mocks.createControlPlaneJob.mockRejectedValueOnce(new Error("OUTBOX_UNAVAILABLE"));
    const publishedAt = new Date("2026-12-06T04:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(publishedAt);
    const metadata: Record<string, unknown> = {
      source: "marketplace_auto_review_reels",
      autoReviewRunId: "run-42",
      intentHash: "d".repeat(64),
      snapshot: { affiliateMode: "first_comment", affiliateUrl: "https://shop.example/item" },
      publishedAt: publishedAt.toISOString(),
    };
    const persist = vi.fn(async (patch: Record<string, unknown>) => { Object.assign(metadata, patch); });

    await expect(queueMarketplaceAutoReviewAffiliateCommentAfterPublish({
      tenantId: "tenant-1",
      userId: 7,
      postId: 42,
      format: "reels",
      metadata,
      affiliateUrl: "https://shop.example/item",
      targetPlatform: "facebook",
      page: { status: "active", selectedForPublishing: true, encryptedPageAccessToken: "encrypted", tokenExpiresAt: null },
      connection: { provider: "meta", status: "active", grantedScopes: ["pages_manage_engagement"], metadata: { permissionVerificationStatus: "verified" } },
      persist,
    })).resolves.toBe("needs_user_action");

    expect(metadata).toMatchObject({
      affiliateCommentStatus: "needs_user_action",
      affiliateCommentFailureCode: "AFFILIATE_COMMENT_JOB_ADMISSION_FAILED",
    });
    vi.useRealTimers();
  });

  it("does not post while Facebook reports processing and schedules another durable read", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T04:05:00.000Z"));
    const row = createPublishedReelRow();
    const db = createWorkerDb(row);
    mocks.getDb.mockResolvedValue(db);
    mocks.getFacebookReelStatus.mockResolvedValue({ status: { video_status: "processing", processing_progress: 62 } });

    const result = await executeMarketplaceAutoReviewAffiliateCommentCheck({
      tenantId: "tenant-1",
      userId: 7,
      job: createReelCheckJob({ attempt: 0, readySince: null }),
    });

    expect(result.status).toBe("waiting_for_facebook");
    expect(mocks.createControlPlaneJob).toHaveBeenCalledTimes(1);
    expect(mocks.postAffiliateCommentOnPublishedAutoReview).not.toHaveBeenCalled();
    expect(row.post.metadata).toMatchObject({
      affiliateCommentStatus: "waiting_for_facebook",
      affiliateCommentCheckAttempt: 1,
    });
    vi.useRealTimers();
  });

  it("recovers from a Facebook status API fault by scheduling another check", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T04:05:00.000Z"));
    const row = createPublishedReelRow();
    const db = createWorkerDb(row);
    mocks.getDb.mockResolvedValue(db);
    mocks.getFacebookReelStatus.mockRejectedValue(new Error("META_STATUS_TIMEOUT"));

    const result = await executeMarketplaceAutoReviewAffiliateCommentCheck({
      tenantId: "tenant-1",
      userId: 7,
      job: createReelCheckJob({ attempt: 0, readySince: null }),
    });

    expect(result.status).toBe("waiting_for_facebook");
    expect(mocks.createControlPlaneJob).toHaveBeenCalledTimes(1);
    expect(mocks.postAffiliateCommentOnPublishedAutoReview).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("does not comment on a ready first read; it waits for the stable confirmation read", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T04:05:00.000Z"));
    const row = createPublishedReelRow();
    const db = createWorkerDb(row);
    mocks.getDb.mockResolvedValue(db);
    mocks.getFacebookReelStatus.mockResolvedValue({ status: { video_status: "ready", processing_progress: 100, publishing_phase: { publish_status: "published" } } });

    const result = await executeMarketplaceAutoReviewAffiliateCommentCheck({
      tenantId: "tenant-1",
      userId: 7,
      job: createReelCheckJob({ attempt: 0, readySince: null }),
    });

    expect(result.status).toBe("waiting_for_facebook");
    expect(row.post.metadata.affiliateCommentReadySince).toBe("2026-12-06T04:05:00.000Z");
    expect(mocks.createControlPlaneJob).toHaveBeenCalledTimes(1);
    expect(mocks.postAffiliateCommentOnPublishedAutoReview).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("requires a second stable Facebook-ready read before posting the comment", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T04:05:00.000Z"));
    const row = createPublishedReelRow();
    row.post.metadata.affiliateCommentReadySince = "2026-12-06T04:04:00.000Z";
    row.post.metadata.affiliateCommentCheckAttempt = 1;
    const db = createWorkerDb(row);
    mocks.getDb.mockResolvedValue(db);
    mocks.getFacebookReelStatus.mockResolvedValue({ status: { video_status: "ready", processing_progress: 100, publishing_phase: { publish_status: "published" } } });

    const result = await executeMarketplaceAutoReviewAffiliateCommentCheck({
      tenantId: "tenant-1",
      userId: 7,
      job: createReelCheckJob({ attempt: 1, readySince: "2026-12-06T04:04:00.000Z" }),
    });

    expect(result.status).toBe("published");
    expect(mocks.postAffiliateCommentOnPublishedAutoReview).toHaveBeenCalledTimes(1);
    expect(mocks.postAffiliateCommentOnPublishedAutoReview).toHaveBeenCalledWith(expect.objectContaining({
      postId: 42,
      confirmFacebookProcessingReady: true,
    }));
    expect(mocks.createControlPlaneJob).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("uses the first carousel photo when checking Photo Post readiness", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T04:05:00.000Z"));
    const row = createPublishedReelRow();
    row.post.metadata = {
      ...row.post.metadata,
      source: "marketplace_auto_review_photo_post",
      providerReceipt: { photoIds: ["photo-42", "photo-43"] },
      snapshot: { affiliateMode: "first_comment", targetPlatform: "facebook", affiliateUrl: "https://shop.example/item" },
      affiliateCommentCheckAttempt: 0,
    };
    const db = createWorkerDb(row);
    mocks.getDb.mockResolvedValue(db);
    mocks.readFacebookPagePhoto.mockResolvedValue({ page_story_id: "page_post_42", link: "https://facebook.com/post/42" });

    const result = await executeMarketplaceAutoReviewAffiliateCommentCheck({
      tenantId: "tenant-1",
      userId: 7,
      job: { ...createReelCheckJob({ attempt: 0, readySince: null }), format: "photo_post" },
    });

    expect(result.status).toBe("published");
    expect(mocks.readFacebookPagePhoto).toHaveBeenCalledTimes(1);
    expect(mocks.readFacebookPagePhoto).toHaveBeenCalledWith(expect.objectContaining({ photoId: "photo-42" }));
    expect(mocks.postAffiliateCommentOnPublishedAutoReview).toHaveBeenCalledWith(expect.objectContaining({ format: "photo_post" }));
    expect(mocks.createControlPlaneJob).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("waits until the scheduled publish time plus settle window before querying Facebook", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T04:05:00.000Z"));
    const row = createPublishedReelRow();
    row.post.scheduledAt = new Date("2026-12-06T05:00:00.000Z");
    const db = createWorkerDb(row);
    mocks.getDb.mockResolvedValue(db);

    const result = await executeMarketplaceAutoReviewAffiliateCommentCheck({
      tenantId: "tenant-1",
      userId: 7,
      job: createReelCheckJob({ attempt: 0, readySince: null, scheduledAt: "2026-12-06T05:00:00.000Z" }),
    });

    expect(result.status).toBe("waiting_for_facebook");
    expect(mocks.getFacebookReelStatus).not.toHaveBeenCalled();
    expect(mocks.postAffiliateCommentOnPublishedAutoReview).not.toHaveBeenCalled();
    expect(new Date(mocks.createControlPlaneJob.mock.calls[0][0].definition.scheduledAt))
      .toEqual(new Date("2026-12-06T05:05:00.000Z"));
    vi.useRealTimers();
  });
});

function createPublishedReelRow() {
  return {
    post: {
      id: 42,
      tenantId: "tenant-1",
      createdByUserId: 7,
      pageId: 3,
      status: "published",
      providerPostId: "page_post_42",
      publishedAt: new Date("2026-12-06T04:00:00.000Z"),
      scheduledAt: null,
      metadata: {
        source: "marketplace_auto_review_reels",
        autoReviewRunId: "run-42",
        intentHash: "a".repeat(64),
        externalVideoId: "video-42",
        finishResponse: { success: true, post_id: "page_post_42" },
        snapshot: { affiliateMode: "first_comment", targetPlatform: "facebook", affiliateUrl: "https://shop.example/item" },
        affiliateCommentStatus: "waiting_for_facebook",
        affiliateLinkStatus: "comment_waiting_for_facebook",
        affiliateCommentCheckAttempt: 0,
      },
    },
    page: {
      id: 3,
      tenantId: "tenant-1",
      providerPageId: "page-3",
      status: "active",
      selectedForPublishing: true,
      encryptedPageAccessToken: "encrypted-page-token",
      tokenExpiresAt: null,
    },
    connection: {
      tenantId: "tenant-1",
      userId: 7,
      provider: "meta",
      status: "active",
      grantedScopes: ["pages_manage_engagement"],
      metadata: { permissionVerificationStatus: "verified" },
    },
  };
}

function createWorkerDb(row: ReturnType<typeof createPublishedReelRow>) {
  const query = {
    from: vi.fn(() => query),
    innerJoin: vi.fn(() => query),
    where: vi.fn(() => query),
    limit: vi.fn().mockResolvedValue([row]),
  };
  return {
    select: vi.fn(() => query),
    update: vi.fn(() => ({
      set: vi.fn((values: Record<string, unknown>) => ({
        where: vi.fn(async () => {
          if (values.metadata) row.post.metadata = values.metadata as typeof row.post.metadata;
          return [];
        }),
      })),
    })),
  };
}

function createReelCheckJob(input: {
  attempt: number;
  readySince: string | null;
  scheduledAt?: string | null;
}) {
  return {
    postId: 42,
    format: "reels" as const,
    runId: "run-42",
    intentHash: "a".repeat(64),
    attempt: input.attempt,
    startedAt: "2026-12-06T04:05:00.000Z",
    scheduledAt: input.scheduledAt ?? null,
    publishedAt: "2026-12-06T04:00:00.000Z",
    readySince: input.readySince,
  };
}
