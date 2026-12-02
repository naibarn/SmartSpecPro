import { describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { buildMarketplaceAiCategoryWhere } from "../marketplaceProductService";

describe("Marketplace Capture AI category filter", () => {
  const dialect = new PgDialect();

  it("matches a suggested category only within the active tenant", () => {
    const where = buildMarketplaceAiCategoryWhere("tenant-1", "COSMETICS");
    const query = dialect.sqlToQuery(where!);

    expect(query.sql).toMatch(
      /EXISTS\s*\(\s*SELECT 1 FROM public\.marketplace_product_compliance_profiles/
    );
    expect(query.sql).toContain('"marketplace_products"."id"');
    expect(query.params).toEqual(["tenant-1", "COSMETICS"]);
  });

  it("finds products without an AI category while excluding suggestions from other tenants", () => {
    const where = buildMarketplaceAiCategoryWhere("tenant-1", "UNCLASSIFIED");
    const query = dialect.sqlToQuery(where!);

    expect(query.sql).toMatch(
      /NOT EXISTS\s*\(\s*SELECT 1 FROM public\.marketplace_product_compliance_profiles/
    );
    expect(query.sql).toContain("ai_suggested_category_id IS NOT NULL");
    expect(query.params).toEqual(["tenant-1"]);
  });

  it("does not match a regulated category without tenant context", () => {
    const where = buildMarketplaceAiCategoryWhere(undefined, "COSMETICS");
    expect(dialect.sqlToQuery(where!).sql).toBe("false");
  });
});
