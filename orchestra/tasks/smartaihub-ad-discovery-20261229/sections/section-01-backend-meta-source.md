# section-01-backend-meta-source

## Objective

Use the existing Meta connection through the Python backend and expose a bounded search to authenticated SmartAIHub web and Extension clients without returning any credentials.

## Requirements

R2, R3, R8, R12, R13.

## Owned paths

- `python-backend/app/api/meta_ad_library.py`
- `python-backend/app/main.py`
- `python-backend/tests/unit/api/test_meta_ad_library.py`
- `apps/web/server/routes/marketplaceCapture.ts`
- Focused Express route test file under `apps/web/server/routes/`

## Prerequisites

Read the existing Meta OAuth connection and Extension auth contracts. Use user and tenant from `requireMarketplaceAuth`; use the Python internal token only between SmartAIHub services.

## Implementation

- Resolve the latest active Meta user connection for the authenticated tenant/user; resolve the app configuration from that connection and decrypt token/app secret only in Python.
- Call Graph Ads Archive with documented fields, `ACTIVE`, EU country, search terms, bounded page size and optional cursor. Use `appsecret_proof` as documented. Never follow arbitrary Graph pagination URLs.
- Return minimal sanitized records, cursor, scanned count and a coverage disclaimer. Do not expose token, app secret or raw provider error payload.
- Handle timeout, rate limit, unavailable/revoked connection and unsupported API fields.
- Add a SmartAIHub route protected by Extension bearer/device/tenant checks or signed-in web session/tenant; proxy with a bounded timeout to Python.

## Completion predicate

Focused backend and route tests pass; inspection confirms no Meta credential leaves Python and auth identity is not caller-overridable.

## Verification

Run focused Python test for `test_meta_ad_library.py` and the focused Apps Web route test. Run syntax/lint only as available for the changed route.

## Evidence and fallback

Record exact commands and outcomes in the generated Deep Implement handoff. If Meta denies Ads Archive for the configured app, surface a safe account-level unavailable result and keep normal Product List usable; do not fall back to DOM extraction. The API rejects non-EU requests because ordinary Thai product ads are outside documented coverage.
