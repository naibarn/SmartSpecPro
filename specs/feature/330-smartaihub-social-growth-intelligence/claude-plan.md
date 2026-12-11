# SPEC-330 Phase 1 implementation plan

## Accepted approach

Build a small advisory/read-model layer in the existing legacy `apps/web` server/client. Reuse the existing protected tRPC conventions, `listSocialAnalyticsPages` ownership checks, Drizzle database, Social shell, Marketplace catalog, Auto Review sources, social publishing records, skill registry, and `worker_jobs`. Add two tenant/Page-scoped version tables for DNA snapshots and Growth Strategy versions. Compute Content Memory, Product Inventory, readiness, and coverage from source rows at read time; do not create a second catalog or production ledger.

Page DNA v1 is deterministic from observed post/Page analytics and includes source windows, per-metric availability, confidence/evidence, and explicit missingness. Strategy defaults are editable proposals derived only from supported Page and content history. Phase 1 does not invoke an LLM automatically or create a new Skill because no existing Page-specific Skill was identified and existing Skill calls can debit credits. Keep a typed optional hypothesis slot and show that hypotheses are unavailable/not generated; user-triggered LLM suggestions can be added only through the existing Skill Registry and credit/cost path in a later slice. The factual UI and strategy editing remain useful without an LLM.

## Requirement ledger and definition of done

The canonical requirement ledger is `handoff/requirement-ledger.json`; all rows remain open until exact-SHA implementation and fresh verification evidence are recorded through `tools.spec_handoff`. Section mappings below are work assignments, not requirement closure. Phase 1 is not complete until all applicable acceptance requirements in `spec.md` have API authorization, focused automated test, actual DEV runtime, deployment-target, and handoff evidence.

Required completion evidence: source SHA; additive migration tag and verified schema; sanitized dated runtime coverage report; authenticated UI/API capture using real DEV records; focused server/client/tenant-isolation regression results; existing Auto Review/Social Analytics regression results; correct `legacy-debian-dev` target identity and health evidence; screenshots; and documented unresolved attribution. Do not run local `npm run typecheck`.

## Work sequence

1. Preserve and validate the existing runtime coverage report and record source/migration baseline.
2. Add additive Page DNA and Growth Strategy version tables, typed schemas, and persistence/service operations.
3. Implement source-backed readiness, virtual inventory, Content Memory, job/publishing reconciliation, age-aware analytics metadata, and bounded coverage calculations.
4. Expose tenant- and Page-authorized tRPC procedures with validation, optimistic strategy versioning, and audit events using existing audit infrastructure.
5. Add the Social Growth route/nav and responsive Thai/English overview using the existing Social shell and Astryx design components. Keep Social Analytics and manual Auto Review flows intact.
6. Run focused automated regression tests; apply the new migration with the established migration runner after inspecting its exact tag and DEV target; verify DB schema; deploy only to `legacy-debian-dev`; gather authenticated runtime evidence and reconcile unresolved gaps.

## Interfaces

- `socialGrowth.overview`: authorized Pages, readiness/freshness, coverage summary, and next-action counts.
- `socialGrowth.pageDetail`: observed DNA, current/proposed strategy, virtual product inventory, Content Memory, and bounded coverage for one authorized Page.
- `socialGrowth.refreshPageDna`: user-triggered deterministic refresh; no provider call or production enqueue.
- `socialGrowth.saveGrowthStrategy`: insert a new version after checking `expectedVersion`; write an audit record.
- Shared typed read models use explicit `observed | user_override | hypothesis | unavailable | unknown` provenance and nullable metrics.
- Existing source/job deep links remain links to current Auto Review and Social Publishing screens; they do not start work.

## Data and failure behavior

- Resolve accessible Pages through existing Social Analytics page ownership checks, including both tenant and connected user.
- Restrict product reads to the tenant and Page/product attribution to proven Auto Review/social post links.
- Treat existing scheduled native social posts without executor/provider evidence as unverified.
- De-duplicate source representations by stable run/post/provider IDs; canonical worker state augments but does not replace source state.
- Compare performance within published-age windows. Keep null analytics null; do not use comment totals as audience-only when comment authorship cannot be distinguished.
- Optional missing sources or AI interpretation must not break source-backed endpoints. Return availability and provenance rather than synthetic zeros.

## Owner follow-up — daily plan relevance and approval (2026-12-11)

The owner clarified that the saved daily preparation limit (up to 10) is the per-day plan target. Build from observed top Page hashtags and active Page × Product keywords. Exclude products without positive, explainable Page fit, and show a specific product-search gap instead of selecting an unrelated or unknown item. A user approves each date; approval starts the existing Auto Review pipeline for that date's eligible actions, with current per-Page preparation and credit limits, stable idempotency, and precise run links. Carry story/character references only from evidence linked to the same product; otherwise leave them unset. Keep the one browser/real-user acceptance round deferred until all implementation is complete.

## Verification and deployment

Use existing Vitest focused tests for new service/router/UI behavior and regression suites for Social Analytics and relevant Auto Review read-only contracts. Use a scoped `package` or `integration` verification profile appropriate to the exact changed paths and record profile, SHA, command, time, resource evidence, and result. Run the established DB ledger audit before migration, then verify exact migration receipt and table/index presence. Before release, verify hostname, app, runtime, service, port, target ID from `apps/web/scripts/deployment-targets.json`; release using `pnpm run release:web:linux -- --target legacy-debian-dev`. Capture authenticated data-backed evidence from `https://smartaihub.app` after runtime health; HTTP status alone is not acceptance evidence.
