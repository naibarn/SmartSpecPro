import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  getPage: vi.fn(),
  listPages: vi.fn(),
  syncSkill: vi.fn(),
  getSkill: vi.fn(),
  startTask: vi.fn(),
}));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../socialGrowthService", () => ({
  getSocialGrowthPage: mocks.getPage,
}));
vi.mock("../socialAnalyticsService", () => ({
  listSocialAnalyticsPages: mocks.listPages,
}));
vi.mock("../skillRegistry", () => ({
  syncSingleSkillIfChanged: mocks.syncSkill,
  getSkillByIdAsync: mocks.getSkill,
}));
vi.mock("../skillExecutor", () => ({ startSkillTask: mocks.startTask }));

import {
  consumeSocialGrowthCompanionHandoff,
  createSocialGrowthCompanionHandoff,
  listSocialGrowthProductOpportunities,
  startSocialGrowthPageKeywordResearch,
} from "./productIntelligence";

function selectChain(rows: unknown[]) {
  const chain: any = {};
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.limit = vi.fn(async (count?: number) =>
    typeof count === "number" ? rows.slice(0, count) : rows
  );
  chain.then = (
    resolve: (value: unknown[]) => unknown,
    reject: (reason?: unknown) => unknown
  ) => Promise.resolve(rows).then(resolve, reject);
  return chain;
}

function insertChain(
  rows: unknown[] = [],
  onValues?: (values: unknown) => void
) {
  const chain: any = {};
  chain.values = vi.fn((values: unknown) => {
    onValues?.(values);
    return chain;
  });
  chain.onConflictDoNothing = vi.fn(() => chain);
  chain.returning = vi.fn(async () => rows);
  chain.then = (
    resolve: (value: unknown[]) => unknown,
    reject: (reason?: unknown) => unknown
  ) => Promise.resolve(rows).then(resolve, reject);
  return chain;
}

function createDb(selectRows: unknown[][], insertRows: unknown[][] = []) {
  const selects = [...selectRows];
  const inserts = [...insertRows];
  const insertedValues: unknown[] = [];
  const db: any = {
    select: vi.fn(() => selectChain(selects.shift() ?? [])),
    insert: vi.fn(() =>
      insertChain(inserts.shift() ?? [], values => insertedValues.push(values))
    ),
    update: vi.fn(),
    execute: vi.fn().mockResolvedValue([]),
    insertedValues,
  };
  db.transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) =>
    callback(db)
  );
  return db;
}

const page = {
  page: {
    id: 7,
    pageName: "Page A",
    timezone: "Asia/Bangkok",
    timezoneSource: "connection",
    readiness: { analyticsFreshness: "fresh" },
  },
  growthStrategy: {
    strategy: {
      productCategoryPreferences: ["Beauty"],
      primaryContentCategories: [],
      expansionCategories: [],
    },
  },
  dna: {
    observed: {
      content: { topProductCategories: [] },
      performanceCohorts: [],
    },
  },
  productInventory: { items: [] },
  pageKeywords: { topHashtags: [], terms: [] },
};

describe("Social Growth product intelligence service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPage.mockResolvedValue(page);
    mocks.listPages.mockResolvedValue([{ id: 7 }]);
    mocks.syncSkill.mockResolvedValue({ error: null });
    mocks.getSkill.mockResolvedValue({ executionMode: "llm-only" });
    mocks.startTask.mockResolvedValue({ taskId: "job-1", created: true });
  });

  afterEach(() => vi.useRealTimers());

  it("includes Page fit, catalog freshness, and unknown attributes in product recommendations", async () => {
    const db = createDb([
      [
        {
          id: "product-1",
          productName: "Face cream",
          productCategory: "Beauty",
          brand: null,
          status: "active",
          updatedAt: new Date("2026-12-10T10:00:00.000Z"),
        },
        {
          id: "product-2",
          productName: "Unclassified item",
          productCategory: null,
          brand: null,
          status: "active",
          updatedAt: new Date("2026-12-09T10:00:00.000Z"),
        },
      ],
      [],
    ]);
    mocks.getDb.mockReturnValue(db);

    const result = await listSocialGrowthProductOpportunities({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
    });

    const productAccessWhere = db.select.mock.results[0]?.value.where.mock
      .calls[0]?.[0];
    const productAccessQuery = new PgDialect().sqlToQuery(productAccessWhere);
    expect(productAccessQuery.sql).toContain("EXISTS");
    expect(productAccessQuery.sql).toContain('"marketplace_product_group_shares"');
    expect(productAccessQuery.sql).toContain('"group_members"');
    expect(productAccessQuery.params).toContain("tenant-a");
    expect(productAccessQuery.params).toContain(21);

    expect(result).toEqual([
      expect.objectContaining({
        productId: "product-1",
        suitability: "strong_match",
        catalogUpdatedAt: "2026-12-10T10:00:00.000Z",
        failedProductionRunCount: 0,
        recommendation: "try_new_product",
      }),
      expect.objectContaining({
        productId: "product-2",
        suitability: "unknown",
        catalogUpdatedAt: "2026-12-09T10:00:00.000Z",
        failedProductionRunCount: 0,
      }),
    ]);
  });

  it("matches verified content topics and keeps hashtag production frequency separate from audience interest", async () => {
    const christmasPerformance = {
      dimension: "contentKeyword",
      value: "คริสต์มาส",
      provenance: "source_fact" as const,
      targetAgeDays: 7 as const,
      eligiblePosts: 2,
      snapshotPosts: 2,
      coverage: 1,
      metrics: {
        views: {
          value: 140,
          median: 120,
          minimum: 100,
          maximum: 180,
          availability: "available" as const,
          sampleCount: 2,
          source: "social_post_metric_observations.meta_api_age_checkpoint_7d",
        },
        likes: {
          value: 8,
          median: 8,
          minimum: 5,
          maximum: 11,
          availability: "available" as const,
          sampleCount: 2,
          source: "social_post_metric_observations.meta_api_age_checkpoint_7d",
        },
        comments: {
          value: null,
          median: null,
          minimum: null,
          maximum: null,
          availability: "unavailable" as const,
          sampleCount: 0,
          source: "social_post_metric_observations.meta_api_age_checkpoint_7d",
        },
        shares: {
          value: null,
          median: null,
          minimum: null,
          maximum: null,
          availability: "unavailable" as const,
          sampleCount: 0,
          source: "social_post_metric_observations.meta_api_age_checkpoint_7d",
        },
      },
    };
    mocks.getPage.mockResolvedValue({
      ...page,
      pageKeywords: {
        topHashtags: [
          { keyword: "#ตกแต่งบ้าน", postCount: 28 },
          { keyword: "#คริสต์มาส", postCount: 12 },
          { keyword: "#ไฟคริสต์มาส", postCount: 10 },
        ],
        terms: [
          {
            keyword: "คริสต์มาส",
            normalizedKeyword: "คริสต์มาส",
            kind: "keyword",
            termType: "content_topic",
            source: "verified_content_keyword",
            postCount: 2,
            agePerformance: [christmasPerformance],
          },
          {
            keyword: "ตกแต่งบ้าน",
            normalizedKeyword: "ตกแต่งบ้าน",
            kind: "keyword",
            termType: "knowledge_topic",
            source: "hypothesis_knowledge_topic",
            postCount: 1,
            agePerformance: [],
          },
        ],
      },
      growthStrategy: {
        strategy: {
          productCategoryPreferences: ["Beauty"],
          primaryContentCategories: [],
          expansionCategories: [],
        },
      },
    });
    const db = createDb([
      [
        {
          id: "christmas-lights",
          productName: "Christmas Tree Lights",
          productCategory: "home_decor",
          brand: null,
          status: "active",
          updatedAt: new Date("2026-12-10T10:00:00.000Z"),
        },
        {
          id: "coffee-maker",
          productName: "Coffee Maker",
          productCategory: "Beauty",
          brand: null,
          status: "active",
          updatedAt: new Date("2026-12-10T10:00:00.000Z"),
        },
        {
          id: "tracked-decor",
          productName: "Woven Table Runner",
          productCategory: "household_product",
          brand: null,
          status: "active",
          updatedAt: new Date("2026-12-10T10:00:00.000Z"),
        },
      ],
      [],
      [
        {
          productId: "tracked-decor",
          keyword: "ของแต่งบ้าน",
          status: "active",
        },
      ],
    ]);
    mocks.getDb.mockReturnValue(db);

    const result = await listSocialGrowthProductOpportunities({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
    });

    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          productId: "christmas-lights",
          suitability: "strong_match",
          matchingPageTerms: ["คริสต์มาส"],
          productionSignal: {
            matchedTermPostOccurrences: 2,
            terms: [{ term: "คริสต์มาส", postCount: 2 }],
          },
          audienceInterest: { status: "unknown", source: null },
          audiencePerformance: {
            status: "available",
            cohorts: [christmasPerformance],
          },
        }),
        expect.objectContaining({
          productId: "tracked-decor",
          suitability: "unknown",
          matchingPageTerms: [],
        }),
        expect.objectContaining({
          productId: "coffee-maker",
          suitability: "strong_match",
          matchingPageTerms: [],
        }),
      ])
    );
  });

  it("matches products from hashtags observed in published Page captions without claiming audience interest", async () => {
    mocks.getPage.mockResolvedValue({
      ...page,
      pageKeywords: {
        topHashtags: [{ keyword: "#สบู่เหลวเด็ก", postCount: 5 }],
        terms: [{
          id: "publishing_hashtag:สบู่เหลวเด็ก",
          keyword: "#สบู่เหลวเด็ก",
          normalizedKeyword: "สบู่เหลวเด็ก",
          kind: "hashtag",
          termType: "publishing_hashtag",
          source: "caption_hashtag",
          postCount: 5,
          agePerformance: [],
          agePerformanceByContentType: [],
        }],
      },
    });
    const db = createDb([[
      {
        id: "baby-wash",
        productName: "สบู่เหลวเด็ก สูตรอ่อนโยน",
        productCategory: "Baby care",
        brand: "Kodomo",
        status: "active",
        updatedAt: new Date("2026-12-13T10:00:00.000Z"),
      },
    ], [], []]);
    mocks.getDb.mockReturnValue(db);

    const result = await listSocialGrowthProductOpportunities({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
    });

    expect(result[0]).toEqual(expect.objectContaining({
      productId: "baby-wash",
      suitability: "strong_match",
      recommendation: "try_new_product",
      matchingPageTerms: ["สบู่เหลวเด็ก"],
      productionSignal: {
        matchedTermPostOccurrences: 5,
        terms: [{ term: "#สบู่เหลวเด็ก", postCount: 5 }],
      },
      audienceInterest: { status: "unknown", source: null },
    }));
  });

  it("uses CSV hashtag performance in Page keyword research with declared strategy", async () => {
    const researchPage = {
      ...page,
      growthStrategy: {
        strategy: {
          positioning: "Practical skin care for sensitive skin",
          productCategoryPreferences: ["Beauty"],
          primaryContentCategories: ["Skin education"],
          expansionCategories: ["Daily routines"],
          contentObjectives: ["teach"],
        },
      },
      pageKeywords: {
        topHashtags: [
          { id: "publishing_hashtag:ละคร", keyword: "#ละคร", postCount: 2 },
        ],
        terms: [
          {
            id: "publishing_hashtag:ละคร",
            keyword: "#ละคร",
            normalizedKeyword: "ละคร",
            kind: "hashtag",
            termType: "publishing_hashtag",
            source: "caption_hashtag",
            postCount: 2,
            agePerformance: [],
            agePerformanceByContentType: [],
            csvPerformance: {
              hashtag: "ละคร",
              postCount: 2,
              metrics: {
                views: [
                  {
                    mean: 584,
                    median: 584,
                    minimum: 251,
                    maximum: 917,
                    sampleCount: 2,
                    eligibleCount: 2,
                    coverage: 1,
                    unit: "views",
                    period: "lifetime",
                    source: "meta_csv:Lifetime views",
                  },
                ],
              },
              followsPer1000Views: [
                {
                  mean: 1.09,
                  median: 1.09,
                  minimum: 1.09,
                  maximum: 1.09,
                  sampleCount: 1,
                  eligibleCount: 2,
                  coverage: 0.5,
                  unit: "follows/1,000 views",
                  period: "lifetime",
                  source: "meta_csv:follows/views; matching period",
                },
              ],
              contentTypeCohorts: [],
            },
          },
          {
            id: "content_topic:sensitive-skin",
            keyword: "ผิวแพ้ง่าย",
            normalizedKeyword: "ผิวแพ้ง่าย",
            kind: "keyword",
            termType: "content_topic",
            source: "verified_content_keyword",
            postCount: 2,
            agePerformance: [],
            agePerformanceByContentType: [],
          },
        ],
      },
    };
    mocks.getPage.mockResolvedValue(researchPage);
    mocks.getDb.mockReturnValue({
      select: vi.fn(() =>
        selectChain([
          {
            inputJson: {
              skillId: "social-growth-keyword-researcher",
              params: {
                extraParams: {
                  pageId: 7,
                  requestId: "request-1",
                  topHashtags: [{ hashtag: "#ละคร", postCount: 2 }],
                  seedContentTopics: [{ topic: "ผิวแพ้ง่าย", postCount: 2 }],
                },
              },
            },
          },
        ])
      ),
    });

    const result = await startSocialGrowthPageKeywordResearch({
      tenantId: "tenant-1",
      userId: 4,
      pageId: 7,
      requestId: "request-1",
      locale: "th-TH",
    });

    expect(mocks.startTask).toHaveBeenCalledOnce();
    const taskInput = mocks.startTask.mock.calls[0]?.[1] as {
      prompt: string;
      extraParams: Record<string, unknown>;
    };
    expect(taskInput.prompt).toContain("ผิวแพ้ง่าย");
    expect(taskInput.prompt).toContain(
      "Practical skin care for sensitive skin"
    );
    expect(taskInput.prompt).toContain("never as audience demand");
    expect(taskInput.prompt).toContain("median_follows_per_1000_views");
    expect(taskInput.extraParams.topHashtags).toEqual([
      { hashtag: "#ละคร", postCount: 2 },
    ]);
    expect(taskInput.extraParams.csvHashtagPerformance).toEqual([
      expect.objectContaining({
        term: "#ละคร",
        source: "meta_csv",
        metric: "median_views_per_post",
        period: "lifetime",
        median: 584,
        sampleCount: 2,
        eligibleCount: 2,
      }),
      expect.objectContaining({
        term: "#ละคร",
        metric: "median_follows_per_1000_views",
        period: "lifetime",
        median: 1.09,
        sampleCount: 1,
        eligibleCount: 2,
      }),
    ]);
    expect(result).toMatchObject({
      taskId: "job-1",
      seedHashtags: [{ hashtag: "#ละคร", postCount: 2 }],
      seedContentTopics: [{ topic: "ผิวแพ้ง่าย", postCount: 2 }],
    });
  });

  it("creates an expiring Companion handoff and audits its creation", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T12:00:00.000Z"));
    const db = createDb(
      [[{ id: "keyword-1" }], []],
      [
        [{ id: "handoff-1", expiresAt: new Date("2026-12-10T12:10:00.000Z") }],
        [],
      ]
    );
    mocks.getDb.mockReturnValue(db);

    const result = await createSocialGrowthCompanionHandoff({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
      productId: null,
      keywordEvidenceIds: ["keyword-1"],
      requestId: "request-1",
    });

    expect(result).toEqual({
      handoffId: "handoff-1",
      expiresAt: "2026-12-10T12:10:00.000Z",
    });
    expect(db.insert).toHaveBeenCalledTimes(2);
    expect(db.insertedValues[1]).toMatchObject({
      eventType: "social_growth_companion_handoff_created",
      userId: 21,
      metadata: {
        tenantId: "tenant-a",
        pageId: 7,
        keywordCount: 1,
        expiresAt: "2026-12-10T12:10:00.000Z",
      },
    });
  });

  it("rejects a token that fails the atomic scope, expiry, or replay guard", async () => {
    const now = new Date("2026-12-10T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const db = createDb([[]]);
    db.update = vi.fn(() => {
      const chain: any = {};
      chain.set = vi.fn(() => chain);
      chain.where = vi.fn(() => chain);
      chain.returning = vi.fn(async () => []);
      return chain;
    });
    mocks.getDb.mockReturnValue(db);

    await expect(
      consumeSocialGrowthCompanionHandoff({
        tenantId: "tenant-other",
        userId: 99,
        handoffId: "handoff-1",
      })
    ).rejects.toMatchObject<Partial<TRPCError>>({ code: "NOT_FOUND" });
    expect(db.update).toHaveBeenCalledTimes(1);
  });

  it("consumes a handoff once and records the audience-safe keyword payload in the audit event", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T12:00:00.000Z"));
    const db = createDb([
      [
        {
          keyword: "face cream review",
          sourceKind: "capture_observation",
          provider: "marketplace",
          locale: "th-TH",
          observedMetrics: { resultCount: 12 },
        },
      ],
    ]);
    const consumeResults = [
      [
        {
          id: "handoff-1",
          pageId: 7,
          productId: null,
          keywordEvidenceIdsJson: ["keyword-1"],
        },
      ],
      [],
    ];
    db.update = vi.fn(() => {
      const chain: any = {};
      chain.set = vi.fn(() => chain);
      chain.where = vi.fn(() => chain);
      chain.returning = vi.fn(async () => consumeResults.shift() ?? []);
      return chain;
    });
    mocks.getDb.mockReturnValue(db);

    await expect(
      consumeSocialGrowthCompanionHandoff({
        tenantId: "tenant-a",
        userId: 21,
        handoffId: "handoff-1",
      })
    ).resolves.toEqual({
      pageId: 7,
      productId: null,
      productName: null,
      keywords: [
        {
          keyword: "face cream review",
          sourceKind: "capture_observation",
          provider: "marketplace",
          locale: "th-TH",
          observedMetrics: { resultCount: 12 },
        },
      ],
    });
    await expect(
      consumeSocialGrowthCompanionHandoff({
        tenantId: "tenant-a",
        userId: 21,
        handoffId: "handoff-1",
      })
    ).rejects.toMatchObject<Partial<TRPCError>>({ code: "NOT_FOUND" });
    expect(db.update).toHaveBeenCalledTimes(2);
    expect(db.insertedValues).toHaveLength(1);
    expect(db.insertedValues[0]).toMatchObject({
      eventType: "social_growth_companion_handoff_consumed",
      userId: 21,
      metadata: { tenantId: "tenant-a", pageId: 7, keywordCount: 1 },
    });
  });

  it("recommends reducing a high-production category when comparable performance is weak", async () => {
    const views = {
      value: 50,
      median: 50,
      minimum: 30,
      maximum: 70,
      availability: "available" as const,
      sampleCount: 4,
      source: "meta_age_checkpoint_7d",
    };
    mocks.getPage.mockResolvedValue({
      ...page,
      dna: {
        observed: {
          ...page.dna.observed,
          performanceCohorts: [
            {
              dimension: "productCategory",
              value: "Beauty",
              provenance: "source_fact",
              targetAgeDays: 7,
              eligiblePosts: 8,
              snapshotPosts: 7,
              coverage: 0.875,
              metrics: {
                views,
                likes: { ...views, value: 4, median: 4 },
                comments: { ...views, value: 1, median: 1 },
                shares: { ...views, value: 1, median: 1 },
              },
            },
          ],
          audiencePerformanceWindows: [
            {
              targetAgeDays: 7,
              commentAttribution: "provider_aggregate_unattributed",
              minAgeHours: 144,
              maxAgeHours: 192,
              eligiblePosts: 15,
              snapshotPosts: 12,
              capturedAt: { from: null, to: null },
              metrics: {
                views: { ...views, value: 110, median: 100, sampleCount: 12 },
                likes: { ...views, value: 10, median: 10, sampleCount: 12 },
                comments: { ...views, value: 2, median: 2, sampleCount: 12 },
                shares: { ...views, value: 2, median: 2, sampleCount: 12 },
              },
            },
          ],
          content: {
            ...page.dna.observed.content,
            productCategoryProduction: [
              {
                category: "Beauty",
                postCount: 8,
                attributedPostCount: 20,
                productionShare: 0.4,
              },
            ],
          },
        },
      },
    });
    const db = createDb([
      [
        {
          id: "product-1",
          productName: "Face cream",
          productCategory: "Beauty",
          brand: null,
          status: "active",
          updatedAt: new Date("2026-12-10T10:00:00.000Z"),
        },
      ],
      [],
      [],
    ]);
    mocks.getDb.mockReturnValue(db);

    const result = await listSocialGrowthProductOpportunities({
      tenantId: "tenant-1",
      userId: 4,
      pageId: 7,
    });

    expect(result[0]).toMatchObject({
      recommendation: "reduce_category_output",
      additionalRecommendation: "create_non_commerce_content",
      categorySaturation: {
        status: "saturated",
        productionPostCount: 8,
        productionShare: 0.4,
        categoryMedianViews: 50,
        pageMedianViews: 100,
      },
    });
  });
});
