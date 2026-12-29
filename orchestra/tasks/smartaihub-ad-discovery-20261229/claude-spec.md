# SmartAIHub Meta Ad Product Discovery — Implementable Scope

## User outcome

The Companion Product List keeps its current normal search intact and adds a separate “สินค้าที่มีโฆษณา” mode. It searches Meta Ads Archive through the existing SmartAIHub Meta connection on the backend, shows advertiser copy, delivery dates and an Ad Library snapshot link, and reuses existing product queue and candidate submission actions when a Shopee product URL is known.

## Source and permission boundary

- Resolve the active Meta connection using the Extension token’s existing user and tenant identity. Decrypt and use the Meta user token only in the Python backend; never return credentials to the Extension.
- Use the official Graph Ads Archive endpoint with active status, requested country and keyword. The API may return incomplete commercial-ad coverage for Thailand.
- Do not automate reading the Meta Ads Library web page or following ad links.
- Use only documented Ads Archive fields. If a Shopee URL with supported product IDs is supplied by an authorized API response or manually pasted by the user, parse and attach it. Never infer product identity from ad copy or display text alone.
- Keep an unresolved ad as its own candidate by Meta Library ID. Show the ad snapshot and a manual Shopee URL field; never synthesize a product ID.

## Compatibility

- Normal search, Product List filters, Capture Review, selection, Send candidates and Queue keep their current behavior and defaults.
- Reuse `CategoryProductCandidate`; ad provenance is optional metadata.
- Resolved ad candidates use existing Shopee product identity and queue keys. Unresolved ads are not sent to the affiliate product queue.
- Ads Archive errors and unavailable Meta connections remain isolated to the ad mode.

## Done when

- Tenant-scoped server routes use the existing encrypted Meta connection and extension bearer auth.
- Search supports active status, country, keyword, cancellation/timeout, pagination and partial-result messaging.
- Ad candidates deduplicate by product key only when a valid Shopee product URL exists; unresolved ads deduplicate only by Library ID.
- The Extension can search, load more, inspect source conditions, open Ad Library snapshots, manually attach a validated Shopee product URL and use existing Queue/Send actions for resolved products.
- Focused tests cover auth scoping, Meta API mapping/errors, redirect parsing/host validation, identity/deduplication, and backward compatibility.
