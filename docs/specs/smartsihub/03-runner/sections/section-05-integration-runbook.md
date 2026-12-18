# Section 05 — Fake Runner integration and operations

- **Requirement IDs:** SSIH-RUN-003 through SSIH-RUN-010; partial SSIH-RUN-011
- **Objective:** Prove enrollment-to-receipt flow with a fake Runner and canonical job authority; finalize install/enroll/revoke/update/rollback/uninstall runbook and security regression coverage.
- **Owned paths:** focused Core/platform integration tests; `SSIH-ADR-001` and canonical runbook under `docs/specs/smartsihub/`.
- **Prerequisites:** Sections 02–04. Live deployment or production resources are not prerequisites.
- **Acceptance:** fake Runner covers approved enrollment, WSS presence, durable telemetry ACK and job quarantine; unauthorized, stale, duplicate, revoked and cross-tenant paths reject; receipt is tenant-bound; documented commands match package scripts; no `smartaihub.app` runtime dependency.
- **Verification/evidence:** focused Core/module/Rust tests; secret scan of task diff; document actual supported targets and gaps.
- **Integration readiness:** Can integrate after scoped tests. Do not claim whole Spec completion if live DB/desktop targets remain unverified.
- **Fallback:** Record exact blocked acceptance items, evidence freshness and next action in the existing Spec handoff if one is added to a canonical root later.
- **Known gap:** DB migrations `0001`–`0014` are applied; rollback-only Core-role smoke covers canonical lease issuance, admission/approval, outbox/event ACK, artifact upload/receipt, duplicate/conflict and stale-fence rejection. Observe-only dispatch is implemented but live Worker/DO runtime remains unverified. Conservative risk classification and exact-action grant creation are unit-tested, but the proposal/owner-approval API and native local confirmation are not connected. Desktop physical shortcut/release tests, event/action replay, planner, external workers, signed updates and live deployment remain outside current evidence. Mission Control screenshot playback is read-only and does not execute actions.

## UI/UX Contract

### Target User / JTBD
N/A — this section adds integration tests and operator documentation, not UI.

### Existing Pattern Reference
N/A — no UI is changed in this section.

### Surface Inventory
N/A — test harness and runbook only.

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
N/A — fake Runner integration tests and runbook validation are the evidence.

## Legacy Boundary

This supporting plan covers only the new SmartSIHub Runner. Do not reuse legacy Runner routes, credentials, schemas, identity behavior, or runtime code. New implementation belongs under `@smartsihub/*` in `smartaihub-platform`; compatibility requires a separate interface contract and owner.
