# Section 10 — Final Validation and Acceptance

- Requirement IDs: all Phase 1–5 criteria, bound through the canonical Spec handoff.
- Objective: Run one consolidated browser/runtime acceptance round after all phase implementations and focused checks are integrated.
- Owned paths: final dated implementation evidence, canonical Spec handoff through `tools.spec_handoff`, and tightly-scoped fixes found during this final round.
- Prerequisites: sections 05–09 implemented and integrated; current development migration applied; latest development runtime healthy.
- Completion predicate: full relevant automated regression selection passes; authenticated real-data Social Growth UI/API and connected flows are captured once; each phase's required data, tenant, exclusion, idempotency, cost, and compatibility evidence is linked to the tested canonical SHA; unresolved validation gaps are explicitly recorded.
- Verification: one browser/runtime acceptance session only after the complete feature set is ready, plus the final focused integration suite and schema/migration postconditions.
- Expected evidence: exact source SHA, deployment target/runtime revision, test commands and outcomes, authenticated response coverage, final screenshots, and canonical `completion_eligible` result.
- Fallback: if valid credentials/2FA session remains unavailable, complete all automated/source/runtime checks and leave only authenticated acceptance pending; do not alter credentials, bypass 2FA, or claim complete acceptance.
- Blocker strategy: repair task-caused issues; preserve the user-requested single final browser round and report only the exact remaining external session requirement.
- Waiting/reactivation: final authenticated browser evidence is attempted after all phases are integrated; no intermediate browser or user review is performed.
