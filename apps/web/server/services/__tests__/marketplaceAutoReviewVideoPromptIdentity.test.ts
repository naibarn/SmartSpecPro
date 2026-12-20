import { describe, expect, it } from "vitest";

import {
  applyMarketplaceFocusedAttributeScores,
  composeMarketplaceAutoReviewVideoPrompt,
  isMarketplaceAutoReviewVideoPromptComplete,
  orderMarketplaceSpeakerLabelsByReference,
  renderMarketplaceVideoSpeakerSections,
  resolveUnambiguousSingleSpeakerBinding,
  shouldRunFocusedMarketplaceSpeakerAttribution,
} from "../marketplaceAutoReviewVideoPromptSkillRunner";
import type { StagedCastMember, StagedDialogueTurn } from "../marketplaceAutoReviewStoryArcPlanner";

const cast: StagedCastMember[] = [
  { castId: "cast-ann", name: "Ann", source: "uploaded", role: "host", imageIndex: 2 },
];
const turns: StagedDialogueTurn[] = [
  { castId: "cast-ann", speakerName: "Ann", line: "Hello there." },
];
const speakerSections = renderMarketplaceVideoSpeakerSections([
  {
    speaker: "Ann",
    line: "Hello there.",
    person: {
      id: "person-1",
      appearance: "adult woman with tied-back dark hair and a cream blouse",
    },
    cue: "person-1",
  },
]);

function videoPrompt(approvedShotAction = "Ann smiles and speaks naturally.") {
  return composeMarketplaceAutoReviewVideoPrompt({
    cameraMotion: "slow_pan_right",
    durationSeconds: 10,
    speakerSections,
    approvedShotAction,
  });
}

describe("Marketplace Auto Review video prompt identity and consistency", () => {
  it("maps one dialogue speaker to the only detected person without attribution guessing", () => {
    expect(
      resolveUnambiguousSingleSpeakerBinding(
        ["Ann"],
        [{ id: "person-1" }]
      )
    ).toEqual({ Ann: "person-1" });
  });

  it("does not guess a one-speaker match when multiple people are visible", () => {
    expect(
      resolveUnambiguousSingleSpeakerBinding(
        ["Ann"],
        [{ id: "person-1" }, { id: "person-2" }]
      )
    ).toBeNull();
  });

  it("requires portrait identity evidence instead of relying on people order", () => {
    // A woman and a man can both be detected correctly while the image model
    // still swaps their IDs. Multi-person shots must go through portrait
    // attribution and abstain when that evidence is not decisive.
    expect(
      resolveUnambiguousSingleSpeakerBinding(
        ["Female lead", "Male lead"],
        [{ id: "person-1" }, { id: "person-2" }]
      )
    ).toBeNull();
  });

  it("runs the focused fallback only for ambiguous two-person/two-portrait matches", () => {
    expect(
      shouldRunFocusedMarketplaceSpeakerAttribution({
        issue: "ambiguous_match",
        detectedPeople: 2,
        speakerReferences: 2,
      })
    ).toBe(true);
    expect(
      shouldRunFocusedMarketplaceSpeakerAttribution({
        issue: undefined,
        detectedPeople: 2,
        speakerReferences: 2,
      })
    ).toBe(false);
    expect(
      shouldRunFocusedMarketplaceSpeakerAttribution({
        issue: "ambiguous_match",
        detectedPeople: 3,
        speakerReferences: 2,
      })
    ).toBe(false);
    expect(
      shouldRunFocusedMarketplaceSpeakerAttribution({
        issue: "attribution_unavailable",
        detectedPeople: 2,
        speakerReferences: 2,
      })
    ).toBe(false);
  });

  it("weights face identity above hairstyle and clothing in the focused fallback", () => {
    const result = applyMarketplaceFocusedAttributeScores({
      speakers: [{
        speaker_label: "Nanny",
        candidates: [{
          person_id: "person-1",
          identity_confidence: 0.98,
          evidence: "Similar face shape and hairstyle; clothing differs.",
          attribute_scores: {
            face_identity: 0.9,
            hairstyle: 0.8,
            clothing_color: 0.2,
          },
        }],
      }],
    });

    expect(result.speakers[0]?.candidates[0]?.identity_confidence).toBeCloseTo(0.855);
  });

  it("rejects a candidate when facial identity is weak even if hair and clothes match", () => {
    const result = applyMarketplaceFocusedAttributeScores({
      speakers: [{
        speaker_label: "Nida",
        candidates: [{
          person_id: "person-2",
          identity_confidence: 0.99,
          evidence: "Hair and clothing look similar, but the face differs.",
          attribute_scores: {
            face_identity: 0.6,
            hairstyle: 1,
            clothing_color: 1,
          },
        }],
      }],
    });

    expect(result.speakers[0]?.candidates[0]?.identity_confidence).toBe(0);
  });

  it("rejects focused fallback candidates that omit attribute scores", () => {
    const result = applyMarketplaceFocusedAttributeScores({
      speakers: [{
        speaker_label: "Nanny",
        candidates: [{
          person_id: "person-1",
          identity_confidence: 0.99,
          evidence: "No structured visual assessment returned.",
        }],
      }],
    });

    expect(result.speakers[0]?.candidates[0]?.identity_confidence).toBe(0);
  });

  it("keeps portrait comparison order stable when dialogue turn order changes", () => {
    expect(
      orderMarketplaceSpeakerLabelsByReference(
        ["สุธี", "โสภา"],
        [
          { speakerLabel: "โสภา", castId: "cast-1", url: "/sopa.png" },
          { speakerLabel: "สุธี", castId: "cast-2", url: "/suthi.png" },
        ]
      )
    ).toEqual(["โสภา", "สุธี"]);
  });

  it("uses detected person ID and appearance without viewer-side labels", () => {
    const prompt = videoPrompt();

    expect(speakerSections).toContain(
      "Ann: person-1 — adult woman with tied-back dark hair and a cream blouse"
    );
    expect(prompt).toContain(
      "honor changes only when the approved action explicitly requires them"
    );
    expect(prompt).not.toMatch(/viewer-(?:left|center|right)/i);
    expect(isMarketplaceAutoReviewVideoPromptComplete({
      value: prompt,
      approvedDialogue: "Ann: Hello there.",
      detectedPersonIds: ["person-1"],
      derivedDialogueTurns: turns,
      cast,
    })).toBe(true);
  });

  it("keeps the approved action as the only camera-motion authority", () => {
    const prompt = composeMarketplaceAutoReviewVideoPrompt({
      cameraMotion: "slow_pan_right",
      durationSeconds: 10,
      speakerSections,
      approvedShotAction: "The camera slowly pans left while Ann speaks.",
    });

    expect(prompt).toContain("pans left");
    expect(prompt).not.toContain("rightward camera drift");
  });

  it("rejects simultaneous opposing camera directions", () => {
    expect(isMarketplaceAutoReviewVideoPromptComplete({
      value: videoPrompt(
        "The camera moves in and pulls back simultaneously while Ann speaks."
      ),
      approvedDialogue: "Ann: Hello there.",
      detectedPersonIds: ["person-1"],
      derivedDialogueTurns: turns,
      cast,
    })).toBe(false);
  });

  it("rejects a no-speech instruction when approved dialogue is present", () => {
    expect(isMarketplaceAutoReviewVideoPromptComplete({
      value: videoPrompt("Use natural ambient sound with no speech."),
      approvedDialogue: "Ann: Hello there.",
      detectedPersonIds: ["person-1"],
      derivedDialogueTurns: turns,
      cast,
    })).toBe(false);
  });
});
