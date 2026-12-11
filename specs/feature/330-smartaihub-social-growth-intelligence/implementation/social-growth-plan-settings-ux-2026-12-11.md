# Social Growth plan, automation settings, and keyword UX

## Integrated source and development release

- Source and canonical main SHA: `f4e52f34995cf104f316a1ce8169eacf04709e17`.
- Target: `legacy-debian-dev` / `https://smartaihub.app` / Debian `smartspec-web.service` on port 3000.
- Release ID: `smartspec-web-f4e52f34995cf104f316a1ce8169eacf04709e17-d6186e35b3cf`, generation 913.
- Runtime receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-f4e52f34995cf104f316a1ce8169eacf04709e17-d6186e35b3cf-913.json`.
- Release controller: `DEPLOYED_VERIFIED`; web and Node worker report the same source SHA; health is HTTP 200 and anonymous diagnostics is HTTP 403.
- `pnpm run release:status` confirms the runtime revision equals current canonical main and the target matches the release.
- Build completed from an immutable canonical source. No Social Growth migration was added or applied.

## Changes

- Reconciled daily-plan creation, active action linking, recommendation events, and audit recording in one database transaction so a failed write cannot leave a partial plan that blocks an idempotent retry.
- Added clearer plan copy explaining that the plan contains recommendations and status counts, and does not create videos or publish posts. Load/generation errors now provide a reload action and a clear escalation instruction.
- Automation settings now show whether saved per-Page settings were loaded or defaults are being shown. Saving immediately applies the server response, then reloads the persisted record; load and save failures have explicit messages. Automation cannot be enabled unless content preparation and both daily limits are configured.
- Replaced keyword multi-select/copy with a copy action at the end of each recommendation row. The copied search term removes leading whitespace and `#` characters.
- Translated recognized Social Post statuses into readable labels and distinguish missing verified source data from numeric zero.

## Verification and deferred acceptance

- `git diff --check` passed before integration.
- TypeScript `transpileModule` syntax checks passed for `SocialGrowth.tsx`, `automation.ts`, and `dailyPlanning.ts`; Thai and English locale JSON parsed successfully.
- Canonical immutable web build completed successfully. The build reported existing large JavaScript chunk warnings; no build error occurred.
- Release controller verified the deployed source SHA and service health. Post-release web and Node-worker logs had no matching Social Growth errors during the inspected interval; there was no authenticated request in that interval, so this is not evidence of page-level acceptance.
- No automated test suite, browser session, authenticated real-user workflow, or screenshot review was run. Those checks remain for the requested single final verification round.
- No Social post was published and no paid video job was created.

## Final-round checks

1. Generate a daily plan for a Page with current product and coverage data; confirm a retry after an interrupted request does not duplicate actions.
2. Save Page automation settings, switch tabs or reload the Page, and confirm the saved values and saved/default message are restored.
3. Copy individual keyword recommendations, including one beginning with `#`, and confirm the clipboard contains no leading `#`.
4. Review the readable plan, product-load error, and post-history status labels on authenticated real data at desktop and responsive widths.
