/** Stable user-facing product reference for runs created without a marketplace product. */
export const MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID = "N/A" as const;

/** Decode one product-ID path segment without failing on malformed escapes. */
export function decodeMarketplaceAutoReviewProductIdPathSegment(
  value: string
): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function isMarketplaceAutoReviewNoProductId(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.trim().toUpperCase() === MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID
  );
}
