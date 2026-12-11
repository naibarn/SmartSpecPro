<!-- PROJECT_CONFIG
runtime: mixed-node-python-rust
test_command: focused checks listed in claude-plan.md
END_PROJECT_CONFIG -->

<!-- SECTION_MANIFEST
section-01-runner-image-operation
section-02-canonical-job-and-media-task-bridge
section-03-catalog-readiness-and-selector-coverage
section-04-image-generation-stability
END_MANIFEST -->

# Implementation Sections Index

## Dependency Graph

| Section | Depends On | Blocks | Parallelizable |
|---|---|---|---|
| section-01-runner-image-operation | - | section-02, section-03 | No |
| section-02-canonical-job-and-media-task-bridge | section-01 | section-03 | No |
| section-03-catalog-readiness-and-selector-coverage | section-02 | - | No |
| section-04-image-generation-stability | section-01, section-02, section-03 | - | No |

## Execution Order

1. `section-01-runner-image-operation`
2. `section-02-canonical-job-and-media-task-bridge`
3. `section-03-catalog-readiness-and-selector-coverage`
4. `section-04-image-generation-stability`

## Section Summaries

### section-01-runner-image-operation
Add a typed Codex image-generation command, per-job scratch execution, output validation and bounded artifact transfer. Requirement IDs: R1, R2. Completion requires focused Runner tests and no image bytes/absolute paths in receipts.

### section-02-canonical-job-and-media-task-bridge
Add the canonical Node executor and Python admission/reconciliation path. Requirement IDs: R1, R2, R3, R5. Completion requires job/receipt and media-task tests with tenant/fence/idempotency coverage.

### section-03-catalog-readiness-and-selector-coverage
Add catalog provider/model seed and tenant-specific Runner readiness, then verify shared Character and Auto Review selectors. Requirement IDs: R4, R5. Completion requires focused model selection and migration checks.

### section-04-image-generation-stability
Isolate output discovery by Codex thread and synchronize Runner WSS sequence and capability snapshot state to prevent avoidable image-task failures.
