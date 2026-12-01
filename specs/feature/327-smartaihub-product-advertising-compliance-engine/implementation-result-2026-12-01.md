# SPEC-327 Incremental Implementation Result — 2026-12-01

**Status: PARTIAL, integrated and deployed to DEV.** The current checkpoint preserves product-to-publish traceability across Native and Upload-Post Social Publishing. It does not certify broad legal compliance or authorize Production.

## Integrated change

- Current source: `ab187e3bdea63717a493683b514989379ba62d0c` (`origin/main`).
- Social Publishing now searches the user's workspace-owned products on the server and pages through the full result set with a stable cursor. Search covers product name, brand and product ID. The compact response includes classification, product-authorization and advertising-license status without returning product descriptions, images, or evidence documents.
- The original `listComplianceProductOptions` route keeps its existing array response for backward compatibility. The UI uses the additive `searchComplianceProductOptions` route. Both routes enforce the current user and tenant scope.
- A selected product reference is validated server-side against both the authenticated user and tenant before Native or Upload-Post draft creation. Native posts retain it in the existing `social_posts.metadata` field. Upload-Post drafts retain it in a nullable additive `upload_post_composer_drafts.compliance_product_ref` column and return it when loaded.
- Existing final publishing validation resolves that product reference through the existing product-compliance data plane and forwards its verified evidence to the shared Core. The exact final artifact, media scan, policy and destination checks remain authoritative. Saving an unpublished draft remains available when compliance is unresolved.
- Upload-Post immediate and scheduled requests carry the selected product ref and commercial marker into the existing final validator; scheduled dispatch revalidates again immediately before provider dispatch. Internal product refs are retained in the owning app's job metadata and stripped from metadata sent to Upload-Post.
- The product selector is shared by both gateway lanes. Loading, saving, creating a new draft, immediate publish and scheduled publish keep the UI state aligned with the server-owned product reference.
- The authenticated product-options route requires a tenant context and filters on the current user and tenant. This reuses the existing product and compliance tables rather than creating another product pipeline.

## Verification

- Focused tests: 7 files / 56 tests passed, covering product search and cursor validation, route backward compatibility, owner/tenant checks, Upload-Post draft round-trip, social UI selection, shared final validation, scheduled revalidation and migration safety.
- `git diff --check` and migration journal JSON parsing passed.
- Migration `0467_upload_post_draft_compliance_product` was applied through the repository migration runner after a read-only target/ledger preflight. The target was `smartspec` / `public`; 0466 was the previous applied head and 0467 was the only later journal entry. A second read-only audit confirmed the column exists and the applied ledger hash/timestamp matches 0467.
- ESLint was unavailable for these paths: the workspace has no ESLint configuration. The targeted Prettier check reports style drift in existing large files; those files were not reformatted wholesale. No repository-wide TypeScript check was run under the local resource policy.
- Canonical build and immutable release completed for the exact source SHA above; Cloudflare staging was skipped. Artifact digest: `sha256:34e44837e7c8d41207d6ddb767be5d1e625f364b03cb4dcc8e2f11179a8b51d9`.
- Legacy DEV release: `smartspec-web-ab187e3bdea63717a493683b514989379ba62d0c-60abc3f194ba`, receipt `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-ab187e3bdea63717a493683b514989379ba62d0c-60abc3f194ba-760.json`. `legacy-debian-dev` / `smartaihub.app` runtime and Node worker both report the exact source SHA and `HEALTHY`; health returned 200 and anonymous diagnostics returned 403.
- Public `/social/publishing` returned 200. Emitted `SocialPublishing-XMUsWgKH.js` returned 200 and contains `productSearchLabel`, `productLoadMore`, `complianceProductRef` and `getProductComplianceProfile`.
- Authenticated browser UAT remains unverified because no authenticated browser session was available and the local computer-use sidecar failed to start. Public route and asset checks do not substitute for that UAT.
- `smartaihub-platform` remained at `79822daa2fb36bf794ce221453dacb6cc32e53ab` on both local and remote `main`; this checkpoint made no Modular Core change. Production and Cloudflare resources were untouched.

## Readiness and remaining work

The product-to-Social-Publishing paths, including Upload-Post drafts and final validation handoff, are ready for DEV use. Commercial dispatch still fails closed when policy verification, product classification, authorization/license evidence, media scan, or a current receipt is missing. Broad commercial use is not ready to be represented as legally cleared: Thai legal packs and most platform packs remain `UNVERIFIED` pending authorized source review. The source audit found no documented regulator API with sufficient per-product and advertising-license coverage; no provider credentials were available for gated Shopee/TikTok/Meta APIs.

SPEC-327 remains open for:

1. Authorized legal/policy review of each Thai rule pack, including scope, exceptions, evidence, effective dates and regression fixtures.
2. Authenticated browser UAT and full cross-tenant isolation review for product intake, evidence, admin review, publishing and recovery flows.
3. Shared script/storyboard and generated-media claim checks at all Auto Review and Mini App generation checkpoints. Vertical Drama tie-in checks and consent-bound media scans exist, but generation coverage is not yet universal.
4. User-operable recovery across every applicable flow. Vertical Drama has safe rewrite/removal drafts; broader claim removal, product replacement and limited-review controls are not yet complete in Auto Review and Social Publishing.
5. Final authenticated tenant-isolation UAT and observed end-to-end product/license evidence review remain outstanding. Public asset checks and service tests do not prove a tenant user's complete browser journey.

The 2026-11-30 regulatory-source survey, current architecture, schema/API proposal and policy governance design remain in [`docs/architecture/product-advertising-compliance-engine-audit-2026-11-30.md`](../../../docs/architecture/product-advertising-compliance-engine-audit-2026-11-30.md). This report adds evidence without rewriting that audit.

## Vertical Drama compliance UX checkpoint — 2026-12-01

- Source checkpoint: `382dcdd45f0647fe2a5e4fd1076c2eeefd7dc713` (`origin/main`).
- `VerticalDramaEpisodeWorkspace` gathers shared script/storyboard compliance findings from the latest run for each pipeline stage and keeps one localized status banner visible after the workflow advances. It distinguishes an unavailable service, a commercial review hold, and a non-blocking policy warning; it does not expose backend reason codes. The banner links to the existing Product Tie-in / object tab. No approval logic or generation pipeline changed.
- Focused UI regression: 2 files / 5 tests passed, including persistence after the completed script stage, Thai/English messaging, deep-linking, and suppression of unrelated stage warnings. `git diff --check` passed.
- Exact-source canonical build completed successfully. Legacy DEV release `smartspec-web-382dcdd45f0647fe2a5e4fd1076c2eeefd7dc713-574349a50a38`, receipt `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-382dcdd45f0647fe2a5e4fd1076c2eeefd7dc713-574349a50a38-763.json`, artifact digest `sha256:6c29b5026d8e39ce542974db4a23bbb5c728216a628a416b3fe024f4697d59c3`.
- `release:status` confirms `legacy-debian-dev`, `smartaihub.app`, web and Node worker at the exact source SHA, `DEPLOYED_VERIFIED`, health 200, and anonymous diagnostics 403. Public home, episode route, health route, and `VerticalDramaEpisodePage-DqtZphir.js` returned 200; the served chunk contains Thai and English status copy.
- An adjacent Final Render options test has an assertion mismatch: expected callback payload omits `assemblyMode` and `removeDeadAir`, while the actual payload includes those defaults. This checkpoint does not modify that panel or assertion; it remains separate follow-up work.

This improves Vertical Drama recovery UX only. SPEC-327 remains PARTIAL: authenticated UAT, legal/policy source approval, universal Auto Review/Mini App generated-media coverage, and broader user-operable recovery remain open. This DEV deployment does not certify legal clearance or Production readiness.

## Consent-bound generated-media compliance UX checkpoint — 2026-12-01

- Integrated source: `15e0fec63d1740aa1e4125ce57f52f5a126bec2c` (`origin/main`).
- Added a Vertical Drama episode panel that selects only deduplicated, approved numeric media asset IDs from product-tied shots (maximum 10, matching the existing scan service limit). It requires fresh user consent before requesting the existing OCR/vision scan service; it does not fetch external URLs or replace/delete source artifacts.
- The panel shows Thai/English progress, unavailable/incomplete states, and candidate counts by shot. Findings are explicitly advisory and not legal/publishing clearance. Unrelated story work and existing drafts remain available; final commercial publishing validation remains authoritative.
- Reused existing `marketplaceCapture.listComplianceMediaScans` and `requestComplianceMediaScans` routes/service. No second queue, schema, or scanning pipeline was added.
- Focused tests: 3 files / 11 tests passed, covering consent gating, advisory/result disclosure, no-frame behavior, approved/deduplicated frame selection, the 10-asset cap, and start-frame task resume. `git diff --check` passed. An adjacent wider Vertical Drama page suite previously reported four stale source-text assertions in an untouched storyboard panel; this checkpoint does not modify that panel.
- Canonical Vite build completed successfully (52.58s main client; chunk-size warning remains). Exact-source immutable Legacy DEV release: `smartspec-web-15e0fec63d1740aa1e4125ce57f52f5a126bec2c-688db6bc68a8`; receipt `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-15e0fec63d1740aa1e4125ce57f52f5a126bec2c-688db6bc68a8-764.json`; artifact digest `sha256:c2bee4e13b9bbc97c34b5210d351b84652957c04c47a154b75fb8b6292a02da9`.
- `release:status` verifies target `legacy-debian-dev` / `smartaihub.app`, web and Node worker at the exact source SHA, `DEPLOYED_VERIFIED`, health 200 and anonymous diagnostics 403. Public `/`, `/health` and `/drama-series/series-1/episodes/episode-1` returned 200. `VerticalDramaEpisodePage-AHuBCbnf.js` returned 200 and contains the consent and generated-frame scan UI strings.
- This verifies deployment and public asset delivery, not authenticated browser UAT. Legal/policy owner review, tenant-isolation UAT, universal Auto Review/Mini App coverage, and broader recovery controls remain open. Overall SPEC remains `PARTIAL`.

## Shared-service regression evidence — 2026-12-01

- On the integrated code source `15e0fec63d1740aa1e4125ce57f52f5a126bec2c`, a focused follow-up run passed 5 files / 27 tests: `legacyComplianceMediaScanService`, `legacyComplianceService`, `legacyComplianceClient`, product-options tenant/cursor routes, and the Auto Review compliance panel.
- Coverage confirms explicit media-processing consent, tenant feature gating, rejection of external URLs and unowned media, authenticated owner/current receipt requirements, non-commercial story continuation, final commercial fail-closed behavior for missing or advisory-only media evidence, bounded final digest/provenance handling, and UI retry/recheck without blocking story generation.
- These are mocked service/component regressions, not cross-tenant integration or authenticated browser UAT. Scan-size and duration limits are present in the service, but the current focused test suite does not directly exercise every resource-bound branch. Universal Auto Review/Mini App generated-media coverage remains open.

## Product detail compliance navigation fix — 2026-12-01

- Source: `1a9da31aab33d51a2b707012b89e5ff770556b7c` (`origin/main`). Added a visible **Product compliance** action immediately beside **Edit product** on the Marketplace Capture Product Detail page. It opens `/marketplace-capture/products/${productId}/compliance` using the current product ID, so the route matches the product shown in the page.
- Regression test: 1 file / 1 test passed; it verifies the visible action and current-product route template. `git diff --check` passed.
- Exact-source Legacy DEV release `smartspec-web-1a9da31aab33d51a2b707012b89e5ff770556b7c-411f128b1577`; receipt `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-1a9da31aab33d51a2b707012b89e5ff770556b7c-411f128b1577-774.json`; artifact digest `sha256:c20095b20246ef45e3902ad185192e16c58af85b6bd074151fb52eac813ba80b`.
- `release:status` confirms `legacy-debian-dev` / `smartaihub.app`, exact web and Node-worker SHA, `DEPLOYED_VERIFIED`, health 200, and anonymous diagnostics 403. The supplied product-detail route and its compliance route both returned 200. `MarketplaceCaptureProductDetail-Gfka4C3-.js` returned 200 and contains the visible label and encoded route template.
- This closes the missing navigation affordance for the product-detail screen. Other cross-surface UI, authenticated UAT, and legal/policy review remain open; SPEC-327 remains `PARTIAL`.

## Pre-generation product risk preflight — 2026-12-01

- Integrated source: `088d7c9138cc635ea5d8e38ed765475f246c4549` (`origin/main`).
- Added one shared preflight notice for both Auto Review setup and Vertical Drama Product Tie-in. Before starting a review job, it screens the saved compliance category, Marketplace category hint, existing policy findings, and product title for likely regulated groups such as supplements, cosmetics, food, medicine, and medical devices. Tie-in shows the same notice as soon as it is enabled, including before a Marketplace product is linked when a category has already been selected.
- The notice distinguishes a possible risk signal from verified classification/license evidence. Unknown classification is shown as unknown, and no matching signal is explicitly not presented as clearance. The UI permits story generation and unpublished drafts; the existing final commercial-publish validator remains authoritative.
- The metadata screen is a conservative preflight hint only. It is not a legal classifier, policy verdict, Thai FDA lookup, or authorization verification; it does not use LLM output to decide legality. Legal and platform decisions continue to come from the shared versioned policy assessment and evidence workflow.
- Focused regression: 4 files / 17 tests passed across the shared signal helper, Auto Review compliance panel/setup, and Product Tie-in compliance UI. `git diff --check` passed. A local Prettier executable and project ESLint configuration were unavailable; no repository-wide TypeScript check was run.
- Exact-source Vite build completed successfully. Legacy DEV release: `smartspec-web-088d7c9138cc635ea5d8e38ed765475f246c4549-fc7b80324ce1`; receipt `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-088d7c9138cc635ea5d8e38ed765475f246c4549-fc7b80324ce1-776.json`; artifact digest `sha256:b60451874964b1c16cf131923d58a897c69927dd7f221d3d33a5334422528d97`.
- `legacy-debian-dev` / `smartaihub.app` web and Node worker report the exact source SHA and `DEPLOYED_VERIFIED`; health returned 200 and anonymous diagnostics returned 403. Public Auto Review setup route returned 200. Authenticated browser UAT was not performed.
- This delivers the requested before-start warning UX, while automated category recall, marketplace taxonomy coverage, authorized legal/policy review, authenticated tenant-isolation UAT, and remaining Auto Review/Mini App coverage stay open. SPEC-327 remains `PARTIAL`.
