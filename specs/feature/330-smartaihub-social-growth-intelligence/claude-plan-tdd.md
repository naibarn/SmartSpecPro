# SPEC-330 Phase 1 focused verification ideas

## Read model/service

- Page queries are tenant and connected-user scoped; another tenant's Page/Product/strategy never appears.
- Null metrics and absent snapshots remain `null`/`unavailable`, never become zero.
- Page analytics and post snapshots use the requested bounded window; snapshot age is computed from snapshot date and published timestamp.
- Product/Page attribution exists only when a run-to-post link proves it; unlinked products and runs retain unknown Page attribution.
- Canonical worker jobs reconcile by run/job identity and do not duplicate production or publishing rows.
- A scheduled native `social_posts` row without verified dispatch evidence yields `scheduled_unverified`.
- System-authored affiliate comments are not asserted as audience engagement without a reliable source identity.
- Coverage counts a source item once when represented by multiple read paths and separates planned, active production, scheduled, ready, and published states.

## Persistence/router

- DNA snapshot versions are append-only and tenant/Page scoped.
- Strategy updates require a current `expectedVersion`, produce a new version, and preserve prior versions/overrides.
- A Page ID outside the authenticated user's Page list is rejected for every query and write.
- Existing Social Analytics procedures retain their current contracts and permission behavior.
- Strategy saves create existing audit records; failed optimistic writes create no partial version.
- DNA refresh does not enqueue generation, publishing, or external provider work.

## UI

- Overview shows every authorized Page, analytics freshness, coverage gaps, active jobs, video-ready/ready-to-publish state where source-supported, and unknown attribution.
- Page detail selects DNA, strategy, inventory, memory, and 0–3 day coverage from API data; empty and stale states are distinct from zero.
- Strategy edits save a new version and visibly distinguish observed DNA from desired strategy.
- Thai and English labels render, and Social Analytics remains reachable from the same Social shell.
- Existing Auto Review and Publishing links navigate to current screens without dispatching work.
- Desktop and mobile layouts have no horizontal overflow for the coverage summary/tables.

## Owner follow-up

- Automation max preparation count accepts and persists `10` through UI validation, API validation, SQL checks, and schema metadata.
- Daily plans propose the configured number of missing posts per date, with one distinct matched product per action where available and an explicit deficit when not.
- A decor Page selects products only from matching observed hashtags or active Page × Product search terms; unrelated/electronics and unknown-fit products never appear as ready actions.
- Per-date approval is tenant/Page/plan scoped, enqueues the existing Auto Review flow once per eligible action, respects per-day limits and costs, and links each run back to the exact action/product.
- Product-scoped story structure and character references are preserved; unsupported series/cast fields remain empty and are not guessed.

## Runtime/integration

- Run the new migration on the verified DEV database only; verify table/index definitions and migration receipt.
- Authenticated API response counts match the sanitized database report at the corresponding query time; time-varying jobs are reported with their observation timestamp.
- Post-deploy Growth route loads authenticated real records; capture screenshot and runtime evidence with credentials redacted.
- Focused existing Social Analytics and Auto Review regressions remain green.
