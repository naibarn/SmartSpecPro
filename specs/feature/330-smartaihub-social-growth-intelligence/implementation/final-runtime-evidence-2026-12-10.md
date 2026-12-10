# SPEC-330 Runtime and Verification Evidence — 2026-12-10/11

## Integrated implementation

- Canonical implementation SHA: `3a003a3ef8a1ec82cededaf0c85d6c4ac089f0a0` on `refs/heads/main` and `origin/main`.
- Sections 01–09 are implemented and integrated. Section 10 implementation/deployment checks are complete; authenticated browser acceptance is still pending.
- The final code review found an optional-source failure gap: absent `social_page_analytics_daily` or `social_post_analytics_snapshots` tables/columns could fail the Growth read. The service now degrades only on PostgreSQL missing-relation/column errors, reports the affected source in the API/UI, and lets unrelated database errors propagate.
- This follow-up is additive and backward compatible. No schema or production-pipeline change was needed. Development migrations `0472`–`0475` remain applied and verified in the configured `smartspec` database.

## Focused verification

- Social Growth/Vitest selection: **10 files / 43 tests passed** at SHA `3a003a3ef8a1ec82cededaf0c85d6c4ac089f0a0`.
- Companion handoff bridge: **1 file / 2 tests passed** at the same SHA. Combined focused evidence: **11 files / 45 tests passed**.
- Covered boundaries include unknown-versus-zero analytics, tenant Page access, missing optional source SQL states, product exclusions and suitability, deterministic daily actions and work reconciliation, Auto Review compatibility, automation scope/budget, post-age metrics, and the unavailable-source UI warning.
- `pnpm --filter @smartspec/web exec drizzle-kit check` passed. Repository-wide `npm run typecheck` was not run, per the repository resource policy.
- The Vite build passed. It emitted the existing large JavaScript chunk warning.

## Development deployment

- Target: `legacy-debian-dev` — `https://smartaihub.app`, Debian `smartspec-web.service`, port 3000.
- Release status: `DEPLOYED_VERIFIED`; source SHA: `3a003a3ef8a1ec82cededaf0c85d6c4ac089f0a0`.
- Artifact digest: `sha256:f6898a4b357f357e2958f643ea18a476c5f7df13d4013c08e151471e540d4971`.
- Release ID: `smartspec-web-3a003a3ef8a1ec82cededaf0c85d6c4ac089f0a0-30f038e5361b`.
- Deployment receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-3a003a3ef8a1ec82cededaf0c85d6c4ac089f0a0-30f038e5361b-900.json`.
- Runtime controller reported web health HTTP 200, anonymous diagnostics HTTP 403, and matching web/Node-worker revisions at `3a003a3ef8a1ec82cededaf0c85d6c4ac089f0a0`. Public `https://smartaihub.app/healthz` returned HTTP 200.
- No Cloudflare artifact or Worker was deployed.

## Final authenticated browser acceptance

- One consolidated browser acceptance attempt was made after Sections 01–09 and the first full deployment. `orca-ide computer capabilities --json` failed before page navigation because the computer sidecar exited with code 1.
- The configured DEV admin password did not match the enabled account, and that account requires 2FA; the configured guard identity has no DEV user row. No credentials or 2FA settings were changed or bypassed.
- The follow-up optional-source fix was implemented and deployed at SHA `3a003a3ef8a1ec82cededaf0c85d6c4ac089f0a0`. The same browser provider remained unavailable, so no second browser attempt was made. Authenticated real-tenant UI/tRPC inspection and screenshots remain unavailable.
- No user content was published and no paid video job was created.

## Requirement state and next action

- At the time of this evidence, the canonical ledger has **25 PASS**, **47 PARTIAL**, **0 OPEN**, and **7 VALIDATION_PENDING** rows. PARTIAL rows have concrete implementation/source evidence but still lack one or more criterion-level service/integration proofs; the seven pending rows require authenticated real-DEV UI/API evidence.
- Implementation phases are complete, but SPEC-330 is **not accepted** and `completion_eligible` remains false.
- Resume with the existing `section-10-final-validation-and-acceptance` WorkUnit. First close criterion-level automated evidence gaps from source and test fixtures; then perform one authenticated real-data UI/API and screenshot round when both an authorized DEV session and a functioning computer/browser provider are available. Preserve the credentials/2FA boundary.
