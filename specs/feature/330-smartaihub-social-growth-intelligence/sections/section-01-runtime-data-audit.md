# Section 01 — Runtime data audit

- Requirement IDs: `REQ-A46F5A82A644`, `REQ-871B22766E2B`, `REQ-D71B0345E3A9`, `REQ-C190DC0A5F5C`
- Objective: Preserve a sanitized aggregate report from the authorized local DEV database and source/migration audit.
- Owned paths: `implementation/runtime-data-coverage-2026-12-10.md` only.
- Prerequisites: none; audit already executed in read-only transactions.
- Deliverable: report includes database target fingerprint, sample times, counts/denominators, migration status, null/freshness limits, attribution, and no secrets or row-level Page/post data.
- Completion predicate: listed quantities reconcile to read-only query output; source SHA and query time are explicit.
- Verification: manually check count arithmetic and migration summary against saved audit output in `/tmp/spec330-ledger-audit.json` during this session.
- Expected evidence: runtime report; DB changes: none.
- Fallback: if ephemeral audit output is removed, rerun only the established read-only scripts/aggregate SQL.
- Blocker strategy: continue implementation if any optional source is unavailable; document the unavailable source.
- Status at planning: captured; validate once before checkpoint.
