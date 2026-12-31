import { createHash } from "node:crypto";
import fs from "fs";
import path from "path";
import { parseSkillFile } from "@smartspec/skills";
import { z } from "zod";

import {
  executeVisionAwareJsonCallWithRetry,
  type VisionAwareImageInput,
  type VisionAwareCallResponse,
} from "./verticalDramaStoryBible";
import {
  resolveSkillDirCandidates,
  resolveSkillManifestPath,
} from "./skillFiles";
import { selectHighConfidenceVerticalDramaSpeakerSuggestions } from "./verticalDramaSpeakerVisualAttribution";
import type {
  VerticalDramaDetectedShotPerson,
} from "@shared/verticalDramaSeries/speakerVisualBinding";
import { detectVerticalDramaShotPeopleDirect } from "./verticalDramaSpeakerVisualDetection";
import { generateVerticalDramaShotVideoPromptDirect } from "./verticalDramaVideoMotionPromptGeneration";
import {
  calculateCreditsForLLMDynamic,
  deductCredits,
  hasEnoughCredits,
} from "./creditService";
import { getSkillRunCreditCost } from "./skillRevenueBilling";
import { getSkillByIdAsync } from "./skillRegistry";
import { resolveSkillExecutionPolicy } from "./skillExecutionPolicy";
import { loadEnabledLlmModelRows } from "./enabledLlmModels";
import { isCompleteStagedVideoPrompt } from "./marketplaceAutoReviewStagedPromptCompiler";
import {
  type SequentialReferenceManifestEntry,
} from "./productReviewSequentialStoryboardSkillRunner";
import {
  isStagedCastMemberMinor,
  parseStagedDialogueTurns,
  removeStagedMinorDialogueLines,
  selectStagedLeadCast,
  type StagedCastMember,
  type StagedDialogueTurn,
  type StagedStoryArcShot,
} from "./marketplaceAutoReviewStoryArcPlanner";

export const MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL =
  "vertical-drama-speaker-visual-detection";
export const MARKETPLACE_VERTICAL_DRAMA_ATTRIBUTION_SKILL =
  "vertical-drama-speaker-visual-attribution";
export const MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL =
  "vertical-drama-shot-video-prompt";

type Usage = {
  promptTokens: number;
  completionTokens: number;
  providerName: string;
};
type DirectUsageObserver = (
  response: VisionAwareCallResponse,
  requestedModel: string,
  providerName: string
) => void;

export type MarketplaceVideoPromptProgress = {
  progress: number;
  stage: string;
  message: string;
};

export type MarketplaceVideoPromptSkillRun = {
  skill: string;
  model: string;
  provider: string;
  estimatedCredits: number;
};

export type MarketplaceSpeakerVisualReference = {
  speakerLabel: string;
  castId: string;
  url: string;
  sourceHash?: string;
};

export type GenerateMarketplaceAutoReviewVideoPromptInput = {
  documentaryInsert?: boolean;
  productPreviewVideoSelected?: boolean;
  userId: number;
  tenantId: string;
  publicUrl?: string | null;
  runId: string;
  shotId: number;
  approvedImageUrl: string;
  promptModel?: string | null;
  requestIdempotencyKey: string;
  shot: StagedStoryArcShot;
  speakerVisualBindings?: Record<string, string>;
  /** Prompt-only fallback for an explicitly deferred ambiguous match. */
  allowUnresolvedSpeakerVisualMapping?: boolean;
  /** Reuse a separately approved-frame-bound detection result when the user
   *  has reviewed speaker identities before generating the video prompt. */
  detectedPeople?: VerticalDramaDetectedShotPerson[];
  detectedPeopleSkillRun?: MarketplaceVideoPromptSkillRun;
  cast: readonly StagedCastMember[];
  productName: string;
  productFacts: string[];
  promptLanguage?: "th" | "en";
  referenceManifest: readonly SequentialReferenceManifestEntry[];
  instruction?: string | null;
  onProgress?: (progress: MarketplaceVideoPromptProgress) => Promise<void>;
};

export async function detectMarketplaceAutoReviewShotPeople(input: {
  userId: number;
  tenantId: string;
  publicUrl?: string | null;
  runId: string;
  shotId: number;
  approvedImageUrl: string;
  promptModel?: string | null;
  requestIdempotencyKey: string;
  detectedPeople?: VerticalDramaDetectedShotPerson[];
  detectedPeopleSkillRun?: MarketplaceVideoPromptSkillRun;
  dialogue?: string;
  speakerReferences?: readonly MarketplaceSpeakerVisualReference[];
  singleSpeakerDialogueFallback?: string;
  onProgress?: (progress: MarketplaceVideoPromptProgress) => Promise<void>;
}): Promise<{
  detectedPeople: VerticalDramaDetectedShotPerson[];
  model: string;
  provider: string;
  estimatedCredits: number;
  skillRun: MarketplaceVideoPromptSkillRun;
  speakerVisualBindings: Record<string, string>;
  speakerVisualMatchIssue?:
    | "dialogue_invalid"
    | "speaker_reference_missing"
    | "no_people_detected"
    | "ambiguous_match"
    | "attribution_unavailable";
  attributionSkillRun?: MarketplaceVideoPromptSkillRun;
}> {
  const approvedFrame = absoluteUrl(input.approvedImageUrl, input.publicUrl);
  let detectedPeople = input.detectedPeople;
  let detectionModel = input.detectedPeopleSkillRun?.model ?? "saved-result";
  let detectionProvider = input.detectedPeopleSkillRun?.provider ?? "saved-result";
  let detectionSkillRun = input.detectedPeopleSkillRun
    ? { ...input.detectedPeopleSkillRun, estimatedCredits: 0 }
    : {
        skill: MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
        model: detectionModel,
        provider: detectionProvider,
        estimatedCredits: 0,
      };
  let estimatedCredits = 0;
  if (!detectedPeople) {
    const resolvedDetectionModel = await resolveDirectVisionModel(
      MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
      input.promptModel
    );
    await assertCreditPreflight({
      userId: input.userId,
      tenantId: input.tenantId,
      skillSlug: MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
    });
    await input.onProgress?.({
      progress: 15,
      stage: MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
      message: `กำลังตรวจจับบุคคลจากภาพที่อนุมัติ · Shot ${input.shotId}`,
    });

    const usage = { current: null as Usage | null };
    let detection: Awaited<ReturnType<typeof detectVerticalDramaShotPeopleDirect>>;
    try {
      detection = await detectVerticalDramaShotPeopleDirect({
        userId: input.userId,
        tenantId: input.tenantId,
        shotNumber: input.shotId,
        imageUrl: approvedFrame,
        model: resolvedDetectionModel.modelId,
        publicUrl: input.publicUrl,
        onUsage: collectUsageObserver(usage),
      });
    } catch (error) {
      if (usage.current) {
        await chargeActualUsage({
          userId: input.userId,
          tenantId: input.tenantId,
          runId: input.runId,
          shotId: input.shotId,
          skillSlug: MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
          modelId: resolvedDetectionModel.modelId,
          requestIdempotencyKey: input.requestIdempotencyKey,
          usage: usage.current,
        });
      }
      throw error;
    }
    estimatedCredits = await chargeActualUsage({
      userId: input.userId,
      tenantId: input.tenantId,
      runId: input.runId,
      shotId: input.shotId,
      skillSlug: MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
      modelId: resolvedDetectionModel.modelId,
      providerName: detection.providerName,
      requestIdempotencyKey: input.requestIdempotencyKey,
      usage: usage.current,
    });
    detectedPeople = detection.people;
    detectionModel = resolvedDetectionModel.modelId;
    detectionProvider = detection.providerName;
    detectionSkillRun = {
      skill: MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
      model: detectionModel,
      provider: detectionProvider,
      estimatedCredits,
    };
  }
  const people = detectedPeople ?? [];
  let speakerVisualBindings: Record<string, string> = {};
  let speakerVisualMatchIssue:
    | "dialogue_invalid"
    | "speaker_reference_missing"
    | "no_people_detected"
    | "ambiguous_match"
    | "attribution_unavailable"
    | undefined;
  let attributionSkillRun: MarketplaceVideoPromptSkillRun | undefined;
  if (input.dialogue !== undefined && input.speakerReferences !== undefined) {
    try {
      let attribution = await matchMarketplaceAutoReviewShotSpeakers({
        userId: input.userId,
        tenantId: input.tenantId,
        publicUrl: input.publicUrl,
        runId: input.runId,
        shotId: input.shotId,
        requestIdempotencyKey: input.requestIdempotencyKey,
        approvedImageUrl: approvedFrame,
        dialogue: input.dialogue,
        singleSpeakerDialogueFallback: input.singleSpeakerDialogueFallback,
        people,
        references: input.speakerReferences,
        promptModel: input.promptModel,
        onProgress: input.onProgress,
      });
      // Preserve every existing high-confidence result exactly as before.
      // Only ambiguous two-person/two-reference shots get one focused second
      // pass that asks the same vision model to compare stable facial identity
      // details. The same strict one-to-one confidence gates still apply.
      if (
        shouldRunFocusedMarketplaceSpeakerAttribution({
          issue: attribution.issue,
          detectedPeople: people.length,
          speakerReferences: input.speakerReferences.length,
        })
      ) {
        try {
          const focused = await matchMarketplaceAutoReviewShotSpeakers({
            userId: input.userId,
            tenantId: input.tenantId,
            publicUrl: input.publicUrl,
            runId: input.runId,
            shotId: input.shotId,
            requestIdempotencyKey: `${input.requestIdempotencyKey}:focused-v1`,
            approvedImageUrl: approvedFrame,
            dialogue: input.dialogue,
            singleSpeakerDialogueFallback: input.singleSpeakerDialogueFallback,
            people,
            references: input.speakerReferences,
            promptModel: input.promptModel,
            identityFocused: true,
            onProgress: input.onProgress,
          });
          const primaryCredits = attribution.skillRun?.estimatedCredits ?? 0;
          const focusedCredits = focused.skillRun?.estimatedCredits ?? 0;
          const combinedSkillRun =
            attribution.skillRun || focused.skillRun
              ? {
                  ...(focused.skillRun ?? attribution.skillRun!),
                  estimatedCredits: primaryCredits + focusedCredits,
                }
              : undefined;
          if (Object.keys(focused.bindings).length === 2 && !focused.issue) {
            attribution = { ...focused, skillRun: combinedSkillRun };
          } else {
            attribution = { ...attribution, skillRun: combinedSkillRun };
          }
        } catch {
          // A failed optional retry must not discard the primary pass result or
          // turn its recoverable ambiguity into a provider-unavailable error.
        }
      }
      speakerVisualBindings = attribution.bindings;
      speakerVisualMatchIssue = attribution.issue;
      attributionSkillRun = attribution.skillRun;
    } catch (error) {
      console.warn("[MarketplaceSpeakerAttribution] Matching unavailable:",
        error instanceof Error ? error.message : error
      );
      speakerVisualMatchIssue = "attribution_unavailable";
    }
  }
  return {
    detectedPeople: people,
    model: detectionModel,
    provider: detectionProvider,
    estimatedCredits,
    skillRun: detectionSkillRun,
    speakerVisualBindings,
    ...(speakerVisualMatchIssue ? { speakerVisualMatchIssue } : {}),
    ...(attributionSkillRun ? { attributionSkillRun } : {}),
  };
}

export function shouldRunFocusedMarketplaceSpeakerAttribution(input: {
  issue?: string;
  detectedPeople: number;
  speakerReferences: number;
}): boolean {
  return (
    input.issue === "ambiguous_match" &&
    input.detectedPeople === 2 &&
    input.speakerReferences === 2
  );
}

/** Apply attribute scores before the existing strict one-to-one confidence gate. */
export function applyMarketplaceFocusedAttributeScores<T extends {
  speakers: Array<{
    speaker_label: string;
    candidates: Array<{
      person_id: string;
      identity_confidence: number;
      evidence: string;
      attribute_scores?: {
        face_identity: number;
        hairstyle: number;
        clothing_color: number;
      };
    }>;
  }>;
}>(output: T): T {
  return {
    ...output,
    speakers: output.speakers.map(speaker => ({
      ...speaker,
      candidates: speaker.candidates.map(candidate => {
        const attributes = candidate.attribute_scores;
        if (!attributes || attributes.face_identity < 0.82) {
          return { ...candidate, identity_confidence: 0 };
        }
        const attributeScore =
          attributes.face_identity * 0.85 +
          attributes.hairstyle * 0.1 +
          attributes.clothing_color * 0.05;
        return {
          ...candidate,
          identity_confidence: Math.min(candidate.identity_confidence, attributeScore),
        };
      }),
    })) as T["speakers"],
  };
}

const marketplaceSpeakerAttributionSchema = z
  .object({
    speakers: z
      .array(
        z
          .object({
            speaker_label: z.string().trim().min(1).max(120),
            candidates: z
              .array(
                z
                  .object({
                    person_id: z.string().trim().min(1).max(64),
                    identity_confidence: z.number().min(0).max(1),
                    evidence: z.string().max(240),
                    attribute_scores: z
                      .object({
                        face_identity: z.number().min(0).max(1),
                        hairstyle: z.number().min(0).max(1),
                        clothing_color: z.number().min(0).max(1),
                      })
                      .strict()
                      .optional(),
                  })
                  .strict()
              )
              .max(3),
          })
          .strict()
      )
      .max(12),
  })
  .strict();

function loadSpeakerVisualAttributionSkill(): string {
  const folder = path.join("skills", MARKETPLACE_VERTICAL_DRAMA_ATTRIBUTION_SKILL);
  for (const dir of resolveSkillDirCandidates(folder)) {
    const manifestPath = resolveSkillManifestPath(dir);
    if (!manifestPath || !fs.existsSync(manifestPath)) continue;
    const { content } = parseSkillFile(fs.readFileSync(manifestPath, "utf8"));
    if (content?.trim()) return content;
  }
  throw new Error(
    `MARKETPLACE_SKILL_BODY_NOT_FOUND:${MARKETPLACE_VERTICAL_DRAMA_ATTRIBUTION_SKILL}`
  );
}

function normalizeSpeakerLabel(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

/** Keep portrait image order independent of dialogue turn order. */
export function orderMarketplaceSpeakerLabelsByReference(
  speakers: readonly string[],
  references: readonly MarketplaceSpeakerVisualReference[]
): string[] {
  const referenceOrder = new Map<string, number>();
  references.forEach((reference, index) => {
    const key = normalizeSpeakerLabel(reference.speakerLabel);
    if (!referenceOrder.has(key)) referenceOrder.set(key, index);
  });
  return speakers
    .map((speaker, index) => ({ speaker, index }))
    .sort((left, right) => {
      const leftOrder =
        referenceOrder.get(normalizeSpeakerLabel(left.speaker)) ??
        Number.MAX_SAFE_INTEGER;
      const rightOrder =
        referenceOrder.get(normalizeSpeakerLabel(right.speaker)) ??
        Number.MAX_SAFE_INTEGER;
      return leftOrder - rightOrder || left.index - right.index;
    })
    .map(item => item.speaker);
}

export function inferMarketplaceSingleSpeakerDialogueDefault(
  cast: readonly StagedCastMember[]
): string | undefined {
  const eligibleSpeakers = selectStagedLeadCast([...cast]);
  if (eligibleSpeakers.length !== 1) return undefined;
  return eligibleSpeakers[0]!.name.trim() || undefined;
}

function inferSingleShotDialogueSpeaker(
  shot: Pick<StagedStoryArcShot, "castInShot">,
  cast: readonly StagedCastMember[]
): string | undefined {
  const selectedCastIds = shot.castInShot ?? [];
  if (selectedCastIds.length > 0) {
    const adultsInShot = cast.filter(
      member =>
        !isStagedCastMemberMinor(member) &&
        selectedCastIds.includes(member.castId) &&
        member.name.trim()
    );
    if (adultsInShot.length === 1) return adultsInShot[0]!.name.trim();
  }

  // The story planner emits plain narration when there is one eligible
  // lead, even if silent supporting characters also appear in the frame.
  const leads = selectStagedLeadCast([...cast]);
  if (leads.length !== 1) return undefined;
  const speaker = leads[0]!;
  if (
    selectedCastIds.length > 0 &&
    !selectedCastIds.includes(speaker.castId)
  ) {
    return undefined;
  }
  return speaker.name.trim() || undefined;
}

export function resolveUnambiguousSingleSpeakerBinding(
  speakers: readonly string[],
  people: readonly { id: string }[]
): Record<string, string> | null {
  if (speakers.length !== 1 || people.length !== 1) return null;
  const speaker = speakers[0]?.trim();
  const personId = people[0]?.id?.trim();
  return speaker && personId ? { [speaker]: personId } : null;
}

async function matchMarketplaceAutoReviewShotSpeakers(input: {
  userId: number;
  tenantId: string;
  publicUrl?: string | null;
  runId: string;
  shotId: number;
  requestIdempotencyKey: string;
  approvedImageUrl: string;
  dialogue: string;
  singleSpeakerDialogueFallback?: string;
  people: VerticalDramaDetectedShotPerson[];
  references: readonly MarketplaceSpeakerVisualReference[];
  promptModel?: string | null;
  identityFocused?: boolean;
  onProgress?: (progress: MarketplaceVideoPromptProgress) => Promise<void>;
}): Promise<{
  bindings: Record<string, string>;
  issue?:
    | "dialogue_invalid"
    | "speaker_reference_missing"
    | "no_people_detected"
    | "ambiguous_match"
    | "attribution_unavailable";
  skillRun?: MarketplaceVideoPromptSkillRun;
}> {
  let dialogue: Array<{ speaker: string; line: string }>;
  try {
    dialogue = parseDialogue(
      input.dialogue,
      input.singleSpeakerDialogueFallback,
      input.cast
    );
  } catch {
    return { bindings: {}, issue: "dialogue_invalid" };
  }
  const speakersInDialogueOrder = Array.from(
    new Map(
      dialogue.map(turn => [normalizeSpeakerLabel(turn.speaker), turn.speaker])
    ).values()
  );
  if (!speakersInDialogueOrder.length) return { bindings: {}, issue: "dialogue_invalid" };
  if (!input.people.length) return { bindings: {}, issue: "no_people_detected" };
  const speakers = orderMarketplaceSpeakerLabelsByReference(
    speakersInDialogueOrder,
    input.references
  );
  const unambiguousBinding = resolveUnambiguousSingleSpeakerBinding(
    speakers,
    input.people
  );
  if (unambiguousBinding) return { bindings: unambiguousBinding };

  const referencesByLabel = new Map<string, MarketplaceSpeakerVisualReference[]>();
  for (const reference of input.references) {
    const key = normalizeSpeakerLabel(reference.speakerLabel);
    const entries = referencesByLabel.get(key) ?? [];
    entries.push(reference);
    referencesByLabel.set(key, entries);
  }
  const exactReferences = speakers.map(speaker => {
    const entries = referencesByLabel.get(normalizeSpeakerLabel(speaker)) ?? [];
    return entries.length === 1 ? entries[0] : undefined;
  });
  if (
    exactReferences.some(reference => !reference?.url.trim()) ||
    new Set(exactReferences.map(reference => reference?.url.trim())).size !== speakers.length
  ) {
    return { bindings: {}, issue: "speaker_reference_missing" };
  }

  const model = await resolveDirectVisionModel(
    MARKETPLACE_VERTICAL_DRAMA_ATTRIBUTION_SKILL,
    input.promptModel
  );
  await assertCreditPreflight({
    userId: input.userId,
    tenantId: input.tenantId,
    skillSlug: MARKETPLACE_VERTICAL_DRAMA_ATTRIBUTION_SKILL,
  });
  await input.onProgress?.({
    progress: 55,
    stage: MARKETPLACE_VERTICAL_DRAMA_ATTRIBUTION_SKILL,
    message: `กำลังจับคู่ผู้พูดกับภาพตัวละครตามบท · Shot ${input.shotId}`,
  });

  const images: VisionAwareImageInput[] = [
    {
      url: input.approvedImageUrl,
      label: "CURRENT APPROVED SHOT IMAGE. Match only the listed detected person IDs in this image.",
    },
    ...exactReferences.map((reference, index) => ({
      url: absoluteUrl(reference!.url, input.publicUrl),
      label: `CAST PORTRAIT FOR EXACT DIALOGUE SPEAKER ${JSON.stringify(speakers[index])} (${reference!.castId}). This image is the visual identity reference for that exact label.`,
    })),
  ];
  const usage = { current: null as Usage | null };
  let outcome: Awaited<
    ReturnType<typeof executeVisionAwareJsonCallWithRetry<z.infer<typeof marketplaceSpeakerAttributionSchema>>>
  >;
  try {
    outcome = await executeVisionAwareJsonCallWithRetry<
      z.infer<typeof marketplaceSpeakerAttributionSchema>
    >({
      model: model.modelId,
      systemPrompt: `${loadSpeakerVisualAttributionSkill()}\n\nACTIVE MODE: marketplace_cast_portrait. Follow the Marketplace cast portrait mode rules. Each supplied speaker label is explicitly paired with its labeled portrait. The label and portrait list is ordered by the stable cast reference list, not by dialogue turn order. Use visual face/appearance identity only to link each portrait to one detected person in the current frame. Never assign by list order, dialogue order, sentence meaning, gaze, mouth pose, or screen position. Do not infer which person is actively speaking from a still frame. Abstain if any speaker does not have one clear visual match.${input.identityFocused ? "\n\nFOCUSED SECOND PASS: This request is made only because the first conservative comparison was ambiguous. Compare each portrait against both detected people as separate identity comparisons. Score face_identity, hairstyle, and clothing_color independently from 0 to 1. Weight face identity as primary evidence (85%), hairstyle as secondary evidence (10%), and clothing color as weak supporting evidence only (5%). Face score below 0.82 means abstain for that candidate; hairstyle or clothing must never compensate for a face mismatch. Briefly explain matching and conflicting visual cues. Do not use pose, gender presentation, screen position, or dialogue order as identity evidence. Do not force a one-to-one answer." : ""}\n\nSTRICT RESPONSE CONTRACT: Return one JSON object only: {"speakers":[{"speaker_label":"exact supplied label","candidates":[{"person_id":"exact supplied detected-person ID","identity_confidence":0.0,"evidence":"short visual identity reason"${input.identityFocused ? ",\"attribute_scores\":{\"face_identity\":0.0,\"hairstyle\":0.0,\"clothing_color\":0.0}" : ""}}]}]}. Include each supplied speaker label once. Return no candidate when uncertain.`,
      userPromptText: JSON.stringify({
        mode: "marketplace_cast_portrait",
        matching_priority: input.identityFocused
          ? "stable_facial_identity_then_appearance"
          : "visible_gender_and_face_identity",
        caution: input.identityFocused
          ? "Make identity decisions from stable face and appearance similarity. Do not use clothing, position, dialogue order, or gender presentation as positive matching evidence. Abstain unless each portrait has one clear face-identity match."
          : "If a supplied cast portrait and detected person visibly differ in gender presentation, do not match them even when clothing, position, dialogue order, or scene context appears plausible. Gender presentation is a strong exclusion clue, while a match still requires face or stable appearance similarity.",
        shot_number: input.shotId,
        speaker_labels: speakers,
        detected_people: input.people.map(person => ({
          id: person.id,
          bounding_box: person.boundingBox,
          appearance: person.appearance,
          detection_confidence: person.confidence,
        })),
        cast_portrait_references: exactReferences.map((reference, index) => ({
          speaker_label: speakers[index],
          cast_id: reference!.castId,
            source_hash: reference!.sourceHash ?? null,
          image_index: index + 2,
        })),
        output_instructions: input.identityFocused
          ? "Use each exact speaker_label from speaker_labels, and return only person_id values from detected_people. Compare every portrait with every visible person. For every candidate, return attribute_scores.face_identity, attribute_scores.hairstyle, and attribute_scores.clothing_color, each from 0 to 1, plus concise evidence mentioning matching and conflicting cues. Score only visible evidence; if a region is occluded or too small, use 0.5 for uncertain. Face identity is 85% of the assessment, hairstyle 10%, clothing color 5%. Do not let hair or clothing raise a candidate with face_identity below 0.82. Return at most the best two plausible candidates per speaker; abstain where face identity is unclear. A person may map to at most one speaker."
          : "Use each exact speaker_label from speaker_labels, and return only person_id values from detected_people. The speaker_labels and cast_portrait_references lists use stable cast order for bookkeeping only; this order has no relationship to detected-person order or identity. Compare every portrait with every visible person and score the complete one-to-one assignment jointly. Return at least the best two plausible person candidates for each speaker when evidence permits, even if one appears stronger; this lets the caller reject ambiguous global assignments. When portrait and person visibly conflict, lower the score or abstain. A person may map to at most one speaker. Identity must be supported by visual similarity between that speaker's labeled cast portrait and the detected person.",
      }),
      hasVision: true,
      images,
      userId: input.userId,
      tenantId: input.tenantId,
      publicUrl: input.publicUrl,
      schema: marketplaceSpeakerAttributionSchema,
      firstAttemptMaxTokens: 1600,
      retryMaxTokens: 2200,
      singleAttempt: true,
      onUsage: collectUsageObserver(usage),
    });
  } catch (error) {
    if (usage.current) {
      await chargeActualUsage({
        userId: input.userId,
        tenantId: input.tenantId,
        runId: input.runId,
        shotId: input.shotId,
        skillSlug: MARKETPLACE_VERTICAL_DRAMA_ATTRIBUTION_SKILL,
        modelId: model.modelId,
        requestIdempotencyKey: input.requestIdempotencyKey,
        usage: usage.current,
      });
    }
    console.warn("[MarketplaceSpeakerAttribution] Skill call failed:",
      error instanceof Error ? error.message : error
    );
    return { bindings: {}, issue: "attribution_unavailable" };
  }

  const estimatedCredits = await chargeActualUsage({
    userId: input.userId,
    tenantId: input.tenantId,
    runId: input.runId,
    shotId: input.shotId,
    skillSlug: MARKETPLACE_VERTICAL_DRAMA_ATTRIBUTION_SKILL,
    modelId: outcome.response.model?.trim() || model.modelId,
    providerName: outcome.providerName,
    requestIdempotencyKey: input.requestIdempotencyKey,
    usage: usage.current,
  });
  const requestedSpeakerKeys = new Set(speakers.map(normalizeSpeakerLabel));
  const returnedSpeakerKeys = outcome.data.speakers.map(result =>
    normalizeSpeakerLabel(result.speaker_label)
  );
  if (
    returnedSpeakerKeys.length !== requestedSpeakerKeys.size ||
    new Set(returnedSpeakerKeys).size !== requestedSpeakerKeys.size ||
    returnedSpeakerKeys.some(key => !requestedSpeakerKeys.has(key))
  ) {
    return {
      bindings: {},
      issue: "ambiguous_match",
      skillRun: {
        skill: MARKETPLACE_VERTICAL_DRAMA_ATTRIBUTION_SKILL,
        model: outcome.response.model?.trim() || model.modelId,
        provider: outcome.providerName,
        estimatedCredits,
      },
    };
  }
  const scoredOutput = input.identityFocused
    ? applyMarketplaceFocusedAttributeScores(outcome.data)
    : outcome.data;
  const suggestions = selectHighConfidenceVerticalDramaSpeakerSuggestions({
    speakers: speakers.map(speakerLabel => ({ speakerLabel })),
    people: input.people,
    output: scoredOutput,
  });
  const bindings = Object.fromEntries(
    suggestions.map(suggestion => [suggestion.speakerLabel, suggestion.personId])
  );
  if (
    speakers.some(speaker => !bindings[speaker]) ||
    new Set(Object.values(bindings)).size !== speakers.length
  ) {
    return {
      bindings: {},
      issue: "ambiguous_match",
      skillRun: {
        skill: MARKETPLACE_VERTICAL_DRAMA_ATTRIBUTION_SKILL,
        model: outcome.response.model?.trim() || model.modelId,
        provider: outcome.providerName,
        estimatedCredits,
      },
    };
  }
  return {
    bindings,
    skillRun: {
      skill: MARKETPLACE_VERTICAL_DRAMA_ATTRIBUTION_SKILL,
      model: outcome.response.model?.trim() || model.modelId,
      provider: outcome.providerName,
      estimatedCredits,
    },
  };
}

function clean(value: unknown, max = 1200): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function absoluteUrl(value: string, publicUrl?: string | null): string {
  if (/^https?:\/\//i.test(value)) return value;
  const base = publicUrl?.trim();
  if (!base) throw new Error("MARKETPLACE_PUBLIC_BASE_URL_REQUIRED");
  return new URL(value, `${base.replace(/\/+$/, "")}/`).toString();
}

function parseDialogue(
  dialogue: string,
  defaultSpeaker?: string | null,
  cast: readonly StagedCastMember[] = []
): Array<{ speaker: string; line: string }> {
  const resolvedTurns = parseStagedDialogueTurns(dialogue, cast);
  if (resolvedTurns?.length) {
    return resolvedTurns.map(turn => ({
      speaker: turn.speakerName,
      line: turn.line,
    }));
  }
  const fallbackSpeaker = defaultSpeaker?.trim();
  const lines = dialogue
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const match = line.match(/^([^:\n]{1,100}):\s*(.+)$/);
      if (match) return { speaker: match[1].trim(), line: match[2].trim() };
      return fallbackSpeaker ? { speaker: fallbackSpeaker, line } : null;
    });
  if (lines.some(line => line === null)) {
    throw new Error("MARKETPLACE_VIDEO_PROMPT_APPROVED_DIALOGUE_INVALID");
  }
  return lines as Array<{ speaker: string; line: string }>;
}

function normalizeMarketplaceAutoReviewSpokenLine(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/2\s*[-‐‑‒–—]\s*in\s*[-‐‑‒–—]\s*1/giu, "ทูอินวัน")
    .replace(/(\p{N}),(?=\p{N})/gu, "$1")
    .replace(/(^|[^\p{N}])100\s*%(?!\p{N})/gu, "$1 ")
    .replace(/100\s*เปอร์เซ็นต์|หนึ่งร้อยเปอร์เซ็นต์|ร้อยเปอร์เซ็นต์/gu, " ")
    .replace(/กม\.?(?![\p{L}\p{M}])/gu, "กิโลเมตร")
    .replace(/มม\.?(?![\p{L}\p{M}])/gu, "มิลลิเมตร")
    .replace(/กก\.?(?![\p{L}\p{M}])/gu, "กิโลกรัม")
    .replace(/มก\.?(?![\p{L}\p{M}])/gu, "มิลลิกรัม")
    .replace(/มล\.?(?![\p{L}\p{M}])/gu, "มิลลิลิตร")
    .replace(/ซม\.?(?![\p{L}\p{M}])/gu, "เซนติเมตร")
    .replace(/(?<![\p{L}\p{M}])ม\.?(?![\p{L}\p{M}])/gu, "เมตร")
    .replace(/([\p{L}\p{M}\p{N}]+)\s*ๆ/gu, "$1 $1")
    .replace(/ๆ/gu, " ")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function resolveMarketplaceVideoPromptDialogue(input: {
  documentaryInsert?: boolean;
  dialogue: string;
  shot: Pick<StagedStoryArcShot, "castInShot">;
  cast: readonly StagedCastMember[];
}): {
  dialogue: Array<{ speaker: string; line: string }>;
  offCameraVoiceover: boolean;
} {
  const defaultSpeaker = inferSingleShotDialogueSpeaker(input.shot, input.cast);
  try {
    return {
      dialogue: filterMinorDialogueTurns(
        parseDialogue(input.dialogue, defaultSpeaker, input.cast),
        input.cast
      ),
      offCameraVoiceover: input.documentaryInsert === true,
    };
  } catch (error) {
    const lines = input.dialogue
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean);
    const isFullyUnattributed =
      lines.length > 0 &&
      lines.every(line => !/^([^:\n]{1,100}):\s*(.+)$/.test(line));
    if (!isFullyUnattributed) {
      throw error;
    }
    return {
      dialogue: lines.map(line => ({
        speaker: UNATTRIBUTED_VOICEOVER_SPEAKER,
        line,
      })),
      offCameraVoiceover: true,
    };
  }
}

function minorSpeechSafetyLock(
  cast: readonly StagedCastMember[],
  preserveOffCameraVoiceover = false
): string | null {
  const minors = cast.filter(isStagedCastMemberMinor);
  if (minors.length === 0) return null;
  const names = minors.map(member => `${member.name} (${member.castId})`).join(", ");
  const adultSpeechRule = preserveOffCameraVoiceover
    ? "Preserve the approved off-camera adult voiceover, but do not assign it to or animate any visible person."
    : "If adult dialogue remains, only its named adult speaker may move their mouth; otherwise use no speech and keep only ambient sound.";
  const thaiAdultSpeechRule = preserveOffCameraVoiceover
    ? "ให้คงเสียงบรรยายผู้ใหญ่นอกจอที่อนุมัติไว้ ห้ามกำหนดเสียงนั้นให้บุคคลที่เห็นในภาพหรือทำให้บุคคลใดขยับปาก"
    : "หากมีบทผู้ใหญ่ ให้เฉพาะผู้พูดผู้ใหญ่ที่ระบุชื่อเท่านั้นขยับปาก หากไม่มีให้ใช้เสียงบรรยากาศโดยไม่มีบทพูด";
  return `MINOR SPEECH SAFETY LOCK (mandatory): ${names} are under 18. They must never speak, narrate, sing, ad-lib, or lip-sync. Keep their mouths closed and keep them silent throughout the clip. Remove any dialogue assigned to them. ${adultSpeechRule} กฎบังคับ: ตัวละครที่ระบุอายุต่ำกว่า 18 ปี ห้ามพูด บรรยาย ร้องเพลง หรือขยับปากตามเสียง ให้เงียบและปิดปากตลอดคลิป ${thaiAdultSpeechRule}`;
}

function filterMinorDialogueTurns<T extends { speaker: string }>(
  turns: T[],
  cast: readonly StagedCastMember[]
): T[] {
  const membersByName = new Map(
    cast.map(member => [member.name.normalize("NFKC").trim().toLowerCase(), member])
  );
  return turns.filter(turn => {
    const member = membersByName.get(
      turn.speaker.normalize("NFKC").trim().toLowerCase()
    );
    return !member || !isStagedCastMemberMinor(member);
  });
}

function modelMatches(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

async function resolveDirectVisionModel(
  skillSlug: string,
  requestedModel?: string | null
) {
  const skill = await getSkillByIdAsync(skillSlug);
  if (!skill) throw new Error(`MARKETPLACE_SKILL_NOT_FOUND:${skillSlug}`);
  const policy = await resolveSkillExecutionPolicy({
    skill,
    conversationModel: requestedModel?.trim() || null,
  });
  const modelId = policy.modelId?.trim();
  if (!modelId)
    throw new Error(`MARKETPLACE_SKILL_MODEL_NOT_CONFIGURED:${skillSlug}`);
  if (/^wllm_[A-Za-z0-9_-]{8,128}$/.test(modelId)) {
    throw new Error(
      `MARKETPLACE_SKILL_DIRECT_EXECUTION_REQUIRES_PROVIDER_MODEL:${skillSlug}`
    );
  }

  const rows = await loadEnabledLlmModelRows();
  const model = rows.find(row =>
    [row.modelId, row.providerModelId, ...(row.legacyModelAliases ?? [])]
      .filter((value): value is string => typeof value === "string")
      .some(value => modelMatches(value, modelId))
  );
  if (!model || model.supportsVision !== true) {
    throw new Error(
      `MARKETPLACE_SKILL_REQUIRES_VISION_MODEL:${skillSlug}:${modelId}`
    );
  }
  return { modelId, allowFreeModels: policy.allowFreeModels };
}

function makeChargeKey(input: {
  runId: string;
  shotId: number;
  requestIdempotencyKey: string;
  skillSlug: string;
}): string {
  const digest = createHash("sha256")
    .update(
      `${input.runId}\n${input.shotId}\n${input.requestIdempotencyKey}\n${input.skillSlug}`
    )
    .digest("hex");
  return `marketplace-auto-review-skill:${digest}`;
}

async function assertCreditPreflight(input: {
  userId: number;
  tenantId: string;
  skillSlug: string;
}) {
  const credits = await getSkillRunCreditCost({
    skillSlug: input.skillSlug,
    tenantId: input.tenantId,
  });
  if (!(await hasEnoughCredits(input.userId, credits))) {
    throw new Error(
      `MARKETPLACE_SKILL_INSUFFICIENT_CREDITS:${input.skillSlug}`
    );
  }
}

async function chargeActualUsage(input: {
  userId: number;
  tenantId: string;
  runId: string;
  shotId: number;
  skillSlug: string;
  modelId: string;
  providerName?: string;
  requestIdempotencyKey: string;
  usage: Usage | null;
}): Promise<number> {
  if (!input.usage) {
    throw new Error(`MARKETPLACE_SKILL_USAGE_REQUIRED:${input.skillSlug}`);
  }
  const providerName = input.usage.providerName.trim();
  if (!providerName) {
    throw new Error(`MARKETPLACE_SKILL_PROVIDER_REQUIRED:${input.skillSlug}`);
  }
  if (input.providerName && input.providerName.trim() !== providerName) {
    throw new Error(`MARKETPLACE_SKILL_PROVIDER_MISMATCH:${input.skillSlug}`);
  }
  const amount = await calculateCreditsForLLMDynamic(
    input.usage.promptTokens,
    input.usage.completionTokens,
    input.modelId
  );
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error(`MARKETPLACE_SKILL_USAGE_COST_INVALID:${input.skillSlug}`);
  }
  if (amount > 0) {
    await deductCredits({
      userId: input.userId,
      tenantId: input.tenantId,
      amount,
      description: `Marketplace Auto Review · ${input.skillSlug} · Shot ${input.shotId}`,
      idempotencyKey: makeChargeKey(input),
      skillSlug: input.skillSlug,
      sourceType: "skill",
      metadata: {
        feature: "marketplace_auto_review",
        runId: input.runId,
        shotId: input.shotId,
        operation: input.skillSlug,
        model: input.modelId,
        provider: providerName,
      },
    });
  }
  return amount;
}

function collectUsageObserver(target: {
  current: Usage | null;
}): DirectUsageObserver {
  return (response, _requestedModel, providerName) => {
    const promptTokens = Number(response.usage?.prompt_tokens);
    const completionTokens = Number(response.usage?.completion_tokens);
    if (
      !Number.isFinite(promptTokens) ||
      promptTokens < 0 ||
      !Number.isFinite(completionTokens) ||
      completionTokens < 0
    ) {
      target.current = null;
      return;
    }
    target.current = {
      promptTokens,
      completionTokens,
      providerName,
    };
  };
}

function formatDetectedPeople(
  people: readonly VerticalDramaDetectedShotPerson[]
): string {
  if (!people.length)
    return "No visible people were detected in the approved image.";
  return people
    .map(person => {
      const box = person.boundingBox;
      return `- ${person.id}: ${person.appearance}; normalized region x=${box.x.toFixed(3)}, y=${box.y.toFixed(3)}, width=${box.width.toFixed(3)}, height=${box.height.toFixed(3)}; confidence=${person.confidence.toFixed(2)}`;
    })
    .join("\n");
}

type MarketplaceSpeakerVisualEntry = {
  name: string;
  position: string;
  detected_person_id?: string;
};

const MARKETPLACE_AUTO_REVIEW_VIDEO_PROMPT_MAX_CHARS = 3000;
const UNATTRIBUTED_VOICEOVER_SPEAKER = "Voiceover";

const MARKETPLACE_OBJECT_CONTINUITY_LOCK =
  "Preserve visible objects and existing printed labels. Add an object only if the approved action explicitly requires it.";

function marketplaceVideoOpeningDirective(promptLanguage: "th" | "en" = "en") {
  return promptLanguage === "th"
    ? "ไม่แสดง subtitle และไม่มีการขยับปากพูดพร้อมกัน ไม่แสดงข้อความบนจอ ผู้พูดขยับปาก ผู้ฟังปิดปาก"
    : "No subtitles and no simultaneous mouth movement. No on-screen text. Only the current speaker moves their mouth.";
}

const CAMERA_CUES = {
  locked: "Keep the camera steady.",
  slow_push_in: "Use a very slow push-in.",
  slow_push_in_drift_right: "Use a very slow push-in with a slight rightward camera drift.",
  slow_push_in_drift_left: "Use a very slow push-in with a slight leftward camera drift.",
  slow_pull_back: "Use a gentle pullback.",
  slow_pan_left: "Use a slow leftward pan.",
  slow_pan_right: "Use a slow rightward pan.",
  gentle_tilt_up: "Use a gentle upward tilt.",
  gentle_tilt_down: "Use a gentle downward tilt.",
  gentle_tracking: "Use a restrained camera tracking move.",
} as const;

function cameraCue(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const key = value.trim().toLowerCase().replace(/[ -]+/g, "_");
  if (key === "push_in") return CAMERA_CUES.slow_push_in;
  if (key === "pull_back") return CAMERA_CUES.slow_pull_back;
  if (Object.hasOwn(CAMERA_CUES, key)) {
    return CAMERA_CUES[key as keyof typeof CAMERA_CUES];
  }
}

export type MarketplaceVideoSpeakerBinding = {
  speaker: string;
  line: string;
  person: Pick<VerticalDramaDetectedShotPerson, "id" | "appearance">;
  cue: string;
  voiceProfile?: string;
};

type VoiceDirectionEntry = {
  speaker: string;
  voiceProfile: string;
  personId?: string;
};

function renderMarketplaceVoiceDirection(
  entries: readonly VoiceDirectionEntry[]
): string[] {
  const seen = new Set<string>();
  const lines = entries.flatMap(entry => {
    const key = entry.speaker.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
    const profile = clean(entry.voiceProfile, 260).replace(/\s+/g, " ");
    if (!profile || seen.has(key)) return [];
    seen.add(key);
    return [`- ${entry.speaker}${entry.personId ? ` (${entry.personId})` : ""}: ${profile}`];
  });
  return lines.length
    ? ["VOICE DIRECTION - สำคัญมาก ต้องแยกเสียงให้ชัด:", ...lines]
    : [];
}

function conciseVoiceCue(profile: string | undefined): string | undefined {
  if (!profile) return undefined;
  const normalized = profile.toLocaleLowerCase();
  const cues: string[] = [];
  if (/ทุ้มต่ำ|เสียงต่ำ|โทนต่ำ/.test(normalized)) cues.push("เสียงต่ำ");
  else if (/สูงใส|เสียงสูง|โทนสูง|แหลม/.test(normalized)) cues.push("เสียงสูง");
  if (/พูดช้า|พูดเนิบ|ช้า/.test(normalized)) cues.push("ช้า");
  else if (/พูดเร็ว|พูดไว|เร็ว/.test(normalized)) cues.push("พูดเร็ว");
  if (/สดใส|ร่าเริง|มีพลัง/.test(normalized)) cues.push("สดใส");
  else if (/อบอุ่น|อ่อนโยน/.test(normalized)) cues.push("อบอุ่น");
  return cues.length ? cues.join(" ") : undefined;
}

export function removeMarketplaceViewerSideLabels(appearance: string): string {
  return appearance
    .replace(/\s*(?:(?:on|at)\s+(?:the\s+)?)?\bviewer-(?:left|center|right)\b/gi, " ")
    .trim();
}

export function renderMarketplaceVideoSpeakerSections(
  bindings: readonly MarketplaceVideoSpeakerBinding[]
): string {
  const normalizedName = (value: string) =>
    value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  const uniqueBindings = bindings.filter(
    (binding, index) =>
      bindings.findIndex(
        item => normalizedName(item.speaker) === normalizedName(binding.speaker)
      ) === index
  );
  if (!bindings.length) {
    return "Use natural ambient sound with no speech.";
  }
  return [
    "SPEAKER VISUAL MAP FOR THIS SHOT:",
    ...uniqueBindings.map(binding => {
      const appearance = clean(
        removeMarketplaceViewerSideLabels(binding.person.appearance),
        100
      );
      return `- ${binding.speaker}: ${binding.cue}${appearance ? ` — ${appearance}` : ""}`;
    }),
    ...renderMarketplaceVoiceDirection(
      uniqueBindings.map(binding => ({
        speaker: binding.speaker,
        voiceProfile: binding.voiceProfile ?? "",
        personId: binding.person.id,
      }))
    ),
    "",
    "Approved dialogue: Speak one person at a time; never speak simultaneously or overlap. Use these lines once, in order, with no extra dialogue.",
    ...bindings.map((binding, index) => {
      const cue = conciseVoiceCue(binding.voiceProfile);
      return `${index + 1}. ${binding.speaker}${cue ? ` [${cue}]` : ""}: “${binding.line}”`;
    }),
  ].join("\n");
}

function marketplaceApprovedShotAction(shot: StagedStoryArcShot): string {
  return clean(shot.approvedShotAction, 420) ||
    clean(shot.visualSummary, 420) ||
    clean(shot.movementDirection, 260);
}

function positionTargetX(value: string): number | undefined {
  const normalized = value.trim().toLowerCase();
  if (/far[- ]left/.test(normalized)) return 0.08;
  if (/center[- ]left|centre[- ]left/.test(normalized)) return 0.4;
  if (/\bleft\b/.test(normalized)) return 0.25;
  if (/far[- ]right/.test(normalized)) return 0.92;
  if (/center[- ]right|centre[- ]right/.test(normalized)) return 0.6;
  if (/\bright\b/.test(normalized)) return 0.75;
  if (/center|centre|middle/.test(normalized)) return 0.5;
  return undefined;
}

function buildUnresolvedSpeakerSections(
  dialogue: readonly { speaker: string; line: string }[],
  cast: readonly StagedCastMember[] = []
): string {
  const speakers = [...new Set(dialogue.map(turn => turn.speaker))];
  const castByName = new Map(
    cast.map(member => [member.name.normalize("NFKC").trim().toLowerCase(), member])
  );
  return [
    "SPEAKER VISUAL MAP FOR THIS SHOT: PENDING USER REVIEW",
    ...speakers.map(
      speaker => `- ${speaker}: UNRESOLVED — visual match needs user confirmation; do not assign a face or add lip-sync.`
    ),
    "Do not guess which visible person speaks. Keep detected people visually consistent and do not animate a specific person's mouth until the user confirms the mapping.",
    ...renderMarketplaceVoiceDirection(
      speakers.map(speaker => ({
        speaker,
        voiceProfile:
          castByName.get(speaker.normalize("NFKC").trim().toLowerCase())?.voiceProfile ?? "",
      }))
    ),
    "Approved dialogue:",
    ...dialogue.map(turn => {
      const voiceProfile = castByName.get(
        turn.speaker.normalize("NFKC").trim().toLowerCase()
      )?.voiceProfile;
      const cue = conciseVoiceCue(voiceProfile);
      return `- ${turn.speaker}${cue ? ` [${cue}]` : ""}: ${turn.line}`;
    }),
  ].join("\n");
}

function buildOffCameraVoiceoverSections(
  dialogue: readonly { speaker: string; line: string }[]
): string {
  return [
    "OFF-CAMERA VOICEOVER:",
    "Treat the approved unattributed dialogue as narration by an unseen adult narrator. Do not assign this narration to a visible person, match it to a character portrait, or animate any visible person's mouth. Keep all visible people silent.",
    "Approved voiceover:",
    ...dialogue.map(turn => turn.line),
  ].join("\n");
}

export function isMarketplaceAutoReviewVideoPromptComplete(input: {
  value: unknown;
  approvedDialogue: string;
  detectedPersonIds?: readonly string[];
  derivedDialogueTurns?: readonly StagedDialogueTurn[];
  cast?: readonly StagedCastMember[];
  allowUnresolvedSpeakerVisualMapping?: boolean;
}): boolean {
  const validator = isCompleteStagedVideoPrompt as unknown as (
    ...args: unknown[]
  ) => boolean;
  const detectedPersonIds = input.detectedPersonIds ?? [];
  // This working tree may contain the in-flight v2 validator signature while
  // canonical HEAD still uses the v1 argument order. Keep callsites safe on
  // both revisions without changing the validator owned by that work.
  return validator.length >= 5
    ? validator(
        input.value,
        input.approvedDialogue,
        detectedPersonIds,
        input.derivedDialogueTurns,
        input.cast,
        input.allowUnresolvedSpeakerVisualMapping === true
      )
    : validator(
        input.value,
        input.approvedDialogue,
        input.derivedDialogueTurns,
        input.cast,
        detectedPersonIds,
        input.allowUnresolvedSpeakerVisualMapping === true
      );
}

function buildAuthoritativeSpeakerSections(input: {
  shotId: number;
  dialogue: Array<{ speaker: string; line: string }>;
  detectedPeople: readonly VerticalDramaDetectedShotPerson[];
  frameAnalysisPeople: readonly MarketplaceSpeakerVisualEntry[];
  speakerVisualBindings?: Record<string, string>;
  cast: readonly StagedCastMember[];
}): string {
  const matchError = (reason: string) => {
    console.warn("[MarketplaceVideoPrompt] speaker matching failed", {
      shotId: input.shotId,
      reason,
      speakerCount: new Set(input.dialogue.map(turn => turn.speaker)).size,
      detectedPeople: input.detectedPeople.map(person => ({
        id: person.id,
        centerX: Math.round((person.boundingBox.x + person.boundingBox.width / 2) * 100) / 100,
      })),
      frameAnalysis: input.frameAnalysisPeople.map(person => ({
        position: person.position,
        detectedPersonId: person.detected_person_id,
      })),
    });
    return new Error(
      `MARKETPLACE_VIDEO_PROMPT_SPEAKER_VISUAL_MATCH_MISSING:shot-${input.shotId}:${reason}`
    );
  };
  const normalizedName = (value: string) =>
    value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  const castByName = new Map(input.cast.map(member => [normalizedName(member.name), member]));
  const usedPersonIds = new Set<string>();
  const bySpeaker = new Map<
    string,
    { person: VerticalDramaDetectedShotPerson; cue: string; voiceProfile?: string }
  >();
  const bindings = input.dialogue.map(turn => {
    const speakerKey = normalizedName(turn.speaker);
    const previous = bySpeaker.get(speakerKey);
    if (previous) return { ...turn, ...previous };
    const userBoundId = input.speakerVisualBindings?.[turn.speaker];
    if (input.speakerVisualBindings && !userBoundId) {
      throw matchError("manual-speaker-binding-missing");
    }
    if (userBoundId) {
      const person = input.detectedPeople.find(candidate => candidate.id === userBoundId);
      if (!person) throw matchError("manual-detected-person-id");
      if (usedPersonIds.has(person.id)) {
        throw matchError("manual-detected-person-already-used");
      }
      usedPersonIds.add(person.id);
      const cue = person.id;
      const voiceProfile = castByName.get(speakerKey)?.voiceProfile;
      bySpeaker.set(speakerKey, { person, cue, voiceProfile });
      return { ...turn, person, cue, voiceProfile };
    }
    const matches = input.frameAnalysisPeople.filter(
      person => normalizedName(person.name) === speakerKey
    );
    if (matches.length !== 1) {
      throw matchError("speaker-label");
    }
    const analysis = matches[0]!;
    const explicitId = analysis.detected_person_id?.trim();
    const explicitPerson = explicitId
      ? input.detectedPeople.find(person => person.id === explicitId)
      : undefined;
    if (explicitId && !explicitPerson) throw matchError("detected-person-id");
    const targetX = positionTargetX(analysis.position);
    if (
      explicitPerson &&
      targetX !== undefined &&
      Math.abs(
        explicitPerson.boundingBox.x + explicitPerson.boundingBox.width / 2 - targetX
      ) >= 0.34
    ) {
      throw matchError("detected-person-position-conflict");
    }
    let person =
      explicitPerson && !usedPersonIds.has(explicitPerson.id)
        ? explicitPerson
        : undefined;
    if (!person) {
      if (targetX === undefined) {
        throw matchError("speaker-position");
      }
      const positionalCandidates = input.detectedPeople
        .map(candidate => ({
          person: candidate,
          distance: Math.abs(
            candidate.boundingBox.x + candidate.boundingBox.width / 2 - targetX
          ),
        }))
        .sort((left, right) => left.distance - right.distance);
      const nearestCandidate = positionalCandidates[0];
      const nextCandidate = positionalCandidates[1];
      person =
        nearestCandidate &&
        !usedPersonIds.has(nearestCandidate.person.id) &&
        (!nextCandidate ||
          nextCandidate.distance - nearestCandidate.distance >= 0.08)
          ? nearestCandidate?.person
          : undefined;
    }
    if (!person || usedPersonIds.has(person.id)) {
      throw matchError("detected-person-binding");
    }
    usedPersonIds.add(person.id);
    const cue = person.id;
    const voiceProfile = castByName.get(speakerKey)?.voiceProfile;
    bySpeaker.set(speakerKey, { person, cue, voiceProfile });
    return { ...turn, person, cue, voiceProfile };
  });
  return {
    sections: renderMarketplaceVideoSpeakerSections(bindings),
    speakerVisualBindings: Object.fromEntries(
      bindings.map(binding => [binding.speaker, binding.person.id])
    ),
  };
}

export function composeMarketplaceAutoReviewVideoPrompt(input: {
  documentaryInsert?: boolean;
  productPreviewVideoSelected?: boolean;
  cameraMotion?: string;
  durationSeconds: number;
  promptLanguage?: "th" | "en";
  productReferenceImageNumbers?: readonly number[];
  speakerSections: string;
  approvedShotAction: string;
}): string {
  // If the approved action already directs the camera, use that instruction
  // alone. Never copy free-form skill prose into the final provider prompt.
  const actionDirectsCamera =
    /กล้อง\s*(?:ค่อย|แพน|เลื่อน|ขยับ|เคลื่อน|ติดตาม|นิ่ง|ซูม|ดัน|ถอย|กวาด)|มุมกล้อง|ซูม|\bcamera\s*(?::|(?:slowly\s+)?(?:moves?|pans?|tilts?|drifts?|tracks?|pushes?|pulls?|stays?|follows?)\b)|\b(?:zoom\s+(?:in|out)|push[- ]in|pull[- ]back|close[- ]up)\b/i
      .test(input.approvedShotAction);
  const camera = actionDirectsCamera
    ? ""
    : cameraCue(input.cameraMotion) ?? CAMERA_CUES.locked;
  const productReferences = (input.productReferenceImageNumbers ?? [])
    .filter(imageNumber => Number.isInteger(imageNumber) && imageNumber > 1)
    .map(imageNumber => `Image ${imageNumber}`);
  const productIdentityLock = input.productPreviewVideoSelected
    ? input.promptLanguage === "th"
      ? "ล็อกอัตลักษณ์สินค้า: Reference Video 1 คือวิดีโอ Preview สินค้าต้นฉบับและเป็นแหล่งหลักสำหรับรูปลักษณ์กับการเคลื่อนไหวของสินค้า คงรูปทรง สี วัสดุ ฉลาก โลโก้ และชิ้นส่วนให้ตรงกับวิดีโอนี้; ใช้ Image 1 เป็นภาพประกอบรองเพื่อคงองค์ประกอบและบริบทของช็อต"
      : "PRODUCT IDENTITY LOCK: Reference Video 1 is the selected original product preview and is the primary source for product appearance and motion. Preserve the product's silhouette, colors, materials, labels, logos, and components from that video; use Image 1 only as a secondary visual reference for the shot composition and context."
    : productReferences.length === 0
    ? ""
    : input.promptLanguage === "th"
      ? `ล็อกอัตลักษณ์สินค้า: ${productReferences.join(", ")} คือภาพอ้างอิงสินค้าจริง วิดีโอต้องแสดงสินค้าชิ้นเดียวกันให้ตรงกับภาพอ้างอิงและภาพเริ่มต้น รักษารูปทรง โครงสร้าง สัดส่วน สี วัสดุ ฉลาก โลโก้ จำนวนและตำแหน่งชิ้นส่วนตามภาพ ห้ามเติม ตัด บิดเบี้ยว ยืดหด รวมชิ้นส่วน หรือออกแบบใหม่ ขนาดต้องสมจริงเมื่อเทียบกับคน มือ และสภาพแวดล้อม; อนุญาตให้ขนาดที่เห็นเปลี่ยนตามมุมกล้องอย่างเป็นธรรมชาติ แต่ห้ามเปลี่ยนสเกลฉับพลันหรือ morph ผิดปกติ`
      : `PRODUCT IDENTITY LOCK: ${productReferences.join(", ")} are the exact product references. The video must show the same product and match these references and the approved start frame. Preserve its silhouette, geometry, proportions, colors, materials, labels, logos, component count, and component placement. Do not add, remove, warp, stretch, shrink, merge, or redesign any part. Keep its physical scale plausible relative to people, hands, and surroundings; perspective may change apparent size naturally, but never use sudden scale shifts or abnormal morphing.`;
  const prompt = [
    input.productPreviewVideoSelected
      ? input.promptLanguage === "th"
        ? `สร้างวิดีโอแนวตั้ง 9:16 ความยาว ${input.durationSeconds} วินาที โดยใช้ Reference Video 1 เป็น input หลักสำหรับการเคลื่อนไหวและรูปลักษณ์สินค้า และใช้ Image 1 เป็น input ภาพลำดับที่สองเพื่อประกอบองค์ประกอบและบริบทของช็อตเท่านั้น ให้ยึดวิดีโอเป็นหลักเมื่อภาพเคลื่อนไหวต่างกัน; Image 1 ไม่ใช่เฟรมแรกแบบบังคับ รักษาตัวตนและรูปลักษณ์ที่เห็นของบุคคล และใช้ช็อตต่อเนื่องโดยไม่มีการตัดภาพ`
        : `Create a ${input.durationSeconds}-second vertical 9:16 video with Reference Video 1 as input 1 and the primary source for product appearance and motion. Use Image 1 as input 2, a secondary supporting visual for shot composition and context only. Follow the video when motion differs; Image 1 is not a forced first frame. Preserve each person's identity and visible appearance. Use one continuous shot with no cuts.`
      : `Create a ${input.durationSeconds}-second vertical 9:16 video using the approved image (Image 1) as the exact first frame. Preserve each person's identity and visible appearance; honor changes only when the approved action explicitly requires them. Use one continuous shot with no cuts.`,
    input.documentaryInsert
      ? "Animate the approved illustrated cutaway with continuous motion and consistent outlines, lighting and palette. No subtitles or on-screen text. No new people, speech beyond the approved narration, labels, numbers, logos or simulated real test footage."
      : marketplaceVideoOpeningDirective(input.promptLanguage),
    productIdentityLock,
    [
      input.approvedShotAction
        ? `APPROVED SHOT ACTION (authoritative): ${input.approvedShotAction}`
        : "Keep movement subtle and natural.",
      camera ? `Camera: ${camera} Keep the subjects and relevant visible objects in frame.` : "",
      MARKETPLACE_OBJECT_CONTINUITY_LOCK,
    ].filter(Boolean).join("\n"),
    input.speakerSections,
  ].filter(Boolean).join("\n\n");
  if (prompt.length > MARKETPLACE_AUTO_REVIEW_VIDEO_PROMPT_MAX_CHARS) {
    throw new Error("MARKETPLACE_VIDEO_PROMPT_APPROVED_CONTENT_TOO_LONG");
  }
  return prompt;
}

export function buildMarketplaceVerticalDramaVideoPromptInput(input: {
  documentaryInsert?: boolean;
  shotId: number;
  shot: StagedStoryArcShot;
  cast: readonly StagedCastMember[];
  productName: string;
  productFacts: string[];
  productReferences?: ReadonlyArray<{
    imageNumber: number;
    label?: string;
  }>;
  detectedPeople: readonly VerticalDramaDetectedShotPerson[];
  speakerVisualBindings?: Record<string, string>;
  characterPortraits: ReadonlyArray<{
    imageNumber: number;
    characterName: string;
    role?: string;
    descriptor?: string;
  }>;
  instruction?: string | null;
}): string {
  if (!clean(input.productName, 200)) {
    throw new Error("MARKETPLACE_VIDEO_PROMPT_PRODUCT_NAME_REQUIRED");
  }
  const safeDialogueText = removeStagedMinorDialogueLines(
    input.shot.dialogue,
    input.cast
  );
  const dialogueResolution = resolveMarketplaceVideoPromptDialogue({
    documentaryInsert: input.documentaryInsert,
    dialogue: safeDialogueText,
    shot: input.shot,
    cast: input.cast,
  });
  const dialogue = dialogueResolution.dialogue;
  const productName = clean(input.productName, 200);
  const approvedShotAction = marketplaceApprovedShotAction(input.shot);
  const approvedProductFacts = input.productFacts
    .map(fact => clean(fact, 240))
    .filter(Boolean);
  const approvedProductContext = approvedShotAction
    .normalize("NFKC")
    .toLocaleLowerCase()
    .includes(productName.normalize("NFKC").toLocaleLowerCase())
    ? [
        `Product: ${productName}`,
        approvedProductFacts.length
          ? `Verified product facts:\n${approvedProductFacts.map(fact => `- ${fact}`).join("\n")}`
          : null,
      ]
        .filter((section): section is string => Boolean(section))
        .join("\n")
    : null;
  const castByName = new Map(
    input.cast.map(member => [
      member.name.normalize("NFKC").trim().toLowerCase(),
      member,
    ])
  );
  const portraitsByName = new Map(
    input.characterPortraits.map(member => [
      member.characterName.normalize("NFKC").trim().toLowerCase(),
      member,
    ])
  );
  const unknownSpeaker = dialogue.find(
    line =>
      !castByName.has(line.speaker.normalize("NFKC").trim().toLowerCase()) &&
      !(
        dialogueResolution.offCameraVoiceover &&
        line.speaker === UNATTRIBUTED_VOICEOVER_SPEAKER
      )
  );
  if (unknownSpeaker) {
    throw new Error(
      `MARKETPLACE_VIDEO_PROMPT_SPEAKER_NOT_IN_CAST:${unknownSpeaker.speaker}`
    );
  }
  const missingPortrait = dialogue.find(line => {
    const key = line.speaker.normalize("NFKC").trim().toLowerCase();
    if (
      dialogueResolution.offCameraVoiceover &&
      line.speaker === UNATTRIBUTED_VOICEOVER_SPEAKER
    ) return false;
    return !input.documentaryInsert && castByName.has(key) && !portraitsByName.has(key);
  });
  if (missingPortrait) {
    throw new Error(
      `MARKETPLACE_VIDEO_PROMPT_SPEAKER_PORTRAIT_MISSING:${missingPortrait.speaker}`
    );
  }

  const portraitManifest = input.characterPortraits.length
    ? input.characterPortraits
        .map(
          person =>
            `- Image ${person.imageNumber} = ${person.characterName}${person.role ? ` (${person.role})` : ""}${person.descriptor ? `; reference description: ${clean(person.descriptor, 240)}` : ""}`
        )
        .join("\n")
    : "(No character portrait references are attached.)";
  const productReferenceManifest = (input.productReferences ?? []).length
    ? (input.productReferences ?? [])
        .map((reference, index) =>
          `- Image ${reference.imageNumber} = ${index === 0 ? "primary exact product reference" : "additional reference for the same product"}${reference.label ? ` (${clean(reference.label, 120)})` : ""}`
        )
        .join("\n")
    : "(No separate product reference image is attached.)";
  const approvedDialogue = dialogue.length
    ? dialogue
        .map((line, index) => `${index + 1}. ${line.speaker}: "${line.line}"`)
        .join("\n")
    : "(No spoken dialogue is approved for this shot.)";
  const uniqueSpeakers = Array.from(new Set(dialogue.map(line => line.speaker)));
  const voiceDirection = renderMarketplaceVoiceDirection(
    uniqueSpeakers.map(speaker => ({
      speaker,
      voiceProfile: castByName.get(speaker.normalize("NFKC").trim().toLowerCase())?.voiceProfile ?? "",
    }))
  );
  const savedSpeakerMap = input.speakerVisualBindings
    ? uniqueSpeakers.map(speaker => {
        const personId = input.speakerVisualBindings?.[speaker];
        const person = input.detectedPeople.find(
          candidate => candidate.id === personId
        );
        return personId && person
          ? { speaker, personId, person }
          : null;
      })
    : [];
  const verifiedSpeakerMap = savedSpeakerMap.filter(
    (binding): binding is NonNullable<typeof binding> => binding !== null
  );
  const hasCompleteSavedSpeakerMap = Boolean(
    input.speakerVisualBindings &&
      uniqueSpeakers.length > 0 &&
      Object.keys(input.speakerVisualBindings).length === uniqueSpeakers.length &&
      verifiedSpeakerMap.length === uniqueSpeakers.length &&
      new Set(verifiedSpeakerMap.map(binding => binding.personId)).size ===
        uniqueSpeakers.length
  );
  if (
    input.speakerVisualBindings &&
    !hasCompleteSavedSpeakerMap &&
    !dialogueResolution.offCameraVoiceover
  ) {
    throw new Error("MARKETPLACE_VIDEO_PROMPT_SAVED_SPEAKER_BINDINGS_INVALID");
  }
  const speakerMatchingInstruction = dialogueResolution.offCameraVoiceover
    ? [
        "OFF-CAMERA VOICEOVER (mandatory): The dialogue has no approved visible speaker attribution.",
        "Do not assign this narration to a visible person or match it to a character portrait.",
        "Keep all visible people silent; do not add lip-sync or mouth movement.",
      ].join("\n")
    : hasCompleteSavedSpeakerMap
    ? [
        "SAVED SPEAKER-TO-PERSON MATCH (authoritative and already reviewed):",
        ...verifiedSpeakerMap.map(
          binding =>
            `- ${binding.speaker} = ${binding.personId} — ${clean(binding.person.appearance, 180)}`
        ),
        "Do not run visual matching again, change these assignments, or infer identity from cast/dialogue order. In JSON frame_analysis.people, echo the exact saved speaker label and detected_person_id. The application will use this saved mapping as the source of truth.",
      ].join("\n")
    : "SHOT-LOCAL SPEAKER MAP (mandatory): Before writing the prompt, compare each attached portrait with the detected people in Image 1. In JSON frame_analysis.people, include every dialogue speaker using the exact speaker label from Approved dialogue as name and detected_person_id copied from the matching person-N entry above. Include an observed position only as structured matching evidence; the final video prompt identifies people by person ID and appearance only. Do not add honorifics, translate, abbreviate, or otherwise rewrite names. Do not infer identity from cast order, dialogue order, or left-to-right order. If a visual match is ambiguous, omit that speaker rather than guessing; the application will request a safe correction.";
  return [
    `Create one video motion prompt for Marketplace Auto Review shot ${input.shotId}. This action creates prompt text only; do not render or generate a video.`,
    "Use Image 1 as the exact approved start frame and the source of truth for the people, product, blocking, and scene.",
    input.productReferences?.length
      ? `PRODUCT VISUAL REFERENCES (attached after Image 1):\n${productReferenceManifest}\nThe video must show the same product and match these references and Image 1. Preserve exact silhouette, geometry, proportions, colors, materials, printed labels, logos, and parts. Do not add or remove components, reshape, resize, warp, merge, or redesign the product. Keep its physical scale plausible relative to people and the scene; apparent size may change only naturally with camera perspective, never through sudden scale changes or abnormal morphing.`
      : null,
    `Format: vertical 9:16, ${input.shot.durationSeconds} seconds.`,
    `Choose one camera preset for the prompt field: ${Object.keys(CAMERA_CUES).join(", ")}. Use locked when the requested motion does not fit a preset or the frame cannot support it.`,
    approvedProductContext,
    `Shot title: ${clean(input.shot.title, 200)}`,
    "ACTION AUTHORITY (mandatory): The APPROVED SHOT ACTION below is the only source for actor, hand, product, and prop actions. Do not add, restate, paraphrase, reorder, or contradict any physical action. Other shot notes and user instructions are secondary and must be ignored wherever they conflict with this action.",
    `APPROVED SHOT ACTION (authoritative): ${approvedShotAction}`,
    (input.shot.cameraDirection || input.shot.movementDirection)
      ? `Secondary movement notes for camera preset selection: ${clean(input.shot.cameraDirection || input.shot.movementDirection, 240)}`
      : null,
    `CHARACTER IDENTITY MAP (portraits attached after Image 1):\n${portraitManifest}`,
    `People detected from Image 1 by ${MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL}:\n${formatDetectedPeople(input.detectedPeople)}`,
    `Approved dialogue for speaker matching only; the application adds the exact dialogue later:\n${approvedDialogue}`,
    ...(voiceDirection.length
      ? [
          `${voiceDirection.join("\n")}\nThe final prompt must keep these descriptive directions attached to their speakers; do not select or imitate a specific catalog voice.`,
        ]
      : []),
    speakerMatchingInstruction,
    "This shot uses one continuous take. Choose a camera move that keeps the essential subjects and objects visible. If the approved action includes a camera instruction, use locked so the application can preserve that instruction directly. Do not invent product claims, graphics, or new label text.",
    clean(input.instruction, 1200)
      ? `Secondary user instruction; honor camera or pacing requests only when consistent with the authoritative action:\n${clean(input.instruction, 1200)}`
      : null,
    dialogueResolution.offCameraVoiceover
      ? "Return the required skill JSON. Keep the approved dialogue as off-camera voiceover; do not lip-sync any visible person. The application adds the exact voiceover and approved shot action later."
      : "Return the required skill JSON. In prompt, repeat only the selected camera preset key. The application composes the final prompt using the verified speaker mapping and approved action and dialogue.",
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n\n");
}

export async function generateMarketplaceAutoReviewVideoPrompt(
  input: GenerateMarketplaceAutoReviewVideoPromptInput
): Promise<{
  prompt: string;
  detectedPeople: VerticalDramaDetectedShotPerson[];
  speakerVisualBindings?: Record<string, string>;
  model: string;
  provider: string;
  estimatedCredits: number;
  skillRuns: MarketplaceVideoPromptSkillRun[];
}> {
  if (!input.approvedImageUrl.trim()) {
    throw new Error("MARKETPLACE_VIDEO_PROMPT_APPROVED_IMAGE_REQUIRED");
  }
  if (!clean(input.productName, 200)) {
    throw new Error("MARKETPLACE_VIDEO_PROMPT_PRODUCT_NAME_REQUIRED");
  }
  const approvedFrame = absoluteUrl(input.approvedImageUrl, input.publicUrl);
  if (!approvedFrame) {
    throw new Error("MARKETPLACE_VIDEO_PROMPT_APPROVED_IMAGE_URL_INVALID");
  }
  const safeShotDialogue = removeStagedMinorDialogueLines(
    input.shot.dialogue,
    input.cast
  );
  const dialogueResolution = resolveMarketplaceVideoPromptDialogue({
    documentaryInsert: input.documentaryInsert,
    dialogue: safeShotDialogue,
    shot: input.shot,
    cast: input.cast,
  });
  const dialogue = dialogueResolution.dialogue;
  if (dialogue.reduce((size, turn) => size + turn.speaker.length + turn.line.length, 0) >=
    MARKETPLACE_AUTO_REVIEW_VIDEO_PROMPT_MAX_CHARS) {
    throw new Error("MARKETPLACE_VIDEO_PROMPT_APPROVED_CONTENT_TOO_LONG");
  }
  const safeSpeakerNames = new Set(
    dialogue.map(turn => turn.speaker.normalize("NFKC").trim().toLowerCase())
  );
  const safeBindingEntries = Object.entries(input.speakerVisualBindings ?? {}).filter(
    ([speaker]) =>
      safeSpeakerNames.has(speaker.normalize("NFKC").trim().toLowerCase())
  );
  const safeSpeakerVisualBindings = safeBindingEntries.length
    ? Object.fromEntries(safeBindingEntries)
    : undefined;
  const safeShot: StagedStoryArcShot = {
    ...input.shot,
    dialogue: safeShotDialogue,
    ...(input.shot.dialogueTurns
      ? {
          dialogueTurns: input.shot.dialogueTurns.filter(turn => {
            const member = input.cast.find(
              candidate => candidate.castId === turn.castId
            );
            return !member || !isStagedCastMemberMinor(member);
          }),
        }
      : {}),
  };
  if (safeShotDialogue !== input.shot.dialogue) {
    console.warn("[MarketplaceVideoPrompt] removed dialogue assigned to minor", {
      shotId: input.shotId,
      removedLines:
        input.shot.dialogue.split(/\r?\n/).filter(line => line.trim()).length -
        dialogue.length,
    });
  }
  const castNames = new Set(
    input.cast.map(member => member.name.normalize("NFKC").trim().toLowerCase())
  );
  const portraitNames = new Set(
    input.referenceManifest
      .filter(
        entry => entry.role === "character" && entry.characterName?.trim()
      )
      .map(entry => entry.characterName!.normalize("NFKC").trim().toLowerCase())
  );
  for (const line of dialogue) {
    const speaker = line.speaker.normalize("NFKC").trim().toLowerCase();
    if (
      dialogueResolution.offCameraVoiceover &&
      line.speaker === UNATTRIBUTED_VOICEOVER_SPEAKER
    ) continue;
    if (!castNames.has(speaker)) {
      throw new Error(
        `MARKETPLACE_VIDEO_PROMPT_SPEAKER_NOT_IN_CAST:${line.speaker}`
      );
    }
    if (!input.documentaryInsert && !portraitNames.has(speaker)) {
      throw new Error(
        `MARKETPLACE_VIDEO_PROMPT_SPEAKER_PORTRAIT_MISSING:${line.speaker}`
      );
    }
  }
  const productReferences = input.shot.productInShot === false
    ? []
    : input.referenceManifest
        .filter(entry => entry.role === "product" || entry.role === "product_angle")
        .slice(0, 1)
        .flatMap((entry, index) => {
          const url = absoluteUrl(entry.url, input.publicUrl);
          return url
            ? [{ imageNumber: index + 2, label: entry.angleLabel, url }]
            : [];
        });
  const characterPortraits = input.referenceManifest
    .filter(entry => entry.role === "character" && entry.characterName?.trim())
    .map((entry, index) => {
      const url = absoluteUrl(entry.url, input.publicUrl);
      if (!url) {
        throw new Error(
          `MARKETPLACE_VIDEO_PROMPT_CHARACTER_REFERENCE_URL_INVALID:${entry.characterName}`
        );
      }
      return {
        entry,
        url,
        imageNumber: productReferences.length + index + 2,
      };
    });
  const videoPromptModel = await resolveDirectVisionModel(
    MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL,
    input.promptModel
  );
  await assertCreditPreflight({
    userId: input.userId,
    tenantId: input.tenantId,
    skillSlug: MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL,
  });
  let detectedPeople = input.documentaryInsert ? [] : input.detectedPeople;
  let detectionSkillRun = input.detectedPeopleSkillRun;
  let detectionCredits = 0;
  if (!detectedPeople) {
    const detectionModel = await resolveDirectVisionModel(
      MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
      input.promptModel
    );
    await assertCreditPreflight({
      userId: input.userId,
      tenantId: input.tenantId,
      skillSlug: MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
    });
    await input.onProgress?.({
      progress: 15,
      stage: MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
      message: `กำลังตรวจจับบุคคลจากภาพที่อนุมัติ · ${MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL} · Shot ${input.shotId}`,
    });
    const detection = await detectMarketplaceAutoReviewShotPeople({
      userId: input.userId,
      tenantId: input.tenantId,
      publicUrl: input.publicUrl,
      runId: input.runId,
      shotId: input.shotId,
      approvedImageUrl: approvedFrame,
      promptModel: input.promptModel,
      requestIdempotencyKey: input.requestIdempotencyKey,
    });
    detectedPeople = detection.detectedPeople;
    detectionSkillRun = detection.skillRun;
    detectionCredits = detection.estimatedCredits;
  }
  if (
    dialogue.length > 0 &&
    detectedPeople.length === 0 &&
    !input.allowUnresolvedSpeakerVisualMapping &&
    !dialogueResolution.offCameraVoiceover
  ) {
    throw new Error(
      `MARKETPLACE_VIDEO_PROMPT_NO_PEOPLE_DETECTED:shot-${input.shotId}`
    );
  }

  await input.onProgress?.({
    progress: 50,
    stage: MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL,
    message: `${input.detectedPeople ? "ใช้ผลตรวจจับและการจับคู่ที่บันทึกไว้แล้ว" : "ตรวจจับบุคคลแล้ว"} ${detectedPeople.length} คน · กำลังสร้าง Prompt วิดีโอ · ${MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL} · Shot ${input.shotId}`,
  });
  const imageInputs: VisionAwareImageInput[] = [
    {
      url: approvedFrame,
      label:
        "Image 1 — exact approved start frame. This image defines actual shot composition and visible people.",
    },
    ...productReferences.map(item => ({
      url: item.url,
      label: `Image ${item.imageNumber} — exact product reference. Preserve this product's visible design and identity.`,
    })),
    ...characterPortraits.map(item => ({
      url: item.url,
      label: `Image ${item.imageNumber} — character portrait for ${item.entry.characterName}${item.entry.characterRole ? ` (${item.entry.characterRole})` : ""}. Use only to match identity to a person visible in Image 1.`,
    })),
  ];
  const promptInput = buildMarketplaceVerticalDramaVideoPromptInput({
    documentaryInsert: input.documentaryInsert,
    shotId: input.shotId,
    shot: safeShot,
    cast: input.cast,
    productName: input.productName,
    productFacts: input.productFacts,
    productReferences: productReferences.map(({ imageNumber, label }) => ({
      imageNumber,
      label,
    })),
    detectedPeople,
    speakerVisualBindings: safeSpeakerVisualBindings,
    characterPortraits: characterPortraits.map((item, index) => ({
      imageNumber: item.imageNumber,
      characterName: item.entry.characterName!,
      role: item.entry.characterRole,
      descriptor: input.cast.find(
        cast => cast.name === item.entry.characterName
      )?.descriptor,
    })),
    instruction: input.instruction,
  });

  const promptUsage = { current: null as Usage | null };
  let generated: Awaited<
    ReturnType<typeof generateVerticalDramaShotVideoPromptDirect>
  >;
  try {
    generated = await generateVerticalDramaShotVideoPromptDirect({
      model: videoPromptModel.modelId,
      userId: input.userId,
      tenantId: input.tenantId,
      publicUrl: input.publicUrl,
      userPromptText: promptInput,
      images: imageInputs,
      cameraPresetKeys: Object.keys(CAMERA_CUES),
      onUsage: collectUsageObserver(promptUsage),
    });
  } catch (error) {
    if (promptUsage.current) {
      await chargeActualUsage({
        userId: input.userId,
        tenantId: input.tenantId,
        runId: input.runId,
        shotId: input.shotId,
        skillSlug: MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL,
        modelId: videoPromptModel.modelId,
        requestIdempotencyKey: input.requestIdempotencyKey,
        usage: promptUsage.current,
      });
    }
    throw error;
  }
  let promptCredits = await chargeActualUsage({
    userId: input.userId,
    tenantId: input.tenantId,
    runId: input.runId,
    shotId: input.shotId,
    skillSlug: MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL,
    modelId: videoPromptModel.modelId,
    providerName: generated.providerName,
    requestIdempotencyKey: input.requestIdempotencyKey,
    usage: promptUsage.current,
  });

  const approvedTurns = dialogue.map(turn => ({
    ...turn,
    line: normalizeMarketplaceAutoReviewSpokenLine(turn.line),
  }));
  const approvedDialogueForPrompt = dialogueResolution.offCameraVoiceover
    ? approvedTurns.map(turn => turn.line).join("\n")
    : approvedTurns.map(turn => `${turn.speaker}: ${turn.line}`).join("\n");
  const dialogueTurnsForPrompt = input.documentaryInsert ? undefined : safeShot.dialogueTurns?.map(turn => ({
    ...turn,
    line: normalizeMarketplaceAutoReviewSpokenLine(turn.line),
  }));
  const buildSpeakerSections = (data: typeof generated.data) => {
    if (dialogueResolution.offCameraVoiceover) {
      return {
        sections: [
          buildOffCameraVoiceoverSections(approvedTurns),
          minorSpeechSafetyLock(input.cast, true),
        ].filter(Boolean).join("\n\n"),
      };
    }
    const deferredSpeakerSections = () =>
      ({
        sections: [
          buildUnresolvedSpeakerSections(approvedTurns, input.cast),
          minorSpeechSafetyLock(input.cast),
        ].filter(Boolean).join("\n\n"),
      });
    const positionSource = data.frame_analysis?.position_source
      ?.trim()
      .toLowerCase();
    if (
      !input.speakerVisualBindings &&
      approvedTurns.length &&
      positionSource &&
      positionSource !== "image"
    ) {
      if (input.allowUnresolvedSpeakerVisualMapping) {
        return deferredSpeakerSections();
      }
      throw new Error(
        `MARKETPLACE_VIDEO_PROMPT_FRAME_ANALYSIS_REQUIRED:shot-${input.shotId}`
      );
    }
    try {
      const authoritative = buildAuthoritativeSpeakerSections({
        shotId: input.shotId,
        dialogue: approvedTurns,
        detectedPeople,
        frameAnalysisPeople: (data.frame_analysis?.people ??
          []) as MarketplaceSpeakerVisualEntry[],
        speakerVisualBindings: safeSpeakerVisualBindings,
        cast: input.cast,
      });
      const minorLock = minorSpeechSafetyLock(input.cast);
      return {
        sections: [authoritative.sections, minorLock].filter(Boolean).join("\n\n"),
        speakerVisualBindings: authoritative.speakerVisualBindings,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const unresolvedMatch =
        message.startsWith("MARKETPLACE_VIDEO_PROMPT_SPEAKER_VISUAL_MATCH_MISSING") ||
        message.startsWith("MARKETPLACE_VIDEO_PROMPT_FRAME_ANALYSIS_REQUIRED");
      if (input.allowUnresolvedSpeakerVisualMapping && unresolvedMatch) {
        return deferredSpeakerSections();
      }
      throw error;
    }
  };
  let speakerSections: ReturnType<typeof buildSpeakerSections>;
  try {
    speakerSections = buildSpeakerSections(generated.data);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const repairable =
      message.startsWith("MARKETPLACE_VIDEO_PROMPT_SPEAKER_VISUAL_MATCH_MISSING") ||
      message.startsWith("MARKETPLACE_VIDEO_PROMPT_FRAME_ANALYSIS_REQUIRED");
    if (!repairable || approvedTurns.length === 0) throw error;

    await assertCreditPreflight({
      userId: input.userId,
      tenantId: input.tenantId,
      skillSlug: MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL,
    });
    await input.onProgress?.({
      progress: 65,
      stage: MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL,
      message: `กำลังแก้การจับคู่ผู้พูดกับบุคคลในภาพ · Shot ${input.shotId}`,
    });
    const repairUsage = { current: null as Usage | null };
    const repairInstruction = [
      "SPEAKER MAP CORRECTION REQUIRED: Your previous frame_analysis could not be safely matched to the approved dialogue.",
      "Return the same JSON contract and camera preset, but correct frame_analysis.people.",
      "For every approved dialogue speaker that is visibly matched to a portrait, use the exact approved speaker label as name, the visually verified position, and the exact detected_person_id from the detected-person map.",
      "Do not guess, use cast/order assumptions, rename speakers, or omit a speaker that can be visually matched. If a speaker cannot be confidently identified from the supplied images, omit that person and do not invent a binding.",
      `Approved speaker labels: ${approvedTurns.map(turn => turn.speaker).join(" | ")}`,
      `Detected people: ${formatDetectedPeople(detectedPeople)}`,
    ].join("\n");
    let repaired: Awaited<
      ReturnType<typeof generateVerticalDramaShotVideoPromptDirect>
    >;
    try {
      repaired = await generateVerticalDramaShotVideoPromptDirect({
        model: videoPromptModel.modelId,
        userId: input.userId,
        tenantId: input.tenantId,
        publicUrl: input.publicUrl,
        userPromptText: `${promptInput}\n\n${repairInstruction}`,
        images: imageInputs,
        cameraPresetKeys: Object.keys(CAMERA_CUES),
        onUsage: collectUsageObserver(repairUsage),
      });
    } catch (repairError) {
      if (repairUsage.current) {
        promptCredits += await chargeActualUsage({
          userId: input.userId,
          tenantId: input.tenantId,
          runId: input.runId,
          shotId: input.shotId,
          skillSlug: MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL,
          modelId: videoPromptModel.modelId,
          requestIdempotencyKey: `${input.requestIdempotencyKey}:speaker-map-repair`,
          usage: repairUsage.current,
        });
      }
      throw repairError;
    }
    promptCredits += await chargeActualUsage({
      userId: input.userId,
      tenantId: input.tenantId,
      runId: input.runId,
      shotId: input.shotId,
      skillSlug: MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL,
      modelId: videoPromptModel.modelId,
      providerName: repaired.providerName,
      requestIdempotencyKey: `${input.requestIdempotencyKey}:speaker-map-repair`,
      usage: repairUsage.current,
    });
    generated = repaired;
    try {
      speakerSections = buildSpeakerSections(generated.data);
    } catch (repairError) {
      const repairMessage =
        repairError instanceof Error ? repairError.message : String(repairError);
      const unresolvedSpeakerMatch =
        repairMessage.startsWith("MARKETPLACE_VIDEO_PROMPT_SPEAKER_VISUAL_MATCH_MISSING") ||
        repairMessage.startsWith("MARKETPLACE_VIDEO_PROMPT_FRAME_ANALYSIS_REQUIRED");
      if (!input.allowUnresolvedSpeakerVisualMapping || !unresolvedSpeakerMatch) {
        throw repairError;
      }
      speakerSections = {
        sections: [
          buildUnresolvedSpeakerSections(approvedTurns, input.cast),
          minorSpeechSafetyLock(input.cast),
        ].filter(Boolean).join("\n\n"),
      };
    }
  }
  const skillPrompt = generated.data.prompt.trim();
  if (/^(?:i\s+)?(?:cannot|can['’]t|am unable|am sorry|apolog)/i.test(skillPrompt)) {
    throw new Error("MARKETPLACE_VIDEO_PROMPT_MOTION_INCOMPLETE");
  }
  const cameraMotion = generated.data.motion_profile?.camera_motion;
  const prompt = composeMarketplaceAutoReviewVideoPrompt({
    documentaryInsert: input.documentaryInsert,
    productPreviewVideoSelected: Boolean(input.productPreviewVideoSelected),
    cameraMotion: cameraCue(skillPrompt) ? skillPrompt : cameraMotion,
    durationSeconds: safeShot.durationSeconds,
    promptLanguage: input.promptLanguage ?? "en",
    productReferenceImageNumbers: productReferences.map(item => item.imageNumber),
    speakerSections: speakerSections.sections,
    approvedShotAction: marketplaceApprovedShotAction(safeShot),
  });
  if (
    !isMarketplaceAutoReviewVideoPromptComplete({
      value: prompt,
      approvedDialogue: approvedDialogueForPrompt,
      detectedPersonIds: detectedPeople.map(person => person.id),
      derivedDialogueTurns: dialogueTurnsForPrompt,
      cast: input.cast,
      allowUnresolvedSpeakerVisualMapping:
        dialogueResolution.offCameraVoiceover ||
        (input.allowUnresolvedSpeakerVisualMapping === true &&
          speakerSections.sections.includes(
            "SPEAKER VISUAL MAP FOR THIS SHOT: PENDING USER REVIEW"
          )),
    })
  ) {
    const detectedPersonIds = detectedPeople.map(person => person.id);
    const approvedTurnKeys = new Set(
      approvedTurns.map(turn =>
        `${turn.speaker.normalize("NFKC").trim().toLocaleLowerCase()}\n${turn.line}`
      )
    );
    const containsStaleDialogue = (dialogueTurnsForPrompt ?? []).some(turn => {
      const key = `${turn.speakerName.normalize("NFKC").trim().toLocaleLowerCase()}\n${turn.line}`;
      return (
        !approvedTurnKeys.has(key) &&
        turn.line.trim().length >= 4 &&
        prompt.includes(turn.line.trim())
      );
    });
    const failedCheck = !isMarketplaceAutoReviewVideoPromptComplete({
      value: prompt,
      approvedDialogue: "",
    })
      ? "format_or_length"
      : containsStaleDialogue
        ? "stale_dialogue"
        : !isMarketplaceAutoReviewVideoPromptComplete({
              value: prompt,
              approvedDialogue: approvedDialogueForPrompt,
            })
          ? "dialogue"
          : !isMarketplaceAutoReviewVideoPromptComplete({
                value: prompt,
                approvedDialogue: approvedDialogueForPrompt,
                detectedPersonIds,
                derivedDialogueTurns: dialogueTurnsForPrompt,
              })
            ? "detected_people"
            : !isMarketplaceAutoReviewVideoPromptComplete({
                  value: prompt,
                  approvedDialogue: approvedDialogueForPrompt,
                  detectedPersonIds,
                  derivedDialogueTurns: dialogueTurnsForPrompt,
                  cast: input.cast,
                })
              ? "speaker_map"
              : "detected_people";
    console.warn("[MarketplaceVideoPrompt] validation failed", {
      shotId: input.shotId,
      failedCheck,
      promptLength: prompt.length,
      maxLength: MARKETPLACE_AUTO_REVIEW_VIDEO_PROMPT_MAX_CHARS,
    });
    throw new Error(
      `MARKETPLACE_VIDEO_PROMPT_SKILL_OUTPUT_INCOMPLETE:shot-${input.shotId}`
    );
  }
  return {
    prompt,
    detectedPeople,
    ...(speakerSections.speakerVisualBindings
      ? { speakerVisualBindings: speakerSections.speakerVisualBindings }
      : {}),
    model: videoPromptModel.modelId,
    provider: generated.providerName,
    estimatedCredits: detectionCredits + promptCredits,
    skillRuns: [
      ...(input.documentaryInsert ? [] : [{
        skill: MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
        ...(detectionSkillRun ?? {
          skill: MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
          model: "previously-reviewed-detection",
          provider: "saved-result",
          estimatedCredits: 0,
        }),
      }]),
      {
        skill: MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL,
        model: videoPromptModel.modelId,
        provider: generated.providerName,
        estimatedCredits: promptCredits,
      },
    ],
  };
}
