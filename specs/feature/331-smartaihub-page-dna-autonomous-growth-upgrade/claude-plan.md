# Implementation Plan — SPEC-331

## Outcome

Improve the current Social Growth system so the Page overview, product/content opportunities, and daily plan use measured audience performance and user-declared strategy. Collection gaps are visible and attributable. Keep all additions on existing Meta, Social Growth, Marketplace, Auto Review, vertical drama, Affiliate, and worker systems.

## Requirement ledger

The canonical `handoff/requirement-ledger.json` contains 27 extracted requirements: the 15 normative requirements added for this upgrade plus 12 real-data acceptance checks. Map implementation to those IDs in `sections/index.md`; evidence and current canonical SHA determine closure.

## Sections and boundaries

1. **Meta capability and coverage recovery** — add a version-aware metric registry/status model, paginate Page feed discovery, isolate metric failures, validate IDs and video/Reel capability, improve sync coverage reporting, and preserve capture provenance. Start here because downstream analytics depend on collection quality. Scope: `python-backend/app/api/meta_analytics.py`, `python-backend/app/services/social/meta_graph_client.py`, analytics service/job contracts, focused tests, additive migration if persistence needs it.
2. **Snapshot lifecycle and CSV supplemental source** — distinguish lifetime captures, actual age captures, and imported data; implement idempotent import receipts and stable Facebook identity reconciliation while keeping metric definitions separate. Scope: Social analytics schema/migrations, router/service, parser, tests.
3. **Strategy, Page DNA, and deterministic performance** — expand Page Strategy and DNA dimension evidence/coverage/confidence; calculate age-normalized performance distributions and source-backed growth diagnostics, without claiming causality. Scope: `apps/web/shared/socialGrowth.ts`, `socialGrowthService.ts`, performance services/tests, strategy persistence migration only where required.
4. **Keyword and product opportunity intelligence** — compare term frequency with compatible performance cohorts, separate keyword types, incorporate Strategy fit/saturation/product evidence, and create advisory non-commerce opportunities. Scope: existing `socialGrowth/pageContentKeywords.ts`, `productIntelligence.ts`, service/router and focused tests.
5. **Page-centric daily plan and learning** — plan across drama, companion knowledge, entertainment-commerce, product tie-in, general knowledge, review, and non-product content; use recent outcomes and preserve experimentation. Reuse existing action, automation, worker, and Auto Review contracts; remove product-only assumptions without adding guards. Scope: `dailyPlanningPolicy.ts`, `dailyPlanning.ts`, automation/Auto Review context where needed, tests.
6. **Growth UI, real-data acceptance, and DEV release** — surface the five DNA dimensions, evidence/coverage, audience-vs-commerce outcomes, recommendations, data health, and actionable mixed plans in existing Thai/English tabs. Run focused checks, apply authorized additive DEV migrations, build/release to `legacy-debian-dev`, verify actual runtime, and perform a read-only real-data reconciliation when the authorized API/Page sources are available. Scope: existing Social Growth UI/locales and SPEC-331 evidence.

## Execution order and checkpoint policy

Run sections 01–03 in order. Sections 04 and 05 can begin once their source contracts are stable; keep overlapping Social Growth service files serialized. Section 06 integrates the visible read models and performs release/acceptance. Commit and integrate each coherent fast-gate-passing code slice on the current canonical `main`; preserve all pre-existing dirty files and stage only SPEC-331-owned paths. Do not wait for full-repository checks, authenticated browser acceptance, or all six sections before integrating a safe slice.

## Definition of Done

- Every normative requirement is implemented, explicitly limited by observed provider capability, or recorded as a concrete external/runtime limitation in the existing SPEC-331 handoff.
- Current lifetime values and actual age snapshots remain distinct; missing, zero, unsupported, permission-denied, pending, and failed states remain distinguishable.
- Product and keyword recommendations cite measured evidence and Page Strategy and can recommend non-product content.
- Existing manual social analytics, Auto Review, publishing, and Marketplace flows continue to work.
- Focused Python and Vitest checks pass for changed code; exact integrated SHA is reconciled with `origin/main`.
- DEV migration/deployment and runtime evidence match `legacy-debian-dev`. No production deployment, social post, or paid media job is used.
- Final real-data comparison reports PASS/PARTIAL/FAIL/BLOCKED/NOT TESTED without invented metrics. Browser acceptance remains pending if the known authorized session/browser capability is unavailable.
