import assert from "node:assert/strict";
import test from "node:test";

import {
  isSocialGrowthHandoffId,
  isSocialGrowthHandoffMessage,
  isTrustedSmartAiHubPageUrl,
  SOCIAL_GROWTH_HANDOFF_MESSAGE,
} from "./socialGrowthHandoff";

test("accepts only UUID handoff references and the expected bridge message", () => {
  const id = "550e8400-e29b-41d4-a716-446655440000";
  assert.equal(isSocialGrowthHandoffId(id), true);
  assert.equal(isSocialGrowthHandoffId("https://attacker.example/"), false);
  assert.equal(isSocialGrowthHandoffMessage({ type: SOCIAL_GROWTH_HANDOFF_MESSAGE, handoffId: id }), true);
  assert.equal(isSocialGrowthHandoffMessage({ type: "OTHER", handoffId: id }), false);
});

test("trusts only HTTPS SmartAIHub pages as Companion handoff senders", () => {
  assert.equal(isTrustedSmartAiHubPageUrl("https://smartaihub.app/social/growth"), true);
  assert.equal(isTrustedSmartAiHubPageUrl("https://team.smartaihub.app/social/growth"), true);
  assert.equal(isTrustedSmartAiHubPageUrl("http://smartaihub.app/"), false);
  assert.equal(isTrustedSmartAiHubPageUrl("https://smartaihub.app.attacker.example/"), false);
  assert.equal(isTrustedSmartAiHubPageUrl("https://smartspec.pro/"), false);
});
