import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));

import { listMarketplaceAutoReviewRuns } from "../marketplaceAutoReviewService";

function setupDatabaseCapture() {
  let whereClause: unknown;
  const query: Record<string, any> = {};
  query.from = vi.fn(() => query);
  query.where = vi.fn((condition: unknown) => {
    whereClause = condition;
    return query;
  });
  query.orderBy = vi.fn(() => query);
  query.limit = vi.fn(() => query);
  query.offset = vi.fn(async () => []);
  mocks.getDb.mockResolvedValue({ select: vi.fn(() => query) });

  return {
    whereSql: () => new PgDialect().sqlToQuery(whereClause as never).sql,
  };
}

describe("Marketplace Auto Review run list content filters", () => {
  beforeEach(() => mocks.getDb.mockReset());

  it("excludes product reviews in SQL for the other-content listing", async () => {
    const capture = setupDatabaseCapture();

    await listMarketplaceAutoReviewRuns(
      { excludeProductReview: true },
      { userId: 42, tenantId: "tenant-1" }
    );

    expect(capture.whereSql()).toContain("<> 'product_review'");
  });

  it("keeps product-review listings on an exact server-side content-mode match", async () => {
    const capture = setupDatabaseCapture();

    await listMarketplaceAutoReviewRuns(
      { contentMode: "product_review" },
      { userId: 42, tenantId: "tenant-1" }
    );

    expect(capture.whereSql()).toContain("= $");
    expect(capture.whereSql()).not.toContain("<> 'product_review'");
  });
});
