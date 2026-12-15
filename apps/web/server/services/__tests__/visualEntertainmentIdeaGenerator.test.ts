import { describe, expect, it } from "vitest";

import { normalizeVisualEntertainmentIdeaResponse } from "../visualEntertainmentIdeaGenerator";

describe("normalizeVisualEntertainmentIdeaResponse", () => {
  it("normalizes the older logline and beat-outline shape returned by the LLM", () => {
    const result = normalizeVisualEntertainmentIdeaResponse(
      {
        task: "Create three fresh story ideas",
        language: "th",
        meta: { generatedBy: "story planner" },
        ideas: [
          {
            title: "กระจกสลับฤดู",
            logline: "ตัวละครสองคนพยายามแต่งกระจกให้ทันก่อนแขกมาถึง",
            creativeFormat: {
              label: "Everyday Fantasy",
              description: "สิ่งธรรมดากลายเป็นเหตุการณ์เหนือจริง",
            },
            narrativeDynamics: ["Unexpected Hook", "Visual Payoff"],
            beatOutline: [
              "สติกเกอร์สลับลาย",
              "ตัวละครเข้าใจผิด",
              "ภาพสุดท้ายเฉลยเหตุผล",
            ],
            productIntegration: "ใช้สินค้าเป็นตัวชูจุดขาย",
            comedicAngle: "ตัวละครจริงจังกับเหตุการณ์ไร้สาระ",
          },
          {
            title: "หุ่นยนต์จัดโต๊ะ",
            logline: "หุ่นยนต์ตีความคำว่าโต๊ะเรียบร้อยตามตัวอักษรเกินไป",
            creativeFormat: { label: "Absurd Storytelling" },
            narrativeDynamics: ["Character Contrast"],
            beatOutline: ["เริ่มจากคำสั่งง่าย", "สิ่งของถูกจัดใหม่ทั้งห้อง"],
          },
          {
            title: "เสียงจากตู้จดหมาย",
            logline: "เพื่อนบ้านตามหาเจ้าของเสียงที่ตอบจดหมายทุกฉบับ",
            creativeFormat: { label: "Wholesome Comedy" },
            narrativeDynamics: ["Curiosity Gap"],
            beatOutline: ["พบจดหมายปริศนา", "ตามเบาะแส", "ได้พบเพื่อนใหม่"],
          },
        ],
      },
      { language: "th", creativeFormats: [], narrativeDynamics: [] }
    );

    expect(result.ideas[0]).toMatchObject({
      title: "กระจกสลับฤดู",
      storySpark: expect.stringContaining("ตัวละครสองคนพยายามแต่งกระจก"),
      creativeFormats: ["Everyday Fantasy"],
      narrativeDynamics: ["Unexpected Hook", "Visual Payoff"],
      creativeDirection: expect.stringContaining(
        "สิ่งธรรมดากลายเป็นเหตุการณ์เหนือจริง"
      ),
    });
    expect(result.ideas[0].storySpark).toContain("ตัวละครเข้าใจผิด");
    expect(result.ideas[0].creativeDirection).not.toContain("จุดขาย");
    expect(result.ideas).toHaveLength(3);
  });

  it("fills missing title and dynamics from the story spark and user selections", () => {
    const result = normalizeVisualEntertainmentIdeaResponse(
      {
        ideas: [
          { storySpark: "มนุษย์ต่างดาวมาขอให้ช่วยซ่อมป้ายรถเมล์ที่ทำนายอนาคต" },
          { storySpark: "แมวพูดได้เข้าใจผิดว่ากล่องพัสดุคือประตูมิติ" },
          { storySpark: "หุ่นยนต์นักดนตรีพยายามเล่นเพลงกล่อมภูเขาไฟ" },
        ],
      },
      {
        language: "th",
        creativeFormats: [],
        narrativeDynamics: ["Unexpected Hook", "Escalating Events"],
      }
    );

    expect(result.ideas[0].title).toContain("มนุษย์ต่างดาว");
    expect(result.ideas[0].narrativeDynamics).toEqual([
      "Unexpected Hook",
      "Escalating Events",
    ]);
    expect(result.ideas[0].viewerAppeal).toContain("ติดตาม");
  });

  it("keeps generated format and narrative labels inside the user's selections", () => {
    const result = normalizeVisualEntertainmentIdeaResponse(
      {
        ideas: [
          {
            title: "Unexpected label one",
            storySpark: "A mirror keeps changing the room's season.",
            creativeFormats: ["Absurd Storytelling", "Fantasy Adventure"],
            narrativeDynamics: ["Running Gag", "Unexpected Hook"],
          },
          {
            title: "Unexpected label two",
            storySpark: "A robot mistakes a mailbox for a stage.",
            creativeFormats: ["Sci-fi Comedy"],
            narrativeDynamics: ["Curiosity Gap"],
          },
          {
            title: "Unexpected label three",
            storySpark: "Two friends race a shadow to the bus stop.",
            creativeFormats: ["Surreal Comedy"],
            narrativeDynamics: ["Plot Reversal"],
          },
        ],
      },
      {
        language: "en",
        creativeFormats: ["Absurd Storytelling", "Surreal Comedy"],
        narrativeDynamics: ["Running Gag", "Plot Reversal"],
      }
    );

    expect(result.ideas.map(idea => idea.creativeFormats)).toEqual([
      ["Absurd Storytelling"],
      ["Absurd Storytelling", "Surreal Comedy"],
      ["Surreal Comedy"],
    ]);
    expect(result.ideas.map(idea => idea.narrativeDynamics)).toEqual([
      ["Running Gag"],
      ["Running Gag", "Plot Reversal"],
      ["Plot Reversal"],
    ]);
  });
});
