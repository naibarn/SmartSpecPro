import { describe, expect, it } from "vitest";

import {
  buildSocialGrowthAgeWindowPerformance,
  buildSocialGrowthPerformanceCohorts,
  summarizeSocialGrowthCsvPerformance,
} from "./performanceWindows";

describe("Social Growth audience performance windows", () => {
  it("uses only source-bound age checkpoints, preserves zero and reports median with coverage", () => {
    const asOf = new Date("2026-12-10T00:00:00.000Z");
    const posts = [
      { providerPostId: "post-a", publishedAt: "2026-12-09T00:00:00.000Z" },
      { providerPostId: "post-b", publishedAt: "2026-12-09T00:00:00.000Z" },
      { providerPostId: "post-c", publishedAt: "2026-12-09T00:00:00.000Z" },
      { providerPostId: "too-new", publishedAt: "2026-12-09T20:00:00.000Z" },
    ];
    const observation = (
      providerPostId: string,
      ageCheckpoint: string,
      capturedAt: string,
      views: number | null,
      likes: number | null
    ) => ({
      providerPostId,
      publishedAt: "2026-12-09T00:00:00.000Z",
      capturedAt,
      ageCheckpoint,
      metrics: {
        post_media_view: {
          value: views,
          status: views === null ? "missing" : "available",
        },
        post_reactions_like_total: {
          value: likes,
          status: likes === null ? "missing" : "available",
        },
        comments_count: { value: null, status: "missing" },
        shares_count: { value: null, status: "missing" },
      },
    });
    const windows = buildSocialGrowthAgeWindowPerformance(
      posts,
      [
        observation("post-a", "1h", "2026-12-09T01:00:00.000Z", 999, 90),
        observation("post-a", "24h", "2026-12-10T00:00:00.000Z", 10, 8),
        observation("post-b", "24h", "2026-12-10T00:00:00.000Z", 12, 0),
        observation("post-c", "24h", "2026-12-10T00:00:00.000Z", 1_000, 2),
        observation("too-new", "24h", "2026-12-10T00:00:00.000Z", 500, 3),
      ],
      asOf
    );

    expect(windows[0]).toMatchObject({
      targetAgeDays: 1,
      commentAttribution: "provider_aggregate_unattributed",
      eligiblePosts: 3,
      snapshotPosts: 3,
      capturedAt: {
        from: "2026-12-10T00:00:00.000Z",
        to: "2026-12-10T00:00:00.000Z",
      },
      metrics: {
        views: {
          value: 340.6666666666667,
          median: 12,
          minimum: 10,
          maximum: 1_000,
          availability: "available",
          sampleCount: 3,
        },
        likes: {
          value: 10 / 3,
          median: 2,
          availability: "available",
          sampleCount: 3,
        },
        comments: { value: null, availability: "unavailable", sampleCount: 0 },
      },
    });
    expect(windows[1].metrics.views).toMatchObject({
      value: null,
      availability: "unavailable",
      sampleCount: 0,
    });
  });

  it("compares cohorts at matching age checkpoints and keeps provenance separate", () => {
    const asOf = new Date("2026-12-10T12:00:00.000Z");
    const posts = [
      {
        providerPostId: "post-a",
        publishedAt: "2026-12-09T12:00:00.000Z",
        dimensions: [
          {
            dimension: "format",
            value: "video",
            provenance: "source_fact" as const,
          },
          {
            dimension: "topic",
            value: "tea",
            provenance: "hypothesis" as const,
          },
        ],
      },
      {
        providerPostId: "post-b",
        publishedAt: "2026-12-09T12:00:00.000Z",
        dimensions: [
          {
            dimension: "format",
            value: "video",
            provenance: "source_fact" as const,
          },
          {
            dimension: "topic",
            value: "tea",
            provenance: "hypothesis" as const,
          },
        ],
      },
    ];
    const cohorts = buildSocialGrowthPerformanceCohorts(
      posts,
      [
        {
          providerPostId: "post-a",
          publishedAt: "2026-12-09T12:00:00.000Z",
          capturedAt: "2026-12-10T12:00:00.000Z",
          ageCheckpoint: "24h",
          metrics: { post_media_view: { value: 100, status: "available" } },
        },
      ],
      asOf
    );

    expect(cohorts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          dimension: "format",
          provenance: "source_fact",
          targetAgeDays: 1,
          eligiblePosts: 2,
          snapshotPosts: 1,
          coverage: 0.5,
          metrics: expect.objectContaining({
            views: expect.objectContaining({ value: 100, sampleCount: 1 }),
          }),
        }),
        expect.objectContaining({
          dimension: "topic",
          provenance: "hypothesis",
          targetAgeDays: 1,
          eligiblePosts: 2,
          snapshotPosts: 1,
        }),
      ])
    );
    expect(
      cohorts.some(
        cohort =>
          cohort.dimension === "format" && cohort.provenance === "hypothesis"
      )
    ).toBe(false);
  });

  it("caps values per dimension without dropping dimensions with fewer values", () => {
    const cohorts = buildSocialGrowthPerformanceCohorts(
      [
        {
          providerPostId: "post-a",
          publishedAt: "2026-12-09T12:00:00.000Z",
          dimensions: [
            { dimension: "format", value: "video", provenance: "source_fact" },
            ...Array.from({ length: 7 }, (_, index) => ({
              dimension: "seriesId",
              value: `series-${index}`,
              provenance: "source_fact" as const,
            })),
          ],
        },
      ],
      [],
      new Date("2026-12-10T12:00:00.000Z")
    );

    expect(
      cohorts.filter(cohort => cohort.dimension === "seriesId")
    ).toHaveLength(6);
    expect(cohorts.some(cohort => cohort.dimension === "format")).toBe(true);
  });

  it("keeps CSV metric periods separate and labels watch-time ratio as non-completion", () => {
    const result = summarizeSocialGrowthCsvPerformance(
      [
        {
          providerPostId: "post-a",
          importedAt: "2026-12-10T00:00:00.000Z",
          metrics: {
            views: {
              canonicalName: "views",
              rawHeader: "Lifetime views",
              value: 100,
              unit: "views",
              period: "lifetime",
              status: "available",
            },
            avg: {
              canonicalName: "average_watch_time",
              rawHeader: "Average watch time",
              value: 45,
              unit: "seconds_or_source_unit",
              period: "lifetime",
              status: "available",
            },
            duration: {
              canonicalName: "duration",
              rawHeader: "Duration",
              value: 30,
              unit: "seconds_or_source_unit",
              period: "unspecified",
              status: "available",
            },
            follows: {
              canonicalName: "follows",
              rawHeader: "Follows",
              value: 2,
              unit: "count",
              period: "lifetime",
              status: "available",
            },
          },
        },
        {
          providerPostId: "post-b",
          importedAt: "2026-12-10T00:00:00.000Z",
          metrics: {
            views: {
              canonicalName: "views",
              rawHeader: "Lifetime views",
              value: 0,
              unit: "views",
              period: "lifetime",
              status: "available",
            },
            avg: {
              canonicalName: "average_watch_time",
              rawHeader: "Average watch time",
              value: 10,
              unit: "seconds_or_source_unit",
              period: "lifetime",
              status: "available",
            },
            duration: {
              canonicalName: "duration",
              rawHeader: "Duration",
              value: 30,
              unit: "seconds_or_source_unit",
              period: "unspecified",
              status: "available",
            },
            follows: {
              canonicalName: "follows",
              rawHeader: "Follows",
              value: 9,
              unit: "count",
              period: "lifetime",
              status: "available",
            },
          },
        },
      ],
      2
    );

    expect(result.metrics.views).toHaveLength(1);
    expect(result.metrics.views?.[0]).toMatchObject({
      mean: 50,
      median: 50,
      sampleCount: 2,
      eligibleCount: 2,
      period: "lifetime",
    });
    expect(result.watchTimeToDurationRatio).toMatchObject({
      value: 0.9166666666666666,
      maximum: 1.5,
      source: expect.stringContaining("not completion rate"),
    });
    expect(result.followsPer1000Views).toMatchObject({
      value: 20,
      sampleCount: 1,
    });
    expect(result.nonFollowerShare).toMatchObject({
      value: null,
      availability: "unavailable",
    });
  });
});
