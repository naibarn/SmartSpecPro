# section-05-product-page-affiliate-capture

## Objective

When a user opens a Shopee product page that exposes `shop_id/item_id` in its URL, check commission for that exact product and keep the existing product capture ready for SmartAIHub upload without requiring a manual trip to the Affiliate page.

## Requirements

- Reuse automatic product details and image capture already available on a Shopee product page.
- Query the Shopee Affiliate product offer endpoint through an Affiliate tab in the background. Preserve the active Shopee product tab.
- Require an exact item ID match and reject a shop ID mismatch. Never mark a no-match, request failure, or unavailable offer as verified.
- Distinguish exact match, no match, offer unavailable, login required, rate limited, and request error.
- Attach commission source, checked time, IDs, and available rate evidence to the existing capture payload.
- Keep capture and SmartAIHub upload available if Affiliate lookup fails.

## Owned paths

- `apps/extension/src/panel/App.tsx`
- `apps/extension/src/content/utils/number.ts`
- `apps/extension/src/shared/types.ts`
- `apps/extension/src/shared/shopeeAffiliateCommission.ts`
- `apps/extension/src/shared/shopeeAffiliateCommission.test.ts`

## Verification

- `pnpm --filter @smartspec/smartaihub-companion-extension run build`
- Focused Extension shared tests, including exact IDs, mismatched shop, missing offer, login, rate limit, and API error states.
- Confirm the current Capture Review retains product detail/image data and upload controls when Affiliate lookup has no result.

## Completion predicate

Focused tests and Extension build pass. Commission evidence comes only from an exact ID result; a lookup error never blocks capture upload.
