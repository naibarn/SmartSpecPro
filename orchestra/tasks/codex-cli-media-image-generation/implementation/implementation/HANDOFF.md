# Deep Implement — Live HandOff

Generated from `deep_implement_config.json`. Read this at any time;
on resume, reconcile recorded SHA values with Git/PR state.

- State generation: `44`
- Updated (UTC): `2026-12-28T12:38:49.330555+00:00`
- Sections source: `/mnt/SmartSpecDev/projects/SmartSpecPro/orchestra/tasks/codex-cli-media-image-generation/implementation/sections`
- Target checkout: `/mnt/SmartSpecDev/projects/SmartSpecPro/orchestra/tasks/codex-cli-media-image-generation/implementation`
- Worktree: `/mnt/SmartSpecDev/projects/SmartSpecPro`
- Latest recorded merged Main SHA: `f7a93bcb5798a780a89732a10b9cda5016b38440`
- Outcome: `NOT_ACCEPTED`
- Active section: `section-04-image-generation-stability`
- Next action: Open /admin/desktop-host from any authenticated browser. The deployed Runner area now separates Linux Server remote management, Windows/macOS download-and-run setup, and administrator Build / Publish. In Build / Publish, create and sync the signed Linux x64 local_device CLI release 0.2.44-dev.8 from ref 904cc3323deb97f2b65a3a5e685d0075422e640b. Then open Linux Server, select the connected Debian Runner currently on 0.2.44-dev.6, request its rollback-safe update, and verify version 0.2.44-dev.8, control-channel readiness, existing image tasks, and Media History. The current session has no authenticated SmartAIHub browser context, so release build/sync and update request remain pending.

## Sections

| Section | Stage | Owner/session | Worktree | Local checkpoint | Merged Main | Next action |
| --- | --- | --- | --- | --- | --- | --- |
| section-01-runner-image-operation | checkpointed | codex-cli-runner-wss-interleave-20261211 | /mnt/SmartSpecDev/projects/SmartSpecPro | 21897ca5d5678fc00166080ca52ea6c4aeca89fc | 21897ca5d5678fc00166080ca52ea6c4aeca89fc | Publish a signed Linux local_device Runner artifact from integrated Main 21897ca5d5678fc00166080ca52ea6c4aeca89fc, install and start it on legacy-debian-dev, then verify the control channel, Codex image execution, and Media History for existing queued tasks. |
| section-02-canonical-job-and-media-task-bridge | checkpointed | — | — | aa0ad62c62f5bcfd959d58f3491fcc3c48606800 | a7ec787514ea9dd72263a9db78ea976488a2d41e | Use the signed Runner release path to update and start an authorized server Runner, then confirm Codex authentication and the media-image contract before inviting user image-generation testing. |
| section-03-catalog-readiness-and-selector-coverage | checkpointed | codex-cli-media-live-deploy-20261211 | /mnt/SmartSpecDev/projects/SmartSpecPro | 1a645cafe411a84eb5f717056a37ffd344b18d43 | f78232637642bd978fcd61c3e8b7de873e00029c | Catalog fix is deployed on legacy-debian-dev; the live image selector returns codex-cli-image-generation. A real Runner image completed, passed PNG validation, and is visible through Media History. Have the user refresh Auto Review and confirm the Codex option is present; track the pending media_task_artifacts asset registration separately. |
| section-04-image-generation-stability | checkpointed | codex-cli-image-display-fix-20261228 | /mnt/SmartSpecDev/projects/SmartSpecPro | 5ba76f745505205bd2dc22b9f9e190ba2c750e06 | f7a93bcb5798a780a89732a10b9cda5016b38440 | Open /admin/desktop-host from any authenticated browser. The deployed Runner area now separates Linux Server remote management, Windows/macOS download-and-run setup, and administrator Build / Publish. In Build / Publish, create and sync the signed Linux x64 local_device CLI release 0.2.44-dev.8 from ref 904cc3323deb97f2b65a3a5e685d0075422e640b. Then open Linux Server, select the connected Debian Runner currently on 0.2.44-dev.6, request its rollback-safe update, and verify version 0.2.44-dev.8, control-channel readiness, existing image tasks, and Media History. The current session has no authenticated SmartAIHub browser context, so release build/sync and update request remain pending. |

## Open gaps / blockers (not automatic merge blockers)

- Runner user service remains active, but logs showed intermittent pairing relay errors (502/530) and a WSS reset on 2026-12-12. Verify connection recovery after the authenticated update and investigate further if these transport errors recur.
- Verified on 2026-12-12: smartaihub-runner.service is active, but /home/dev/.local/bin/smartaihub-runner version reports 0.2.44-dev.6. The published 0.2.44-dev.7 is not installed; the internal catalog exposes stable 0.2.44-dev.4 and beta is empty. Do not claim the duplicate-envelope fix is live until signed 0.2.44-dev.8 is imported and the rollback-safe update confirms the new version.
- The captured failed job reports RUNNER_COMMAND_OUT_OF_ORDER, but that code alone does not prove whether this envelope was an exact duplicate or a genuinely older sequence. The fix now ignores exact duplicates; runtime proof is pending. If the error recurs after Runner 0.2.44-dev.8 is installed, compare server envelope sequence with Runner last_remote_sequence and correct producer ordering if it is a true out-of-order command.
- GitHub workflow 48973457814 published signed Runner 0.2.44-dev.8 directly, without creating a runner_release_builds record. The server sync endpoint requires that build ID, so this release cannot be imported from the existing direct workflow record. An authenticated admin must launch the Linux local_device CLI publish from /admin/desktop-host → Runner Release Control for version/release ID 0.2.44-dev.8 and ref 904cc3323deb97f2b65a3a5e685d0075422e640b; the importer registers assets in the internal stable channel, even though the GitHub release is marked prerelease. The signed artifact itself is already published and verified; runtime update remains pending.
- Vertical Drama now registers completed Codex image outputs into media_assets during character settlement; the generic media_task_artifacts r2_status projection remains pending and is separate follow-up work.

## Resume

1. Read this file and `deep_implement_config.json`.
2. Check current Git HEAD, actual commits, worktree ownership and PR merge status.
3. Recover any committed-but-unrecorded or merged-but-unrecorded work before replaying.
4. Continue the next incomplete step; do not reset dirty files or re-open merged PRs.
