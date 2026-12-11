# Section 02: Canonical job and Media Task bridge

## Requirement IDs

R1, R2, R3, R5.

## Objective

Create one tenant-scoped canonical worker job for a Codex Media Task, dispatch it to the ready Runner, and project the final job result into the existing Media Task record.

## Owned paths

- `apps/web/server/services/codexMediaImageJobExecutor.ts` (new)
- `apps/web/server/services/jobExecutorRegistry.ts` (add only the task-owned registration hunk; preserve existing dirty change)
- `apps/web/server/services/runnerContracts.ts` / `runnerJobCommandContracts.ts` only for needed typed fields/validation
- `python-backend/app/tasks/media_tasks.py`
- `python-backend/app/services/media_task_worker_reconciliation.py`
- focused service/worker tests

## Prerequisites

Section 01 command/output contract is fixed and focused Runner checks pass.

## Work

1. Add a dedicated `codex_media_image_generation` Node executor registered with the canonical `worker_jobs` executor registry.
2. Read the referenced media task by task ID, tenant ID and user ID. Select exactly one current trusted Codex Runner for that tenant; fail closed on no/ambiguous/stale session or missing image-capable Codex catalog.
3. Build the existing Runner command with the job attempt/fence/deadline and tenant authorization evidence. Use `waiting_external`, receipts and `resumeAfter`; handle cancellation and dispatch failure through the current lifecycle.
4. Create the short-lived output upload grant at dispatch, bind the output key to tenant/task/job/attempt, and save compact result metadata only after validating uploaded bytes and checksum.
5. In the Python image admission feeder, route only the Codex model directly to a `worker_jobs` job (tenant/user/idempotency scoped) and leave other providers unchanged. Store the canonical job ID on `MediaTask.celery_task_id`.
6. Reconcile successful/failed/cancelled/expired job outcomes into the exact active Media Task row, idempotently, and preserve the durable managed output URL for standard history/artifact projection.
7. Honor Media Task cancellation by requesting cancellation on its canonical job and let Runner command cancellation terminate Codex.

## Completion predicate

Job admission contains no prompt/reference URL/secret payload; only matching tenant/user/job type can reconcile; success resolves one durable media URL; repeated polling is idempotent; other provider admission remains unchanged.

## Verification

Do not add or run tests for this task. Run syntax-only TypeScript transpilation for touched files and `py_compile` for the changed Python modules. Do not run global `npm run typecheck`.

## Fallback and blockers

No Kie/fal substitution. Preserve the Media Task row and report a safe terminal failure if the Runner cannot complete. Do not change the external-agent policy for source-workspace tasks.
