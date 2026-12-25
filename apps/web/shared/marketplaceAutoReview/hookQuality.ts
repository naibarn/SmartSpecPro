/** Hook assessment is advisory and never contributes a second weight to draft QC. */
export const HOOK_QUALITY_DIMENSIONS = [
  { id: "clarity", max: 25 },
  { id: "curiosity", max: 20 },
  { id: "relevance", max: 25 },
  { id: "payoff", max: 20 },
  { id: "feasibility", max: 10 },
] as const;

export type HookQualityDimension = (typeof HOOK_QUALITY_DIMENSIONS)[number]["id"];
export type HookEvidence = { level: "none" | "partial" | "complete"; reason: string; suggestion: string };
export type HookQualityEvidence = Partial<Record<HookQualityDimension, HookEvidence>>;

export function classifyHookQuality(score: number): "ready" | "improve" | "replace" {
  if (!Number.isFinite(score) || score < 0 || score > 100) throw new RangeError("Invalid hook score");
  return score >= 80 ? "ready" : score >= 60 ? "improve" : "replace";
}

/** Missing evidence is unknown, never treated as a zero or a pass. */
export function assessHookQuality(evidence: HookQualityEvidence) {
  const dimensions = HOOK_QUALITY_DIMENSIONS.map(({ id, max }) => {
    const item = evidence[id];
    if (!item || !item.reason.trim() || !item.suggestion.trim()) return { id, max, evidence: null, score: null };
    const factor = item.level === "complete" ? 1 : item.level === "partial" ? 0.5 : 0;
    return { id, max, evidence: item, score: max * factor };
  });
  if (dimensions.some(item => item.score === null)) return { status: "unavailable" as const, score: null, dimensions };
  const score = dimensions.reduce((sum, item) => sum + (item.score ?? 0), 0);
  return { status: classifyHookQuality(score), score, dimensions };
}

/** Samples never seek beyond the actual clip, including clips shorter than 3s. */
export function hookClipSampleTimes(duration: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const end = Math.max(0, Math.min(3, duration) - Math.min(0.04, duration / 2));
  return [0, Math.min(1, end), Math.min(2, end), end];
}

/** Approximate black-frame indicator; dark scenes need human review. */
export function isMostlyBlackFrame(pixels: ArrayLike<number>): boolean | null {
  if (pixels.length < 4 || pixels.length % 4 !== 0) return null;
  let dark = 0;
  const count = pixels.length / 4;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] <= 16 && pixels[i + 1] <= 16 && pixels[i + 2] <= 16) dark++;
  }
  return dark / count >= 0.98;
}
