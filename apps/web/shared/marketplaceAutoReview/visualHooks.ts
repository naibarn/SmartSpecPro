import { z } from "zod";

export const hookIntensities = ["auto", "natural", "attention", "wow", "extreme_fantasy"] as const;
export const hookIntensitySchema = z.enum(hookIntensities);
export type HookIntensity = z.infer<typeof hookIntensitySchema>;

export const hookMechanisms = [
  "impossible_world", "extreme_action", "luxury_fantasy", "giant_product",
  "miniature_world", "gravity_break", "time_freeze", "unexpected_pov",
  "macro_reveal", "visual_transformation", "comedy_chaos", "emotional_surprise",
  "relatable_pain", "curiosity_gap", "satisfying_visual", "custom",
] as const;

const detail = z.string().trim().min(1).max(300);
export const openingHookSchema = z.object({
  version: z.literal(1),
  resolvedIntensity: hookIntensitySchema.exclude(["auto"]),
  mechanism: z.enum(hookMechanisms),
  customName: z.string().trim().min(1).max(60).optional(),
  firstFrame: detail,
  tension: detail,
  firstClue: detail,
  payoff: detail,
  subjectLink: detail,
  reason: detail,
}).strict().refine(value => value.mechanism !== "custom" || !!value.customName);
export type OpeningHook = z.infer<typeof openingHookSchema>;

/** Keep the server-owned concept and attribution. Only the still description is editable. */
export function editOpeningFrame<T extends { openingHook?: OpeningHook }>(
  saved: T | undefined,
  submitted?: OpeningHook,
): T | undefined {
  if (!saved?.openingHook || !submitted) return saved;
  const firstFrame = detail.parse(submitted.firstFrame);
  return { ...saved, openingHook: { ...saved.openingHook, firstFrame } };
}

export function openingWindow(seconds: number) {
  const end = Math.min(3, Math.max(0, seconds));
  return [0, end / 3, 2 * end / 3, end] as const;
}
