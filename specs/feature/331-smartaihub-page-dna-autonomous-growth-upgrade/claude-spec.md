# Reconciled Specification — SPEC-331

The provided Page DNA upgrade adds performance-grounded intelligence to the existing `/social/growth` system. SPEC-330 already provides tenant-scoped Page DNA v1, versioned strategy, source projections, tracked keywords, product opportunities, daily plans, optional Auto Review context, and opt-in preparation automation. SPEC-331 extends those read models and existing APIs; it does not create a second analytics module, product catalog, worker queue, scheduler, social publisher, or production pipeline.

## Confirmed gaps

- Meta sync currently calls the Page feed once with `limit=50` and never follows `paging.next`; post discovery is capped at the first page.
- Post insights are requested as one combined metric set. An error for one candidate metric can leave all post insight values empty for that post. Failures are summarized as warnings rather than persisted per metric.
- The Python Graph client and analytics fallback default to `v25.0`; the current Meta versioning documentation lists `v27.0` as latest. Existing per-app configuration must remain authoritative and runtime version must be recorded before changing deployed defaults.
- There is no video ID / `video_insights` collection path in the analytics sync. Page feed identity alone is not a verified Video ID mapping.
- `social_post_analytics_snapshots` keeps one row per post and UTC date. Daily sync overwrites a repeated same-day capture and stores only a small normalized metric set plus numeric raw metrics.
- Page DNA confidence becomes `high` from daily-row and snapshot-post counts, without a denominator for eligible published posts. This explains how the confidence badge can overstate per-post evidence.
- Age-window analytics select observed captures at 1, 7, and 30 days, use means, and expose sample counts, but no adaptive age capture schedule exists. They do not fabricate past snapshots.
- Page keyword aggregation ranks terms by distinct post frequency and caps results at ten. Product matching consumes those terms. It does not weight audience performance or Page strategy.
- Daily planning currently favors products with strong verified Page-term matches. Create-content actions require a matching product and keyword evidence, so non-commerce recommendations cannot be accepted. New products commonly receive the same first creative angle.
- No Facebook export import, persistent Meta metric capability/status registry, multi-dimensional DNA confidence model, retention-to-scene analysis, or measured commerce reconciliation was found in the targeted source audit.

## Target architecture

Reuse `python-backend/app/api/meta_analytics.py` and `MetaGraphClient` for versioned capability discovery, pagination, supported metric collection, and per-metric failure isolation. Extend the existing analytics snapshot and Social Growth read models additively, with explicit source, capture time, metric status, definitions, and identity provenance. Preserve `null` for missing data and retain existing tenant authorization and `worker_jobs` scheduling.

Add a supplemental CSV import path that stores the original import receipt and parsed metric definitions separately from Meta API snapshots. Extend existing Social Growth deterministic projections for coverage, robust group comparisons, strategy fit, and recommendations. Keep LLM output limited to evidence-linked hypotheses and explanations. Update the existing Social Growth page and planner to show audience growth separately from commerce and to allow useful non-product actions.

## Constraints

- Meta documentation supplies candidate capabilities, not proof that the connected app, Page token, Page tasks, or current API version can access a metric. Runtime outcomes must be recorded per metric.
- Existing Page `graphApiVersion` configuration is authoritative. Do not silently upgrade all tenants or call metrics removed from the selected version.
- Unsupported or permission-denied metrics must not fail unrelated collection. A provider-rate limit must use the existing retry/job-control path.
- Do not infer sales from views, product demand from hashtag count, or historical-age values from current lifetime totals.
- Keep Meta API values, CSV supplemental values, and imported Facebook definitions separate unless their semantics and time periods are proven compatible.
- Keep content attribution verified only when source IDs join; mark best-effort model classification as inferred.
- New recommendations and scene analysis are advisory. No new blocking guard, auto-publication, paid media generation, or retired execution/workflow system.
- Deploy only to the mapped `legacy-debian-dev` target and verify actual runtime revision before claiming deployment.

## Discovery fallback

No SocratiCode index/tool was available in this session. Discovery used targeted `rg`, bounded file reads, existing SPEC-330 source/runtime evidence, and official Meta developer documentation.
