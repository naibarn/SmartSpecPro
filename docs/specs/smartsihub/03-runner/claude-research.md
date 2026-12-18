# Research — SSIH-SPEC-001 implementation readiness (2026-12-18)

## Repository facts

- Source of truth: `docs/specs/smartsihub/03-runner/SSIH-SPEC-001-interactive-runner.md` in SmartSpecPro. Its canonical handoff roots do not include `docs/specs`; the implementation plan remains supporting evidence and does not create a competing Spec status ledger.
- Implementation repo: `/mnt/SmartSpecDev/projects/smartaihub-platform`, baseline `main` at `79822daa2fb36bf794ce221453dacb6cc32e53ab`, remote `origin` is `github.com/naibarn/smartaihub-platform`. It is the Worker-native modular platform, distinct from the SmartSpecPro legacy application. The current task adds uncommitted SSIH Runner files there; the repository was clean only at the recorded baseline.
- Existing stack: pnpm 10.4.1, TypeScript 5.5, Hono 4.9, Vitest 3.2, Cloudflare Workers; Core is `apps/saas-core`.
- Existing `apps/saas-core/src/runner/*` is a separate older `sah-runner-v1` pairing/control implementation and is registered by `registerAuthRoutes` from `identity/authRoutes.ts`. Its routes use `/api/runners/*`; do not import or extend it for SSIH-SPEC-001. The new contract's `/api/v1/runner/*` namespace is distinct and must be registered independently from the Core app composition root.
- Current SSIH implementation foundation consists of `@smartsihub/runner-contracts`, Rust protocol/core crates, and a Tauri v2 app scaffold. TypeScript/Rust share JSON fixtures. The Tauri crate compiles, but the app has no enrollment, network profile, UI flow, capture/input adapter, or connection to the Rust journal.
- The Rust journal currently provides local session/action/event primitives, but it is not called by the Tauri app and does not constitute transport, native execution, or a server-side canonical ACK.
- Existing `worker_jobs`, `worker_job_attempts`, `worker_job_events`, and `worker_job_outbox` are canonical in the shared `smartspec` database contract, currently defined/migrated by SmartSpecPro. Modular platform code has no canonical job admission/event adapter yet. Any new integration must be an additive SmartSIHub-owned adapter/migration over those existing authorities, never a parallel queue/status store.
- Existing Core DB access is through `withPgClient`, constrained to database `smartspec` and modular Core roles. It uses explicit SQL function contracts for operations. Do not inspect or print `.dev.vars` contents.
- No repository-local `AGENTS.md` was found in the Modular platform repository. Follow SmartSpecPro's user-supplied cross-repo boundaries and package manager rules.

## Platform library findings

- Tauri v2 is the specified desktop shell. Its global-shortcut plugin supports Linux/macOS/Windows and current docs state Rust 1.94 minimum.
- `xcap` 0.9.8 exposes focused-window enumeration/capture and lists Linux X11/Wayland, macOS, and Windows support. `enigo` 0.6.1 supports Windows/macOS/Linux X11; Linux Wayland input is experimental. Therefore capability discovery must fail closed on unverified display/input combinations.
- The Rust `keyring` crate uses OS credential stores (macOS Keychain, Windows Credential Manager, Unix Secret Service); enrollment must fail if store initialization fails. Avoid plaintext fallback.
- Platform library research was checked against current upstream/docs pages on 2026-12-18; validate exact APIs with cargo metadata/build when selecting pinned versions.

## Testing

- TypeScript packages use Vitest (`pnpm --filter <package> test`); builds use each package's `build` script and Core focused tests are `pnpm test:core`.
- Rust contracts/core use `cargo test -p <crate>` and `cargo fmt --check`; desktop compile may require Linux WebKit/GTK development libraries and a graphical session. No local cross-target Windows/macOS toolchains are installed.
- Use focused checks; do not run repository-wide TypeScript typecheck. Database integration tests can use injected repositories/fakes; do not require a live database for contract/policy tests.

## Decisions and unresolved integration facts

- Put new code in dedicated `@smartsihub/*` modules plus root Rust workspace in `smartaihub-platform`; Core integration is through a new v1 route module. Leave current `@smartaihub/saas-core` identity and unrelated modules intact.
- Add only Runner profile/session/approval/audit projections. Canonical jobs/events/outbox remain the only job lifecycle authority.
- The present repository has no migration runner or SSIH job-control bridge for the shared canonical job tables. The Core DB role is constrained to explicitly granted SQL routines and cannot write canonical job tables directly. Put SSIH-owned additive migration source and the controlled migration application path in the Modular platform repository; implement a narrow transactional adapter over canonical `worker_jobs`/attempts/events/outbox, then verify the configured dev database before enabling dispatch. Do not couple Runner to the existing `/api/runners/*` legacy route.
- Linux X11 is the first locally verifiable desktop target. Windows/macOS compilation and all desktop hardware/privacy acceptance need CI or target machines; do not claim cross-platform readiness from Linux tests.

## Current focused verification

- `cargo fmt --all -- --check` — passed.
- `cargo test -p smartsihub-runner-protocol -p smartsihub-runner-core` — passed (6 protocol tests, 7 core tests).
- `corepack pnpm@10.4.1 --filter @smartsihub/runner-contracts test` — passed (build plus 9 tests).
- `cargo check -p smartsihub-runner` — passed.
- `git diff --check` — passed in the Modular platform repository.

These checks prove schemas and local libraries compile/test. They do not prove DB transaction integration, device enrollment, network recovery, permission probing, OS input safety, desktop usability, deployment, or production readiness.

## Legacy Boundary

This is a supporting readiness note for `SSIH-SPEC-001` only. Legacy SmartAIHub Runner code and `/api/runners/*` routes are evidence for the boundary, not implementation dependencies. Do not modify legacy runtime or schema, reuse its credentials, or route the new Runner through it. New code belongs only to the Modular platform repository under `@smartsihub/*` and the new SSIH-specific route namespace.
