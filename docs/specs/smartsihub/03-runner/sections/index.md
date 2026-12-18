<!-- PROJECT_CONFIG
runtime: rust-cargo
test_command: cargo test -p smartsihub-runner-protocol
END_PROJECT_CONFIG -->

<!-- SECTION_MANIFEST
section-01-contracts-workspace
section-02-control-plane-api
section-03-rust-execution-core
section-04-desktop-platform-adapter
section-05-integration-runbook
END_MANIFEST -->

# Implementation Sections Index

## Dependency Graph

| Section | Depends On | Blocks | Parallelizable |
| --- | --- | --- | --- |
| section-01-contracts-workspace | - | 02, 03 | No |
| section-02-control-plane-api | 01 | 05 | No |
| section-03-rust-execution-core | 01 | 04, 05 | No |
| section-04-desktop-platform-adapter | 03 | 05 | No |
| section-05-integration-runbook | 02, 04 | - | No |

## Execution Order

1. `section-01-contracts-workspace`
2. `section-02-control-plane-api` and `section-03-rust-execution-core`
3. `section-04-desktop-platform-adapter`
4. `section-05-integration-runbook`

## Requirement mapping

All requirements remain open until implementation and fresh evidence exist. Sections cover SSIH-RUN-001 through SSIH-RUN-010; section 04 covers only the minimal status/approval controls from SSIH-RUN-011. SSIH-RUN-012/013 and post-MVP phases are deferred by the Spec.

## Legacy Boundary

This supporting plan covers only the new SmartSIHub Runner. Do not reuse legacy Runner routes, credentials, schemas, identity behavior, or runtime code. New implementation belongs under `@smartsihub/*` in `smartaihub-platform`; compatibility requires a separate interface contract and owner.
