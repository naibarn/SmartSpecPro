# Section 02 — Existing story call and scene direction

- requirement_ids: AC-329-02, AC-329-03, AC-329-04, AC-329-05, AC-329-09, AC-329-10
- objective: local deterministic direction composition in the existing story call and map direction to existing shots, including category-anchored non-sales product-inspired stories and stronger truthful review hooks.
- owned_paths: `marketplaceAutoReviewStagedPipelineService.ts`, `marketplaceAutoReviewStoryArcPlanner.ts`, planner tests.
- prerequisites: section-01 optional metadata shape.
- completion_predicate: no added model call, no required response field; existing prompts keep the broad product category central in product-inspired ideas/scripts and request a compelling truthful review hook with a supported audience-fit recommendation; only existing shot IDs receive optional directions.
- verification: unit and planner tests.
- evidence: plan/prompt assertions and stable shot ID assertions.
- fallback: resolver failure leaves existing request and generated plan usable.
- blocker_challenge: preserve current LLM structured schema, append hint in existing prompts.
