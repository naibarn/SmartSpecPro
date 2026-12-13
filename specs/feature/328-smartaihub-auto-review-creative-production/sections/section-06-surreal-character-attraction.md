# Section 06 — Surreal Comedy and Character-driven Attraction

## Requirement mapping

- New requirements: AC-15, AC-16, AC-17, AC-18, AC-19, REQ-F43A30CE5367, REQ-8E951DC6AB09.
- Related existing requirements: AC-11, AC-12, AC-13, AC-14.
- Existing Section 05 remains in progress for prior acceptance evidence; this section does not mark its rendered-video matrix complete.

## Objective

Extend the existing Auto Review story planner, prompt path and published-post attribution so the LLM can author surreal, absurd, fantasy, sci-fi, narrator-led, dialogue-free and recurring-character stories in open-ended formats. Preserve the same staged generation/render pipeline and keep creative metadata advisory.

## Ownership scope

- `apps/web/server/services/marketplaceAutoReviewStoryArcPlanner.ts`
- `apps/web/server/services/marketplaceAutoReviewReelsService.ts`
- `apps/web/server/services/marketplaceAutoReviewPhotoPostService.ts`
- `apps/web/server/services/socialAnalyticsService.ts`
- New focused planner and attribution tests under their existing service test directories.
- Productless Auto Review may touch the existing run schema, service, API, UI and migration paths when required. Preserve unrelated hunks in those files and keep the marketplace product foreign key for linked runs.

## Deliverables

1. Keep creative format and narrative metadata free-form, optional, bounded for storage, backward-compatible and persisted with the story plan.
2. Give the planner surreal/absurd comedy, fantasy/sci-fi, character contrast, narrative surprise and narrator/visual-only approaches as open examples; never require a specific beat count, plot twist, format selection or dialogue cadence.
3. Pass selected narration, narrative dynamics and visual-event direction into image/video prompts. Keep voice and lip-sync optional when the selected story is visual-only.
4. Carry actual plan metadata into existing Auto Review social-post attribution and analytics so Page DNA/experiment analysis can use published evidence without inventing metrics.
5. Verify the existing supported product and cast flow remains compatible. Preserve true auth, entitlement, credit, safety, source-integrity, provider and playable-file errors.

## Completion predicate

- Planner accepts and preserves unknown creative-format labels and open metadata; tests cover surreal/absurd, narrator-led and visual-only directions, plus legacy plans without metadata.
- Image/video prompt builders receive the new metadata without imposing fixed narrative structure or cadence.
- Published Reel/Photo metadata and social analytics expose only values persisted by the run; missing metrics remain unavailable rather than zero.
- No Auto Review stage is newly blocked by creative format, missing optional metadata or a creative score.
- Runs may be linked to a real Marketplace Product ID or created without a product. Productless runs store SQL `NULL` to preserve the catalog foreign key and expose the stable user-facing identifier `N/A` in Auto Review APIs and UI. Do not create a fake catalog product or SKU.
- The Auto Review Jobs page provides creation entry points for a selected real product and for `N/A`; productless runs reuse the existing plan, concept-draft, staged storyboard and video pipeline.
- Product-reference and affiliate-publish behavior is not required for a productless run; unrelated entitlement, credit, provider and data-integrity failures remain intact.

## Verification

Run the new focused tests and adjacent story planner, video-prompt and social attribution suites; run `git diff --check`. Use the existing authorized `legacy-debian-dev` runtime for deployment after integration. Attempt the three real rendered examples only with configured providers/assets/credits and record actual run/artifact evidence; a prompt or test fixture is not a rendered-video acceptance result.

## Fallback and open gap

Use a real product for the comedy-with-natural-product example. Verify `N/A` can create and resume an entertainment-first Auto Review run without a catalog row, product image, or product-only reference, while its API and UI display `N/A`. Continue to record provider-rendered acceptance separately from code and UI verification.
