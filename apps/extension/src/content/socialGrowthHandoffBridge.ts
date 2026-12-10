import {
  isSocialGrowthHandoffMessage,
  SOCIAL_GROWTH_HANDOFF_MESSAGE,
} from "../shared/socialGrowthHandoff";

declare const chrome: any;

window.addEventListener("message", event => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  if (!isSocialGrowthHandoffMessage(event.data)) return;

  chrome.runtime.sendMessage({
    type: SOCIAL_GROWTH_HANDOFF_MESSAGE,
    handoffId: event.data.handoffId,
    sourceOrigin: event.origin,
  }).catch(() => undefined);
});
