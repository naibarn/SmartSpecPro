# Section 03 — Image/video hints and unchanged voice adapter

- requirement_ids: AC-329-04, AC-329-05, AC-329-07, AC-329-09, AC-329-12
- objective: attach short scene direction to existing image/video prompts, put localized no-subtitle and no-simultaneous-mouth-movement instructions first in Auto Review video prompts, support product-free/product-present story scenes, and keep TTS request contract unchanged.
- owned_paths: existing prompt builders, planner tests, video prompt composer tests, and focused staged audio tests if needed.
- prerequisites: section-02 scene metadata.
- completion_predicate: optional prompt hints bounded to existing prompt budgets; localized subtitle/turn-taking instructions appear first; no voice provider parameters added.
- verification: prompt unit tests and fault injection.
- evidence: exact fallback prompt and one-call assertions.
- fallback: pass original prompt/dialogue through.
- blocker_challenge: inspect provider adapter capabilities; do not infer unsupported expressive fields.
