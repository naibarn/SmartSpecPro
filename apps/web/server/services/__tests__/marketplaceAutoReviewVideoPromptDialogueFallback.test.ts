import { describe, expect, it } from "vitest";

import { buildMarketplaceVerticalDramaVideoPromptInput } from "../marketplaceAutoReviewVideoPromptSkillRunner";
import type { StagedCastMember, StagedStoryArcShot } from "../marketplaceAutoReviewStoryArcPlanner";

const cast = [
  {
    castId: "cast-1",
    name: "วารี",
    role: "support",
    source: "uploaded",
    imageIndex: 1,
  },
  {
    castId: "cast-2",
    name: "ธันวา",
    role: "support",
    source: "uploaded",
    imageIndex: 2,
  },
] as StagedCastMember[];

function buildPrompt(input: {
  castInShot: string[];
  dialogue?: string;
}) {
  const shot = {
    shotId: 1,
    title: "จัดเก็บอาหาร",
    storySummary: "สาธิตการจัดเก็บอาหารในภาชนะ",
    visualSummary: "ผู้หญิงและผู้ชายอยู่ในครัว",
    approvedShotAction: "แสดงภาชนะจัดเก็บอาหารบนเคาน์เตอร์",
    dialogue: input.dialogue ?? "ปิดฝาไว้ก็ช่วยให้อาหารสดใหม่ได้นานขึ้นนะ",
    castInShot: input.castInShot,
    durationSeconds: 8,
  } as StagedStoryArcShot;

  return buildMarketplaceVerticalDramaVideoPromptInput({
    shotId: 1,
    shot,
    cast,
    productName: "ภาชนะจัดเก็บอาหาร",
    productFacts: [],
    detectedPeople: [
      {
        id: "person-1",
        boundingBox: { x: 0.1, y: 0.1, width: 0.35, height: 0.8 },
        appearance: "adult woman in a pink cardigan",
        confidence: 0.95,
      },
      {
        id: "person-2",
        boundingBox: { x: 0.55, y: 0.1, width: 0.35, height: 0.8 },
        appearance: "adult man in a dark sweater",
        confidence: 0.94,
      },
    ],
    characterPortraits: [
      { imageNumber: 2, characterName: "วารี" },
      { imageNumber: 3, characterName: "ธันวา" },
    ],
  });
}

describe("Marketplace Auto Review video prompt dialogue fallback", () => {
  it("uses the sole adult cast member in the shot even when they are supporting cast", () => {
    const prompt = buildPrompt({ castInShot: ["cast-1"] });

    expect(prompt).toContain('วารี: "ปิดฝาไว้ก็ช่วยให้อาหารสดใหม่ได้นานขึ้นนะ"');
    expect(prompt).not.toContain("OFF-CAMERA VOICEOVER");
  });

  it("keeps unattributed dialogue as off-camera voiceover when multiple adults are visible", () => {
    const prompt = buildPrompt({
      castInShot: ["cast-1", "cast-2"],
    });

    expect(prompt).toContain("OFF-CAMERA VOICEOVER");
    expect(prompt).toContain("ปิดฝาไว้ก็ช่วยให้อาหารสดใหม่ได้นานขึ้นนะ");
    expect(prompt).toContain("Do not assign this narration to a visible person");
  });

  it("does not reinterpret an explicitly named unknown speaker as voiceover", () => {
    expect(() =>
      buildPrompt({
        castInShot: ["cast-1", "cast-2"],
        dialogue: "บุคคลที่สาม: สวัสดี",
      })
    ).toThrow("MARKETPLACE_VIDEO_PROMPT_SPEAKER_NOT_IN_CAST");
  });
});

it("SPEC-332 treats named insert narration as off camera without requiring a portrait", () => {
  const prompt = buildMarketplaceVerticalDramaVideoPromptInput({
    documentaryInsert: true, shotId: 2,
    shot: {shotId: 2, title:"การไหล", storySummary:"ภาพตัดขวาง", visualSummary:"ภาพตัดขวาง", durationSeconds:5,
      dialogue:"วารี: น้ำมันไหลผ่านไส้กรอง",castInShot:["cast-1"]},
    cast, productName:"น้ำมันเครื่อง", productFacts:[], detectedPeople:[], characterPortraits:[],
  });
  expect(prompt).toContain("OFF-CAMERA VOICEOVER");
  expect(prompt).not.toContain("SHOT-LOCAL SPEAKER MAP");
});
