# SPEC-327 Implementation Result — 2026-11-30

**Outcome: PARTIAL, deployed to DEV.** SPEC-327 is active and implemented as an additive shared Core service with a Legacy adapter. Commercial publishing fails closed when policy coverage, product classification, required evidence, or the Core service is unresolved. This is not a legal-compliance certification and does not enable Production.

## Incremental checkpoint — 2026-11-30

- Legacy source checkpoint `c410d9709e2822ff7623a3098767fef426074fb6` adds a product-compliance summary to the authenticated Auto Review setup route. It shows category/classification, product authorization, advertising-license and assessment states, scoped findings and policy sources; it offers a server-backed recheck and evidence-review navigation while preserving draft generation on lookup failure.
- Focused UI verification: `MarketplaceAutoReviewCompliancePanel.test.tsx` and `MarketplaceAutoReviewSetupPage.test.tsx`, **2 files / 5 tests passed**. These tests establish the component and route composition only; the browser route check below does not replace authenticated workflow UAT.
- Code inspection confirms scheduled Upload-Post dispatch calls `validateLegacyCommercialPublish` after it claims the due row and before it resolves the provider connection or calls the provider (`apps/web/server/services/uploadPostService.ts:1258`). The earlier gap claiming the due-time check was absent is incorrect and is removed below.
- Canonical build passed for source `848850db05cedc770646ccc3cdf8912ed35b847c`, artifact digest `sha256:55f861435e08637cbb0d269cef07affa313a9dd066dc64b3ff6dcc93e9806326`; Cloudflare staging publication was skipped for the legacy Debian target.
- The immutable `legacy-debian-dev` controller deployed release `smartspec-web-848850db05cedc770646ccc3cdf8912ed35b847c-dd275ba2408b` to `smartaihub.app`, with `smartspec-web.service` and its Node worker reporting runtime revision `848850db05cedc770646ccc3cdf8912ed35b847c`, `HEALTHY`, and health HTTP 200. Public `/`, `/health`, and `/marketplace/auto-review/new/compliance-uat` returned 200; `MarketplaceAutoReviewSetupPage-D39zLGRw.js` returned 200. Anonymous diagnostics correctly returned 403. No authenticated user session was available for browser UAT.

The discovery, repository mapping, regulatory source survey, API/DB/UI proposals, governance model, and implementation roadmap remain in [`docs/architecture/product-advertising-compliance-engine-audit-2026-11-30.md`](../../../../docs/architecture/product-advertising-compliance-engine-audit-2026-11-30.md). This file records implementation and runtime evidence discovered after approval.

## Integrated source and DEV releases

| Repository | Integrated source | Result |
|---|---|---|
| `smartaihub-platform` | `79822daa2fb36bf794ce221453dacb6cc32e53ab` | Core policy API, deterministic evaluator, source-freshness monitor, SDK client, regression/activation controls |
| `SmartSpecPro` | `848850db05cedc770646ccc3cdf8912ed35b847c` | Legacy adapter, product evidence data plane, Vertical Drama tie-in check, publishing gates, Auto Review product compliance UI, admin/product UI, additive migrations |

- Modular DEV controller: `modular-debian-dev`, `aimarkethubs.com`, Core 3200. Result `DEPLOYED_AND_VERIFIED`; Core/Chat/Shell local health returned 200; public shell/login/chat health/module manifest returned 200; anonymous Chat session returned 401. Rollback service/config were retained by the controller.
- Legacy DEV controller: `legacy-debian-dev`, `smartaihub.app`, `smartspec-web.service` on port 3000. Result `DEPLOYED_VERIFIED`; runtime revision matched the integrated source; health returned 200 and anonymous diagnostics returned 403. Public `/`, `/health`, `/healthz`, and the emitted JavaScript entry returned 200; the deployed entry contains the product and admin compliance routes.
- Production target `modular-cloudflare-prod` / `smartsihub.com` remained non-deployable and untouched.

## Shipped architecture

- Core owns versioned policy packs, deterministic decisions, short-lived receipts, service authentication, policy activation/rollback, and source-review freshness. Typed contracts are exported through the Module SDK.
- Legacy owns product identity, classification, evidence references/digests, detailed assessments, and tenant-scoped audit events. The new data plane refers to the existing product and artifact stores; uploaded evidence bytes remain in private object storage.
- Checks are wired to marketplace product intake, Vertical Drama `SCRIPT_STORYBOARD` tie-in review, Auto Review Reel/Photo publishing, social publishing, and UploadPost immediate/schedule creation. Existing generators, jobs, artifacts, and publish services remain in place.
- Final-publish receipts are checked against the exact content digest/version and expiry. Internal scheduled Auto Review dispatch rechecks at due time. Story generation can continue after its commercial tie-in is held.
- Product, admin review, and versioned policy-registry screens are available under authenticated Legacy routes. Product evidence and classification require an authorized reviewer before becoming verified.

## Database and runtime evidence

The existing `smartspec` development database was migrated through the repository's Drizzle runner. Migration `0462_product_compliance_data_plane` added four Legacy tables: product compliance profiles, evidence, assessments, and append-only audit events. Runtime testing exposed a mismatch between channel-neutral Core checks and the original `platform NOT NULL` receipt column; additive migration `0463_nullable_compliance_receipt_platform` corrected that contract without dropping data or columns. The runner applied 0463 and a read-only query verified `platform` is nullable and the migration hash is present in the ledger (row 443; 0462 row 442).

The Legacy DEV process calls Core over `https://127.0.0.1:3200` with a tenant-scoped service token and a locally trusted Workerd certificate. The secret is stored only in the two DEV environment files with restrictive file permissions; it is not in source control or this report.

Authenticated synthetic runtime probes through `LegacyComplianceClient` returned:

- Shopee Affiliate `WEAPONS` commercial publish: `BLOCK`, `commercialPublishAllowed=false`, reason `SHOPEE_AFFILIATE_PROHIBITED_PRODUCT`. The overall verification status remains `UNVERIFIED` because broader Thai commercial coverage is not verified.
- Channel-neutral `CONTINUE_STORY` with unresolved classification: `WARN`, `CLASSIFICATION_REQUIRED`, `storyContinuationAllowed=true`; actions include continuing story generation, removing the tie-in, saving an unpublished draft, and replacing the product.

## Verification

- Legacy focused suite: **8 files / 76 tests passed** (Core client/service, schema/migrations, social publishing, Auto Review Reel/Photo gates).
- Core/Worker focused suite: **21 tests passed**; Module SDK: **5 tests passed**.
- SmartSpecPro Vite build: passed, including 13,872 modules and widget/MapLibre checks. The build reports the repository's existing large-chunk warning.
- Exact-source modular artifact build and Core/Shell/Chat release: passed.
- Exact-source Legacy immutable release and controller runtime verification: passed.
- No repository-wide `npm run typecheck` was run, per shared resource policy.

## Policy and regulatory limits

The registry contains 14 policy versions; only the narrow Shopee Affiliate prohibited-category policy is verified and active. Other Thai legal and platform packs remain unverified. The FDA CKAN API exposes public catalog/DataStore endpoints, but the reviewed product-authorization dataset contains aggregate counts rather than per-product authorization records; no public individual ad-license verification API was established. Shopee Affiliate Open API access is application/eligibility gated and scraping is prohibited by its terms. TikTok Shop API calls require authorized app/creator scopes and have endpoint limits. Meta public policies and Graph API docs do not provide a universal pre-publish verdict API. These findings and primary sources are detailed in the architecture audit.

No external provider credentials were available, so there is no automated regulator/marketplace/social-platform API adapter. No policy crawler or automatic source-diff activation was added. The daily Core monitor identifies stale policy verification; an authorized policy reviewer must still inspect the source and publish a candidate revision.

## Remaining work — keeps SPEC-327 open

1. Implement actual OCR/ASR/frame-time/transcript/overlay analysis and connect it to canonical `worker_jobs`/outbox. Current media scan is advisory and does not analyze media bytes.
2. Add structured claim detection for scripts, storyboard text, captions, hashtags, and creative. Model output may produce review candidates only; legal decisions remain registry-backed.
3. Complete checks at all Auto Review script/storyboard and image/video generation checkpoints. Current shared script check is wired for the Vertical Drama tie-in path; it is not yet universal across generators.
4. Deliver user-operable safe rewrite, claim removal, product replacement, and legally scoped limited-review flows. Current UI supports classification, evidence, review, and policy governance; it does not yet provide these repair workflows.
5. Connect the due-time Upload-Post validation to the media-scan receipt once real media-byte scanning is available. The current due-time dispatch already invokes the shared final-publish gate before the external provider request; unresolved policy/evidence still blocks dispatch.
6. Keep legal policy packs unverified until an authorized legal/policy reviewer validates source, scope, exceptions, evidence, effective dates, and regression cases. The broad Thai legal coverage guard intentionally keeps current commercial publishing closed.
7. Complete authenticated browser/UAT and tenant-isolation review for the new UI and evidence review flows.

Compatibility remains additive: existing products, artifacts, generators, and job identities are preserved; failed/unavailable compliance checks do not delete artifacts or prevent noncommercial story continuation. This release is a useful DEV checkpoint, not final SPEC acceptance.
