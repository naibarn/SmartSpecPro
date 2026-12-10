import { describe, expect, it } from "vitest";

import { buildSocialGrowthAgeWindowPerformance } from "./performanceWindows";

describe("Social Growth audience performance windows", () => {
  it("compares observations captured at explicit post ages and keeps absent metrics unknown", () => {
    const asOf = new Date("2026-12-10T00:00:00.000Z");
    const posts = [
      { providerPostId: "post-a", publishedAt: "2026-12-09T00:00:00.000Z" },
      { providerPostId: "post-b", publishedAt: "2026-12-09T00:00:00.000Z" },
      { providerPostId: "too-new", publishedAt: "2026-12-09T20:00:00.000Z" },
    ];
    const windows = buildSocialGrowthAgeWindowPerformance(
      posts,
      [
        {
          providerPostId: "post-a",
          publishedAt: posts[0].publishedAt,
          capturedAt: "2026-12-10T00:00:00.000Z",
          views: 120,
          likes: 8,
          comments: 2,
          shares: 1,
        },
        {
          providerPostId: "post-a",
          publishedAt: posts[0].publishedAt,
          capturedAt: "2026-12-10T01:00:00.000Z",
          views: 999,
          likes: 9,
          comments: 3,
          shares: 1,
        },
        {
          providerPostId: "post-b",
          publishedAt: posts[1].publishedAt,
          capturedAt: "2026-12-10T00:00:00.000Z",
          views: null,
          likes: 0,
          comments: null,
          shares: null,
        },
      ],
      asOf
    );

    expect(windows[0]).toMatchObject({
      targetAgeDays: 1,
      commentAttribution: "provider_aggregate_unattributed",
      eligiblePosts: 2,
      snapshotPosts: 2,
      capturedAt: {
        from: "2026-12-10T00:00:00.000Z",
        to: "2026-12-10T00:00:00.000Z",
      },
      metrics: {
        views: { value: 120, availability: "partial", sampleCount: 1 },
        likes: { value: 4, availability: "available", sampleCount: 2 },
      },
    });
    expect(windows[1].metrics.views).toMatchObject({
      value: null,
      availability: "unavailable",
      sampleCount: 0,
    });
    expect(windows[2].metrics.likes).toMatchObject({
      value: null,
      availability: "unavailable",
      sampleCount: 0,
    });
  });
});
