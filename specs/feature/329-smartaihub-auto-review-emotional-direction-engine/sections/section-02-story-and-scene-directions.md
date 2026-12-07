# Section 02 — Existing story call and scene direction

- requirement_ids: AC-329-02, AC-329-03, AC-329-04, AC-329-05, AC-329-09, AC-329-10, AC-329-11
- objective: local deterministic direction composition in the existing story call and map direction to existing shots, including category-anchored product-inspired stories, stronger truthful review hooks, and distinct detailed concept options.
- owned_paths: `marketplaceAutoReviewStagedPipelineService.ts`, `marketplaceAutoReviewStoryArcPlanner.ts`, `marketplaceAutoReviewUsedConcepts.ts`, concept-history and planner tests.
- prerequisites: section-01 optional metadata shape.
- completion_predicate: no added model call or required response field; existing prompts keep the broad product category central in product-inspired ideas/scripts, request a compelling truthful review hook with a supported audience-fit recommendation, and provide prior shown ideas as prompt-only context while giving each concept a distinct angle and detailed summary using an existing per-run variation cue; only existing shot IDs receive optional directions.
- verification: unit and planner tests.
- evidence: plan/prompt assertions and stable shot ID assertions.
- fallback: resolver failure leaves existing request and generated plan usable.
- blocker_challenge: preserve current LLM structured schema, append hint in existing prompts.
