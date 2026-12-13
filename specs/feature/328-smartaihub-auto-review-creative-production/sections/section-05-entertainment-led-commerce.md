# Section 05 — Entertainment-led Commerce and final-video automation

## Goal

Extend Auto Review with story-led Product Review and Tips & Knowledge plus a `Visual Entertainment & Cinematic Shorts` mode. Let story opportunities, audience interest, knowledge, cinematic visual events, and established Drama Universe context lead production. An opted-in Auto Review run must reach one playable private full-video draft without intermediate creative approvals.

## Scope

- Audit the existing Content Planner, Review Tone, Story Arc Planner, image/video prompt generation, staged automation, media tasks, final assembly, render and private draft finalization.
- Reuse product facts/references, cast manifest, Vertical Drama character/series data, locations/scenes, Page DNA, content history, worker jobs, voice, subtitles, composition, affiliate metadata and private artifact storage.
- Let the planner create and name new narrative approaches. Treat Romance, Comedy, Knowledge Drama, Lifestyle, Emotional Story, Character Debate and Problem-solving as examples, not a closed enum or required UI menu.
- Keep Traditional Product Review available as a baseline. Select product integration/exposure based on the story; do not force product presence, selling language, price, promotion, purchase CTA, presenter, equal speaker turns, or cast presence in each shot.
- In Visual Entertainment, let the planner choose among visual surprise, fashion, emotional character film, transformation, romantic micro-drama, music-driven visual, cinematic product film, and new forms it devises. Visual event ideas include action, reveals, reactions, transformations, perspective/lighting/color changes, illusions, transitions, object movement, slow motion, visual comedy, fantasy, and emotional payoff; these are optional ideas rather than a required checklist or fixed beat cadence.
- Carry optional audio mode, music direction and sound design through shot prompts and the existing audio/render pipeline. Use only supplied or rights-cleared music; preserve long, quiet or dialogue-free shots when they fit the story.
- For `drama_universe`, carry existing character identity, relationship/personality, voice, costume, location, scene, lighting and cinematic direction through the current prompt/artifact flow whenever supplied. Missing optional context must not stop planning.
- In explicit auto mode, auto-advance story choice, generated-image/video-result checkpoints, audio/final assembly and render submission using existing user/run intent and approved credit reservation. Keep creative assessment advisory and surface its results with the final private video.
- Preserve manual staged review when auto mode is not enabled. Preserve auth/tenant, provider entitlement, safety, minor speech safety, product truth, source asset/hash/revision, credit/idempotency, artifact/playability and actual platform constraints. Do not publish to social automatically.
- When optional creative QA, structured LLM format or speaker-map analysis is unavailable, preserve the approved shot contract and emit a complete deterministic prompt/fallback where the existing inputs allow it; do not block solely on a preferred creative format or score.

## Acceptance

1. Same product, cast, Drama Universe and reference assets produce the six existing examples—Traditional Product Review baseline, Romantic Commerce, Comedy Commerce, Drama Tips & Knowledge, Lifestyle Commerce and Emotional Story—and one visibly distinct Visual Entertainment & Cinematic Shorts example.
2. Inspect the rendered artifacts for entertainment value, useful/clear knowledge where intended, natural dialogue, character/series/location/wardrobe/voice continuity, product factuality, natural product integration and Basket/Affiliate linkage.
3. Confirm auto runs reach a private playable final video with no intermediate creative approvals; manual staged runs retain their existing review path.
4. Confirm malformed/unavailable creative QA or optional prompt enrichment is advisory/fallback, while real permission, credit, safety, source-integrity and invalid-file failures remain accurately reported.
5. Persist prompt/plan revisions, run IDs, artifact references and advisory outcome for learning. Do not use an advisory score as a pipeline/release gate.

## Focused proof

Run planner tests for product-review baseline versus story-led direction, topic-first knowledge, optional/variable speakers and character presence, plus auto-continuation tests for checkpoint advancement and full render submission. Run the focused staged-pipeline and final-render tests. Then use the authorized legacy development runtime to produce and inspect the six videos when the configured providers, selected assets and available credits permit; record each artifact/status honestly. Do not run repository-wide `npm run typecheck` locally.

## Completion evidence

Record the profile, source revision, test commands and outcomes in the canonical SPEC-328 HandOff. For the six video matrix, record run IDs and private artifact references only when the render actually exists and probes playable. Any unavailable account/provider/assets/credits is `NOT TESTED` with its concrete reason, not a PASS.
