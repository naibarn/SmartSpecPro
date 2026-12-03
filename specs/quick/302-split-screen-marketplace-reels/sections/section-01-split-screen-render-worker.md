# Section 01 — split-screen render worker

## Ownership

- Own `marketplaceAutoReviewReelsService.ts`, a focused FFmpeg graph helper,
  the Reels router procedure, and the render registration in
  `jobExecutorRegistry.ts`.
- Do not edit source render job output, social image metadata, or publish UI.

## Work

- Add queue and status operations keyed by run plus completed image variant.
- Revalidate tenant/user/run ownership, source MP4 identity/checksum and
  private PNG variant at queue and worker execution.
- Build deterministic FFmpeg arguments for a 9:16 split composition: video
  center-cropped left; poster fit/contain right over blurred dimmed poster;
  retain source audio/duration; H.264/AAC 1080×1920 output.
- Store the output with an immutable private key and `workerArtifacts` row with
  full input fingerprint/checksum metadata. Do not alter originals.

## Acceptance and risks

- Output binds to one run, one source artifact checksum and one photo variant
  checksum; retries do not create conflicting outputs.
- Composition failures settle only the new worker job. Original Reel remains
  available.
- Verify changed-file syntax and patch integrity; no tests unless authorized.
- No migration or dependency.
