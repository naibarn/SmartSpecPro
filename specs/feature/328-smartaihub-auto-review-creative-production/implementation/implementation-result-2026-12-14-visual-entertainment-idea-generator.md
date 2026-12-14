# Visual Entertainment idea generator

## Scope

Added an optional LLM-powered idea generator to the Visual Entertainment setup.
Each request returns three fresh story ideas in the selected Thai or English
language. The prompt uses the current topic, selected creative formats and
narrative dynamics, freeform guidance, selected character names/roles/descriptors,
and optional server-authorized product context. Product context is explicitly
inspirational and cannot turn the result into a review or sales pitch.

Selecting a result fills the editable story topic, maps matching format/dynamic
labels to their checkboxes, and carries custom format/dynamic guidance into the
existing story planner. The new `visual-entertainment-idea-generator` Skill
keeps the supplied labels open-ended and does not require a fixed number of plot
turns or story beats.

## Integrated source

- Initial implementation commit: `190390be7963a334089b6896061b826af04cca1c`.
- Corrected UI placement commit: `4b0a1e463cd5e801b4e5ff1c3ded5a11a2cbb537`.
- Both commits are reachable from `origin/main`; the latter contains the final
  implementation. The first release build caught a malformed UI hunk in the
  initial commit and stopped before promotion. The UI was corrected, the exact
  corrected source passed the subsequent build, and no runtime change occurred
  during the failed attempt.

## Verification and deployment

- TypeScript syntax transpile passed for the UI, router, and idea-generation
  service; the exact corrected UI file in the final commit was transpiled again.
- `git diff --check` passed for the task-owned code.
- Root installed Skill mirror verification passed.
- No automated tests or authenticated LLM generation were run.
- Canonical Linux build passed for `4b0a1e463cd5e801b4e5ff1c3ded5a11a2cbb537`.
- Deployed to `legacy-debian-dev` (`smartaihub.app`) as generation 993. Release
  receipt:
  `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-4b0a1e463cd5e801b4e5ff1c3ded5a11a2cbb537-df99e13ab0bc-993.json`.
- Artifact digest: `sha256:57da207a2d16f16be8a7d002615f026fa082e9d07440efd8dfc4b9143c2261d1`.
- Release controller reported `DEPLOYED_VERIFIED`; web and Node worker both
  report source revision `4b0a1e463cd5e801b4e5ff1c3ded5a11a2cbb537`, and
  runtime health returned HTTP 200.
- Public `/login` and the deployed
  `MarketplaceCaptureProductDetail-9bMod2LQ.js` asset returned HTTP 200. The
  delivered asset includes the Thai and English idea-generator button labels.

## Remaining acceptance

Have an authenticated user press the idea-generation button, confirm the LLM
returns three distinct story-first ideas in the selected language, and select
one to verify its topic, format, narrative dynamics, and character guidance
reach the existing planner. Keep provider-generated story and playable-video
acceptance open until inspected.
