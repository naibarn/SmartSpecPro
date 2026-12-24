# Deployment evidence — 2026-12-24

- Result: `DEPLOYED_VERIFIED`
- Logical environment: development
- Target: `legacy-debian-dev` (`https://smartaihub.app`)
- Source revision: `31cc6fb07355d3c99d316c1ad9ce764fed33ab6b`
- Release: `smartspec-web-31cc6fb07355d3c99d316c1ad9ce764fed33ab6b-83ba2b346923`
- Artifact digest: `sha256:ebe40580335caec1ce3c2ba52627d3f3e5a1e93b03fe34a5061f8d445f35f233`
- Deployed at: `2026-12-24T03:59:40.713756+00:00` (UTC)
- Release receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-31cc6fb07355d3c99d316c1ad9ce764fed33ab6b-83ba2b346923-1177.json`

## Runtime verification

- `smartspec-web.service`: `HEALTHY`, runtime revision matches the source SHA.
- `smartspec-node-worker.service`: running on the same source revision and target.
- Release controller health: HTTP 200; anonymous diagnostics: HTTP 403.
- Public `https://smartaihub.app` health check: HTTP 200 in 77 ms; TLS valid; no health-check issues.
- API smoke check: 12 routes reachable, 0 server errors, average response 86 ms.
- Smoke tool reported two site-level observations during this run: `/api/health` has no CORS header and `/404-test-page` returns the app shell with HTTP 200. These do not block service health and were not changed in this deployment.

The deployment confirms runtime availability. SPEC acceptance still requires a live provider/render review for visual continuity, face/product clearance, legibility, and narration sync.
