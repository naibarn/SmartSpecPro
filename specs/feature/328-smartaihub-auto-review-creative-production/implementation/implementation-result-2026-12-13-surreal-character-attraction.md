# Surreal Comedy & Character-driven Attraction — implementation evidence

## Implemented

- Added open-ended creative format, narrative pattern, hook, comedy, narration, plot, visual event, character, duration, Page DNA snapshot, and experiment metadata to the staged story planner. User-facing examples remain guidance; the planner does not require a fixed event count, plot twist, format choice, or dialogue cadence.
- Added prompt guidance for Surreal Comedy, Absurd Storytelling, Sci-fi/Fantasy, Culture Clash, recurring characters, narrator-led and visual-only stories. Visual-only plans omit spoken dialogue and lip-sync direction. Creative metadata is also sent to image and video prompt builders.
- Preserved the existing staged Auto Review pipeline and product truth behavior; persisted creative facts are projected to existing Reel/Photo post metadata and social analytics. Missing performance metrics remain unavailable rather than being recorded as zero.
- Updated the pre-storyboard concept picker copy so visual-only/narrated drafts are identified as story modes, not always spoken dialogue.

## Verification

- Focused Auto Review planner/prompt, staged pipeline, attribution/analytics, and concept picker tests: 8 files, 58 passed; one adjacent prompt-runner assertion failed as described below.
- `git diff --check`: passed.
- An additional adjacent test in the shared dirty worktree failed: `marketplaceAutoReviewVideoPromptSkillRunner.test.ts` expects `viewer-left`/`viewer-right` in a prompt although its current prompt builder returns person IDs and normalized regions. That test and prompt runner are outside this change; no files were altered to address it.
- No repository-wide typecheck was run, in accordance with the project resource policy.

## Acceptance gaps

- Pure productless Auto Review creation remains unsupported: `marketplace_auto_review_runs.productId` is non-null with a cascading marketplace-product FK, and the legacy Auto Review service assumes product truth throughout initialization and rendering. Do not create a dummy SKU. This requires a separately scoped nullable-product/service integration and migration.
- No real provider-generated private video was created or inspected for this amendment. Surreal Comedy, narrator-led Fantasy/Sci-fi, natural-product Absurd Comedy, and productless Attraction render evidence remain `NOT TESTED`; prompt and unit tests are not rendered-video acceptance evidence.
## DEV runtime

- Deployed to `legacy-debian-dev` at `https://smartaihub.app`, release generation `943`; source revision `b6f25dad7640d20ccbafa5cbc8ef9c2183f10038`.
- Release ID: `smartspec-web-b6f25dad7640d20ccbafa5cbc8ef9c2183f10038-86c68e881e14`.
- Artifact digest: `sha256:52817682a76a2b60d73a8a53d3aee4b9a7193e80867e512568c1e219e797c8a7`.
- Receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-b6f25dad7640d20ccbafa5cbc8ef9c2183f10038-86c68e881e14-943.json`.
- `release:status` confirmed the target matches, both `smartspec-web.service` and `smartspec-node-worker.service` report the expected revision, and runtime health is `HEALTHY`.
- Public smoke checks returned HTTP 200 for `/`, `/health`, `/api/health` and `/api/marketplace-captures/health`. The deployed `StagedCheckpointReviewSurface-T9q7dqMy.js` asset returned HTTP 200 and contains the new narration/visual-story draft copy.
