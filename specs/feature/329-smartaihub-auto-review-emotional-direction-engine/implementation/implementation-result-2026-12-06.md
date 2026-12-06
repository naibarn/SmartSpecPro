# SPEC-329 implementation and DEV verification — 2026-12-06

## Delivered

- Added optional `product_review` / `product_inspired` content mode independently from tone/emotion. The setup UI labels the content selector and the tone selector separately, explains the distinction, gives a Product-Inspired non-sales explanation, and summarizes the chosen content mode.
- Product-Inspired uses product/category as a story seed. Its existing story prompt allows educational, lifestyle, cultural, humorous, documentary, hypothetical, or micro-drama subjects; explicitly permits the product to be absent from individual scenes or the whole clip; and avoids product pitches and purchase CTAs.
- Added a shared stable emotion registry, optional secondary emotion/intensity/delivery/arc values, deterministic best-effort suggestions, per-shot direction and an optional per-shot override.
- Reused existing reference-anchor metadata, Story LLM request, script/voiceover skill context, image/video prompt composition, existing shot editor and staged checkpoint mutation. No schema migration or new provider call/stage was added. The per-shot direction edit persists metadata without queue advance or regeneration.

## Architecture and compatibility decisions

- Missing `contentMode` preserves the existing `product_review` behavior; absent/malformed metadata normalizes to no EDE direction. Request schemas accept it as optional unknown metadata, and the shared normalizer ignores unsupported values and catches exceptions.
- Direction is appended to existing prompts within existing image/video prompt budgets. Story count/order and required output schema remain unchanged. Product-Inspired only changes narrative framing when explicitly selected.
- Voiceover receives the optional direction through the existing skill context. No provider-specific voice identity, gender, language, or expressivity setting was added because the current voice capability contract does not expose an emotional-control field.
- No new mandatory review, approval, threshold, validation, retry, regeneration, prerequisite stage, or model call was introduced.

## Verification

Focused command:

```bash
pnpm --filter @smartspec/web exec vitest run shared/marketplaceAutoReview/__tests__/emotionalDirection.test.ts shared/hyperframes/__tests__/runtimeApiSchemas.test.ts server/services/__tests__/marketplaceAutoReviewStoryboardMotion.test.ts client/src/components/marketplaceCapture/__tests__/MarketplaceAutoReviewEmotionalDirectionControls.test.tsx server/services/__tests__/marketplaceAutoReviewService.test.ts -t "optional Auto Review emotional direction|keeps optional emotional metadata from becoming a start-request validation gate|adds optional emotional direction to the existing story/image/video prompts without an extra story call|keeps a product-inspired scene product-free when the authored shot does not include it|offers product-inspired content as a separate optional content mode|normalizes selected review tone and storytelling structure"
```

Result: 5 files passed; 10 tests passed, 249 skipped by the test-name filter. The dedicated emotional direction UI component suite also passed 4/4 tests. `git diff --check` passed.

Fault injection: `apps/web/shared/marketplaceAutoReview/__tests__/emotionalDirection.test.ts` injects a throwing direction resolver. The composed prompt remains byte-for-byte the existing base prompt, and the core generation mock is called exactly once with that base prompt. Other focused checks confirm malformed optional request metadata parses without rejecting the request, baseline Product Review omits the Product-Inspired instruction, the same existing Story call count is used, and a Product-Inspired shot can omit the product.

Regression baseline: the broader related baseline suites were run before and after this change. Both runs had the same result: 6 files, 178 passed and 90 failed (268 total), with no failure-count delta. The existing failures are in setup compliance-summary behavior, staged compiler/pipeline fixture shape, and pre-existing service-suite cases; none were introduced by SPEC-329. Repository-wide TypeScript typecheck was not run per the local RAM policy.

## DEV deployment evidence

- Target: `legacy-debian-dev` — `https://smartaihub.app`, Debian `smartspec-web.service`, port 3000.
- Source SHA: `9f4710c85c82d15f9da82a7419239e1fc1474059` (integrated to `origin/main`).
- Command: `pnpm run release:web:linux -- --target legacy-debian-dev --required-integrated-revision 9f4710c85c82d15f9da82a7419239e1fc1474059`.
- Immutable release: `smartspec-web-9f4710c85c82d15f9da82a7419239e1fc1474059-34a0502337f5`, generation 846, artifact digest `sha256:8e7cd0ee4e7cb141a8865000e2a298355d9e89534759b8e0f01afd02d51fe531`.
- Controller verification: `DEPLOYED_VERIFIED`, service `HEALTHY`, runtime/source revision matches, health HTTP 200. Public hostname check: `curl -sS -I https://smartaihub.app` returned HTTP 200.
- No database migration was added or required. Release controller used the registered Linux target and did not publish a Cloudflare artifact.

## Limitations

- Voice and video providers may interpret prompt direction differently; there is no provider-specific emotional control contract. EDE is a creative hint, not a guaranteed performance or quality outcome.
- The broader related test suites retain the pre-existing 90 failing cases listed above; repository-wide typecheck was not run.

## Rollback

The prior healthy release was `smartspec-web-788d4867e9345c3ca18b65ae39cd9a52d9e26446-abd811a5c086` (generation 845). Its immutable artifact remains at:

`/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/artifacts/smartspec-web-788d4867e9345c3ca18b65ae39cd9a52d9e26446-abd811a5c086`

To restore it, use the existing controller against the same explicit target:

```bash
sudo python3 apps/web/scripts/linux_backend_release.py promote --target legacy-debian-dev --artifact /mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/artifacts/smartspec-web-788d4867e9345c3ca18b65ae39cd9a52d9e26446-abd811a5c086
```

The controller verifies the immutable artifact and performs health checks; failed promotion triggers its built-in rollback to the currently serving release.
