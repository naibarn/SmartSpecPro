# SPEC-330 Phase 1 Runtime Evidence

- Verification date: 2026-12-10 (Asia/Bangkok)
- Implementation source SHA: `2f4de90a12b4d0d70f81928d559bfa5eef0ef456`
- Development database: PostgreSQL 15.17, `smartspec`, public schema
- Application deployment target: `legacy-debian-dev` (`https://smartaihub.app`, `smartspec-web.service`, Debian systemd, port 3000)
- Scope: additive Phase 1 Social Growth foundation only; no production target, automatic publishing, or paid video generation

## Verification results

| Check | Result | Evidence |
|---|---|---|
| Focused Social Growth and Social Analytics regression | PASS — 5 files, 18 tests | `pnpm --filter @smartspec/web exec vitest run server/services/__tests__/socialGrowthService.test.ts client/src/pages/__tests__/SocialGrowth.test.tsx server/services/__tests__/socialAnalyticsService.test.ts server/routers/__tests__/socialAnalytics.test.ts client/src/pages/__tests__/SocialAnalytics.chart.test.tsx` |
| Drizzle migration journal | PASS | `pnpm --filter @smartspec/web exec drizzle-kit check` |
| Canonical production-mode build | PASS at source SHA above | Canonical build receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/2f4de90a12b4d0d70f81928d559bfa5eef0ef456-bbba33ae-17b0-4bc6-b77b-48ef0baf4d16.json`; Cloudflare staging publication was skipped for the legacy Debian target |
| DEV migration | PASS | Migration `0471_social_growth_foundation` applied through `db-migrate-with-receipt.ts`; a read-only verification found one ledger row with matching timestamp/hash, both new tables, 8 expected indexes, and 4 constraints per table |
| Linux DEV deployment | PASS — `DEPLOYED_VERIFIED` | Release receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-2f4de90a12b4d0d70f81928d559bfa5eef0ef456-054cf10a16e8-897.json`; runtime revision and node worker revision match the source SHA; health HTTP 200 |
| Anonymous deployment diagnostics | PASS | Release receipt reports HTTP 403 for protected diagnostics |
| Authenticated Growth UI/API against real DEV data | PENDING | The configured development admin login returned HTTP 401 on `smartaihub.app`; no authenticated Social Growth response or real-data screenshot was captured |

The database migration guard required the shared-tenant development profile (`DATABASE_TARGET_ID=modular-debian-dev`) for the existing `smartspec` control-plane database. This records the database migration context only. The application release used `legacy-debian-dev`; no Modular application was built, deployed, or handed over.

## Observed follow-up evidence

- The authenticated Playwright attempt was stopped after the single configured login attempt returned HTTP 401. Credentials were not printed or retried.
- `orca-ide computer capabilities --json` returned `accessibility_error` because its computer sidecar exited with code 1; no alternate GUI session was available in this run.
- The existing `SocialPageShell.test.tsx` selection also produced 2 failures with an empty Suspense render in jsdom. Those tests were not modified; the failure is recorded as unresolved test-harness evidence, not as a pass.
- Vitest emitted repeated jsdom `Could not parse CSS stylesheet` warnings from Astryx styles, while the 18 selected tests completed successfully.

## Acceptance status

Code, additive DEV migration, canonical build, and development deployment are verified. Phase 1 remains `VALIDATION_PENDING` until an authenticated session valid for `smartaihub.app` can confirm the Social Growth UI and tRPC responses against real tenant data and produce a screenshot. The current source does not schedule production, create publishing work, call provider APIs, invoke LLM hypotheses, or create paid video jobs.
