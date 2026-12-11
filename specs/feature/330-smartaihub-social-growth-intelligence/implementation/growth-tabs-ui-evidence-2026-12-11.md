# SPEC-330 Social Growth tab navigation evidence

- Source and integrated Main SHA: `0c5f3e33c89683f7dae9404c2914b90a8915661a`
- Verification time: 2026-12-11, Asia/Bangkok
- Scope: reorganized `/social/growth` into six focused tabs while retaining the existing Page selector, actions, and state.

## UI sections

- Overview: cross-Page readiness and upcoming coverage.
- Page & DNA: source readiness, analytics, Page DNA, and growth strategy.
- Products & keywords: inventory, product recommendations, keyword research, and Companion handoff.
- Content plan: coverage and daily actions.
- Automation: opt-in preparation settings, limits, and failure guidance.
- Content history: prior content and age-window performance.

English and Thai labels/descriptions are present. The tab list uses the existing Astryx TabList/Tab components, has accessible tab/panel relationships, and supports horizontal overflow. When Page data fails, the selected Page-specific panel shows a localized retry action.

## Verification

- Focused Social Growth and locale parity selection: 2 files, 31 tests passed.
- Prettier check passed for the four changed UI/locale files.
- `git diff --check` passed for those files.
- No browser or authenticated user session was used; this remains for the one final acceptance round requested by the user.

## Development deployment

- Target: `legacy-debian-dev` / `https://smartaihub.app` / Debian `smartspec-web.service` on port 3000.
- Release: `smartspec-web-0c5f3e33c89683f7dae9404c2914b90a8915661a-f3adf97e65e2`, generation 904.
- Controller result: `DEPLOYED_VERIFIED`; web and Node worker both report source revision `0c5f3e33c89683f7dae9404c2914b90a8915661a`; runtime health HTTP 200; anonymous diagnostics HTTP 403.
- Artifact digest: `sha256:72038d791406e652e99458b0b08de2cd898c0bd4c8e563cadfb2a9cef004d193`.
- Deployment receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-0c5f3e33c89683f7dae9404c2914b90a8915661a-f3adf97e65e2-904.json`.

## Remaining acceptance

The deployed build and component regression checks do not prove authenticated Page data or visual behavior in a real browser. Keep the existing browser, responsive, and screenshot acceptance requirements pending until the single final browser round.
