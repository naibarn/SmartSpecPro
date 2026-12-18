# SmartSIHub Interactive Runner implementation runbook

This runbook covers development operations for `SSIH-SPEC-001`. It does not authorize a production release. The development test target is `modular-debian-dev` / `https://aimarkethubs.com`; production remains `modular-cloudflare-prod` / `https://smartsihub.com` and is not configured by this runbook.

## Current implementation state

- Core enrollment, tenant approval, device proof, credential rotation, capability, heartbeat, event, profile revocation and quarantined job admission routes are present under `apps/saas-core/src/smartsihubRunner/`.
- Tauri stores signing keys and credentials in the OS keyring only. Linux X11 active-window preview is on-demand and opt-in. `Ctrl+Alt+Shift+F12` and the local Stop button stop the Runner, revoke observation consent and close WSS; Resume requires fresh consent. Modifier release is handled after stop and input errors. Physical shortcut/release behavior has not been verified on an X11 desktop. The input adapter is not advertised as a capability.
- Credential rotation persists a pending marker in the OS keyring before the request. The previous credential remains acceptable only until its original expiry (normally at most two minutes after rotation starts) so a lost response can be retried with device proof.
- WSS currently establishes authenticated presence and ping/pong only. It does not deliver commands.
- Job creation writes canonical job/attempt/three initial events/quarantined outbox records. A rollback-only Core-role DB smoke verified enrollment approval/exchange, capabilities, job admission/replay, job-event ACK under a synthetic matching lease, exact duplicate, changed-payload conflict, malformed-event rejection and stale-fence rejection. The smoke rolls back all fixture rows; it does not verify a live Worker lease issuer or command dispatcher.
- No release artifact, signed update path, Mission Control receipt view, or artifact upload grant flow is available yet.

## Build and focused verification

From the `smartaihub-platform` repository root:

```bash
corepack pnpm@10.4.1 --filter @smartsihub/runner-contracts test
corepack pnpm@10.4.1 --filter @smartaihub/saas-core exec vitest run src/smartsihubRunner/runnerRoutes.test.ts
cargo fmt --all -- --check
cargo test -p smartsihub-runner-protocol -p smartsihub-runner-core -p smartsihub-runner-platform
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
- Schema verification found all Runner tables and canonical job/attempt/event/outbox tables. `smartsihub_runner_data_owner` is `NOLOGIN`, and the Core dev role can execute all 14 Runner security-definer functions without direct profile-table reads.
- `apps/saas-core/scripts/smoke-smartsihub-runner-db.mjs --target modular-debian-dev --rollback-only` passed against the configured local database. It created a synthetic tenant and membership inside one transaction, then switched to `modular_core_auth_dev` for enrollment approval/exchange, capability snapshot, canonical job admission/replay, job-event ACK with a synthetic matching lease, exact duplicate, changed-payload conflict, malformed-event rejection and stale-fence rejection. It verified the synthetic tenant, membership, profile, challenge and job all disappeared after rollback.
- The smoke simulates the canonical lease columns as the local schema owner; it proves append validation and replay behavior only. Keep dispatch and input capabilities disabled until a real canonical Worker lease/fencing issuer, live HTTP/event ACK, action grant/approval, desktop safety and command-path acceptance pass.

## Enroll and revoke in development

1. Start the Modular Core development Worker only after the migration is applied and its environment points to `modular-debian-dev`.
2. Start the Tauri Runner on a supported Linux X11 desktop. Enrollment accepts only the configured development origin and stores no private key or bearer credential outside the OS keyring.
3. Open the displayed verification URL in the authenticated SmartSIHub development site, select a tenant where the signed-in account is owner/admin, check the device name, and enter the one-time code. Enrollment codes expire after ten minutes.
4. Confirm the Runner reports an active profile and a WSS presence connection. Current WSS proves presence only; it cannot execute jobs. Durable events use `POST /api/v1/runner/profiles/:profileId/events/batch` (up to 100 events / 256 KiB) and receive ACKs only after the batch transaction commits.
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

The control plane must pass migration application, cross-tenant route tests, canonical job/outbox transaction tests, lease/fencing tests, durable event ACK/replay tests, and revocation/reconnect tests. The desktop must pass X11 physical-device tests for observation freshness, input release, local confirmation, global stop, physical takeover and ambiguous outcome recovery. Artifact grants, upload/checksum tests, signed updates and Mission Control receipt presentation remain separate gates. Until all command-path gates pass, keep the WSS command path and advertised input capability disabled.

## Legacy Boundary

This runbook applies only to the new `smartaihub-platform` SmartSIHub Runner. Do not install, retarget, extend, or use the current legacy Runner service or `smartaihub.app` credentials and routes. Compatibility, if needed, belongs in a separately reviewed adapter contract.
