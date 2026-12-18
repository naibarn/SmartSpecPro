# Implementation Plan — SSIH-SPEC-001 Interactive Runner

## Goal and constraints

Deliver a coherent MVP in the dedicated Modular platform repository, with new contracts under `@smartsihub/*` and native code in a root Rust workspace. The existing platform Core may host a new `/api/v1/runner` route adapter, but the old `sah-runner-v1` code is not a dependency. Do not edit SmartSpecPro runtime code, legacy Runner code, deployment mappings, DNS, or production resources.

Keep tenant/auth/profile projection separate from canonical job lifecycle. Job admission must atomically create a row in existing `worker_jobs` and its outbox intent; a session cannot become a second job state machine. Job events are appended to `worker_job_events` with canonical event sequence allocated by the authoritative DB transaction, and transport ACK happens only after durable append or exact duplicate. All DB operations bind tenant, attempt, lease/fencing and environment.

## Current state and unsatisfied requirements

Implementation evidence as of 2026-12-18: the dedicated `smartaihub-platform` repository now contains a Rust workspace, Tauri process scaffold, strict TypeScript/Rust v1 contracts with shared fixtures, and a local SQLite action/event journal. Focused Cargo and contract checks pass. This closes the contract/workspace foundation and starts the local execution core; it does not close the product requirements below.

`SSIH-RUN-001/002` are implemented at foundation level. `SSIH-RUN-005/007/008` have local primitives only. SSIH-RUN-003/004/006/009/010/011 remain open, and the transport, desktop adapter, server policy, approval UI and cross-system integration portions of 005/007/008 remain open:

| Requirement | Planned closure |
| --- | --- |
| SSIH-RUN-001 | Rust workspace, Tauri desktop app, platform crate boundaries; workspace and compileable shell scaffold now exist |
| SSIH-RUN-002 | Strict TS/Rust capability, command, action, event, receipt contracts and tests; shared fixtures and focused tests now pass |
| SSIH-RUN-003 | Device proof enrollment, profile isolation and revocation |
| SSIH-RUN-004 | Canonical job/outbox admission, attempt binding and fencing adapter |
| SSIH-RUN-005 | Outbound WSS, HTTPS recovery/event sync and durable redacted journal |
| SSIH-RUN-006 | Capability discovery and active-window, on-demand observation |
| SSIH-RUN-007 | Action idempotency, observation freshness and unknown-outcome recovery |
| SSIH-RUN-008 | Server risk policy, exact one-time grant, local confirmation |
| SSIH-RUN-009 | Native input actions and network-independent stop/input release |
| SSIH-RUN-010 | Tenant-bound receipt/artifact metadata and grant contract |
| SSIH-RUN-011 | Minimal live status/approval/action timeline surface; full replay is excluded |
| SSIH-RUN-012 | Python Agents planner adapter is a later integration; Runner accepts proposals only through control plane |
| SSIH-RUN-013 | External workers/MCP are later adapters, not MVP |

MVP scope is SSIH-RUN-001–010 plus the minimal operator-visible Runner status/approval flow from 011. Model planner and external worker adapters (012–013), voice and continuous collaboration are explicitly deferred. Requirements concerning canonical job admission, security, stop, approval, reconnect and receipts remain acceptance-critical.

## Design

### Contracts and package boundaries

Create `packages/smartsihub-runner-contracts` (`@smartsihub/runner-contracts`) for versioned JSON types, strict runtime parsers, canonical JSON hashing, origin/environment validation, and error codes. Add JSON fixtures that both TypeScript and Rust consume. A parser rejects unknown fields and oversized text/action payloads. Rust mirrors the DTOs with Serde `deny_unknown_fields`, rather than generating untrusted code from the TypeScript source.

Add a root Cargo workspace with a no-UI `runner-core` crate for policy/state/journal and a Tauri v2 `smartsihub-runner` desktop crate. Runner profiles have a single active tenant per process. Device private keys and refresh credentials are OS-store-only. Local SQLite journal stores safe metadata and hashes, uses profile scope, monotonic runner sequence, unique event/action IDs, and marks interrupted claimed actions `unknown_outcome`.

### Control plane

Implement the new SmartSIHub-owned Hono module under `apps/saas-core/src/smartsihubRunner` and register it from the Core app composition root, separate from `identity/authRoutes.ts` and the existing `src/runner` module. Use `/api/v1/runner/*`; the existing `/api/runners/*` paths and `sah-runner-v1` contract are excluded. Separate enrollment/session/profile projections from canonical jobs. Authenticated owner approval and device-proof endpoints resolve tenant/environment server-side; origin and environment are allowlisted and cannot be changed by commands. A repository interface injects clock/DB for unit tests. Additive SQL migrations store only runner-specific projections, approvals, grants, event receipts and artifact metadata. Initial repository research found no migration runner; the implementation now provides a target-pinned dev migration path and migrations `0001`–`0004`. Canonical job admission/outbox and event append use narrowly scoped transactional SQL functions over the existing table authority. Rollback-only database smoke verifies event append, exact duplicate, changed-payload rejection and stale-fence rejection with synthetic matching lease fields; a canonical Worker lease issuer is still missing, so dispatch stays disabled.

WSS is outbound and carries only live commands/acks; Durable Object memory keeps active socket state only. HTTPS is the source for enrollment, refresh, recovery and event batches. Event dedupe requires identical event ID and payload hash; out-of-order runner sequence is rejected, while canonical job event sequence is assigned transactionally by the DB. No job, retry, or completion state is kept in DO or local Runner as authority.

### Native execution and safety

Capability discovery verifies platform, display server, permissions, capture, input, secure store and kill-switch support. The first local adapter target is Linux X11; Wayland/unsupported targets must advertise unavailable until exercised. Capture only the selected active window on explicit observe, never persist raw frames, and refuse blocklisted/private windows. Before coordinate input, re-read focused window, bounds, scale and observation age; reject stale targets. Gate action by capability, current session/fence, exact grant and local policy. Type content exists in memory only and is excluded from logs/events/journal.

Use a local overlay with Stop and exact confirmation for destructive actions. Global stop/pause triggers a local atomic cancellation token before network notification and releases all held buttons/keys. If OS integration cannot release input or stop safely, do not expose input capability. `external_side_effect` actions require authenticated server approval and one-time grant hash; destructive actions also require local confirmation.

### UI and operations

The Runner shell exposes enrollment/profile state, active session, permission/capability diagnostics, pending approval, latest on-demand frame (memory only), action timeline and local stop. No Mission Control job lifecycle is duplicated in desktop state. Add runbook for install, enroll, revoke, update signature/checksum, rollback and uninstall. Do not deploy to aimarkethubs until code, DB schema and target authority are proven; never activate smartsihub.com here.

## Sections and integration order

1. **Contracts/workspace** — SSIH-RUN-001/002; independent, first checkpoint.
2. **Control-plane storage and v1 API** — SSIH-RUN-003/004/010; depends on contracts; fake/injected DB test boundary; dispatch remains unavailable until canonical DB adapter is integrated.
3. **Rust execution core** — SSIH-RUN-005/007/008; protocol validation, action claim/journal, grant/local policy, transport recovery semantics; depends on shared fixtures.
4. **Desktop shell and platform adapter** — SSIH-RUN-006/009/partial 011; Tauri UI, X11 observation/input, local stop, permission-gated capabilities; depends on Rust core.
5. **Vertical integration and runbook** — fake Runner + Core contract tests, security cases, commands and operational runbook; no production deploy.

Commit/integrate each safe section through `main` immediately after its focused check. Re-run tests on current canonical after any repair. Never stage unrelated dirty paths.

## Acceptance and verification

The implementation must have shared fixtures and strict schema tests; policy/state unit tests for unknown-field rejection, hash tamper, stale observations, grant binding/expiry/one-time use, idempotency conflict, sequence ordering, fencing and unknown outcome; API tests for cross-tenant access, revocation, origin mismatch and event ACK only after durable canonical write; desktop tests for kill switch/input release and capability gating. Build and run desktop only where host dependencies/display session allow. No local full TS typecheck.

For each acceptance claim record command, source SHA, result and evidence in the existing task handoff. A local compile cannot establish real OS privacy behavior. Do not mark platform targets available unless their adapter was verified. Remaining Windows/macOS hardware, secure-store, upgrade-signature and live DB/deployment evidence remain explicit gaps.

## Rollback

Code rollback is a normal non-force revert of the owned commit. Database additions are additive and keep dispatch disabled until their checks pass; do not drop tables or rewrite canonical job rows during rollback. Revoke development Runner profiles/credentials before disabling endpoints. Production remains untouched.

## Definition of Done for this readiness correction

- The source Spec states the actual Modular repository/package boundary, excludes the registered legacy Runner routes, records current implementation evidence and identifies the database transaction/migration gate.
- TypeScript and Rust contracts agree on UTF-8 byte limits, safe integer limits, timestamp precision, exact grant binding and event schemas; local journal claims bind tenant/Runner/session and action sequence.
- Focused contract, Rust, Tauri compile and diff checks pass.
- The SmartSIHub Runner MVP remains unimplemented until SSIH-RUN-003–011 and the acceptance criteria in SSIH-SPEC-001 close. No deployment or traffic handover is part of this readiness task.

## Definition of Done for the Runner MVP

All MVP acceptance behavior listed in SSIH-SPEC-001 is implemented in the SmartSIHub repository namespace and focused checks pass. Requirements that depend on unavailable target hardware or the live deployment remain open with exact evidence/next action; they must not be described as tested. The task is not a production deployment or product-launch acceptance.

## Legacy Boundary

This plan covers only the new SmartSIHub Runner. Do not modify or import legacy SmartAIHub Runner code, routes, schemas, credentials, or identity behavior. New Control Plane handlers use the SSIH route namespace and the Modular repository's `@smartsihub/*` packages; legacy compatibility requires its own interface spec and owner.
