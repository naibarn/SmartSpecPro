# SPEC-330 DEV Runtime Data Coverage

- Observed: 2026-12-10 08:46 UTC (15:46 Asia/Bangkok)
- Source baseline: `6fb28f1a5d3b3b47657862665b6440026c17249f` (main)
- Database: configured local DEV database `smartspec`, PostgreSQL 15.17, public schema; read-only transactions only
- Database target fingerprint: `ecf9dc471c705d645d3e` (derived by the existing ledger-audit script; no connection string or credential recorded)
- Method: aggregate SQL against current Drizzle tables plus `pnpm exec tsx scripts/audit-drizzle-ledger.ts`; no row-level Page names, post text, tokens, or secrets were exported
- Changes made by this audit: none

## Coverage summary

| Source | Observed coverage | Quality / attribution |
|---|---:|---|
| Active Facebook Pages | 17 Pages, 1 tenant | All 17 have Page analytics rows |
| Social posts | 356 rows across 9 Pages | 345 published rows have provider post identity; 7 drafts; 2 failed; 2 scheduled without provider identity |
| Page analytics | 1,607 daily rows across 17 Pages | Metrics through 2026-12-10; last capture `2026-12-10T02:01:18.967Z`; no nulls in views/likes/engagements/follows in this sample |
| Post analytics | 2,101 snapshots, 388 provider posts, 11 Pages | Snapshots through 2026-12-10; all have `publishedAt`; views/likes/comments are present in all rows; shares are null in 2,097/2,101 rows (99.8%) and must remain unknown |
| Post-age windows | 280 snapshots at 0–1 days; 1,403 at 2–7 days; 418 at 8–30 days | Age can be derived from snapshot and publish dates; compare equivalent age windows rather than unnormalized lifetime totals |
| Marketplace products | 289 products | All 289 have tenant attribution; 282 have a category (97.6%); 16 distinct categories |
| Auto Review runs | 528 runs | All 528 have tenant attribution and a Product ID; 195 distinct products |
| Auto Review ↔ Page/Product links | 174 runs linked through `social_posts.metadata.autoReviewRunId`; 147 distinct Product × Page pairs | Links cover 121 products and 9 Pages. The remaining 354 runs have no confirmed Page link through this source path; do not infer one |
| Auto Review artifacts | 1,231 artifacts across 232 runs | All observed artifacts have status `ready`; this does not establish that a run is ready for video generation or publishing |
| Native scheduled posts | 2 rows in `social_posts` | Both lack provider identity; scheduled execution is unverified |
| UploadPost scheduled jobs | 0 rows | Table exists; no rows were observed |
| Canonical worker jobs | Active at query time: 5 `marketplace.auto_review.execute` (4 queued, 1 running) and 1 queued `social.facebook.reels.publish` | Worker state is dynamic; reconcile by job/run identity at request time |
| Social comments | 0 `social_comments` rows and 0 comment-action rows | Snapshot comment totals cannot be classified as audience-only; current schema does not attach system-authored status to comment records |

## Migration state

The existing read-only ledger audit selected the canonical migration profile. It reported 457 journal entries, 516 SQL files, and 431 database ledger rows. The latest source journal entry, `0470_gpt_image_2_6_transparent_background`, matches its ledger row by timestamp and SQL hash. The latest 20 journal entries also match by timestamp and hash.

The full historical ledger has alignment anomalies: 55 journal entries match neither timestamp nor SQL hash, 14 match a timestamp with a different hash, 8 match by hash at a different timestamp; the ledger also contains 19 rows with unknown history and 8 rows whose hashes match unjournaled SQL files. These are baseline history differences, not evidence that a particular table is missing. This feature will not fabricate migration ledger rows or replay old/retired-system migrations. Before applying the new additive migration, verify its exact pending tag and post-migration schema using the established migration runner and target identity.

## Implementation implications

1. The overview can show real Pages and Page analytics immediately; per-post analytics have narrower Page coverage.
2. Product × Page inventory is only known for pairs supported by Auto Review run linkage to a social post. Other pairs remain unknown until a later phase adds explicit user-approved controls or attribution.
3. Use null-aware metrics and expose the missing `shares` rate. Do not treat missing shares as zero.
4. Do not use comment totals as audience-only engagement until system-authored affiliate comments can be reliably identified.
5. Count scheduled coverage as `Scheduled but execution unverified` for both existing native scheduled posts.
6. Reconcile active work from canonical `worker_jobs`; a ready artifact alone is not a ready-for-generation/publish state.
