---
spec_id: 330
semantic_id: smartaihub.social-growth-intelligence
title: Social Growth Intelligence and Continuous Content Development
revision: R1.0
date: 2026-12-10
status: IMPLEMENTATION_COMPLETE — FINAL_AUTHENTICATED_ACCEPTANCE_PENDING
scope: Legacy SmartAIHub social page growth intelligence, planning, content-memory projections, and phased automation
primary_owner: Additive Intelligence Layer over existing Social Analytics, Marketplace, Companion, Auto Review, Social Publishing, Skill Registry, and canonical Worker Control Plane
implementation_style: Reuse existing systems; additive and backward compatible; Phase 1 is advisory/read-only except user-triggered DNA refresh and Growth Strategy persistence
---

# SPEC-330 — SmartAIHub Social Growth Intelligence

> **Authority:** The owner approved the Phase 0 architecture and authorized Phase 1 implementation from the attached request dated 2026-12-10. Phase 0 source discovery is recorded in [`docs/architecture/social-growth-intelligence-phase-0-2026-12-10.md`](../../../../docs/architecture/social-growth-intelligence-phase-0-2026-12-10.md). Implementation and deployment authority is limited to the configured development environment. Production changes, automatic publication, and paid video generation are excluded.

## 1. Objective

Evolve Social Analytics from retrospective reporting into a tenant-scoped Social Growth Intelligence layer that helps users understand each Page, maintain a persistent growth strategy, see product and content history, identify upcoming coverage gaps, and prepare repeatable daily actions while reusing existing SmartAIHub production and publishing systems.

The system SHALL distinguish measured facts, missing or stale source data, user intent, and model-generated hypotheses. Recommendations remain advisory. Existing manual Auto Review, publishing, Social Analytics, and Marketplace workflows SHALL continue to work when intelligence data, an LLM, or an optional integration is unavailable.

## 2. Problem and existing ownership

The repository already contains Social Analytics and Facebook Page connections, the Marketplace catalog and capture/keyword intelligence, Companion keyword search and capture, Auto Review modes and artifacts, social publishing, Skills/LLM routing, and the canonical `worker_jobs` plus outbox control plane. These sources do not yet provide one per-Page view of observed audience/content signals, desired strategy, product history, production readiness, and upcoming coverage.

SPEC-330 owns only the cross-system intelligence, projections, planning contracts, and later orchestration described here. It SHALL NOT take ownership of or duplicate Marketplace connectors, the Auto Review production pipeline, media/artifact storage, social provider publishing, scheduler, or execution queue.

## 3. Goals

1. Provide a per-Page Growth Overview grounded in data the signed-in tenant can access.
2. Separate observed Page DNA from persistent, versioned, user-overridable Growth Strategy.
3. Build virtual product inventory and normalized Content Memory projections from existing source records without copying the Marketplace catalog or inventing attribution.
4. Reconcile existing production and publishing work so planned, active, ready, scheduled, published, and unknown states are not conflated.
5. Show content coverage for today and a rolling 1–3 day window, separating planned, production, scheduled, and ready-to-publish coverage.
6. Extend the system in later phases toward product/keyword intelligence, daily action planning, Auto Review preparation, and continuous feedback.
7. Preserve tenant isolation, auditability, cost budgets, idempotency, backward compatibility, and graceful degradation.

## 4. Non-goals and boundaries

- Phase 1 does not automate production, video rendering, or publishing.
- No new Marketplace connector, product catalog, Creative Catalog, production pipeline, scheduler, worker queue, or publishing source-of-truth ledger.
- No DNA, recommendation, or similarity score may gate or block existing manual work.
- No user must configure a Growth Strategy before using existing Social Analytics or Auto Review.
- Phase 1 does not send content to Facebook, create a paid generation, or run provider actions.
- A scheduled `social_posts` row without verified dispatch/executor evidence is not guaranteed publishing coverage.
- Unknown attribution remains unknown; it is not repaired by an LLM guess.
- Automated video generation and automated publishing are optional future capabilities and are not defaults in this SPEC.

## 5. Mandatory architecture principles

1. Reuse the existing social, marketplace, Companion, Auto Review, skill, publishing, and canonical worker systems first.
2. Add fields, tables, and contracts additively; preserve current API and workflow behavior.
3. Keep deterministic services responsible for metrics, counts, date windows, attribution, coverage, and state reconciliation. Skills/LLMs may interpret evidence or propose hypotheses, never replace source facts.
4. Label each value as observed, user-provided/overridden, inferred, stale, unavailable, or unknown as applicable. Null/unavailable MUST NOT be presented as zero.
5. Separate audience engagement from system-generated affiliate comments when provenance supports that distinction.
6. Normalize post-age performance only for compatible snapshots and expose the snapshot age/window; do not compare unlike windows as if they were equivalent.
7. Keep product exclusions and pause/resume controls scoped at Product and Product × Page when Phase 2 adds them; automation must honor them.
8. Reconcile existing jobs and publishing records before proposing or preparing work. Use idempotency keys and the canonical `worker_jobs` plus outbox for later asynchronous work.
9. No recommendation or quality score may block manual Auto Review or publishing behavior.
10. Preserve existing tenant authorization, audit controls, user override, cost budgets, and current deployment boundaries.

## 6. Logical architecture

The Intelligence Layer is an advisory/read-model and orchestration boundary over existing systems:

```text
Social Pages + post/analytics snapshots ─┐
Marketplace catalog + capture intelligence ├─> deterministic projections ─> Growth API/UI
Auto Review runs/stages/artifacts ─────────┤             │
Publishing jobs/receipts/provider IDs ─────┘             ├─> Page DNA facts + hypotheses
                                                        ├─> versioned Growth Strategy
                                                        ├─> virtual Product Inventory
                                                        ├─> Content Memory / Coverage
Skills/LLM (optional, provenance-bearing) ──────────────┘
Later phases: recommendations/plans -> existing Companion / Auto Review / worker control plane
```

All reads and writes are tenant-scoped. Intelligence failures degrade to source-backed read models. Persist only versioned Page DNA snapshots, Page Growth Strategy versions/overrides, and derived data needed for reliable reads; do not create duplicate source records or a production ledger.

## 7. Master capability scope and phased roadmap

### Phase 1 — Social Growth Foundation (authorized now)

- Runtime DEV data-availability audit with sanitized counts and attribution rates.
- Page list/readiness, analytics freshness and availability.
- Page DNA v1 with evidence window, observed facts, optional LLM hypotheses, confidence, and user overrides.
- Persistent, versioned Page Growth Strategy v1 with sensible AI-proposed defaults and explicit observed-vs-desired separation.
- Virtual Product Inventory read model from the existing catalog plus supported Page/product/production links.
- Normalized Content Memory projection from Auto Review, artifact, publishing, and analytics history; unresolved attributes are unknown.
- Existing job/publishing reconciliation and content coverage for today and rolling 1–3 days.
- Growth Overview under the existing Social shell, in Thai and English, using live DEV data.
- User-triggered DNA refresh and strategy create/update are allowed. Automated preparation, production, and publishing remain off.

### Phase 2 — Product and Keyword Intelligence

Add Product Gap Analysis, Page/product match and rotation intelligence, product and Product × Page pause/exclusion/resume controls, product keyword research, marketplace trend signals, and Companion keyword handoff. Reuse Marketplace Intelligence and Connector snapshots. Keep verified marketplace observations separate from LLM-generated keyword hypotheses. Separate product suitability from production-job failures.

### Phase 3 — Daily Content Planning

Generate content opportunities, content keywords, product/angle suggestions, coverage-gap resolution, a daily action center, and a rolling 1–3 day plan. Reconcile existing work before proposing creation. Recommendations are overridable, advisory, and idempotent.

### Phase 4 — Auto Review Integration

Add optional `contentKeywords` and `contentObjective` plus typed creative-direction and Page DNA context to existing Auto Review contracts. Reuse Content Mode, Emotional Tone, Review Format, Story Structure, Character/Reference, Product Review, Product-Inspired, and Tips & Knowledge Commerce behavior. Use the existing Auto Review pipeline and canonical job control plane to prepare work through Script, Storyboard, Images, and Video Prompts to the state ready for user-triggered video creation.

### Phase 5 — Continuous Growth Automation

Use the existing scheduler and canonical worker control plane for daily planning, incremental learning, product rotation, and automated preparation. Honor user/page/product scope, exclusions, idempotency, existing-job reconciliation, tenant isolation, audit, and cost budgets. Default stopping point is prepared content ready for video generation; automated rendering and publishing remain opt-in future work.

### Acceptance criteria for Phases 2–5

### Phase 2 — Product and Keyword Intelligence

- The system SHALL include source-backed Page/product fit, catalog freshness, prior production/publishing activity, and explicit unknowns in product recommendations; suitability SHALL remain independent of production-job success.
- The system SHALL support active, paused, and excluded product controls at product-wide and Product × Page scope. Page-specific state SHALL override product-wide recommendations, while a product exclusion SHALL never be silently cleared by a manual recommendation override.
- The system SHALL distinguish connector/captured keyword observations, user-entered terms, and generated hypotheses. Popularity/rank metrics SHALL remain null for hypotheses and SHALL include provider, capture time, locale, and evidence references when observed.
- The system SHALL let users manage tracked product keywords and hashtags per Page × Product, distinct from Marketplace search evidence; it SHALL show distinct published-post counts and matching posts, count only tenant/user-confirmed Auto Review product links, and expose when the analyzed post history is capped.
- Active tracked terms SHALL be included in future daily-plan and Auto Review content keyword context; paused terms SHALL be retained for history but excluded from new plan suggestions. Users SHALL be able to add terms manually or promote scoped keyword evidence, and every state change SHALL be auditable and idempotent.
- The system SHALL make Companion handoffs tenant/user-bound, short-lived, and auditable through the existing Companion extension; copy/open-search SHALL remain available when the extension is absent.

### Phase 3 — Daily Content Planning

- The system SHALL let a user request a deterministic, overridable plan for today through the next three local calendar days, with Page timezone and source freshness recorded.
- Content opportunities SHALL include product, objective, keywords, angle, mode/tone/story recommendations, evidence, confidence, and estimated cost where available. Unknown cost SHALL remain unknown.
- The system SHALL reconcile existing Auto Review runs, active worker jobs, drafts, scheduled posts, and published posts before recommending work; each source item SHALL be counted once.
- The system SHALL keep Planned Coverage and Ready-to-Publish Coverage separate and distinguish scheduled-unverified, active production, video-ready, ready-to-publish, published, missing, and unknown states.
- Daily actions SHALL support accept, override, skip, snooze, continue-existing-work, and completion feedback with actor, reason, timestamps, and linked source/job IDs.

### Phase 4 — Auto Review Context and Preparation

- Existing Auto Review requests SHALL remain backward compatible. Optional content keywords, content objective, Page DNA reference, opportunity/action reference, and typed creative direction SHALL be validated and persisted as additive context.
- Preparation SHALL reuse existing Content Mode, Emotional Tone, Review Format, Story Structure, Character/Reference, and Auto Review stage/job systems. Recommendation scores SHALL never block manual workflows.
- Repeated preparation requests SHALL reconcile to the existing action/run/worker job through stable idempotency keys, and SHALL attach existing jobs instead of duplicating them.
- Recommendation and planning SHALL not generate paid media. User-triggered preparation SHALL follow existing credit, provider, and worker controls and stop at the existing video-ready state; render and publish SHALL remain explicit user actions.

### Phase 5 — Continuous Feedback and Controlled Automation

- Automation SHALL be opt-in, scoped to selected Pages and permitted action types, use the existing scheduler plus `worker_jobs`/outbox, and pause immediately without affecting manual workflows.
- Scheduled work SHALL recheck tenant/Page access, product controls, exclusions, existing jobs, daily limits, budget, and idempotency at execution time.
- Recommendation decisions, user overrides, preparation outcomes, publishing outcomes, and audience performance SHALL be recorded with distinct actor/source types. System comments and internal events SHALL not be treated as audience feedback.
- Performance comparisons SHALL use explicit post-age windows and snapshot timestamps; missing metrics SHALL remain unknown rather than zero. DNA/strategy learning SHALL be versioned and evidence-linked, with user overrides preserved.
- Failure recovery SHALL be actionable and visible; retryable work SHALL use the canonical worker retry path, while permanent failures SHALL not silently create replacement jobs.

### Final validation

- We SHALL run focused automated checks during implementation and one consolidated browser/runtime acceptance round after all phases are integrated. We SHALL not perform interim browser acceptance or require live-user review between phases.
- Final acceptance SHALL require tenant-isolation, idempotency, exclusion, backward-compatibility, cost-boundary, and failure-recovery evidence, plus authenticated DEV UI/API evidence when a valid authorized session is available. A missing session SHALL be reported as validation pending and SHALL never be replaced by fixture-only screenshots.

## 8. Phase 1 functional requirements

### 8.1 Runtime data audit

- Produce a sanitized report for DEV Pages, posts, Page/post analytics snapshots, freshness, marketplace products/categories, Auto Review runs/artifacts/readiness, supported Page/Product attribution, publishing/provider identities, and active/scheduled jobs.
- Report counts, denominators, coverage percentages, unavailable tables/fields, and query time. Do not expose tokens, secrets, credential values, or unnecessary personal data.
- Use the authorized development database and verify target identity before querying. If unavailable, document the exact data-source gap and continue source-backed implementation.

### 8.2 Page readiness and Page DNA v1

- List each Facebook Page visible to the authenticated tenant and show source readiness, analytics freshness/availability, coverage window, and missing data.
- Derive deterministic observed facts from supported Page/post/analytics rows, retaining source window and provenance.
- Store refreshable, versioned DNA snapshots. Optional LLM hypotheses must have provenance, confidence, evidence references, and model/skill version; failure leaves deterministic data available.
- Keep user overrides separate from observations. Do not require DNA or a minimum score to open any existing workflow.

### 8.3 Page Growth Strategy v1

- Store persistent, versioned desired strategy per Page, separate from observed DNA.
- Support identity/positioning, primary and expansion categories, product preferences, publishing frequency, content-mode distribution, media formats, character/series preferences, creative preferences, experimental allocation, and user overrides.
- Offer a proposed starting strategy from available evidence without requiring configuration. Clearly label proposals and allow the user to edit/save them.
- Apply tenant authorization, audit history, and optimistic versioning to writes.

### 8.4 Virtual Product Inventory and Content Memory

- Query the existing Marketplace catalog with supported Product × Page links and production/publishing history; do not copy products into Page-owned catalog rows.
- Show whether each relationship is known, previously produced, has an active job, prepared content, ready-to-publish content, paused/excluded, or unknown as supported by source evidence.
- Project content records with Page, Product, Auto Review run, mode, review format, topic, keywords, angle, tone, story structure, character/reference, artifact, publishing identity, publish time, and performance snapshots when linkable.
- Preserve unknown fields and provenance. Any LLM-derived topic/angle/classification must be clearly marked inferred and include provenance.

### 8.5 Job/publishing reconciliation and coverage

- Reconcile `social_posts`, `upload_post_jobs`, Auto Review runs/stages/artifacts, existing publishing jobs, `worker_jobs`, provider receipts/IDs, and analytics snapshots.
- Use explicit states: Published; Scheduled and verified; Scheduled but execution unverified; Ready to publish; Video ready for generation; Active preparation; Draft/Planned; Missing; Unknown/Reconciling.
- Do not claim guaranteed scheduled coverage for a native scheduled path without a verified executor. This limitation does not block Growth Overview or manual workflows.
- Compute date-aware coverage for today and the next 1–3 days and separate Planned, Production, Scheduled, Ready-to-Publish, and Published counts. Do not double-count the same work across source systems.
- Where possible, report performance at comparable post-age windows and exclude system-generated comments from audience interaction totals.

### 8.6 Growth UI/API

- Add Growth Overview beneath the existing Social navigation while retaining Social Analytics.
- Support overview across authorized Pages, page selection/readiness, DNA, strategy, product inventory, content memory/history, coverage today and 1–3 days, links to existing Auto Review/publishing work, freshness, missing data, and confidence/provenance.
- Make the key next actions visible: Pages lacking coverage, active preparation, video-ready work, content ready to publish, insufficient analytics, or Pages needing attention.
- Use actual authenticated DEV data for runtime acceptance; fixture-only rendering is insufficient.
- Support Thai and English and existing components/themes; keep layout usable on mobile and desktop.

### 8.7 Safety and compatibility

- Additive schema/API changes only; keep existing routes and manual production flows backward compatible.
- Reuse existing tenant membership/permission and audit infrastructure. Never expose another tenant's Pages, products, strategy, or content.
- LLM/skill unavailability must not make source-backed Growth data unavailable.
- Phase 1 does not enqueue production or publishing jobs. User-triggered DNA refresh/strategy save must be idempotent or version-guarded.

## 9. Phase 1 acceptance criteria

Phase 1 may be reported complete only when every applicable criterion below has fresh evidence tied to the canonical source SHA and DEV target:

1. This Master SPEC is registered using repository SPEC governance.
2. Runtime DEV data coverage and attribution report is saved with sanitized counts and freshness.
3. Authenticated Social Growth UI works against real DEV data, not fixture data.
4. Every Page authorized for the signed-in tenant appears with readiness and data freshness.
5. Page DNA v1 and Growth Strategy v1 work from real data; desired strategy remains distinct from observed DNA.
6. Product Inventory and Content Memory show supported source-backed links and leave unlinked fields unknown.
7. Coverage shows today and 1–3 days and keeps planned, production, scheduled, ready, and published work distinct.
8. Existing work is reconciled and no duplicate production or publishing job is created.
9. Unknown, unavailable, and stale values are visibly distinct from measured zero/current values.
10. Existing Auto Review and Publishing screens/jobs can be opened from related Growth records.
11. Cross-tenant access is prevented by tests and API authorization evidence.
12. Existing Auto Review and Social Analytics behavior has relevant regression evidence.
13. Relevant automated tests pass; no local `npm run typecheck` is required.
14. The development app is deployed only to the target resolved by `apps/web/scripts/deployment-targets.json`, with target identity recorded.
15. Authenticated runtime evidence from real DEV data is captured; HTTP 200 alone is insufficient.

## 10. API and typed contract direction

Use the existing tRPC/API conventions and authenticated tenant context. Phase 1 contracts should cover:

- list Growth Pages/readiness;
- get Page DNA and request a user-triggered refresh;
- get and create/update a versioned Page Growth Strategy;
- query virtual product inventory and normalized Content Memory with filters/pagination;
- get Page coverage over a bounded 0–3 day window;
- resolve links to existing Auto Review and publishing records.

Requests must validate Page ownership in the authenticated tenant. Responses distinguish observed data, hypotheses, user overrides, freshness, provenance, and availability. Typed contexts planned for later phases must remain optional and default-safe for older callers.

## 11. Data model direction

Reuse `social_pages`, social posts/analytics, marketplace products/capture/keyword intelligence, Auto Review runs/stages/artifacts, publishing records, provider receipts, and canonical worker jobs as sources. Add only the minimum versioned Page DNA/strategy records and indexes needed for reliable tenant-scoped reads. Content Memory and Product Inventory are projections, not duplicate source-of-truth catalogs or job ledgers. Keep schema migrations additive and compatible with existing rows.

## 12. Operational and failure behavior

- Read-model/API queries use bounded date windows, pagination, and indexes on tenant/Page/source identities.
- Missing optional source tables/fields degrade with explicit availability status; they must not silently fabricate empty measured values.
- LLM calls are optional, bounded by existing routing/cost controls, and have deterministic fallback.
- No new scheduler or queue is introduced. Later asynchronous work uses canonical worker jobs/outbox and reconciles existing work by idempotency key/source identity.
- Keep normal source errors actionable and sanitized at presentation boundaries.

## 13. Development execution and handoff

Phase 1 implementation is authorized on the configured development environment, including additive migration, relevant automated tests, and a development deployment. Production environment mutation, automatic content publication, and paid video generation are not authorized. Continue unaffected work if runtime data sources are missing and record the exact limitation.

The Phase 1 handoff SHALL include SPEC ID/revision, source SHA, implementation summary, migration result, sanitized runtime data coverage report, API/UI summary, resolved DEV deployment target identity, screenshots using real data, relevant test results, authenticated runtime evidence, known attribution limits, reuse/extend/new component summary, and Phase 2 readiness. Do not label Phase 1 complete while required runtime or deployment proof is missing.
