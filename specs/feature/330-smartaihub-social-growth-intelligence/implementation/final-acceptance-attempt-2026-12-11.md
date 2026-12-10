# SPEC-330 final acceptance attempt

- Feature source SHA: `6c09fc0789a755513fae825f50561142a5df5cf9`
- Target: `legacy-debian-dev` — `https://smartaihub.app` — Debian `smartspec-web.service` on port `3000`
- Release: `smartspec-web-6c09fc0789a755513fae825f50561142a5df5cf9-aa56692196a7` (generation `902`)
- Artifact digest: `sha256:5cd083335cf2dfeeec3062cdf5fea2a2bad3ac5b11a4636e7683c2228b8e7fd5`

## Release verification

- The canonical build completed for the exact feature source SHA.
- Release status reports the web service and Node worker on `6c09fc0789a755513fae825f50561142a5df5cf9`, with `target_matches_release: true` and `is_current_canonical: true` at verification time.
- Runtime health returned HTTP 200; anonymous diagnostics returned HTTP 403.
- Public `https://smartaihub.app/healthz` returned HTTP 200.

## Authenticated browser acceptance

One final browser acceptance round was attempted after the release. It stopped before page navigation because the selected Orca computer sidecar exited with code `1`; the subsequent app-list request reported that the sidecar queue was invalidated. The permission query reported both accessibility and screenshots as `unsupported` on this Linux session. No authenticated DEV page, real-data UI, responsive layout, or screenshot was observed.

The browser provider was not retried and no credentials or 2FA settings were changed. HTTP health and matching release revisions are runtime evidence only; they do not satisfy authenticated UI acceptance. Keep the nine affected requirements `VALIDATION_PENDING` until a valid authorized session and functioning browser provider are available for the final real-data check.

No production data, paid video generation, publishing action, or development migration was changed during this acceptance attempt.
