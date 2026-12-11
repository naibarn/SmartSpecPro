# Social Growth daily planning and per-day approval — 2026-12-11

## Implemented behavior

- The per-Page daily preparation limit accepts and persists values from 0 through 10. Migration `0479_social_growth_preparation_limit_10` updates the database constraint.
- Daily product choices are ranked from the Page's top 10 observed hashtags and active Page × Product terms. Unmatched catalog items are excluded; a day with too few relevant products shows a coverage gap and a product-search next step.
- Each planned day follows the saved count, reconciles existing work, and carries only product-linked story or character context. Missing evidence remains explicitly unassigned.
- Approval is scoped to one Page, plan, and date. It rechecks product fit, controls, existing work, and daily limits, then starts or reuses the existing Auto Review run for each eligible action with an idempotency key.

## Verification

- Focused Social Growth Vitest selection passed: 7 files, 57 tests. This includes count persistence/UI, hashtag matching and exclusion, daily plan coverage, per-day approval, Auto Review context, automation limits, and page rendering.
- Development migration runner applied `0479_social_growth_preparation_limit_10` to database `smartspec`; readback confirmed the Page preparation limit check accepts 0–10 and the canonical migration receipt succeeded.
- `git diff --check` and the task-scoped changed-path secret/conflict scan passed before integration.

## Integrated development deployment

- Canonical source: `2cb9efc5a730febb7ddfb2e9923d9589eccf6397` on `refs/heads/main`.
- Target: `legacy-debian-dev` — `https://smartaihub.app`, Debian `smartspec-web.service` and `smartspec-node-worker.service`.
- Release: `smartspec-web-2cb9efc5a730febb7ddfb2e9923d9589eccf6397-b5bdb8519b45`, generation 918, `DEPLOYED_VERIFIED`.
- Both runtime revisions match the canonical source. Controller health returned HTTP 200; anonymous diagnostics returned HTTP 403 as expected. `pnpm run release:status` reported `is_current_canonical=true`, `runtime_target_available=true`, and `target_matches_release=true`; the public `/health` endpoint returned HTTP 200 and the web service is active.
- Artifact digest: `sha256:6db574c52ecd9146e73e2497152910bffbcded73230f779970c2f8acaab60689`.
- Immutable deployment receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-2cb9efc5a730febb7ddfb2e9923d9589eccf6397-b5bdb8519b45-918.json`.

## Acceptance boundary

No browser session, authenticated real-tenant page, clipboard interaction, screenshot, content publication, or paid media job was used for this checkpoint. The single consolidated authenticated browser acceptance round remains pending for the end of SPEC-330, including saved count after reload, hashtag/product alignment, daily approval, and Auto Review linkage.

## Exact-source follow-up — 2026-12-11

- Follow-up source: `0f92fad46bce051f16ae83d3dd8963be76117186`, integrated into canonical `main` at `c0ce16a20bcdc822b0809dc55c5678a173088867`.
- Two focused Social Growth selections passed against the current canonical source: 9 files, 75 tests total (5 files / 55 tests plus 4 files / 20 tests). Coverage includes daily top-up to the configured count, product fit/opportunity fields, avoiding duplicate same-day product actions, selected-item and approve-all UI behavior, tenant scope, Auto Review context, and start/reuse.
- Release generation 919 (`smartspec-web-c0ce16a20bcdc822b0809dc55c5678a173088867-5f6a319ec23a`) is `DEPLOYED_VERIFIED` for `legacy-debian-dev` / `https://smartaihub.app`. Web and Node worker revisions match `c0ce16a20bcdc822b0809dc55c5678a173088867`; artifact digest is `sha256:5f7f61957b3bedce2b7959136d0d97fef795d1a2ecc1ee7ff92c3ff9ae70ee3c`; release status reports `target_matches_release=true` and `is_current_canonical=true`.
- Public `/healthz` returned HTTP 200 and the deploy health check reported healthy. API smoke reached 12/12 routes with no server errors. Authenticated browser/UI acceptance remains pending for the single final round; this follow-up did not publish content or start paid media work.
