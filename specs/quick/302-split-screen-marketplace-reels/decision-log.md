# Decision log

## Planning depth: standard

This is a medium feature spanning a renderer worker, private artifact
provenance, the existing Facebook Reel publish contract, and the publish UI.
Keep it in the quick-plan workflow because the feature is contained within the
existing Marketplace Auto Review Reels path and needs no schema or dependency
change.

## Accepted implementation decisions

- Add a separate long-running split-screen composition job. Do not modify the
  original final-render job or output.
- Publish either source with the same Facebook Reels flow. Persist the selected
  video artifact in the Reel snapshot and intent hash so one run can produce
  two independent Reel posts.
- Keep original-video Reel as the default selection. Make split-screen opt-in,
  require an explicit choice among completed post images, and preview the
  composed output before publication.
- Output 1080×1920 H.264/AAC MP4 at source duration. Center-crop the video into
  the left half; fit the complete selected image into the right half over a
  blurred, dimmed copy of itself.
- Use only `worker_jobs`, outbox, `workerArtifacts`, and existing private
  storage. Add no table, provider integration, or dependency.

## Risks to revisit

- Runtime must have FFmpeg available; fail safely with a user-readable render
  error if it is absent.
- If selected photo bytes or source artifact checksum change, reject stale
  derived output and require a new render.
- Preserve the current global active-publication guard; users can publish the
  second Reel after the first settles. Concurrent publishing is not required.
