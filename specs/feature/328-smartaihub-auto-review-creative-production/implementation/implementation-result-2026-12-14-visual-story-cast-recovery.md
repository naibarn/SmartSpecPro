# Visual Entertainment story draft cast recovery — 2026-12-14

## Failure evidence

- Run: `mar_4eee8e827e82a500ec81985ebc6b3b68`
- Worker job: `cc179141-bc3c-42eb-9c8d-ea8f6b38ff6e`
- The worker failed during `staged_story_redraft` with `STAGED_SUPPORTING_BEAT_CAST_INVALID:shot-1:cast-2`.
- The saved roster identified `cast-2` as a guest/lead. The planner's `supportingBeats` contract is reserved for non-lead supporting characters, so one misclassified beat stopped the whole story draft.

## Change

- Story-plan normalization now removes a supporting beat only when its cast ID is known and belongs to a lead. The character remains in `castInShot`; unknown cast IDs still reach the existing roster validation and fail closed.
- The planner logs the affected cast IDs for diagnosis. The change is in `apps/web/server/services/marketplaceAutoReviewStoryArcPlanner.ts`.
- Integrated code revision: `4fe9b1c9741e6f47ae9f693a02d0de79e35d22df`.

## Verification and deployment

- TypeScript `transpileModule` syntax check passed for the changed planner; `git diff --check` passed.
- Automated tests and authenticated story generation were not run. The existing failed run has not been retried, so story-quality acceptance remains pending.
- `pnpm run release:web:linux -- --target legacy-debian-dev` built and deployed the integrated revision as generation `987`, release `smartspec-web-4fe9b1c9741e6f47ae9f693a02d0de79e35d22df-314ee6b64046`, artifact digest `sha256:84ef60b32f48bbb979329f3e7c4b0f844418f425b737b3258ab8614cb41cae06`.
- Deployment receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-4fe9b1c9741e6f47ae9f693a02d0de79e35d22df-314ee6b64046-987.json`.
- Runtime reports `DEPLOYED_VERIFIED`; web and Node worker serve revision `4fe9b1c9741e6f47ae9f693a02d0de79e35d22df`. Public `/` and `/health` returned HTTP 200.

## Next action

Resume the existing failed run from the Visual Entertainment workbench and verify it produces a story draft and proceeds to storyboard. Keep SPEC acceptance `PARTIAL` until an authenticated story and playable creative sample are inspected.
