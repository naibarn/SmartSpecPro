# Deployment evidence — staged prompt recovery stability fix — 2026-12-24

- Result: `DEPLOYED_VERIFIED`
- Logical environment: development
- Target: `legacy-debian-dev` (`https://smartaihub.app`)
- Source revision: `f2f751a6778d8caa3f6ca915f2fb2105cd578707`
- Release: `smartspec-web-f2f751a6778d8caa3f6ca915f2fb2105cd578707-6d21ab851cf4`
- Artifact digest: `sha256:83ed3eb11398cc12026df40859b8aa90649b1a95cf94ec5d82a12b6a18df6e82`
- Deployed at: `2026-12-24T07:13:09.350001+00:00` (UTC)
- Release receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-f2f751a6778d8caa3f6ca915f2fb2105cd578707-6d21ab851cf4-1178.json`

## Runtime verification

- `smartspec-web.service`: `HEALTHY`, runtime revision matches the source SHA.
- `smartspec-node-worker.service`: active on the same source revision and target.
- Release status: `is_current_canonical=true`, `target_matches_release=true`.
- Public checks: `/`, `/healthz`, and `/api/health` returned HTTP 200; average response time was about 253 ms.
- `/healthz` returned `application/json` in about 263 ms.

## Recovery observation

A read-only check after deployment showed the previously affected run's continuation at `video_prompts`, status `running`, with its prior error cleared. No provider job was manually restarted during this fix.

The deployment verifies runtime availability and the recovery path. Live provider/render review for the mixed insert and mascot remains open.
