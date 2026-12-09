# Implementation Plan

## Objective

Add the `tips_knowledge_commerce` content mode to the existing Marketplace Auto Review staged pipeline. The video should teach a useful tip or piece of knowledge first, then use the selected product naturally where it helps. The user chooses one generated topic before the existing storyboard and media pipeline proceeds.

## Existing-code fit

The product detail page already sends creative choices through `referenceAnchors`. The staged service loads concept history and asks the Story Arc planner for concepts; the existing picker applies one selected concept and the pipeline creates its storyboard. Reuse these boundaries. `product_inspired` is deliberately standalone and can omit the product, so it is not a substitute for this commerce mode.

## Changes

1. Add the content mode and optional sub-tone (`auto`, `life_hacks`, `tutorial`, `knowledge`, `problem_solving`, `mistakes`, `professional`, `smart_living`, `time_saving`, `money_saving`, `creative`, `diy`, `maintenance`, `before_after`, `experiment`, `secret`), topic count (1/3/5/10), and CTA (`no_sales_cta`, `soft_product_recommendation`, `follow_for_more_tips`, `auto`) to shared types/normalizers and existing creation controls. Defaults for this mode are auto, 3, and no sales CTA.
2. Persist those choices in run `referenceAnchors`, parse them in staged metadata, and pass them to the current planner for both concept selection and storyboard continuation. Pass existing Page DNA/audience values only when present.
3. Add a Tips-specific planner direction: find useful questions/problems/knowledge from supplied product category and facts; make the subject useful without requiring a purchase; integrate the selected product as a relevant example, tool, or demonstration when it fits the topic without forcing a brand/price/sales pitch; tailor to cast, existing page context, language and duration; vary concepts using existing history; honor CTA choice; keep narrative pacing flexible. Prompt for a simple related tip if strategy selection is weak and continue the current pipeline.
4. Make options count dynamic for this mode, and update existing picker copy to reflect the number of concepts and Tips & Knowledge tone. The user still selects one concept; all video/media/publishing and affiliate mapping stay on the existing path.
5. Add focused regression coverage for the mode/settings, dynamic concept count, prompt directives and legacy-mode behavior. No DB migration, new blocking check, or new pipeline.

## Acceptance

- User can select Tips & Knowledge Commerce and its optional settings in Auto Review.
- The configured number of relevant knowledge/tip ideas is generated and shown in the existing picker; selecting one starts the existing storyboard pipeline.
- Script and caption lead with useful knowledge; product integration and CTA follow selected strategy and supplied facts.
- Selected product identity/Product ID and existing affiliate URL mapping remain available downstream.
- Existing review and product-inspired behavior remains unchanged; no new quality/approval/validation gate is introduced.

## Slice contract

- Owned paths: shared Auto Review content-mode contract; Marketplace Auto Review controls/product-detail run metadata; staged pipeline context; Story Arc planner; concept picker/checkpoint panel; new focused tests; this plan package.
- Prerequisites: none beyond canonical baseline `55e91ee870aed75bce5a1d9abb847402aed7c460` and existing dependencies.
- Checks: focused Vitest cases for touched shared/UI/server modules; scoped fast gate; no repository-wide `npm run typecheck`.
- Merge readiness: additive feature; preserve dirty unrelated work and stage only proven task-owned changes.
- Exposure/fallback: opt-in mode; existing modes remain default/unchanged. Prompt fallback selects a simple product-category tip; no content scoring gate.
- Rollback: revert the integrated feature commit; no migration or stored data format break (unknown optional fields are ignored by older code).

## Risks

- The shared checkout has extensive dirty work, including overlapping Auto Review files. Inspect each baseline diff and stage only this feature's additions.
- The current Auto Review editor does not supply Page DNA/audience. Treat that context as optional and avoid inventing a new source.
- The planner has an existing 3-option schema and concept duplication handling. Scope dynamic option count to the new mode and do not add a new review gate.

## UI/UX Contract

- User/job: Auto Review user choosing the strategy for one product video.
- Surface/component: existing `MarketplaceAutoReviewEmotionalDirectionControls` and `StagedStoryConceptPicker`; no new route or app.
- State: legacy modes retain current controls; Tips mode exposes sub-tone, idea count, CTA; loading/selection uses current picker; absent audience context has no effect.
- Responsive: retain existing stacked `VStack` and responsive concept `Grid`; 1/3/5/10 options wrap without horizontal overflow.
- Accessibility: existing `Selector` labels and radio group semantics; add explicit Thai labels for every new selector.
- Copy: Thai-first; concise descriptions explain teaching-first/product-as-helper and user choice. Existing loading/failure copy remains.
- Design: reuse existing Astryx Selector/VStack/Collapsible and project tokens; do not introduce raw layout elements or new styling system.
- Browser evidence: after deploy, open an Auto Review create page, select Tips mode, verify options/defaults and concept card count/selection if authenticated browser access is available.
