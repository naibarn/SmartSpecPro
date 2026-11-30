# Section 04 — Immediate and scheduled publish gates

## Objective
Stop compliance bypass at every server dispatch path using one shared validator.

## Ownership
Legacy social publish and uploadPost backend services, Auto Review Reel/Photo dispatch, Python internal publish API, and scheduled publish task. Reconcile dirty paths before editing.

## Required behavior
Derive commercial context server-side. Validate exact final digest/version, product and affiliate refs, target platform, current policy, disclosure, authorization/license evidence and receipt expiry at actual dispatch. Scheduled work rechecks at run time. Missing service/receipt blocks only commercial dispatch; preserve draft/artifacts and continue unrelated work. Direct API cannot bypass.

## Completion evidence
Per-path bypass tests, direct Python API test, schedule-time stale policy/license/artifact mutation tests, noncommercial/story-only controls, tenant/app isolation and fail-closed outage case.
