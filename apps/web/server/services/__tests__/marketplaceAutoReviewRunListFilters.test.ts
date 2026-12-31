import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));

import { listMarketplaceAutoReviewRuns } from "../marketplaceAutoReviewService";

function setupDatabaseCapture() {
  let whereClause: unknown;
  let orderByClauses: unknown[] = [];
  const query: Record<string, any> = {};
  query.from = vi.fn(() => query);
  query.where = vi.fn((condition: unknown) => {
    whereClause = condition;
    return query;
  });
  query.orderBy = vi.fn((...clauses: unknown[]) => {
    orderByClauses = clauses;
    return query;
  });
  query.limit = vi.fn(() => query);
  query.offset = vi.fn(async () => []);
  mocks.getDb.mockResolvedValue({ select: vi.fn(() => query) });

  return {
    whereSql: () => new PgDialect().sqlToQuery(whereClause as never).sql,
    orderBySql: () =>
      orderByClauses.map(clause => new PgDialect().sqlToQuery(clause as never).sql),
  };
}

describe("Marketplace Auto Review run list content filters", () => {
  beforeEach(() => mocks.getDb.mockReset());

  it("excludes product review and showcase jobs from the other-content listing", async () => {
    const capture = setupDatabaseCapture();

    await listMarketplaceAutoReviewRuns(
      { excludeProductReview: true },
      { userId: 42, tenantId: "tenant-1" }
    );

    expect(capture.whereSql()).toContain(
      "NOT IN ('product_review', 'product_inspired', 'tips_knowledge_commerce', 'product_showcase')"
    );
  });

  it("groups Product Showcase with product-review jobs in the server-side listing", async () => {
    const capture = setupDatabaseCapture();

    await listMarketplaceAutoReviewRuns(
      { contentMode: "product_review", includeProductShowcase: true },
      { userId: 42, tenantId: "tenant-1" }
    );

    expect(capture.whereSql()).toContain(
      "IN ('product_review', 'product_inspired', 'tips_knowledge_commerce', 'product_showcase')"
    );
    expect(capture.whereSql()).not.toContain("<> 'product_review'");
  });

  it("orders the job list by most recently updated run", async () => {
    const capture = setupDatabaseCapture();

    await listMarketplaceAutoReviewRuns(
      { limit: 50, summary: true },
      { userId: 42, tenantId: "tenant-1" }
    );

    expect(capture.orderBySql()[0]).toContain(
      '"marketplace_auto_review_runs"."updatedAt" desc'
    );
    expect(capture.orderBySql()[1]).toContain(
      '"marketplace_auto_review_runs"."id" desc'
    );
  });
});
