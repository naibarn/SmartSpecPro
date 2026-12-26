import { z } from "zod";
import {
  bRollEffects,
  type BRollEffect,
} from "../../../../packages/remotion-render/src/bRoll";
export { bRollMotion } from "../../../../packages/remotion-render/src/bRoll";

export const bRollEffectSchema = z.enum(["auto", ...bRollEffects]);
export type BRollChoice = z.infer<typeof bRollEffectSchema>;
export const bRollIdSchema = z.string().regex(/^br[iv]_[a-f0-9]{60}$/);
export const bRollMediaType = z.enum(["image/png", "image/jpeg", "video/mp4"]);
export const bRollLimit = (mime: string) =>
  mime === "video/mp4" ? 25_000_000 : 5_000_000;
export const bRollDurationLimit = 30;
export const bRollUploadSchema = z
  .object({
    runId: z.string().min(1).max(64),
    mime: bRollMediaType,
    bytes: z.number().int().positive(),
  })
  .strict()
  .refine(
    data => data.bytes <= bRollLimit(data.mime),
    "ไฟล์ B-Roll ใหญ่เกินกำหนด"
  );

export type BRollLayout = {
  shotId: number;
  videoId: string;
  effect?: BRollChoice;
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
};

export function resolveBRollEffect(
  layout: Pick<BRollLayout, "effect" | "widthPercent" | "yPercent" | "shotId">,
  image: boolean
): BRollEffect {
  if (layout.effect !== "auto") return layout.effect ?? "none";
  if (layout.widthPercent >= 75) return image ? "zoom" : "fade";
  if (layout.shotId === 1) return image ? "pop" : "wipe";
  return layout.yPercent > 40 ? "rise" : image ? "zoom" : "fade";
}
