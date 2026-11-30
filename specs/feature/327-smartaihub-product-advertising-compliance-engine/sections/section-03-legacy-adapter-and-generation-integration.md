# Section 03 — Legacy adapter and generation integration

## Objective
Use the Core evaluator from SmartAIHub Legacy without replacing product, generation or job pipelines.

## Ownership
New Legacy `compliance` service/adapter files and focused product intake/generation integration. Shared Auto Review files are user-dirty; inspect their diff and merge only narrow hunks, never overwrite or stage unrelated changes.

## Required behavior
Classify with identity/brand/SKU/intended use and official/manual evidence; marketplace category is only a hint. Integrate URL/import product, script/storyboard, media, captions/hashtags/CTA and vertical-drama tie-in as checks around existing stages. Persist detailed results in the app data plane. Rewrite/replacement creates new artifact refs; preserve old artifacts and story continuity. Service failure keeps drafts and story-only work usable.

## Completion evidence
Focused intake, tenant isolation, generation continuity, rewrite/replacement, artifact preservation and outage tests pass.
