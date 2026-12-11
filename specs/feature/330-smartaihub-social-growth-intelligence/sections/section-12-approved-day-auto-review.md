# Section 12 — Approved-Day Auto Review

- Requirement IDs: REQ-440AE2FEB42C, REQ-15633E274B0A, REQ-043BF958B011, REQ-635CB6E380C7.
- Objective: Let the user approve one, several, or all eligible plan actions for a date and start the existing Auto Review workflow for each selected product.
- Owned paths: Social Growth daily-plan approval API/service, automation budget reservation, Auto Review context validation, Social Growth daily-plan UI and locales, and focused tests.
- Prerequisites: Section 11 and the existing Auto Review context/preparation section 08.
- Completion predicate: Approval is scoped to one tenant/Page/plan/date and can select individual actions or all eligible actions; selected IDs are verified against that exact scope; it launches at most one existing Auto Review run per action; per-day quantity and credit limits are honored; retries reconcile to prior actions/runs; mismatched/unknown products cannot launch; prior story/character references are carried only when linked to the same product, and missing evidence stays unassigned rather than being fabricated.
- Verification: Focused service/router tests cover page authorization, per-day isolation, match/control gates, credit/preparation limits, idempotent retries, partial Auto Review failures, exact product linking, and product-scoped creative references. Browser acceptance remains deferred to the single final round.
- Expected evidence: Per-day approval result with queued/reused/blocked counts, linked run IDs, and an auditable action event.
- Fallback: Keep unmatched or unpriced actions visible as needing product/cost review and do not enqueue them.
- Blocker strategy: Invoke the existing Auto Review plan/start service and worker queue; do not create a parallel runner or publish posts.
- Waiting/reactivation: None; no browser or real-user testing until final acceptance.

## Implementation evidence

- Added a Page/plan/date-scoped approval endpoint and a per-date UI action that shows matching products, already-linked Auto Review work, product gaps, and items needing review.
- Approval rechecks the current Page keyword match, product controls, existing work, Auto Review availability, and configured per-day preparation/credit budgets. It reserves and accepts eligible actions transactionally, starts the existing Auto Review API with an idempotency key, and links the run back to the exact plan action.
- Auto Review receives the approved action's product keywords, angle, Page preferences, and only same-product historical character references. Prompt guidance requires premise fit before selecting a series or characters and leaves unsupported choices unassigned.
- Verification: Social Growth focused Vitest suite passed (7 files, 57 tests), including per-day approval and exact product/run association; migration 0479 is applied and canonical source `2cb9efc5a730febb7ddfb2e9923d9589eccf6397` is deployed healthy to `legacy-debian-dev`. Authenticated browser acceptance remains reserved for the single final round. See [social-growth-daily-planning-2026-12-11.md](../implementation/social-growth-daily-planning-2026-12-11.md).
- 2026-12-11 follow-up: The day table now supports checkbox selection and separate “approve selected” and “approve all ready” actions. The endpoint accepts at most 10 unique action IDs and checks each belongs to the selected Page, plan, and date before starting Auto Review; omitting IDs keeps the all-eligible behavior.
- Exact-source follow-up: Social Growth plan, Auto Review context, and approval regressions passed at canonical SHA `c0ce16a20bcdc822b0809dc55c5678a173088867` (9 files, 75 tests across two focused selections). Release generation 919 is active on `legacy-debian-dev`; runtime SHA matches and public health returns HTTP 200. Authenticated multi-select browser acceptance remains deferred to the single final round; see the implementation evidence note.
