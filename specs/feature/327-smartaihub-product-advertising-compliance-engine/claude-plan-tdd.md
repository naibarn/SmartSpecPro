# SPEC-327 test-first and verification plan

1. Write contract and evaluator tests first: default unknown/unverified fail-closed for commercial publish; story-only action allowed; `BLOCK` cannot be downgraded; `LICENSE_REQUIRED` requires matching, unexpired evidence; decision scopes combine without blocking unrelated artifacts.
2. Test signed module identity, request size/action binding, app/tenant receipt isolation, idempotency and expired/stale/mismatched receipts before connecting routes.
3. Test policy version immutability, effective-date/applicability, source provenance, revision replay and rollback-as-new-event; seed packs have exact verified/unverified states.
4. Add database migration tests against a disposable PostgreSQL instance, then use the configured development migration authority and verify the catalog and receipt. Do not use Production.
5. Add integration tests for product intake, manual evidence, non-blocking generation, Thai/English claim candidates, fake testimonial warnings, rewrite/replacement preserving old artifact refs, and worker outage behavior.
6. Add bypass tests for immediate legacy publish routes, internal Python publish endpoint, and actual scheduled dispatch; exact final digest and current policy/license state must be checked at dispatch.
7. Add UI tests for Thai status text, uncertainty/evidence, keyboard/upload paths and allowed recovery actions; frontend cannot authorize publish.
8. Run scoped package tests (`pnpm --filter @smartaihub/saas-core test`, contracts/SDK tests, focused Vitest/Python tests), source check/diff checks, required migration verification, then deployment-target and authenticated DEV runtime checks.

Do not run repository-wide `npm run typecheck` in the shared SmartSpecPro checkout. Record OOM/137 as a resource block, not a product-code failure. Every commit must contain a coherent tested slice and be pushed/reconciled immediately.
