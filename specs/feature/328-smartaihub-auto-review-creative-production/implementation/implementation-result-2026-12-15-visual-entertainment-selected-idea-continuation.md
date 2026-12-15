# Visual Entertainment selected-idea continuation

## Change

Selecting one of the generated Visual Entertainment stories now starts the existing Auto Storyboard Review confirmation flow with that exact story as the input. The confirmation describes drafting its storyboard and dialogue. Confirming starts the selected-story run and opens its workbench; it does not return to the three product-review idea step. The selected story also suppresses product-review keywords and keeps the optional guidance focused on that story.

## Verification

- Focused UI regression tests passed against integrated source `65cb8ac7278507dc7a79c92ec75533918932be26`: 2 passed, 12 skipped. Coverage checks the direct selection handoff and selected-story confirmation presentation.
- Deployed to `legacy-debian-dev` (`https://smartaihub.app`) as release `smartspec-web-65cb8ac7278507dc7a79c92ec75533918932be26-5b72200d3910`, generation 996. The controller reported `DEPLOYED_VERIFIED`; `smartspec-web.service` and `smartspec-node-worker.service` report the integrated revision and health HTTP 200.
- Release receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-65cb8ac7278507dc7a79c92ec75533918932be26-5b72200d3910-996.json`.
- Public page and selected-story UI assets returned HTTP 200. The delivered story chunk `MarketplaceCaptureProductDetail-Ce_snIf1.js` has SHA-256 `8221b161403a71d665c36269dee3c8c1ef092bbbe3851adfe37a51b9a57c8888` and includes the confirmation copy for using the selected story.

## Remaining acceptance

An authenticated user still needs to generate and select an idea on the deployed site, confirm the continuation, and inspect the resulting storyboard, dialogue, and playable output. Automated tests and deployed static assets do not establish provider-generated story or video acceptance; keep SPEC 328 partial until that review is recorded.
