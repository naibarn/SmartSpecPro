# Deep Implement — Live HandOff

Generated from `deep_implement_config.json`. Read this at any time;
on resume, reconcile recorded SHA values with Git/PR state.

- State generation: `43`
- Updated (UTC): `2026-12-28T06:50:07.590853+00:00`
- Sections source: `/mnt/SmartSpecDev/projects/SmartSpecPro/orchestra/tasks/codex-cli-media-image-generation/implementation/sections`
- Target checkout: `/mnt/SmartSpecDev/projects/SmartSpecPro/orchestra/tasks/codex-cli-media-image-generation/implementation`
- Worktree: `/mnt/SmartSpecDev/projects/SmartSpecPro`
- Latest recorded merged Main SHA: `13246208155d2f6674b08be55886b47dd59a6fdb`
- Outcome: `NOT_ACCEPTED`
- Active section: `section-04-image-generation-stability`
- Next action: Two Codex media tasks created 2026-12-28 at 06:39 UTC failed RUNNER_MEDIA_IMAGE_OUTPUT_AMBIGUOUS within six seconds. The active Debian Runner is 0.2.44-dev.6; the live Linux local_device catalog has only stable 0.2.44-dev.4 and no build record for signed 0.2.44-dev.8. The .8 source ref 904cc3323deb97f2b65a3a5e685d0075422e640b is a descendant of f36f1df, which adds thread-scoped Codex image output lookup. Next: use authenticated Admin → Desktop Host → Runner Release Control to create/sync the CLI release for 0.2.44-dev.8, ref 904cc3323deb97f2b65a3a5e685d0075422e640b, Linux x64, profile local_device, publish enabled; then request the Runner update and verify its version and image tasks. Computer-use GUI access is unsupported in this Linux session, so the authenticated admin action is pending user UI access.

## Sections

| Section | Stage | Owner/session | Worktree | Local checkpoint | Merged Main | Next action |
| --- | --- | --- | --- | --- | --- | --- |
| section-01-runner-image-operation | checkpointed | codex-cli-runner-wss-interleave-20261211 | /mnt/SmartSpecDev/projects/SmartSpecPro | 21897ca5d5678fc00166080ca52ea6c4aeca89fc | 21897ca5d5678fc00166080ca52ea6c4aeca89fc | Publish a signed Linux local_device Runner artifact from integrated Main 21897ca5d5678fc00166080ca52ea6c4aeca89fc, install and start it on legacy-debian-dev, then verify the control channel, Codex image execution, and Media History for existing queued tasks. |
| section-02-canonical-job-and-media-task-bridge | checkpointed | — | — | aa0ad62c62f5bcfd959d58f3491fcc3c48606800 | a7ec787514ea9dd72263a9db78ea976488a2d41e | Use the signed Runner release path to update and start an authorized server Runner, then confirm Codex authentication and the media-image contract before inviting user image-generation testing. |
| section-03-catalog-readiness-and-selector-coverage | checkpointed | codex-cli-media-live-deploy-20261211 | /mnt/SmartSpecDev/projects/SmartSpecPro | 1a645cafe411a84eb5f717056a37ffd344b18d43 | f78232637642bd978fcd61c3e8b7de873e00029c | Catalog fix is deployed on legacy-debian-dev; the live image selector returns codex-cli-image-generation. A real Runner image completed, passed PNG validation, and is visible through Media History. Have the user refresh Auto Review and confirm the Codex option is present; track the pending media_task_artifacts asset registration separately. |
| section-04-image-generation-stability | checkpointed | codex-cli-image-display-fix-20261228 | /mnt/SmartSpecDev/projects/SmartSpecPro | 5ba76f745505205bd2dc22b9f9e190ba2c750e06 | 13246208155d2f6674b08be55886b47dd59a6fdb | Two Codex media tasks created 2026-12-28 at 06:39 UTC failed RUNNER_MEDIA_IMAGE_OUTPUT_AMBIGUOUS within six seconds. The active Debian Runner is 0.2.44-dev.6; the live Linux local_device catalog has only stable 0.2.44-dev.4 and no build record for signed 0.2.44-dev.8. The .8 source ref 904cc3323deb97f2b65a3a5e685d0075422e640b is a descendant of f36f1df, which adds thread-scoped Codex image output lookup. Next: use authenticated Admin → Desktop Host → Runner Release Control to create/sync the CLI release for 0.2.44-dev.8, ref 904cc3323deb97f2b65a3a5e685d0075422e640b, Linux x64, profile local_device, publish enabled; then request the Runner update and verify its version and image tasks. Computer-use GUI access is unsupported in this Linux session, so the authenticated admin action is pending user UI access. |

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
