# section-03-extension-ad-mode

## Objective

Add an independent ad-discovery mode to Product List while retaining normal search, existing filters/defaults and Queue behavior.

## Requirements

R1, R2, R3, R6, R7, R9, R11, R12, R14.

## Owned paths

- `apps/extension/src/panel/App.tsx`
- `apps/extension/src/panel/style.css` only if necessary

## Prerequisites

Sections 01 and 02 complete. Reuse existing panel classes and candidate actions. Follow the Extension’s existing UI structure; do not add package dependencies or modify unrelated panel screens.

## Implementation

- Add “ค้นหาปกติ” and “สินค้าที่มีโฆษณา” controls; normal mode remains initial and keeps its current filter defaults.
- Keep ad form/results independent: default keyword `shopee.co.th`, EU-only country selector for API search, active status, loading/error/empty/partial, scan time/conditions, and load-more cursor.
- Provide manual Meta ad URL import for Thailand with optional ad text/date and optional validated Shopee product URL; use existing Extension affiliate workflows for resolved products.
- Add result text search, multi-ad, minimum ad days, affiliate status, commission/sales minima when available, and sort choices.
- Open Ad Library snapshot only on user action. For unresolved results, offer validated manual Shopee URL attachment; show why product identity is unresolved.
- Queue and send only product-resolved candidates using current mechanisms and stable product keys. Do not clear normal list, selections or Queue when switching mode.
- State clearly that ad count is not a sales/performance signal and that Meta's API does not expose ordinary Thai ads. Do not scrape Meta's Ads Library DOM without prior Meta permission.

## Completion predicate

`npm --workspace apps/extension run test:update` and `npm --workspace apps/extension run build` pass; manual review confirms default normal mode and separate queue/results state.

## Evidence and fallback

Record exact checks in the generated handoff. Meta API denial is an ad-mode error with a manual “open Ads Library with these filters” affordance, never a reason to affect normal search.
