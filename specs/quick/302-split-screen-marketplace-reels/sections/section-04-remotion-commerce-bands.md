# Section 04 — Remotion commerce bands

## Ownership

- Own `marketplaceAutoReviewReelsService.ts`,
  `marketplaceAutoReviewReelsComposition.ts`, and their focused service tests.
- Preserve existing legacy split artifacts so they remain publishable.

## Work

- Derive the selected generated image's aspect ratio from saved post-image
  metadata and include the visual policy in the composition fingerprint.
- In the existing Remotion split-screen template, place a color panel behind
  the contained image and add short variant-specific headline/support copy
  only inside the calculated top and bottom letterbox bands.
- Keep source video/audio/duration, image checksum binding, and private
  artifact validation unchanged. Retain the FFmpeg executor as a fallback.

## Acceptance and risks

- 1:1, 4:5, and 9:16 images compute non-negative safe bands without stretching
  or covering source pixels.
- Split-screen video still renders when creative copy is unavailable by using
  fixed generic fallback copy; Remotion rendering itself remains the existing
  composition path.
- New renders do not reuse the previous black/blur-only split artifact, while
  already published/owned artifacts remain readable.
