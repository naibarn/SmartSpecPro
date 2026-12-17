import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  getPage: vi.fn(),
  listProductOpportunities: vi.fn(),
}));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../socialGrowthService", () => ({
  getSocialGrowthPage: mocks.getPage,
}));
vi.mock("./productIntelligence", () => ({
  listSocialGrowthProductOpportunities: mocks.listProductOpportunities,
}));

import {
  generateSocialGrowthDailyPlan,
  getLatestSocialGrowthDailyPlan,
  linkSocialGrowthPreparedAutoReviewRun,
  updateSocialGrowthDailyAction,
} from "./dailyPlanning";

function selectChain(rows: unknown[]) {
  const chain: any = {};
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.limit = vi.fn(async (count?: number) =>
    typeof count === "number" ? rows.slice(0, count) : rows
  );
  chain.for = vi.fn(() => chain);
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

function mutationChain(rows: unknown[] = []) {
  const chain: any = {};
  chain.set = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.returning = vi.fn(async () => rows);
  return chain;
}

function createDb(
  selectRows: unknown[][],
  insertRows: unknown[][] = [],
  updateRows: unknown[][] = []
) {
  const selects = [...selectRows];
  const inserts = [...insertRows];
  const updates = [...updateRows];
  const insertedValues: unknown[] = [];
  const updatedValues: unknown[] = [];
  const db: any = {
    select: vi.fn(() => selectChain(selects.shift() ?? [])),
    insert: vi.fn(() =>
      insertChain(inserts.shift() ?? [], values => insertedValues.push(values))
    ),
    update: vi.fn(() => {
      const chain = mutationChain(updates.shift() ?? []);
      const set = chain.set;
      chain.set = vi.fn((values: unknown) => {
        updatedValues.push(values);
        return set(values);
      });
      return chain;
    }),
    insertedValues,
    updatedValues,
  };
  db.transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) =>
    callback(db)
  );
  return db;
}

const coverageDay = {
  date: "2026-12-11",
  planned: 0,
  production: 0,
  scheduledVerified: 0,
  scheduledUnverified: 0,
  readyToPublish: 0,
  videoReady: 0,
  published: 0,
  missing: 1,
  unknown: 0,
};

const product = {
  productId: "product-1",
  productName: "Face cream",
  catalogUpdatedAt: "2026-12-10T12:00:00.000Z",
  pageState: "new_to_page",
  recommendation: "try_new_product",
  suitability: "strong_match",
  matchingPageTerms: ["Face cream"],
  control: { state: "active" },
};

const actionContent = {
  timezone: "Asia/Bangkok",
  productName: "Face cream",
  contentObjective: "new_product_test",
  contentKeywords: ["Face cream review"],
  contentAngle: "hands_on_demo",
  contentMode: "product_inspired",
  emotionalTone: "warm",
  reviewFormat: "drama_tie_in",
  storyStructure: "problem_solution",
  characterReferences: ["character-1"],
  seriesPreferences: ["Demo Series"],
  characterPreferences: ["Host A"],
  nextSteps: ["review_recommendation"],
};

function actionRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-10T17:30:00.000Z");
  return {
    id: "action-1",
    planId: "plan-1",
    tenantId: "tenant-a",
    pageId: 7,
    localDate: "2026-12-11",
    actionKey: "action-key",
    actionType: "create_content",
    state: "recommended",
    productId: "product-1",
    recommendedContentJson: actionContent,
    evidenceJson: [{ source: "catalog" }],
    sourceRefsJson: [],
    confidence: "medium",
    estimatedCost: null,
    estimatedCostCurrency: null,
    estimatedCostAvailability: "unknown",
    reason: null,
    snoozedUntil: null,
    createdAt: now,
    updatedAt: now,
    acceptedAt: null,
    completedAt: null,
    ...overrides,
  };
}

function pageResult() {
  return {
    page: {
      pageId: 7,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      timezoneSource: "connection",
      readiness: { analyticsFreshness: "fresh" },
    },
    pageKeywords: { topHashtags: [{ keyword: "#Face cream" }] },
    coverage: [coverageDay],
    contentMemory: {
      items: [
        {
          productId: "product-1",
          emotionalTone: "warm",
          reviewFormat: "drama_tie_in",
          storyStructure: "problem_solution",
          characterReferences: ["character-1"],
          contentMode: "product_inspired",
        },
      ],
    },
    growthStrategy: {
      strategy: {
        contentModeDistribution: { product_inspired: 1 },
        seriesPreferences: ["Demo Series"],
        characterPreferences: ["Host A"],
      },
    },
  };
}

describe("Social Growth daily planning service", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T17:30:00.000Z"));
    vi.clearAllMocks();
    mocks.getPage.mockResolvedValue(pageResult());
    mocks.listProductOpportunities.mockResolvedValue([product]);
  });

  afterEach(() => vi.useRealTimers());

  it("persists and reads back a timezone-aware plan with full creative context and unknown cost", async () => {
    const evidence = {
      id: "keyword-evidence-1",
      productId: "product-1",
      keyword: "Face cream review",
      sourceKind: "capture_observation",
      provider: "marketplace",
      locale: "th-TH",
      observedMetricsJson: { resultCount: 12 },
      createdAt: new Date("2026-12-10T12:00:00.000Z"),
    };
    const trackedKeyword = {
      id: "tracked-keyword-1",
      productId: "product-1",
      keyword: "#กันแดด",
      kind: "hashtag",
      status: "active",
      sourceEvidenceId: null,
      createdAt: new Date("2026-12-10T13:00:00.000Z"),
      updatedAt: new Date("2026-12-10T13:00:00.000Z"),
    };
    const plan = {
      id: "plan-1",
      tenantId: "tenant-a",
      pageId: 7,
      requestedByUserId: 21,
      startDate: "2026-12-11",
      horizonDays: 0,
      timezone: "Asia/Bangkok",
      timezoneSource: "connection",
      sourceFreshnessJson: {
        analytics: "fresh",
        catalog: "fresh",
        capturedAt: "2026-12-10T17:30:00.000Z",
        coverage: [coverageDay],
      },
      sourceDigest: "digest",
      requestId: "request-1",
      generatedAt: new Date("2026-12-10T17:30:00.000Z"),
    };
    const action = actionRow();
    const db = createDb(
      [
        [],
        [{ maxPreparationsPerDay: 1 }],
        [evidence],
        [
          trackedKeyword,
          {
            ...trackedKeyword,
            id: "paused-keyword-1",
            keyword: "#พักไว้",
            status: "paused",
          },
        ],
        [],
        [],
        [],
        [action],
      ],
      [[plan], [action], [], []]
    );
    mocks.getDb.mockReturnValue(db);

    const result = await generateSocialGrowthDailyPlan({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
      requestId: "request-1",
      horizonDays: 0,
    });

    expect(result).toMatchObject({
      id: "plan-1",
      startDate: "2026-12-11",
      timezone: "Asia/Bangkok",
      timezoneSource: "connection",
      sourceFreshness: { analytics: "fresh", catalog: "fresh" },
      actions: [
        {
          id: "action-1",
          productId: "product-1",
          contentObjective: "new_product_test",
          contentKeywords: ["Face cream review"],
          contentAngle: "hands_on_demo",
          contentMode: "product_inspired",
          emotionalTone: "warm",
          reviewFormat: "drama_tie_in",
          storyStructure: "problem_solution",
          characterReferences: ["character-1"],
          seriesPreferences: ["Demo Series"],
          characterPreferences: ["Host A"],
          confidence: "medium",
          evidence: [{ source: "catalog" }],
          estimatedCost: { amount: null, availability: "unknown" },
        },
      ],
    });
    expect(db.insertedValues[0]).toMatchObject({
      startDate: "2026-12-11",
      timezone: "Asia/Bangkok",
      sourceFreshnessJson: {
        analytics: "fresh",
        catalog: "fresh",
        coverage: [coverageDay],
      },
    });
    expect(db.insertedValues[1]).toMatchObject({
      productId: "product-1",
      confidence: "medium",
      estimatedCost: null,
      estimatedCostAvailability: "unknown",
      recommendedContentJson: expect.objectContaining({
        contentObjective: "new_product_test",
        contentKeywords: ["Face cream", "#กันแดด", "Face cream review"],
        contentAngle: "problem_solution",
        contentMode: "product_inspired",
        emotionalTone: "warm",
        reviewFormat: "drama_tie_in",
        storyStructure: "problem_solution",
        characterReferences: ["character-1"],
        seriesPreferences: ["Demo Series"],
        characterPreferences: ["Host A"],
      }),
      evidenceJson: expect.arrayContaining([
        expect.objectContaining({
          source: "keyword_evidence",
          items: expect.arrayContaining([
            expect.objectContaining({
              sourceKind: "tracked_user_keyword",
              keyword: "#กันแดด",
            }),
          ]),
        }),
      ]),
    });
  });

  it("persists every configured product slot on the same date", async () => {
    const products = Array.from({ length: 5 }, (_, index) => ({
      ...product,
      productId: `daily-product-${index + 1}`,
      productName: `Daily product ${index + 1}`,
    }));
    const plan = {
      id: "plan-five-daily-products",
      tenantId: "tenant-a",
      pageId: 7,
      requestedByUserId: 21,
      startDate: coverageDay.date,
      horizonDays: 0,
      timezone: "Asia/Bangkok",
      timezoneSource: "connection",
      sourceFreshnessJson: {
        analytics: "fresh",
        catalog: "fresh",
        capturedAt: "2026-12-10T17:30:00.000Z",
        targetPostsPerDay: 5,
        coverage: [coverageDay],
      },
      sourceDigest: "digest-five-daily-products",
      requestId: "request-five-daily-products",
      generatedAt: new Date("2026-12-10T17:30:00.000Z"),
    };
    const savedActions = products.map((savedProduct, index) =>
      actionRow({
        id: `saved-daily-action-${index + 1}`,
        planId: plan.id,
        localDate: coverageDay.date,
        productId: savedProduct.productId,
        recommendedContentJson: {
          ...actionContent,
          productName: savedProduct.productName,
        },
      })
    );
    const insertRows: unknown[][] = [
      [plan],
      ...savedActions.flatMap(action => [[action], []]),
      [],
    ];
    const db = createDb(
      [
        [],
        [{ maxPreparationsPerDay: 5 }],
        [], // keyword evidence
        [], // active tracked keywords
        [], // scheduled posts
        [], // active Auto Review runs
        [], // active Social Growth actions
        savedActions, // plan read model
      ],
      insertRows
    );
    mocks.getDb.mockReturnValue(db);
    mocks.getPage.mockResolvedValue({
      ...pageResult(),
      contentMemory: { items: [] },
    });
    mocks.listProductOpportunities.mockResolvedValue(products);

    const result = await generateSocialGrowthDailyPlan({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
      requestId: plan.requestId,
      horizonDays: 0,
    });

    const persistedActions = db.insertedValues.filter(value =>
      (value as Record<string, unknown>).actionType === "create_content"
    ) as Array<Record<string, unknown>>;
    expect(persistedActions).toHaveLength(5);
    expect(persistedActions.every(action => action.localDate === coverageDay.date)).toBe(true);
    expect(new Set(persistedActions.map(action => action.productId)).size).toBe(5);
    expect(result.sourceFreshness.targetPostsPerDay).toBe(5);
    expect(result.actions.filter(action => action.productId)).toHaveLength(5);
  });

  it("caps legacy plan recommendations at the saved daily target when linked work occupies a slot", async () => {
    const plan = {
      id: "plan-legacy-over-target",
      tenantId: "tenant-a",
      pageId: 7,
      requestedByUserId: 21,
      startDate: coverageDay.date,
      horizonDays: 0,
      timezone: "Asia/Bangkok",
      timezoneSource: "connection",
      sourceFreshnessJson: {
        targetPostsPerDay: 5,
        coverage: [coverageDay],
      },
      sourceDigest: "digest-legacy-over-target",
      requestId: "request-legacy-over-target",
      generatedAt: new Date("2026-12-10T17:30:00.000Z"),
    };
    const linkedWork = actionRow({
      id: "linked-work",
      actionType: "continue_existing_work",
      state: "continue_existing_work",
      recommendedContentJson: {
        ...actionContent,
        contentObjective: "continue_existing_work",
      },
      sourceRefsJson: [{ sourceType: "auto_review_run", sourceId: "run-1", productId: "product-1" }],
    });
    const legacyRecommendations = Array.from({ length: 5 }, (_, index) =>
      actionRow({
        id: `legacy-recommendation-${index + 1}`,
        productId: `product-${index + 1}`,
      })
    );
    mocks.getDb.mockReturnValue(createDb([[plan], [linkedWork, ...legacyRecommendations]]));

    const result = await getLatestSocialGrowthDailyPlan({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
    });

    expect(result?.sourceFreshness.targetPostsPerDay).toBe(5);
    expect(result?.actions).toHaveLength(5);
    expect(result?.actions.filter(action => action.actionType === "create_content")).toHaveLength(4);
    expect(result?.actions.some(action => action.actionType === "continue_existing_work")).toBe(true);
  });

  it("restores prepared Auto Review setup links only while the action still targets the same product", async () => {
    const plan = {
      id: "plan-prepared-setups",
      tenantId: "tenant-a",
      pageId: 7,
      requestedByUserId: 21,
      startDate: coverageDay.date,
      horizonDays: 0,
      timezone: "Asia/Bangkok",
      timezoneSource: "connection",
      sourceFreshnessJson: { coverage: [coverageDay] },
      sourceDigest: "digest-prepared-setups",
      requestId: "request-prepared-setups",
      generatedAt: new Date("2026-12-10T17:30:00.000Z"),
    };
    const preparedAction = actionRow({ id: "prepared-action" });
    const changedAction = actionRow({
      id: "changed-action",
      productId: "replacement-product",
    });
    mocks.getDb.mockReturnValue(createDb([
      [plan],
      [preparedAction, changedAction],
      [
        {
          actionId: preparedAction.id,
          payloadJson: { productId: preparedAction.productId },
        },
        {
          actionId: changedAction.id,
          payloadJson: { productId: "product-1" },
        },
      ],
    ]));

    const result = await getLatestSocialGrowthDailyPlan({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
    });

    expect(result?.actions.map(action => [action.id, action.autoReviewSetupPrepared])).toEqual([
      [preparedAction.id, true],
      [changedAction.id, false],
    ]);
  });

  it("replaces prior product-free recommendations and fills the configured product target", async () => {
    const days = ["2026-12-11", "2026-12-12", "2026-12-13"].map(date => ({
      ...coverageDay,
      date,
    }));
    const plan = {
      id: "plan-mixed",
      tenantId: "tenant-a",
      pageId: 7,
      requestedByUserId: 21,
      startDate: "2026-12-11",
      horizonDays: 2,
      timezone: "Asia/Bangkok",
      timezoneSource: "connection",
      sourceFreshnessJson: {
        analytics: "fresh",
        catalog: "fresh",
        capturedAt: "2026-12-10T17:30:00.000Z",
        targetPostsPerDay: 1,
        coverage: days,
      },
      sourceDigest: "digest-mixed",
      requestId: "request-mixed",
      generatedAt: new Date("2026-12-10T17:30:00.000Z"),
    };
    const page = pageResult();
    mocks.getPage.mockResolvedValue({
      ...page,
      coverage: days,
      contentMemory: {
        items: [{
          socialPostId: 42,
          productId: null,
          contentTopic: "sleep routines",
          contentMode: "tips_knowledge",
          provenance: {
            contentTopic: "source_fact",
            durationSeconds: "source_fact",
            publishHourLocal: "source_fact",
          },
          creativeMetadata: {
            presentationStyle: "mini drama",
            narrativeApproach: "short story",
            durationSeconds: 42,
            publishHourLocal: 20,
          },
        }],
      },
      dna: {
        observed: {
          performanceCohorts: [{
            dimension: "contentMode",
            value: "tips_knowledge",
            provenance: "source_fact",
            targetAgeDays: 3,
            eligiblePosts: 4,
            coverage: 0.75,
            metrics: { views: { median: 120, sampleCount: 3 } },
          }],
        },
      },
      growthStrategy: {
        origin: "user_edited",
        strategy: {
          contentModeDistribution: { product_inspired: 0.6, tips_knowledge: 0.4 },
          seriesPreferences: ["River Town Stories"],
          characterPreferences: ["Host A"],
          growthCommerceWeighting: { growth: 70, commerce: 30 },
          contentMixPreferences: { general_knowledge: 0.7, product_tie_in: 0.3 },
          contentObjectives: ["general_knowledge"],
          primaryContentCategories: ["daily wellness"],
          preferredPresentationStyles: ["mini drama", "host-led explainer"],
          preferredContentTypes: ["short story", "practical lesson"],
          dramaUniverse: "River Town Stories",
          experimentalContentAllocationPercent: 15,
        },
      },
    });
    mocks.listProductOpportunities.mockResolvedValue([product]);
    const actionRows = [
      actionRow({ id: "plan-product", planId: "plan-mixed", localDate: days[0]!.date }),
      actionRow({
        id: "plan-growth-1",
        planId: "plan-mixed",
        localDate: days[1]!.date,
        productId: null,
        recommendedContentJson: {
          ...actionContent,
          contentObjective: "product_free_growth_content",
          productName: null,
          creativePlan: {
            contentType: "general_knowledge",
            topic: "sleep routines",
            presentationStyle: "mini drama",
            narrativeApproach: "short story",
            hook: "Open with a question about sleep routines.",
            dramaUniverse: "River Town Stories",
            durationSeconds: 42,
            publishHourLocal: 20,
            experiment: {
              id: "experiment-1",
              hypothesis: "Test a mini drama format.",
              allocationPercent: 15,
              checkpoints: ["24h", "72h", "7d"],
            },
          },
        },
        evidenceJson: [
          { source: "verified_page_content_topic", topic: "sleep routines", provenance: "source_fact", sourceId: 42 },
          { source: "age_matched_page_performance", checkpoint: "72h", medianViews: 120, sampleCount: 3 },
        ],
      }),
      actionRow({
        id: "plan-growth-2",
        planId: "plan-mixed",
        localDate: days[2]!.date,
        // Some old imports stored a placeholder product id alongside this
        // objective; the objective still must not make it a product post.
        productId: "legacy-product-free-marker",
        recommendedContentJson: {
          ...actionContent,
          contentObjective: "product_free_growth_content",
          productName: null,
          creativePlan: {
            contentType: "general_knowledge",
            topic: "daily wellness",
            presentationStyle: "host-led explainer",
            narrativeApproach: "practical lesson",
            hook: "Open with a question about daily wellness.",
            dramaUniverse: "River Town Stories",
            durationSeconds: 42,
            publishHourLocal: 20,
            experiment: null,
          },
        },
        evidenceJson: [{ source: "page_growth_strategy", origin: "user_edited" }],
      }),
      actionRow({
        id: "legacy-accepted-product-free",
        planId: "plan-mixed",
        localDate: days[1]!.date,
        productId: null,
        state: "accepted",
        recommendedContentJson: {
          ...actionContent,
          productName: null,
          contentObjective: "product_free_growth_content",
        },
      }),
    ];
    const planReadActions = [
      actionRows[0]!,
      actionRows[3]!,
      actionRow({
        id: "created-growth-1",
        planId: "plan-mixed",
        localDate: days[1]!.date,
        recommendedContentJson: { ...actionContent, contentObjective: "new_product_test" },
      }),
      actionRow({
        id: "created-growth-2",
        planId: "plan-mixed",
        localDate: days[2]!.date,
        recommendedContentJson: { ...actionContent, contentObjective: "new_product_test" },
      }),
    ];
    const db = createDb(
      [
        [],
        [{ maxPreparationsPerDay: 1 }],
        [],
        [],
        [],
        [],
        actionRows,
        planReadActions,
      ],
      [[plan], [{ id: "created-growth-1" }], [], [{ id: "created-growth-2" }], [], []],
      [[], [], []]
    );
    mocks.getDb.mockReturnValue(db);

    const result = await generateSocialGrowthDailyPlan({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
      requestId: "request-mixed",
      horizonDays: 2,
    });

    const persistedActions = db.insertedValues.filter(value =>
      (value as Record<string, unknown>).actionType === "create_content"
    ) as Array<Record<string, unknown>>;
    expect(persistedActions).toHaveLength(2);
    expect(persistedActions.every(action => Boolean(action.productId))).toBe(true);
    expect(result.sourceFreshness.targetPostsPerDay).toBe(1);
    expect(persistedActions[0]?.recommendedContentJson).toMatchObject({
      contentObjective: "new_product_test",
      creativePlan: {
        topic: "Face cream",
        dramaUniverse: "River Town Stories",
        durationSeconds: 42,
        publishHourLocal: 20,
        experiment: { checkpoints: ["24h", "72h", "7d"] },
      },
    });
    expect(result.actions).toHaveLength(3);
    expect(result.actions.every(action => action.actionType === "create_content" && Boolean(action.productId))).toBe(true);
    expect(db.updatedValues.filter(value =>
      (value as Record<string, unknown>).reason === "Superseded by daily target and product-only plan"
    )).toHaveLength(2);
  });

  it("fills remaining daily product slots when a prior plan already has one active item", async () => {
    const currentCoverage = { ...coverageDay, planned: 9 };
    const products = Array.from({ length: 10 }, (_, index) => ({
      ...product,
      productId: `decor-${index + 1}`,
      productName: `Decor product ${index + 1}`,
      pageState: index === 0 ? "previously_produced" : "new_to_page",
      recommendation: index === 0 ? "rotate_content_angle" : "try_new_product",
      matchingPageTerms: ["ตกแต่งบ้าน"],
    }));
    const activeAction = actionRow({
      id: "active-action-1",
      planId: "old-plan",
      productId: "decor-1",
      localDate: "2026-12-11",
    });
    const plan = {
      id: "plan-2", tenantId: "tenant-a", pageId: 7, requestedByUserId: 21,
      startDate: "2026-12-11", horizonDays: 0, timezone: "Asia/Bangkok",
      timezoneSource: "connection",
      sourceFreshnessJson: { analytics: "fresh", catalog: "fresh", coverage: [currentCoverage] },
      sourceDigest: "digest-2", requestId: "request-2",
      generatedAt: new Date("2026-12-10T17:30:00.000Z"),
    };
    const planActions = [activeAction, ...Array.from({ length: 9 }, (_, index) =>
      actionRow({ id: `new-action-${index + 1}`, productId: `decor-${index + 2}` })
    )];
    const db = createDb(
      [
        [],
        [{ maxPreparationsPerDay: 10 }],
        [], // keyword evidence
        [], // active tracked keywords
        [], // scheduled posts
        [], // existing Auto Review runs
        [activeAction], // active Social Growth actions
        planActions, // plan read model
      ],
      [[plan], ...Array.from({ length: 9 }, (_, index) => [{ id: `new-action-${index + 1}` }])]
    );
    mocks.getDb.mockReturnValue(db);
    mocks.getPage.mockResolvedValue({
      ...pageResult(),
      pageKeywords: { topHashtags: [{ keyword: "#ตกแต่งบ้าน" }] },
      coverage: [currentCoverage],
      contentMemory: { items: [] },
    });
    mocks.listProductOpportunities.mockResolvedValue(products);

    const result = await generateSocialGrowthDailyPlan({
      tenantId: "tenant-a", userId: 21, pageId: 7,
      requestId: "request-2", horizonDays: 0,
    });

    const newProductActions = db.insertedValues.filter(value =>
      (value as Record<string, unknown>).actionType === "create_content"
    ) as Array<Record<string, unknown>>;
    expect(newProductActions).toHaveLength(9);
    expect(new Set(newProductActions.map(action => action.productId)).size).toBe(9);
    expect(newProductActions.map(action => action.productId)).not.toContain("decor-1");
    expect(result.id).toBe("plan-2");
  });

  it("supersedes one stale recommendation when linked work already occupies one of five daily slots", async () => {
    const currentCoverage = { ...coverageDay, planned: 1, production: 1 };
    const products = Array.from({ length: 6 }, (_, index) => ({
      ...product,
      productId: `quota-product-${index + 1}`,
      productName: `Quota product ${index + 1}`,
      pageState: "previously_produced",
      recommendation: "rotate_content_angle",
    }));
    const linkedWork = actionRow({
      id: "quota-linked-work",
      productId: "quota-product-1",
      actionType: "continue_existing_work",
      state: "continue_existing_work",
      recommendedContentJson: {
        ...actionContent,
        contentObjective: "continue_existing_work",
      },
      sourceRefsJson: [{ sourceType: "auto_review_run", sourceId: "run-1", productId: "quota-product-1" }],
    });
    const recommendations = products.slice(0, 5).map((item, index) =>
      actionRow({
        id: `quota-recommendation-${index + 1}`,
        productId: item.productId,
        recommendedContentJson: {
          ...actionContent,
          productName: item.productName,
        },
      })
    );
    const activeActions = [linkedWork, ...recommendations];
    const plan = {
      id: "plan-quota-reconciliation",
      tenantId: "tenant-a",
      pageId: 7,
      requestedByUserId: 21,
      startDate: currentCoverage.date,
      horizonDays: 0,
      timezone: "Asia/Bangkok",
      timezoneSource: "connection",
      sourceFreshnessJson: { targetPostsPerDay: 5, coverage: [currentCoverage] },
      sourceDigest: "digest-quota-reconciliation",
      requestId: "request-quota-reconciliation",
      generatedAt: new Date("2026-12-10T17:30:00.000Z"),
    };
    const db = createDb(
      [
        [],
        [{ maxPreparationsPerDay: 5 }],
        [], // keyword evidence
        [], // active tracked keywords
        [], // scheduled posts
        [], // active Auto Review runs
        activeActions,
        activeActions, // plan read model
      ],
      [[plan], [], []],
      [[recommendations[4]]]
    );
    mocks.getDb.mockReturnValue(db);
    mocks.getPage.mockResolvedValue({
      ...pageResult(),
      coverage: [currentCoverage],
      contentMemory: { items: [] },
    });
    mocks.listProductOpportunities.mockResolvedValue(products);

    const result = await generateSocialGrowthDailyPlan({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
      requestId: "request-quota-reconciliation",
      horizonDays: 0,
    });

    expect(db.updatedValues).toContainEqual({
      state: "skipped",
      reason: "Superseded by daily target and product-only plan",
      changedByUserId: null,
      updatedAt: expect.any(Date),
    });
    expect(result.actions).toHaveLength(5);
    expect(result.actions.filter(action => action.actionType === "create_content")).toHaveLength(4);
  });

  it("records an accepted action with actor and source audit fields and replays the same request idempotently", async () => {
    const current = actionRow();
    const updated = actionRow({
      state: "accepted",
      acceptedAt: new Date("2026-12-10T17:30:00.000Z"),
      updatedAt: new Date("2026-12-10T17:30:00.001Z"),
    });
    const requestPayload = {
      decision: "accepted",
      reason: "Approved for this Page",
      snoozedUntil: null,
      override: null,
    };
    const payloadDigest = createHash("sha256")
      .update(JSON.stringify(requestPayload))
      .digest("hex");
    const priorEvent = {
      id: "event-1",
      payloadJson: { payloadDigest },
    };
    const db = createDb(
      [
        [{ pageId: 7 }],
        [current],
        [],
        [{ pageId: 7 }],
        [updated],
        [priorEvent],
      ],
      [[], []],
      [[updated]]
    );
    mocks.getDb.mockReturnValue(db);

    const input = {
      tenantId: "tenant-a",
      userId: 21,
      actionId: "action-1",
      requestId: "decision-request-1",
      decision: "accepted" as const,
      reason: "Approved for this Page",
      expectedUpdatedAt: current.updatedAt.toISOString(),
    };
    const first = await updateSocialGrowthDailyAction(input);
    const replay = await updateSocialGrowthDailyAction(input);

    expect(first.state).toBe("accepted");
    expect(replay.state).toBe("accepted");
    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.insertedValues[0]).toMatchObject({
      tenantId: "tenant-a",
      actionId: "action-1",
      actorUserId: 21,
      actorType: "user",
      eventType: "accepted",
      idempotencyKey: "decision-request-1",
      payloadJson: expect.objectContaining({
        reason: "Approved for this Page",
        payloadDigest,
      }),
    });
  });

  it("rejects accepting a product-free growth recommendation", async () => {
    const current = actionRow({
      productId: null,
      recommendedContentJson: {
        ...actionContent,
        contentObjective: "product_free_growth_content",
        productName: null,
      },
    });
    const db = createDb(
      [[{ pageId: 7 }], [current]]
    );
    mocks.getDb.mockReturnValue(db);

    await expect(updateSocialGrowthDailyAction({
      tenantId: "tenant-a",
      userId: 21,
      actionId: "action-1",
      requestId: "accept-product-free-1",
      decision: "accepted",
      expectedUpdatedAt: current.updatedAt.toISOString(),
    })).rejects.toMatchObject<Partial<TRPCError>>({ code: "PRECONDITION_FAILED" });

    expect(mocks.listProductOpportunities).not.toHaveBeenCalled();
    expect(db.updatedValues).toEqual([]);
  });

  it("rejects reuse of an action request id when the decision payload changes", async () => {
    const row = actionRow({ state: "accepted" });
    const changedPayload = {
      decision: "skipped",
      reason: null,
      snoozedUntil: null,
      override: null,
    };
    const db = createDb([
      [{ pageId: 7 }],
      [row],
      [{ id: "event-1", payloadJson: { payloadDigest: "different-payload" } }],
    ]);
    mocks.getDb.mockReturnValue(db);

    await expect(
      updateSocialGrowthDailyAction({
        tenantId: "tenant-a",
        userId: 21,
        actionId: "action-1",
        requestId: "decision-request-1",
        decision: changedPayload.decision,
        expectedUpdatedAt: row.updatedAt.toISOString(),
      })
    ).rejects.toMatchObject<Partial<TRPCError>>({ code: "CONFLICT" });
  });

  it("persists a user override with revised product and creative direction", async () => {
    const current = actionRow();
    const updated = actionRow({
      state: "overridden",
      productId: "product-2",
      updatedAt: new Date("2026-12-10T17:30:00.001Z"),
      recommendedContentJson: {
        ...actionContent,
        contentObjective: "product_angle_rotation",
        contentKeywords: ["new moisturizer review"],
        contentAngle: "before and after demo",
      },
    });
    const db = createDb(
      [[{ pageId: 7 }], [current], []],
      [[], []],
      [[updated]]
    );
    mocks.getDb.mockReturnValue(db);
    mocks.listProductOpportunities.mockResolvedValue([
      {
        ...product,
        productId: "product-2",
        recommendation: "rotate_content_angle",
      },
    ]);

    const result = await updateSocialGrowthDailyAction({
      tenantId: "tenant-a",
      userId: 21,
      actionId: "action-1",
      requestId: "override-request-1",
      decision: "overridden",
      reason: "Use the refreshed moisturizer instead",
      expectedUpdatedAt: current.updatedAt.toISOString(),
      override: {
        productId: "product-2",
        contentObjective: "product_angle_rotation",
        contentKeywords: ["new moisturizer review"],
        creativeDirection: { angle: "before and after demo" },
      },
    });

    expect(result).toMatchObject({
      state: "overridden",
      productId: "product-2",
      contentObjective: "product_angle_rotation",
      contentKeywords: ["new moisturizer review"],
      contentAngle: "before and after demo",
    });
    expect(db.insertedValues[0]).toMatchObject({
      actorUserId: 21,
      actorType: "user",
      eventType: "overridden",
      idempotencyKey: "override-request-1",
      reason: "Use the refreshed moisturizer instead",
    });
    expect(db.insertedValues[1]).toMatchObject({
      eventType: "social_growth_daily_action_updated",
      userId: 21,
      metadata: expect.objectContaining({
        pageId: 7,
        actionId: "action-1",
        toState: "overridden",
        productId: "product-2",
      }),
    });
  });

  it.each([
    {
      decision: "skipped" as const,
      fromState: "recommended",
      expectedState: "skipped",
    },
    {
      decision: "snoozed" as const,
      fromState: "recommended",
      snoozedUntil: "2026-12-11T17:30:00.000Z",
      expectedState: "snoozed",
    },
    {
      decision: "continue_existing_work" as const,
      fromState: "accepted",
      sourceRefsJson: [{ sourceType: "auto_review_run", sourceId: "run-1" }],
      expectedState: "continue_existing_work",
    },
    {
      decision: "completed" as const,
      fromState: "accepted",
      expectedState: "completed",
    },
  ])(
    "persists the $decision decision as a user-attributed, auditable transition",
    async ({
      decision,
      fromState,
      snoozedUntil,
      sourceRefsJson,
      expectedState,
    }) => {
      const current = actionRow({
        state: fromState,
        ...(sourceRefsJson ? { sourceRefsJson } : {}),
      });
      const updated = actionRow({
        state: expectedState,
        ...(sourceRefsJson ? { sourceRefsJson } : {}),
        changedByUserId: 21,
        completedAt:
          decision === "completed"
            ? new Date("2026-12-10T17:30:00.000Z")
            : null,
        snoozedUntil: snoozedUntil ? new Date(snoozedUntil) : null,
        updatedAt: new Date("2026-12-10T17:30:00.001Z"),
      });
      const db = createDb(
        [[{ pageId: 7 }], [current], []],
        [[], []],
        [[updated]]
      );
      mocks.getDb.mockReturnValue(db);

      const result = await updateSocialGrowthDailyAction({
        tenantId: "tenant-a",
        userId: 21,
        actionId: "action-1",
        requestId: `decision-${decision}`,
        decision,
        reason: `User chose ${decision}`,
        expectedUpdatedAt: current.updatedAt.toISOString(),
        ...(snoozedUntil ? { snoozedUntil } : {}),
      });

      expect(result.state).toBe(expectedState);
      expect(db.updatedValues[0]).toMatchObject({
        state: expectedState,
        changedByUserId: 21,
        ...(snoozedUntil ? { snoozedUntil: new Date(snoozedUntil) } : {}),
        ...(decision === "completed"
          ? { completedAt: new Date("2026-12-10T17:30:00.000Z") }
          : {}),
      });
      expect(db.insertedValues[0]).toMatchObject({
        tenantId: "tenant-a",
        actionId: "action-1",
        actorUserId: 21,
        actorType: "user",
        eventType: decision,
        fromState,
        toState: expectedState,
        reason: `User chose ${decision}`,
        idempotencyKey: `decision-${decision}`,
      });
      expect(db.insertedValues[1]).toMatchObject({
        eventType: "social_growth_daily_action_updated",
        userId: 21,
        metadata: expect.objectContaining({
          tenantId: "tenant-a",
          pageId: 7,
          actionId: "action-1",
          fromState,
          toState: expectedState,
        }),
      });
    }
  );

  it("attaches an existing Auto Review run and worker once when preparation is replayed", async () => {
    const acceptedAction = actionRow({ state: "accepted" });
    const linkedAction = actionRow({
      state: "accepted",
      sourceRefsJson: [
        {
          sourceType: "auto_review_run",
          sourceId: "run-1",
          workerJobId: "worker-1",
          productId: "product-1",
          status: "running",
        },
      ],
    });
    const run = {
      id: "run-1",
      productId: "product-1",
      status: "running",
      metadataJson: {
        referenceAnchors: {
          sourceMetadata: {
            auditMetadata: {
              socialGrowth: { dailyActionId: "action-1", pageId: 7 },
            },
          },
        },
      },
    };
    const worker = { id: "worker-1", status: "running" };
    const db = createDb(
      [
        [{ pageId: 7 }],
        [run],
        [worker],
        [acceptedAction],
        [],
        [{ pageId: 7 }],
        [run],
        [worker],
        [linkedAction],
        [{ id: "event-1" }],
      ],
      [[], []],
      [[linkedAction]]
    );
    mocks.getDb.mockReturnValue(db);

    const input = {
      tenantId: "tenant-a",
      userId: 21,
      dailyActionId: "action-1",
      requestId: "prepare-request-1",
      autoReviewRunId: "run-1",
    };
    const first = await linkSocialGrowthPreparedAutoReviewRun(input);
    const replay = await linkSocialGrowthPreparedAutoReviewRun(input);

    expect(first.sourceRefs).toEqual(linkedAction.sourceRefsJson);
    expect(replay.sourceRefs).toEqual(linkedAction.sourceRefsJson);
    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.insertedValues[0]).toMatchObject({
      tenantId: "tenant-a",
      actionId: "action-1",
      actorUserId: 21,
      actorType: "user",
      eventType: "auto_review_prepared",
      idempotencyKey: "auto-review-prepared:run-1",
      payloadJson: {
        autoReviewRunId: "run-1",
        workerJobId: "worker-1",
      },
    });
  });
});
