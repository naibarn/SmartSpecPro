import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import * as tables from "../../../drizzle/schema";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  listPages: vi.fn(),
}));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../socialAnalyticsService", () => ({
  listSocialAnalyticsPages: mocks.listPages,
}));

import {
  getSocialGrowthOverview,
  getSocialGrowthPage,
} from "../socialGrowthService";

type Table = object;

function createDb(
  rowsByTable: Map<Table, unknown[][]>,
  whereConditionsByTable?: Map<Table, unknown[]>,
  keywordSnapshotRows: unknown[] = []
) {
  const db: any = {
    execute: vi.fn(async () => keywordSnapshotRows),
    select: vi.fn((projection: Record<string, unknown> = {}) => {
      let selectedTable: Table | undefined;
      const query: any = {};
      query.from = vi.fn((table: Table) => {
        selectedTable = table;
        return query;
      });
      query.where = vi.fn((condition: unknown) => {
        if (selectedTable && whereConditionsByTable) {
          const conditions = whereConditionsByTable.get(selectedTable) ?? [];
          conditions.push(condition);
          whereConditionsByTable.set(selectedTable, conditions);
        }
        return query;
      });
      query.orderBy = vi.fn(() => query);
      query.groupBy = vi.fn(() => query);
      query.limit = vi.fn(() => query);
      query.then = (
        resolve: (value: unknown[]) => unknown,
        reject: (reason?: unknown) => unknown
      ) => {
        if (selectedTable === tables.socialPages) {
          const rows =
            "pageName" in projection
              ? [
                  {
                    id: 7,
                    pageName: "Tea Page",
                    pageCategory: "Kitchen",
                    metadata: { timezone: "Asia/Bangkok" },
                  },
                ]
              : [{ id: 7, metadata: { timezone: "Asia/Bangkok" } }];
          return Promise.resolve(rows).then(resolve, reject);
        }
        const isPublishedPostCount =
          selectedTable === tables.socialPosts && "count" in projection;
        const queue = selectedTable
          ? rowsByTable.get(selectedTable)
          : undefined;
        const rows = isPublishedPostCount
          ? [{ count: 1 }]
          : (queue?.shift() ?? []);
        return Promise.resolve(rows).then(resolve, reject);
      };
      return query;
    }),
  };
  return db;
}

function createFixtureDb(strategyRows?: unknown[][]) {
  const now = new Date("2026-12-10T12:00:00.000Z");
  const publishedAt = new Date("2026-12-08T10:00:00.000Z");
  const postMetadata = {
    autoReviewRunId: "run-1",
    contentMode: "product_inspired",
    reviewFormat: "drama_tie_in",
    contentTopic: "Tea brewing routine",
    contentKeywords: ["tea maker review"],
    contentAngle: "Morning routine",
    emotionalTone: "warm_honest",
    storyStructure: "problem_solution",
    characterReferences: ["host-1"],
    contentProvenance: {
      contentTopic: "source_fact",
      contentKeywords: "user_override",
      contentAngle: "source_fact",
    },
  };
  const post = {
    id: 100,
    tenantId: "tenant-a",
    pageId: 7,
    providerPostId: "fb-post-1",
    status: "published",
    contentText: "How I make tea #teatime",
    contentLink: null,
    mediaRefs: ["asset-1"],
    scheduledAt: null,
    publishedAt,
    approvedByUserId: null,
    metadata: postMetadata,
    createdAt: publishedAt,
    updatedAt: now,
  };
  const unlinkedPost = {
    ...post,
    id: 99,
    providerPostId: null,
    contentText: "Unlinked publication",
    mediaRefs: [],
    publishedAt: new Date("2026-12-09T10:00:00.000Z"),
    createdAt: new Date("2026-12-09T10:00:00.000Z"),
    metadata: { contentTopic: "Unverified topic" },
  };
  const snapshot = {
    pageId: 7,
    providerPostId: "fb-post-1",
    snapshotDate: "2026-12-10",
    publishedAt,
    views: 120,
    likes: 10,
    comments: 3,
    shares: 2,
    capturedAt: now,
    mediaType: "video",
    count: 1,
    lastCapturedAt: now,
  };
  const daily = {
    pageId: 7,
    metricDate: "2026-12-10",
    views: 100,
    likes: 8,
    engagements: 15,
    follows: 2,
    capturedAt: now,
    count: 1,
    firstDate: "2026-12-10",
    lastCapturedAt: now,
  };
  const csvObservation = {
    providerPostId: "fb-post-1",
    sourceType: "meta_csv",
    captureKind: "import",
    ageCheckpoint: null,
    capturedAt: new Date("2026-12-10T09:00:00.000Z"),
    importedAt: new Date("2026-12-10T09:00:00.000Z"),
    sourceFileDigest: "tea-export-digest",
    sourceFileName: "tea-export.csv",
    sourceDefinition: {
      contentText: "How I make tea",
      contentType: "reel",
      publishedAt: publishedAt.toISOString(),
      permalink: "https://www.facebook.com/page/posts/fb-post-1",
    },
    metrics: {
      engagements: {
        canonicalName: "engagements",
        rawHeader: "การโต้ตอบ",
        value: 1,
        unit: "count",
        period: "lifetime",
        status: "available",
      },
      views: {
        canonicalName: "views",
        rawHeader: "ยอดดู",
        value: 102,
        unit: "views",
        period: "lifetime",
        status: "available",
      },
      revenue: {
        canonicalName: "revenue",
        rawHeader: "Revenue THB",
        value: 150,
        unit: "THB",
        period: "lifetime",
        status: "available",
      },
      monetizationRevenue: {
        canonicalName: "content_monetization_revenue",
        rawHeader: "การสร้างรายได้จากเนื้อหา (USD)",
        value: 45,
        unit: "USD",
        period: "lifetime",
        status: "available",
      },
      watch: {
        canonicalName: "average_watch_time",
        rawHeader: "Average watch time",
        value: 45,
        unit: "seconds_or_source_unit",
        period: "lifetime",
        status: "available",
      },
      duration: {
        canonicalName: "duration",
        rawHeader: "Video duration",
        value: 30,
        unit: "seconds_or_source_unit",
        period: "unspecified",
        status: "available",
      },
    },
  };
  const run = {
    id: "run-1",
    productId: "product-1",
    status: "completed",
    currentStage: "complete",
    outputMode: "vertical",
    resultJson: {},
    metadataJson: {
      ...postMetadata,
      videoModel: "video-model-test",
      stagedPipeline: {
        plan: {
          contentMode: "product_inspired",
          creativeMetadata: {
            presentationStyle: "drama_universe",
            narrativeApproach: "character-led demonstration",
            knowledgeTopic: "tea brewing temperature",
            productIntegrationStrategy:
              "use the kettle in the character's routine",
            productExposureLevel: "incidental",
            visualEntertainmentFormat: "mini_drama",
            visualEventTypes: ["mistake_then_discovery"],
          },
          cast: [{ vdCharacterId: "host-1", vdSeriesId: "tea-series-1" }],
        },
      },
    },
    createdAt: publishedAt,
    updatedAt: now,
  };
  const product = {
    id: "product-1",
    productId: "product-1",
    productName: "Tea maker",
    productCategory: "Kitchen",
    category: "Kitchen",
    brand: "Tea House",
    status: "active",
    tenantId: "tenant-a",
    userId: 21,
    updatedAt: now,
  };
  const catalogOnlyProduct = {
    ...product,
    id: "product-2",
    productId: "product-2",
    productName: "Tea strainer",
    brand: "Kitchen tools",
  };
  const strategy = {
    version: 2,
    basedOnDnaVersion: 1,
    origin: "user_edited",
    createdAt: now,
    strategyJson: {
      pageIdentity: "A practical tea educator",
      channelConcept: "Practical tea education with an honest host",
      primaryAudience: "People learning to brew tea at home",
      dramaUniverse:
        "Tea House stories with the recurring host and family cast",
      naturalProductIntegration:
        "Show tools in the story before giving a clear review",
      positioning: "Honest kitchen reviews",
      primaryContentCategories: ["Kitchen"],
      expansionCategories: [],
      productCategoryPreferences: ["Kitchen"],
      publishingFrequencyPerWeek: 3,
      contentModeDistribution: { product_inspired: 1 },
      mediaFormatPreferences: ["vertical"],
      characterPreferences: ["host-1"],
      seriesPreferences: ["tea basics"],
      creativePreferences: ["show the brewing steps"],
      experimentalContentAllocationPercent: 10,
      userOverrides: { positioning: "Honest kitchen reviews" },
    },
  };
  const rows = new Map<Table, unknown[][]>([
    [
      tables.socialPages,
      [
        [{ id: 7, pageName: "Tea Page", pageCategory: "Kitchen" }],
        [{ id: 7, metadata: { timezone: "Asia/Bangkok" } }],
      ],
    ],
    [tables.socialPageDnaSnapshots, [[]]],
    [tables.socialPageGrowthStrategies, strategyRows ?? [[strategy]]],
    [tables.socialPageAnalyticsDaily, [[daily], [daily]]],
    [
      tables.socialPosts,
      [
        [post, unlinkedPost],
        [post, unlinkedPost],
      ],
    ],
    [tables.socialPostAnalyticsSnapshots, [[snapshot], [snapshot], [snapshot]]],
    [
      tables.socialPostMetricObservations,
      [
        [
          {
            providerPostId: "fb-post-1",
            sourceType: "meta_api",
            captureKind: "age_checkpoint",
            ageCheckpoint: "24h",
            capturedAt: new Date("2026-12-09T10:00:00.000Z"),
            importedAt: null,
            metrics: {
              post_media_view: { value: 80, status: "available" },
              post_reactions_like_total: { value: 5, status: "available" },
              comments_count: { value: 1, status: "available" },
              shares_count: { value: 2, status: "available" },
            },
          },
          csvObservation,
        ],
        [csvObservation],
      ],
    ],
    [tables.marketplaceAutoReviewRuns, [[run], [run]]],
    [tables.marketplaceAutoReviewStages, [[]]],
    [
      tables.workerJobs,
      [[{ runId: "run-1", status: "succeeded", count: 0 }], [{ count: 0 }]],
    ],
    [
      tables.marketplaceAutoReviewArtifacts,
      [[{ runId: "run-1", id: "artifact-1" }]],
    ],
    [tables.marketplaceProducts, [[product], [product, catalogOnlyProduct]]],
    [tables.uploadPostJobs, [[{ status: "completed", count: 1 }]]],
  ]);
  return createDb(rows, undefined, [
    {
      providerPostId: "fb-post-1",
      publishedAt,
      contentText: "How I make tea #teatime",
      permalinkUrl: "https://facebook.com/posts/fb-post-1",
    },
  ]);
}

describe("Social Growth Page read model service", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T12:00:00.000Z"));
    vi.clearAllMocks();
    mocks.getDb.mockReturnValue(createFixtureDb());
    mocks.listPages.mockResolvedValue([
      {
        id: 7,
        label: "Tea Page",
        pageCategory: "Kitchen",
        status: "active",
        canAnalyze: true,
        missingScopes: [],
        firstDataDate: "2026-12-10",
      },
    ]);
  });

  afterEach(() => vi.useRealTimers());

  it("composes source-backed DNA, strategy, inventory, content memory, coverage, and readiness", async () => {
    const result = await getSocialGrowthPage({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
    });

    expect(result.page).toMatchObject({
      pageId: 7,
      timezone: "Asia/Bangkok",
      timezoneSource: "page_metadata",
      readiness: {
        analyticsAvailability: "available",
        analyticsFreshness: "fresh",
        pageAnalyticsDays: 1,
        postAnalyticsPosts: 1,
      },
    });
    expect(result.dna.observed).toMatchObject({
      window: { from: "2026-11-11", to: "2026-12-10", days: 30 },
      pageIdentity: { name: "Tea Page", category: "Kitchen" },
      metrics: {
        views: {
          value: 100,
          availability: "available",
          sampleCount: 1,
          source: "social_page_analytics_daily",
        },
        follows: { value: 2, availability: "available", sampleCount: 1 },
      },
      content: {
        publishedPosts: 2,
        formatMix: { unknown: 1, video: 1 },
        topProductCategories: ["Kitchen"],
        unknownAttributionPosts: 1,
        metadataCoverage: {
          format: { verified: 1, hypothesis: 0, unknown: 1, eligible: 2 },
          knowledgeTopic: {
            verified: 0,
            hypothesis: 1,
            unknown: 1,
            eligible: 2,
          },
        },
      },
      evidence: expect.arrayContaining([
        expect.objectContaining({
          source: "social_page_analytics_daily",
          sampleCount: 1,
          from: "2026-12-10",
          to: "2026-12-10",
          sourceStatus: "available",
        }),
      ]),
    });
    expect(result.dna.observed.audiencePerformanceWindows[0]).toMatchObject({
      targetAgeDays: 1,
      eligiblePosts: 1,
      snapshotPosts: 1,
      metrics: { views: { value: 80, median: 80 } },
    });
    expect(result.dna.observed.supplementalPerformance).toMatchObject({
      watchTimeToDurationRatio: { value: 1.5 },
      nonFollowerShare: { value: null, availability: "unavailable" },
    });
    const csvPerformance = result.dna.observed.csvPerformance;
    expect(csvPerformance?.importedPosts).toBe(1);
    expect(csvPerformance?.sourceFiles).toHaveLength(1);
    expect(csvPerformance?.sourceFiles[0]).toMatchObject({
      name: "tea-export.csv",
      rows: 1,
    });
    expect(csvPerformance?.posts).toHaveLength(1);
    expect(csvPerformance?.posts[0]).toMatchObject({
      providerPostId: "fb-post-1",
      title: "How I make tea",
      metrics: {
        average_watch_time: { value: 45 },
        revenue: { value: 150 },
        content_monetization_revenue: { value: 45 },
        engagements: { value: 1 },
        views: { value: 102 },
      },
    });
    expect(result.dna.observed.supplementalPerformance.metrics).toEqual(
      expect.objectContaining({
        engagements: [
          expect.objectContaining({
            mean: 1,
            period: "lifetime",
            source: "meta_csv:การโต้ตอบ",
          }),
        ],
        content_monetization_revenue: [
          expect.objectContaining({
            mean: 45,
            period: "lifetime",
            source: "meta_csv:การสร้างรายได้จากเนื้อหา (USD)",
          }),
        ],
      })
    );
    expect(result.dna.observed.performanceCohorts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          dimension: "format",
          value: "video",
          provenance: "source_fact",
          targetAgeDays: 1,
          eligiblePosts: 1,
          snapshotPosts: 1,
          metrics: expect.objectContaining({
            views: expect.objectContaining({ median: 80, sampleCount: 1 }),
          }),
        }),
        expect.objectContaining({
          dimension: "knowledgeTopic",
          value: "tea brewing temperature",
          provenance: "hypothesis",
          targetAgeDays: 1,
        }),
      ])
    );
    expect(result.dna.confidence).toBe("medium");
    expect(result.dna.diagnostics).toMatchObject({
      availability: "available",
      observedFacts: expect.arrayContaining([
        expect.objectContaining({
          kind: "observed_fact",
          evidence: expect.objectContaining({
            dimension: "format",
            cohortValue: "video",
            sampleCount: 1,
            eligibleCount: 1,
            coverage: 1,
          }),
        }),
      ]),
      hypotheses: expect.arrayContaining([
        expect.objectContaining({
          kind: "hypothesis",
          statement: expect.stringContaining("unverified"),
        }),
      ]),
    });
    expect(result.dna.dimensions).toMatchObject({
      identity: {
        confidence: "high",
        evidence: [
          expect.objectContaining({
            source: "owner_declared_social_page_growth_strategy",
          }),
        ],
      },
      performance: {
        confidence: "low",
        coverage: { sampleCount: 1, eligibleCount: 1, ratio: 1 },
      },
      commerce: {
        status: "partial",
        confidence: "low",
        coverage: { sampleCount: 1, eligibleCount: 2 },
        evidence: [
          expect.objectContaining({
            fields: expect.arrayContaining([
              "revenue",
              "content_monetization_revenue",
            ]),
          }),
        ],
      },
    });
    expect(result.growthStrategy).toMatchObject({
      version: 2,
      origin: "user_edited",
      strategy: {
        pageIdentity: "A practical tea educator",
        dramaUniverse:
          "Tea House stories with the recurring host and family cast",
        userOverrides: { positioning: "Honest kitchen reviews" },
      },
    });
    expect(result.productInventory).toMatchObject({
      summary: {
        catalogProducts: 2,
        pageLinkedProducts: 1,
        previouslyProduced: 1,
        newToPage: 1,
      },
      items: expect.arrayContaining([
        expect.objectContaining({
          productId: "product-1",
          pageState: "published",
          attribution: "page_linked",
          linkedRunCount: 1,
        }),
        expect.objectContaining({
          productId: "product-2",
          pageState: "new_to_page",
          attribution: "catalog_only",
          linkedRunCount: 0,
        }),
      ]),
    });
    expect(result.contentMemory.items[0]).toMatchObject({
      socialPostId: 100,
      productId: "product-1",
      contentMode: "product_inspired",
      creativeMetadata: {
        presentationStyle: "drama_universe",
        knowledgeTopic: "tea brewing temperature",
        seriesIds: ["tea-series-1"],
        durationSeconds: 30,
        publishHourLocal: 17,
        videoModel: "video-model-test",
      },
      reviewFormat: "drama_tie_in",
      contentTopic: "Tea brewing routine",
      contentKeywords: ["tea maker review"],
      contentAngle: "Morning routine",
      emotionalTone: "warm_honest",
      storyStructure: "problem_solution",
      characterReferences: ["host-1"],
      artifactCount: 1,
      providerPostId: "fb-post-1",
      publishedAt: "2026-12-08T10:00:00.000Z",
      performance: {
        views: 120,
        snapshotDate: "2026-12-10",
        ageDays: 3,
      },
      provenance: {
        contentTopic: "source_fact",
        contentKeywords: "user_override",
        contentAngle: "source_fact",
        knowledgeTopic: "hypothesis",
        presentationStyle: "hypothesis",
        durationSeconds: "source_fact",
      },
    });
    expect(result.pageKeywords).toMatchObject({
      analyzedPublishedPostCount: 1,
      analyzedCaptionPostCount: 1,
      postsWithoutCaptionCount: 0,
      historyCapped: false,
      sourceStatus: "available",
      terms: expect.arrayContaining([
        expect.objectContaining({
          id: "publishing_hashtag:teatime",
          keyword: "#teatime",
          termType: "publishing_hashtag",
          postCount: 1,
          agePerformance: [
            expect.objectContaining({
              dimension: "publishingHashtag",
              targetAgeDays: 1,
            }),
          ],
          agePerformanceByContentType: [
            expect.objectContaining({
              dimension: "publishingHashtagFormat",
              contentType: "video",
              targetAgeDays: 1,
            }),
          ],
        }),
        expect.objectContaining({
          id: "content_topic:tea brewing routine",
          keyword: "Tea brewing routine",
          termType: "content_topic",
          source: "verified_content_keyword",
          agePerformance: [
            expect.objectContaining({
              dimension: "contentKeyword",
              targetAgeDays: 1,
            }),
          ],
        }),
        expect.objectContaining({
          id: "knowledge_topic:tea brewing temperature",
          termType: "knowledge_topic",
          source: "hypothesis_knowledge_topic",
        }),
      ]),
    });
    expect(result.contentMemory).toMatchObject({
      unknownAttributionCount: 1,
      items: [
        expect.any(Object),
        {
          socialPostId: 99,
          productId: null,
          productName: null,
          contentTopic: null,
          provenance: { contentTopic: "unknown" },
        },
      ],
    });
    expect(result.coverage).toHaveLength(4);
    expect(result.coverage[0]).toMatchObject({
      date: "2026-12-10",
      missing: 1,
      published: 0,
    });
    expect(result.unattributedPublishing).toMatchObject({
      uploadPostJobs: 1,
      activeUploadWorkerJobs: 0,
    });
  });

  it("summarizes only authorized Pages with freshness, coverage gaps, counts, and query time", async () => {
    const result = await getSocialGrowthOverview("tenant-a", 21);

    expect(Number.isNaN(Date.parse(result.generatedAt))).toBe(false);
    expect(result).toMatchObject({
      timezone: "Asia/Bangkok",
      horizonDays: 3,
      pageCount: 1,
      pages: [
        {
          pageId: 7,
          pageName: "Tea Page",
          analyticsAvailability: "available",
          analyticsFreshness: "fresh",
          coverage: expect.arrayContaining([
            expect.objectContaining({ date: "2026-12-10", missing: 1 }),
          ]),
          needsAttention: true,
        },
      ],
      totals: {
        pagesNeedingAttention: 1,
        pagesNeedingCoverage: 1,
        pagesWithStaleAnalytics: 0,
        pagesWithoutAnalytics: 0,
        readyToPublishPosts: 0,
      },
      unattributedPublishing: {
        uploadPostJobs: 1,
        activeUploadWorkerJobs: 0,
      },
    });
  });

  it("filters active Worker Jobs using only statuses in the database enum", async () => {
    mocks.listPages.mockResolvedValue([]);
    const whereConditions = new Map<Table, unknown[]>();
    mocks.getDb.mockReturnValue(
      createDb(
        new Map([
          [tables.uploadPostJobs, [[]]],
          [tables.workerJobs, [[]]],
        ]),
        whereConditions
      )
    );

    await getSocialGrowthOverview("tenant-a", 21);

    const workerJobWhere = whereConditions.get(tables.workerJobs)?.[0];
    expect(workerJobWhere).toBeDefined();
    const params = new PgDialect().sqlToQuery(workerJobWhere as never).params;
    const expectedActiveStatuses = [
      "pending",
      "queued",
      "claimed",
      "preparing",
      "running",
      "uploading",
      "publishing",
      "indexing",
      "leased",
      "waiting_external",
      "retry_scheduled",
    ];
    const statusParams = params.filter(value =>
      [...expectedActiveStatuses, "retry_wait", "waiting_provider"].includes(
        String(value)
      )
    );

    expect(statusParams).toEqual(expectedActiveStatuses);
    expect(
      statusParams.every(value =>
        tables.workerJobStatusEnum.enumValues.includes(
          value as (typeof tables.workerJobStatusEnum.enumValues)[number]
        )
      )
    ).toBe(true);
  });

  it("keeps observed production patterns out of the owner-declared strategy until edited", async () => {
    mocks.getDb.mockReturnValue(createFixtureDb([[]]));

    const result = await getSocialGrowthPage({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
    });

    expect(result.growthStrategy).toMatchObject({
      version: null,
      origin: "suggested",
      generatedAt: null,
      strategy: {
        pageIdentity: null,
        channelConcept: null,
        dramaUniverse: null,
        primaryContentCategories: [],
        productCategoryPreferences: [],
        userOverrides: {},
      },
    });
    expect(result.dna.observed.pageIdentity).toMatchObject({
      name: "Tea Page",
      category: "Kitchen",
    });
    expect(result.dna.dimensions.identity).toMatchObject({
      status: "unknown",
      confidence: "unavailable",
    });
  });
});
