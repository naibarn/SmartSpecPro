export const SOCIAL_GROWTH_HANDOFF_STORAGE_KEY = "pendingSocialGrowthHandoff";
export const SOCIAL_GROWTH_HANDOFF_MESSAGE = "SMARTAIHUB_SOCIAL_GROWTH_HANDOFF";

export function isSocialGrowthHandoffId(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function isSocialGrowthHandoffMessage(value: unknown): value is {
  type: typeof SOCIAL_GROWTH_HANDOFF_MESSAGE;
  handoffId: string;
} {
  if (!value || typeof value !== "object") return false;
  const message = value as Record<string, unknown>;
  return message.type === SOCIAL_GROWTH_HANDOFF_MESSAGE &&
    isSocialGrowthHandoffId(message.handoffId);
}

export function isTrustedSmartAiHubPageUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "smartaihub.app" || url.hostname.endsWith(".smartaihub.app"));
  } catch {
    return false;
  }
}
