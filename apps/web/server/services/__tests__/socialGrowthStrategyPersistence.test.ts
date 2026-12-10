import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  listPages: vi.fn(),
}));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../socialAnalyticsService", () => ({
  listSocialAnalyticsPages: mocks.listPages,
}));

import { saveSocialGrowthStrategy } from "../socialGrowthService";

function selectChain(rows: unknown[]) {
  const chain: any = {};
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.limit = vi.fn(async () => rows);
  chain.then = (
    resolve: (value: unknown[]) => unknown,
    reject: (reason?: unknown) => unknown
  ) => Promise.resolve(rows).then(resolve, reject);
  return chain;
}

function createDb(selectRows: unknown[][], insertRows: unknown[][]) {
  const selects = [...selectRows];
  const inserts = [...insertRows];
  const insertedValues: Array<Record<string, unknown>> = [];
  const updatedValues: Array<Record<string, unknown>> = [];
  const db: any = {
    select: vi.fn(() => selectChain(selects.shift() ?? [])),
    execute: vi.fn().mockResolvedValue([]),
    update: vi.fn(() => {
      const chain: any = {};
      chain.set = vi.fn((values: Record<string, unknown>) => {
        updatedValues.push(values);
        return chain;
      });
      chain.where = vi.fn(() => chain);
      chain.then = (
        resolve: (value: unknown[]) => unknown,
        reject: (reason?: unknown) => unknown
      ) => Promise.resolve([]).then(resolve, reject);
      return chain;
    }),
    insert: vi.fn(() => {
      const chain: any = {};
      chain.values = vi.fn((values: Record<string, unknown>) => {
        insertedValues.push(values);
        return chain;
      });
      chain.returning = vi.fn(async () => inserts.shift() ?? []);
      chain.then = (
        resolve: (value: unknown[]) => unknown,
        reject: (reason?: unknown) => unknown
      ) => Promise.resolve([]).then(resolve, reject);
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

function strategyFixture(pageIdentity = "Beauty educator") {
  return {
    pageIdentity,
    positioning: "Practical and honest reviews",
    primaryContentCategories: ["beauty"],
    expansionCategories: ["wellness"],
    productCategoryPreferences: ["skin care"],
    publishingFrequencyPerWeek: 4,
    contentModeDistribution: { product_inspired: 0.7, tips_knowledge: 0.3 },
    mediaFormatPreferences: ["vertical_video"],
    characterPreferences: ["host-a"],
    seriesPreferences: ["honest-review"],
    creativePreferences: ["show real usage"],
    experimentalContentAllocationPercent: 15,
    userOverrides: {
      positioning: "Keep reviews practical, never exaggerated",
    },
  };
}

describe("Social Growth strategy persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listPages.mockResolvedValue([{ id: 7 }]);
  });

  it("writes a new version with evidence-linked DNA version and preserves explicit user overrides", async () => {
    const strategy = strategyFixture();
    const current = { version: 2 };
    const saved = {
      version: 3,
      basedOnDnaVersion: 4,
      origin: "user_edited",
      createdAt: new Date("2026-12-10T12:00:00.000Z"),
      strategyJson: strategy,
    };
    const db = createDb(
      [[current], [{ version: 2 }], [{ version: 4 }]],
      [[saved]]
    );
    mocks.getDb.mockResolvedValue(db);

    const result = await saveSocialGrowthStrategy({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
      expectedVersion: 2,
      strategy,
    });

    expect(result).toMatchObject({
      version: 3,
      basedOnDnaVersion: 4,
      origin: "user_edited",
      strategy: {
        pageIdentity: "Beauty educator",
        userOverrides: {
          positioning: "Keep reviews practical, never exaggerated",
        },
      },
    });
    expect(db.insertedValues[0]).toMatchObject({
      tenantId: "tenant-a",
      pageId: 7,
      version: 3,
      basedOnDnaVersion: 4,
      origin: "user_edited",
      isCurrent: true,
      strategyJson: expect.objectContaining({
        pageIdentity: "Beauty educator",
        positioning: "Practical and honest reviews",
        primaryContentCategories: ["beauty"],
        expansionCategories: ["wellness"],
        productCategoryPreferences: ["skin care"],
        publishingFrequencyPerWeek: 4,
        contentModeDistribution: {
          product_inspired: 0.7,
          tips_knowledge: 0.3,
        },
        mediaFormatPreferences: ["vertical_video"],
        characterPreferences: ["host-a"],
        seriesPreferences: ["honest-review"],
        creativePreferences: ["show real usage"],
        experimentalContentAllocationPercent: 15,
        userOverrides: {
          positioning: "Keep reviews practical, never exaggerated",
        },
      }),
    });
    expect(db.updatedValues).toEqual([{ isCurrent: false }]);
    expect(db.insertedValues[1]).toMatchObject({
      eventType: "social_growth_strategy_saved",
      userId: 21,
      metadata: expect.objectContaining({
        tenantId: "tenant-a",
        pageId: 7,
        version: 3,
        expectedVersion: 2,
      }),
    });
  });

  it("rejects writes for a Page outside the caller's authorized Page set", async () => {
    mocks.listPages.mockResolvedValue([]);
    mocks.getDb.mockReturnValue(createDb([], []));

    await expect(
      saveSocialGrowthStrategy({
        tenantId: "tenant-a",
        userId: 21,
        pageId: 8,
        expectedVersion: null,
        strategy: strategyFixture("Unauthorized"),
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("rejects an outdated strategy version before writing a new version", async () => {
    const db = createDb([[{ version: 3 }]], []);
    mocks.getDb.mockReturnValue(db);

    await expect(
      saveSocialGrowthStrategy({
        tenantId: "tenant-a",
        userId: 21,
        pageId: 7,
        expectedVersion: 2,
        strategy: strategyFixture("New positioning"),
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    expect(db.updatedValues).toEqual([]);
    expect(db.insertedValues).toEqual([]);
  });
});
