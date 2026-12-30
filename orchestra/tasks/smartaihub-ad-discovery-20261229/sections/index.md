<!-- PROJECT_CONFIG
runtime: typescript-pnpm
test_command: npm --workspace apps/extension run test:update
END_PROJECT_CONFIG -->

<!-- SECTION_MANIFEST
section-01-backend-meta-source
section-02-candidate-normalization
section-03-extension-ad-mode
section-04-smartaihub-web-mode
section-05-product-page-affiliate-capture
END_MANIFEST -->

# Implementation Sections Index

| Section | Depends On | Blocks | Parallelizable |
|---|---|---|---|
| section-01-backend-meta-source | - | section-03-extension-ad-mode | Yes |
| section-02-candidate-normalization | - | section-03-extension-ad-mode | Yes |
| section-03-extension-ad-mode | section-01-backend-meta-source, section-02-candidate-normalization | - | No |
| section-04-smartaihub-web-mode | section-01-backend-meta-source | - | No |
| section-05-product-page-affiliate-capture | section-03-extension-ad-mode | - | No |

## Execution order

1. `section-01-backend-meta-source` and `section-02-candidate-normalization` provide shared contracts.
2. `section-03-extension-ad-mode` wires the tested contracts into the Extension Product List.
3. `section-04-smartaihub-web-mode` wires the authenticated search contract into the normal web app.
4. `section-05-product-page-affiliate-capture` reuses product-page capture and performs exact Affiliate lookup without changing the active Shopee tab.

## Section summaries

### section-01-backend-meta-source

Implement the Python Graph API adapter and tenant-scoped API proxy for Extension bearer auth and regular SmartAIHub session auth. Requirements: R2, R3, R8, R12, R13. Owned paths: `python-backend/app/api/meta_ad_library.py`, `python-backend/app/main.py`, `python-backend/tests/unit/api/test_meta_ad_library.py`, `apps/web/server/routes/marketplaceCapture.ts` and its focused route tests. Completion: user/tenant identity comes from the validated caller; token stays server-side; active filter, country, timeout, pagination and safe error mapping are verified. If Meta API access is unavailable, return a safe actionable error while both normal product surfaces remain available.

### section-02-candidate-normalization

Add optional ad metadata and pure normalization/URL/dedup helpers. Requirements: R4, R5, R6, R10, R11. Owned paths: `apps/extension/src/shared/types.ts`, new `apps/extension/src/shared/metaAdDiscovery.ts` and its test. Completion: direct/redirected Shopee URLs are validated; unresolved records stay unique by Library ID; merging does not drop affiliate fields. No network resolution of short links.

### section-03-extension-ad-mode

Add the separate Product List source mode, independent search/results, partial/empty/error/loading states, pagination, filtering/sorting, snapshot links, manual URL association, and existing Queue/Send wiring for resolved candidates only. Requirements: R1, R2, R3, R6, R7, R9, R11, R12, R14. Owned paths: `apps/extension/src/panel/App.tsx`, `apps/extension/src/panel/style.css` only if existing classes cannot express the UI. Completion: build passes and normal search state/defaults/Queue remain unchanged. Do not introduce Meta DOM scraping.

### section-04-smartaihub-web-mode

Add an authenticated regular-web-app entry from Marketplace Capture and searchable Meta ad results using the same API endpoint. Requirements: R1, R2, R3, R6, R9, R11, R12, R13, R14. Owned paths: `apps/web/client/src/pages/MarketplaceAdsDiscovery.tsx`, `apps/web/client/src/App.tsx`, `apps/web/client/src/pages/MarketplaceCaptureProducts.tsx` (entry link), and directly related tests. Completion: signed-in web users can search, inspect conditions/partial coverage, open chosen Ads Library or a validated attached Shopee URL; no Meta token reaches the browser, and no claim is made that web can read Shopee Affiliate session data.

### section-04-smartaihub-web-mode

Add an authenticated regular-web-app entry from Marketplace Capture and searchable Meta ad results using the same API endpoint. Requirements: R1, R2, R3, R6, R9, R11, R12, R13, R14. Owned paths: `apps/web/client/src/pages/MarketplaceAdsDiscovery.tsx`, `apps/web/client/src/App.tsx`, `apps/web/client/src/pages/MarketplaceCaptureProducts.tsx` (entry link), plus route tests as appropriate. Completion: signed-in web users can search, inspect conditions/partial coverage, open chosen Ads Library or valid attached Shopee URL; no Meta token reaches the browser, and no claim is made that web can read Shopee Affiliate session data.

### section-05-product-page-affiliate-capture

When a user opens a Shopee product page with `shop_id/item_id` in the URL, automatically check only that exact product through the logged-in Shopee Affiliate context without taking focus from the product tab. Reuse the existing product detail/image capture and Capture Review upload flow. Requirements: exact product identity, separate Affiliate states, visible data source/time, and capture continuity when commission lookup fails. Owned paths: `apps/extension/src/panel/App.tsx`, `apps/extension/src/content/utils/number.ts`, `apps/extension/src/shared/types.ts`, `apps/extension/src/shared/shopeeAffiliateCommission.ts`, and the focused commission test. Completion: local focused tests and Extension build pass; API errors never produce a verified commission or block SmartAIHub capture.
