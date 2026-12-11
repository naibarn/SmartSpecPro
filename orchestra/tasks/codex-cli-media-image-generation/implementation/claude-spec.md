# Codex CLI image generation through SmartAIHub Runner

## Objective

Add a selectable image Media Model that runs the already installed Codex CLI through the tenant-bound SmartAIHub Runner. The feature must use Codex's built-in image-generation capability, not the Images API, and must work through the existing shared image-generation path so Character creation and per-shot Auto Review can select it.

## Requirements

1. Admit each image request as a canonical `worker_jobs` job before Runner execution; use the existing outbox, lease, fencing, retry, cancellation, and receipt lifecycle.
2. Bind execution to a trusted, current Runner registered to the request tenant. Do not expose or use another tenant's Runner credentials.
3. Execute Codex in a fresh per-job temporary directory, never a user project workspace. Do not fall back to Kie, fal, an API key, or another provider if the Codex image tool is unavailable.
4. Support prompt, aspect ratio/output format, and bounded reference images. Validate the resulting image and transfer bytes through a short-lived, job-scoped upload capability; never place image bytes in a Runner receipt or durable job JSON.
5. Store the generated output through the existing media asset/Media History path and preserve the selected Media Model in the task record.
6. Add an image Media Model using Codex CLI via Runner. Hide it from tenants without an eligible current Codex Runner; task execution must still fail closed if capability or entitlements change after listing.
7. Existing model selectors should expose this option wherever they already consume the shared image model catalog, including Character creation and Auto Review shots.
8. Preserve current provider behavior and avoid changes to SPEC-330's Social Growth Intelligence scope.

## Acceptance

- A tenant with a ready Codex Runner sees the model in image selectors and can submit image generation.
- A tenant without a ready Runner cannot submit the model; no provider substitution occurs.
- A successful task returns a validated, durable image URL and appears in Media History.
- Runner timeout, cancellation, stale lease, unsupported image-generation capability, failed upload, and invalid image produce a terminal/recoverable state without exposing secrets or filesystem paths.
- Focused tests cover job admission/reconciliation, tenant binding/readiness, command validation, isolated Runner execution, output validation, and current media selector compatibility.
