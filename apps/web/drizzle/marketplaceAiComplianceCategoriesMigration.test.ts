import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { marketplaceProductComplianceProfiles } from "./schema";

const migration = readFileSync(
  new URL("./0469_marketplace_ai_compliance_categories.sql", import.meta.url),
  "utf8"
);

describe("Marketplace AI compliance category migration", () => {
  it("persists AI suggestions separately from reviewed category and marketplace fields", () => {
    for (const column of [
      "ai_suggested_category_id",
      "ai_suggested_product_kind",
      "ai_suggestion_confidence",
      "ai_suggestion_input_digest",
      "ai_suggestion_updated_at",
    ])
      expect(migration).toContain(`ADD COLUMN IF NOT EXISTS ${column}`);
    expect(migration).toContain(
      "marketplace_product_compliance_profiles_ai_category_idx"
    );
    expect(migration).not.toMatch(
      /DROP\s+(TABLE|COLUMN|INDEX)|TRUNCATE|DELETE\s+FROM/i
    );
  });

  it("keeps schema fields distinct from user reviewed classification fields", () => {
    const columns = getTableColumns(marketplaceProductComplianceProfiles);
    for (const name of [
      "aiSuggestedCategoryId",
      "aiSuggestedProductKind",
      "aiSuggestionConfidence",
      "aiSuggestionInputDigest",
      "aiSuggestionUpdatedAt",
      "categoryId",
      "classificationStatus",
    ])
      expect(columns[name as keyof typeof columns]).toBeDefined();
  });

  it("registers as the next additive migration", () => {
    const journal = JSON.parse(
      readFileSync(new URL("./meta/_journal.json", import.meta.url), "utf8")
    ) as {
      entries: Array<{
        idx: number;
        version: string;
        tag: string;
        breakpoints: boolean;
      }>;
    };
    expect(journal.entries.at(-1)).toMatchObject({
      idx: 469,
      version: "7",
      tag: "0469_marketplace_ai_compliance_categories",
      breakpoints: true,
    });
  });
});
