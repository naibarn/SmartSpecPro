# Section 05 — DEV migration, deployment, and evidence

- Requirement IDs: `REQ-46E299DA555E`, `REQ-00BD55009667`, `REQ-FB70B5EEA302`, `REQ-1CF862AB2CCE`, `REQ-E4BE762E82B3`, `REQ-5FCC0E4B3A91`, `REQ-ED93707CD70F`, `REQ-2D47ED3B1B32`, `REQ-F964321FD40C`
- Objective: Verify the additive migration and feature in the authorized development runtime; publish complete evidence without declaring acceptance prematurely.
- Owned paths: implementation evidence under this SPEC; no production pipeline or deployment-map changes.
- Prerequisites: sections 02–04 integrated on `main`.
- Completion predicate: relevant automated checks pass; migration receipt/schema postcondition verified; release target matches `legacy-debian-dev` in `deployment-targets.json`; the feature revision is deployed and healthy; limitations and Phase 2 readiness are recorded. Browser/authenticated acceptance is deferred to section 10.
- Verification: scoped package/integration profile (no local `npm run typecheck`), existing Social Analytics and Auto Review regressions, DB schema verification, post-deploy runtime/target check. Do not run interim browser acceptance.
- Expected evidence: command/scope, source SHA, target ID, time/resource evidence, test summary, migration receipt, runtime target and health evidence.
- Fallback: if credentials/session or a provider credential is unavailable, continue code/schema/test/deploy work and record only that exact missing final evidence; do not substitute HTTP 200 or fixtures for authenticated acceptance.
- Blocker strategy: repair normal technical failures and continue independent evidence; do not activate production, send posts, or generate paid video.
- Waiting/reactivation: none for implementation, migration, focused checks, or development deployment. Authenticated browser evidence is owned by section 10 and is attempted once after all phases are integrated.
