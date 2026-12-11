# Section 01: Runner image operation

## Requirement IDs

R1, R2.

## Objective

Teach the existing Runner Codex external-agent path to execute the dedicated image-generation operation in a fresh scratch directory and return a verified uploaded artifact reference without exposing image bytes.

## Owned paths

- `apps/runner-app/src/protocol.rs`
- `apps/runner-app/src/external_agent.rs`
- `apps/runner-app/src/harness_output.rs` only if needed for safe image status projection
- focused Runner unit tests
- Web shared runner command type/validation tests only for the fields required by this operation

## Prerequisites

Current baseline `0b3bc3d9ef1403886bfb5c52387a282bf7c7ed0b`; repository is on `main` and matches fetched `origin/main`.

## Work

1. Define and validate a bounded `mediaImageGeneration` payload shape: task correlation, prompt, aspect ratio/output format, bounded reference inputs, and short-lived output upload grant. Keep payload within current protocol limits and disallow credential-shaped fields.
2. Branch only when the operation marker is present and adapter is `codex.v1`; keep normal project-bound Codex tasks byte-compatible.
3. Create a fresh command-specific directory under Runner-owned data/temp storage. Download only validated bounded image references; ask Codex to use its built-in image generation and write one output; do not call API fallbacks.
4. Validate file magic/content type/size and upload to the job-scoped signed destination. Emit a compact checksum/key receipt; never include image bytes or local path.
5. Remove scratch and downloaded/generated files after success, failure, timeout or cancellation. Ensure no user project workspace is required or modified.

## Completion predicate

Command validation rejects malformed/oversized/foreign payloads; generated output is uploaded and projected safely; unsupported output fails closed; all temporary files are cleaned.

## Verification

Do not add or run tests for this task. Run `cargo check --locked --offline --manifest-path apps/runner-app/Cargo.toml` and `rustfmt --check` for the touched Rust sources; record the exact command/result in the task handoff.

## Fallback and blockers

Do not fall back to API generation or another provider. If Codex built-in image capability is unavailable, return a typed safe error so the model can be disabled/hidden after capability refresh. Stop only for a real Runner/protocol authority boundary.
