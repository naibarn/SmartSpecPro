import { describe, expect, it } from "vitest";

import {
  buildSocialCreativeAttribution,
  classifySocialAnalyticsAgeCheckpointAttempt,
  compareSocialMetric,
  defaultSocialAnalyticsDateRange,
  isSocialAnalyticsAgeCheckpointWithinWindow,
  mergeSocialAnalyticsAgeCheckpointMetrics,
  resolveSocialAnalyticsAgeCheckpoint,
  shouldRetrySocialAnalyticsAgeCheckpointObservation,
} from "../socialAnalyticsService";

describe("social analytics metric helpers", () => {
  it("compares the selected period to the previous value", () => {
    expect(compareSocialMetric(120, 100)).toEqual({
      current: 120,
      previous: 100,
      changePercent: 20,
    });
    expect(compareSocialMetric(80, 100).changePercent).toBe(-20);
  });

  it("does not invent a percentage without a nonzero previous baseline", () => {
    expect(compareSocialMetric(0, 0).changePercent).toBeNull();
    expect(compareSocialMetric(12, null).changePercent).toBeNull();
    expect(compareSocialMetric(null, 10).changePercent).toBeNull();
  });

  it("sets the rolling default range to 90 calendar days", () => {
    expect(
      defaultSocialAnalyticsDateRange(new Date("2026-12-01T08:00:00.000Z"))
    ).toEqual({
      dateFrom: "2026-09-03",
      dateTo: "2026-12-01",
    });
  });

  it("assigns only supported age windows and honors their tolerance", () => {
    expect(resolveSocialAnalyticsAgeCheckpoint(60 * 60)).toBe("1h");
    expect(resolveSocialAnalyticsAgeCheckpoint(30 * 60)).toBe("1h");
    expect(
      resolveSocialAnalyticsAgeCheckpoint(60 * 60 + 30 * 60 + 1)
    ).toBeNull();
    expect(resolveSocialAnalyticsAgeCheckpoint(30 * 24 * 60 * 60)).toBe("30d");
    expect(resolveSocialAnalyticsAgeCheckpoint(-1)).toBeNull();
  });

  it("retries failed or missing age metrics within a bounded window", () => {
    const capturedAt = "2026-12-13T01:00:00.000Z";
    const metrics = {
      post_media_view: { value: null, status: "failed" },
      comments_count: { value: null, status: "missing" },
    };
    const sourceDefinition = {
      attemptNumber: 1,
      attemptState: "retryable",
    };

    expect(classifySocialAnalyticsAgeCheckpointAttempt(metrics, 1)).toBe(
      "retryable"
    );
    expect(
      shouldRetrySocialAnalyticsAgeCheckpointObservation({
        capturedAt,
        metrics,
        sourceDefinition,
        now: new Date("2026-12-13T01:05:00.000Z"),
      })
    ).toBe(false);
    expect(
      shouldRetrySocialAnalyticsAgeCheckpointObservation({
        capturedAt,
        metrics,
        sourceDefinition,
        now: new Date("2026-12-13T01:11:00.000Z"),
      })
    ).toBe(true);
    expect(
      shouldRetrySocialAnalyticsAgeCheckpointObservation({
        capturedAt,
        metrics,
        sourceDefinition: { ...sourceDefinition, attemptNumber: 3 },
        now: new Date("2026-12-13T02:00:00.000Z"),
      })
    ).toBe(false);
    expect(classifySocialAnalyticsAgeCheckpointAttempt(metrics, 3)).toBe(
      "exhausted"
    );
    expect(classifySocialAnalyticsAgeCheckpointAttempt({}, 1)).toBe(
      "retryable"
    );
  });

  it("treats true zero and terminal capability states as settled", () => {
    expect(
      classifySocialAnalyticsAgeCheckpointAttempt({
        post_media_view: { value: 0, status: "available" },
        comments_count: { value: null, status: "unsupported" },
      })
    ).toBe("complete");
    expect(
      shouldRetrySocialAnalyticsAgeCheckpointObservation({
        capturedAt: "2026-12-13T01:00:00.000Z",
        metrics: { views: { value: 0, status: "available" } },
        sourceDefinition: { attemptNumber: 1, attemptState: "complete" },
        now: new Date("2026-12-13T02:00:00.000Z"),
      })
    ).toBe(false);
    expect(
      classifySocialAnalyticsAgeCheckpointAttempt({
        post_media_view: { value: null, status: "permission_denied" },
      })
    ).toBe("terminal");
  });

  it("keeps earlier available metric values when a retry is incomplete", () => {
    expect(
      mergeSocialAnalyticsAgeCheckpointMetrics(
        {
          post_media_view: {
            value: 0,
            status: "available",
            lastSuccessfulAt: "2026-12-13T01:00:00.000Z",
          },
          comments_count: { value: null, status: "missing" },
        },
        {
          post_media_view: {
            value: null,
            status: "failed",
            lastAttemptedAt: "2026-12-13T01:11:00.000Z",
            errorCode: "meta_1",
          },
          comments_count: { value: 4, status: "available" },
        }
      )
    ).toEqual({
      post_media_view: {
        value: 0,
        status: "available",
        lastSuccessfulAt: "2026-12-13T01:00:00.000Z",
        latestAttemptStatus: "failed",
        latestAttemptedAt: "2026-12-13T01:11:00.000Z",
        latestAttemptErrorCode: "meta_1",
      },
      comments_count: { value: 4, status: "available" },
    });
  });

  it("rejects a delayed capture outside the requested post-age window", () => {
    expect(
      isSocialAnalyticsAgeCheckpointWithinWindow({
        publishedAt: "2026-12-13T00:00:00.000Z",
        capturedAt: "2026-12-13T01:30:00.000Z",
        ageCheckpoint: "1h",
      })
    ).toBe(true);
    expect(
      isSocialAnalyticsAgeCheckpointWithinWindow({
        publishedAt: "2026-12-13T00:00:00.000Z",
        capturedAt: "2026-12-13T01:30:01.000Z",
        ageCheckpoint: "1h",
      })
    ).toBe(false);
  });

  it("keeps creative attribution source-bound and reports unavailable metrics", () => {
    expect(
      buildSocialCreativeAttribution({
        socialPostId: 14,
        providerPostId: "facebook-post-14",
        metadata: {
          source: "marketplace_auto_review_photo_post",
          autoReviewRunId: "run-14",
          publicationFormat: "facebook_photo_post",
          selectedPhotoVariant: "lifestyle",
          creativeAttribution: {
            format: "product_faq",
            hook: "product_question",
          },
          violationFeedback: [
            {
              source: "platform",
              category: "policy",
              reportedAt: "2026-12-01T00:00:00.000Z",
            },
          ],
        },
        metrics: { views: 100, likes: 8, comments: null, shares: 2 },
      })
    ).toEqual({
      socialPostId: 14,
      providerPostId: "facebook-post-14",
      runId: "run-14",
      variant: "lifestyle",
      format: "product_faq",
      hook: "product_question",
      metrics: { views: 100, likes: 8, comments: null, shares: 2 },
      metricCoverage: {
        available: ["views", "likes", "shares"],
        unavailable: [
          "comments",
          "reach",
          "impressions",
          "watchTime",
          "retention",
          "ctr",
          "conversions",
          "revenue",
        ],
      },
      violationFeedback: {
        count: 1,
        platformCount: 1,
        userEvidenceCount: 0,
      },
    });
  });
});
