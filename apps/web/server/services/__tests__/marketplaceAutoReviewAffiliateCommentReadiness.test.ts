import { describe, expect, it } from "vitest";

import {
  AFFILIATE_COMMENT_MINIMUM_SETTLE_MS,
  AFFILIATE_COMMENT_PHOTO_POST_MINIMUM_SETTLE_MS,
  AFFILIATE_COMMENT_STABLE_READ_INTERVAL_MS,
  affiliateCommentDueAt,
  decideAffiliateCommentFollowup,
  isFacebookReelReadyForAffiliateComment,
  isReadinessStable,
} from "../marketplaceAutoReviewAffiliateCommentReadiness";

describe("Auto Review affiliate comment readiness", () => {
  it("does not treat Meta's accepted finish receipt as completed media processing", () => {
    expect(isFacebookReelReadyForAffiliateComment({
      status: { video_status: "processing", processing_progress: 42 },
      finishResponse: { success: true, post_id: "123_456" },
    })).toBe(false);
  });

  it("requires a known published post and fully processed video", () => {
    expect(isFacebookReelReadyForAffiliateComment({
      status: { video_status: "ready", processing_progress: 100, publishing_phase: { publish_status: "published" } },
      finishResponse: { success: true, post_id: "123_456" },
    })).toBe(true);
    expect(isFacebookReelReadyForAffiliateComment({
      status: { video_status: "ready", processing_progress: 100 },
      finishResponse: { success: true },
    })).toBe(false);
  });

  it("does not treat a completed encode as published before Meta confirms publication", () => {
    expect(isFacebookReelReadyForAffiliateComment({
      status: { video_status: "ready", processing_progress: 100 },
      finishResponse: { success: true, post_id: "123_456" },
    })).toBe(false);
  });

  it("accepts Meta's ready and published status when processing_progress is omitted", () => {
    expect(isFacebookReelReadyForAffiliateComment({
      status: {
        video_status: "ready",
        uploading_phase: { status: "complete" },
        publishing_phase: { status: "complete", publish_status: "published" },
      },
      finishResponse: { success: true, post_id: "123_456" },
    })).toBe(true);
  });

  it("schedules the first check after both the due time and a processing grace period", () => {
    const scheduledAt = new Date("2026-12-06T04:00:00.000Z");
    const publishedAt = new Date("2026-12-06T04:00:20.000Z");
    expect(affiliateCommentDueAt(scheduledAt, publishedAt)).toEqual(
      new Date(publishedAt.getTime() + AFFILIATE_COMMENT_MINIMUM_SETTLE_MS),
    );
  });

  it("uses a one-second delay for photos while keeping the Reel grace period", () => {
    const scheduledAt = new Date("2026-12-06T04:00:00.000Z");
    const publishedAt = new Date("2026-12-06T04:00:20.000Z");
    expect(affiliateCommentDueAt(scheduledAt, publishedAt, "reels")).toEqual(
      new Date(publishedAt.getTime() + AFFILIATE_COMMENT_MINIMUM_SETTLE_MS),
    );
    expect(affiliateCommentDueAt(scheduledAt, publishedAt, "photo_post")).toEqual(
      new Date(publishedAt.getTime() + AFFILIATE_COMMENT_PHOTO_POST_MINIMUM_SETTLE_MS),
    );
  });

  it("requires readiness to remain true across separated reads", () => {
    const readySince = new Date("2026-12-06T04:00:00.000Z");
    expect(isReadinessStable(readySince, new Date(readySince.getTime() + AFFILIATE_COMMENT_STABLE_READ_INTERVAL_MS - 1))).toBe(false);
    expect(isReadinessStable(readySince, new Date(readySince.getTime() + AFFILIATE_COMMENT_STABLE_READ_INTERVAL_MS))).toBe(true);
  });

  it("defers a scheduled post's affiliate comment until after its due time and processing grace", () => {
    const scheduledAt = new Date("2026-12-06T04:00:00.000Z");
    const publishedAt = new Date("2026-12-06T04:00:20.000Z");
    const now = new Date("2026-12-06T04:02:00.000Z");
    expect(decideAffiliateCommentFollowup({
      now,
      scheduledAt,
      publishedAt,
      startedAt: publishedAt,
      readySince: null,
      attempt: 0,
      providerReady: true,
    })).toEqual({
      action: "wait",
      nextCheckAt: affiliateCommentDueAt(scheduledAt, publishedAt),
      readySince: null,
    });
  });

  it("polls again instead of commenting while the provider still reports processing", () => {
    const now = new Date("2026-12-06T04:10:00.000Z");
    expect(decideAffiliateCommentFollowup({
      now,
      scheduledAt: null,
      publishedAt: now,
      startedAt: now,
      readySince: null,
      attempt: 2,
      providerReady: false,
    })).toMatchObject({ action: "wait", readySince: null });
  });

  it("requires a second separated ready read before allowing the comment", () => {
    const readySince = new Date("2026-12-06T04:10:00.000Z");
    const now = new Date(readySince.getTime() + AFFILIATE_COMMENT_STABLE_READ_INTERVAL_MS);
    expect(decideAffiliateCommentFollowup({
      now,
      scheduledAt: null,
      publishedAt: new Date(now.getTime() - AFFILIATE_COMMENT_MINIMUM_SETTLE_MS),
      startedAt: new Date(now.getTime() - AFFILIATE_COMMENT_MINIMUM_SETTLE_MS),
      readySince,
      attempt: 2,
      providerReady: true,
    })).toEqual({ action: "post_comment", nextCheckAt: null, readySince });
  });

  it("allows a photo comment on its first published and visible status read", () => {
    const publishedAt = new Date("2026-12-06T04:00:00.000Z");
    const now = new Date(publishedAt.getTime() + AFFILIATE_COMMENT_PHOTO_POST_MINIMUM_SETTLE_MS);
    expect(decideAffiliateCommentFollowup({
      format: "photo_post",
      now,
      scheduledAt: null,
      publishedAt,
      startedAt: now,
      readySince: null,
      attempt: 0,
      providerReady: true,
    })).toEqual({ action: "post_comment", nextCheckAt: null, readySince: null });
  });
});
