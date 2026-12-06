# Implementation Plan — SPEC-329

1. **Registry and UI/API/persistence**: add shared emotion registry and no-throw normalization; expose emotion controls plus a distinct optional `product_review` / `product_inspired` content mode in the existing setup UI; carry config through the existing start API and reference-anchor JSON metadata/hash snapshots. Reuse existing JSONB.
2. **Story/scene integration**: pass config from metadata into the existing staged story call; add compact best-effort emotional and product-inspired/non-sales guidance to that same model request and attach local directions to real shot IDs after the core plan succeeds. Product appearance is authored per scene and may be absent throughout. No schema requirement or extra LLM call.
3. **Image/video/voice direction and resilience**: append bounded direction hints to existing image/video prompts; use story-led composition language for product-inspired mode, honor the authored scene's product presence, and leave the TTS request unchanged; fault-inject resolver/composer failure and prove one normal generation call/no retry.
4. **Regression, evidence and DEV**: run focused shared/API/UI/planner/pipeline tests plus relevant baseline; inspect guard/status/retry diffs; build/release only via configured `legacy-debian-dev` controller and perform runtime verification.

## Compatibility and boundaries
No DB migration, new worker, stage, provider parameter, quality gate, moderation change, approval change or required AI request. Existing prompt strings remain unchanged if EDE is absent or cannot be composed. Preserve user work already present in dirty files; add only owned hunks.

## Risk handling
- Malformed new metadata: normalizer returns `undefined`, preserving legacy tone flow.
- Missing/unknown `contentMode`: keep the existing product-review prompt; `product_inspired` changes creative instructions only and does not require the product in any shot.
- Resolver/composer exception: catch inside enrichment helpers and return unchanged base prompt.
- TTS provider capability missing: no provider request change; delivery remains represented in authored dialogue only.
- Current dirty baseline has pre-existing failures in Auto Review tests; compare against captured baseline and distinguish them from this change.
- DEV controller/config/credentials missing: report no deployment rather than switching targets.
