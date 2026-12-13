# Implementation Plan — Section 06

## Requirement ledger mapping

Implement and verify AC-15, AC-16, AC-17, AC-18 and AC-19 plus REQ-F43A30CE5367 and REQ-8E951DC6AB09. Existing AC-11–14 remain related acceptance work. The six/seven-format rendered-video matrix from Section 05 remains open until playable private artifacts are inspected.

## Audited current behavior

- `MarketplaceAutoReviewContentMode` already includes `visual_entertainment`; the story planner already accepts Page DNA, target audience, cast, drama context, flexible shot counts, optional `creativeMetadata` and optional dialogue text in some downstream paths.
- Creative metadata is currently a small string/array allowlist. The Story Arc prompt gives broad visual entertainment advice but lacks the newly requested surreal/absurd/fantasy/narrator-led examples and explicit open narrative metadata.
- Plan state is exposed from `stagedPipeline.planView`; generated Reel/Photo posts already record `creativeAttribution`, and Social Analytics projects source-bound format/hook attribution while reporting unavailable metrics.
- `marketplace_auto_review_runs.productId` is required and foreign-keyed to `marketplace_products` with cascade. Productless Auto Review requires a safe, broader run/service contract change; this implementation will not manufacture a product row.

## Work order

1. Add optional, forward-compatible free-form attraction fields to planner metadata and its parser/normalizer; keep old plans readable.
2. Expand story-planning and visual-prompt instructions with open examples of surreal comedy, absurdity, fantasy/sci-fi, recurring characters, narrator and visual-only storytelling; do not add fixed beat/cadence rules.
3. Propagate persisted planner attribution into existing Reel/Photo post metadata and analytics read models, preserving unknown metric coverage.
4. Add focused tests for planner metadata/prompt propagation, legacy compatibility and source-bound analytics attribution.
5. Run focused checks, integrate only owned paths, deploy the current development target and verify runtime health. Record real render samples only if a playable artifact is produced.

## Definition of Done for this section

The creative variety paths are code-integrated, focused tests pass, deployed Auto Review runtime is healthy, and the HandOff distinguishes verified code/runtime behavior from unverified rendered examples. Productless Auto Review and actual provider-produced sample videos remain explicitly open if not proven; neither may be represented as complete.
