# SSIH-ADR-003: Runner credential rotation recovery

| Field | Value |
| --- | --- |
| ADR ID | `SSIH-ADR-003` |
| Status | Accepted for MVP implementation |
| Date | 2026-12-18 |
| Related spec | `SSIH-SPEC-001` |
| Owner | SmartSIHub Platform |

## Context

Rotation replaces a short-lived bearer credential shortly before expiry. If the server commits rotation but the HTTPS response is lost, the Runner still has the old credential and cannot persist the new one. Immediate revocation would strand a device that was online and require unnecessary re-enrollment.

## Decision

- Before sending a rotation request, persist `rotation_pending` with the existing credential in the OS keyring. Retry rotation on the next connection attempt while that marker is set.
- The server accepts the immediately previous credential only until its original expiry, and no longer than the two-minute rotation window. Every retry still requires device proof from the profile's private key.
- A successful response replaces the local credential and expiry, then clears the pending marker. Replaced credentials older than the immediately previous one are revoked.
- No long-lived refresh credential is introduced. If the previous credential expires before the Runner can recover, require tenant-approved re-enrollment.

## Consequences

- A lost response can be retried without storing a bearer credential in logs or adding a durable refresh secret.
- The previous token has a short overlap; expiry, device proof, tenant/profile binding, and explicit profile revocation still apply.
- Live rotation recovery must be verified after the development migration is applied. Fake route tests do not prove database overlap behavior.

## Legacy Boundary

This decision applies only to SSIH Runner credentials and routes in `smartaihub-platform`. Do not reuse legacy Runner tokens, refresh-token storage, or authentication endpoints.
