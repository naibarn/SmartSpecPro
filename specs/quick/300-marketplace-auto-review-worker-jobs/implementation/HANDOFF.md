# Deep Implement — Live HandOff

Generated from `deep_implement_config.json`. Read this at any time;
on resume, reconcile recorded SHA values with Git/PR state.

- State generation: `128`
- Updated (UTC): `2026-11-28T04:35:40.900331+00:00`
- Sections source: `/mnt/SmartSpecDev/projects/SmartSpecPro/specs/quick/300-marketplace-auto-review-worker-jobs/sections`
- Target checkout: `/mnt/SmartSpecDev/projects/SmartSpecPro`
- Worktree: `/mnt/SmartSpecDev/projects/SmartSpecPro`
- Latest recorded merged Main SHA: `27af20e06dfc70d778e42203c42ddb38ee5dc474`
- Outcome: `NOT_ACCEPTED`
- Active section: `section-03-proof-and-deployment`
- Next action: Release 714 is DEPLOYED_VERIFIED on legacy-debian-dev (smartaihub.app). Speaker-binding gate regression passes 4/4; dedicated panel regression passes. Full StagedCheckpointReviewPanel suite now runs after isolating caption and Reels child components: 56 passed, 11 failed in unrelated legacy expectations for detection/approval labels and final-render loading. Keep those failures visible for a separate UI contract reconciliation. No live provider-backed speaker detection or prompt generation was triggered.

## Active task checkpoint — staged final video assembly

- Objective: allow the staged final render to submit and finalize when all approved shot videos are present, without requiring Audio Continuity QA. Native audio already embedded in each clip remains enabled in the Remotion video layers.
- Root cause: `audio_continuity_qa_missing` was a hard preflight and Library-finalization gate even when the run had five approved video artifacts and no separate audio evidence.
- Isolation reason: the primary checkout has concurrent dirty edits to the same service file and an active `git add -p` process against it, so editing/staging there could overwrite or capture another session's work.
- Owner/worktree: current Codex session; registered TASK_WORKTREE `/mnt/SmartSpecDev/task-worktrees/marketplace-audio-continuity-20261130` (`workspace:3f79d178-bf42-4a81-85c2-7eab13958e5e`).
- Base SHA: `8cbb83ad64572b576b946df309c9bbf87af2edc2`.
- Integration target: `origin/main`; implementation commit `327d0e5a2878aef29bb5620187dc399f6de3c34e` is integrated and reachable.
- Deployment: `legacy-debian-dev` release `smartspec-web-327d0e5a2878aef29bb5620187dc399f6de3c34e-b49c3925e8e6`, generation 754; runtime revision matches the source SHA, `smartspec-web.service` health is 200, and `https://smartaihub.app/` returned 200.
- Cleanup: retire this registered worktree through `workspace_authority.py` after recording deployment evidence; preserve it if cleanup is blocked.
- Fast-gate evidence so far: `git diff --check` and Node TypeScript syntax check passed. Tests were not run per repository instructions. ESLint/Prettier could not run because this checkout has no ESLint configuration or installed Prettier executable.
- Current source checkpoint: deployed and verified from `origin/main` SHA `327d0e5a2878aef29bb5620187dc399f6de3c34e`.

## Sections

| Section | Stage | Owner/session | Worktree | Local checkpoint | Merged Main | Next action |
| --- | --- | --- | --- | --- | --- | --- |
| section-01-canonical-worker-contract | checkpointed | — | — | 29bf37f576 | 895867ffd0b692f12198afc3fa3d8cfdc4be3a46 | Worker job contract, executor, and Node allowlist remain integrated. Queue cutover and recovery proof for the live Marketplace Auto Review run are recorded in sections 02 and 03. |
| section-02-auto-review-queue-cutover | checkpointed | — | — | 92f7bcd95486e7d36d8f3f27067237389e10b676 | 895867ffd0b692f12198afc3fa3d8cfdc4be3a46 | Queue cutover deployed in release smartspec-web-895867ffd0b692f12198afc3fa3d8cfdc4be3a46-1c303d8d92a8 (generation 446). Existing run mar_670133124534765cf0d36d3637b6ee89 has valid staged metadata and planReview.awaiting; no advance_run job was added after deployment. User can approve the story plan to continue; QC failure is optional and does not block it. |
| section-03-proof-and-deployment | checkpointed | staged-speaker-binding-gate | /mnt/SmartSpecDev/projects/SmartSpecPro | d244f4c3a116b3bf2978c9bb00f863e25cba0769 | 27af20e06dfc70d778e42203c42ddb38ee5dc474 | Release 714 is DEPLOYED_VERIFIED on legacy-debian-dev (smartaihub.app). Speaker-binding gate regression passes 4/4; dedicated panel regression passes. Full StagedCheckpointReviewPanel suite now runs after isolating caption and Reels child components: 56 passed, 11 failed in unrelated legacy expectations for detection/approval labels and final-render loading. Keep those failures visible for a separate UI contract reconciliation. No live provider-backed speaker detection or prompt generation was triggered. |

## Open gaps / blockers (not automatic merge blockers)

- Provider-backed QC/media generation and full authenticated browser UAT remain outstanding; the focused worker and UI tests passed.
- Focused suite baseline failures outside this patch: MarketplaceCaptureProductDetail.autoReviewPolling.test.ts places generated AI insights after product details; StagedCheckpointReviewSurface.test.tsx prompt-only/modal submission cases (3 tests). New navigation regression and staged picker/panel tests pass.
- Live provider-backed video output for the shot 2 dialogue turn lock remains unverified; focused prompt tests and deploy health do not prove generated lip movement.
- Authenticated browser UAT remains NOT_RUN. Real canonical-queue video-prompt generation is verified 3/3 rounds on generation574; video rendering, generated lip movement, and full QC/media UAT remain outside this prompt-only proof.
- Shot 2 provider rejection and generated-video success have not been re-verified after the prompt-authoring fix; the existing approved prompt must be regenerated on the updated release.
- Existing affected runs mar_6dc357649f7121a97ab6e1f27bf0aae0 and mar_d865bac6f4e1e518d648e479e61b744b retain zero image prompts and legacy generic correction markers; after deployment, regenerate only their missing per-shot prompts.
- Post-deployment provider verification is pending: generate a fresh job for run mar_71ac0520464e4d1b607b34404964851b and confirm success; the pre-deployment failed job 2c1d8b1d-0035-4b75-b26a-ab48594b2853 remains terminal.
- Fresh provider-backed story-plan generation after release 603 is still pending; the terminal failed job 9a7b5c7c-5b82-4d2c-8917-da9a4d787c9c was not replayed.
- Authenticated browser visual confirmation of the width-based video preview and collapsed product Description panel remains pending.
- Marketplace speaker overlay browser proof covers the affected job's five approved frames and deployed detector assets. Authenticated UI UAT as the owner of that job was not run.
- Shot 2 serum video's exact prompt is saved and approved. Video rendering and external provider acceptance after release 612 were not exercised.
- Job 54f7d3b3-d1a1-48d1-afe6-715a11858284 is terminal; its run remains at image_generation with staged_state_drift and needs an explicit user retry. No provider-backed retry was triggered.
- Provider-backed retry of run mar_93276922dc460d6ccf2452ef1d95d19a remains pending explicit user action; no paid generation was triggered.
- Job 15893f34-cac1-4ac4-baae-25b2c95f6c84 for run mar_a3b5df48f9b0f962a1b0b94fd3805d40 remains terminal after the early lease-release race. Fix is integrated and deployed; a fresh user-started attempt is required to verify runtime stability. No replay or media generation was triggered by the fix.
- Provider-backed retry for run mar_db6cb761ab854aecc3189333dcc083c8 / failed worker job e768624d-d6dd-4156-93e4-7a6bedc02dfe is not yet verified; a user-initiated retry is required to incur any possible generation credits.
- A fresh provider-backed speaker detection and video-prompt attempt has not been run; existing failed jobs remain terminal and were not replayed.
- After isolating separately tested Caption and Reels child components, StagedCheckpointReviewPanel suite has 56 passed and 11 failed on existing detection/approval-label and final-render-loading expectations; reconcile those UI contracts in a separate focused pass.

## Resume

1. Read this file and `deep_implement_config.json`.
2. Check current Git HEAD, actual commits, worktree ownership and PR merge status.
3. Recover any committed-but-unrecorded or merged-but-unrecorded work before replaying.
4. Continue the next incomplete step; do not reset dirty files or re-open merged PRs.

## Active task checkpoint — image generation and Reel submission (2026-12-08)

- Objective: let generated social images reach the user for review without prompt/metadata/brand-review guards blocking them; fix Marketplace Reel submission when image layers include `objectPosition`.
- Root causes: image generation added extra vision, prompt-text, model metadata, and automatic visual-review gates; Reel payloads emitted `objectPosition` while the Remotion worker schema and runtime capability contract did not support it.
- Implementation: reuse schema-valid prompts, pass image generation requests through to the selected enabled model, and make automated brand/transparency checks advisory. Add the object-position Remotion contract to payload validation and runtime capability negotiation so only compatible workers claim those jobs.
- Integration: commit `c797f01875454e2d189a38cd8099f1eab3a5bc37` is pushed to `origin/main`; fetched `main` and `origin/main` both resolve to this SHA.
- Verification: focused Vitest batch 7 files / 98 tests passed; worker runtime contract Node tests 3/3 passed; Rust object-position capability test 1/1 passed; staged diff check passed. Vitest emitted existing CSS parser/navigation environment warnings. No provider-backed image or Reel job was triggered.
- Deployment: not deployed. A development release is still required before the running site and installed worker runtime use this source SHA.

## Active UI checkpoint — social image sections (2026-12-09)

- Objective: make the collapsed image-generation sections easier to scan and distinguish.
- Implementation: add a visible token-based border to each section and use separate image, clapperboard, and captions icons before the headings.
- Integration: commit `ff1c217fdec35c87df45116413319c2067b8b066` is pushed to `origin/main`; fetched `main` and `origin/main` match this SHA.
- Verification: `StagedSocialCaptionComposer.test.tsx` passes 11/11 tests; `git diff --check` passes.
- Deployment: not deployed. The Dec 9 release-status check showed `smartaihub.app` on release generation 888 / source `de6e1e9215afd8f798e897eef400f20e7ee6d831` (HTTP 200); this UI update needs a later `legacy-debian-dev` release to appear live.

## Recovery checkpoint — unattributed dialogue stopped video prompts (2026-12-09)

- Affected run: `mar_733b821c6a5adef15be425e12f42375d`. All four shots had approved images and speaker bindings, but the approved Thai dialogue had no speaker labels / `dialogueTurns`; two supporting adults prevented the old lead-only inference, so prompt validation rejected every shot before the LLM call. Repeating the same failed payload could not recover it.
- Fix: infer the only adult in a shot regardless of lead/support role. For wholly unattributed dialogue with multiple visible adults, retain the exact dialogue as an off-camera adult voiceover and keep visible characters silent. A fresh deterministic worker retry is queued once for this exact failure/image; explicitly unknown named speakers remain a real error.
- Integration: fix commit `f365c191b9a9fe9a94528d58f8ccb9746b05de99` is an ancestor of current `origin/main` `df5514f0818b34192ecc59ee1613142e1fec8a55`.
- Verification: focused recovery and dialogue fallback suites passed (21/21 tests). On the live development DB, recovery completed, video prompts are ready for all 4/4 shots, and the run is now at `storyboard_review`; that is the expected user review checkpoint.
- Deployment: `legacy-debian-dev` release for `f365c191...` reported `DEPLOYED_VERIFIED`; later current runtime `df5514f...` includes that fix. `smartspec-web.service` and `smartspec-node-worker.service` are active and the site health endpoints returned HTTP 200.

## Recovery checkpoint — Auto image prompt stage stalls (2026-12-19)

- Affected run: `mar_ff22405cd152a07f5f61c5a58bdaebe1`. Read-only DB evidence showed the auto continuation paused at `image_prompts` after a failed bulk prompt worker, although the image prompt checkpoints were subsequently complete. The worker stopped at `shot:3`; the underlying provider failure category was not retained, so it is not attributed more narrowly.
- Fix: queue image prompts as per-shot durable worker jobs, retry transient prompt-only work up to three attempts plus two bounded recovery attempts, and resume stale paused continuations when checkpoints are complete. Already-saved shot prompts are preserved. Human `awaiting`/`rejected` review checkpoints still stop automation; media dispatch remains single-attempt.
- Verification: `marketplaceAutoReviewAutomation.recovery.test.ts` 23/23 and `marketplaceAutoReviewWorkerJob.test.ts` 13/13 passed; staged diff check passed. No local full typecheck was run.
- Integration: `5d931b47e9a6e3389bd0b7ed41a1fabed415eaa3` is the fetched `main` and `origin/main` SHA.
- Deployment: `legacy-debian-dev`, release generation 1071, `DEPLOYED_VERIFIED`; web and Node worker both report source SHA `5d931b47e9a6e3389bd0b7ed41a1fabed415eaa3`. Public `/healthz` returned HTTP 200 and `/release-manifest.json` matched `legacy-debian-dev`. Cloudflare staging was skipped.
- Remaining proof: this session did not manually replay a provider-backed run, so a fresh image-generation to video-prompt completion remains unverified against live providers and credit use.

### 2026-12-26 · Shot prompt recovery in Worker Jobs

- Read-only incident review confirmed a Shot 3 story edit during prompt generation. The shot moved from revision 6 to 7 and the old image was invalidated. The revised story requires approval. No historical job or customer data was changed.
- Integrated `78615a8f5` for revalidated save retries, Thai failure details and a user-confirmed replacement for recoverable single-shot prompt jobs. A lost write gets up to three save attempts without repeating generation. Changed inputs still stop the stale result. The original job remains available for audit.
- The initial Debian packaging check rejected an out-of-package B-roll import. Integrated `d6060ed9c` for the declared workspace export and verified the replacement release. The primary checkout retained unrelated edits. Targeted source discovery used rg and read-only queries.
- Quick profile on 2026-12-26, 11:11–11:16 ICT, base `b93e92cfa` through `d6060ed9c`, 22 GiB host memory available before integration. Ran `pnpm exec vitest run --maxWorkers=1` in apps/web for the queue page, monitor, router, staged concurrency, terminal dispatch and worker contract (106 passed), selected continuation recovery cases (6 passed), composition sync and B-roll (5 passed). Chromium with isolated fixtures passed four cases. Authenticated UAT stopped at UAT_DEVELOPMENT_ENVIRONMENT_REQUIRED. The configured UAT database did not meet the isolated test profile.
- Verified legacy-debian-dev generation 1209 at `d6060ed9cb0584276940f617b2f72a0476fad261` on smartaihub.app at 11:20 ICT. Web and Node worker process directories matched, public health returned 200, and the public manifest and queue asset matched the release. The packaged list and detail projections agreed on the affected job. No paid retry was submitted. Live provider proof requires the revised story and image to be reviewed first.
