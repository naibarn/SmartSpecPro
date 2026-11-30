<!-- PROJECT_CONFIG
runtime: modular-workers-and-legacy-typescript-python
END_PROJECT_CONFIG -->

<!-- SECTION_MANIFEST
section-01-core-compliance-contract-and-schema
section-02-policy-registry-api-and-module-sdk
section-03-legacy-adapter-and-generation-integration
section-04-immediate-and-scheduled-publish-gates
section-05-user-and-admin-compliance-ui
section-06-regression-migrations-and-dev-runtime
END_MANIFEST -->

# Implementation Sections Index

## Dependency Graph

| Section | Depends On | Blocks | Parallelizable |
|---|---|---|---|
| section-01-core-compliance-contract-and-schema | - | 02, 03, 04, 05 | No |
| section-02-policy-registry-api-and-module-sdk | 01 | 03, 04, 05 | No |
| section-03-legacy-adapter-and-generation-integration | 01, 02 | 04, 05, 06 | No |
| section-04-immediate-and-scheduled-publish-gates | 01, 02, 03 | 06 | No |
| section-05-user-and-admin-compliance-ui | 01, 02, 03 | 06 | No |
| section-06-regression-migrations-and-dev-runtime | 01, 02, 03, 04, 05 | - | No |

## Execution Order

1. section-01-core-compliance-contract-and-schema
2. section-02-policy-registry-api-and-module-sdk
3. section-03-legacy-adapter-and-generation-integration
4. section-04-immediate-and-scheduled-publish-gates
5. section-05-user-and-admin-compliance-ui
6. section-06-regression-migrations-and-dev-runtime

## Section Summaries

### section-01-core-compliance-contract-and-schema
Add deterministic contracts, tenant/app-scoped signed identity, receipts, PostgreSQL schema/repository/migration, and fail-closed scoped decision logic.

### section-02-policy-registry-api-and-module-sdk
Add all 14 pack definitions, immutable/versioned rules, narrow verified source-backed starter rules, admin lifecycle, Hono API, and typed Worker SDK client.

### section-03-legacy-adapter-and-generation-integration
Connect legacy product intake and existing generation stages through one adapter; preserve artifacts and reuse current job/media registries.

### section-04-immediate-and-scheduled-publish-gates
Enforce the same fresh digest-bound check at immediate routes, internal API and actual scheduled dispatch.

### section-05-user-and-admin-compliance-ui
Build Thai user compliance panels and admin policy governance with existing design systems and no client-side authority.

### section-06-regression-migrations-and-dev-runtime
Run focused suites and migration evidence, deploy only authorized DEV targets, and perform authenticated runtime workflow verification.
