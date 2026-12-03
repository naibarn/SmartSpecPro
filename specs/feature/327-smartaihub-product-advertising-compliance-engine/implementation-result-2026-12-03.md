# SPEC-327 Incremental Implementation Result — 2026-12-03

**Status: PARTIAL, integrated and deployed to DEV.** This checkpoint refines the saved product-compliance preflight presentation in Auto Review. It does not change compliance decisions or certify legal clearance.

## Integrated change

- Source: `05c03aef526b52756fc0d9f74adb20ecf39617ba` (`main`).
- Rebalanced `MarketplaceAutoReviewCompliancePanel` with a tighter card rhythm, a clearer title/product/status header, compact status rows, grouped findings and policy versions, and consistent action buttons.
- Kept saved AI classification compact in Auto Review so a saved proposal shows its category without repeating the full analysis. The full evidence remains available on Product Compliance.
- Kept the current decision, unverified/unknown states, policy findings, recheck, Product Compliance navigation, and draft-continuation guidance intact.

## Verification

- `git show --check 05c03aef526b52756fc0d9f74adb20ecf39617ba` passed.
- The exact-source immutable Linux release completed for `legacy-debian-dev` / `smartaihub.app`. Receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-05c03aef526b52756fc0d9f74adb20ecf39617ba-6865f00ee6d1-813.json`; artifact digest: `sha256:b501a34e129da8ce4acd69060d7949d5265ab34569860d3493d6f3e22915d13c`.
- The web service and Node worker reported source revision `05c03aef526b52756fc0d9f74adb20ecf39617ba`; runtime status was `HEALTHY`, and health returned HTTP 200.
- The Auto Review setup, Marketplace product, and product Compliance SPA routes each returned HTTP 200.
- No test suite was run for this UI-only checkpoint. ESLint could not run because the workspace has no ESLint configuration. No authenticated visual UAT was performed.

## Remaining work

Generated-media and final-publish coverage, authenticated tenant-isolation UAT, and authorized legal/policy review remain open. SPEC-327 remains `PARTIAL`.

## UI cohesion follow-up — 2026-12-03

- Integrated source: `544275747749f90fc29f329944614e75a93d1d53`.
- Moved the compact product-category warning into the Auto Review setup header, aligned with the setup column and its rows. Removed the duplicate full-width preflight panel above the workbench.
- For a saved AI category matching the current product input, show the category and a short “AI category saved” status without repeating classification or full evidence details. The full analysis remains on Product Compliance.
- Focused TSX syntax checks and `git diff --check` passed. No test suite or authenticated visual UAT was run.
- The exact-source immutable release completed for `legacy-debian-dev` / `smartaihub.app`. Receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-544275747749f90fc29f329944614e75a93d1d53-7e39c2b74c1e-817.json`; artifact digest: `sha256:5eb9ffaf48195e5c4199f15f89377e9d01a500c4ace12c10d169ffbc8ebfa3c1`.
- Runtime status reports web and Node worker healthy at source `544275747749f90fc29f329944614e75a93d1d53`, health HTTP 200, and current canonical release. The public Auto Review setup route and `MarketplaceCaptureProductDetail` bundle returned HTTP 200; the served bundle contains the new category warning strings.
