import { describe, expect, it } from "vitest";

import { documentaryIdeaSchema } from "./documentaryVisualExplainerIdeaGenerator";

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
