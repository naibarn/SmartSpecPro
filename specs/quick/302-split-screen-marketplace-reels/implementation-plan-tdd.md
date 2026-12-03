# Implementation verification guidance

Follow the user's repository instruction not to add or run tests unless asked.
Use focused syntax/compile and diff-integrity checks for the implementation.
The existing adjacent test files are listed in `research-notes.md` for a later
test-enabled pass.

When tests are authorized later, cover:

- Pure FFmpeg argument construction for left video/right contained image,
  blurred fill, original audio, 1080×1920, and duration preservation.
- Compose request validation, owner/tenant scoping, stable idempotency, stale
  fingerprint rejection, immutable artifact metadata and failure isolation.
- Reels publish with original artifact and composition artifact creates
  distinct intent hashes/posts; stale or foreign composition IDs are rejected.
- UI defaults to original video, exposes split option only with completed
  images, requires one image selection/render, previews the result, and leaves
  Photo Post flow intact.

Focused implementation checks should include changed-file TypeScript syntax,
`git diff --check`, no-conflict inspection, and a selected-scope app build only
when resource admission permits it. Never run local `npm run typecheck`.
