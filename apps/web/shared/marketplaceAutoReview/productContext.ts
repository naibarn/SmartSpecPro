/** Stable user-facing product reference for runs created without a marketplace product. */
export const MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID = "N/A" as const;

export function isMarketplaceAutoReviewNoProductId(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.trim().toUpperCase() === MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID
  );
}
