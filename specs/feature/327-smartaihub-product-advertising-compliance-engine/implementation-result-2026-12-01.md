# SPEC-327 Incremental Implementation Result — 2026-12-01

**Status: PARTIAL, integrated and deployed to DEV.** This checkpoint improves product-to-publish traceability in Social Publishing. It does not certify legal compliance or authorize Production.

## Integrated change

- Source: `1943eb8edac088f3fdb3bdcf1fd002ec7ea6ecc7` (`origin/main`).
- Social Publishing now offers a searchable selector over the user's latest 100 workspace-owned products. The compact, tenant-scoped response includes classification, product-authorization and advertising-license status without returning product descriptions, images, or evidence documents.
- A selected product reference is validated server-side against both the authenticated user and tenant before draft creation. The product reference and commercial marker are saved additively in the existing `social_posts.metadata` field. No schema migration was needed.
- Existing final publishing validation resolves that product reference through the existing product-compliance data plane and forwards its verified evidence to the shared Core. The exact final artifact, media scan, policy and destination checks remain authoritative. Saving an unpublished draft remains available when compliance is unresolved.
- Upload-Post drafts do not accept this product reference. Switching to Upload-Post clears the Native Social Publishing selection with an explanatory message; it never silently implies the product was attached.
- The authenticated product-options route requires a tenant context and filters on the current user and tenant. This reuses the existing product and compliance tables rather than creating another product pipeline.

## Verification

- Focused tests: 4 files / 41 tests passed, covering product search options, owner/tenant checks, draft persistence, final-validator evidence forwarding, Social Publishing selection and existing publish behavior.
- `git diff --check` and Thai/English locale JSON parsing passed.
- ESLint was unavailable for these paths: the workspace has no ESLint configuration. The targeted Prettier check reports style drift in existing large files; those files were not reformatted wholesale. No repository-wide TypeScript check was run under the local resource policy.
- Canonical isolated build passed for the exact source SHA above. Artifact: `sha256:d2acf260413d8e90d5cb853b7df11f098c31128b70ea2223ce38967b2069a5c3` (127,483 files). Cloudflare staging was skipped.
- Legacy DEV release: `smartspec-web-1943eb8edac088f3fdb3bdcf1fd002ec7ea6ecc7-8398971887df`, receipt `.../development-deployments/smartspec-web-1943eb8edac088f3fdb3bdcf1fd002ec7ea6ecc7-8398971887df-758.json`. `legacy-debian-dev` / `smartaihub.app` runtime and Node worker both report the exact source SHA and `HEALTHY`; health returned 200 and anonymous diagnostics returned 403. Release status reports `target_matches_release=true` and `is_current_canonical=true`.
- Public `/`, `/health`, `/social/publishing`, `/marketplace-capture/products/demo/compliance`, and `/admin/compliance-policies` returned 200. The emitted `SocialPublishing-jT-i5w-j.js` returned 200 and contains the new `listComplianceProductOptions` route reference.
- Authenticated browser UAT remains unverified because no authenticated browser session was available and the local computer-use sidecar failed to start. Public route and asset checks do not substitute for that UAT.
- `smartaihub-platform` remained at `79822daa2fb36bf794ce221453dacb6cc32e53ab` on both local and remote `main`; this checkpoint made no Modular Core change. Production and Cloudflare resources were untouched.

## Readiness and remaining work

The product-to-Social-Publishing path is ready for DEV use. Commercial dispatch still fails closed when policy verification, product classification, authorization/license evidence, media scan, or a current receipt is missing. Broad commercial use is not ready to be represented as legally cleared: Thai legal packs and most platform packs remain `UNVERIFIED` pending authorized source review. The source audit found no documented regulator API with sufficient per-product and advertising-license coverage; no provider credentials were available for gated Shopee/TikTok/Meta APIs.

SPEC-327 remains open for:

1. Authorized legal/policy review of each Thai rule pack, including scope, exceptions, evidence, effective dates and regression fixtures.
2. Authenticated browser UAT and full cross-tenant isolation review for product intake, evidence, admin review, publishing and recovery flows.
3. Shared script/storyboard and generated-media claim checks at all Auto Review and Mini App generation checkpoints. Vertical Drama tie-in checks and consent-bound media scans exist, but generation coverage is not yet universal.
4. User-operable recovery across every applicable flow. Vertical Drama has safe rewrite/removal drafts; broader claim removal, product replacement and limited-review controls are not yet complete in Auto Review and Social Publishing.
5. If product workspaces exceed 100 active records, extend the compliance selector to server-backed search/pagination; the current dropdown intentionally shows the latest 100 owned products.

The 2026-11-30 regulatory-source survey, current architecture, schema/API proposal and policy governance design remain in [`docs/architecture/product-advertising-compliance-engine-audit-2026-11-30.md`](../../../docs/architecture/product-advertising-compliance-engine-audit-2026-11-30.md). This report adds evidence without rewriting that audit.
