# Implementation plan: Codex CLI image Media Model

## Requirement ledger and Definition of Done

| ID | Requirement | Planned section | Done when |
|---|---|---|---|
| R1 | Run Codex image generation only through the already paired SmartAIHub Runner and Codex built-in image tool. | 01 | Runner receives a typed, fenced image-generation command; unsupported image capability fails closed. |
| R2 | Isolate each request from user workspaces and move files through bounded, authenticated transfer. | 01 | Per-job scratch is cleaned; input and output are validated; image bytes never enter receipts/job JSON. |
| R3 | Admit via canonical worker_jobs/outbox and preserve normal Media Task history/status/cancel semantics. | 02 | Media task links to one canonical job and reconciliation projects completed/failed/cancelled outcomes. |
| R4 | Expose a tenant-scoped selectable image model in all existing shared selectors. | 03 | Provider/model seed and readiness work; current shared model consumers can choose it. |
| R5 | Keep image support separate from SPEC-330 and preserve existing Kie/fal behavior. | 02, 03 | No SPEC-330 files changed; existing provider paths remain untouched. |

Definition of Done: all R1-R5 implemented, focused Node/Python/Rust checks pass, pending development migrations are applied and verified if introduced, task-owned changes are integrated into `origin/main`, and the Runner/Model readiness path fails closed for stale or unsupported capability. Do not claim live image-generation UAT or deployment unless separately evidenced.

## Architecture and decisions

- Keep the existing `media_tasks` row as the user-facing history record. For the Codex model, the admission feeder links it directly to a dedicated canonical `worker_jobs` job rather than enqueueing the generic Python provider task.
- Add a dedicated Node executor for that job type. At execution it reads the tenant/user-scoped media task, selects the same tenant's fresh trusted Codex Runner, transitions the job into `waiting_external`, and sends a typed `external_agent_task` Runner command with an image-generation operation. Existing Worker Job lease, fencing, receipts, retry and cancellation remain authoritative.
- Runner creates a per-command temporary working directory, invokes `codex exec --json` using the image-generation prompt and no OpenAI API key fallback, validates one final raster output, and transfers it to a short-lived job-scoped R2 PUT URL. Receipts contain only output key, content type, byte count and SHA-256.
- The Web executor verifies the artifact key and checksum against the job/attempt, stores a small output projection in the canonical job result, and the Python Media Task reconciliation copies that result into the existing row. Existing Media History artifact durability then projects the managed image to callers.
- Add the model/provider through an idempotent catalog migration. The shared model catalog and model-selection service special-case Runner-backed provider readiness: missing API key is expected, but no tenant Runner means unavailable. Keep this model's provider identity distinct from the Kie/fal gateway providers so substitution never occurs.
- Native Codex image generation is entitlement/model/provider gated in Codex itself. Capability listing is only a preflight; execution remains fail-closed and returns a safe actionable error if the active account/model cannot invoke the built-in tool. No direct image API fallback is allowed.

## Scope and verification

- Runner: command validation, temporary workspace, Codex JSONL image result extraction, image header/size validation, signed PUT, redacted terminal projection and cleanup.
- Web: typed job input/output, tenant Runner readiness/selection, external-wait command lifecycle, artifact persistence/verification, executor registry wiring and tests.
- Python: specialized image job admission and terminal result reconciliation into media_tasks; preserve provider task dispatch for every other model.
- Catalog: provider/model seed, dynamic readiness and model selection, plus regression coverage for Character/Auto Review shared consumers where they have direct mapping assumptions.
- Focused checks: Cargo tests for Runner image operation (or `cargo check --locked --offline` if test target is too broad), Python pytest for feeder/reconciliation, and named Vitest suites for executor/registry/model selection. No repository-wide typecheck.
- Risks to close in implementation: expired/foreign Runner sessions; Codex account plan or image tool disabled; cancelled commands; stale signed PUT; malformed/oversized image; provider-preserving media usage and selected model attribution; temp-file cleanup on failure.

## Execution order

1. section-01-runner-image-operation
2. section-02-canonical-job-and-media-task-bridge
3. section-03-catalog-readiness-and-selector-coverage

The sections are sequential because the Web command contract depends on the Runner operation shape, and model admission depends on the completed job/MediaTask bridge.
