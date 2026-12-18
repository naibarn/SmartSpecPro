# SSIH-ADR-001: Runner event authority

| Field | Value |
| --- | --- |
| ADR ID | `SSIH-ADR-001` |
| Status | Accepted for MVP implementation |
| Date | 2026-12-18 |
| Related spec | `SSIH-SPEC-001` |
| Owner | SmartSIHub Platform |

## Context

The Runner emits both job execution events and profile telemetry. They have different lifecycle owners. Writing every Runner event to a Runner-owned table would create a second source of truth for job state; requiring a job binding for enrollment and heartbeat telemetry would invent a job that does not exist.

## Decision

- Any event with `jobId` is a job lifecycle event. It must include `attemptId` and `sessionId`, pass profile/tenant/job/attempt ownership and live lease/fencing checks, and be written idempotently to canonical `worker_job_events`.
- A job-bound event is ACKed only after the canonical transaction commits or finds an identical duplicate. Event identity conflicts and stale lease/fencing bindings are rejected.
- Only `runner.registered`, `runner.heartbeat`, and `runner.capabilities.update` may omit `jobId`. These profile telemetry events must also omit `missionId`, `attemptId`, and `sessionId`; they are stored in `smartsihub_runner_events` and cannot mutate job status.
- Local `runnerSequence` is retained for retry ordering and audit correlation. The Control Plane allocates canonical job `eventSequence`; neither WSS ordering nor local sequence replaces it.
- The profile stores a transactional `last_runner_sequence` watermark. An identical event retry is resolved before sequence enforcement; a new event whose sequence is not greater than the watermark is rejected. This rule applies across telemetry and job-bound events for the same profile.
- The desktop sends up to 100 events through the profile-scoped HTTPS batch endpoint. The Core validates every strict `runner-event.v1` event, writes the batch in one database transaction, then returns one ACK per event.

## Consequences

- Runner telemetry can be durable before a job exists without creating a fake job lifecycle.
- Mission Control and job projections read job execution history only from canonical `worker_job_events`.
- The migration requires the dedicated data-owner role and canonical tables. Dispatch remains quarantined until migration application and transaction integration tests pass.
- Profile telemetry retention and display must remain separate from job retention and receipt projection.

## Legacy Boundary

This decision applies only to SmartSIHub Runner contracts and `smartaihub-platform`. Do not reuse legacy Runner event tables, schemas, sequence conventions, or `sah-runner-v1` routes. Any legacy bridge requires a separately owned adapter contract in `04-interfaces/`.
