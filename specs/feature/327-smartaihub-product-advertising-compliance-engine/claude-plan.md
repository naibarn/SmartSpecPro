# SPEC-327 implementation plan

## Objective

Deliver one versioned compliance service in Modular Core, a typed module SDK, a Legacy adapter, product/generation integration, every immediate/scheduled commercial publish gate, user/admin UI, and DEV runtime evidence. Preserve existing pipelines and user edits.

## Baseline and invariants

- Primary SmartSpecPro checkout is `main` at `c8d2d4cd5bb259ff69db336f6a5b9e86d6882a9a`; many unrelated user-owned edits exist. Stage only SPEC-327-owned paths/hunks.
- Modular source is `/mnt/SmartSpecDev/projects/smartaihub-platform`, `main` at `5fcd67722a6ae4237fd27a90f19e601945030225`; source repo is independent. Use pnpm 10.4.1.
- Keep `smartaihub.app` on the legacy Debian runtime and deploy Modular only to `modular-debian-dev` at `aimarkethubs.com`. Never deploy `modular-cloudflare-prod` or mutate Production.
- Preserve artifacts; don't add another job, queue, or artifact registry. Final commercial dispatch must fail closed on missing/stale checks.

## Work sequence

1. **Core domain and additive schema:** typed contracts, deterministic scoped decision combiner, evidence/receipt validation, signed app identity, PostgreSQL repository and additive migration/seeding. No raw customer content or evidence in Core.
2. **Core API, registry governance, and SDK:** authenticated bounded Hono routes, immutable policy versions, admin revision/activation/rollback with regression replay, source metadata and minimal expiring publish receipts; publish a typed Module SDK client.
3. **Legacy compatibility and generation:** adapter and owning-app detail persistence, classify/import existing product inputs, product intake preflight, script/storyboard/image/video/caption claim scans using current pipelines/jobs, safe rewrite/replacement actions that create new artifacts.
4. **Final publish gates:** shared adapter contract at socialPublishing, uploadPost, Auto Review reel/photo, Python internal publishing API, and actual due scheduled dispatch. Bind receipts to exact digest, target, product, policies, and license freshness.
5. **UI and governance experience:** Thai product/Auto Review/Tie-in compliance panels and Admin policy management, recheck/evidence/rewrite/replace/remove-tie-in/unpublished-draft paths. Never present frontend state as authority.
6. **Verification and DEV release:** focused tests for each slice, migration receipt and catalog audit, real authenticated policy/check/publish-validation workflow, Modular DEV deployment, and Legacy DEV deployment only after its adapter/gates are ready. Report PASS/PARTIAL/BLOCKED by capability.

## Exit criteria

Use SPEC-327 Section 26. Do not claim completion from mocks. Legal rules without verified primary-source interpretation remain `UNVERIFIED`; external APIs requiring access remain documented, manual paths stay usable, and no Production changes occur.
