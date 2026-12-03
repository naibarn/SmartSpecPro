# Section 02 — Reel artifact binding

## Ownership

- Own the `marketplaceAutoReviewReelsService.ts` and
  `marketplaceAutoReviewReels.ts` publish contracts, plus focused adjacent
  service tests only if the user authorizes testing.
- Depends on section 01 artifact contract.

## Work

- Keep original render artifact as the default when no split artifact is
  selected.
- Accept an optional composition artifact ID in the Reel snapshot; resolve it
  only through owner-scoped completed worker jobs/artifacts and verify its
  source artifact, image variant/checksum, dimensions, content type and
  fingerprint against the current run.
- Persist selected artifact ID and provenance in the Reel intent snapshot and
  hash. Preserve independent original/split publication records using the
  existing intent unique index.
- Keep reconcile, retry, schedule, manual handoff and affiliate behavior bound
  to the selected asset without changing Photo Post flow.

## Acceptance and risks

- One job can produce two distinct Reel posts with non-colliding intent hashes
  and separate history rows.
- Stale, foreign, unowned or source-mismatched composition artifact is rejected.
- Original path remains byte-for-byte unchanged.
- Verify syntax/patch integrity; no tests unless authorized.
