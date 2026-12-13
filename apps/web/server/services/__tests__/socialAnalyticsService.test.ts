import { describe, expect, it } from "vitest";

import {
  buildSocialCreativeAttribution,
  compareSocialMetric,
  defaultSocialAnalyticsDateRange,
  resolveSocialAnalyticsAgeCheckpoint,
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
