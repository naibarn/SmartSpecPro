import { describe, expect, it } from "vitest";
import { assertStagedActiveProductReference } from "../marketplaceAutoReviewStagedCheckpointRouterService";

describe("staged reference manifest product context", () => {
  it("allows an uploaded character as the only reference for productless runs", () => {
    expect(() =>
      assertStagedActiveProductReference(
        { productContextMode: "none", productId: "N/A" },
        [{ role: "character", active: true }]
      )
    ).not.toThrow();
  });

  it("still requires an active product reference for product-backed runs", () => {
    expect(() =>
      assertStagedActiveProductReference(
        { productContextMode: "linked_product", productId: "product-1" },
        [{ role: "character", active: true }]
      )
    ).toThrow("STAGED_ACTIVE_PRODUCT_REFERENCE_REQUIRED");
  });

  it("accepts a product reference when the run is product-backed", () => {
    expect(() =>
      assertStagedActiveProductReference(
        { productContextMode: "linked_product", productId: "product-1" },
        [
          { role: "character", active: true },
          { role: "product", active: true },
        ]
      )
    ).not.toThrow();
  });
});
