# Focused Verification Plan

## Python backend

- Existing tenant/user connection is selected and its encrypted token is decrypted only in the backend.
- Missing, revoked or expired connection returns a safe actionable error.
- Meta request has `ad_active_status=ACTIVE`, the selected country and keyword, a bounded limit and cursor; `appsecret_proof` is derived from the configured app secret.
- Timeout, rate limit, invalid token, invalid field and pagination responses are mapped without leaking token or raw Graph payload.
- Response includes only documented record fields and a validated snapshot URL; next cursor is returned without forwarding Meta’s `paging.next` URL.

## Extension pure helpers

- Parse canonical Shopee `/product/{shop}/{item}` and `i.{shop}.{item}` URLs after Facebook redirect query decoding.
- Reject non-HTTP schemes, userinfo, non-Shopee destinations and malformed IDs; do not resolve short links with network requests.
- Deduplicate known products by shop/item key and ads by Library ID; never merge unresolved ads by title.
- Merge a second scan without removing existing affiliate values.
- Preserve old candidate payload compatibility when `adDiscovery` is absent.

## Extension UI and build

- Normal mode remains the initial mode and uses its current filters including `excludeSponsored: true`.
- Ads query, country, next-page cursor and source metadata remain separate from normal candidates and Queue.
- API failure leaves normal mode available; partial results are clearly labelled.
- Unresolved ads can open their snapshot and attach a manually copied Shopee URL; only resolved products can queue or send.
- Run `npm --workspace apps/extension run test:update` and `npm --workspace apps/extension run build`; run focused Python tests for the new router.
