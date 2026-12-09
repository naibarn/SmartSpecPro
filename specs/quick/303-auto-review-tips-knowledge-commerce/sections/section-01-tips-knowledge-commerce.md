# Section 01 — Tips & Knowledge Commerce

## Ownership and target paths

Implement the complete additive flow in the shared Auto Review contracts, existing creation controls/product-detail `referenceAnchors`, staged metadata reader, Story Arc planner, concept picker/checkpoint labels, and focused tests. Preserve all pre-existing dirty edits in those files; stage only this section's proven additions.

## TDD

Start with tests for mode normalization, settings defaults, UI selection, planner prompt and dynamic concept counts. Run them to confirm the expected red state, then implement the smallest change in existing components/services.

## Acceptance checks

- Tips mode and subtone/topic-count/CTA settings persist from the UI to concept planning.
- 1/3/5/10 concepts render in the existing picker, and only the user-selected concept enters the existing storyboard flow.
- Tips prompt leads with useful content, integrates the product naturally, uses Page DNA only when supplied, and honors CTA selection.
- Product ID, image/cast/language/duration context and existing affiliate mapping remain on the original run path.
- `product_review` and `product_inspired` retain current behavior.
- No new quality score, approval step, content gate, schema migration, or duplicate pipeline.

## Required focused checks

Run focused Vitest tests for changed shared/UI/server paths plus a fast syntax/patch/secrets check. Repository-wide typecheck is prohibited locally by repository policy.

### Checkpoint evidence — 2026-12-09

- Profile: `quick`; source revision before integration: `49879648d6f15aaee36b39c200a7902f1ada8bc8`.
- Command: `pnpm --dir apps/web exec vitest run` with the seven focused emotional-direction, concept-picker, planner, caption, social-image-context, and shared contract test files.
- Result: 7 test files passed, 40 tests passed in 8.51 seconds (shell `time -p`). Available memory was 24 GiB before and 23 GiB after; available swap remained 11 GiB. `/usr/bin/time` is not installed in this environment.
- The test environment printed non-fatal `Could not parse CSS stylesheet` warnings; all selected tests passed.
- End-to-end generation using a real product through final video is still pending post-integration/runtime verification; these unit and focused integration tests do not prove that external providers produced a final video.

## Risks and coordination

Overlapping Auto Review files have pre-existing uncommitted edits. Do not reset, stash, stage whole-file diffs, or include unrelated changes. Keep the canonical branch/workspace on `main` and serialize stage/commit/push.

## Merge readiness, fallback, rollback

One additive integrated slice; no prerequisite section. If topic strategy is weak, prompt for a simple product-category knowledge fallback and let the existing planner continue. Existing content modes are the fallback by explicit user choice. Revert the feature commit to roll back; no migration is required.
