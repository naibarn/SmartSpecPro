# TDD Guidance

1. First add shared contract tests proving `tips_knowledge_commerce` normalizes and unknown settings fall back to `auto`, 3 ideas, and `no_sales_cta`; preserve both legacy content modes.
2. Add UI tests for selecting the new mode and editing subtone/count/CTA; confirm the defaults and that old modes do not show Tips controls.
3. Add Story Arc planner focused tests for a single and multi-topic Tips request: prompt includes useful knowledge, product-as-helper, CTA, optional Page DNA/audience; schema accepts the configured number; existing modes still request 3 options and keep their prior directions.
4. Add a staged-service test proving the settings reach `conceptsOnly` planning and selected product identity remains in the resulting plan. Existing affiliate lookup remains the unchanged source of affiliate URL.
5. Run focused Vitest files first. Then run the fastest applicable UI/server integration check and fast integration gate. Do not run `npm run typecheck` locally.

Expected red state: new content mode/settings and planner behavior are absent; normalization, UI, and prompt assertions fail before implementation.
