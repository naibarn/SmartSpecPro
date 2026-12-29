# section-04-smartaihub-web-mode

## Objective

Expose the same authenticated Meta Ads Library search in the regular SmartAIHub web app.

## Requirements

R1, R2, R3, R6, R9, R11, R12, R13, R14.

## Owned paths

- `apps/web/client/src/pages/MarketplaceAdsDiscovery.tsx`
- `apps/web/client/src/App.tsx`
- `apps/web/client/src/pages/MarketplaceCaptureProducts.tsx`
- `apps/web/client/src/components/AppPage.tsx` only for needed existing component facade exports
- Focused route/page tests directly related to this feature

## Implementation

- Add an authenticated entry from Marketplace Capture and a dedicated web view.
- Use the same `/api/marketplace-captures/ads-discovery/meta/search` contract as the Extension for EU API search.
- Add manual Meta Ads Library URL import for Thai ads, with optional ad text/date and a validated optional Shopee product URL.
- Keep search conditions and results in page state; support cancellation, pagination, loading, no-ads and partial coverage states.
- Open Ads Library URLs only on explicit user action. Allow attaching a manually entered HTTPS Shopee Thailand product URL after host and product ID validation.
- State that ordinary Thai ads are not exposed by the API, ad counts are not sales data and regular web cannot read a browser's Shopee Affiliate session; use the Extension for the existing Capture Review/affiliate workflow.
- Use AppPage and the existing Astryx facade/components, with semantic HTML and no new raw div/span layout.

## Completion predicate

Focused UI tests and `npm --workspace apps/web run build` pass; the page can search through session auth and does not request or store Meta credentials.
