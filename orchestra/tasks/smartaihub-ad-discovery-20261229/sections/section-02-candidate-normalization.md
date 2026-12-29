# section-02-candidate-normalization

## Objective

Normalize authorized Meta ad records and user-supplied Shopee URLs into the existing candidate model, with stable keys and provenance.

## Requirements

R4, R5, R6, R10, R11.

## Owned paths

- `apps/extension/src/shared/types.ts`
- `apps/extension/src/shared/metaAdDiscovery.ts`
- `apps/extension/src/shared/metaAdDiscovery.test.ts`

## Prerequisites

Use existing `CategoryProductCandidate` and `parseShopeeProductUrl`; no parallel product type and no extra dependencies.

## Implementation

- Add optional `adDiscovery` provenance with source, scan conditions/time, ads, resolution and affiliate-check state.
- Validate and recursively decode only known Facebook redirect query parameters; accept HTTP(S) Shopee hosts and supported product URL shapes. Do not make outbound HTTP requests.
- Convert an ad to a Shopee candidate only after a URL with valid shop/item identity is parsed. Otherwise keep one unresolved candidate per Library ID.
- Deduplicate ads by Library ID and resolved products by shop/item IDs, preserving already checked affiliate fields when merging.

## Completion predicate

Focused tests pass for accepted/rejected URLs, redirect depth, IDs, ad/product deduplication and optional metadata compatibility.

## Verification

Run `npm --workspace apps/extension run test:update` and build if needed after wiring.

## Evidence and fallback

Record test command and outcome in the generated handoff. If a Meta response has no destination URL, require manual attachment; do not infer from ad copy.
