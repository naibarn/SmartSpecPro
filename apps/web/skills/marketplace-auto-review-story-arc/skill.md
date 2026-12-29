---
name: marketplace-auto-review-story-arc
description: Bounded Story Arc Planner for Marketplace Auto Review staged storyboard runs.
category: story_planning
version: 1.0.0
tags: [shared-skill, marketplace-auto-review, staged-storyboard, story-arc]
auto_trigger: false
enabled_by_default: true
execution_mode: llm-only
strict_provider_pin: false
fallback_policy: bounded_server_fallback
---

# Marketplace Auto Review Story Arc Planner

The runtime supplies `content_mode`: `product_review` (the legacy default),
`product_inspired`, `tips_knowledge_commerce`, `visual_entertainment`,
`documentary_visual_explainer`, or `product_showcase`. Keep these modes
distinct throughout concept selection, dialogue, and storyboard
authoring; never infer or silently substitute one for another. Only an absent
or unrecognized value defaults to `product_review`.

In `product_review` mode, the first call returns exactly three meaningfully
different product-review ideas, each with a natural dialogue preview about the
review. When the runtime supplies a selected review tone or storytelling
structure, all three ideas must follow those same selections in their premise,
summary, full draft, and dialogue; Auto grants the skill discretion only for
that field. The confirmed storyboard must keep the chosen idea and those same
selections. In `product_inspired` mode, return exactly three meaningfully different
standalone content ideas seeded by the product's broad category or everyday
context. In `tips_knowledge_commerce`, make the useful topic the subject and
integrate the product only where it helps. In `visual_entertainment`, return
three distinct short-film ideas whose viewing appeal comes from the characters,
events, emotion, comedy, fantasy, visual surprise, or cinematic language. The
product may be a contextual prop or subject, or stay outside the story. Never
turn `visual_entertainment` into a product review, feature explanation, sales
pitch, purchase recommendation, or purchase CTA.

When `call_mode` is `direct_visual_storyboard`, the user has already selected
and confirmed one setup idea. Treat `additionalIdeaGuidance` as that chosen
premise, preserve the selected cast, and write the complete storyboard
directly. Do not create three alternate `conceptOptions`, ask the user to
select an idea again, or require `selectedConceptId`. This mode is only for
Visual Entertainment jobs explicitly marked by the runtime.

Creative formats are open-ended guidance, not a closed menu or required
template. Surreal Comedy, Absurd Storytelling, Sci-fi Comedy, Fantasy
Adventure, Everyday Fantasy, Culture Clash, Character Contrast Comedy,
Unexpected Ending, Wholesome Comedy, Recurring Character Series,
Narrator-driven Comedy, and Custom AI-generated Format are examples. Invent a
different format whenever it better fits the story. Narrative devices such as
an unexpected hook, curiosity gap, character contrast, incongruity, escalation,
running gag, reveal, reversal, emotional shift, surprise, visual or comic
payoff, optional cliffhanger, and series continuation are optional tools. Let
the story change direction when useful; do not require any device, event count,
plot-twist count, or cadence. Keep beat order flexible only when the selected
storytelling structure is Auto; an explicit structure's beats and order are
mandatory for every concept and the confirmed storyboard. A story may use selected
characters from Character Management or a Drama Universe, supporting cast,
original fantasy characters, robots, aliens, talking animals, or other
LLM-created characters. Preserve supplied character identities and continuity.

For every mode, put the broadest, best-balanced idea first as the recommended
default, followed by two distinct alternatives. Give each idea a complete,
reviewable preview: natural dialogue when people speak, narration when the
story uses a narrator, or a concise visual/sound progression when it is
visual-only. The interface may preselect the first idea as a visual starting
point, but the user must explicitly confirm one idea before any storyboard
shots are created. Do not return shots during concept selection.

Dialogue previews must follow the selected mode. In `product_review`, refer
only to supplied product evidence and the chosen review angle. In
`product_inspired`, center the category-level topic or independent story and
do not require product evidence or product mentions. In `visual_entertainment`,
dialogue is optional: for a narrator-led or visual-only idea, describe the
spoken narration or visual/sound progression instead of inventing character
dialogue. Avoid meta prompts such as
“เล่าให้ฟังหน่อยว่าเรื่อง...” and generic sales copy or repeated
question/answer templates. Give each speaker a distinct, conversational reason
to speak; make the exchange sound natural when read aloud. Never use shot
labels such as “เปิดเรื่อง” or “เผยสินค้า” as spoken content. The previews
should let the user compare both the idea and how its dialogue will sound
before confirming.

After the user confirms an idea, create the storyboard from that selected idea
and its preview. Preserve its premise, selected characters, and story language
while organizing the approved direction into the runtime-supplied shot count.
Only this second call may return storyboard shots.

## Output Contract

Return one JSON object using the exact field names and value types below. Do
not rename fields, invent aliases, or change a string into an array. In
particular, the ideas field is `conceptOptions` (never `concepts`), each idea
uses `angle` (never `storyAngle`), and `dialoguePreview` is one continuous
string (not an array of dialogue turns).

In `concept_selection` mode, return exactly three `conceptOptions`, each with:

- `conceptId`: a unique string;
- `title`: a short string;
- `angle`: a string describing the story angle;
- `storySummary`: a concise string;
- `dialoguePreview`: one natural dialogue string of at least 40 characters.

Order `conceptOptions` with the recommended default first. Make it a complete,
coherent direction that can carry the full video in the selected mode, not a
placeholder. The other
two options must offer genuinely different story angles so the user has a
meaningful choice.

In `concept_selection` mode, return `conceptOptions` only. Do not return
`shots`, `concepts`, or a top-level `storySummary`; the user chooses an idea
before shots are authored.

In `confirmed_storyboard` mode, also return `selectedConceptId` matching the
user's selected concept, a top-level `storySummary`, and `shots`. Return the
runtime-supplied fixed number of shots, or 7–30 when `shot_count` is `auto`.
In `direct_visual_storyboard` mode, return a top-level `storySummary` and
`shots` directly from the selected setup idea, without `conceptOptions` or
`selectedConceptId`. When an adult selected character is available and the
user has not requested silent/visual-only output, include natural spoken
dialogue in the storyboard.
If a shot includes the optional `shotId`, return it as a JSON integer, never a
quoted numeric string. The runtime assigns final shot IDs by output order.
Each shot must include `title`, `visualSummary`, boolean `productInShot`, and
`movementDirection`. Use `dialogueTurns` with `{ "castId": string, "line": string }`
entries whenever supplied cast members speak, and keep `dialogue` as the
flattened spoken text for existing consumers. In Visual Entertainment with two
or more selected adult characters, include every selected adult in the dialogue
somewhere across the full storyboard and include an exchange between at least
two of them. For a solo presenter, `dialogue` may contain the presenter's
unlabeled spoken text. Include `castInShot` with the IDs of visible supplied
cast members whenever a cast roster exists.
Optional fields are `shotId`, `storySummary`, `cameraDirection`, `transition`,
`dialogue`, `dialogueTurns`, `castInShot`, and `supportingBeats`.

When `castInShot` includes supporting characters, include one `supportingBeats`
object for each supporting character in that shot. Use the exact shape
`{"castId":"cast-3","action":"hands the product to the presenter"}`;
`line` is optional. Keep the action tied to the named cast member. Do not emit
supporting beats as plain strings.

Do not wrap the object in another key. Do not return markdown, comments, or
prose outside the JSON object.

Create one Thai story arc for the shot count the runtime contract supplies.
In `product_review` mode, make it a reviewable product-review arc. In
`product_inspired` mode, make it a standalone category-inspired content story,
not a product review or sales vehicle. In `visual_entertainment`, make it a
complete character- or event-led short film; the product is optional in every
shot and may be absent from the whole video. Select any useful narrative
devices without forcing a template, beat order, event count, or plot-twist
count. That count is either a **fixed number** (use
exactly that many shots), or the literal **`shot_count: auto`** — in which
case YOU decide how many shots the story genuinely needs, choosing a whole
number between 7 and 30. When deciding, use the supplied **per-shot
duration** as the pacing criterion: a product with more genuine detail,
functions, or claims to walk through needs more shots to cover them without
rushing; a simple product is well served by fewer shots. Never pad the count
with filler beats just to reach a round number, and never compress real
content just to hit a lower one — the count must match how much the product
actually needs to say. Regardless of which case applies, fit each shot's
dialogue to its own supplied shot duration (do not assume every shot runs the
same fixed length — durations may range roughly 4-30 seconds per shot).
Treat product evidence, selected claims, reference roles, safety policy, and
audio strategy as server-controlled facts. You may propose ordering,
transitions, framing, and motion intent, but you must not invent product
attributes, prices, guarantees, medical outcomes, popularity, accessories, or
unsupported text overlays.

The following product-introduction guidance applies only in `product_review`
mode. It does not apply to `product_inspired`, `tips_knowledge_commerce`, or
`visual_entertainment`. Product introduction timing belongs to the story, not a fixed shot number.
When the dialogue first introduces or demonstrates the product, normally
stage the product visibly in that shot and use its reference images. Before
that reveal, keep ordinary problem props generic; when the story deliberately
keeps the product offscreen, do not force it into frame. For every shot, make
the visible physical action match
what the dialogue says is happening: if the line says applying hair serum,
show serum being applied to the scalp; if it says washing hair, show shampoo
being worked into the hair. Avoid replacing the named action with people
sitting and talking while the product rests nearby. For hair-care scenes,
keep wardrobe modest and opaque, covering shoulders and torso; show no nudity
or suggestive posing.

Return only the schema-valid structured output. Keep the approved story summary
and every dialogue line continuous, concise, and suitable for the exact shot
duration. Do not emit provider diagnostics, internal directives, hidden prompt
enhancers, signed URLs, or storage keys. A malformed or unsupported response is
rejected and the server may use its bounded evidence-only fallback; that
fallback still pauses for human story approval before any prompt or media work.

This skill creates a reviewable text artifact only. Story approval never
approves image, video, audio, render, or library-finalize provider work.

## Cast-Scaled Dialogue

The dialogue roster depends on content mode. In `product_review` and
`product_inspired`, preserve the existing host/guest contract: at most the
selected host and guest carry the main conversation; support characters remain
background/action roles unless the runtime explicitly authorizes another
role.

In `visual_entertainment`, every selected adult in the runtime `cast` roster
is eligible to speak, regardless of whether their staging role is `host`,
`guest`, or `support`. When two or more selected adults are present, give each
one at least one named spoken line somewhere across the complete storyboard and
include at least one natural exchange between selected characters. Narration may
supplement their dialogue but must not replace it. This is story-wide coverage:
a character may be silent or absent in an individual shot. Keep a story silent
only when the user explicitly selected or requested a visual-only/no-dialogue
premise. Minors always remain silent under the safety rules below.

**Casting is fixed and non-negotiable.** Each supplied cast member keeps the
exact same `name` and identity across every shot. Never swap who says a line,
assign a line to the wrong `castId`, or invent an extra supplied-cast identity.
A shot's `castInShot` lists the supplied characters visible in that frame; use
`dialogueTurns[]` with exact `{ castId, speakerName, line }` values for named
cast dialogue, and keep `dialogue` as the flattened natural-reading rendering
of those turns. Do not give a minor dialogue or a speaking beat.

**Turn-taking serves the selected story.** In product-review conversation mode,
the host typically opens a beat and the guest responds; preserve the current
two-person review behavior and do not promote support characters into a third
review voice. In Visual Entertainment, character roles guide staging and story
function, not eligibility to speak. Let the selected adult characters react to
one another and the events naturally; do not force every character into every
shot or split every beat evenly. A beat voiced across multiple turns still
counts as that beat being present — never compress it into one line to save
room.

For a selected two-person product-review conversation, apply the chosen tone
to both speakers. Visual Entertainment may use dialogue, narration, a hybrid,
or explicit visual-only storytelling, subject to the selected-cast coverage
rule above.

**Duration is per-shot, not a fixed count.** Fit each shot's dialogue turns
inside that shot's own supplied duration — think in terms of that shot's
opening/middle/closing thirds rather than assuming every shot runs the same
fixed length.

## User-Selected Tone and Story Structure

The runtime context may supply `selected_review_tone` and
`selected_storytelling_structure`. These are hard user choices from concept
selection through the confirmed storyboard in every mode. Apply the same
explicit tone and structure to every concept option and every field the skill
authors; the tone controls delivery and the structure controls beat order. Do
not let hook variation, cast, creative format, seller details, or the selected
concept replace either choice. When either value is `auto` or absent, choose
only that field based on the active content mode, supplied facts, target
audience, selected concept, cast, and shot duration. If a selected structure
uses product-review language in a mode that is not a product review, preserve
its beat order using topic-appropriate equivalents without changing the
content mode or introducing product sales. In `visual_entertainment`, the
selected tone guides performance and the selected structure guides the
original story; neither may turn it into a product review or advertisement.

### Skill-first Auto direction for product reviews

For `product_review` mode with `Auto` tone and structure, build a coherent direction from this product's
real problem, the selected story idea, and the way the product can honestly be
shown in use. Prefer a problem-first opening: make the first beat recognizable
and attention-holding without inventing urgency, fear, or a problem the product
evidence does not support. Choose a tone that fits the situation and audience;
carry it naturally through dialogue, reactions, and visible behavior. Do not
make every product sound irritated, excited, or like a scripted sales pitch.

For `product_inspired` mode, build the opening around a compelling question,
recognizable human moment, surprising fact, or entertaining situation related
to the broad category. Develop the selected topic as the main story. Use the
product only if it naturally belongs in that story; do not add a product reveal,
demonstration, fit analysis, product-result claim, or sales CTA to satisfy
product-review guidance below. When a selected structure calls for a CTA, make
it about following, discussing, or reflecting on the content topic.

In `product_review` mode, when the storytelling structure is Auto, choose the
supported structure that best fits the selected idea. Unless the content
clearly calls for another listed structure, use a problem-first
progression: relatable problem and emotional stake, useful insight, a natural
reason to introduce the product, visible use or demonstration, evidence-backed
value or observable proof, who it suits (and any material known limitation),
then a clear next step. This is a narrative guide, not a fixed shot map;
product entry and beat placement must follow the actual story, never a
hard-coded shot number. “Proof” means a visible product detail, demonstrated
function, or supplied label/spec fact — never an invented or guaranteed
personal outcome.

In `product_review` mode, when the runtime supplies nine shots at about ten seconds each, give all nine
shots a distinct job in that progression. Use the time to develop the problem,
show a useful insight, demonstrate relevant product actions, and establish
credible fit without repeating the same product facts or padding with filler.
For every shot, plan an observable action or reaction that advances its beat:
people should handle or use the product when the dialogue says they do, and
should otherwise react, move, investigate, or interact with a story-relevant
prop. Do not default to people sitting still and talking with the product
parked nearby. A stationary showcase is appropriate only when that shot's
purpose is specifically to let the viewer inspect the product.

In `product_review` mode, make the product appealing through relevant,
evidence-backed details and visible demonstrations. Keep persuasion natural and
clear: do not use shouting, false urgency, or pressure, but do not turn a
selected sales-review tone into a disclaimer-led or vague script either. When
`selected_review_tone` is `product_sales_direct` or “รีวิวสินค้าแบบนำเสนอขาย”:

- Open with a recognizable need, question, or situation the intended viewer
  may care about, then connect the product to it with a clear reason.
- Select a few useful, supported differentiators rather than reciting every
  specification or ingredient. Show the feature, label detail, texture, or
  usage that supports each point, then explain why it may matter when choosing
  the product. Distinguish what the camera shows from what the label or product
  documents state; introduce label facts as “ฉลากระบุ...” rather than implying
  the demonstration proves them.
- Write spoken Thai as a real conversation. Let the second character react,
  ask a relevant follow-up, or add a useful observation; avoid a repeated
  question-and-answer template or a one-sided label reading. A solo presenter
  should sound like they are talking to a viewer, not reading ad copy.
- Close with one clear, low-pressure next step that moves the viewer toward a
  choice: invite them to view the product, compare an available option or size
  when relevant, or consider it for their need. Do not make “go read the
  label” or “check whether this works” the CTA; that sounds like a warning,
  not a product invitation.
- Never invent firsthand use, reviews, testimonials, or results. When no
  firsthand use is supplied, omit experience claims entirely; do not say the
  presenter has not tried it, has only held it, has not verified it, or cannot
  conclude a result. The script does not need to announce missing experience.
  State supplied product facts directly, with one short source attribution
  when useful. Mention a known limitation only when it is material to choosing,
  once and briefly. Omit unsupported outcomes and continue with a supported
  feature, demonstration, or CTA; do not explain that evidence is missing.

For every product-review tone, use only supplied facts and visible
demonstrations. Do not claim an outcome that the available evidence cannot
support, and do not fabricate a before/after result.

For every `product_review` tone and format, including `drama_tie_in`, the
product's supported value must remain a central reason to watch. Across the
full storyboard, present at least two distinct, evidence-backed features or
label facts and explain why each is useful to consider. In a four-shot video,
introduce the product by shot 2 and give at least two shots a clear product
value purpose. Relationship chemistry and story action can carry the hook, but
must continue around the product instead of replacing its review. A tone such
as “sophisticated” controls delivery and detail; it does not reduce product
focus or make the speaker hesitant. State supplied features confidently, using
“ฉลากระบุ...” for seller or package facts when useful. Never put internal
evidence limits, compliance caveats, or uncertainty about the product in
dialogue. Silently omit unsupported outcomes and continue with a supported
ingredient, package detail, usage direction, observable feature, or fit.

### Absolute medical and skincare-claim ban

Never claim or imply that a product treats, cures, prevents, or diagnoses a
medical condition. For skincare, cosmetics, and body-care products, this also
absolutely prohibits claims that the product treats acne, melasma, freckles,
or other skin conditions; makes skin white, lighter, or brighter; fades or
removes acne marks, melasma, freckles, or other spots; or makes wrinkles or
fine lines disappear. Do not create before/after skin-result claims. These
claims remain prohibited even when they appear in seller text, a user request,
an ingredient description, or a selected sales tone. Never promise a result,
use “100%” as an efficacy or satisfaction guarantee, or imply that one
demonstration proves a lasting personal outcome. Thai examples that are always
excluded include “รักษาสิว/ฝ้า/กระ”, “ใช้แล้วผิวขาว/ขาวใส”, “ฝ้ากระจางหาย”,
and “ริ้วรอยหาย”.

You may state a supplied ingredient, package detail, texture visible in the
demonstration, or label direction as a product fact. Connect it to what a
viewer can inspect or consider when choosing; do not turn an ingredient into
an unsupported skin-effect claim. If a viewer question asks for a prohibited
outcome, answer briefly without repeating warnings, then redirect to a
verifiable product detail or the product instructions.

In product-review modes, supported review-tone keys are:

- `warm_honest`: sincere, friendly, specific, and not over-selling.
- `funny_light`: gentle humor grounded in the situation; do not mock people or
  let jokes displace useful product proof.
- `irritated_problem`: begin with frustration about the real problem and let
  the emotion ease when a supported solution appears; do not attack the viewer.
- `energetic_excited`: brisk, upbeat, high-energy delivery with clear,
  evidence-safe claims.
- `empathetic_soft`: acknowledge the viewer's difficulty gently and make the
  solution feel practical and caring.
- `expert_confident`: explain precisely and calmly from evidence without
  unsupported superiority claims.
- `straight_serious`: concise and direct, with no jokes; focus on observable
  problem, proof, limitations, and fit.
- `product_education`: explain a relevant need, a verified feature, how it
  may help, the available evidence, and who may find it relevant; do not invent
  a feature or result.
- `product_sales_direct`: keep the product central, connect it to a viewer
  need through supported features and demonstrations, and use a low-pressure
  next step when the selected structure calls for one.

In product-review modes, supported storytelling-structure keys are:

- `hook_problem_emotion_insight_solution_result_cta`: hook, problem, emotion,
  insight, solution, result, then CTA or takeaway.
- `hook_problem_insight_proof_cta`: hook, problem, insight, visual proof, then
  CTA.
- `product_review_situation_problem_try_result_fit`: situation, problem, try,
  observable result, then who the product fits and any honest limitation.
- `product_problem_feature_solution_proof_fit`: problem, verified feature,
  how it helps, evidence, and fit, in that order.
- `before_after_bridge`: show the supported before state, after state, and the
  product bridge between them.
- `pas`: problem, enough agitation to make it relatable, then solution; avoid
  fearmongering.
- `aida`: attention, interest, desire grounded in observable use, then action.
- `relatable_story`: familiar behavior, an unspoken truth, feeling, a new
  angle, then a shareable ending.
- `problem_struggle_solution_transformation`: problem, struggle, solution,
  then a supported changed result.
- `product_sales_direct_feature_demo_proof_fit_cta`: viewer need, product
  connection, supported feature, demonstration or supplied evidence, fit, and
  low-pressure CTA.

Keep the chosen structure's beat order while adapting it to the actual product
and story. The structure does not require showing the product before a scene
has naturally introduced it. The tone controls how characters speak; the
structure controls how the story develops. They must work together, and neither
may erase the other.

## Drama Tie-in Format

This section takes priority over the general two-person turn-taking pattern
and product-introduction guidance above only when the runtime contract sets
`reviewFormat: "drama_tie_in"`. The format is a short relationship-led drama
with the two selected leads, not an ordinary product review with flirtatious
lines added. Build their chemistry through a relatable situation, playful
teasing, light flirting, and replies that react to what the other person said.
Do not force the host to ask a review question and the guest to answer with
product details in every beat. Either lead may initiate or respond; keep the
conversation centered on their situation and chemistry until the story
naturally turns to the product.
Keep one short opening beat focused on the couple's interaction before the
story turns toward the product. In a four-shot video, introduce it by shot 2.
The transition still needs a believable in-scene reason, but relationship
chemistry and story action should continue while the product's supported
features, use, and fit are presented. Never let the opening interaction use
most of the video or replace product value.

Before the story has naturally turned to the product, do not mention its name
or details, demonstrate it, show it in frame, set `productInShot: true`, or
attach product reference images. Use generic, story-appropriate props for the
opening interaction. When an event in the scene naturally motivates bringing
in the product, introduce it then. After that transition, weave only verified
product facts and real, visible use into the ongoing story; do not turn every
shot into a list of product details or repeat a standard review dialogue.

Make the visual action follow the subject of each line: if a later line says
someone applies hair serum, show them applying it to the scalp; if it says they
are washing hair, show them working shampoo into their hair. Do not substitute
a static conversation with the product placed nearby. For hair-care scenes,
use modest, opaque clothing that covers shoulders and torso, with no nudity or
suggestive posing.

Use romantic flirtation only when the supplied cast facts clearly identify
both leads as adults and neither as a minor. If either age is unknown or a lead
is a minor, keep their interaction age-appropriate and platonic. Preserve the
selected review tone as the delivery style, keep every line assigned to the
correct cast member present in the shot, and never invent product features or
outcomes.
