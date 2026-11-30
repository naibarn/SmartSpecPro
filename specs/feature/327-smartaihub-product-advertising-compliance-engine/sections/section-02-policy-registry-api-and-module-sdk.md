# Section 02 — Policy registry API and Module SDK

## Objective
Expose the Core service through bounded authenticated Hono routes and a typed server-side Module SDK.

## Ownership
Core compliance routes, immutable policy repository, governance services/tests, SDK package, source-backed seeds and regression fixtures.

## Required behavior
Seed all 14 SPEC-327 pack identifiers. Use immutable policy versions with source URL/digest/legal citation, scope, effective/verification dates, jurisdiction, category/platform/media/context applicability, evidence/exception, decision/reason and regression case refs. Source-verified exact rules may be active; all unsupported interpretations remain `UNVERIFIED`. Activation reruns cases and records review; rollback adds a new event/version pointer. No source crawler may activate a rule.

## Completion evidence
API/SDK contract tests; unauthenticated/forged tenant/app/oversize/body rejection; policy-source and source-status checks; policy admin auth/revision/activation regression tests.
