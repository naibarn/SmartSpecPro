import { describe, expect, it } from "vitest";
import {
  decodeMarketplaceAutoReviewProductIdPathSegment,
  isMarketplaceAutoReviewNoProductId,
} from "../productContext";

describe("marketplace auto-review product context", () => {
  it("decodes the N/A sentinel from a URL-encoded route segment", () => {
    const productId = decodeMarketplaceAutoReviewProductIdPathSegment(
      "N%2FA"
    );

    expect(productId).toBe("N/A");
    expect(isMarketplaceAutoReviewNoProductId(productId)).toBe(true);
  });

  it("preserves ordinary IDs and malformed percent escapes", () => {
    expect(decodeMarketplaceAutoReviewProductIdPathSegment("product-123")).toBe(
      "product-123"
    );
    expect(decodeMarketplaceAutoReviewProductIdPathSegment("product-%ZZ")).toBe(
      "product-%ZZ"
    );
  });
});
