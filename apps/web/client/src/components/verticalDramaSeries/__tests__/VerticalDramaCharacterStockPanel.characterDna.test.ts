import { describe, expect, it } from "vitest";
import {
  buildCharacterPromptConfirmPayload,
  characterIdentityDnaFormFromData,
  characterVisualBibleFromData,
  characterFaceDescriptionFromData,
  withCharacterFaceDescription,
} from "../VerticalDramaCharacterStockPanel";

const BASE = {
  seriesId: "10",
  characterId: "20",
  originalPrompt: "cinematic portrait of Mali",
  editedPrompt: "cinematic portrait of Mali",
  negativePrompt: "no crowd",
  approvedDesignSnapshot: { characterKey: "mali", visualBible: { version: 1 } },
  selectedImageModelId: "image-model",
  imageModelUsesMcp: false,
  mcpConnectionId: null,
  referenceAssetLinkId: "asset-5",
};

const FULL_DESIGN_DNA = {
  version: 1,
  designIntent: "A resilient lead",
  seriesDnaAlignment: ["Contemporary drama"],
  roleTier: "lead_female",
  beautyArchetype: "Warm heroine",
  ageRange: "early 30s",
  faceIdentity: {
    facialGeometry: "Long oval face",
    eyesAndGaze: "Warm eyes",
    brows: "Soft brows",
    nose: "Straight nose",
    lipsAndSmile: "Full lips",
    skinAndTexture: "Honey skin",
    hair: "Long dark hair",
    distinctiveAsymmetry: "Beauty mark",
  },
  bodyLanguage: {
    posture: "Upright",
    gesturePattern: "Protective gesture",
    movementRhythm: "Controlled",
    tensionTell: "Thumb rubs earring",
  },
  recallStack: {
    face: "Oval face",
    silhouette: "Structured blazer",
    color: "Navy cream",
    behavior: "Protective gesture",
    emotionalHook: "Hidden vulnerability",
  },
  costumeGrammar: "Contemporary tailoring",
  publicMask: "Decisive executive",
  hiddenTruth: "Afraid to trust",
  narrativePromise: "Learns to trust",
  attractiveContradiction: "Warmth with boundaries",
  forbiddenDrift: ["Generic headshot"],
  antiCloneChecks: {
    distinctFacialDimensions: ["Oval face", "Warm eyes", "Straight nose"],
    distinctHairDimensions: ["Long hair", "Dark hair"],
    distinctBodyLanguageDimensions: ["Upright", "Protective gesture"],
    signatureDifference: "Beauty mark",
  },
  scores: {
    storyFit: 9,
    screenPresence: 9,
    emotionalReadability: 9,
    ensembleContrast: 9,
    crossSeriesUniqueness: 16,
    thresholdStatus: "pass",
    rationale: "Strong fit",
  },
  comparisonEvidence: {
    candidateDirectionCount: 3,
    currentCastCompared: 1,
    recentSeriesCompared: 1,
    priorLeadDnaCompared: 1,
    historyCompleteness: "structured",
  },
};

describe("buildCharacterPromptConfirmPayload", () => {
  it("carries the approved DNA snapshot when the prompt is unchanged", () => {
    const result = buildCharacterPromptConfirmPayload(BASE);

    expect(result.wasPromptEdited).toBe(false);
    expect(result.carriesApprovedDna).toBe(true);
    expect(result.payload.approvedDesignSnapshot).toBe(
      BASE.approvedDesignSnapshot
    );
  });

  it("treats whitespace-only changes as unchanged", () => {
    const result = buildCharacterPromptConfirmPayload({
      ...BASE,
      editedPrompt: "  cinematic portrait of Mali\n",
    });

    expect(result.wasPromptEdited).toBe(false);
    expect(result.payload.approvedDesignSnapshot).toBe(
      BASE.approvedDesignSnapshot
    );
  });

  it("omits stale DNA but preserves the edited render prompt", () => {
    const result = buildCharacterPromptConfirmPayload({
      ...BASE,
      editedPrompt: "cinematic full-body portrait of Mali in rain",
    });

    expect(result.wasPromptEdited).toBe(true);
    expect(result.carriesApprovedDna).toBe(false);
    expect(result.payload.approvedPrompt).toBe(
      "cinematic full-body portrait of Mali in rain"
    );
    expect(result.payload).not.toHaveProperty("approvedDesignSnapshot");
  });

  it("stays backward-compatible when preview has no snapshot", () => {
    const result = buildCharacterPromptConfirmPayload({
      ...BASE,
      approvedDesignSnapshot: undefined,
    });

    expect(result.wasPromptEdited).toBe(false);
    expect(result.carriesApprovedDna).toBe(false);
    expect(result.payload).not.toHaveProperty("approvedDesignSnapshot");
  });

  it("omits empty optional MCP, reference, and negative fields", () => {
    const result = buildCharacterPromptConfirmPayload({
      ...BASE,
      negativePrompt: undefined,
      imageModelUsesMcp: true,
      mcpConnectionId: null,
      referenceAssetLinkId: null,
    });

    expect(result.payload).not.toHaveProperty("approvedNegativePrompt");
    expect(result.payload).not.toHaveProperty("mcpConnectionId");
    expect(result.payload).not.toHaveProperty("referenceAssetLinkId");
  });

  // `selectedImageModelId` is REQUIRED (not optional) — the server now
  // REJECTS image generation without an explicit model (fail-closed, no
  // more silent `DEFAULT_MODELS.image` fallback). Unlike the other optional
  // fields above, it is always included in the payload rather than
  // conditionally spread; the only caller (`handleCharacterPromptConfirm`)
  // guards on `requireModelSelected()` immediately before building this
  // payload, so it always has a non-empty value to pass in.
  it("always includes selectedImageModelId", () => {
    const result = buildCharacterPromptConfirmPayload(BASE);

    expect(result.payload.selectedImageModelId).toBe(BASE.selectedImageModelId);
  });

  it("defaults main portrait generation to no reference while preserving an explicit user-selected asset", () => {
    const result = buildCharacterPromptConfirmPayload(BASE);

    expect(result.payload.referencePolicy).toBe("none");
    expect(result.payload.referenceAssetLinkId).toBe(BASE.referenceAssetLinkId);
  });
});

describe("characterIdentityDnaFormFromData", () => {
  it("reads the canonical age and face identity fields from visualBible", () => {
    const result = characterIdentityDnaFormFromData({
      visualBible: {
        ageRange: "early 30s",
        designDna: FULL_DESIGN_DNA,
      },
    });

    expect(result?.ageRange).toBe("early 30s");
    expect(result?.faceIdentity.hair).toBe("Long dark hair");
  });

  it("shows the no-DNA state as null rather than inventing values", () => {
    expect(
      characterIdentityDnaFormFromData({ description: "Legacy" })
    ).toBeNull();
    expect(
      characterVisualBibleFromData({ visualBible: "invalid" })
    ).toBeUndefined();
  });
});

describe("manual character face description", () => {
  it("reads face details saved before DNA exists", () => {
    expect(
      characterFaceDescriptionFromData({
        faceDescription: "Soft oval face and straight brows",
      }),
    ).toBe("Soft oval face and straight brows");
  });

  it("saves or clears the face description without dropping other character data", () => {
    expect(
      withCharacterFaceDescription(
        { description: "A thoughtful lead", ageRange: "28–32" },
        "  Soft oval face  ",
      ),
    ).toEqual({
      description: "A thoughtful lead",
      ageRange: "28–32",
      faceDescription: "Soft oval face",
    });
    expect(
      withCharacterFaceDescription(
        { description: "A thoughtful lead", faceDescription: "old" },
        "  ",
      ),
    ).toEqual({ description: "A thoughtful lead" });
  });
});
