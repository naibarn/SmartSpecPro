# Section 04: Image generation stability

## Requirement IDs

R1, R2, R4, R8.

## Objective

Prevent concurrent Codex image jobs and Runner control-channel refresh races from failing otherwise valid Character and Auto Review image generation.

## Owned paths

- `apps/runner-app/src/external_agent.rs`
- `apps/runner-app/src/control_channel.rs`
- `apps/runner-app/src/diagnostics.rs`
- `apps/web/server/routes/runnerControl.ts`
- `apps/web/server/services/runnerSessionContracts.ts`
- `orchestra/tasks/codex-cli-media-image-generation/implementation/implementation/`

## Work

1. Scope Codex-generated-file discovery to the current `thread.started` ID rather than scanning other concurrent jobs' output.
2. Reset the Runner's inbound sequence cursor when credential rotation replaces its authenticated WSS connection.
3. Hold new job commands until the active Runner connection has acknowledged the exact capability snapshot used to construct them.
4. Allow an already-in-flight Codex media command across a benign snapshot revision only when its current adapter authorization grant is unchanged.

## Completion predicate

Parallel image outputs do not collide, server and Runner agree on WSS sequence/capability state before dispatch, and changed Codex authorization still rejects stale commands.

## Verification

Do not add or run tests for this task. Run the scoped offline Runner compile and Rust formatting check, then run the repository fast gate and verify the integrated revision before release.
