# Section 03 — Rust execution core

- **Requirement IDs:** SSIH-RUN-005, SSIH-RUN-007, SSIH-RUN-008
- **Objective:** Implement device/profile config boundaries, signed proof primitives, OS keyring enrollment, safe local journal, session state projection, grant validation, action lifecycle, WSS/HTTPS recovery, and no-replay handling.
- **Owned paths:** `crates/smartsihub-runner-core/**`, `crates/smartsihub-runner-protocol/**`, `apps/smartsihub-runner/src-tauri/**`, Rust integration tests.
- **Prerequisites:** Section 01 contract fixtures.
- **Acceptance:** local claims are durable before side effects; crash ambiguity becomes `unknown_outcome`; no text/frame/secret persistence; grants are exact and one-time; stale fence/session/origin/observation rejects; outbound reconnect never increments canonical attempt or replays unknown actions.
- **Verification/evidence:** Rust unit/property-style tests and fake transport/platform tests; cargo test on owned crates.
- **Integration readiness:** Can integrate independently before a native adapter exists.
- **Fallback:** Transport drops to HTTPS sync; no inbound listener; if secure key store is unavailable, enrollment stays disabled.
- **Known gap:** Observe-only WSS command delivery now uses the canonical outbox/lease and durable ACK path. Rust journal tests cover exact action-grant validation and one-time consumption before side effects; Tauri currently calls the journal for observe only. A conservative Core risk classifier and grant factory are present, but no authenticated proposal/owner-approval route or native local confirmation overlay is connected; non-observe command execution stays disabled. Provider/agent planning is out of scope.

## UI/UX Contract

### Target User / JTBD
N/A — this section is a Rust library and has no user-facing surface.

### Existing Pattern Reference
N/A — no UI is changed in this section.

### Surface Inventory
N/A — no routes, pages, dialogs or forms.

### Component Map
N/A — no UI components.

### State Matrix
N/A — internal Runner states are covered by protocol/state tests, not a UI matrix.

### Responsive Matrix
N/A — no UI layout.

### Accessibility Acceptance
N/A — no UI in this section.

### Copy Contract
N/A — safe error codes only; user-facing copy belongs to section 04.

### Browser Evidence Required
N/A — Rust unit tests and fake transport tests are the evidence.

## Legacy Boundary

This supporting plan covers only the new SmartSIHub Runner. Do not reuse legacy Runner routes, credentials, schemas, identity behavior, or runtime code. New implementation belongs under `@smartsihub/*` in `smartaihub-platform`; compatibility requires a separate interface contract and owner.
