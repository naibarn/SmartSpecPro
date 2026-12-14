# Visual Entertainment UI language follow-up

- User request: make the Visual Entertainment setup follow the selected application language and provide the same Thai/English switch available on other pages.
- Integrated source: `bff9db4bcbc8331f63a6a2e73df0dc175657d484` on `main`.
- Changed the setup route to render `LocaleToggle` in its own header, since it returns before the shared page header that already contains the toggle. The story topic, Creative Formats, Narrative Dynamics, emotion/delivery options, preset labels, summaries, and setup labels now use the active Thai or English locale. English values remain canonical when submitted to planning.
- Removed the component's hard-coded English “Optional” suffix and localized the optional-field labels directly.
- Scope: `apps/web/client/src/pages/MarketplaceCaptureProductDetail.tsx` and `apps/web/client/src/components/marketplaceCapture/MarketplaceAutoReviewEmotionalDirectionControls.tsx`.

## Verification

- Syntax/bundle check passed: `pnpm --filter @smartspec/web exec esbuild client/src/pages/MarketplaceCaptureProductDetail.tsx client/src/components/marketplaceCapture/MarketplaceAutoReviewEmotionalDirectionControls.tsx --bundle --external:* --outdir=/tmp/visual-language-syntax-check --format=esm --platform=node --loader:.tsx=tsx`.
- `git diff --cached --check` passed before integration. No automated tests or authenticated browser/job flow were run.
- Public homepage returned HTTP 200. The public setup page bundle returned HTTP 200 and includes the Creative Formats, Narrative Dynamics, English and Thai copy. The deployed local runtime returned HTTP 200 for the home page, setup bundle, and app entry bundle; the app entry contains the shared “Language switcher”, “English”, and “ไทย” strings.

## Development deployment

- Target: `legacy-debian-dev` / `https://smartaihub.app` / Debian `smartspec-web.service`, port 3000.
- Status: `DEPLOYED_VERIFIED`, generation 985, source `bff9db4bcbc8331f63a6a2e73df0dc175657d484`, artifact digest `sha256:3f43f00192344595130c95c7f21524a1fe06d5ab3a791e208350825dce15bd3b`.
- Runtime controller reported health HTTP 200 and both web and Node worker at the integrated revision. Deployment receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-bff9db4bcbc8331f63a6a2e73df0dc175657d484-bb9b1c684f01-985.json`. Build receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/bff9db4bcbc8331f63a6a2e73df0dc175657d484-b8fe637e-bab6-4806-9150-fb8f73e02c20.json`.
- The first promotion attempt stopped before switching because the Node worker was restarting; it became active under systemd and the same verified build receipt was then promoted successfully.

Authenticated visual review of the setup, story generation, and a playable creative sample remain pending. Keep SPEC acceptance partial until that review is completed.
