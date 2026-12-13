# Section 05 — Page-Centric Planning and Learning

## Objective and requirements

Implement REQ-44E0B9CB4112 and REQ-8D1E150062FF, retaining existing worker/job and automation boundaries.

## Owned scope

Update `socialGrowth/dailyPlanningPolicy.ts`, `dailyPlanning.ts`, and only necessary read-model/Auto Review context contracts. Reuse `socialGrowthDailyActions`, `worker_jobs` plus outbox, existing vertical drama entities, and saved user Strategy.

## Work

- Build each day from Page strategy/health, recent measured performance, content mix, scheduled/active work, products, drama universe, characters, knowledge gaps, experiments, and budget.
- Support drama, mini drama, companion knowledge, entertainment commerce, generic knowledge, character lifestyle, product tie-in, direct review, and general product-free content.
- Include objective, topic, content mode/presentation style, hook/narrative, optional product/character/drama, duration/time, source-backed rationale, estimated cost when known, and experiment data.
- Allow non-product suggestions as normal actionable items; do not require matching products/hashtags to accept them.
- Rotate creative strategies across a day's actions and preserve the Page's declared identity; do not force every date to share a product category or mode.
- Add supported 24h/72h/7d and weekly evaluation to inform later plans. Keep exploratory allocation so the plan does not only repeat past winners.
- Keep all recommendations advisory; retain user overrides and existing manual workflow behavior.

## Completion predicate

Service tests create a mixed multi-day plan including product-free items, cite real supported evidence/freshness, keep unknown costs unknown, vary strategies, retain drama identity, reconcile existing production/scheduled work once, and show that missing performance does not block a recommendation.

## Focused proof

Run daily planning policy/service, automation, Auto Review context, and router tests.

## Gaps / fallback

If no real performance or budget evidence exists, emit a lower-confidence hypothesis or omit cost expectation; do not gate manual production or publication.
