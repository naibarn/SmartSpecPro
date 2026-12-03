# Request: add split-screen Facebook Reel from Auto Review media

Add a second Reel video option to each Marketplace Auto Review job. Keep posting
the existing full-assembled video, and let the user also choose one of the
three generated social post images, render a new 9:16 video with the assembled
video on the left and the selected image on the right, preview it, and publish
it as another Facebook Reel. Both Reel variants must coexist for one job. The
existing assembled video and three source images remain unchanged.

## Repository assumptions

- Facebook Reels publication is already supported by
  `FacebookReelsPublishCard` and `marketplaceAutoReviewReelsService`.
- The source assembled video is a private `remotion_render_mp4` artifact.
- The three completed post images are private PNGs in the run's social-caption
  metadata and are already available to the Photo Post composer.
- Rendering is a long-running media task and must use `worker_jobs` plus the
  outbox. Output goes to a distinct immutable worker artifact.
- Split-screen output remains 9:16, uses the original video's duration and
  audio, and is an additional asset. On the right, show the complete poster
  image over a blurred/dimmed fill so its product copy is not cropped.

## Constraints

- Preserve existing full-video Reel publishing and Photo Post publishing.
- Never replace or mutate the source MP4 or the three source PNGs.
- Allow both Reel variants to be published from one job as distinct posts with
  independent intent hashes and history entries.
- Bind every derived render to the owning run, source-video checksum, selected
  image variant/checksum, and tenant/user scope.
- Do not add database tables or dependencies.
