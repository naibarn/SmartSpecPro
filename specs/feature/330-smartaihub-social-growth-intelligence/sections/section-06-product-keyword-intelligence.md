# Section 06 — Product and Keyword Intelligence

- Requirement IDs: to be bound through the canonical Spec handoff after the normative Phase 2 criteria are reconciled.
- Objective: Extend Social Growth with product lifecycle controls, Page/product recommendation evidence, keyword research, and Companion handoff while reusing Marketplace products, connector snapshots, and keyword discoveries.
- Owned paths: additive Social Growth schema/migration and typed contracts; new Social Growth product/keyword services; existing Social Growth tRPC/UI and Companion extension handoff surface where needed; focused tests.
- Prerequisites: Phase 1 sections 02–04 remain integrated; Phase 1 runtime validation may be deferred to final acceptance.
- Completion predicate: product-wide and Product × Page pause/exclusion controls enforce deterministic precedence; new/existing product opportunities show evidence and unknowns; popularity is present only for observed connector data; hypotheses are separately classified; Companion handoff is tenant/user-bound, expiring, and falls back to copy/open-search.
- Verification: focused service/router/UI tests for tenant isolation, precedence, exclusion, null-versus-zero evidence, provenance, handoff expiry/replay, and audit behavior. No browser acceptance in this section.
- Expected evidence: migration/schema check, focused test output, API contracts, and source links to the reused Marketplace and Companion capabilities.
- Fallback: if connector data is unavailable, preserve keyword suggestions as hypotheses and keep verified popularity unknown; do not block existing Marketplace or manual Auto Review flows.
- Blocker strategy: use existing tenant ownership, feature flags, audit, and Marketplace connector APIs; do not add a connector, catalog, or production queue.
- Waiting/reactivation: none for source-backed implementation; external connector execution remains an explicit user action under its existing provider/credit policy.
