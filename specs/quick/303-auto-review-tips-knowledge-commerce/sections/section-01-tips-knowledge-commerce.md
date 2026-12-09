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

### Integrated deployment verification — 2026-12-09

- Deployed to `legacy-debian-dev` (`smartaihub.app`) from source SHA `9009d0321a5505e632c0d4e2665a85f65f01b709`; release ID `smartspec-web-9009d0321a5505e632c0d4e2665a85f65f01b709-822c05e5b47a`, generation 890, artifact digest `sha256:977e8a6b7a7f5bcc22a8d1bbeecabe4fa27459006676c4462e98b294055edb6c`.
- Release status verified source and backend revision match, target manifest matches, and the feature strings are present in the deployed Auto Review bundle.
- `smartspec-web.service` restarted at 11:14:45 +07 on 2026-12-09 and is active/running with exit status 0.
- Production smoke check: 12 routes reachable, 0 server errors, API health true; website health returned HTTP 200 in 222 ms, SSL valid, and no missing security headers. The smoke audit separately reported no CORS header on `/api/health` and the existing `/404-test-page` fallback returning 200.
- Authenticated real-product generation through final video remains unverified: no authenticated app session was exposed to this session, and the local computer-use provider was unavailable. No provider generation or publishing was triggered for this check.

## Risks and coordination

Overlapping Auto Review files have pre-existing uncommitted edits. Do not reset, stash, stage whole-file diffs, or include unrelated changes. Keep the canonical branch/workspace on `main` and serialize stage/commit/push.

## Merge readiness, fallback, rollback

One additive integrated slice; no prerequisite section. If topic strategy is weak, prompt for a simple product-category knowledge fallback and let the existing planner continue. Existing content modes are the fallback by explicit user choice. Revert the feature commit to roll back; no migration is required.
