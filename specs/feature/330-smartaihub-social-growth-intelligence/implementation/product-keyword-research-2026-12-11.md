# Page hashtag driven product keyword research

Date: 2026-12-11 (Asia/Bangkok)

## Implemented

- The Page Keywords view derives the ten highest-frequency hashtags from published post captions. Counts use distinct provider post IDs and represent observed posts only.
- The existing Social Growth product-intelligence flow sends those ten hashtags, their post counts, and page context to the registered `social-growth-keyword-researcher` Skill. It does not require a product to be selected first.
- The Skill returns related marketplace search phrases and nearby hashtag hypotheses. LLM hypotheses are labeled separately from observed metrics; they do not claim search volume, popularity, reach, or sales.
- A user can select recommendations and hand them to the existing Companion flow with no product binding.
- Skill execution uses the existing Skill Registry and `worker_jobs` path, with active-job deduplication and request reconciliation. Recommendations are scoped to the requesting tenant, user, and page.

## Exact-source checks

Application source SHA: `4e2f9a7404c8fee4d603741919d61254b5447127`.

- `pnpm --filter @smartspec/web run build` passed.
- The focused esbuild syntax/bundle check for `server/routers/socialGrowth.ts` and `server/routers/chat.ts` passed.
- `bash skills/publish-to-installed-skills.sh` and `bash skills/verify-installed-skills-sync.sh` passed.
- Unit tests and browser/authenticated-user acceptance were not run for this change; they remain in the requested single final validation round.

## Development deployment

- Release: `smartspec-web-4e2f9a7404c8fee4d603741919d61254b5447127-d4687bb6f7d7-909`.
- Target: `legacy-debian-dev`, `https://smartaihub.app`, `smartspec-web.service`.
- Controller result: `DEPLOYED_VERIFIED`; web and Node worker report the exact source SHA above.
- Artifact digest: `sha256:b292b2f5285d20b4791f6ed546b10f691489dff6cf856e06e321a0a1b6cb3d12`.
- Deployment receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-4e2f9a7404c8fee4d603741919d61254b5447127-d4687bb6f7d7-909.json`.

## Pending acceptance

The code is integrated and deployed, but this does not establish authenticated Page rendering or end-to-end Companion behavior. Keep final acceptance pending. Run the consolidated exact-source test and authenticated real-data browser/responsive/screenshot round once the requested final validation round begins and the authorized DEV session plus browser provider are available.

## Follow-up fix: copy-only keywords and product-opportunity API error

Follow-up source SHA: `5825e773f53edc1d44b740a32c887c7f85697a83`.

- Removed the Companion handoff action from the Page-level recommendations. Selected keys can be copied as newline-separated text only.
- Leading `#` characters are stripped from copied keys and from their recommendation display. The same normalization is applied to the existing product-keyword copy action.
- The screenshot's `productOpportunities` HTTP 500 came from a shape mismatch: the Social Growth read model exposes `productInventory` as an object containing `items`, while the opportunity service called `.map()` on the object. The service now maps `page.productInventory.items`.
- `pnpm --filter @smartspec/web run build` and the focused esbuild bundle check for `socialGrowth.ts` passed. No unit tests or browser checks were run; they remain in the single final verification round.
- Deployment `smartspec-web-5825e773f53edc1d44b740a32c887c7f85697a83-4bf4e3cd0f2e` was verified on `legacy-debian-dev` / `smartaihub.app`: web and Node worker revisions match, health HTTP 200, anonymous diagnostics HTTP 403, and release status reports `is_current_canonical=true`.
- Artifact digest: `sha256:979da3acb869278e235787687ac08e87158ec959a7a9363adcb18958e3337174`.
- Deployment receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-5825e773f53edc1d44b740a32c887c7f85697a83-4bf4e3cd0f2e-912.json`.
