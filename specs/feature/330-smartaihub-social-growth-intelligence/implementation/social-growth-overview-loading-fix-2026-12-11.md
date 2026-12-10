# Social Growth overview loading fix — 2026-12-11

## Symptom and cause

The `/social/growth` page rendered its shell but remained on the page-loading message. The `socialGrowth.overview` read model queried `worker_jobs.status` with `retry_wait` and `waiting_provider`. Neither value exists in the PostgreSQL `worker_job_status` enum, so PostgreSQL rejected the query with `invalid input value for enum worker_job_status`. The browser's bounded retry policy kept the initial overview request pending while retries ran, matching the screenshot symptom.

## Fix

`apps/web/server/services/socialGrowthService.ts` now filters active worker jobs using only values present in the existing enum: `pending`, `queued`, `claimed`, `preparing`, `running`, `uploading`, `publishing`, `indexing`, `leased`, `waiting_external`, and `retry_scheduled`. No schema, migration, or production-pipeline change was needed.

A regression test in `apps/web/server/services/__tests__/socialGrowthPageReadModel.service.test.ts` checks the generated query status values against `workerJobStatusEnum.enumValues` and rejects the invalid legacy labels.

## Verification

- Regression test: `pnpm --filter @smartspec/web exec vitest run server/services/__tests__/socialGrowthPageReadModel.service.test.ts` — **1 file / 4 tests passed** at `0e32c9ceb887996ec949dba4bed3fe71e21b9889`.
- Social Growth focused selection — **20 files / 87 tests passed** at canonical `main` SHA `70195b1ea8edadc5d4e6b943722b1b77a332b8d2`. Vitest emitted jsdom CSS parser notices; all selected tests passed.
- Deployment target: `legacy-debian-dev`, `https://smartaihub.app`, Debian `smartspec-web.service` on port 3000.
- Exact runtime release: `smartspec-web-0e32c9ceb887996ec949dba4bed3fe71e21b9889-a13b9aeea56e`, generation `903`, artifact digest `sha256:6677f25ecd12ec8c2df0aa67ec9499e796711e1c6db69cd66368b37ae405ddf7`.
- Deployment receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-0e32c9ceb887996ec949dba4bed3fe71e21b9889-a13b9aeea56e-903.json`.
- The Linux release controller reported `DEPLOYED_VERIFIED`, healthy web service, matching web and Node-worker runtime revision `0e32c9ceb887996ec949dba4bed3fe71e21b9889`, and anonymous diagnostics HTTP 403. Public `/healthz` returned HTTP 200; `/social/growth` returned HTTP 200 with an 8,290-byte HTML response.

## Acceptance boundary

The runtime fix is integrated and deployed. The public HTTP checks prove route and service availability, not authenticated page-data rendering. Per the requested single final browser acceptance round, no browser session, real-tenant rendering, screenshot, content publication, or paid media job was used here. SPEC-330 remains partially accepted until its nine authenticated UI, responsive, and screenshot criteria are exercised in that final round.

If the page was already open during deployment, refresh `/social/growth` to issue a fresh overview request against the fixed service.
