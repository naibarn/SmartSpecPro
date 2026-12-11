# Focused verification ideas

## section-01-runner-image-operation

- Reject image commands with missing prompt, stale/unsupported adapter, invalid reference count, untrusted upload origin, expired upload grant or malformed limits.
- Use a fake Codex CLI fixture that emits JSONL image-generation output and writes a known PNG; assert only the validated file is uploaded and the receipt carries SHA-256/size metadata, never image bytes or absolute paths.
- Verify timeout/cancel/failure removes scratch files and that Codex output without a saved image becomes a safe terminal error.

## section-02-canonical-job-and-media-task-bridge

- Assert only the Codex model creates the dedicated worker job; other providers retain their existing Python task dispatch.
- Assert the job input contains only the media task reference and tenant-bound identifiers, not prompts, signed URLs or credentials.
- Reconcile success into the exact media task only when job tenant, user, type and ID match; preserve idempotency under repeated polling; propagate failure and cancellation without overwriting terminal tasks.
- Verify the executor rejects no/ambiguous/stale/foreign Codex Runner and handles dispatch failure through canonical external-wait lifecycle.

## section-03-catalog-readiness-and-selector-coverage

- Assert migration upsert is idempotent and does not overwrite admin changes beyond this platform-owned provider/model seed.
- Assert model resolution treats Runner provider as configured without API key only when the requesting tenant has a ready Codex Runner; disabled/missing provider and stale/unauthenticated Codex remain unavailable.
- Assert shared image model list includes the option only for eligible tenants and existing model selectors pass the chosen model unchanged.
