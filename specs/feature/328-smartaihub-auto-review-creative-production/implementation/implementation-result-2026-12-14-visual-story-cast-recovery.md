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

## Scoped verification record

| Profile | Revision and scope | Time (Asia/Bangkok) | Resource evidence and outcome |
| --- | --- | --- | --- |
| `quick` | `4fe9b1c9741e6f47ae9f693a02d0de79e35d22df`; `typescript.transpileModule` on the changed planner plus `git diff --check` for the code commit | 2026-12-14 20:06:47 | Completed in under one second; syntax and patch checks passed. |
| `package` | `4fe9b1c9741e6f47ae9f693a02d0de79e35d22df`; `pnpm run release:web:linux -- --target legacy-debian-dev` | 2026-12-14 19:53:42–19:56:13 | Build preflight: host available 26,062,140 KiB; memory PSI avg10 0.38; user-slice effective memory 5,333,221,776 bytes. Build and deployment completed; web and worker health passed. |

The formatter reports the planner file as not fully formatted both at the parent revision and after this change; the existing file-wide formatting baseline was preserved. Automated tests and authenticated run verification remain pending.

## Current runtime confirmation

- A subsequent verified release is now serving generation `988`, source revision `d691e8410c49144d177db53a76e0516cfc7482e6`, release `smartspec-web-d691e8410c49144d177db53a76e0516cfc7482e6-3b578e415a88`, artifact digest `sha256:0ddc702e16fa1db22494c721a21f5aa98962fd70536ed628d2004e1a9e989d50`.
- That source descends from the story-cast fix commit `4fe9b1c9741e6f47ae9f693a02d0de79e35d22df`; both `smartspec-web.service` and `smartspec-node-worker.service` report revision `d691e8410c49144d177db53a76e0516cfc7482e6` and healthy status. The release deployed at 2026-12-14 13:08:39 UTC.
- `https://smartaihub.app/` and `/health` both returned HTTP 200 after that release. Current `main` is `9cc98a873711275a519070638e3ca5ccf000dad2`, a later evidence-document-only commit; no app code changed after the deployed runtime revision.
- The failed run still needs a fresh story-draft attempt from the workbench. Authenticated generation and playable-sample inspection remain pending.
