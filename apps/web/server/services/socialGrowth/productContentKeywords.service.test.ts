import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  listPages: vi.fn(),
}));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../socialAnalyticsService", () => ({
  listSocialAnalyticsPages: mocks.listPages,
}));

import {
  listSocialGrowthTrackedProductKeywords,
  saveSocialGrowthTrackedProductKeywords,
  setSocialGrowthTrackedProductKeywordState,
} from "./productIntelligence";

function chain(rows: unknown[]) {
  const result: any = {};
  result.from = vi.fn(() => result);
  result.where = vi.fn(() => result);
  result.orderBy = vi.fn(() => result);
  result.limit = vi.fn(async () => rows);
  result.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return result;
}

function insertChain(rows: unknown[], values: unknown[]) {
  const result: any = {};
  result.values = vi.fn((input: unknown) => {
    values.push(input);
    return result;
  });
  result.onConflictDoUpdate = vi.fn(() => result);
  result.returning = vi.fn(async () => rows);
  result.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return result;
}

describe("Social Growth product content keyword service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listPages.mockResolvedValue([{ id: 7 }]);
  });

  it("counts only published posts whose Auto Review run confirms the selected product", async () => {
    const selects = [
      [
        {
          id: "product-a",
          productName: "Product A",
          productCategory: null,
          brand: null,
          status: "active",
          updatedAt: new Date(),
        },
      ],
      [
        {
          id: "keyword-1",
          keyword: "#กันแดด",
          normalizedKeyword: "กันแดด",
          kind: "hashtag",
          source: "user_entered",
          status: "active",
          createdAt: new Date("2026-12-10T00:00:00.000Z"),
        },
      ],
      [
        {
          id: 1,
          providerPostId: "fb-1",
          status: "published",
          contentText: "ใช้แล้วดี #กันแดด",
          contentLink: null,
          publishedAt: new Date("2026-12-10T00:00:00.000Z"),
          metadata: { autoReviewRunId: "run-a" },
        },
        {
          id: 2,
          providerPostId: "fb-2",
          status: "published",
          contentText: "#กันแดด",
          contentLink: null,
          publishedAt: new Date("2026-12-09T00:00:00.000Z"),
          metadata: { autoReviewRunId: "run-b" },
        },
        {
          id: 3,
          providerPostId: "draft-3",
          status: "draft",
          contentText: "#กันแดด",
          contentLink: null,
          publishedAt: null,
          metadata: { autoReviewRunId: "run-a" },
        },
      ],
      [
        { id: "run-a", productId: "product-a" },
        { id: "run-b", productId: "product-b" },
      ],
      [
        {
          providerPostId: "fb-1",
          snapshotDate: "2026-12-11",
          permalinkUrl: "https://facebook.com/fb-1",
          views: 42,
          likes: 3,
        },
      ],
    ];
    const db = { select: vi.fn(() => chain(selects.shift() ?? [])) };
    mocks.getDb.mockReturnValue(db);

    const result = await listSocialGrowthTrackedProductKeywords({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
      productId: "product-a",
    });

    expect(result).toMatchObject({
      historyCapped: false,
      analyzedPublishedPostCount: 1,
      keywords: [
        {
          id: "keyword-1",
          keyword: "#กันแดด",
          postCount: 1,
          posts: [
            { socialPostId: 1, providerPostId: "fb-1", views: 42, likes: 3 },
          ],
        },
      ],
    });
    expect(db.select).toHaveBeenCalledTimes(5);
  });

  it("normalizes duplicate terms, reactivates them idempotently, and audits the save", async () => {
    const selectRows = [
      [
        {
          id: "product-a",
          productName: "Product A",
          productCategory: null,
          brand: null,
          status: "active",
          updatedAt: new Date(),
        },
      ],
    ];
    const insertedValues: unknown[] = [];
    const insertRows = [[{ id: "tracked-id" }], []];
    const db: any = {
      select: vi.fn(() => chain(selectRows.shift() ?? [])),
      insert: vi.fn(() =>
        insertChain(insertRows.shift() ?? [], insertedValues)
      ),
    };
    db.transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) =>
      callback(db)
    );
    mocks.getDb.mockReturnValue(db);

    await expect(
      saveSocialGrowthTrackedProductKeywords({
        tenantId: "tenant-a",
        userId: 21,
        pageId: 7,
        productId: "product-a",
        terms: [
          { value: "# SPF50 ", kind: "hashtag" },
          { value: "#spf50", kind: "hashtag" },
        ],
      })
    ).resolves.toEqual({ savedCount: 1 });

    expect(insertedValues[0]).toMatchObject([
      {
        tenantId: "tenant-a",
        userId: 21,
        pageId: 7,
        productId: "product-a",
        keyword: "#SPF50",
        normalizedKeyword: "spf50",
        kind: "hashtag",
        status: "active",
      },
    ]);
    expect(insertedValues[1]).toMatchObject({
      eventType: "social_growth_keywords_saved",
      userId: 21,
      metadata: {
        tenantId: "tenant-a",
        pageId: 7,
        productId: "product-a",
        keywordCount: 1,
        keywordIds: ["tracked-id"],
      },
    });
    expect(db.transaction).toHaveBeenCalledOnce();
  });

  it("pauses a term only inside its tenant, Page, and product scope and audits the change", async () => {
    const selectRows = [
      [
        {
          id: "product-a",
          productName: "Product A",
          productCategory: null,
          brand: null,
          status: "active",
          updatedAt: new Date(),
        },
      ],
    ];
    const insertedValues: unknown[] = [];
    const updateValues: unknown[] = [];
    const db: any = {
      select: vi.fn(() => chain(selectRows.shift() ?? [])),
      insert: vi.fn(() => insertChain([], insertedValues)),
      update: vi.fn(() => {
        const update: any = {};
        update.set = vi.fn((value: unknown) => {
          updateValues.push(value);
          return update;
        });
        update.where = vi.fn(() => update);
        update.returning = vi.fn(async () => [{ id: "tracked-id" }]);
        return update;
      }),
    };
    db.transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) =>
      callback(db)
    );
    mocks.getDb.mockReturnValue(db);

    await expect(
      setSocialGrowthTrackedProductKeywordState({
        tenantId: "tenant-a",
        userId: 21,
        pageId: 7,
        productId: "product-a",
        keywordId: "tracked-id",
        status: "paused",
      })
    ).resolves.toEqual({ keywordId: "tracked-id", status: "paused" });

    expect(updateValues[0]).toMatchObject({ status: "paused" });
    expect(insertedValues[0]).toMatchObject({
      eventType: "social_growth_keyword_state_changed",
      metadata: {
        tenantId: "tenant-a",
        pageId: 7,
        productId: "product-a",
        keywordId: "tracked-id",
        status: "paused",
      },
    });
  });
});
