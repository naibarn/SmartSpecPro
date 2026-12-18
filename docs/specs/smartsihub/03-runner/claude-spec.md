# Implementation Brief — SSIH-SPEC-001

Build a new SmartSIHub Interactive Runner in the dedicated Modular SaaS platform repository (`/mnt/SmartSpecDev/projects/smartaihub-platform`) under the `@smartsihub/*` package namespace. Do not extend or import the legacy `apps/runner-app`, `apps/runner-desktop`, or legacy Runner Control contracts. Development authority is `modular-debian-dev` / `https://aimarkethubs.com`; production `smartsihub.com` is not activated by this task.

The MVP is a native Tauri v2 desktop Runner with a Rust core, strict versioned contracts, device-key enrollment, profile-bound credentials in the OS credential store, outbound control transport, durable redacted local journal, active-window-only observation, capability-gated click/type/scroll/keypress, approval and local stop controls, and a Hono control-plane adapter. Job admission, attempt/fencing, event sequence and final status remain owned by canonical `worker_jobs`, attempts, events and outbox; Runner sessions are projections only. Never create another job queue or replay an action with unknown outcome.

Safety invariants: bind every command/action/grant to tenant, runner, profile, job, attempt, session, generation, fencing/lease, capability revision, origin, deadline and payload hash; reject malformed/unknown fields; revalidate observation before input; never persist frames, typed text or credentials; require server approval plus one-time exact-action grant for external side effects; destructive actions additionally require local confirmation; stop and release held input without network/model access; fail closed when permissions, secure storage or platform adapter support are missing.

## Legacy Boundary

The legacy SmartAIHub Runner, including `apps/saas-core/src/runner/*`, its `/api/runners/*` routes, schemas, auth, credentials, control protocol and desktop code are reference evidence only. No direct imports, copied modules or endpoint fallback to `smartaihub.app`. SSIH handlers use `/api/v1/runner/*` and must be registered independently. Compatibility, if ever needed, must be a separate SmartSIHub-owned adapter and interface spec. Do not deploy or change DNS/production resources as part of implementation.

## MVP exclusions

Voice, continuous recording, clipboard, terminal, file dialog/upload, drag/drop, model/provider SDKs in Runner, external-worker/MCP adapters, production activation, and Mission Control replay are not MVP. Platform capability must be reported only when verified on that OS/session. Linux Wayland must report input unavailable until its adapter is proven.
