# Section 02 — Control-plane API and canonical storage

- **Requirement IDs:** SSIH-RUN-003, SSIH-RUN-004, SSIH-RUN-010
- **Objective:** Add a SmartSIHub-owned Core module for device proof, authenticated enrollment/approval, profile/revoke, capability, session projection, event receipt and artifact metadata; bind execution to canonical job/attempt/lease/fencing and existing job/outbox/event authorities.
- **Owned paths:** `apps/saas-core/src/smartsihubRunner/**`, `apps/saas-core/src/identity/coreSessionContext.ts`, `database/migrations/**`, Core route registration/bindings and focused tests.
- **Prerequisites:** Section 01 contracts. Confirm existing canonical table/functions and target DB role before enabling job dispatch.
- **Acceptance:** Tenant-scoped repository operations, environment/origin checks, challenge replay protection, revoke, canonical job admission/outbox atomicity, and canonical durable event append-before-ACK all have positive/negative tests. No alternate job status/attempt authority exists.
- **Verification/evidence:** Vitest route/repository tests with injected DB; migration validation against a disposable/local configured dev schema; source SHA and schema evidence.
- **Integration readiness:** API may integrate with dispatch feature-gated off if canonical DB adapter is not ready. Do not expose a fake production path.
- **Fallback:** Keep enrollment and capability endpoints available, but reject `job.execute` and event ACK if canonical SQL invariants cannot be proven.
- **Known gap:** Development migrations `0001`–`0014` are applied and ledger-verified; the `NOLOGIN` data-owner plus Core function grants are verified. Rollback-only Core-role DB smoke passed enrollment, canonical job/attempt/quarantined outbox, lease/fencing, publication ACK, event ACK, artifact/receipt projection and tenant isolation. The Hono route now claims through the canonical SQL issuer and dispatches observe-only commands through Runner Control DO. Live aimarkethubs Worker/DO integration remains unverified; non-observe actions remain rejected.

## UI/UX Contract

### Target User / JTBD
N/A — this section is an API and persistence layer; approval UX is in section 04.

### Existing Pattern Reference
N/A — no UI is changed in this section.

### Surface Inventory
| Surface | File/route | Change |
| --- | --- | --- |
| Enrollment approval | `GET /runner/enrollment-challenges/:challengeId` | Same-origin, nonce-CSP approval form; owner/admin approval remains session-bound. |
| Runner API | `/api/v1/runner/*` | Device proof, profile enrollment/rotation, capabilities, heartbeat, batched event sync, quarantined job admission and revocation. |
| Realtime control | `GET /api/v1/runner/profiles/:profileId/control` | Authenticated outbound WSS; ping/pong only until dispatch acceptance. |

### Component Map
N/A — no UI components.

### State Matrix
N/A — API responses are covered by route tests, not a UI state matrix.

### Responsive Matrix
N/A — no UI layout.

### Accessibility Acceptance
N/A — no UI in this section.

### Copy Contract
N/A — machine-readable API error codes only; localized copy belongs to section 04.

### Browser Evidence Required
N/A — route tests exercise the API; no browser surface.

## Legacy Boundary

This supporting plan covers only the new SmartSIHub Runner. Do not reuse legacy Runner routes, credentials, schemas, identity behavior, or runtime code. New implementation belongs under `@smartsihub/*` in `smartaihub-platform`; compatibility requires a separate interface contract and owner.
