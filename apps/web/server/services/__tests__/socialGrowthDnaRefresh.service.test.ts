import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as tables from "../../../drizzle/schema";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  listPages: vi.fn(),
}));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../socialAnalyticsService", () => ({
  listSocialAnalyticsPages: mocks.listPages,
}));

import { refreshSocialPageDna } from "../socialGrowthService";

type Table = object;

function createDb() {
  const selectQueues = new Map<Table, unknown[][]>([
    [
      tables.socialPages,
      [
        [{ id: 7, pageName: "Tea Page", pageCategory: "Kitchen" }],
        [{ id: 7, pageName: "Tea Page", pageCategory: "Kitchen" }],
      ],
    ],
    [tables.socialPageAnalyticsDaily, [[]]],
    [tables.socialPosts, [[]]],
    [tables.socialPageDnaSnapshots, [[], [{ version: 0 }]]],
    [
      tables.socialPageGrowthStrategies,
      [
        [
          {
            version: 4,
            basedOnDnaVersion: 2,
            origin: "user_edited",
            strategyJson: {
              pageIdentity: "Tea educator",
              positioning: "Practical honest reviews",
              primaryContentCategories: ["Kitchen"],
              expansionCategories: [],
              productCategoryPreferences: ["Kitchen"],
              publishingFrequencyPerWeek: 3,
              contentModeDistribution: {},
              mediaFormatPreferences: [],
              characterPreferences: [],
              seriesPreferences: [],
              creativePreferences: [],
              experimentalContentAllocationPercent: null,
              userOverrides: { positioning: "Practical honest reviews" },
            },
            createdAt: new Date("2026-12-10T11:00:00.000Z"),
          },
        ],
        [
          {
            version: 4,
            basedOnDnaVersion: 2,
            origin: "user_edited",
            strategyJson: {
              pageIdentity: "Tea educator",
              positioning: "Practical honest reviews",
              primaryContentCategories: ["Kitchen"],
              expansionCategories: [],
              productCategoryPreferences: ["Kitchen"],
              publishingFrequencyPerWeek: 3,
              contentModeDistribution: {},
              mediaFormatPreferences: [],
              characterPreferences: [],
              seriesPreferences: [],
              creativePreferences: [],
              experimentalContentAllocationPercent: null,
              userOverrides: { positioning: "Practical honest reviews" },
            },
            createdAt: new Date("2026-12-10T11:00:00.000Z"),
          },
        ],
      ],
    ],
  ]);
  const inserted: Array<{ table: Table; values: unknown }> = [];
  let dnaSnapshotReads = 0;
  const select = vi.fn(() => {
    let table: Table | undefined;
    const chain: any = {};
    chain.from = vi.fn((value: Table) => {
      table = value;
      return chain;
    });
    chain.where = vi.fn(() => chain);
    chain.orderBy = vi.fn(() => chain);
    chain.limit = vi.fn(() => chain);
    chain.then = (
      resolve: (value: unknown[]) => unknown,
      reject: (reason?: unknown) => unknown
    ) => {
      let rows = table ? (selectQueues.get(table)?.shift() ?? []) : [];
      if (table === tables.socialPageDnaSnapshots) {
        dnaSnapshotReads += 1;
        if (dnaSnapshotReads === 3) {
          const persisted = inserted.find(
            entry => entry.table === tables.socialPageDnaSnapshots
          )?.values as Record<string, unknown> | undefined;
          rows = persisted
            ? [
                {
                  ...persisted,
                  createdAt: new Date("2026-12-10T12:00:00.000Z"),
                },
              ]
            : [];
        }
      }
      return Promise.resolve(rows).then(resolve, reject);
    };
    return chain;
  });
  const insert = vi.fn((table: Table) => {
    const chain: any = {};
    chain.values = vi.fn((values: unknown) => {
      inserted.push({ table, values });
      return chain;
    });
    chain.returning = vi.fn(async () => {
      if (table !== tables.socialPageDnaSnapshots) return [];
      const values = inserted.at(-1)?.values as
        Record<string, unknown> | undefined;
      return values
        ? [
            {
              ...values,
              createdAt: new Date("2026-12-10T12:00:00.000Z"),
            },
          ]
        : [];
    });
    chain.then = (
      resolve: (value: unknown[]) => unknown,
      reject: (reason?: unknown) => unknown
    ) => Promise.resolve([]).then(resolve, reject);
    return chain;
  });
  const update = vi.fn(() => {
    const chain: any = {};
    chain.set = vi.fn(() => chain);
    chain.where = vi.fn(() => chain);
    chain.then = (
      resolve: (value: unknown[]) => unknown,
      reject: (reason?: unknown) => unknown
    ) => Promise.resolve([]).then(resolve, reject);
    return chain;
  });
  const db: any = {
    select,
    insert,
    update,
    execute: vi.fn().mockResolvedValue([]),
    transaction: vi.fn(async (callback: (tx: any) => Promise<unknown>) =>
      callback(db)
    ),
    inserted,
  };
  return db;
}

describe("Social Growth DNA refresh service", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T12:00:00.000Z"));
    vi.clearAllMocks();
    mocks.getDb.mockReturnValue(createDb());
    mocks.listPages.mockResolvedValue([{ id: 7 }]);
  });

  afterEach(() => vi.useRealTimers());

  it("persists evidence-backed deterministic DNA once and preserves the user's Growth Strategy", async () => {
    const db = mocks.getDb();

    const first = await refreshSocialPageDna({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
    });
    const replay = await refreshSocialPageDna({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
    });

    expect(first).toMatchObject({
      version: 1,
      confidence: "unavailable",
      strategyVersion: 4,
      idempotent: false,
    });
    expect(replay).toMatchObject({
      version: 1,
      strategyVersion: 4,
      idempotent: true,
    });
    expect(replay.sourceDigest).toBe(first.sourceDigest);
    const snapshots = db.inserted.filter(
      (entry: { table: Table }) => entry.table === tables.socialPageDnaSnapshots
    );
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].values).toMatchObject({
      tenantId: "tenant-a",
      pageId: 7,
      version: 1,
      sourceDigest: first.sourceDigest,
      hypothesesJson: null,
      hypothesisStatus: "not_requested",
      userOverridesJson: {},
      algorithmVersion: "page-dna-v1",
      createdByUserId: 21,
      observedJson: {
        pageIdentity: { name: "Tea Page", category: "Kitchen" },
        metrics: {
          views: { value: null, availability: "unavailable", sampleCount: 0 },
        },
      },
      evidenceJson: expect.arrayContaining([
        expect.objectContaining({
          source: "social_page_analytics_daily",
          sampleCount: 0,
          sourceStatus: "available",
        }),
      ]),
    });
    expect(
      db.inserted.filter(
        (entry: { table: Table }) => entry.table === tables.apiAuditEvents
      )
    ).toHaveLength(1);
    expect(
      db.inserted.some(
        (entry: { table: Table }) =>
          entry.table === tables.socialPageGrowthStrategies
      )
    ).toBe(false);
    expect(db.transaction).toHaveBeenCalledTimes(4);
    expect(mocks.listPages).toHaveBeenCalledWith("tenant-a", 21);
  });

  it("does not refresh DNA for a Page the user cannot access", async () => {
    const db = mocks.getDb();
    mocks.listPages.mockResolvedValue([]);

    await expect(
      refreshSocialPageDna({ tenantId: "tenant-a", userId: 21, pageId: 7 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(db.transaction).not.toHaveBeenCalled();
    expect(db.inserted).toEqual([]);
  });
});
