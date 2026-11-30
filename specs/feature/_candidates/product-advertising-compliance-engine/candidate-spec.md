---
spec_id: UNASSIGNED
numbering_status: NOT_RESERVED_REGISTRY_CHECKED_2026-11-30
title: Shared Product Advertising Compliance Engine for SmartAIHub and SmartSIHub
status: PROPOSAL_DISCOVERY_COMPLETE_NOT_IMPLEMENTATION_APPROVED
prepared: 2026-11-30
primary_owner: proposed shared cross-surface advertising compliance contract and policy service; SPEC-117 retains Auto Review requirements and stage ownership
implementation_style: additive compatibility layer; preserve legacy pipelines and Mini App data isolation
---

# Candidate SPEC — Shared Product Advertising Compliance Engine

> **Status:** proposal only. No implementation, migration, feature flag, SPEC number or registry reservation is authorized by this document. The source audit is in [`docs/architecture/product-advertising-compliance-engine-audit-2026-11-30.md`](../../../../docs/architecture/product-advertising-compliance-engine-audit-2026-11-30.md).

## 1. Objective

Provide one versioned compliance contract and policy decision service usable by Legacy SmartAIHub and future Modular SmartSIHub Mini Apps for commercial product content in Auto Review, Product Tie-in, Vertical Drama, AI UGC, affiliate content and social publishing.

The service SHALL distinguish legal requirements, platform requirements and SmartAIHub internal risk policy; preserve product/media/artifact ownership in the existing app data plane; and prevent commercial publishing when legal requirements or required evidence are unresolved.

## 2. Problem statement

The repository already has product capture and persistence, Auto Review stages and rule-pack contracts, Vertical Drama tie-in/disclosure checks, typed artifacts, canonical jobs, social publishing and content moderation. Those capabilities are split among existing pipelines. No common runtime policy registry/evaluator and complete final publish gate was found. A new pipeline per Mini App would drift and duplicate expensive generation, storage and job logic.

## 3. Goals

1. Reuse capture, generation, artifact, job, social and moderation seams already in the repo.
2. Share a versioned decision contract across apps while respecting SPEC-323 Mini App data-plane isolation.
3. Verify product authorization and category-specific ad-license evidence with source, provenance, scope and validity.
4. Evaluate text and multimodal creative against versioned legal, platform and internal rules.
5. Keep automated detection assistive: an LLM, phrase blacklist or infographic alone SHALL NOT be the legal decision authority.
6. Support scoped non-blocking repairs and preserve all prior artifacts.
7. Enforce fresh final validation for immediate and scheduled commercial publishing across every current publish path.
8. Fail closed for commercial dispatch when a required check is unavailable, stale or unresolved; keep unrelated story work and unpublished drafts available.

## 4. Non-goals

- Rebuild product import, Auto Review, Vertical Drama generation, social publishing, artifact storage, moderation, or worker orchestration.
- Create a second queue, job control plane, generic artifact registry, or Mini App shared business database.
- Claim legal compliance from model confidence or automate legal advice.
- Scrape marketplaces or social platforms as an undocumented API substitute.
- Change existing schema contracts incompatibly or require regeneration of every existing artifact.
- Apply any database migration, deploy Modular Core, or activate the future production site as part of this proposal.

## 5. Existing ownership to preserve

| Owner | Existing responsibility | Candidate integration |
|---|---|---|
| SPEC-117 | Advertising compliance profiles, evidence/claim mapping and Auto Review stage semantics | Remains the owner of Auto Review requirements/stages; this candidate proposes only a shared cross-surface policy/evidence service and must not reassign or replace that owner |
| SPEC-314 | Modular Core Hono API, module SDK and worker boundaries | Place shared contract/service in Core; module calls through SDK |
| SPEC-318 | Canonical `worker_jobs` + outbox/Queue | Reuse for asynchronous OCR/ASR/frame analysis |
| SPEC-323 | Per-Mini-App data isolation | Keep business product/evidence/media in owning app data plane |
| Marketplace capture | Product URL parsing, metadata extraction and product records | Add classification/evidence state without replacing capture flow |
| Auto Review | Script/media stages, checkpoints, existing policy schemas and artifacts | Call shared evaluator at existing checkpoints |
| Vertical Drama | Tie-in planning, disclosure placement and story generation | Preserve story path; make compliance results actionable per tie-in/claim |
| Social publishing, `uploadPost`, Auto Review Reel/Photo services | Draft, schedule, provider gateway and dispatch | Enforce one fresh gate at every direct publish route and scheduled dispatch |

## 6. Proposed design alternatives

### A. Separate compliance implementation in every Mini App

Rejected for proposal: policy drift, duplicated evidence semantics, inconsistent publish gates and repeated maintenance.

### B. Copy one shared TypeScript evaluator into each Worker

Not preferred: each copied policy package can become stale, and independent updates complicate effective-date control and audit. A small deterministic package may be used internally for pure shared types/logic only if Core remains the policy/version authority.

### C. Core-owned policy service plus SDK and Legacy adapter — recommended for design review

Core Hono Worker owns policy versions and the authenticated evaluation contract. Each Mini App uses module SDK. Legacy `apps/web` uses a narrow adapter. Heavy scans enter canonical jobs/outbox; raw customer media/evidence remains in its owning app storage. This aligns with SPEC-314/318/323 and does not claim those future Core sources are already implemented.

This is a proposal, not an approved architectural decision.

## 7. Decision contract

```ts
type Decision =
  | 'ALLOW' | 'WARN' | 'RESTRICT' | 'LICENSE_REQUIRED' | 'BLOCK';

type VerificationStatus =
  | 'CLASSIFICATION_REQUIRED' | 'UNVERIFIED' | 'VERIFIED';

type RequirementApplicability = 'APPLICABLE' | 'NOT_APPLICABLE' | 'UNKNOWN';

type RequirementScope = 'LEGAL' | 'PLATFORM' | 'INTERNAL_RISK';
```

Decision, verification status and requirement applicability SHALL remain separate. Applicability is per policy rule. `NOT_APPLICABLE` is valid only when an active versioned policy determines the requirement does not apply; it does not mean that evidence was verified. `UNKNOWN` (including unresolved classification) cannot authorize commercial publishing because the engine cannot establish which requirements apply. Applicable evidence requirements require verified evidence; missing/stale evidence is `UNVERIFIED`. Assessment SHALL be scoped by action, product, content/artifact digest, jurisdiction, platform, derived commerciality and applicable policy versions. A missing or expired input cannot be silently coerced to `ALLOW` or `VERIFIED`.

The evaluator SHALL preserve each scope's finding and compute a combined action set. A stricter internal rule may narrow output, but never waive a legal or platform requirement. A `BLOCK` has no user override. `LICENSE_REQUIRED` blocks commercial publish until exact required evidence is verified. `RESTRICT` states allowed content/channel/claim constraints. `WARN` includes reason/source and may allow continuation.

## 8. Required checkpoints and recovery behavior

### 8.1 Product Intake

Use marketplace capture and extraction to identify a likely product category and evidence requirements. Classification and authorization verification status SHALL be explicit. Incomplete evidence keeps the product editable/imported but not commercially cleared.

Allowed recovery where applicable: gather evidence, replace product, remove commercial tie-in, continue story work, save draft.

### 8.2 Script and Storyboard

Evaluate claims, product truth refs, disclosure placement, CTA, platform and jurisdiction at existing script/storyboard stages. LLM claim extraction may produce candidate findings but not legal verdicts. Safe rewrite SHALL create a new artifact/version and trigger reevaluation.

### 8.3 Generated Media

Evaluate final composed images/video with available OCR, frame sampling, ASR/transcript, captions/hashtags and media metadata. Heavy work SHALL reuse canonical `worker_jobs` + outbox/Queue and existing asset refs. A failed media item SHALL not cancel unrelated story stages or remove previous artifacts.

### 8.4 Final Publishing

Every commercial publishing route SHALL derive or validate commerciality from server-side product/affiliate refs, paid/branded flags, disclosure metadata, artifact lineage and route context, then validate the exact final artifact digest, product and affiliate link refs, destination/platform, current policy versions, license/evidence freshness and required disclosures at publish time. A client-provided commerciality value is only an untrusted hint; ambiguous intent is `UNKNOWN` and cannot authorize dispatch. Scheduled content SHALL revalidate at actual dispatch. An expired/mismatched receipt cannot authorize dispatch.

### 8.5 Non-blocking invariant

**Block the violation, not the entire workflow.** When one item fails, the response SHALL return scoped findings and allowed actions: `Safe Rewrite`, `Replace Product`, `Remove Commercial Tie-in`, `Continue Story Generation`, and `Save Unpublished Draft`. `Limited Review Mode` is allowed only if an active reviewed legal policy expressly permits that exact category, medium and scope.

Compliance failure/outage SHALL preserve source artifacts and continue unaffected generation/draft paths. It SHALL fail closed only for the affected commercial publish action when an applicable required check cannot be obtained.

## 9. Versioned Policy Registry

Each immutable policy version SHALL include:

- source URL, source authority and source digest;
- legal reference when applicable;
- scope (`LEGAL`, `PLATFORM`, `INTERNAL_RISK`);
- policy ID/version and lifecycle status;
- effective-from/until dates and last-verified date;
- jurisdiction, applicable product categories, platforms, media types and commercial contexts;
- exceptions, required evidence, decision, reason codes and allowed recovery actions;
- human approver/review note and superseded version;
- regression fixture references and expected decisions.

Rule activation requires authorized review and regression replay. Source change creates a new policy version. An unverified source or stale review SHALL not be represented as current legal truth. Provider/platform automated prechecks are evidence inputs only, not substitute legal clearance.

## 10. Data ownership and schema proposal

Proposed Core tables: `compliance_policy_sources`, `compliance_policy_versions`, `compliance_policy_rules`, `compliance_regression_cases`, and minimal `compliance_decision_receipts` containing tenant/app/action, artifact digest, policy version refs, decision/status, expiry and canonical `workerJobId` correlation. Core receipt-level audit is minimal and contains no raw proof/media.

Proposed app-owned data-plane tables/records: `product_classifications`, `product_authorization_evidence`, `advertising_license_evidence`, `compliance_assessments`, `compliance_findings`, `compliance_rewrite_proposals`, and append-only `compliance_audit_events`.

These are logical proposals. Implementation MUST first reconcile with SPEC-117 schemas and current canonical DB ownership. Do not introduce new tables just to mirror an existing owner. Evidence/media bytes, detailed findings, app-level assessments and audit events stay in app-owned storage; Core receives scoped IDs/digests and minimal decision receipts only. Synchronous results return findings for local persistence; Core `GET` returns the minimal receipt/status, while detailed findings are loaded from the owning app's store. Retention of Core receipts follows approved control-plane audit requirements; evidence retention/deletion follows owning app policy and applicable legal holds. Assessment records reference current artifact IDs/versions/digests rather than copying artifact bodies.

## 11. API proposal

Core Hono API names are provisional; compatibility should be finalized with SPEC-314's module contract:

- `POST /v1/compliance/checks` — bounded check for product/text/final publish.
- `GET /v1/compliance/checks/{assessmentId}` — scoped minimal Core receipt/status; detailed findings remain in the owning app's assessment store.
- `POST /v1/compliance/media-scans` — async scan admission, returning canonical `workerJobId`.
- `POST /v1/compliance/products/{productRef}/evidence` — evidence reference and verification request.
- `POST /v1/compliance/publish-validation` — final exact-content validation and short-lived receipt.
- `GET /v1/compliance/policies` — applicable policy versions for authorized consumers.
- Admin-only operations to draft/review/activate/supersede immutable policy versions.

Authentication determines tenant, app/module and actor context. Request fields include checkpoint/action, an untrusted commerciality hint, jurisdiction, platform, product/tie-in/affiliate refs, optional bounded `textSegments`, artifact refs with digest/media type, evidence refs and idempotency key. Server derives or validates commerciality from trusted product/tie-in/affiliate records, paid/branded flags, disclosures, artifact lineage and route context; it SHALL reject a caller attempt to downgrade a commercial post. Ambiguous final-publish intent is `UNKNOWN` and fails closed. Caller cannot supply an authoritative decision. Bounded text is processed in memory and not persisted by Core; media bytes remain app-owned, and an app-scoped worker read grant is limited to the accepted scan job. Synchronous response includes per-scope decision/applicability/verification status, combined allowed actions, reason codes, source/policy versions, missing evidence, evaluated/expiry timestamps and optional signed publish receipt. App persists detailed findings locally; Core persists only the minimal receipt and canonical job correlation.

## 12. Security and isolation requirements

1. Enforce tenant + app scope on all reads, writes, jobs, audit receipts and callbacks.
2. Do not accept client-supplied tenant/app/decision as authority; derive identity from authenticated module context.
3. Treat commerciality supplied by a caller as an untrusted hint; derive/validate from server-side product/affiliate links, paid/branded flags, disclosures, artifact lineage and route context. Ambiguous final-publish intent fails closed.
4. Separate policy maintainer permissions from module/product operator permissions.
5. Do not let one app read another app's business DB or raw evidence.
6. Do not persist secrets, signed URLs, or unnecessary raw media in Core audit.
7. Bound scan size, duration, retries and provider cost; use idempotent job/evaluation IDs.
8. Invalidate receipts after artifact, product, license, policy, destination or platform changes.
9. Append audit events; corrections create new version/event rather than rewriting history.

## 13. Acceptance criteria

1. Every result reports separate legal, platform and internal-risk findings and applicable policy version/source.
2. Missing classification is `CLASSIFICATION_REQUIRED`; unresolved applicability is `UNKNOWN`; missing/stale evidence for an applicable requirement is `UNVERIFIED`. None can pass commercial publish. A policy-supported `NOT_APPLICABLE` avoids only that specific evidence requirement.
3. A license requirement is specific to approved product category, jurisdiction, medium and covered creative/claim; a license number alone is insufficient.
4. LLM or keyword matches cannot directly produce a legal `ALLOW`, `VERIFIED` license, or publish receipt.
5. Product intake remains usable while evidence is incomplete, and story-only generation can continue after commercial tie-in is removed.
6. Rewrite/replacement creates new artifact refs and preserves original artifacts; accepted changes are re-evaluated.
7. OCR/ASR/frame/media scans use canonical jobs and do not create a parallel queue.
8. `socialPublishing`, `uploadPost`, Auto Review Reel/Photo and scheduled dispatch check the same contract; scheduled dispatch revalidates current state.
9. Service outage, timeout, stale receipt or policy unavailability blocks only applicable commercial dispatch; unrelated generation and draft save continue.
10. Cross-tenant and cross-app evidence/artifact references are rejected and leave no data leakage in errors/logs.
11. Policy activation is versioned, source-attributed and gated by deterministic regression fixtures and authorized review.
12. No existing pipeline, product, artifact, worker job or social post contract is removed or incompatibly changed.

## 14. Regression test plan

Cover scope aggregation, effective dates, exceptions, applicability unknown/not-applicable cases, classification gaps, evidence expiry/mismatch/revocation, caller attempts to downgrade commerciality, claim context and Thai/English paraphrase, multimodal OCR/ASR/frame checks, disclosure, LLM non-authority, safe rewrite reevaluation, artifact preservation, service outage semantics, immediate/scheduled dispatch races, `socialPublishing`/`uploadPost`/Auto Review direct routes, idempotency, tenant isolation, policy admin authorization and source-version regression replay. Include noncommercial control cases to prove affected commercial content does not globally block story generation.

## 15. Rollout and backward compatibility

1. Reconcile this candidate with SPEC-117 and the Core/module/data/job contracts before implementation.
2. Add policy/evidence/result contracts and tables additively; preserve all current pipeline schemas and artifacts.
3. Integrate Legacy capture and existing generation stages behind an adapter; do not replace those pipelines.
4. Add final publish checks to `socialPublishing`, `uploadPost`, Auto Review paths and actual scheduled dispatch.
5. Roll out independently per Legacy surface and Mini App. Keep old artifacts as drafts; require fresh check only when commercial publishing is requested.
6. If service is unavailable, keep drafts/generation usable and block affected commercial dispatch. No unverified legacy result fallback.

## 16. Source and API discovery notes

The 2026-11-30 source audit found official FDA product/ad-search pages and a public catalog, but no public/versioned API contract with coverage, auth and limits sufficient to claim automatic verification. Richer FDA detail may require OpenID/access request; each dataset's terms/schema must be inspected before integration. See [FDA E-services](https://www.fda.moph.go.th/e-services), [FDA Open Data](https://catalog.fda.moph.go.th/en/) and [FDA public-search notice](https://dis.fda.moph.go.th/detail-newsUpdate?id=1747).

Shopee Affiliate Open API is application/approval gated in its public guidance, and no current official client was found in the repo. TikTok Shop documents a partner-authenticated precheck with bounded quota, but actual Thailand market, endpoint and account eligibility must be confirmed; the check is not complete Community Guidelines or legal clearance. Meta publishes policies and publishing API limits, but no complete public pre-publication verdict API was established in this survey. Treat all provider APIs as optional scoped evidence after authorization/terms/rate-limit verification; never scrape as fallback. See [Shopee application](https://help.shopee.co.th/portal/4/article/198622-%E0%B8%82%E0%B8%B1%E0%B9%89%E0%B8%99%E0%B8%95%E0%B8%AD%E0%B8%99%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B8%82%E0%B8%AD%E0%B9%80%E0%B8%9B%E0%B8%B4%E0%B8%94-Affiliate-Open-API), [TikTok Shop precheck](https://partner.tiktokshop.com/docv2/page/ng0l9170), [TikTok commercial disclosure](https://support.tiktok.com/en/business-and-creator/creator-and-business-accounts/promoting-a-brand-product-or-service), [Meta Community Standards](https://transparency.meta.com/policies/community-standards/) and [Meta Advertising Standards](https://transparency.meta.com/policies/ad-standards/).

## 17. SPEC ID status

The canonical `specs/_status/spec-id-registry.json` was checked read-only on 2026-11-30: occupied IDs extend through 326, the next-safe list begins at 327, and there are no reserved IDs. The current `specs/_status/spec-index.json` is already dirty in the user's working tree and was not changed. This candidate deliberately has `spec_id: UNASSIGNED`; no ID is reserved. Recheck the registry at formal acceptance/implementation handoff before allocation.

## 18. Open decisions

- First legal categories, covered claims/media and qualified policy approver.
- Which first-party Mini App/Legacy surfaces consume the service first.
- Evidence verification rules, freshness periods, source terms and acceptable manual review.
- Definition of commercial intent for affiliate links, branded content and mixed organic scenes.
- Final ownership of each scheduler/dispatcher path and provider retry callback.
- Data retention/deletion requirements for license documents, media scans and audit receipts.
