import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  getPage: vi.fn(),
  listPages: vi.fn(),
}));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../socialGrowthService", () => ({
  getSocialGrowthPage: mocks.getPage,
}));
vi.mock("../socialAnalyticsService", () => ({
  listSocialAnalyticsPages: mocks.listPages,
}));

import {
  consumeSocialGrowthCompanionHandoff,
  createSocialGrowthCompanionHandoff,
  listSocialGrowthProductOpportunities,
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
  dna: { observed: { content: { topProductCategories: [] } } },
  productInventory: { items: [] },
  pageKeywords: { topHashtags: [] },
};

describe("Social Growth product intelligence service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPage.mockResolvedValue(page);
    mocks.listPages.mockResolvedValue([{ id: 7 }]);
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

  it("matches catalogue products to observed Page hashtags and leaves unrelated products unknown", async () => {
    mocks.getPage.mockResolvedValue({
      ...page,
      pageKeywords: {
        topHashtags: [
          { keyword: "#ตกแต่งบ้าน", postCount: 28 },
          { keyword: "#คริสต์มาส", postCount: 12 },
          { keyword: "#ไฟคริสต์มาส", postCount: 10 },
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

    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({
        productId: "christmas-lights",
        suitability: "strong_match",
        matchingPageTerms: expect.arrayContaining(["คริสต์มาส", "ไฟคริสต์มาส"]),
      }),
      expect.objectContaining({
        productId: "tracked-decor",
        suitability: "strong_match",
        matchingPageTerms: ["ตกแต่งบ้าน"],
      }),
      expect.objectContaining({
        productId: "coffee-maker",
        suitability: "unknown",
        matchingPageTerms: [],
      }),
    ]));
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
});
