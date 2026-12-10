# Section 09 — Continuous Feedback and Automation

- Requirement IDs: to be bound through the canonical Spec handoff after the normative Phase 5 criteria are reconciled.
- Objective: Add opt-in recurring planning/preparation and feedback learning using the existing scheduler, `worker_jobs`, outbox, audit trail, and post-age analytics snapshots.
- Owned paths: additive automation settings/feedback event schema where needed; Social Growth worker executor/service and existing scheduler registration; narrowly-scoped UI/API controls; focused tests.
- Prerequisites: sections 06–08.
- Completion predicate: automation is off by default, has explicit tenant/Page/action scope and budgets, rechecks exclusions and current jobs at execution time, uses stable idempotency, can be paused without affecting manual workflows, and stops at prepared/video-ready content; learning records distinct user/system/audience sources and comparable post-age outcomes.
- Verification: worker lifecycle/outbox tests, duplicate schedule delivery, pause/exclusion recheck, tenant isolation, budget cutoff, failure/retry behavior, feedback provenance, and age-window cohort tests. No browser acceptance in this section.
- Expected evidence: registered existing scheduler/worker executor, audit event examples, and contract tests proving fail-closed automation with manual-path availability.
- Fallback: if a model, provider, or scheduler is unavailable, retain deterministic plan state and report a retryable/attention status; do not fall back to direct queue or provider calls.
- Blocker strategy: use the canonical worker control plane and existing scheduler; do not introduce a new cron loop, queue, or automation engine.
- Waiting/reactivation: only existing provider entitlement and explicit user opt-in can enable external preparation; no automatic render or publish is in scope.
