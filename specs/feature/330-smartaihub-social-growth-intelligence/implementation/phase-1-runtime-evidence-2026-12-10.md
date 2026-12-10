# SPEC-330 Phase 1 Runtime Evidence

- Verification date: 2026-12-10 (Asia/Bangkok)
- Social Growth implementation SHA: `2f4de90a12b4d0d70f81928d559bfa5eef0ef456`
- Latest canonical verification/deployment SHA: `dc8a22c3ba7ab65d9d77b0d747c9eae90a452f9a` (Social shell test harness only)
- Development database: PostgreSQL 15.17, `smartspec`, public schema
- Application deployment target: `legacy-debian-dev` (`https://smartaihub.app`, `smartspec-web.service`, Debian systemd, port 3000)
- Scope: additive Phase 1 Social Growth foundation only; no production target, automatic publishing, or paid video generation

## Verification results

| Check | Result | Evidence |
|---|---|---|
| Focused Social Growth and Social Analytics regression | PASS — 6 files, 20 tests | `pnpm --filter @smartspec/web exec vitest run server/services/__tests__/socialGrowthService.test.ts client/src/pages/__tests__/SocialGrowth.test.tsx server/services/__tests__/socialAnalyticsService.test.ts server/routers/__tests__/socialAnalytics.test.ts client/src/pages/__tests__/SocialAnalytics.chart.test.tsx client/src/components/social/__tests__/SocialPageShell.test.tsx` |
| Drizzle migration journal | PASS | `pnpm --filter @smartspec/web exec drizzle-kit check` |
| Canonical production-mode build | PASS at latest canonical SHA | Canonical build receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/dc8a22c3ba7ab65d9d77b0d747c9eae90a452f9a-bd016f41-b069-4696-a276-99e1abf8a236.json`; artifact digest `sha256:0c13fb656afc75c1b56a3a75da4402a7ec0884de89cb3431d794c958c23a484d`; Cloudflare staging publication was skipped for the legacy Debian target |
| DEV migration | PASS | Migration `0471_social_growth_foundation` was applied at implementation SHA `2f4de90a12b4d0d70f81928d559bfa5eef0ef456`; a read-only verification found one ledger row with matching timestamp/hash, both new tables, 8 expected indexes, and 4 constraints per table. The `dc8a22c` test-only change did not alter schema. |
| Linux DEV deployment | PASS — `DEPLOYED_VERIFIED` at latest canonical SHA | Release receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-dc8a22c3ba7ab65d9d77b0d747c9eae90a452f9a-20b52c85d1a9-898.json`; web runtime and node worker revisions both match `dc8a22c3ba7ab65d9d77b0d747c9eae90a452f9a`; health HTTP 200 |
| Anonymous deployment diagnostics | PASS | Release receipt reports HTTP 403 for protected diagnostics |
| Authenticated Growth UI/API against real DEV data | PENDING | One login attempt returned HTTP 401 on `smartaihub.app`; no authenticated Social Growth response or real-data screenshot was captured |

The database migration guard required the shared-tenant development profile (`DATABASE_TARGET_ID=modular-debian-dev`) for the existing `smartspec` control-plane database. This records the database migration context only. The application release used `legacy-debian-dev`; no Modular application was built, deployed, or handed over.

## Observed follow-up evidence

- The authenticated Playwright attempt was stopped after one login returned HTTP 401. A read-only check against the authorized development database confirmed the configured Admin account exists and is enabled, but its stored password does not match `admin-login.txt`; 2FA is enabled. The configured guard account has no matching user row in this development database. No credential, 2FA setting, or account state was changed, and no secret or account identifier was recorded.
- `orca-ide computer capabilities --json` returned `accessibility_error` because its computer sidecar exited with code 1; no alternate GUI session was available in this run.
- `SocialPageShell.test.tsx` initially produced an empty render because the test did not provide the app's route-level Suspense boundary or wait for the lazy `social` translation namespace. The harness now mirrors that boundary and awaits the loaded UI; the combined 6-file, 20-test selection passes at `dc8a22c3ba7ab65d9d77b0d747c9eae90a452f9a`.
- Vitest still emits repeated jsdom `Could not parse CSS stylesheet` warnings from Astryx styles; all 20 selected tests pass.

## Acceptance status

Code, additive DEV migration, focused tests, canonical build, and the latest development deployment are verified at canonical SHA `dc8a22c3ba7ab65d9d77b0d747c9eae90a452f9a`. Phase 1 remains `VALIDATION_PENDING` until a valid authorized session completes the existing 2FA challenge on `smartaihub.app`, confirms Social Growth UI and tRPC responses against real tenant data, and produces a screenshot. The configured local password is stale; no credential reset or 2FA bypass was performed. The current source does not schedule production, create publishing work, call provider APIs, invoke LLM hypotheses, or create paid video jobs.
