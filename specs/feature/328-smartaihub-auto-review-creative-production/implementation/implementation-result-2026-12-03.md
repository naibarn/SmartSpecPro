# SPEC-328 implementation checkpoint — 2026-12-03

## Integrated changes

- `55afd16fa` closes direct Meta Reel/Photo compliance checks at dispatch, re-reads the exact artifact and destination, and holds rejected or uncertain sends as drafts.
- `7a59a7149` stores playable, owner-scoped render output as a private draft when promotion evidence is incomplete; adds explicit recheck and selected creative controls; projects Product Truth match/mismatch/unknown evidence.
- `8e7f22370` adds an opt-in basic-video fallback for eligible full-video runs, using approved video/still sources or a validated original product image. It does not call a new video provider. Existing behavior remains the default when the option is off.
- `dcbe2ade3` adds opt-in creative performance reporting for published Auto Review receipts, metric coverage and user evidence intake. Attribution is captured with the publish intent, reads only the authenticated user's published posts, and does not report user-entered notices as verified platform decisions.

The two latest implementation checkpoints are integrated on `main`; verification at checkpoint time showed `HEAD == origin/main == dcbe2ade3a9d9e84076323b0e7ca740bdb5512ce`.

## Focused verification

- Auto Review fallback, private draft, fallback image and Hyperframes schema: 4 files, 27 tests passed.
- Reel/Photo publishing gates, creative analytics service/router, UI chart: 9 files, 81 tests passed.
- The staged TypeScript parse and `git diff --cached --check` passed for the fallback checkpoint.
- Production client/widget build for `dcbe2ade3a9d9e84076323b0e7ca740bdb5512ce` passed and produced an immutable `legacy-debian-dev` artifact. The artifact skipped Cloudflare staging publication.

## Runtime crash fix and deployment

The Auto Review screen supplied in the follow-up screenshot crashed with `ReferenceError: setCompositionScanConsentAccepted is not defined`. Commit `c556ce4570` had removed the split-screen consent state and UI but left the reset `useEffect`. A regression test reproduced the same error before the effect was removed. The focused Facebook Reel/Photo card suite now passes all 29 tests.

Revision `7210369e87c4b304e99cf18c3048586b669d737b` is deployed to `legacy-debian-dev`. The immutable release receipt reports `DEPLOYED_VERIFIED`, web and worker runtime revision match, local and public `/healthz` return HTTP 200, and the public Auto Review route returns HTTP 200. The deployed JavaScript assets no longer contain `setCompositionScanConsentAccepted`. The later `ed42df0c4` commit only synchronizes test expectations and is not a runtime code change.

The screenshot's 402 entries point to browser extension endpoints (`picker-mode` and `extension-actions`); the application route and health check are independently returning 200.

## Restored basic Auto Review publishing

Follow-up screenshots showed both direct Reel (including split-screen) and Photo Post attempts being returned to drafts. The failure came from the `validateLegacyCommercialPublish` preflight added in `55afd16fa`: a compliance rejection was translated into `COMMERCIAL_PUBLISH_REVIEW_REQUIRED`, so no Meta publish request was sent. The user directed restoration of the basic Auto Review publishing flow. Removed that blocking preflight from direct Reel and Photo Post workers while retaining tenant/page authorization, Meta permission/token checks, private media integrity checks, duplicate protection, and provider reconciliation. A Photo regression test failed before the change when the mocked compliance assessment rejected; both Reel and Photo service suites pass after removal (43 tests).

Revision `bb069939b80a5143df437a4076c0a4255be57b58` is deployed to `legacy-debian-dev`. The release receipt reports `DEPLOYED_VERIFIED` with artifact digest `sha256:fa996633f8ddc11685be53a73bfb32d7960b1e5f1e52c452ced063353613bc11`; web and worker runtime revisions match, public `/healthz` returns HTTP 200, and `smartaihub.app` returns HTTP 200. Failed Reel and Photo attempts from the removed preflight are retryable through the existing publish controls. Facebook can still reject a submitted post under its own platform rules.

## Affiliate first-comment failure diagnosis and fix

The follow-up screenshot showed the split-screen Reel was published, but its Affiliate first comment remained pending and displayed `comment_permission_missing`. The shared first-comment service still called `validateLegacyCommercialPublish` after the Reel publish guard had been removed. Its caller caught every error from the comment service and mislabeled it `comment_permission_missing`, so a compliance rejection could look like a missing Meta permission. This check is shared by original and split-screen Reels; there is no separate split-screen Affiliate comment implementation. The stored state does not retain the original exception, so the exact reason for that specific attempt cannot be recovered; the added compliance preflight was a confirmed blocking path, and the status label could not distinguish it from an actual scope failure. Removed the remaining compliance preflight from Affiliate comment delivery and made the failure label depend on the explicit `pages_manage_engagement` reason code. The focused Reel/Photo/comment service suites pass (46 tests).

Revision `aa5c776e629c431919a565e0348fbc58a1fdad7f` is deployed to `legacy-debian-dev`. The release receipt reports `DEPLOYED_VERIFIED` with artifact digest `sha256:6d5075ee214eaf4197276b89c2c5a2d83013c1176c06535f2e64252e5533770c`; web and worker runtime revisions match, and public `/healthz` and `smartaihub.app` return HTTP 200. For the already-published split-screen Reel, use the existing `เพิ่มงาน Affiliate Link ในคอมเมนต์` action to prepare the first comment, then confirm sending it. If Meta's `pages_manage_engagement` permission is genuinely missing, the app will still report that specific permission error.

## Remaining acceptance

The full multimodal claim/shot repair and coverage matrix, all publication adapters and scheduled/resume permutations, broad tenant/legacy/export disclosure cases, and end-to-end provider-stub acceptance remain open. The focused code changes above do not establish completion of all AC-01 through AC-10. Continue from the canonical handoff and close the remaining acceptance requirements.
