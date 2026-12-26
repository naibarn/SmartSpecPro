// Pure, frame-based motion shared by the editor, preview and packaged worker.
export const bRollEffects = [
  "none",
  "fade",
  "rise",
  "zoom",
  "wipe",
  "pop",
] as const;
export type BRollEffect = (typeof bRollEffects)[number];

export function bRollMotion(
  effect: BRollEffect,
  frame: number,
  duration: number,
  fps: number,
) {
  if (effect === "none" || duration < 3)
    return { opacity: 1, transform: "", clipPath: "none" };
  const end = duration - 1;
  const ramp = Math.min(end / 3, Math.max(1, fps * 0.35));
  const progress = Math.min(1, Math.max(0, frame / end));
  const enter = Math.max(0, Math.min(1, frame / ramp));
  const exit = Math.max(0, Math.min(1, (end - frame) / ramp));
  const ease = 1 - (1 - enter) ** 3;
  const transform =
    effect === "rise"
      ? `translateY(${(1 - ease) * 32}%)`
      : effect === "zoom"
        ? `scale(${0.88 + progress * 0.12})`
        : effect === "pop"
          ? `scale(${0.7 + ease * 0.3 + Math.sin(Math.PI * enter) * 0.1})`
          : "";
  return {
    opacity: (effect === "wipe" ? 1 : ease) * exit,
    transform,
    clipPath: effect === "wipe" ? `inset(0 ${(1 - ease) * 100}% 0 0)` : "none",
  };
}
