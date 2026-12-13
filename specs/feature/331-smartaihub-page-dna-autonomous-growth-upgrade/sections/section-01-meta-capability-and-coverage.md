# Section 01 — Meta Capability and Coverage Recovery

## Objective and requirements

Implement the source collection foundation for REQ-1FFEFD89C88B, REQ-746274D4F568, and REQ-31476D5DC9F7. Existing Meta setup remains authoritative; documentation-derived capabilities are candidate metadata until observed against the configured Page token and API version.

## Current source findings

- `python-backend/app/api/meta_analytics.py` calls `get_page_feed(limit=50)` once and ignores pagination.
- It requests `post_media_view` and `post_reactions_like_total` together, so one unsupported metric can discard both.
- Page metrics are isolated one at a time, but successful/unsupported/permission/error outcomes are not persisted per metric.
- `graphApiVersion` is read from the selected Meta app configuration; fallback is `v25.0`. Do not override an existing configured version silently.
- No video ID discovery or `video_insights` path exists in the analytics sync.

## Owned scope

Start in `python-backend/app/api/meta_analytics.py`, `python-backend/app/services/social/meta_graph_client.py`, their tests, the TypeScript sync payload/service, and the smallest additive schema migration needed for capability results or capture metadata. Preserve unrelated dirty paths.

## Work

- Define the candidate registry with API-version availability/deprecation, metric definition, unit/period, endpoint, content type, required permissions/tasks, and explicit documentation provenance.
- Page through `/{page-id}/feed` using returned pagination links/cursors; stop only when `next` is absent, dedupe provider IDs, bound maximum collection, and report truncation.
- Attempt post metrics independently or in verified-compatible groups; retain the successes when another metric fails.
- Add video/Reels identity handling only through verified IDs and record video metric requests independently. Keep permission requirements per endpoint distinct.
- Return sanitized per-metric statuses: valid value, true zero, missing, unsupported, permission denied, pending, or failed; include actual API version, endpoint, and last successful collection.
- Treat Meta API error codes and HTTP throttling according to existing bounded retry behavior, with no unbounded pagination or retry loop.
- Add eligible post and collection exception counts to sync/read models without claiming 95% until observed runtime evidence supports it.

## Completion predicate

Pagination tests reach every provided page and stop on absence of `paging.next`; an unsupported post metric does not erase another valid metric; stored values retain missing-vs-zero and per-metric provenance; safe cap/rate-limit failures remain observable and retryable.

## Focused proof

Run the targeted Python Meta analytics/client tests and affected TypeScript service tests. Inspect the diff and `git diff --check`; do not run a repository-wide typecheck.

## Gaps / fallback

Meta access cannot be proven from public docs alone. If the DEV token is unavailable or Meta rejects a candidate, store that runtime status and continue with remaining metrics. Do not use a guessed Video ID or silently bump a tenant's configured API version.
