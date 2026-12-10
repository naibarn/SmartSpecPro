# Section 03 — Source read models and coverage

- Requirement IDs: `REQ-2194BE198221`, `REQ-4371310D500F`, `REQ-ABB4A2404214`, `REQ-4D405E338581`, `REQ-2B8456D4FA6F`, `REQ-2FD4B7656A8D`, `REQ-671978A54C54`, `REQ-A215EC5A170B`, `REQ-EFE3A9E17BF4`, `REQ-82EE5AAA1F2C`, `REQ-2F849CD47E21`, `REQ-21AC00214E97`, `REQ-CED3623174A0`, `REQ-406A7045A0D1`
- Objective: Query existing tenant sources and return virtual Product Inventory, normalized Content Memory, reconciled production/publishing state, and day 0–3 coverage.
- Owned paths: new Social Growth read-model service/types and focused tests; do not change production executors or provider dispatch.
- Prerequisites: section 02 table/types and source report.
- Completion predicate: every relation is source-backed; scheduled native rows remain unverified; canonical jobs reconcile by identity; null/unavailable/stale remain distinct; no job creation occurs.
- Verification: focused service tests for tenant filtering, unknown attribution, post-age windows, idempotent source de-duplication, and all coverage states.
- Expected evidence: service results from actual DEV aggregate queries and tests.
- Fallback/substitution: omit unsupported character/tone/angle fields as unknown; a ready artifact alone is not ready-to-publish.
- Blocker strategy: use existing source rows that are available, retain per-source availability in response.
- Waiting/reactivation: none.
