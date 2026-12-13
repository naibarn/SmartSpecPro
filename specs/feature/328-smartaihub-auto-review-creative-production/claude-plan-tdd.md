# Focused Test Plan — Section 06

1. Planner accepts open values such as `surreal_comedy`, `absurd_storytelling`, a custom format name, narrator mode, plot structure and visual events; none is restricted to a fixed enum.
2. Prompt builder carries comedy/narrative/narration/visual direction through to image/video prompts and does not add a beat count or fixed event cadence.
3. A visual-only plan with no dialogue is represented without adding speaker/lip-sync requirements; dialogue and legacy plans continue to parse.
4. Reel and Photo post attribution stores the actual persisted creative metadata from the run, including free-form format and Page DNA snapshot when available.
5. Social analytics returns those recorded tags and retains null/missing metrics in coverage instead of claiming zero or inferred performance.
