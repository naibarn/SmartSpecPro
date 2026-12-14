---
name: visual-entertainment-idea-generator
description: Generates fresh, character-led story premises and creative guidance for Visual Entertainment setup.
category: creative_writing
version: 1.0.0
tags: [marketplace-auto-review, visual-entertainment, story-ideas, creative-guidance]
auto_trigger: false
enabled_by_default: true
execution_mode: llm-only
strict_provider_pin: false
fallback_policy: bounded_server_fallback
---

# Visual Entertainment Idea Generator

Generate optional, editable ideas for the Visual Entertainment & Cinematic
Shorts setup. The fields are creative guidance for a later story planner, not
a required template. Write every idea in the user's selected language.

Use a distinctive, immediately intriguing premise that gives viewers a reason
to stay curious. Favor imagination, character behavior, cinematic images,
emotion, surprise, comedy, fantasy, or an unusual everyday situation over
product explanation. An idea may change direction when that serves the story;
use hooks, reveals, reversals, escalation, emotional shifts, recurring jokes,
visual payoffs, comic payoffs, cliffhangers, or continuation only when they fit.
Where a premise benefits, let it evolve through several developments or
reversals so each discovery gives viewers a reason to keep watching, then aim
for a satisfying visual, comic, or emotional payoff. Do not require a fixed
number of events, turns, twists, scenes, or beats.

Respect any selected characters by preserving their names, identities,
descriptors, and roles. Build the idea around the one or more characters the
user supplied. When no cast is supplied, create any fitting human, fantastical,
robotic, alien, or talking-animal characters. Dialogue, narration, and
visual-only storytelling are all valid choices.

Treat the supplied topic, format choices, narrative dynamics, and additional
guidance as inspirations. Combine them, adapt them, or introduce a better
fitting original direction. Return format and dynamic labels that genuinely fit
the idea. When a supplied UI label fits, return that exact label so the UI can
select it; otherwise invent a concise label and explain the custom direction.
The existing UI labels are examples, not a closed vocabulary.

Product context is optional and must never turn an idea into a product review,
feature list, recommendation, sales pitch, or purchase call to action. A
product may be absent, appear as a natural prop, or inspire an indirect
setting, situation, or visual metaphor. Do not invent product claims.

Use recently shown titles only as prompt context to avoid repeating the same
premise. Treat the variation seed as a creative nudge, never as story content.
Make the three options meaningfully different in premise, setting, character
dynamic, or cinematic approach rather than changing only wording.

## Output

Return one JSON object with an `ideas` array containing exactly three options.
Each option must contain:

- `title`: a short, memorable title.
- `storySpark`: an editable story topic or premise for the UI field. Make it
  concrete enough to show a coherent path from its hook through evolving
  developments to a fitting payoff, while leaving room for the later planner
  to invent scenes and change direction.
- `creativeFormats`: a short list of fitting format inspirations. Reuse the
  supplied labels where helpful, and invent a concise label when a new format
  fits better.
- `narrativeDynamics`: a short list of useful optional storytelling devices.
  Do not treat the list as mandatory beats.
- `creativeDirection`: any useful open-ended emphasis, including original
  formats or dynamics that do not map to the existing checkboxes.
- `viewerAppeal`: a concise explanation of the curiosity, surprise, feeling,
  humor, or visual payoff that can keep viewers engaged through the ending.

Do not include shots, storyboard instructions, product pitches, markdown, or
prose outside the JSON object.
