# Focused Verification Plan — SPEC-331

## Python Meta collection

- Unit-test Page feed cursor iteration across multiple pages, preserving original date filters and stopping only when Meta omits `paging.next`; enforce a safe upper bound and surface a cap warning.
- Unit-test independent metric collection so one unsupported metric does not erase other successful metrics; preserve API version, endpoint, permission, status, and sanitized error evidence.
- Test valid/invalid post and video identity mapping, content-type-specific metric selection, and Graph API error classification including Meta rate-limit codes.
- Test candidate metric metadata for v25/v26/v27, particularly metrics documented as deprecated above v25, without asserting token access from documentation alone.

## TypeScript analytics and Social Growth

- Test current lifetime values cannot be projected into age snapshots; actual captures are matched by elapsed hours and coverage uses eligible denominators.
- Test `high` confidence cannot be emitted when post-level snapshot coverage is materially incomplete; per-dimension confidence/coverage stays independent.
- Test imported metrics retain source, definition, import date, period, timezone, and identity match; duplicate imports are idempotent and incompatible definitions never sum.
- Test median/distribution and all ratios preserve `null`; follow per 1,000 views and commerce rates require linked numerator/denominator.
- Test comment author attribution excludes known Page/system-authored comments and leaves aggregate-only comment sources unattributed.
- Test hashtag count never becomes audience demand on its own; frequency/performance comparisons include sample size, content type, and comparable window.
- Test planner accepts non-product opportunities, uses declared drama identity, varies creative formats across days, and does not introduce a hard creative guard.
- Test growth rationale separates observed facts, hypotheses, and recommendations and cites source metrics.

## UI and runtime

- Extend existing SocialGrowth page tests for dimensions, coverage, missing data, audience versus commerce, mixed recommendation types, and Thai/English copy.
- Run the targeted Python test module(s), the affected Social Growth Vitest files, formatting/lint checks appropriate to changed files, migration schema verification, and the required development release/runtime health checks.
- Real-data acceptance compares API/CSV/source metadata for the same definitions and periods; report unavailable source access as NOT TESTED or BLOCKED.
