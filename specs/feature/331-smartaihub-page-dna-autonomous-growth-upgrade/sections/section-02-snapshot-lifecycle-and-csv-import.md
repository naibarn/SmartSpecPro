# Section 02 — Snapshot Lifecycle and CSV Import

## Objective and requirements

Implement REQ-E90BE2958D2A and the capture lifecycle in REQ-31476D5DC9F7 and REQ-454D89BA5C17.

## Owned scope

Reuse `social_page_analytics_daily`, `social_post_analytics_snapshots`, existing Meta worker jobs and social analytics router/service. Add append-only or explicitly source-keyed storage only where the present date-unique row cannot safely retain capture provenance. Add a supplemental CSV import parser and read-only reconciliation result.

## Work

- Separate lifetime-current captures, observed age-window captures, and CSV-imported values by source and metric definition.
- Preserve actual `capturedAt`, elapsed post age, import date, metric period, original timezone, source file identity, and raw source values under existing data-retention policy.
- Add an adaptive capture path for new posts at the supported 1h, 6h, 24h, 72h, 7d, 14d, and 30d checkpoints using existing worker jobs and bounded rate/cost policy.
- Never produce a 1d/7d historical value from today's lifetime count. Keep unobserved age windows missing.
- Parse export aliases for post/video IDs, permalink, publish time, type, duration, views/reach, interactions, watch time, follows, and revenue. Store source definition/timezone and do not coalesce incompatible metrics.
- Match imports deterministically by verified provider ID, video ID, or normalized permalink; expose unresolved/ambiguous rows for review and make repeated imports idempotent.
- Keep Meta API, CSV, affiliate report, and commerce fields separate until the metric definition and period prove compatible.

## Completion predicate

Parser fixtures cover supported export variants and invalid rows; repeated import is idempotent; unmatched/ambiguous rows are not attached incorrectly; API and imported metrics stay separate; true missing values remain null; scheduled checkpoints record actual capture times only.

## Focused proof

Run CSV parser/import service tests, applicable migration/schema validation, and the worker schedule tests. Verify development schema through the existing migration runner after integration.

## Gaps / fallback

If no actual CSV export is available, use provider-shaped fixtures for parser correctness and report reconciliation as NOT TESTED. Do not claim alignment to Facebook Dashboard until matched exports are present.
