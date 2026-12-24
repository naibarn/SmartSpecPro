# Deployment evidence — prompt-only video default — final release — 2026-12-24

- Result: `DEPLOYED_VERIFIED`
- Logical environment: development
- Target: `legacy-debian-dev` (`https://smartaihub.app`)
- Source revision: `8b3aaac1d98b60eb42f644dc50edf475788f67a0`
- Release: `smartspec-web-8b3aaac1d98b60eb42f644dc50edf475788f67a0-39687a87a024`
- Artifact digest: `sha256:d1f45b18de7969e8aa8532fba573205b1b149c3c738bb31d44b4d4d971ead8e9`
- Deployed at: `2026-12-24T07:59:05.248383+00:00` (UTC)
- Release receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-8b3aaac1d98b60eb42f644dc50edf475788f67a0-39687a87a024-1180.json`

## Runtime verification

- `smartspec-web.service` and `smartspec-node-worker.service` report source revision `8b3aaac1d98b60eb42f644dc50edf475788f67a0` and target `legacy-debian-dev`.
- Release controller result: `DEPLOYED_VERIFIED`; runtime health: HTTP 200.
- Public `https://smartaihub.app/` and `/health` returned HTTP 200.

## Prompt-only behavior and regression check

- Automatic clip generation now requires `generateVideo === true` at run creation and during continuation. Missing and false values stop after all video prompts are ready, including older runs without the field.
- The focused recovery suite passed 34/34 tests; no provider job or video render was started.
- Command: `pnpm exec vitest run server/services/__tests__/marketplaceAutoReviewAutomation.recovery.test.ts`
- Verification source SHA: `8b3aaac1d98b60eb42f644dc50edf475788f67a0`
- Verification time: `2026-12-24T08:00:15Z` to `2026-12-24T08:00:25Z`
- Resource evidence: `MemAvailable` 25,556,796 KiB before and 25,541,040 KiB after.
- Previously submitted or charged video jobs are not reversed by this deployment.
