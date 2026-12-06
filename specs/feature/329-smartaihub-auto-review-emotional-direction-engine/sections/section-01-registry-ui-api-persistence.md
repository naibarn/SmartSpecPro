# Section 01 — Registry, controls, API and persistence

- requirement_ids: AC-329-01, AC-329-02, AC-329-06, AC-329-09
- objective: add stable emotional direction registry, separate optional content-mode control, and optional config flow.
- owned_paths: `apps/web/shared/marketplaceAutoReview/emotionalDirection.ts`, its tests, `apps/web/client/src/components/marketplaceCapture/MarketplaceAutoReviewEmotionalDirectionControls.tsx`, UI tests, minimal hunks in `MarketplaceCaptureProductDetail.tsx`, `runtimeApiSchemas.ts`, marketplace auto review contracts/service.
- prerequisites: repository audit and baseline captured.
- completion_predicate: existing and new values round-trip as optional metadata; product-inspired content intent stays distinct from emotion, malformed optional data is ignored; no schema migration or generation gating.
- verification: focused shared/API/UI tests and inspect payload/resolver.
- evidence: test output and source references.
- fallback: omit config and preserve `reviewTone` path.
- blocker_challenge: inspect strict schema ownership and use permissive optional unknown at extension boundary.
