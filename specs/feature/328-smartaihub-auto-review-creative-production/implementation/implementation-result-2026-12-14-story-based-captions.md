# Story-based captions and hashtags — 2026-12-14

## Root cause

- The staged caption context populated story/topic details only for Tips & Knowledge. Visual Entertainment passed no `contentContext`, so the shared caption Skill fell back to its product-first instructions and generated product-category hashtags even when the job's story plan was selected.
- The caption UI also described product details as the input and preferred product images over storyboard shots, reinforcing the wrong direction.

## Change

- Visual Entertainment caption context now carries the selected story title, summary, angle and draft, creative metadata, narrative dynamics, visual events, active character names, and concise storyboard beats.
- For Visual Entertainment, product facts are omitted from the LLM prompt. If the selected source is a product image, it is labeled and treated only as a supporting visual reference. The caption and hashtags are directed to the story, characters, genre, premise, and series.
- Tips & Knowledge keeps the selected topic and practical takeaway as its focus. Product details are optional context, and hashtags follow the topic, benefit, and audience.
- Product Review and Product Inspired keep product-first generation. The caption UI now explains the active mode and prefers a storyboard image for Visual Entertainment and Tips & Knowledge while retaining product-image preference for reviews.
- Updated both app-owned caption Skill manifests to version `1.1.0` with the mode-specific rules.
- Integrated code revision: `dc34b82fddbb40f5382b8025c98e5f2b4131d7a2`.

## Verification and deployment

- TypeScript `transpileModule` syntax checks passed for the two changed server files and the caption UI; `git diff --check` passed; the two caption Skill manifests match.
- The immutable build and deploy completed through `legacy-debian-dev`, generation `991`, release `smartspec-web-dc34b82fddbb40f5382b8025c98e5f2b4131d7a2-127b05b0ae87`, artifact digest `sha256:2e28163024a4f5360faf949cc8ad90e21613575614c1b6ce87197d34aa7ba94f`.
- Deployment receipt: `/mnt/SmartSpecDev/.cache/codex/canonical-sources/.development-build-results/f29801373bfd4154c0d8/development-deployments/smartspec-web-dc34b82fddbb40f5382b8025c98e5f2b4131d7a2-127b05b0ae87-991.json`. The receipt reports `DEPLOYED_VERIFIED`; both web and Node worker report revision `dc34b82fddbb40f5382b8025c98e5f2b4131d7a2` and healthy status. Public `https://smartaihub.app/health` returned HTTP 200.
- Automated tests and authenticated caption generation were not run. Existing saved captions are not rewritten by deployment; regenerate Caption and Hashtag in the workbench to see the new mode-specific result. Keep feature acceptance `PARTIAL` pending authenticated caption review and the existing playable-sample validation.

## Scoped verification record

| Profile | Revision and scope | Time (Asia/Bangkok) | Resource evidence and outcome |
| --- | --- | --- | --- |
| `quick` | `dc34b82fddbb40f5382b8025c98e5f2b4131d7a2`; TypeScript `transpileModule` for changed TS/TSX files plus `git diff --check` | 2026-12-14 22:40:59 | Completed in under one second; syntax, mirror, and patch checks passed. Automated tests were not run. |
| `package` | `dc34b82fddbb40f5382b8025c98e5f2b4131d7a2`; `pnpm run release:web:linux -- --target legacy-debian-dev --required-integrated-revision dc34b82fddbb40f5382b8025c98e5f2b4131d7a2` | 2026-12-14 22:35–22:39 | Host available 25,653,972 KiB; memory PSI avg10 0.14; effective user-slice memory 6,760,936,864 bytes. Build and deployment completed; generation 991 and public health verification passed. |

## Next action

Regenerate a Visual Entertainment caption and a Tips & Knowledge caption in the authenticated workbench and confirm each caption and hashtag set follows its story/topic. Continue the existing dialogue and playable-sample validation; keep acceptance `PARTIAL` until those authenticated checks pass.
