# Deployment evidence — prompt-only video default — 2026-12-24

- Result: `DEPLOYED_VERIFIED`
- Logical environment: development
- Target: `legacy-debian-dev` (`https://smartaihub.app`)
- Source revision: `62dfc7c99fda98dff61abd99c03024f589873064`
- Release: `smartspec-web-62dfc7c99fda98dff61abd99c03024f589873064-5223d0f0252e`
- Artifact digest: `sha256:24efab2adce5672b0f419367b5dcbacb3876e710437e43567d1cb06c2432a39d`
- Deployed at: `2026-12-24T07:48:54.182177+00:00` (UTC)
- Release receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-62dfc7c99fda98dff61abd99c03024f589873064-5223d0f0252e-1179.json`

## Runtime verification

- `smartspec-web.service` and `smartspec-node-worker.service` report the deployed source revision and target.
- Release controller result: `DEPLOYED_VERIFIED`; runtime health: HTTP 200.
- Public `https://smartaihub.app/` and `/health` returned HTTP 200.

## Prompt-only behavior and regression check

- Automatic clip generation now requires `generateVideo === true`. Missing and false values stop after all video prompts are ready, including older runs without the field.
- The focused recovery suite passed 34/34 tests with no provider job or video render started.
- Command: `pnpm exec vitest run server/services/__tests__/marketplaceAutoReviewAutomation.recovery.test.ts`
- Verification source SHA: `62dfc7c99fda98dff61abd99c03024f589873064`
- Verification time: `2026-12-24T07:50:53Z` to `2026-12-24T07:51:04Z`
- Resource evidence: `MemAvailable` 25,588,968 KiB before and 25,650,700 KiB after.
- Previously submitted or charged video jobs are not reversed by this deployment.
