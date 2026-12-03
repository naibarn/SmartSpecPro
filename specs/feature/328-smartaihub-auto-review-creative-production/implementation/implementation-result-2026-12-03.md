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

## Deployment and remaining acceptance

Promotion to `legacy-debian-dev` is pending. Another release process for `fb77b103cfa26363e996c98e444474916ec15f1c` already owned the same target and is waiting for the Node job worker to drain two active jobs. The web service is currently inactive while that controller operation is in progress. This checkpoint did not stop, replace, or bypass the other release. Do not claim runtime deployment until the controller is idle, the `dcbe2ade3a` artifact is promoted, and health verifies `smartaihub.app`.

The full multimodal claim/shot repair and coverage matrix, all publication adapters and scheduled/resume permutations, broad tenant/legacy/export disclosure cases, and end-to-end provider-stub acceptance remain open. The focused code changes above do not establish completion of all AC-01 through AC-10. Continue from the canonical handoff and rerun only the required focused acceptance after target promotion.
