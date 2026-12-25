declare const chrome: any;

// Manifest content scripts are classic scripts and cannot use static imports.
// Keep this small bridge self-contained so Vite does not emit an ESM chunk.
const SOCIAL_GROWTH_HANDOFF_MESSAGE = "SMARTAIHUB_SOCIAL_GROWTH_HANDOFF";
const SOCIAL_GROWTH_HANDOFF_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isSocialGrowthHandoffMessage(
  value: unknown
): value is { type: typeof SOCIAL_GROWTH_HANDOFF_MESSAGE; handoffId: string } {
  if (!value || typeof value !== "object") return false;
  const message = value as Record<string, unknown>;
  return message.type === SOCIAL_GROWTH_HANDOFF_MESSAGE &&
    typeof message.handoffId === "string" &&
    SOCIAL_GROWTH_HANDOFF_ID_PATTERN.test(message.handoffId);
}

window.addEventListener("message", event => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  if (!isSocialGrowthHandoffMessage(event.data)) return;

  chrome.runtime.sendMessage({
    type: SOCIAL_GROWTH_HANDOFF_MESSAGE,
    handoffId: event.data.handoffId,
    sourceOrigin: event.origin,
  }).catch(() => undefined);
});
