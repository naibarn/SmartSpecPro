# Section 03 — Strategy, Page DNA, and Performance

## Objective and requirements

Implement REQ-9F73DE861D05, REQ-80D807D0E779, REQ-7709C20802A8 and relevant follow-growth acceptance requirements.

## Owned scope

Extend `apps/web/shared/socialGrowth.ts`, `server/services/socialGrowthService.ts`, `socialGrowth/performanceWindows.ts`, existing strategy/DNA persistence, and focused read-model/service tests. Reuse verified Auto Review, vertical drama, Page publishing, and affiliate records.

## Work

- Represent Identity, Content, Audience, Performance, and Commerce separately. Each carries its own evidence source, time window, coverage denominator, freshness, and confidence.
- Keep declared Page Strategy separate from observed patterns. Strategy-aware planner context must preserve the user's Drama Universe even when production history is product-heavy.
- Compute views/post, median and spread, watch time/ratio, shares/saves/comments, follow per 1,000 views, non-follower share, supported clicks/conversions/revenue, and production efficiency only when required source values exist.
- Compare compatible content types and post-age windows. Include sample size and coverage, avoid causal claims, and leave missing values null.
- Distinguish lifetime-current totals from actual historical age snapshots. Use median and distribution in cohort comparisons.
- Identify known Page/system comments separately from audience comments; aggregate totals without author linkage remain unattributed.
- Join retention graph to Scene Timeline only if both are present; return advisory analysis for hook/drop/dialogue/product/knowledge/payoff/CTA segments.
- Build growth diagnostics as Observed Facts, Hypotheses, and Recommendations; every factual statement references deterministic values and their sample/coverage.

## Completion predicate

Sparse or mismatched evidence cannot produce high confidence; confidence and coverage are independent for all dimensions; unsupported commerce remains Unknown; test cases prove watch-time ratio is not completion rate and may exceed 100%; non-causal wording and evidence references remain present.

## Focused proof

Run `performanceWindows`, DNA refresh/read model, growth page service, strategy persistence, and attribution tests. Use deterministic fixtures for zero, missing, partial coverage, outliers, and mismatched age windows.

## Gaps / fallback

If Meta does not provide a dimension or production metadata has no verified link, report Unknown and the source gap. Model inference may propose labels only with provenance and must not rewrite verified records.
