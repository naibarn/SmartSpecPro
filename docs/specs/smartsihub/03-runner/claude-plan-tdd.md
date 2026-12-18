# Focused Test Plan — SSIH-SPEC-001

## Current baseline (2026-12-18)

The shared TS/Rust protocol fixtures and local journal have focused passing tests. The current checks cover contract parsing, canonical action hashes, local session/action binding, grant/freshness checks, event journaling and Tauri crate compilation. Sections 2, 4 and 5 below remain acceptance requirements; no Core DB integration, transport or real desktop adapter has been verified.

## Section 1 — Contracts/workspace

- Shared JSON fixtures parse identically in TypeScript and Rust.
- Unknown keys, wrong enum/schema version, invalid ID/timestamp, oversized text, malformed coordinates, incomplete job/session scope, and invalid environment origin are rejected.
- Canonical action hashing is stable and payload edits produce a different hash.

## Section 2 — Control-plane storage and API

- Enrollment challenge is short-lived, single-use, environment-bound and only completed after authenticated tenant approval and device proof.
- Profile credentials/revocation are tenant/environment/device scoped; active profile switching invalidates previous context.
- Session/job/attempt/lease/fencing bindings reject cross-tenant, stale-attempt and stale-fence operations.
- Job admission creates canonical job plus outbox intent atomically; failure leaves no orphan; duplicate idempotency returns the same canonical job.
- Event API acknowledges only after durable canonical append; exact duplicate returns duplicate ACK; changed duplicate and out-of-order sequences reject.
- Cross-tenant session, artifact and receipt reads return no data; revoked/expired credentials fail.

## Section 3 — Rust execution core

- Journal contains hashes and safe metadata only; no frame, credential or typed text.
- Crash after claim and before completion yields `unknown_outcome`; startup never replays the action.
- Action ID/key reuse with a changed payload rejects; exact duplicate returns prior receipt.
- Grants are one-time, short-lived, exact-payload/session/fence bound and reject tampering.
- Stale observation, changed active window/bounds/scale, missing capability and local deny reject before adapter call.
- Approval policy classifies externally visible/destructive actions server-side and requires local confirmation for destructive actions.
- Stop/pause cancels in-flight action locally and requests release of held inputs even when transport is unavailable.

## Section 4 — Desktop and OS adapter

- Enrollment fails closed when secure store is unavailable.
- Active-window observe is on-demand; private/blocklisted window yields no frame.
- Capability snapshot advertises only probe-verified platform operations.
- Linux X11 click/type/scroll/keypress use bounded targets; unsupported Wayland and non-compiled adapters report unavailable.
- Global and local stop work offline and release held key/button state.
- UI presents connection, permissions, profile, pending approval, error, stopped and session states accessibly.

## Section 5 — Vertical integration/runbook

- Fake Runner exercises challenge→approval→enrollment→capability→session/job dispatch→action/event/receipt without live desktop or provider.
- Network interruption before and during action does not increment business attempt or replay an ambiguous action.
- Security suite covers origin mismatch, tenant isolation, replay, idempotency, grant tamper, approval bypass and redaction.
- Runbook commands are checked against actual package scripts and describe development-only install/revoke/rollback.

## Legacy Boundary

These tests target only SSIH-specific packages and routes. Do not reuse or extend the legacy `sah-runner-v1` test fixtures, `/api/runners/*` handlers, credentials or database contracts as SSIH implementation evidence.
