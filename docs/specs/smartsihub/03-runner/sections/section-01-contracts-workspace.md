# Section 01 — Contracts and Rust workspace

- **Requirement IDs:** SSIH-RUN-001, SSIH-RUN-002
- **Objective:** Create a separate SmartSIHub package namespace and Rust workspace; publish strict v1 capability/command/action/event/receipt contracts with language-shared fixtures.
- **Owned paths:** `packages/smartsihub-runner-contracts/**`, root `Cargo.toml`/`Cargo.lock`, `crates/smartsihub-runner-protocol/**`, `apps/smartsihub-runner/**` scaffold, workspace package manifests and test fixtures only.
- **Prerequisites:** Current canonical `main`; no legacy Runner imports.
- **Acceptance:** TS and Rust reject malformed/unknown data; all five schemas parse valid fixtures; environment origin is fixed by configuration; scoped package and Cargo tests pass.
- **Verification/evidence:** contract package Vitest/build; `cargo fmt --check`; protocol crate tests; record exact SHA/commands.
- **Integration readiness:** Can integrate alone. Revert the owned commit if it breaks package/workspace discovery.
- **Fallback:** If desktop system libraries are absent, keep UI crate out of default test targets while preserving contract/core tests.
- **Known gap:** Live API and actual platform behavior remain unverified.

## UI/UX Contract

### Target User / JTBD
N/A — protocol and workspace foundations have no user-facing surface.

### Existing Pattern Reference
N/A — no UI is changed in this section.

### Surface Inventory
N/A — no routes, pages, dialogs or forms.

### Component Map
N/A — no UI components.

### State Matrix
N/A — no UI state.

### Responsive Matrix
N/A — no UI layout.

### Accessibility Acceptance
N/A — no UI in this section.

### Copy Contract
N/A — no customer-facing copy.

### Browser Evidence Required
N/A — no browser surface; contract fixtures and Rust/TS tests are the evidence.

## Legacy Boundary

This supporting plan covers only the new SmartSIHub Runner. Do not reuse legacy Runner routes, credentials, schemas, identity behavior, or runtime code. New implementation belongs under `@smartsihub/*` in `smartaihub-platform`; compatibility requires a separate interface contract and owner.
