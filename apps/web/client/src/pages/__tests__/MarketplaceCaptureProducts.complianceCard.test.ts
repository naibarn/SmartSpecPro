import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../MarketplaceCaptureProducts.tsx"),
  "utf-8",
);
const cardSource = source.slice(
  source.indexOf("function productCard(product: any)"),
  source.indexOf("const selectedListProduct"),
);

describe("Marketplace Capture product card compliance cues", () => {
  it("shows the suggested AI category and confidence, or clearly marks it unclassified", () => {
    expect(cardSource.includes("{copy.aiCategory}:")).toBe(true);
    expect(cardSource.includes("complianceCategoryLabel(product.aiSuggestedCategoryId, language)")).toBe(true);
    expect(cardSource.includes("copy.aiUnclassified")).toBe(true);
    expect(cardSource.includes("classificationConfidenceLabel(product.aiSuggestionConfidence, language)")).toBe(true);
  });

  it("styles the product compliance destination like the other card actions", () => {
    expect(cardSource.includes("<AstryxLink")).toBe(true);
    expect(cardSource.includes('className="inline-flex min-h-9 items-center gap-1 rounded-md border bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"')).toBe(true);
    expect(cardSource.includes('<ShieldCheck className="mr-1 h-3.5 w-3.5"')).toBe(true);
  });
});
