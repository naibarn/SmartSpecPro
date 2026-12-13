import { describe, expect, it } from "vitest";

import {
  buildSocialGrowthDiagnostics,
  buildSocialGrowthAgeWindowPerformance,
  buildSocialGrowthCsvPerformanceReport,
  buildSocialGrowthPerformanceCohorts,
  summarizeSocialGrowthCsvPerformance,
} from "./performanceWindows";
import type {
  SocialGrowthAgeWindowPerformance,
  SocialGrowthMetric,
  SocialGrowthPerformanceCohort,
} from "../../../shared/socialGrowth";

function diagnosticMetric(
  median: number | null,
  sampleCount: number,
  source = "social_post_metric_observations.meta_api_age_checkpoint_7d"
): SocialGrowthMetric {
  return {
    value: median,
    median,
    minimum: median,
    maximum: median,
    availability: median === null ? "unavailable" : "available",
    sampleCount,
    source,
  };
}

describe("Social Growth audience performance windows", () => {
  it("builds evidence-linked facts and non-causal diagnostics with sample coverage", () => {
    const window: SocialGrowthAgeWindowPerformance = {
      targetAgeDays: 7,
      commentAttribution: "provider_aggregate_unattributed",
      minAgeHours: 144,
      maxAgeHours: 192,
      eligiblePosts: 4,
      snapshotPosts: 2,
      capturedAt: {
        from: "2026-12-01T00:00:00.000Z",
        to: "2026-12-02T00:00:00.000Z",
      },
      metrics: {
        views: diagnosticMetric(80, 2),
        likes: diagnosticMetric(4, 2),
        comments: diagnosticMetric(null, 0),
        shares: diagnosticMetric(null, 0),
      },
    };
    const cohort = (
      value: string,
      provenance: SocialGrowthPerformanceCohort["provenance"],
      median: number,
      sampleCount = 3
    ): SocialGrowthPerformanceCohort => ({
      dimension: "format",
      value,
      provenance,
      targetAgeDays: 7,
      eligiblePosts: 4,
      snapshotPosts: sampleCount,
      coverage: sampleCount / 4,
      metrics: {
        views: diagnosticMetric(median, sampleCount),
        likes: diagnosticMetric(4, sampleCount),
        comments: diagnosticMetric(null, 0),
        shares: diagnosticMetric(null, 0),
      },
    });
    const diagnostics = buildSocialGrowthDiagnostics({
      audiencePerformanceWindows: [window],
      performanceCohorts: [
        cohort("video", "source_fact", 120),
        cohort("photo", "source_fact", 30),
        cohort("tea tips", "hypothesis", 0, 1),
      ],
    });

    const coverageFact = diagnostics.observedFacts.find(
      fact => fact.evidence.metric === "checkpoint_observation_coverage"
    );
    const videoViewsFact = diagnostics.observedFacts.find(
      fact =>
        fact.evidence.dimension === "format" &&
        fact.evidence.cohortValue === "video" &&
        fact.evidence.metric === "median_views"
    );
    expect(diagnostics.availability).toBe("partial");
    expect(coverageFact).toMatchObject({
      statement: expect.stringContaining(
        "2 of 4 eligible posts (50% coverage)"
      ),
      evidence: { sampleCount: 2, eligibleCount: 4, coverage: 0.5 },
    });
    expect(videoViewsFact).toMatchObject({
      statement: expect.stringContaining("120 (3/4; 75% metric coverage)"),
      evidence: {
        source: "social_post_metric_observations.meta_api_age_checkpoint_7d",
        provenance: "source_fact",
        sampleCount: 3,
        eligibleCount: 4,
        coverage: 0.75,
      },
    });
    expect(diagnostics.hypotheses).toEqual([
      expect.objectContaining({
        statement: expect.stringContaining("unverified"),
        confidence: "low",
      }),
    ]);
    expect(diagnostics.recommendations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          statement: expect.stringContaining("does not establish causation"),
          evidenceFactIds: expect.arrayContaining([
            expect.stringContaining("video"),
            expect.stringContaining("photo"),
          ]),
        }),
      ])
    );
  });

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

  it("builds a separate 72h age window for weekly planning evidence", () => {
    const asOf = new Date("2026-12-10T12:00:00.000Z");
    const windows = buildSocialGrowthAgeWindowPerformance(
      [{ providerPostId: "post-72h", publishedAt: "2026-12-07T12:00:00.000Z" }],
      [
        {
          providerPostId: "post-72h",
          publishedAt: "2026-12-07T12:00:00.000Z",
          capturedAt: "2026-12-10T12:00:00.000Z",
          ageCheckpoint: "72h",
          metrics: { post_media_view: { value: 75, status: "available" } },
        },
      ],
      asOf
    );

    expect(windows.find(window => window.targetAgeDays === 3)).toMatchObject({
      targetAgeDays: 3,
      minAgeHours: 71,
      maxAgeHours: 73,
      eligiblePosts: 1,
      snapshotPosts: 1,
      metrics: { views: { median: 75, sampleCount: 1 } },
    });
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

  it("builds a per-post CSV report and format cohorts with source coverage", () => {
    const report = buildSocialGrowthCsvPerformanceReport([
      {
        providerPostId: "post-story",
        importedAt: "2026-12-10T00:00:00.000Z",
        sourceFileName: "page.csv",
        sourceFileDigest: "digest-1",
        sourceDefinition: {
          contentText: "Episode 47 #ละคร #ละคร #น่ารัก",
          contentType: "reel",
          publishedAt: "2026-12-01T00:00:00.000Z",
          permalink: "https://www.facebook.com/page/posts/post-story",
        },
        metrics: {
          lifetimeViews: {
            canonicalName: "views",
            rawHeader: "Lifetime Views",
            value: 917,
            unit: "views",
            period: "lifetime",
            status: "available",
          },
          follows: {
            canonicalName: "follows",
            rawHeader: "New Follows",
            value: 1,
            unit: "count",
            period: "lifetime",
            status: "available",
          },
        },
      },
      {
        providerPostId: "post-product",
        importedAt: "2026-12-10T00:00:00.000Z",
        sourceFileName: "page.csv",
        sourceFileDigest: "digest-1",
        sourceDefinition: {
          contentText: "Head to toe cleanser #ละคร",
          contentType: "reel",
          publishedAt: "2026-12-02T00:00:00.000Z",
        },
        metrics: {
          lifetimeViews: {
            canonicalName: "views",
            rawHeader: "Lifetime Views",
            value: 251,
            unit: "views",
            period: "lifetime",
            status: "available",
          },
          follows: {
            canonicalName: "follows",
            rawHeader: "New Follows",
            value: 0,
            unit: "count",
            period: "7d",
            status: "available",
          },
        },
      },
    ]);

    expect(report.importedPosts).toBe(2);
    expect(report.posts[0]).toMatchObject({
      providerPostId: "post-story",
      title: "Episode 47 #ละคร #ละคร #น่ารัก",
      permalink: "https://www.facebook.com/page/posts/post-story",
      metrics: { views: { value: 917, period: "lifetime" } },
    });
    expect(report.contentTypeCohorts).toHaveLength(1);
    expect(report.contentTypeCohorts[0]).toMatchObject({
      contentType: "reel",
      postCount: 2,
      metrics: { views: [{ median: 584, sampleCount: 2, eligibleCount: 2 }] },
    });
    expect(report.captionPosts).toBe(2);
    expect(report.hashtagCohorts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          hashtag: "ละคร",
          postCount: 2,
          followsPer1000Views: [
            expect.objectContaining({
              median: expect.closeTo(1000 / 917),
              sampleCount: 1,
              eligibleCount: 2,
              unit: "follows/1,000 views",
              period: "lifetime",
            }),
          ],
          metrics: expect.objectContaining({
            views: expect.arrayContaining([
              expect.objectContaining({ median: 584, sampleCount: 2 }),
            ]),
          }),
        }),
      ])
    );
    expect(report.hashtagCohorts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ hashtag: "น่ารัก", postCount: 1 }),
      ])
    );
    expect(report.sourceFiles).toEqual([
      expect.objectContaining({
        name: "page.csv",
        rows: 2,
        digest: "digest-1",
      }),
    ]);
  });
});
