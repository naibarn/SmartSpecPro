# Section 01 — Core compliance contract and schema

## Objective
Create the shared deterministic data model/evaluator and additive Core control-plane schema.

## Ownership
`smartaihub-platform/packages/saas-contracts`, `apps/saas-core/src/compliance`, Core PostgreSQL migration and focused tests. Do not touch Legacy routes/UI in this section.

## Required behavior
Decisions: `ALLOW|WARN|RESTRICT|LICENSE_REQUIRED|BLOCK`; evidence state: `CLASSIFICATION_REQUIRED|UNVERIFIED|VERIFIED`; applicability: `APPLICABLE|NOT_APPLICABLE|UNKNOWN`; authority scope is `LEGAL|PLATFORM|INTERNAL_RISK`. Missing, stale, out-of-scope, or unknown required evidence must never authorize commercial publish. A story-only action may continue. Bind minimal receipts to tenant, app, action, artifact digest/version, destination, policy version set and expiry. Store no raw media or evidence.

## Security
Verify app-scoped signed service assertions, derive app from key identity, require tenant/action/audience/expiry, reject caller decisions, use SQL parameters, and require both tenant and app in receipt queries. Admin mutation is a separate capability.

## Completion evidence
Contract and evaluator unit tests pass; migration upgrades empty/current dev state without destructive operations; tenant/app cross-read is denied.
