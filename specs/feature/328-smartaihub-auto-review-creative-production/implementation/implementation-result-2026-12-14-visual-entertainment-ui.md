# 2026-12-14 — Visual Entertainment UI and story guidance

- Integrated source: `ffd4c08039c81e13bc4ef020c1303b3e929e6a2b` on `main`.
- Visual Entertainment now presents open Creative Formats and Narrative Dynamics guidance, story-first emotion labels, and creative presets. Product-review format and review-structure controls are hidden for this mode and their stale values are omitted from the creation request.
- Character controls use story-first language, allow model-created human or non-human characters, preserve Drama Universe references, and avoid default presenter demographics for Visual Entertainment.
- The story planner and staged prompt routing receive Visual Entertainment-specific instructions that keep product presence optional and permit flexible story direction without fixed event or twist counts.
- Verification: staged TypeScript syntax transpile passed for 7 source files; `git diff --check` passed. No automated tests or authenticated UI/sample-generation review were run in this task.
- Development deployment: `legacy-debian-dev`, release `smartspec-web-ffd4c08039c81e13bc4ef020c1303b3e929e6a2b-3d4445464268`, artifact digest `sha256:a41f99b37dee1bde163e4d820eef0e474df94d5714695a6febf8820cc69d3832`. Receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-ffd4c08039c81e13bc4ef020c1303b3e929e6a2b-3d4445464268-972.json`.
- Runtime verification: controller reported `DEPLOYED_VERIFIED`; web and Node worker report source revision `ffd4c08039c81e13bc4ef020c1303b3e929e6a2b`; `smartspec-web.service` is healthy and public `https://smartaihub.app/health` and `/` returned HTTP 200.
- Remaining acceptance: authenticated Visual Entertainment creation/UI review and playable creative sample generation/inspection remain pending. SPEC-328 requirements AC-15 through AC-19, REQ-F43A30CE5367, and REQ-8E951DC6AB09 remain unresolved until that evidence exists.
