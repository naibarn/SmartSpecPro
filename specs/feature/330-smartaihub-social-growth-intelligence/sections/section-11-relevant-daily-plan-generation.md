# Section 11 — Relevant Daily Plan Generation

- Requirement IDs: REQ-C5C686A315C9, REQ-3BD56BC696BC, REQ-E1E02BBF53C6, REQ-A250B0721EEF, REQ-E9D75636C6A9.
- Objective: Make the configured daily preparation count reliable up to 10 and ensure daily recommendations follow this Page's observed hashtags and active Page × Product keywords.
- Owned paths: Social Growth shared automation schema/UI, product opportunity ranking, daily plan policy/service, additive Drizzle schema/migration metadata, and focused tests.
- Prerequisites: Existing SPEC-330 sections 06–07 are integrated.
- Completion predicate: All validation/database/UI limits accept and persist 0–10; plan generation fills the configured number of daily product actions across existing and newly generated plans; historical Page post counts do not consume recommendation slots, while already-planned items and unrepresented linked work do; products without positive Page keyword or category evidence are excluded; product shortages produce an explicit actionable gap and never a false “unknown” product recommendation.
- Verification: Focused tests cover the 10-item bound, persistence/schema range, hashtag/product name matching, active tracked keyword matching, exclusion of unknown/unrelated products, per-day quantity, no unsupported reuse, and explicit product-gap display.
- Expected evidence: Canonical migration and schema, source-backed match rationale, per-day action counts, and updated Thai/English labels.
- Fallback: If no product has a strong Page fit, leave the day short and direct the user to product search using Page hashtags; never fill the plan with unrelated catalog items.
- Blocker strategy: Use observed Page terms and existing tracked Page × Product terms as the matching evidence; do not add another catalog or infer relevance from an unknown category.
- Waiting/reactivation: None; the final browser round remains reserved for Section 10.

## Implementation evidence

- The API/UI contract and database constraint now accept a daily preparation count up to 10. The focused UI regression enters 10 and verifies that value is sent unchanged.
- Product selection uses the Page's top 10 hashtags and active Page × Product tracked terms. Thai combining marks are retained during normalization. Unmatched products are excluded from daily planning; any unfilled count is represented as a coverage gap with the Page terms and product-search next step.
- Daily planning targets the saved count, accounts for existing Page work, rotates products and supported content angles, and keeps series/character preferences as context rather than factual story links.
- Verification: Social Growth focused Vitest suite passed (7 files, 57 tests); migration 0479 is applied and its 0–10 database constraint is verified; canonical source `2cb9efc5a730febb7ddfb2e9923d9589eccf6397` is deployed healthy to `legacy-debian-dev`. Authenticated browser acceptance remains reserved for the single final round. See [social-growth-daily-planning-2026-12-11.md](../implementation/social-growth-daily-planning-2026-12-11.md).
- 2026-12-11 follow-up: Regeneration now tops up active product actions to the saved daily target instead of skipping any date that already has one action. Historical coverage is context only, and a linked work item for a product already represented in that day's active plan is not counted twice. Same-day product duplicates remain excluded; an insufficient relevant catalog is still shown as a gap.
- Exact-source follow-up: Social Growth plan, product-fit, opportunity, and approval regressions passed at canonical SHA `c0ce16a20bcdc822b0809dc55c5678a173088867` (9 files, 75 tests across two focused selections). Release generation 919 is active on `legacy-debian-dev`, runtime SHA matches, and public health returns HTTP 200. Browser acceptance remains deferred to the single final round; see the implementation evidence note.
