# Implementation plan

## Objective

Let one Auto Review job publish two distinct Facebook Reels: the existing
assembled video and an optional new split-screen video using one of the three
generated post images. Rendering and publishing the alternate video must leave
the existing video and images untouched.

## Current-codebase fit

Extend the current `FacebookReelsPublishCard`, `marketplaceAutoReviewReels`
router/service, and `jobExecutorRegistry`. Use the authenticated run's
`remotion_render_mp4` artifact and `resolveMarketplaceAutoReviewPhotoVariant`
for private inputs. Use `worker_jobs`/outbox for the composition render and
`workerArtifacts` plus private R2 storage for its immutable MP4. The current
Reels publishing worker remains the publisher for both artifact variants.

## Implementation approach

1. Add a validated split-screen job contract and queue/status procedures. The
   client supplies only `runId` and a photo variant. The server binds the
   request to the current source MP4 checksum and current private PNG checksum,
   derives an idempotency fingerprint, and queues one long Node worker job.
2. Render an additional private 1080×1080 H.264/AAC MP4 through the existing
   Remotion worker. Center crop the source video in the left half. On the right,
   contain the selected poster over a color panel; use the adaptive empty
   letterbox bands for short copy. Preserve source duration and audio. Persist
   a worker artifact with its checksum, dimensions, content type, source
   run/artifact, image variant/checksum and input fingerprint. Never write to
   source storage keys. Keep the existing FFmpeg executor as a fallback.
3. Extend Reels readiness/draft/publish binding with an optional validated
   composition artifact ID. Resolve either the original render artifact or a
   completed split-screen artifact through owner-scoped queries. Include the
   selected video artifact ID in publish intent hashing and persisted snapshot
   so the two Reels get separate social-post records and history.
4. Extend `FacebookReelsPublishCard` with a video-source selector. Keep
   original video selected by default. Split-screen mode exposes the three
   generated images, explicit image selection, render action/status, a preview
   of the rendered output and the same Reel caption/Page/publish controls. The
   split option cannot publish until its render is ready. Existing Photo Post
   branch stays unchanged.
5. Extend the Remotion split-screen template with a color-backed right panel
   and short, variant-specific copy placed only in the letterbox bands. Derive
   the band height from the selected image ratio and preserve the contained
   source image.
6. Give each social-post image variant a distinct story, lifestyle, or
   product-detail marketing direction. If optional prompt-authoring assistance
   fails, use a deterministic reference-grounded prompt so image generation
   can continue.

## Data and interfaces

- Compose submission: `{ runId, imageVariant }` only.
- Compose status: render-job state; when completed, the validated private
  artifact ID, preview URL, width/height, duration and safe error code.
- Compose worker input: owner-bound run ID, image variant, expected source
  artifact ID/checksum and input fingerprint; resolve storage keys from DB.
- Reel publish snapshot: optional `compositionArtifactId`; absent means the
  existing original full video. The server validates any supplied artifact
  against the current run's source render and photo variant.
- Derived artifact metadata includes 1080×1920, H.264/AAC, checksum, size,
  source artifact ID/checksum, selected variant/image checksum, duration and
  input fingerprint.

## Security and failure handling

- Recheck run ownership and product ownership through the established Reels
  package loader at queue, status, publish and worker execution boundaries.
- Never accept a storage URL/key from the browser. Resolve the selected image
  variant from run metadata and tenant/run-specific prefix.
- Use immutable object keys and deterministic fingerprints. On job retry,
  reuse or upsert only the matching derived artifact; never touch original
  media.
- On FFmpeg, storage, probe or checksum failure, mark only the composition job
  failed and expose a safe reason. Keep the original Reel publishable.
- Reject stale composition artifacts when source video or selected image
  checksums change.

## Acceptance criteria

- The Reel UI still offers the original full video and can publish it as before.
- The same run also offers Split-screen Reel using any one of the three
  completed post images.
- A selected image renders to a 9:16 1080×1920 MP4, with video left/image right,
  original audio and duration, and a preview before publish.
- Original video artifact and all three source images remain unchanged.
- A user can publish both output videos from one job as separate Facebook
  Reels; each has independent intent hash, status and history entry.
- Existing Photo Post behavior is unchanged.
- Unowned, stale, wrong-run or wrong-tenant artifact references are rejected.
- Remotion fills only empty letterbox bands with color and short copy; it does
  not cover source-image pixels or stretch the selected image.
- The three generated social images use distinct marketing angles and remain
  independently available to Facebook Photo Post and split-screen rendering.
- Failure of optional prompt-authoring assistance does not prevent image
  provider submission; image brand and claim guardrails remain in place.

## Rollout and rollback

- No migration or new package. Hide the split-screen choice if no post image is
  complete or FFmpeg composition is unavailable; keep the original Reel path.
- A code rollback leaves original video/Photo Posts usable. Previously-created
  split-screen files remain private worker artifacts and are not substituted
  into existing posts.
- Focused profile: `quick`. Do not run repository-wide `npm run typecheck` in
  this shared session. Browser UAT is not inferred from a successful build.
