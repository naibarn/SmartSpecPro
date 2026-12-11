<!-- PROJECT_CONFIG
runtime: node-pnpm
test_command: pnpm --filter @smartspec/web exec vitest run
END_PROJECT_CONFIG -->

<!-- SECTION_MANIFEST
section-01-runtime-data-audit
section-02-versioned-page-context
section-03-source-read-models-and-coverage
section-04-tenant-api-and-growth-ui
section-05-dev-migration-deploy-and-evidence
section-06-product-keyword-intelligence
section-07-daily-content-planning
section-08-auto-review-context-and-preparation
section-09-continuous-feedback-and-automation
section-10-final-validation-and-acceptance
section-11-relevant-daily-plan-generation
section-12-approved-day-auto-review
END_MANIFEST -->

# SPEC-330 Phase 1 sections

## Dependency graph

| Section | Depends on | Blocks | Parallelizable |
|---|---|---|---|
| section-01-runtime-data-audit | - | 02, 03, 04 | Yes; already captured, validate/preserve |
| section-02-versioned-page-context | 01 | 03, 04, 05 | No |
| section-03-source-read-models-and-coverage | 01, 02 | 04, 05 | No |
| section-04-tenant-api-and-growth-ui | 02, 03 | 05 | No |
| section-05-dev-migration-deploy-and-evidence | 02, 03, 04 | 06, 07, 08, 09, 10 | No |
| section-06-product-keyword-intelligence | 02, 03, 04 | 07, 08, 09, 10 | No |
| section-07-daily-content-planning | 03, 04, 06 | 08, 09, 10 | No |
| section-08-auto-review-context-and-preparation | 04, 06, 07 | 09, 10 | No |
| section-09-continuous-feedback-and-automation | 06, 07, 08 | 10 | No |
| section-10-final-validation-and-acceptance | 05, 06, 07, 08, 09 | - | No |
| section-11-relevant-daily-plan-generation | 06, 07 | 12 | No |
| section-12-approved-day-auto-review | 08, 09, 11 | - | No |

## Execution order

1. Validate the existing runtime data report.
2. Add versioned Page DNA and Growth Strategy persistence.
3. Build read-only Product Inventory, Content Memory, job reconciliation, and coverage projections.
4. Expose guarded API and Growth UI.
5. Complete the Phase 1 DEV migration/deployment and defer browser acceptance until the final consolidated round.
6. Add product controls, evidence-classified keyword research, and Companion handoff.
7. Add content opportunities, daily plans, action lifecycle, and coverage reconciliation.
8. Add backward-compatible Auto Review context and preparation through the existing production stages.
9. Add opt-in scheduled preparation and feedback learning using the canonical scheduler and worker control plane.
10. Run one final consolidated browser/runtime acceptance round after all implementation phases.
11. Correct the daily preparation cap and generate only Page-relevant product actions at the configured daily volume; show a clear product gap when evidence is insufficient.
12. Approve recommendations one day at a time and idempotently launch the existing Auto Review pipeline within the configured credit and preparation limits.

## Section summaries

- [section-01-runtime-data-audit](section-01-runtime-data-audit.md): Sanitize and verify the real DEV source/schema/migration baseline.
- [section-02-versioned-page-context](section-02-versioned-page-context.md): Add Page DNA and persistent versioned Growth Strategy storage and deterministic baseline computation.
- [section-03-source-read-models-and-coverage](section-03-source-read-models-and-coverage.md): Project current product/content/job/analytics sources into typed Page inventory, memory, and 0–3 day coverage.
- [section-04-tenant-api-and-growth-ui](section-04-tenant-api-and-growth-ui.md): Add tenant-safe tRPC procedures and Social Growth UI/nav/locales.
- [section-05-dev-migration-deploy-and-evidence](section-05-dev-migration-deploy-and-evidence.md): Run scoped checks, apply additive DEV migration, release to the mapped legacy DEV target, and produce real-data evidence.
- [section-06-product-keyword-intelligence](section-06-product-keyword-intelligence.md): Add scoped product controls, explainable product/keyword opportunities, evidence provenance, and Companion handoff.
- [section-07-daily-content-planning](section-07-daily-content-planning.md): Build action plans and 0–3 day content opportunities with existing-job reconciliation and distinct coverage states.
- [section-08-auto-review-context-and-preparation](section-08-auto-review-context-and-preparation.md): Pass optional Growth context into the existing Auto Review flow and prepare idempotently through existing stages.
- [section-09-continuous-feedback-and-automation](section-09-continuous-feedback-and-automation.md): Add opt-in, budget/scope-bounded automation and evidence-linked feedback using existing scheduler and worker jobs.
- [section-10-final-validation-and-acceptance](section-10-final-validation-and-acceptance.md): Perform the single consolidated browser/runtime round and close canonical acceptance evidence.
- [section-11-relevant-daily-plan-generation](section-11-relevant-daily-plan-generation.md): Raise the persisted daily limit to 10 and rank plan products from observed Page hashtags and active tracked terms; generate the configured number of aligned actions and mark shortages explicitly.
- [section-12-approved-day-auto-review](section-12-approved-day-auto-review.md): Add per-date approval that launches matching Auto Review runs idempotently, respects Page controls/credits, and carries only product-linked story/character evidence.
