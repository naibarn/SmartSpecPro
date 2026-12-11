# Deep Implement — Live HandOff

Generated from `deep_implement_config.json`. Read this at any time;
on resume, reconcile recorded SHA values with Git/PR state.

- State generation: `23`
- Updated (UTC): `2026-12-11T15:05:55.808866+00:00`
- Sections source: `/mnt/SmartSpecDev/projects/SmartSpecPro/orchestra/tasks/codex-cli-media-image-generation/implementation/sections`
- Target checkout: `/mnt/SmartSpecDev/projects/SmartSpecPro/orchestra/tasks/codex-cli-media-image-generation/implementation`
- Worktree: `/mnt/SmartSpecDev/projects/SmartSpecPro`
- Latest recorded merged Main SHA: `35ac46c1d203460afd851c56a71c3ee2e4d82716`
- Outcome: `NOT_ACCEPTED`
- Active section: `section-04-image-generation-stability`
- Next action: If the user authorizes the signed prerelease, build from integrated main, sync verified signed Linux local_device assets into the internal Runner catalog, queue the update for the existing smartaihub-runner.service, verify automatic rollback-safe completion and Runner readiness. Then inspect existing Codex image jobs and Media History; do not create a new image unless the user asks.

## Sections

| Section | Stage | Owner/session | Worktree | Local checkpoint | Merged Main | Next action |
| --- | --- | --- | --- | --- | --- | --- |
| section-01-runner-image-operation | checkpointed | codex-cli-runner-wss-interleave-20261211 | /mnt/SmartSpecDev/projects/SmartSpecPro | 21897ca5d5678fc00166080ca52ea6c4aeca89fc | 21897ca5d5678fc00166080ca52ea6c4aeca89fc | Publish a signed Linux local_device Runner artifact from integrated Main 21897ca5d5678fc00166080ca52ea6c4aeca89fc, install and start it on legacy-debian-dev, then verify the control channel, Codex image execution, and Media History for existing queued tasks. |
| section-02-canonical-job-and-media-task-bridge | checkpointed | — | — | aa0ad62c62f5bcfd959d58f3491fcc3c48606800 | a7ec787514ea9dd72263a9db78ea976488a2d41e | Use the signed Runner release path to update and start an authorized server Runner, then confirm Codex authentication and the media-image contract before inviting user image-generation testing. |
| section-03-catalog-readiness-and-selector-coverage | checkpointed | codex-cli-media-live-deploy-20261211 | /mnt/SmartSpecDev/projects/SmartSpecPro | 1a645cafe411a84eb5f717056a37ffd344b18d43 | f78232637642bd978fcd61c3e8b7de873e00029c | Catalog fix is deployed on legacy-debian-dev; the live image selector returns codex-cli-image-generation. A real Runner image completed, passed PNG validation, and is visible through Media History. Have the user refresh Auto Review and confirm the Codex option is present; track the pending media_task_artifacts asset registration separately. |
| section-04-image-generation-stability | checkpointed | codex-cli-image-stability-20261211 | /mnt/SmartSpecDev/projects/SmartSpecPro | f36f1df12691ee963d4f3382c56b57bfdb0df046 | 35ac46c1d203460afd851c56a71c3ee2e4d82716 | If the user authorizes the signed prerelease, build from integrated main, sync verified signed Linux local_device assets into the internal Runner catalog, queue the update for the existing smartaihub-runner.service, verify automatic rollback-safe completion and Runner readiness. Then inspect existing Codex image jobs and Media History; do not create a new image unless the user asks. |

## Open gaps / blockers (not automatic merge blockers)

- The generated PNG is readable from managed storage and appears in Media History, while media_task_artifacts remains r2_status=pending without a media_asset registration; confirm whether Runner image artifacts need a separate durable asset projection.
- The signed update command 0c1e87a7-197a-4299-a8cd-7d17a4dc8058 started but did not complete under smartaihub-runner.service: systemd KillMode=control-group removed the post-exit helper; the installed binary remains 0.2.44-dev.5 and temporary update artifacts remain for recovery.
- Web control-plane changes are deployed and healthy, but the connected Debian Runner still uses its previous binary. The remaining Runner fixes require a signed prerelease publication and internal catalog sync before the existing runner update can apply them; waiting for the user decision on that release action.

## Resume

1. Read this file and `deep_implement_config.json`.
2. Check current Git HEAD, actual commits, worktree ownership and PR merge status.
3. Recover any committed-but-unrecorded or merged-but-unrecorded work before replaying.
4. Continue the next incomplete step; do not reset dirty files or re-open merged PRs.
