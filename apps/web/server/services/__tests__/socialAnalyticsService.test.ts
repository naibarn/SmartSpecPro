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
      conceptId: null,
      planRevision: null,
      openingHookMechanism: null,
      openingHookIntensity: null,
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

describe("three-second observation", () => {
  it("uses only matching valid starts and reached counts", async () => {
    const { threeSecondRate } = await import("../socialAnalyticsService");
    const metric = (canonicalName: string, value: number, period = "lifetime") => ({ canonicalName, value, period, status: "available" });
    const counts = { a: metric("eligible_starts", 100), b: metric("starts_reached_3_seconds", 60) };
    expect(threeSecondRate(counts)).toBe(60);
    expect(threeSecondRate({ ...counts, b: metric("starts_reached_3_seconds", 101) })).toBeNull();
    expect(threeSecondRate({ ...counts, a: metric("eligible_starts", 0) })).toBeNull();
    expect(threeSecondRate({ ...counts, b: metric("starts_reached_3_seconds", -1) })).toBeNull();
    expect(threeSecondRate({ ...counts, b: metric("starts_reached_3_seconds", 60, "day") })).toBeNull();
    expect(threeSecondRate({ a: metric("views", 100), b: counts.b })).toBeNull();
  });
});


describe("published opening hook attribution", () => {
  it("uses only the selected concept in the persisted plan", async () => {
    const { buildMarketplaceAutoReviewCreativeAttribution } = await import("../marketplaceAutoReviewCreativeAttribution");
    const plan = { planRevision: 4, selectedConceptId: "chosen", conceptOptions: [
      { conceptId: "old", openingHook: { mechanism: "old", resolvedIntensity: "low" } },
      { conceptId: "chosen", openingHook: { mechanism: "reveal", resolvedIntensity: "high" } },
    ] };
    expect(buildMarketplaceAutoReviewCreativeAttribution({ stagedPipeline: { planView: plan } })).toMatchObject({ conceptId: "chosen", planRevision: 4, openingHookMechanism: "reveal", openingHookIntensity: "high" });
    expect(buildMarketplaceAutoReviewCreativeAttribution({ stagedPipeline: { planView: { ...plan, selectedConceptId: "missing" } } })).not.toHaveProperty("openingHookMechanism");
    expect(buildMarketplaceAutoReviewCreativeAttribution({ stagedPipeline: { planView: { planRevision: 5, openingHook: { mechanism: "direct", resolvedIntensity: "low" } } } })).toMatchObject({ planRevision: 5, openingHookMechanism: "direct", openingHookIntensity: "low" });
  });
});

describe("comparable opening hook observations", () => {
  it("weights counts, separates traffic and deduplicates cumulative snapshots", async () => {
    const { aggregateHookObservations } = await import("../socialAnalyticsService");
    const make = (id: string, starts: number, reached: number, traffic = "organic", hour = 24) => ({
      provider_post_id: id,
      metadata: { creativeAttribution: { openingHookMechanism: "reveal", openingHookIntensity: "high", format: "reel", durationSeconds: 20 } },
      metrics: { a: { canonicalName: "eligible_starts", status: "available", period: "lifetime", value: starts }, b: { canonicalName: "starts_reached_3_seconds", status: "available", period: "lifetime", value: reached } },
      raw_source_values: { metric_version_4: "1", observation_window_5: "24h", traffic_type_6: traffic, content_category_7: "beauty" },
      captured_at: new Date(`2026-12-02T${String(hour).padStart(2, "0")}:00:00Z`.replace("T24:", "T00:")),
      post_age_seconds: 86400,
    });
    const a = make("a", 100, 50);
    const b = make("b", 900, 90);
    const paid = make("c", 100, 80, "paid");
    const groups = aggregateHookObservations([a, a, b, paid, { ...b, provider_post_id: "bad", post_age_seconds: 2 }]);
    expect(groups).toHaveLength(2);
    expect(groups.find(group => group.traffic === "organic")).toMatchObject({ posts: 2, starts: 1000 });
    expect(groups.find(group => group.traffic === "organic")?.rate).toBeCloseTo(14);
    expect(groups.find(group => group.traffic === "paid")).toMatchObject({ posts: 1, rate: 80 });
    expect(aggregateHookObservations([{ ...a, raw_source_values: {} }])).toEqual([]);
  });
});
