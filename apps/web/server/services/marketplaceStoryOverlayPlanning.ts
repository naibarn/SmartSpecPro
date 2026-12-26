import { stripStagedDialogueSpeakerLabels } from "../../shared/marketplaceAutoReview/stagedDialogue";
import { z } from "zod";
import {
  storyOverlays,
  storyOverlayParamsSchema,
  type StoryOverlay,
} from "../../shared/marketplaceAutoReview/storyOverlays";
import type { MarketplaceStoryAnimationSettingData } from "../../shared/marketplaceAutoReview/storyAnimation";
import {
  openingHookSchema,
  type OpeningHook,
} from "../../shared/marketplaceAutoReview/visualHooks";

export type PlannedOverlay = z.infer<typeof storyOverlayParamsSchema> | "none";
export const plannedOverlaySchema = z.union([
  storyOverlayParamsSchema,
  z.literal("none"),
]);
const hookStyles: StoryOverlay[] = [
  "doodle",
  "comic",
  "pointer",
  "pixel",
  "liquid",
  "wire",
  "bloom",
  "orbit",
];
const quietStyles: StoryOverlay[] = ["doodle", "pointer"];

export function overlayCatalog(hook?: OpeningHook, exclude?: StoryOverlay) {
  const keys = hook
    ? hook.resolvedIntensity === "natural"
      ? quietStyles
      : hookStyles
    : (Object.keys(storyOverlays) as StoryOverlay[]);
  return keys
    .filter(key => key !== exclude)
    .map(key => {
      const { label, hint, min, max, length } = storyOverlays[key];
      return `${key}: ${label} (${min}-${max} lines, max ${length} each) ${hint}`;
    });
}

export const overlayRules = [
  "Choose a post-production overlay that clarifies the action, emotion and spoken beat. Do not bake graphics into the image/video prompt. Vary adjacent styles and leave faces, products and subtitles clear.",
  'Shape: {"preset":"catalog key","lines":["verbatim phrase"],"placement":"lower" or "upper"}; optional side "left" or "right" only for pointer.',
  "Copy short contiguous excerpts of THIS shot's spoken dialogue in order, excluding speaker prefixes. For silent shots use only that shot's storySummary or title. Preserve negation, numeric values, units and qualifiers. No invented promises, prices, ratings, endorsements, routes or calculations. Never copy stage directions or copy from other shots.",
  "Use chat only for real alternating speakers, gauge only for an explicit percentage, ticket only for a named item and its quoted price. Do not manufacture a countdown deadline.",
  "For an opening hook show a single short teaser during seconds 0-3. Use only the beginning of the first line, never the payoff. Keep macro details clear; a pointer can focus a clue, a handwritten underline can echo a question. For an emotional or visually busy reveal, leave the frame clean.",
].join("\n");

export function planOverlayInstructions() {
  return [
    'Add storyOverlay to each shot, or the literal "none" when the image should speak for itself. This field is independent of the original visual prompt.',
    overlayRules,
    `For a first shot with openingHook use only ${hookStyles.join(", ")}; natural intensity only ${quietStyles.join(", ")}.`,
    ...overlayCatalog(),
  ].join("\n");
}

type Source = { dialogue?: string; storySummary?: string; title?: string };

export function overlaySource(shot: Source) {
  const dialogue = stripStagedDialogueSpeakerLabels(shot.dialogue ?? "")
    .split("\n")
    .filter(Boolean);
  return dialogue.length
    ? dialogue
    : [shot.storySummary, shot.title].filter((s): s is string => !!s?.trim());
}

// Validate again after dialogue QC and on read. A stale suggestion must never
// silently attach itself to rewritten dialogue or a newly selected hook.
export function groundedOverlay(
  value: unknown,
  shot: Source,
  hook?: OpeningHook
): PlannedOverlay {
  const parsed = storyOverlayParamsSchema.safeParse(value);
  if (!parsed.success) return "none";
  const { lines, preset, placement, side } = parsed.data;
  const sources = overlaySource(shot);
  if (hook) {
    const styles =
      hook.resolvedIntensity === "natural" ? quietStyles : hookStyles;
    if (
      !styles.includes(preset) ||
      lines.length !== 1 ||
      lines[0].length > 16 ||
      !sources[0]?.startsWith(lines[0]) ||
      hook.payoff.includes(lines[0])
    )
      return "none";
  }
  if (preset === "sms" && sources.length < lines.length) return "none";
  const source = sources.join("\n");
  let cursor = 0;
  for (const line of lines) {
    const start = source.indexOf(line, cursor);
    if (start < 0 || /[\r\n<>]|https?:|javascript:/i.test(line)) return "none";
    const before = source.slice(0, start);
    cursor = start + line.length;
    const after = source.slice(cursor);
    if (/(?:ไม่|ไม่ได้|ห้าม|ไร้|ไม่มี|\bnot|\bno|\bnever)\s*$/iu.test(before))
      return "none";
    if (/^[0-9๐-๙]/u.test(line) && /[0-9๐-๙.,+\-]$/u.test(before))
      return "none";
    if (
      /[0-9๐-๙]$/u.test(line) &&
      /^(?:[0-9๐-๙]|[.,][0-9๐-๙]|\s*%)/u.test(after)
    )
      return "none";
  }
  return {
    preset,
    lines,
    placement,
    ...(side ? { side } : {}),
    ...(hook ? { timing: "hook" as const } : {}),
  };
}

const sourceSchema = z.object({
  shotId: z.number().int().positive(),
  dialogue: z.string().optional(),
  storySummary: z.string().optional(),
  title: z.string().optional(),
  storyOverlay: z.unknown().optional(),
});

export function effectiveStoryAnimations(
  metadata: unknown,
  overrides: MarketplaceStoryAnimationSettingData[]
) {
  const base = metadata as {
    hybridShotPlanning?: boolean;
    stagedPipeline?: { plan?: { shots?: unknown[]; openingHook?: unknown } };
    stagedSequentialStoryboard?: { shots?: unknown[] };
  } | null;
  const plan = base?.stagedPipeline?.plan;
  const current = base?.stagedSequentialStoryboard?.shots;
  if (!Array.isArray(plan?.shots) || !Array.isArray(current)) return overrides;
  const settings = new Map(overrides.map(item => [item.shotId, item]));
  const hook = openingHookSchema.safeParse(plan.openingHook).data;
  for (const raw of plan.shots) {
    const planned = sourceSchema.safeParse(raw).data;
    if (!planned || !planned.storyOverlay || settings.has(planned.shotId))
      continue;
    const shotId = planned.shotId;
    const shot = sourceSchema.safeParse(
      current.find(
        item => (item as Source & { shotId?: number })?.shotId === shotId
      )
    ).data;
    if (!shot) continue;
    const choice = groundedOverlay(
      planned.storyOverlay,
      shot,
      shotId === 1 ? hook : undefined
    );
    if (choice === "none" && !base?.hybridShotPlanning) continue;
    const origin = { shotId, skillSlug: "story-overlay-auto" };
    settings.set(
      shotId,
      choice === "none"
        ? { ...origin, enabled: false, text: "" }
        : {
            ...origin,
            enabled: base?.hybridShotPlanning === true,
            text: storyOverlays[choice.preset].label,
            instruction: choice.lines.join("\n"),
            templateId: "story_overlay",
            templateParams: choice,
            motion: { intensity: "medium", camera: "static" },
          }
    );
  }
  return Array.from(settings.values()).sort((a, b) => a.shotId - b.shotId);
}
