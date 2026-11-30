---
spec_id: 327
semantic_id: smartaihub.product-advertising-compliance-engine
title: Shared Product Advertising Compliance Engine for SmartAIHub and SmartSIHub
revision: R1.0
date: 2026-11-30
status: IMPLEMENTATION_IN_PROGRESS
scope: Shared compliance policy, evidence, evaluation, generation integration, and commercial publishing gates across Legacy SmartAIHub and Modular SmartSIHub
primary_owner: proposed shared cross-surface advertising compliance contract and policy service; SPEC-117 retains Auto Review requirements and stage ownership
implementation_style: additive compatibility layer; preserve legacy pipelines and Mini App data isolation
---

# SPEC-327 — Shared Product Advertising Compliance Engine

> **Authority:** This SPEC was activated for implementation by the owner on 2026-11-30 using the approved request based on the source audit and Candidate SPEC. This records development authority for DEV only; it does not authorize Production traffic or data changes. The source audit is in [`docs/architecture/product-advertising-compliance-engine-audit-2026-11-30.md`](../../../../docs/architecture/product-advertising-compliance-engine-audit-2026-11-30.md).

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

## 6. Architecture decision

### A. Separate compliance implementation in every Mini App

Rejected: policy drift, duplicated evidence semantics, inconsistent publish gates and repeated maintenance.

### B. Copy one shared TypeScript evaluator into each Worker

Rejected: each copied policy package can become stale, and independent updates complicate effective-date control and audit. A small deterministic package may be used internally for pure shared types/logic only if Core remains the policy/version authority.

### C. Core-owned policy service plus SDK and Legacy adapter — approved architecture

Core Hono Worker owns policy versions and the authenticated evaluation contract. Each Mini App uses module SDK. Legacy `apps/web` uses a narrow adapter. Heavy scans enter canonical jobs/outbox; raw customer media/evidence remains in its owning app storage. This aligns with SPEC-314/318/323 and does not claim those future Core sources are already implemented.

This is the normative architecture. The Core policy/version authority is shared; product/media data, detailed findings, and evidence remain in each owning app data plane.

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

## 16. Regulatory source and API discovery notes

The following was checked on 2026-11-30 from official sources. API availability does not imply sufficient dataset coverage or authority to verify an individual product, license, claim, or final publication.

| Source | Confirmed access and scope | Limitations / implementation rule |
|---|---|---|
| Thai FDA product authorization | FDA E-services links category-specific product authorization search pages. THFDA Data Catalog CKAN endpoints `package_search`, `package_show`, and `datastore_search` responded publicly without authentication in this read-only check. Catalog metadata exposed 53 datasets; datasets and resources identify formats, `datastore_active`, and license metadata. | No documented complete product-level authorization API with coverage, supported identity matching, auth, and published rate limits was established. The dataset `summary-pre2` is aggregate authorization counts, not a product register; its current metadata says `License not specified`. Never treat its rows or marketplace metadata as a product authorization lookup. The API response had no rate-limit headers in this sample; this does not establish unlimited use. Inspect terms per dataset and API before scheduled ingestion. |
| Thai FDA advertising license | FDA E-services and category pages provide public search/filing paths. The Food Division page currently hosts the 2026 food-advertising announcement and a PDF issued in the Royal Gazette on 27 July 2026; its announcement page is dated 31 July 2026. | No public, versioned license-verification API with documented auth, record coverage and rate limits was found. Search or uploaded license documents require exact product/licensee/content/media/validity verification; number-only matches stay unverified. The 2026 notice must be interpreted category-by-category before activating legal rules. |
| FDA Open Data | `package_search` and `package_show` returned HTTP 200 anonymously; a `datastore_search` request for a valid DataStore-backed resource returned HTTP 200 with fields and records. | FDA public catalog is useful for catalog metadata and some dataset records only. No rate-limit guarantees were published in the response. Dataset licenses differ; `summary-pre2` explicitly says `License not specified`. The dataset is statistical and cannot verify an individual SKU. |
| Shopee Thailand | Official Help Center page “หมวดหมู่และสินค้าต้องห้ามสำหรับการโปรโมต” lists affiliate-promotion exclusions including jewelry (with narrower appendix categories), weapons, tobacco, living/dead animals, services and powdered milk. Affiliate Open API application guidance is published. | The prohibition page can support a narrow reviewed `SHOPEE_AFFILIATE_TH` rule. It is not Shopee product-listing policy and does not decide other social platform publishing. Partner API access is application/approval gated; this account's credential, endpoint coverage and rate limits are unverified. No first-party client exists in the inspected repository; do not scrape. |
| TikTok Shop Thailand | The official Partner Center documents shoppable-video upload/precheck/publish APIs, signed app requests, creator access-token auth, and Thai market support for certain shop data. Precheck quotas are account-scoped (the docs describe daily limits/variation); a successful precheck is one platform signal. TikTok Support states commercial promotion requires the content-disclosure setting. | Precheck is partner/creator-authorized, consumes quota, checks Shop e-commerce governance, does not cover all Community Guidelines, and does not guarantee final publication. This account's partner approval, exact endpoint eligibility, terms and quota are unverified. Store the precheck result as evidence, never legal clearance. |
| Meta Community, branded-content, and advertising policy | Official Community Standards, Advertising Standards, and Branded Content/partnership guidance are public. Graph API rate limits are documented as app/user/token/use-case and endpoint dependent, with usage headers and access tiers. | No complete policy-verdict API was found. Current account/endpoint permissions require Meta app review and access grants. Policy pages can change; reviewed pages returned rate-limit errors in one fetch, so no new Meta rule is activated solely from that fetch. |

The narrow initial verified platform rules are limited to the current TikTok commercial content-disclosure requirement and Shopee Affiliate's published prohibited promotion categories, each with exact applicability and regression fixtures. All Thai legal interpretations and all other pack rules start `UNVERIFIED` until a reviewed source-backed rule is recorded. The `AI_COMMERCIAL_CONTENT`, `TH_FDA_*`, Meta and general platform packs are present but do not imply every rule has been verified. See the official [Thai FDA food-advertising announcement](https://food.fda.moph.go.th/food-law/announ-fda-ads69) and [PDF](https://food.fda.moph.go.th/media.php?id=923831933513900032&name=69_Advertising.pdf), [FDA E-services](https://www.fda.moph.go.th/e-services), [FDA Data Catalog API](https://catalog.fda.moph.go.th/en/api/3/action/package_search?rows=1), [aggregate FDA authorization dataset](https://catalog.fda.moph.go.th/th/dataset/summary-pre2), [Shopee affiliate prohibited products](https://help.shopee.co.th/portal/10/article/132895), [Shopee Affiliate API application guidance](https://help.shopee.co.th/portal/4/article/198622-%E0%B8%82%E0%B8%B1%E0%B9%89%E0%B8%99%E0%B8%95%E0%B8%AD%E0%B8%99%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B8%82%E0%B8%AD%E0%B9%80%E0%B8%9B%E0%B8%B4%E0%B8%94-Affiliate-Open-API), [TikTok Shop Partner API](https://partner.tiktokshop.com/docv2/page/ng0l9170), [TikTok commercial disclosure](https://support.tiktok.com/en/business-and-creator/creator-and-business-accounts/promoting-a-brand-product-or-service), and [Meta Graph API rate limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/).

## 17. SPEC identity and dependency mapping

The current dynamic inventory reports 343 canonical Specs, no diagnostics, and `327` as the first next-safe ID. The authoritative configured registry at `specs/_config/spec-id-registry.json` has no reserved IDs; no canonical SPEC-327 exists. The ID is now assigned to this canonical SPEC. The user's pre-existing `specs/_status/spec-index.json` edits are preserved; generated projections must be reconciled without staging unrelated Spec edits.

Dependency and ownership mapping:

| SPEC | Relationship |
|---|---|
| SPEC-117 | Retains Auto Review policy-profile and stage semantics. SPEC-327 owns shared cross-surface policy/evidence/evaluation service and adapters. |
| SPEC-314 | Owns Modular Core Hono and module boundaries; SPEC-327 adds compliance routes and a typed SDK contract. |
| SPEC-318 | Owns `worker_jobs` + outbox/Queue; asynchronous scans reuse this control plane. |
| SPEC-323 | Owns Mini App data isolation; detailed product evidence/media stay in each app data plane. |
| SPEC-224 | Existing durable worker execution/recovery evidence applies to canonical jobs and task recovery; no second job registry is introduced. |
| SPEC-287 | Existing shared UI governance applies to compliance panels and administration views. |

## 18. API and SDK compatibility

The Hono Core API is the source of policy versions, deterministic decisions, and minimal expiring publishing receipts. Authenticated app backends call it through the typed module SDK using app-scoped signed service identity; public clients cannot submit tenant/app identity or decision authority. Requests are bounded, idempotent, and bind action, checkpoint, platform, jurisdiction, server-derived commercial context, product/tie-in refs, artifact digest, evidence refs, and policy versions. Core stores no raw product documents, media, or claim text. The owning app stores detailed findings and audit evidence. Core reads expose only a receipt scoped to the authenticated app and tenant.

Required routes: `POST /v1/compliance/checks`, `GET /v1/compliance/checks/{id}`, `POST /v1/compliance/media-scans`, `POST /v1/compliance/products/{ref}/evidence`, `POST /v1/compliance/publish-validation`, `GET /v1/compliance/policies`, and authenticated admin-only draft/review/activate/supersede operations. `GET` policy metadata is available to authorized consumers only. Public policy descriptions must not reveal tenant evidence or protected audit material.

The Legacy adapter is additive and calls the same Core contract. If Core is unavailable, intake, story-only generation, draft persistence, and unrelated products continue; commercial publishing fails closed when the current receipt cannot be obtained or verified.

## 19. Policy pack initialization and governance

Seed all requested packs: `TH_GENERAL_ADVERTISING`, `TH_FDA_FOOD`, `TH_FDA_COSMETICS`, `TH_FDA_MEDICAL_DEVICE`, `TH_FDA_HERBAL`, `TH_FDA_DRUG`, `TH_SPECIAL_REGULATED_PRODUCTS`, `SHOPEE_TH`, `SHOPEE_AFFILIATE_TH`, `TIKTOK_SHOP_TH`, `META_ORGANIC`, `META_BRANDED_CONTENT`, `META_PAID_ADS`, and `AI_COMMERCIAL_CONTENT`. Product listing, affiliate promotion, and content-distribution policy are distinct scopes.

A pack exists before its legal interpretation is verified. Unreviewed pack/rule versions are `UNVERIFIED` and cannot support `ALLOW`, `VERIFIED`, or a publish receipt for an applicable requirement. Initial verified rule coverage must be narrow, cite authoritative current sources, encode exact applicability/evidence/exception and receive regression fixtures. Human-admin review and replay are required before activation; scraped text or LLM summaries only create candidate revisions. Superseded versions are immutable and rollback creates a new activation event pointing to a prior immutable version.

Each immutable rule/version includes source URL and authority, source digest, legal reference, scope (`LEGAL`, `PLATFORM`, `INTERNAL_RISK`); AI-commercial requirements are a policy pack family, not a fourth authority scope, jurisdiction, applicable categories/platform/media/commercial context, effective dates, last verified date, applicability evaluator, exceptions, required evidence, decision, reason codes, allowed recovery actions, review metadata, regression cases, and supersession/activation history. Source monitoring creates a candidate diff only; no unattended activation.

Official integrations are optional evidence adapters, not a prerequisite for safe operation. Public FDA CKAN catalog/DataStore APIs are confirmed, but their current public datasets do not provide complete per-product authorization verification. Integrate an official provider API only after documenting availability, supported market/data, terms, auth, rate limits, freshness, and evidence provenance. Manual verification and document upload remain supported. OCR/LLM extraction is candidate evidence; a human or authoritative provider confirmation is required for verified status. Never label a mock or unsupported dataset as real product-level verification.

## 20. Product, claims, and multimodal evaluation

Classification starts from product identity, brand, SKU/model, intended use, registration evidence, URL, affiliate URL, metadata, images, label, uploaded documents, and existing product records. Marketplace categories are hints only. Missing/ambiguous classification returns `CLASSIFICATION_REQUIRED`; unresolved evidence/applicability returns `UNVERIFIED`/`UNKNOWN` and cannot clear commercial publication. Product authorization and advertising authorization are separate evidence types.

Evaluate explicit and implied claims across script, dialogue, narration, storyboard, generated image/video, audio transcript, subtitles, OCR/on-screen text, packaging, before/after depiction, caption, hashtags, CTA, affiliate link, and destination platform. Findings identify scope (product, claim, shot/timestamp, artifact, channel, or campaign), reason code, sources/policy version, evidence state, permitted content, and repair action. Deterministic active rules always outrank semantic/model output. Keyword and model analysis can suggest candidate claims or rewrites but cannot establish legality or verification.

Safe rewrite, claim removal, alternative-shot generation, product replacement, and tie-in removal produce new versioned artifacts and re-run applicable checks. Preserve all original artifacts and story/character continuity. Never generate fabricated testimonials, consumer experiences, trials, measurements, endorsements, or outcomes. Limited Review is enabled only by an active reviewed rule that explicitly permits that exact product/category, jurisdiction, medium, and scope; it can never waive a legal advertising licence requirement.

## 21. User and administrator experience

Add a Thai-language Compliance Panel at product intake, Auto Review, Product Tie-in, Vertical Drama tie-in, and final publishing. It shows likely category and uncertainty, risk/decision by scope, evidence status, applicable restrictions, required documents, permitted/prohibited claim scope, platform state, source/version, and next actions. Offer upload/recheck, safe rewrite, claim removal, product replacement, remove commercial placement, continue story-only generation, and save unpublished draft when allowed. Show relevant limits before high-credit generation; do not block unrelated content.

Add an admin surface to manage product categories, pack/rule revisions, evidence, licenses, approved-claim scopes, restricted items, regression cases, source diffs, review, activation, rollback, and append-only audit history. Enforce existing authenticated admin roles and tenant/app boundaries. Admin may correct classification or attach evidence, but cannot bypass a confirmed legal/platform prohibition or forge verification.

UI uses the existing surface design system and server capabilities. No frontend-only policy decision is authoritative.

## 22. Final publishing and non-blocking guarantees

Immediately before any commercial dispatch validate the exact final content digest/version, product/tie-in/affiliate references, target platform, jurisdiction, disclosure, applicable policy versions, authorization evidence and advertisement licence scope/validity. Revalidate scheduled jobs at actual dispatch; changes to artifact, destination, policy, product, or license invalidate prior receipts. Receipts are short-lived, tenant/app scoped, action-bound, and unusable for another platform/content digest.

Enforce at every server path, including Legacy `socialPublishing`, `uploadPost`, Auto Review reel/photo routes, internal Python publishing endpoint, and the actual scheduled `social_publish_task` dispatch. A UI check or enqueue-time check is not sufficient. If the Core service fails or a receipt is missing/stale/mismatched, block only that commercial dispatch, preserve the draft and artifacts, surface a recoverable compliance status, and continue unrelated generation. Noncommercial actions are allowed only when server-side derivation establishes they are noncommercial; client hints cannot downgrade commerciality.

## 23. Data schema and migration requirements

Core control-plane schema is additive in the existing Modular Core control-plane database contract: immutable `compliance_policy_sources`, `compliance_policy_versions`, `compliance_policy_rules`, `compliance_regression_cases`, minimal `compliance_decision_receipts`, and append-only policy/audit events. Receipt identity includes tenant, app, action, artifact digest/version, platform, policy-version set, decision, verification, evidence references/digests (not document content), expiry, idempotency and canonical `workerJobId` correlation. Enforce uniqueness and scope constraints in the database.

Legacy app detail schema adds only owning-app classification/evidence/assessment references after reconciliation against SPEC-117/current product tables. Do not move product, affiliate, artifact, media, license documents, or detailed findings into Core. Use existing product/artifact/job tables and append-only audit records. Migration is additive, online-safe, reversible where possible, and must not delete or rewrite existing artifacts or products. Seed versions are data migration records with source provenance, not hard-coded runtime fallback. Failed migration leaves the prior runtime and data usable.

## 24. Regression and release plan

Test unit rules, tenant/app-scoped auth, Hono API, SDK request bounds/signatures, migration upgrade/replay/rollback semantics, policy seed provenance, legacy adapter outages, product intake and generation recovery, exact-artifact publishing, scheduled dispatch revalidation, stale/expired/mismatched license evidence, fake testimonial detection, Thai/English claims, platform disclosure, product replacement, artifact preservation, direct API bypass, admin authorization, and cross-tenant/app isolation. Include passing noncommercial/story-only controls while a tied product or unrelated artifact is blocked.

Rollout remains per-surface and additive: Core policy contract/store first; Legacy adapter and intake/script/storyboard/media checks next; final immediate and scheduled publish gate next; then UI/admin and additional Mini Apps. Shadow/advisory checks may inform safe rewrite, but commercial publishing cannot use an unverified fallback. Deployment is only to `modular-debian-dev` for Core and `legacy-debian-dev` only when its additive adapter is ready; never to `modular-cloudflare-prod`. Verify database, target mapping, service/port/domain, release source SHA, authenticated API, and a real draft/publish-workflow receipt before claiming each capability.

## 25. Implementation defaults and explicit limits

- First user surfaces are existing SmartAIHub product intake, Auto Review, Product Tie-in/Vertical Drama, and social publishing; Modular Mini Apps consume the shared SDK after the Core API contract is available.
- Initial evidence providers are manual/document workflows plus verified public/open datasets with exact product-level coverage. Unsupported external verification stays `UNVERIFIED`.
- Every initial requested pack is seeded. Only exact reviewed rules with cited current primary sources are marked verified/active; the rest remain inactive `UNVERIFIED` candidate packs.
- Monitoring polls only sources whose terms permit it and records fetch metadata/source diff. Lack of a machine-readable feed means an admin-reviewed manual update, not scraping a protected site.
- Data retention follows the owning app's current evidence/media policies and applicable legal holds; Core stores only minimal control-plane receipts and hashes.
- If a provider requires account/market approval or new credentials, its adapter remains unavailable while manual evidence and the rest of the workflow continue.

## 26. Completion criteria

Completion is reported per capability, never inferred from source code or mocks. Full PASS requires: active SPEC; applied and verified dev migration; usable immutable policy registry and at least one source-reviewed verified policy pack; functioning Legacy/Modular contract and adapter; real intake and generation checks; user-facing compliance UI; backend immediate and scheduled commercial publish gate; test suite passing; DEV deployment; authenticated runtime validation against exact content/policy/license scope; and no material regression. Unsupported APIs are documented as external dependencies and do not count as verified providers. Production deployment and traffic are explicitly outside this SPEC's DEV authorization.

## 27. Open implementation decisions

Use the safe defaults in Section 25 unless exact repository evidence requires a narrower scope. Remaining legal interpretation is not silently inferred: keep affected rules `UNVERIFIED`, block commercial publishing only for scoped content whose applicable requirement cannot be established, and keep unpublished/story-only work usable.
