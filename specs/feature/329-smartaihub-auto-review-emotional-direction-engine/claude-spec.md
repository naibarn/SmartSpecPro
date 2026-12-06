# Implementation Specification — SPEC-329

## Objective
Add optional, local, best-effort emotional direction and product-inspired content modes to the existing SmartAIHub Marketplace Auto Review flow. Existing projects, legacy tones, product-review prompts, stage order, job status, provider contracts, retry behavior and compliance behavior remain usable when metadata is absent or invalid. Product-inspired mode uses the item/category as a creative seed for non-sales stories or useful topics; the product can appear in selected scenes or not appear at all.

## Audited architecture
- Setup and controls: `apps/web/client/src/pages/MarketplaceCaptureProductDetail.tsx`; the setup route wraps this product page.
- Start API: `apps/web/shared/hyperframes/runtimeApiSchemas.ts` and `apps/web/server/routers/marketplaceCapture.ts`.
- Reference anchor resolution and run persistence: `apps/web/server/services/marketplaceAutoReviewService.ts`; anchors already persist in the run `metadataJson` JSONB.
- Staged script/story plan: `apps/web/server/services/marketplaceAutoReviewStagedPipelineService.ts` and `marketplaceAutoReviewStoryArcPlanner.ts`.
- Image/video prompts: `buildStagedImagePrompt` and `buildStagedVideoPrompt` in the story arc planner. Voice generation currently consumes authored dialogue through the existing TTS service and exposes no expressive capability contract.

## Design decisions
1. Add a shared registry and safe normalizer with stable IDs; keep legacy `reviewTone` values intact and keep content mode as a distinct optional field.
2. Pass optional config under `referenceAnchors.emotionalDirection`, persist in existing JSON metadata, and include it in change-impact snapshots. No migration.
3. Resolve direction locally and deterministically from manual intent, legacy tone, story structure, product context and actual shot IDs. Never add a model call or stage.
4. Add compact hints only to the existing story/image/video prompts. Product-inspired mode replaces product-review/sales narrative wording while respecting the authored product visibility of each shot. Keep provider request schemas and TTS parameters unchanged.
5. Keep all new fields optional and tolerant of malformed input. Any EDE exception returns the exact existing prompt/config path. No direction-driven retry, validation, approval or job state.
6. Use existing Astryx Selector/Collapsible/Slider controls in the current form; generation remains available with Auto or incomplete advanced settings.

## Definition of Done
- New and legacy choices, including the distinct optional content mode, persist and load through current run metadata/API.
- Product-inspired stories can remain useful, cultural, lifestyle, humorous, documentary, hypothetical, or micro-drama content without requiring product appearance or product sales language.
- Scene hints reference only existing shot IDs and do not reorder or create shots.
- Script/image/video enrichment is bounded and best-effort; audio provider payload stays unchanged.
- Unit, API/UI, staged prompt, fallback/fault, and relevant regression checks provide evidence.
- No new blocking guards are introduced.
- Development release, if configured controller and credentials are available, targets only `legacy-debian-dev` (`smartaihub.app`, Debian service, port 3000).

## Shared requirement ledger
Canonical unsatisfied requirements live in `handoff/requirement-ledger.json`; implementation sections map to AC-329-01..09 and related normative clauses. Do not mark requirements complete until source and verification evidence are recorded through the Spec HandOff writer.
