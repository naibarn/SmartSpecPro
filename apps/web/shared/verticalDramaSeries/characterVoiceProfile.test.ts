import { describe, expect, it } from "vitest";

import {
  buildCharacterVoiceProfile,
  ensureCharacterVoiceProfileData,
} from "./characterVoiceProfile";

describe("character voice profiles", () => {
  it("uses age, role gender, and speech profile without selecting a catalog voice", () => {
    const profile = buildCharacterVoiceProfile({
      name: "ป้าสายใจ",
      roleTier: "support",
      data: {
        ageRange: "ประมาณ 60 ปี",
        characterPromptProfile: { gender_presentation: "female" },
        speechProfile: {
          speakingSpeed: "slow",
          vocabularyLevel: "everyday",
          emotionalDefault: "อบอุ่นและเอ็นดูคนรอบข้าง",
          typicalSentenceLength: "medium",
          metaphorUsage: "occasional",
          commonLineFunction: "ปลอบใจและให้คำแนะนำ",
        },
      },
    });

    expect(profile).toContain("เสียงผู้หญิงสูงวัย");
    expect(profile).toContain("พูดช้า");
    expect(profile).toContain("อบอุ่นและเอ็นดูคนรอบข้าง");
    expect(profile).not.toMatch(/voice(?:id|model)|เสียงจาก catalog/i);
  });

  it("uses age, gender, and personality traits from the character prompt profile", () => {
    const profile = buildCharacterVoiceProfile({
      name: "มินตรา",
      roleTier: "lead_female",
      data: {
        characterPromptProfile: {
          age_band: "adult_18_24",
          gender_presentation: "female",
          character_identity: {
            age: 24,
            description: "ร่าเริงและมีพลัง",
            personality_traits: ["สดใส", "ขี้เล่น"],
          },
        },
      },
    });

    expect(profile).toContain("เสียงผู้หญิงวัยผู้ใหญ่ตอนต้น");
    expect(profile).toContain("อายุประมาณ 24 ปี");
    expect(profile).toContain("น้ำเสียงสดใสและมีพลัง");
  });

  it("preserves an existing user voice profile when normalizing character data", () => {
    const data = {
      ageRange: "25 ปี",
      voiceProfile: "เสียงแหบต่ำ พูดเนิบ ๆ ตามที่ผู้ใช้กำหนด",
      customFlag: true,
    };

    expect(
      ensureCharacterVoiceProfileData(data, {
        name: "ตัวละคร",
        roleTier: "lead_female",
      }),
    ).toEqual(data);
  });
});
