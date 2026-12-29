# Implementation Plan

## Discovery findings

- `python-backend/app/api/meta_oauth.py` requests Page management, publishing and insights scopes. It stores user access tokens encrypted in `social_provider_connections`, keyed by user and tenant. Meta App configuration is resolved from each connection.
- `apps/web/server/routes/marketplaceCapture.ts` already authenticates the Extension bearer token and tenant. It can proxy a bounded request to the Python backend using the internal gateway token.
- `apps/extension/src/shared/types.ts` defines `CategoryProductCandidate`; `App.tsx` owns normal list state, stable keys, merge, Queue and send behavior.
- The Meta Ads Archive endpoint exposes ad records and pagination but may not expose a destination URL. Therefore manual URL association is required to make the flow useful without automated page extraction.
- Worktree has extensive pre-existing changes outside the owned paths. Keep those untouched; do not refresh or stage broad paths.

## Interfaces

Python internal API:

```text
POST /api/internal/meta/ad-library/search
{ tenant_id, user_id, search_terms, country, after?, limit? }
-> { ads, next_cursor?, scanned_count, coverage: "may_be_partial" }
```

SmartAIHub Extension API:

```text
POST /api/marketplace-captures/ads-discovery/meta/search
{ searchTerms, country, cursor? }
-> { ads, nextCursor?, scannedCount, coverage }
```

Response ad records are sanitized to documented public fields: Library ID, body/title/caption text, delivery start/stop, validated Ad Library snapshot URL and optional destination URL only if actually returned by the source. No tokens, full Graph error payloads or secret-bearing URLs cross the API boundary.

Optional candidate metadata:

```ts
adDiscovery?: {
  source: "meta_ads_library";
  productKey?: string;
  scannedAt: string;
  conditions: { searchTerms: string; country: string; activeStatus: "ACTIVE" };
  ads: Array<{ libraryId: string; libraryUrl: string; startedOn?: string; daysRunning?: number }>;
  affiliateCheckStatus: "not_checked" | "checked" | "failed";
  destinationResolution: "resolved" | "manual_needed";
}
```

## Requirements and evidence map

| Requirement IDs | Deliverable | Evidence |
|---|---|---|
| R1–R3, R8, R12–R13 | Tenant-scoped official Meta API proxy, secure token use, pagination and safe errors | Python and Express route tests; no token in response |
| R4–R6, R10 | URL validation, redirect unwrapping, product-key normalization and ad deduplication | Shared Extension tests |
| R1–R2, R6–R11 | Separate Extension mode, search/filter/sort/load-more/manual attach/open/Queue/Send behavior | Extension build and focused tests |
| R9, R11, R14 | Existing mode remains usable; incomplete API coverage and ad signal disclosed | Compatibility test and focused UI review |

## Work sequence

1. Add an internal Python Ads Archive endpoint that resolves the user’s active Meta connection, uses its app version and app-secret proof, validates search fields and returns a minimal normalized response.
2. Add the existing Extension-authenticated SmartAIHub route that forwards user/tenant identity to the Python endpoint; preserve safe error mapping and request bounds.
3. Add pure Extension helpers for Meta response normalization, URL parsing/redirect unwrapping, validated manual attachment, deduplication and affiliate merge. Add optional `adDiscovery` metadata to the candidate model.
4. Add Product List source controls and independent ads state. Support query, country, load more, filters/sort, explicit partial coverage, open snapshot, manual URL association, resolved-only Queue/Send, and existing normal mode unchanged.
5. Run focused backend tests, Extension shared tests and Extension build. Inspect final diff for unrelated changes and disclosure regressions.

## Definition of Done

- No automated Meta web-page extraction or Meta credential in Extension storage/network requests.
- Ads results report only records returned from the source; counts are labelled as scanned records, not total Meta inventory.
- Unknown product destinations stay unresolved until a valid user-supplied URL is attached.
- No changes to normal search defaults or other Companion workflows.
- Focused checks pass, or an accurately described external Meta access limitation remains in the WorkUnit handoff.
