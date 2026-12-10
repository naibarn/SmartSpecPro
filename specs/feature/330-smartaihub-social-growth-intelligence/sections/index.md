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
END_MANIFEST -->

# SPEC-330 Phase 1 sections

## Dependency graph

| Section | Depends on | Blocks | Parallelizable |
|---|---|---|---|
| section-01-runtime-data-audit | - | 02, 03, 04 | Yes; already captured, validate/preserve |
| section-02-versioned-page-context | 01 | 03, 04, 05 | No |
| section-03-source-read-models-and-coverage | 01, 02 | 04, 05 | No |
| section-04-tenant-api-and-growth-ui | 02, 03 | 05 | No |
| section-05-dev-migration-deploy-and-evidence | 02, 03, 04 | - | No |

## Execution order

1. Validate the existing runtime data report.
2. Add versioned Page DNA and Growth Strategy persistence.
3. Build read-only Product Inventory, Content Memory, job reconciliation, and coverage projections.
4. Expose guarded API and Growth UI.
5. Verify/migrate/deploy on `legacy-debian-dev` and capture authenticated evidence.

## Section summaries

- [section-01-runtime-data-audit](section-01-runtime-data-audit.md): Sanitize and verify the real DEV source/schema/migration baseline.
- [section-02-versioned-page-context](section-02-versioned-page-context.md): Add Page DNA and persistent versioned Growth Strategy storage and deterministic baseline computation.
- [section-03-source-read-models-and-coverage](section-03-source-read-models-and-coverage.md): Project current product/content/job/analytics sources into typed Page inventory, memory, and 0–3 day coverage.
- [section-04-tenant-api-and-growth-ui](section-04-tenant-api-and-growth-ui.md): Add tenant-safe tRPC procedures and Social Growth UI/nav/locales.
- [section-05-dev-migration-deploy-and-evidence](section-05-dev-migration-deploy-and-evidence.md): Run scoped checks, apply additive DEV migration, release to the mapped legacy DEV target, and produce real-data evidence.
