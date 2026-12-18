# SmartSIHub Interactive Runner implementation runbook

This runbook covers development operations for `SSIH-SPEC-001`. It does not authorize a production release. The development test target is `modular-debian-dev` / `https://aimarkethubs.com`; production remains `modular-cloudflare-prod` / `https://smartsihub.com` and is not configured by this runbook.

## Current implementation state

- Core enrollment, tenant approval, device proof, credential rotation, capability, heartbeat, event, profile revocation and quarantined job admission routes are present under `apps/saas-core/src/smartsihubRunner/`.
- Tauri stores signing keys and credentials in the OS keyring only. Linux X11 active-window preview is on-demand and opt-in. `Ctrl+Alt+Shift+F12` and the local Stop button stop the Runner, revoke observation consent and close WSS; Resume requires fresh consent. Modifier release is handled after stop and input errors. Physical shortcut/release behavior has not been verified on an X11 desktop. The input adapter is not advertised as a capability.
- Before reading pixels, X11 capture requires window identity/title metadata, blocks common Incognito/InPrivate/private-title markers and known password-manager WM_CLASS values, and applies the user's local WM_CLASS blocklist. Use **ตรวจสอบ WM_CLASS ของแอปที่กำลังใช้งาน** then **เพิ่มแอปนี้ในรายการห้ามจับภาพ** to populate it. Settings stay in the Runner app-data directory; they are not sent to the Control Plane. Changing the blocklist clears local observation and one-shot artifact-upload consent. Missing privacy metadata blocks capture. This cannot detect password fields inside an otherwise allowed window or private modes whose application title does not disclose them.
- Credential rotation persists a pending marker in the OS keyring before the request. The previous credential remains acceptable only until its original expiry (normally at most two minutes after rotation starts) so a lost response can be retried with device proof.
- WSS establishes authenticated presence and delivers only `screen.observe` through the canonical lease issuer and Runner Control Durable Object. Other action types remain rejected. Live `aimarkethubs.com` runtime integration has not been verified.
- Core risk policy assigns reversible actions an exact owner/admin grant and treats click/type/keypress as destructive, requiring local confirmation. The grant factory hashes the canonical action envelope and binds the grant to the action/tenant/job/attempt/runner/session/generation and expiry. It is not yet connected to an authenticated proposal/approval route or native confirmation overlay; non-observe dispatch remains closed.
- Job creation writes canonical job/attempt/initial events/quarantined outbox records; owner/admin approval releases the outbox for the observe-only dispatcher. A rollback-only Core-role DB smoke verifies lease/fencing, outbox publication ACK, event append-before-ACK, duplicate replay, malformed payload rejection and stale-fence rejection. It rolls back all fixture rows and does not prove a deployed Worker/DO runtime.
- Mission Control has tenant-scoped Runner profile/job timeline and receipt projections. The native Runner can upload the next active-window screenshot only after a separate one-shot local opt-in (10-minute consent); uploads use device-proof-authenticated grants bound to the live session/lease/fence, bounded R2 storage, checksum validation and a seven-day private retention. Tenant owners/admins can download artifacts. Canonical receipts include artifact evidence references.
- Mission Control owners/admins can preview the latest authorized PNG/JPEG evidence, browse older/newer recorded frames, and play the recorded screenshots in order. Preview verifies stored bytes against the recorded checksum and uses a private, no-store, sandboxed response. Playback is read-only and never replays or executes desktop actions.
- A signed release artifact and signed update path are not available. Do not distribute unsigned binaries as production updates.

## Build and focused verification

From the `smartaihub-platform` repository root:

```bash
corepack pnpm@10.4.1 --filter @smartsihub/runner-contracts test
corepack pnpm@10.4.1 --filter @smartaihub/saas-core exec vitest run src/smartsihubRunner/runnerRoutes.test.ts
corepack pnpm@10.4.1 --filter @smartaihub/saas-core exec vitest run src/smartsihubRunner/runnerActionPolicy.test.ts
corepack pnpm@10.4.1 --filter @smartaihub/saas-shell exec vitest run src/pages/RunnerControlPage.test.tsx src/pages/MissionControlLivePage.test.tsx
cargo fmt --all -- --check
cargo test -p smartsihub-runner-protocol -p smartsihub-runner-core -p smartsihub-runner-platform
cargo test -p smartsihub-runner-platform -p smartsihub-runner
node --check apps/smartsihub-runner/ui/runner.js
cargo test --manifest-path apps/smartsihub-runner/src-tauri/Cargo.toml receipt_tests::queues_a_stable_receipt_after_action_outcome_and_before_session_close
cargo test --manifest-path apps/smartsihub-runner/src-tauri/Cargo.toml receipt_tests::artifact_upload_consent_is_single_use_and_expires_at_its_deadline
cargo check -p smartsihub-runner
corepack pnpm@10.4.1 --filter @smartaihub/saas-core build
```

`build` runs Wrangler in `--dry-run` mode. Do not replace it with a deploy command. The Tauri package can be built with `corepack pnpm@10.4.1 --filter @smartsihub/runner-desktop build` on a host with Tauri's Linux packaging prerequisites; a successful compile is not a signed or supported release artifact.

## Development schema migration

The migration runner is pinned to `modular-debian-dev` and database `smartspec`. Migration `0001` commits the PostgreSQL enum label before `0002` creates procedures that cast to it; `0003` corrects the enrollment lookup return type; `0004` fixes event key-count validation for PostgreSQL. Review the migration digests first:

```bash
node apps/saas-core/scripts/migrate-smartsihub-runner.mjs --target modular-debian-dev --dry-run
```

After the migrations apply, the transaction-only Core/DB smoke can be rerun with `SMARTSIHUB_RUNNER_SCHEMA_MIGRATOR_URL` set to the local schema-owner URL:

```bash
corepack pnpm@10.4.1 --filter @smartaihub/saas-core db:smoke:smartsihub-runner
```

For a remote dev database, use the dedicated `modular_core_schema_migrator_dev` connection. For the local development database, the existing `smartspec` migration authority is supported only with `SMARTSIHUB_RUNNER_ALLOW_LOCAL_STANDARD_AUTHORITY=1`, explicit target `modular-debian-dev`, database `smartspec`, and a loopback URL. The runner verifies that this local authority is superuser with role-creation and schema-create rights before applying. Do not use Core auth credentials or production credentials for migration. The migration creates the scoped `smartsihub_runner_data_owner` as `NOLOGIN`; the Worker continues to connect as `modular_core_auth_dev` with procedure-only access.

### Applied development migration evidence (2026-12-18)

- Applied to `modular-debian-dev` / `smartspec` using the explicit loopback standard-authority mode.
- Ledger checksums: `0001_smartsihub_runner_runtime_type.sql` — `94da852e47359be428d10d54a0314fd24d7b709bb224741e98a4f56a0dc6c8a2`; `0002_smartsihub_runner_control_plane.sql` — `5c5c1aa7fb5389b6612523756d553b9e9a08434c4abddbee3b8c3bd2fd0d95cc`; `0003_fix_runner_enrollment_lookup_return_type.sql` — `e8c2b7dca66d59b6a1150c2e93b6d3bca77d4b9e862875e5609a61d22e91f1a8`.
- `0004_fix_runner_event_key_count.sql` — `255b7cee62fc4ee162ff581b91ef45600847b6302610e5c9dd9902a208522b3b`; replaces the invalid `jsonb_object_length` call with supported `jsonb_object_keys` validation.
- Follow-on migrations `0011_runner_receipt_read_model.sql` (`527a7077363d1d78a71e8a779a6454fe2d24d79fe6965ad786b6386fcc4e4bb5`), `0012_runner_artifact_upload_grants.sql` (`9132428eb91f5d283ccd5cb600b78a217f292eaadbdbc3be84909e53f7c79c7f`), `0013_runner_artifact_lease_revalidation.sql` (`ff1b6c5a40d02f7f35d6b087732b808fb346d936585355a183697468233ada7b`) and `0014_runner_artifact_retention_and_receipt_evidence.sql` (`ed6be0c4d5f456b00841d5b404ff0b3510c55639e164dc5613b281693f7156ea`) are applied. Migration 0014 separates short-lived upload authorization from seven-day retention, rejects expired downloads and projects uploaded artifact IDs into canonical receipts.
- Schema verification found all Runner tables and canonical job/attempt/event/outbox tables. `smartsihub_runner_data_owner` is `NOLOGIN`, and the Core dev role can execute all 14 Runner security-definer functions without direct profile-table reads.
- The rollback-only DB smoke passed with `appliedRunnerMigrations: 14`. It created a synthetic tenant and membership inside one transaction, then exercised enrollment, capability readiness, canonical job approval/lease claim, outbox publication ACK, artifact grant/upload finalization and idempotency, changed-digest rejection, stale-fence artifact rejection, artifact-linked receipt evidence, canonical event ACK/replay, receipt/timeline projection, cross-tenant denial and reconnect reconciliation. All fixtures rolled back.
- The smoke uses the actual SmartSIHub lease issuer and function-level Core role. It does not prove a deployed Worker/DO runtime, browser flow on aimarkethubs.com, or physical X11 stop/privacy/input behavior. Keep non-observe input capabilities disabled until their risk policy, exact grant, local confirmation and physical acceptance are complete.

## Enroll and revoke in development

1. Start the Modular Core development Worker only after the migration is applied and its environment points to `modular-debian-dev`.
2. Start the Tauri Runner on a supported Linux X11 desktop. Enrollment accepts only the configured development origin and stores no private key or bearer credential outside the OS keyring.
3. Open the displayed verification URL in the authenticated SmartSIHub development site, select a tenant where the signed-in account is owner/admin, check the device name, and enter the one-time code. Enrollment codes expire after ten minutes.
4. Confirm the Runner reports an active profile and a WSS connection. Only an owner/admin-approved `screen.observe` job can be dispatched; local observation consent and X11 availability are still required. To retain evidence, separately arm the one-shot artifact upload in the Runner UI before the next active-window capture. The UI states its 10-minute consent window and seven-day private retention. Durable events use `POST /api/v1/runner/profiles/:profileId/events/batch` (up to 100 events / 256 KiB) and receive ACKs only after the batch transaction commits.
5. Revoke through the tenant owner/admin profile route. A durable `revoked` response with `controlConnection: "disconnect_pending"` means the database revoke succeeded but the live socket close needs retry; repeat the same scoped DELETE until the response says `closed`.
6. Press `Ctrl+Alt+Shift+F12` from another application to stop locally. If the shortcut is unavailable, do not enable input capability. After Stop, explicitly re-consent to observation and press Resume before reconnecting.

Do not use the legacy `/api/runners/*` endpoints, legacy credentials, or `smartaihub.app` as a Runner endpoint.

## Rollback, upgrade and uninstall

- Migrations are additive. Do not drop the Runner tables, canonical job records, audit events, or migration ledger as an application rollback.
- To stop a development Runner, use its local Stop control, revoke its profile from the tenant owner/admin surface, and quit the process. Verify credentials are rejected before removing the desktop package.
- Signed upgrades and automated rollback are not implemented. Do not distribute unsigned binaries as production updates. For development, rebuild from a reviewed commit and retain the previous local package until the replacement is verified.
- Uninstall the desktop package through the host package manager. Remove keyring entries for the revoked development profile using the supported OS credential-store UI; retain server audit and job records according to their existing retention policy.
- Do not delete active or rollback source worktrees as part of Runner uninstall.

## Acceptance gates before enabling actions

The control plane's observe-only path has migration, tenant-isolation, lease/fencing, durable event, artifact checksum and receipt projection coverage. Mission Control includes owner/admin-only preview and read-only playback/browsing of saved PNG/JPEG frames. The conservative risk classifier and exact-action grant factory are implemented, but their proposal/approval API and native local confirmation are still open. Metadata-based private-window and local WM_CLASS blocking are implemented, but the desktop still needs physical X11 tests for actual privacy/focus behavior, global stop and input release before input capabilities can be advertised. Signed updates and live aimarkethubs integration remain open. Artifact producer and owner/admin approval panel are implemented.

## Legacy Boundary

This runbook applies only to the new `smartaihub-platform` SmartSIHub Runner. Do not install, retarget, extend, or use the current legacy Runner service or `smartaihub.app` credentials and routes. Compatibility, if needed, belongs in a separately reviewed adapter contract.
