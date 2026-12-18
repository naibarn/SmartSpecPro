# SSIH-ADR-004: Local development migration authority

| Field | Value |
| --- | --- |
| ADR ID | `SSIH-ADR-004` |
| Status | Accepted |
| Date | 2026-12-18 |
| Related spec | `SSIH-SPEC-001` |
| Owner | SmartSIHub Platform |

## Context

The local `modular-debian-dev` database uses the existing `smartspec` database contract. Its Core runtime login is intentionally unable to create schema or roles. Requiring a separate login migration role for routine local development had made the additive Runner migrations unusable even though the standard local development migration authority was available.

## Decision

- Permit the migration runner's standard database authority only for explicit target `modular-debian-dev`, database `smartspec`, a loopback connection URL, and the opt-in `SMARTSIHUB_RUNNER_ALLOW_LOCAL_STANDARD_AUTHORITY=1`.
- Before applying, verify that the connected `smartspec` role is superuser and has role-creation and `public` schema-create rights. Continue to support the dedicated `modular_core_schema_migrator_dev` connection for remote development databases.
- Create `smartsihub_runner_data_owner` inside the additive migration as `NOLOGIN`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, and `NOINHERIT`. Grant the Core runtime role only the narrowly scoped procedure execution privileges required by the Runner API.
- Do not allow this local authority mode for production or non-loopback endpoints. Production migration authority and deployment remain separate.
- Keep dispatch disabled until canonical job/outbox/event transaction acceptance is proven, even after the schema migration succeeds.

## Consequences

- Routine local development migrations use the existing database contract without weakening the Core runtime role.
- The Runner data-owner role is created by its migration instead of requiring manual role provisioning.
- Migration success proves schema and function availability only; it does not prove job dispatch, event ACK, tenant isolation, or desktop acceptance.

## Legacy Boundary

This decision applies only to the new SmartSIHub Runner schema in `smartaihub-platform`. Do not use the legacy app's migration logic, credentials, database authority, or schema as a substitute for the SmartSIHub target contract.
