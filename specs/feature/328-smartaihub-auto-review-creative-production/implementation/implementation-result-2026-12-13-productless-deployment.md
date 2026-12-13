# SPEC-328 Productless Auto Review Deployment — 2026-12-13

## Integrated implementation

- Productless Auto Review uses the stable UI identifier `N/A`; the database stores `productId = NULL` and does not create a dummy marketplace product.
- `/marketplace/auto-review` now links to product selection and to the no-product Visual Entertainment flow at `/marketplace/auto-review/new/N/A`.
- The no-product flow uses the existing Auto Review plan, staged storyboard, prompt, and video pipeline. It creates no product references or affiliate basket, while preserving normal product-linked runs.
- Migration `0484_marketplace_auto_review_productless_runs` was applied to the configured development database and verified with a nullable `productId` column.
- Integrated commits: `4ac2a3932e0ff53f6f2a5810f66878523ea5dae9`, `1d9e781cf06ee4c0c1663f31e5910bd22e042381`, and `b1f05ca80a6d63a7fe9dc5d6dd4f1c4af6e589b3`.

## Focused verification

- `MarketplaceAutoReviewNoProductPage.test.tsx` and `marketplaceAutoReviewProductless.test.ts`: 2 files, 7 tests passed.
- Parser check of all 17 changed code files: 17 passed.
- Productless checks cover startable `N/A` plans, empty product references, no-product cast handling, and omission of product placement from the legacy story concept.
- The broader exploratory Auto Review service and staged-pipeline suites remain non-green: 87 failures and 140 passes across two files. The failures reported legacy product-specific and per-shot expectations; this run did not establish a baseline differential, so it is recorded as unresolved verification rather than attributed to the productless change.

## Deployment and runtime verification

- Target: `legacy-debian-dev` at `https://smartaihub.app`, Debian `smartspec-web.service` and `smartspec-node-worker.service`.
- Result: `DEPLOYED_VERIFIED`, release generation `946`.
- Release ID: `smartspec-web-b1f05ca80a6d63a7fe9dc5d6dd4f1c4af6e589b3-b91c675f19a6`.
- Deployed at: `2026-12-13T11:48:52.240136Z`.
- Source SHA: `b1f05ca80a6d63a7fe9dc5d6dd4f1c4af6e589b3`.
- Artifact digest: `sha256:bcbfdb8e490181b8ecbe20f0f7ab522d1d35ff32a1a21c3876c0b7345e262574`.
- Public artifact digest: `sha256:caea46ed3f694cc4bdb6e546eb460f7f0afed045a8ea26c838fc7dad19f00f0b`.
- Runtime receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-b1f05ca80a6d63a7fe9dc5d6dd4f1c4af6e589b3-b91c675f19a6-946.json`.
- Public health check: HTTP 200 in 187 ms, valid SSL, and all configured security headers present.
- API smoke: 12 routes reachable, zero server errors. The smoke utility reported two generic existing warnings: no CORS header on `/api/health` and SPA fallback returning 200 for an unknown route.
- The N/A route returned HTTP 200; its boot JS/CSS and `MarketplaceAutoReviewNoProductPage-BLMuajUX.js` returned HTTP 200. A browser without an authenticated session correctly redirected to `/login` and had no page or console errors. Authenticated creation and provider-rendered video were not exercised in this deployment check.

## Remaining acceptance evidence

- SPEC-328 creative acceptance remains partial. The required playable Surreal Comedy, narrator-led Fantasy/Sci-fi, natural-product Absurd Comedy, and productless samples have not been generated and inspected.
- A user-authenticated end-to-end N/A run should confirm concept draft, storyboard, full video prompt, private rendered preview, and final review in the deployed UI. Provider-rendered samples require an authorized account, usable assets, and available generation credits; no provider render was initiated in this deployment.

## Recovery

The immutable release controller retains the prior healthy artifact and performed healthy rollback on the two failed promotion attempts before the final verified release. Use the same controller for rollback; do not change the service pointer directly.
