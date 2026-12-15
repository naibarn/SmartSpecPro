import { beforeEach, describe, expect, it, vi } from "vitest";

const { executeResearch, getSkill, syncSkill } = vi.hoisted(() => ({
  executeResearch: vi.fn(),
  getSkill: vi.fn(),
  syncSkill: vi.fn(),
}));

vi.mock("./marketplaceInsightService", () => ({
  executeMarketplaceStructuredJsonWithWebSearch: (...args: unknown[]) => executeResearch(...args),
}));
vi.mock("./skillRegistry", () => ({
  getSkillByIdAsync: (...args: unknown[]) => getSkill(...args),
  syncSingleSkillIfChanged: (...args: unknown[]) => syncSkill(...args),
}));

import {
  documentaryIdeaSchema,
  generateDocumentaryVisualExplainerIdeas,
} from "./documentaryVisualExplainerIdeaGenerator";
const sourceA = "https://example.com/rivers";
const sourceB = "https://example.com/erosion";
const longTrackingSourceA = `${sourceA}?utm_campaign=${"x".repeat(450)}`;

function ideaWithKeyFact(keyFact: Record<string, unknown>) {
  return {
    title: "How rivers shape a valley",
    knowledgeFormat: "How It Works",
    knowledgeDomain: "geography",
    summary: "A source-grounded explanation of how rivers change a landscape.",
    keyFacts: [keyFact],
    visualApproach: "Show a river cutting through a valley over time.",
    mascotName: "Milo",
    mascotDescription: "A small blue bird with a yellow scarf.",
    mascotRole: "Points to the changing river path.",
    viewerHook: "How does a river carve a valley?",
    sources: [
      {
        title: "River processes",
        url: "https://example.com/river-processes",
        publisher: "Example University",
        supports: "Explains erosion caused by rivers.",
      },
      {
        title: "Valley formation",
        url: "https://example.com/valley-formation",
        publisher: "Example Institute",
        supports: "Describes how valleys develop.",
      },
    ],
  };
}

describe("documentary idea key fact schema", () => {
  it("normalizes the model's fact alias to the canonical text field", () => {
    const parsed = documentaryIdeaSchema.parse(
      ideaWithKeyFact({
        fact: "Moving water erodes rock and soil.",
        sourceUrls: ["https://example.com/river-processes"],
      }),
    );

    expect(parsed.keyFacts).toEqual([
      {
        text: "Moving water erodes rock and soil.",
        sourceUrls: ["https://example.com/river-processes"],
      },
    ]);
  });

  it("keeps the canonical text field when both accepted names are present", () => {
    const parsed = documentaryIdeaSchema.parse(
      ideaWithKeyFact({
        text: "Canonical fact.",
        fact: "Alias fact.",
        sourceUrls: ["https://example.com/river-processes"],
      }),
    );

    expect(parsed.keyFacts[0]?.text).toBe("Canonical fact.");
  });
});

describe("Documentary & Visual Explainer research output contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    syncSkill.mockResolvedValue({ error: null });
    getSkill.mockResolvedValue({ systemPrompt: "Research carefully." });
  });

  it("requests exact idea fields and returns citation-verified structured ideas", async () => {
    executeResearch.mockImplementation(async (request: {
      parse: (value: unknown) => unknown;
      responseJsonSchema: {
        name: string;
        schema: {
          properties: {
            ideas: {
              items: {
                properties: {
                  keyFacts: {
                    items: { properties: { text: { maxLength: number }; sourceUrls: { items: { maxLength: number } } } };
                  };
                  sources: { items: { properties: { url: { maxLength: number } } } };
                };
              };
            };
          };
        };
      };
    }) => ({
      data: request.parse({
        ideas: [1, 2, 3].map(index => ({
          title: `แม่น้ำเปลี่ยนภูมิประเทศอย่างไร ${index}`,
          knowledgeFormat: "how_it_works",
          knowledgeDomain: "science_nature",
          summary: "อธิบายการกัดเซาะด้วยข้อมูลจากแหล่งอ้างอิง",
          keyFacts: [{
            text: index === 1
              ? "A".repeat(240)
              : "น้ำที่ไหลสามารถพัดพาตะกอนและเปลี่ยนรูปร่างลำน้ำได้",
            sourceUrls: index === 1
              ? [longTrackingSourceA, sourceB]
              : [sourceA, sourceB],
          }],
          visualApproach: "แสดงลำน้ำและตะกอนที่เคลื่อนผ่านหน้าตัด",
          mascotName: "น้องหยดน้ำ",
          mascotDescription: "มาสคอตหยดน้ำสีฟ้าขนาดเล็ก",
          mascotRole: "ยืนชี้แผนภาพการเคลื่อนที่ของตะกอน",
          viewerHook: "น้ำเปลี่ยนเส้นทางของแม่น้ำได้อย่างไร",
          sources: [
            { title: "Rivers", url: index === 1 ? longTrackingSourceA : sourceA, publisher: "Example", supports: "อธิบายแม่น้ำ" },
            { title: "Erosion", url: sourceB, publisher: "Example", supports: "อธิบายการกัดเซาะ" },
          ],
        })),
      }),
      modelId: "openai/gpt-6-luna-pro",
      providerName: "openrouter",
      creditsUsed: 2,
      citations: [
        { url_or_id: sourceA, title: "Rivers" },
        { url_or_id: sourceB, title: "Erosion" },
      ],
    }));

    const result = await generateDocumentaryVisualExplainerIdeas({
      userId: 7,
      tenantId: "tenant-1",
      requestId: "request-123456",
      language: "th",
      topic: "แม่น้ำเปลี่ยนภูมิประเทศอย่างไร",
      researchScope: "ประเทศไทย",
      knowledgeFormats: ["how_it_works"],
      knowledgeDomains: ["science_nature"],
      priorIdeaTitles: [],
      mascot: null,
    });

    const systemPrompt = executeResearch.mock.calls[0]?.[0].systemPrompt as string;
    const responseJsonSchema = executeResearch.mock.calls[0]?.[0]
      .responseJsonSchema as any;
    const userPrompt = JSON.parse(executeResearch.mock.calls[0]?.[0].userPrompt);
    for (const field of [
      "title", "knowledgeFormat", "knowledgeDomain", "summary", "keyFacts",
      "text", "sourceUrls", "visualApproach", "mascotName", "mascotDescription",
      "mascotRole", "viewerHook", "sources", "supports",
    ]) {
      expect(systemPrompt).toContain(field);
    }
    expect(systemPrompt).toContain("at most 220 characters");
    expect(systemPrompt).toContain("at most 400 characters");
    expect(userPrompt.availableKnowledgeFormats).toEqual([
      { id: "how_it_works", label: "How It Works", labelTh: "ทำงานอย่างไร" },
    ]);
    expect(userPrompt.availableKnowledgeDomains).toEqual([
      { id: "science_nature", label: "Science & Nature", labelTh: "วิทยาศาสตร์และธรรมชาติ" },
    ]);
    expect(responseJsonSchema).toMatchObject({
      name: "documentary_visual_explainer_ideas_v1",
      schema: {
        properties: {
          ideas: {
            items: {
              additionalProperties: false,
              properties: {
                keyFacts: {
                  items: {
                    properties: {
                      text: { maxLength: 220 },
                      sourceUrls: { items: { maxLength: 400 } },
                    },
                  },
                },
                sources: {
                  items: { properties: { url: { maxLength: 400 } } },
                },
              },
            },
          },
        },
      },
    });
    expect(result.ideas).toHaveLength(3);
    expect(result.ideas[0]?.keyFacts[0]?.text).toHaveLength(220);
    expect(result.ideas[0]?.sources[0]?.url).toBe(sourceA);
    expect(result.ideas[0]).toMatchObject({
      knowledgeFormat: "how_it_works",
      knowledgeDomain: "science_nature",
      keyFacts: [{ text: expect.any(String), sourceIds: ["S1", "S2"] }],
      sources: [{ sourceId: "S1" }, { sourceId: "S2" }],
    });
  });

});
