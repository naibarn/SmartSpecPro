/**
 * Vertical Drama Series — durable character-stock service (spec feature 131, section-05, §7.1/§7.3).
 *
 * Owns the durable per-series character reference stock: the asset manifest,
 * the approval / QC lifecycle, and the state machine that drives it. Every
 * asset link points at a canonical `media_assets` row (never a provider URL)
 * and is scoped to `(tenantId, userId, seriesId)` so a user can never attach,
 * read, or approve another tenant's or user's asset.
 *
 * Cross-tenant / deleted media assets are rejected at attach time — the linked
 * `media_assets` row must exist under the same tenant + user and must not be in
 * a `deleted` / `failed` state.
 *
 * Pure helpers (manifest projection, staleness fan-out) live at module scope so
 * they are unit-testable without a database; the DB-backed persistence lives on
 * `VerticalDramaCharacterStockService`.
 */

import crypto from "crypto";
import { and, desc, eq, getTableColumns, inArray, ne, sql } from "drizzle-orm";
import { db } from "../db";
import {
  verticalDramaCharacterAssets,
  verticalDramaCharacters,
  mediaAssets,
  type VerticalDramaCharacterAssetRow,
} from "../../drizzle/schema";
import {
  canTransitionCharacterAssetState,
  transitionCharacterAssetState,
  stagesInvalidatedByCharacterRefChange,
  type VerticalDramaCharacterAsset,
  type VerticalDramaCharacterAssetManifest,
  type VerticalDramaCharacterAssetState,
  type VerticalDramaCharacterAssetSource,
  type VerticalDramaPortraitCandidateProjection,
  type VerticalDramaPortraitCandidateStatus,
  type VerticalDramaCharacterRefStaleTarget,
} from "@shared/verticalDramaSeries";
import type { VerticalDramaPipelineStage } from "@shared/verticalDramaSeries";
import {
  verticalDramaApprovedCharacterVisualBibleSchema,
  type VerticalDramaApprovedCharacterVisualBible,
} from "@shared/verticalDramaSeries/characterProfile";
import { isCharacterLockPolicyFailureMessage } from "@shared/verticalDramaSeries/characterLock";
import {
  VERTICAL_DRAMA_CHARACTER_ANGLE_ROLES,
  type VerticalDramaCharacterAngleRole,
} from "@shared/verticalDramaSeries/characterAssets";
import type { CharacterCastingAgeProfile } from "@shared/verticalDramaSeries/characterCastingAge";

/* -------------------------------------------------------------------------- */
/* Ownership / param types                                                    */
/* -------------------------------------------------------------------------- */

export interface VerticalDramaCharacterStockOwner {
  tenantId: string;
  userId: number;
  seriesId: number;
}

/** Media-asset states that must never be attachable as a durable reference. */
export const VERTICAL_DRAMA_UNATTACHABLE_MEDIA_ASSET_STATUSES: readonly string[] =
  ["deleted", "failed", "purged"] as const;

export type AttachMediaAssetRejectionReason =
  | "media_asset_not_found"
  | "media_asset_cross_tenant"
  | "media_asset_cross_user"
  | "media_asset_deleted";

export class VerticalDramaCharacterStockError extends Error {
  constructor(
    public readonly reason:
      | AttachMediaAssetRejectionReason
      | "illegal_state_transition"
      | "asset_not_found"
      | "asset_wrong_role"
      | "candidate_batch_not_found"
      | "candidate_batch_expired"
      | "candidate_batch_claimed"
      | "candidate_not_ready"
      | "manual_primary_exists"
      | "candidate_integrity_error",
    message: string
  ) {
    super(message);
    this.name = "VerticalDramaCharacterStockError";
  }
}

export interface LinkCharacterAssetParams extends VerticalDramaCharacterStockOwner {
  characterId?: number | null;
  /** Canonical media_assets id to attach. Must be owned + not deleted. */
  mediaAssetId?: number | null;
  assetType: "character_reference" | "product_reference" | string;
  role?: string | null;
  source: VerticalDramaCharacterAssetSource;
  containsHumanFace?: boolean | null;
  checksumSha256?: string | null;
  metadata?: Record<string, unknown> | null;
  /** Keep a generated asset in the review queue instead of auto-approving it. */
  approvalRequired?: boolean;
}

export interface TransitionCharacterAssetParams extends VerticalDramaCharacterStockOwner {
  assetLinkId: number;
  to: VerticalDramaCharacterAssetState;
  rejectionReason?: string | null;
}

export interface PortraitCandidateDraftInput {
  candidateId: string;
  portraitPrompt: string;
  negativePrompt?: string;
  visualIdentitySummary: string;
  visualBibleSnapshot?: VerticalDramaApprovedCharacterVisualBible;
}

export interface CreatePortraitCandidateDraftBatchParams extends VerticalDramaCharacterStockOwner {
  characterId: number;
  characterKey: string;
  sharedVisualLanguage: string;
  promptModel: string;
  referenceGuided?: boolean;
  referenceAssetLinkIds?: number[];
  castingAgeProfile?: CharacterCastingAgeProfile;
  candidates: PortraitCandidateDraftInput[];
}

export interface ReplacePortraitCandidateDraftParams extends VerticalDramaCharacterStockOwner {
  characterId: number;
  assetLinkId: number;
  characterKey: string;
  sharedVisualLanguage: string;
  promptModel: string;
  referenceGuided?: boolean;
  referenceAssetLinkIds?: number[];
  castingAgeProfile?: CharacterCastingAgeProfile;
  candidate: PortraitCandidateDraftInput;
}

export interface ClaimedPortraitCandidate {
  assetLinkId: number;
  batchId: string;
  candidateId: string;
  index: number;
  count: number;
  portraitPrompt: string;
  negativePrompt?: string;
  promptContractVersion?: string;
  promptProfile?: "rich" | "compact" | "legacy";
  castingPreferencesFingerprint?: string;
  semanticRetryCount?: number;
  referenceGuided?: boolean;
  referenceAssetLinkIds?: number[];
  castingAgeProfile?: CharacterCastingAgeProfile;
}

type PortraitCandidatePrivateMetadata =
  VerticalDramaPortraitCandidateProjection & {
    characterKey: string;
    portraitPrompt: string;
    negativePrompt?: string;
    visualIdentitySummary: string;
    visualBibleSnapshot?: VerticalDramaApprovedCharacterVisualBible;
    sharedVisualLanguage: string;
    promptModel: string;
    referenceGuided?: boolean;
    referenceAssetLinkIds?: number[];
    expiresAt: string;
    claimedAt?: string;
    imageModel?: string;
    submissionError?: string;
  };

/**
 * Owner-scoped browser projection for an unsubmitted portrait prompt batch.
 * This intentionally lives outside the general asset manifest: the manifest
 * keeps prompts and DNA private, while the character editor can recover the
 * exact expiring prompt after a refresh and still require an explicit render
 * click.
 */
export interface PortraitCandidateDraftBatchProjection {
  batchId: string;
  characterId: string;
  sharedVisualLanguage: string;
  model: string;
  referenceGuided?: boolean;
  castingAgeProfile?: CharacterCastingAgeProfile;
  createdAt: string;
  candidates: Array<{
    assetLinkId: string;
    candidateId: string;
    index: number;
    portraitPrompt: string;
    negativePrompt?: string;
    visualIdentitySummary: string;
    status: "previewed";
  }>;
}

/* -------------------------------------------------------------------------- */
/* Pure row <-> contract mapping                                              */
/* -------------------------------------------------------------------------- */

/** Derive the coarse lifecycle state from the durable row's flags. */
export function deriveCharacterAssetState(
  row: Pick<
    VerticalDramaCharacterAssetRow,
    "approved" | "qcStatus" | "metadata"
  >
): VerticalDramaCharacterAssetState {
  const meta = (row.metadata as { state?: string } | null) ?? null;
  if (meta?.state && isCharacterAssetState(meta.state)) return meta.state;
  if (row.approved) return "approved";
  if (row.qcStatus === "failed" || row.qcStatus === "needs_repair")
    return "rejected";
  return "draft";
}

function isCharacterAssetState(
  v: string
): v is VerticalDramaCharacterAssetState {
  return (
    v === "draft" ||
    v === "generated" ||
    v === "imported" ||
    v === "approved" ||
    v === "rejected" ||
    v === "stale"
  );
}

const PORTRAIT_CANDIDATE_STATUSES: readonly VerticalDramaPortraitCandidateStatus[] =
  [
    "previewed",
    "submitting",
    "queued",
    "completed",
    "failed",
    "selected",
    "superseded",
  ] as const;

function isPortraitCandidateStatus(
  value: unknown
): value is VerticalDramaPortraitCandidateStatus {
  return (
    typeof value === "string" &&
    PORTRAIT_CANDIDATE_STATUSES.includes(
      value as VerticalDramaPortraitCandidateStatus
    )
  );
}

function readPortraitCandidateMetadataRecord(
  metadata: unknown
): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
    return null;
  const candidate = (metadata as Record<string, unknown>).portraitCandidate;
  return candidate && typeof candidate === "object" && !Array.isArray(candidate)
    ? (candidate as Record<string, unknown>)
    : null;
}

/** Project only bounded lifecycle fields; prompts and DNA snapshots remain server-only. */
export function projectPortraitCandidateMetadata(
  metadata: unknown
): VerticalDramaPortraitCandidateProjection | undefined {
  const candidate = readPortraitCandidateMetadataRecord(metadata);
  const ageProfile =
    candidate?.castingAgeProfile &&
    typeof candidate.castingAgeProfile === "object" &&
    !Array.isArray(candidate.castingAgeProfile)
      ? (candidate.castingAgeProfile as Record<string, unknown>)
      : undefined;
  if (!candidate) return undefined;
  if (
    typeof candidate.batchId !== "string" ||
    candidate.batchId.trim().length === 0 ||
    typeof candidate.candidateId !== "string" ||
    candidate.candidateId.trim().length === 0 ||
    !Number.isInteger(candidate.index) ||
    !Number.isInteger(candidate.count) ||
    (candidate.count as number) < 1 ||
    (candidate.count as number) > 5 ||
    (candidate.index as number) < 0 ||
    (candidate.index as number) >= (candidate.count as number) ||
    !isPortraitCandidateStatus(candidate.status)
  ) {
    return undefined;
  }
  return {
    batchId: candidate.batchId,
    candidateId: candidate.candidateId,
    index: candidate.index as number,
    count: candidate.count as number,
    status: candidate.status,
    ...(typeof candidate.taskId === "string"
      ? { taskId: candidate.taskId }
      : {}),
    ...(typeof candidate.selectedAt === "string"
      ? { selectedAt: candidate.selectedAt }
      : {}),
    // WHY (Set A gap 5/6): `errorMessage`/`policyRejected` are bounded,
    // non-secret lifecycle fields (never a prompt or DNA snapshot) safe to
    // expose to the browser — see `markPortraitCandidateSubmissionFailed`,
    // the sole writer of both keys.
    ...(typeof candidate.errorMessage === "string"
      ? { errorMessage: candidate.errorMessage }
      : {}),
    ...(typeof candidate.policyRejected === "boolean"
      ? { policyRejected: candidate.policyRejected }
      : {}),
    ...(typeof candidate.policyReason === "string" &&
    candidate.policyReason.trim().length > 0
      ? { policyReason: candidate.policyReason.slice(0, 240) }
      : {}),
    ...(candidate.referenceGuided === true ? { referenceGuided: true } : {}),
    ...(ageProfile &&
    Number.isInteger(ageProfile.min) &&
    Number.isInteger(ageProfile.max) &&
    typeof ageProfile.label === "string"
      ? {
          castingAgeProfile: {
            min: ageProfile.min as number,
            max: ageProfile.max as number,
            label: ageProfile.label,
            source: ageProfile.source as CharacterCastingAgeProfile["source"],
            confidence:
              ageProfile.confidence as CharacterCastingAgeProfile["confidence"],
            rationale:
              typeof ageProfile.rationale === "string"
                ? ageProfile.rationale.slice(0, 240)
                : "",
            isMinor: ageProfile.isMinor === true,
          },
        }
      : {}),
  };
}

function readPortraitCandidatePrivateMetadata(
  metadata: unknown
): PortraitCandidatePrivateMetadata | null {
  const projected = projectPortraitCandidateMetadata(metadata);
  const candidate = readPortraitCandidateMetadataRecord(metadata);
  if (!projected || !candidate) return null;
  if (
    typeof candidate.characterKey !== "string" ||
    typeof candidate.portraitPrompt !== "string" ||
    typeof candidate.visualIdentitySummary !== "string" ||
    typeof candidate.sharedVisualLanguage !== "string" ||
    typeof candidate.promptModel !== "string" ||
    typeof candidate.expiresAt !== "string"
  ) {
    return null;
  }
  const snapshot = verticalDramaApprovedCharacterVisualBibleSchema.safeParse(
    candidate.visualBibleSnapshot
  );
  const referenceGuided = candidate.referenceGuided === true;
  if (!snapshot.success && !referenceGuided) return null;
  const referenceAssetLinkIds = Array.isArray(candidate.referenceAssetLinkIds)
    ? candidate.referenceAssetLinkIds.filter(
        (value): value is number => Number.isInteger(value) && value > 0
      )
    : [];
  return {
    ...projected,
    characterKey: candidate.characterKey,
    portraitPrompt: candidate.portraitPrompt,
    ...(typeof candidate.negativePrompt === "string"
      ? { negativePrompt: candidate.negativePrompt }
      : {}),
    visualIdentitySummary: candidate.visualIdentitySummary,
    ...(snapshot.success ? { visualBibleSnapshot: snapshot.data } : {}),
    sharedVisualLanguage: candidate.sharedVisualLanguage,
    promptModel: candidate.promptModel,
    ...(referenceGuided ? { referenceGuided: true } : {}),
    ...(referenceAssetLinkIds.length > 0 ? { referenceAssetLinkIds } : {}),
    ...(projected.castingAgeProfile
      ? { castingAgeProfile: projected.castingAgeProfile }
      : {}),
    expiresAt: candidate.expiresAt,
    ...(typeof candidate.claimedAt === "string"
      ? { claimedAt: candidate.claimedAt }
      : {}),
    ...(typeof candidate.imageModel === "string"
      ? { imageModel: candidate.imageModel }
      : {}),
    ...(typeof candidate.submissionError === "string"
      ? { submissionError: candidate.submissionError }
      : {}),
  };
}

/**
 * User-facing Thai message persisted (and returned by `settlePortraitCandidate`)
 * when a portrait-candidate provider failure is classified as a content-policy
 * rejection by `isCharacterLockPolicyFailureMessage`. Exported so
 * `verticalDramaCharacters.ts`'s `settlePortraitCandidate` mutation can return
 * the SAME text synchronously (before the client's next durable refetch) —
 * single source of truth, never re-authored at each call site.
 */
export const VD_PORTRAIT_CANDIDATE_POLICY_REJECTED_MESSAGE =
  "ภาพถูกปฏิเสธเนื่องจากติดนโยบายเนื้อหาของผู้ให้บริการ กรุณาลองสร้างใหม่อีกครั้ง " +
  "หรือปรับลักษณะตัวละครก่อนสร้างซ้ำ";

/**
 * Keep the provider's useful policy category visible without exposing URLs,
 * markup, control characters, or an unbounded provider payload to the client.
 * The original message remains in `submissionError` for the audit trail.
 */
export function summarizePortraitCandidatePolicyReason(
  message: string | undefined | null
): string | undefined {
  if (!message) return undefined;
  const cleaned = message
    .replace(/https?:\/\/\S+/gi, "[redacted link]")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned ? cleaned.slice(0, 240) : undefined;
}

function mergePortraitCandidateMetadata(
  metadata: unknown,
  patch: Record<string, unknown>
): Record<string, unknown> {
  const root =
    metadata && typeof metadata === "object" && !Array.isArray(metadata)
      ? (metadata as Record<string, unknown>)
      : {};
  const candidate = readPortraitCandidateMetadataRecord(root) ?? {};
  return {
    ...root,
    portraitCandidate: { ...candidate, ...patch },
  };
}

/**
 * Demote an existing primary portrait while keeping its asset link available
 * as a future reference. Candidate rows also retain their lifecycle metadata
 * so the old casting result remains auditable and selectable later.
 */
export function buildDemotedPrimaryPortraitPatch(
  row: Pick<VerticalDramaCharacterAssetRow, "metadata" | "qcStatus">
): {
  role?: "portrait_candidate";
  approved: false;
  qcStatus: typeof row.qcStatus;
  metadata: Record<string, unknown>;
} {
  const previous = readPortraitCandidatePrivateMetadata(row.metadata);
  return {
    ...(previous ? { role: "portrait_candidate" as const } : {}),
    approved: false,
    qcStatus: previous ? "pending" : row.qcStatus,
    metadata: previous
      ? {
          ...mergePortraitCandidateMetadata(row.metadata, {
            status: "superseded" satisfies VerticalDramaPortraitCandidateStatus,
          }),
          state: "generated" satisfies VerticalDramaCharacterAssetState,
        }
      : {
          ...((row.metadata as Record<string, unknown> | null) ?? {}),
          state: "generated" satisfies VerticalDramaCharacterAssetState,
        },
  };
}

export function characterAssetRowToContract(
  row: VerticalDramaCharacterAssetRow,
  thumbnailUrl?: string | null
): VerticalDramaCharacterAsset {
  const meta = (row.metadata as Record<string, unknown> | null) ?? {};
  const state = deriveCharacterAssetState(row);
  return {
    assetLinkId: String(row.id),
    seriesId: String(row.seriesId),
    characterId: row.characterId != null ? String(row.characterId) : "",
    characterKey:
      typeof meta.characterKey === "string" ? meta.characterKey : undefined,
    mediaAssetId:
      row.mediaAssetId != null ? String(row.mediaAssetId) : undefined,
    assetType: row.assetType,
    role: row.role ?? undefined,
    state,
    approved: row.approved,
    containsHumanFace: row.containsHumanFace ?? undefined,
    qcStatus:
      (row.qcStatus as VerticalDramaCharacterAsset["qcStatus"]) ?? "pending",
    checksumSha256: row.checksumSha256 ?? undefined,
    source:
      typeof meta.source === "string"
        ? (meta.source as VerticalDramaCharacterAssetSource)
        : "imported",
    rejectionReason:
      typeof meta.rejectionReason === "string"
        ? meta.rejectionReason
        : undefined,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
    thumbnailUrl: thumbnailUrl ?? undefined,
    portraitCandidate: projectPortraitCandidateMetadata(meta),
  };
}

function toIso(v: Date | string): string {
  return (v instanceof Date ? v : new Date(v)).toISOString();
}

/** Build one latest, complete, unexpired prompt-preview batch per character. */
export function buildPortraitCandidateDraftBatchProjections(
  rows: Array<
    Pick<
      VerticalDramaCharacterAssetRow,
      | "id"
      | "characterId"
      | "mediaAssetId"
      | "role"
      | "metadata"
      | "createdAt"
      | "updatedAt"
    >
  >,
  nowMs = Date.now()
): PortraitCandidateDraftBatchProjection[] {
  const grouped = new Map<
    string,
    {
      characterId: number;
      createdAt: string;
      updatedAtMs: number;
      candidates: Array<{
        assetLinkId: string;
        candidate: PortraitCandidatePrivateMetadata;
      }>;
    }
  >();

  for (const row of rows) {
    if (
      row.role !== "portrait_candidate" ||
      row.mediaAssetId != null ||
      row.characterId == null
    ) {
      continue;
    }
    const candidate = readPortraitCandidatePrivateMetadata(row.metadata);
    if (
      !candidate ||
      candidate.status !== "previewed" ||
      new Date(candidate.expiresAt).getTime() <= nowMs
    ) {
      continue;
    }
    const key = `${row.characterId}:${candidate.batchId}`;
    const updatedAtMs = new Date(row.updatedAt).getTime();
    const existing = grouped.get(key) ?? {
      characterId: row.characterId,
      createdAt: toIso(row.createdAt),
      updatedAtMs,
      candidates: [],
    };
    existing.updatedAtMs = Math.max(existing.updatedAtMs, updatedAtMs);
    existing.candidates.push({ assetLinkId: String(row.id), candidate });
    grouped.set(key, existing);
  }

  const latestByCharacter = new Map<
    number,
    PortraitCandidateDraftBatchProjection & { updatedAtMs: number }
  >();
  for (const group of grouped.values()) {
    const first = group.candidates[0]?.candidate;
    if (!first) continue;
    const expectedCount = first.count;
    const uniqueIndexCount = new Set(
      group.candidates.map(item => item.candidate.index)
    ).size;
    const uniqueCandidateIdCount = new Set(
      group.candidates.map(item => item.candidate.candidateId)
    ).size;
    if (
      group.candidates.some(
        item =>
          item.candidate.count !== expectedCount ||
          item.candidate.index < 0 ||
          item.candidate.index >= expectedCount
      ) ||
      uniqueIndexCount !== group.candidates.length ||
      uniqueCandidateIdCount !== group.candidates.length
    ) {
      continue;
    }
    const projection: PortraitCandidateDraftBatchProjection & {
      updatedAtMs: number;
    } = {
      batchId: first.batchId,
      characterId: String(group.characterId),
      sharedVisualLanguage: first.sharedVisualLanguage,
      model: first.promptModel,
      ...(first.referenceGuided ? { referenceGuided: true } : {}),
      ...(first.castingAgeProfile
        ? { castingAgeProfile: first.castingAgeProfile }
        : {}),
      createdAt: group.createdAt,
      updatedAtMs: group.updatedAtMs,
      candidates: group.candidates
        .map(({ assetLinkId, candidate }) => ({
          assetLinkId,
          candidateId: candidate.candidateId,
          index: candidate.index,
          portraitPrompt: candidate.portraitPrompt,
          ...(candidate.negativePrompt
            ? { negativePrompt: candidate.negativePrompt }
            : {}),
          visualIdentitySummary: candidate.visualIdentitySummary,
          status: "previewed" as const,
        }))
        .sort((left, right) => left.index - right.index),
    };
    const current = latestByCharacter.get(group.characterId);
    if (!current || projection.updatedAtMs > current.updatedAtMs) {
      latestByCharacter.set(group.characterId, projection);
    }
  }

  return [...latestByCharacter.values()]
    .sort((left, right) => right.updatedAtMs - left.updatedAtMs)
    .map(({ updatedAtMs: _updatedAtMs, ...batch }) => batch);
}

/** Pure manifest projection — testable without a database (section-05 test). */
export function buildCharacterAssetManifest(
  seriesId: number | string,
  assets: VerticalDramaCharacterAsset[]
): VerticalDramaCharacterAssetManifest {
  let approvedCount = 0;
  let pendingCount = 0;
  let staleCount = 0;
  let updatedAt = new Date(0).toISOString();
  for (const a of assets) {
    if (a.state === "approved") approvedCount += 1;
    else if (a.state === "stale") staleCount += 1;
    else if (
      a.state === "draft" ||
      a.state === "generated" ||
      a.state === "imported"
    )
      pendingCount += 1;
    if (a.updatedAt > updatedAt) updatedAt = a.updatedAt;
  }
  return {
    seriesId: String(seriesId),
    assets,
    approvedCount,
    pendingCount,
    staleCount,
    updatedAt,
  };
}

/**
 * Downstream stages a character-reference change invalidates. Storyboard,
 * start-frame, and motion-prompt stages always go stale (section-05 test).
 */
export function characterRefChangeStaleTargets(): {
  coarse: VerticalDramaCharacterRefStaleTarget[];
  pipelineStages: VerticalDramaPipelineStage[];
} {
  return stagesInvalidatedByCharacterRefChange();
}

/**
 * The two character-sheet asset `role`s considered as a SECOND reference
 * image (F131Z). Deliberately does NOT include `"character_design_bible"`
 * (vertical-drama-character-sheet-consolidation plan) — several of that
 * role's 11 sheet formats (e.g. `color_palette`, `material_fabric`) carry no
 * face at all, so they must never be picked as an identity-lock reference for
 * storyboard/shot generation.
 */
const CHARACTER_SHEET_ROLES = [
  "character_sheet_turnaround",
  "character_sheet_full",
];

const CHARACTER_ANGLE_ROLE_BY_FACING: Record<
  string,
  VerticalDramaCharacterAngleRole
> = {
  frontal: "angle_front",
  front: "angle_front",
  left_three_quarter: "angle_left_three_quarter",
  right_three_quarter: "angle_right_three_quarter",
};

/** Shape `pickBestCharacterSheetAsset` needs from a candidate row — deliberately minimal/duck-typed. */
export interface CharacterSheetAssetCandidate {
  url: string;
  role: string | null;
  approved: boolean;
  updatedAt: Date | string;
}

/** Raw row shape of `getCharacterReferenceUrls`'s sheet-asset query, before the non-null `url` filter. */
interface CharacterSheetAssetRow {
  url: string | null;
  role: string | null;
  approved: boolean;
  updatedAt: Date;
}

/**
 * Pick the single best `character_sheet_*` asset to send as the SECOND
 * identity-lock reference image (F131Z `verticalDramaSeriesCharacterRefV2`,
 * option A from `planning/vertical-drama-character-consistency/
 * research-2026-07-09.md` — "send ref #2/character (turnaround sheet already
 * stored)"). Preference order:
 *   1. approved beats unapproved, outright (regardless of role/recency).
 *   2. when approved status TIES, `character_sheet_turnaround` beats
 *      `character_sheet_full` — a turnaround shows more angles of the face
 *      per reference slot, so it carries more identity signal.
 *   3. any remaining tie breaks on newest `updatedAt`.
 * Pure/DB-free (same "pure helpers at module scope, unit-testable without a
 * database" convention as `buildCharacterAssetManifest` above) — the
 * DB-backed `getCharacterReferenceUrls` below fetches the candidate rows
 * (role IN character_sheet_turnaround/character_sheet_full, scoped by
 * owner+characterId) and hands them to this function rather than expressing
 * the 3-key tie-break as a SQL ORDER BY. Returns `null` for an empty
 * candidate list — the caller falls back to portrait-only, which is
 * documented risk (not a bug): older characters may predate the sheet flow.
 */
export function pickBestCharacterSheetAsset<
  T extends CharacterSheetAssetCandidate,
>(candidates: readonly T[]): T | null {
  if (candidates.length === 0) return null;
  let best = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    if (compareCharacterSheetCandidates(candidates[i], best) < 0) {
      best = candidates[i];
    }
  }
  return best;
}

function compareCharacterSheetCandidates(
  a: CharacterSheetAssetCandidate,
  b: CharacterSheetAssetCandidate
): number {
  if (a.approved !== b.approved) return a.approved ? -1 : 1;
  const aTurnaround = a.role === "character_sheet_turnaround" ? 0 : 1;
  const bTurnaround = b.role === "character_sheet_turnaround" ? 0 : 1;
  if (aTurnaround !== bTurnaround) return aTurnaround - bTurnaround;
  return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(); // newest first
}

/* -------------------------------------------------------------------------- */
/* Service (DB-backed)                                                         */
/* -------------------------------------------------------------------------- */

export class VerticalDramaCharacterStockService {
  /**
   * Validate that `mediaAssetId` is attachable: it must exist, belong to the
   * caller's tenant AND user, and not be in a deleted/failed state. Throws a
   * `VerticalDramaCharacterStockError` with a machine-readable reason otherwise.
   */
  async assertMediaAssetAttachable(
    owner: VerticalDramaCharacterStockOwner,
    mediaAssetId: number
  ): Promise<void> {
    const [row] = await db
      .select({
        id: mediaAssets.id,
        tenantId: mediaAssets.tenantId,
        userId: mediaAssets.userId,
        status: mediaAssets.status,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, mediaAssetId))
      .limit(1);
    if (!row) {
      throw new VerticalDramaCharacterStockError(
        "media_asset_not_found",
        "Referenced media asset does not exist"
      );
    }
    if (row.tenantId !== owner.tenantId) {
      // NOT-FOUND semantics preferred at the router boundary; the service uses a
      // precise reason so callers never disclose cross-tenant existence.
      throw new VerticalDramaCharacterStockError(
        "media_asset_cross_tenant",
        "Referenced media asset belongs to another tenant"
      );
    }
    if (row.userId !== owner.userId) {
      throw new VerticalDramaCharacterStockError(
        "media_asset_cross_user",
        "Referenced media asset belongs to another user"
      );
    }
    if (
      row.status &&
      VERTICAL_DRAMA_UNATTACHABLE_MEDIA_ASSET_STATUSES.includes(row.status)
    ) {
      throw new VerticalDramaCharacterStockError(
        "media_asset_deleted",
        `Referenced media asset is not attachable (status=${row.status})`
      );
    }
  }

  /**
   * Load the durable stock rows for a series (tenant + user scoped), left-joined
   * against `media_assets` so callers can surface a read-only thumbnail URL
   * without persisting one on the character-asset row itself (derived at read
   * time from the existing canonical `mediaAssetId` link).
   */
  async listRows(
    owner: VerticalDramaCharacterStockOwner
  ): Promise<
    Array<VerticalDramaCharacterAssetRow & { thumbnailUrl: string | null }>
  > {
    const rows = await db
      .select({
        ...getTableColumns(verticalDramaCharacterAssets),
        thumbnailUrl: mediaAssets.originalUrl,
      })
      .from(verticalDramaCharacterAssets)
      .leftJoin(
        mediaAssets,
        and(
          eq(verticalDramaCharacterAssets.mediaAssetId, mediaAssets.id),
          ne(mediaAssets.status, "expired")
        )
      )
      .where(
        and(
          eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
          eq(verticalDramaCharacterAssets.userId, owner.userId),
          eq(verticalDramaCharacterAssets.seriesId, owner.seriesId)
        )
      );
    return rows as Array<
      VerticalDramaCharacterAssetRow & { thumbnailUrl: string | null }
    >;
  }

  /** Build the browser-safe per-series character-asset manifest. */
  async getManifest(
    owner: VerticalDramaCharacterStockOwner
  ): Promise<VerticalDramaCharacterAssetManifest> {
    const rows = await this.listRows(owner);
    const visibleRows = rows.filter(row => {
      const candidate = projectPortraitCandidateMetadata(row.metadata);
      return !(
        row.mediaAssetId == null &&
        (candidate?.status === "previewed" ||
          candidate?.status === "superseded")
      );
    });
    return buildCharacterAssetManifest(
      owner.seriesId,
      visibleRows.map(row => characterAssetRowToContract(row, row.thumbnailUrl))
    );
  }

  /**
   * Recover current prompt-only candidate drafts for the authenticated owner.
   * These rows stay out of the general manifest and are returned only through
   * the owner-scoped character editor response.
   */
  async getPortraitCandidateDraftBatches(
    owner: VerticalDramaCharacterStockOwner
  ): Promise<PortraitCandidateDraftBatchProjection[]> {
    return buildPortraitCandidateDraftBatchProjections(
      await this.listRows(owner)
    );
  }

  /** Persist private, expiring prompt/DNA drafts before any image task is submitted. */
  async createPortraitCandidateDraftBatch(
    params: CreatePortraitCandidateDraftBatchParams
  ): Promise<{
    batchId: string;
    candidates: Array<{
      assetLinkId: number;
      candidateId: string;
      index: number;
    }>;
  }> {
    if (params.candidates.length < 1 || params.candidates.length > 5) {
      throw new VerticalDramaCharacterStockError(
        "candidate_integrity_error",
        "Portrait candidate batch must contain 1-5 candidates."
      );
    }
    const candidateIds = new Set(
      params.candidates.map(candidate => candidate.candidateId)
    );
    if (candidateIds.size !== params.candidates.length) {
      throw new VerticalDramaCharacterStockError(
        "candidate_integrity_error",
        "Portrait candidate ids must be unique within the batch."
      );
    }

    const batchId = crypto.randomUUID();
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + 24 * 60 * 60 * 1000
    ).toISOString();
    return db.transaction(async tx => {
      const priorDrafts = await tx
        .select()
        .from(verticalDramaCharacterAssets)
        .where(
          and(
            eq(verticalDramaCharacterAssets.tenantId, params.tenantId),
            eq(verticalDramaCharacterAssets.userId, params.userId),
            eq(verticalDramaCharacterAssets.seriesId, params.seriesId),
            eq(verticalDramaCharacterAssets.characterId, params.characterId),
            eq(verticalDramaCharacterAssets.role, "portrait_candidate"),
            sql`${verticalDramaCharacterAssets.mediaAssetId} IS NULL`
          )
        )
        .for("update");
      for (const prior of priorDrafts) {
        const candidate = projectPortraitCandidateMetadata(prior.metadata);
        if (candidate?.status !== "previewed") continue;
        await tx
          .update(verticalDramaCharacterAssets)
          .set({
            metadata: mergePortraitCandidateMetadata(prior.metadata, {
              status:
                "superseded" satisfies VerticalDramaPortraitCandidateStatus,
              supersededAt: now.toISOString(),
            }),
            updatedAt: now,
          })
          .where(eq(verticalDramaCharacterAssets.id, prior.id));
      }

      const rows = await tx
        .insert(verticalDramaCharacterAssets)
        .values(
          params.candidates.map((candidate, index) => ({
            tenantId: params.tenantId,
            userId: params.userId,
            seriesId: params.seriesId,
            characterId: params.characterId,
            mediaAssetId: null,
            assetType: "character_reference",
            role: "portrait_candidate",
            approved: false,
            containsHumanFace: true,
            qcStatus: "pending",
            checksumSha256: null,
            metadata: {
              state: "draft" satisfies VerticalDramaCharacterAssetState,
              source: "generated" satisfies VerticalDramaCharacterAssetSource,
              portraitCandidate: {
                batchId,
                candidateId: candidate.candidateId,
                index,
                count: params.candidates.length,
                status:
                  "previewed" satisfies VerticalDramaPortraitCandidateStatus,
                characterKey: params.characterKey,
                portraitPrompt: candidate.portraitPrompt,
                ...(candidate.negativePrompt
                  ? { negativePrompt: candidate.negativePrompt }
                  : {}),
                visualIdentitySummary: candidate.visualIdentitySummary,
                ...(candidate.visualBibleSnapshot
                  ? { visualBibleSnapshot: candidate.visualBibleSnapshot }
                  : {}),
                sharedVisualLanguage: params.sharedVisualLanguage,
                promptModel: params.promptModel,
                ...(params.referenceGuided ? { referenceGuided: true } : {}),
                ...(params.referenceAssetLinkIds?.length
                  ? { referenceAssetLinkIds: params.referenceAssetLinkIds }
                  : {}),
                ...(params.castingAgeProfile
                  ? { castingAgeProfile: params.castingAgeProfile }
                  : {}),
                expiresAt,
              } satisfies PortraitCandidatePrivateMetadata,
            },
            createdAt: now,
            updatedAt: now,
          }))
        )
        .returning({
          id: verticalDramaCharacterAssets.id,
          metadata: verticalDramaCharacterAssets.metadata,
        });

      return {
        batchId,
        candidates: rows.map(row => {
          const candidate = projectPortraitCandidateMetadata(row.metadata)!;
          return {
            assetLinkId: row.id,
            candidateId: candidate.candidateId,
            index: candidate.index,
          };
        }),
      };
    });
  }

  /**
   * Replace the prompt in one failed candidate row while preserving its
   * original batch and slot index. A retry is a repair of that slot, not a new
   * casting batch, so refreshes and polling keep the same three/five-card grid.
   */
  async replacePortraitCandidateDraft(
    params: ReplacePortraitCandidateDraftParams
  ): Promise<{
    batchId: string;
    candidates: Array<{
      assetLinkId: number;
      candidateId: string;
      index: number;
    }>;
  }> {
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + 24 * 60 * 60 * 1000
    ).toISOString();
    return db.transaction(async tx => {
      const rows = await tx
        .select()
        .from(verticalDramaCharacterAssets)
        .where(
          and(
            eq(verticalDramaCharacterAssets.id, params.assetLinkId),
            eq(verticalDramaCharacterAssets.tenantId, params.tenantId),
            eq(verticalDramaCharacterAssets.userId, params.userId),
            eq(verticalDramaCharacterAssets.seriesId, params.seriesId),
            eq(verticalDramaCharacterAssets.characterId, params.characterId),
            eq(verticalDramaCharacterAssets.role, "portrait_candidate")
          )
        )
        .for("update");
      const row = rows[0];
      const previous = row
        ? readPortraitCandidatePrivateMetadata(row.metadata)
        : null;
      if (!row || !previous || previous.status !== "failed") {
        throw new VerticalDramaCharacterStockError(
          "candidate_not_ready",
          "Only a failed portrait candidate can receive a replacement prompt."
        );
      }

      const metadata = mergePortraitCandidateMetadata(row.metadata, {
        // A prompt retry repairs the existing slot. Keep its stable identity;
        // count=1 prompt generators commonly emit `candidate_1`, which can
        // collide with a completed sibling in the original batch.
        candidateId: previous.candidateId,
        status: "previewed" satisfies VerticalDramaPortraitCandidateStatus,
        characterKey: params.characterKey,
        portraitPrompt: params.candidate.portraitPrompt,
        negativePrompt: params.candidate.negativePrompt,
        visualIdentitySummary: params.candidate.visualIdentitySummary,
        visualBibleSnapshot: params.candidate.visualBibleSnapshot,
        sharedVisualLanguage: params.sharedVisualLanguage,
        promptModel: params.promptModel,
        referenceGuided: params.referenceGuided ? true : undefined,
        referenceAssetLinkIds: params.referenceAssetLinkIds?.length
          ? params.referenceAssetLinkIds
          : undefined,
        castingAgeProfile: params.castingAgeProfile,
        expiresAt,
        taskId: undefined,
        claimedAt: undefined,
        imageModel: undefined,
        submissionError: undefined,
        errorMessage: undefined,
        policyRejected: undefined,
        policyReason: undefined,
        supersededAt: undefined,
      });
      delete metadata.rejectionReason;
      await tx
        .update(verticalDramaCharacterAssets)
        .set({
          approved: false,
          qcStatus: "pending",
          metadata: {
            ...metadata,
            state: "draft" satisfies VerticalDramaCharacterAssetState,
          },
          updatedAt: now,
        })
        .where(eq(verticalDramaCharacterAssets.id, row.id));

      return {
        batchId: previous.batchId,
        candidates: [
          {
            assetLinkId: row.id,
            candidateId: previous.candidateId,
            index: previous.index,
          },
        ],
      };
    });
  }

  /** Atomically claims all or a selected subset of previewed candidates. */
  async claimPortraitCandidateBatch(
    owner: VerticalDramaCharacterStockOwner,
    characterId: number,
    batchId: string,
    candidateIds?: readonly string[]
  ): Promise<ClaimedPortraitCandidate[]> {
    return db.transaction(async tx => {
      const rows = await tx
        .select()
        .from(verticalDramaCharacterAssets)
        .where(
          and(
            eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
            eq(verticalDramaCharacterAssets.userId, owner.userId),
            eq(verticalDramaCharacterAssets.seriesId, owner.seriesId),
            eq(verticalDramaCharacterAssets.characterId, characterId),
            eq(verticalDramaCharacterAssets.role, "portrait_candidate"),
            sql`${verticalDramaCharacterAssets.metadata}->'portraitCandidate'->>'batchId' = ${batchId}`
          )
        )
        .for("update");
      if (rows.length === 0) {
        throw new VerticalDramaCharacterStockError(
          "candidate_batch_not_found",
          "Portrait candidate batch was not found."
        );
      }

      const parsed = rows.map(row => ({
        row,
        candidate: readPortraitCandidatePrivateMetadata(row.metadata),
      }));
      if (parsed.some(entry => !entry.candidate)) {
        throw new VerticalDramaCharacterStockError(
          "candidate_integrity_error",
          "Portrait candidate batch metadata failed integrity validation."
        );
      }
      const candidates = parsed.map(entry => entry.candidate!);
      const expectedCount = candidates[0]!.count;
      const uniqueIndexes = new Set(
        candidates.map(candidate => candidate.index)
      );
      const uniqueIds = new Set(
        candidates.map(candidate => candidate.candidateId)
      );
      if (
        rows.length !== expectedCount ||
        uniqueIndexes.size !== expectedCount ||
        uniqueIds.size !== expectedCount
      ) {
        throw new VerticalDramaCharacterStockError(
          "candidate_integrity_error",
          "Portrait candidate batch is incomplete or contains duplicate candidates."
        );
      }
      const requestedIds = candidateIds ? new Set(candidateIds) : null;
      if (requestedIds && requestedIds.size !== candidateIds?.length) {
        throw new VerticalDramaCharacterStockError(
          "candidate_integrity_error",
          "Portrait candidate submission contains duplicate candidates."
        );
      }
      const selectedParsed = requestedIds
        ? parsed.filter(({ candidate }) =>
            requestedIds.has(candidate!.candidateId)
          )
        : parsed;
      if (
        selectedParsed.length === 0 ||
        (requestedIds && selectedParsed.length !== requestedIds.size)
      ) {
        throw new VerticalDramaCharacterStockError(
          "candidate_not_ready",
          "One or more portrait candidates are unavailable for submission."
        );
      }
      const selectedCandidates = selectedParsed.map(
        entry => entry.candidate!
      );
      if (
        selectedCandidates.some(
          candidate => new Date(candidate.expiresAt).getTime() <= Date.now()
        )
      ) {
        throw new VerticalDramaCharacterStockError(
          "candidate_batch_expired",
          "Portrait candidate preview expired; generate a fresh batch."
        );
      }
      if (
        selectedCandidates.some(candidate => candidate.status !== "previewed")
      ) {
        throw new VerticalDramaCharacterStockError(
          "candidate_batch_claimed",
          "Portrait candidate batch has already been submitted or superseded."
        );
      }

      const claimedAt = new Date().toISOString();
      for (const { row } of selectedParsed) {
        await tx
          .update(verticalDramaCharacterAssets)
          .set({
            metadata: mergePortraitCandidateMetadata(row.metadata, {
              status:
                "submitting" satisfies VerticalDramaPortraitCandidateStatus,
              claimedAt,
            }),
            updatedAt: new Date(claimedAt),
          })
          .where(eq(verticalDramaCharacterAssets.id, row.id));
      }

      return selectedParsed
        .map(({ row, candidate }) => ({
          assetLinkId: row.id,
          batchId: candidate!.batchId,
          candidateId: candidate!.candidateId,
          index: candidate!.index,
          count: candidate!.count,
          portraitPrompt: candidate!.portraitPrompt,
          negativePrompt: candidate!.negativePrompt,
          promptContractVersion:
            candidate!.visualBibleSnapshot?.promptContractVersion,
          promptProfile: candidate!.visualBibleSnapshot?.promptProfile,
          semanticRetryCount:
            candidate!.visualBibleSnapshot?.semanticRetryCount,
          ...(candidate!.referenceGuided ? { referenceGuided: true } : {}),
          ...(candidate!.referenceAssetLinkIds
            ? { referenceAssetLinkIds: candidate!.referenceAssetLinkIds }
            : {}),
          ...(candidate!.castingAgeProfile
            ? { castingAgeProfile: candidate!.castingAgeProfile }
            : {}),
        }))
        .sort((left, right) => left.index - right.index);
    });
  }

  async getPortraitCandidateBatchCount(
    owner: VerticalDramaCharacterStockOwner,
    characterId: number,
    batchId: string
  ): Promise<number> {
    const rows = (await db
      .select({ metadata: verticalDramaCharacterAssets.metadata })
      .from(verticalDramaCharacterAssets)
      .where(
        and(
          eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
          eq(verticalDramaCharacterAssets.userId, owner.userId),
          eq(verticalDramaCharacterAssets.seriesId, owner.seriesId),
          eq(verticalDramaCharacterAssets.characterId, characterId),
          eq(verticalDramaCharacterAssets.role, "portrait_candidate"),
          sql`${verticalDramaCharacterAssets.metadata}->'portraitCandidate'->>'batchId' = ${batchId}`
        )
      )) as Array<{ metadata: unknown }>;
    const candidates = rows
      .map(row => readPortraitCandidatePrivateMetadata(row.metadata))
      .filter((candidate): candidate is PortraitCandidatePrivateMetadata =>
        Boolean(candidate)
      );
    const expectedCount = candidates[0]?.count;
    if (
      !expectedCount ||
      candidates.length !== expectedCount ||
      candidates.some(
        candidate =>
          candidate.batchId !== batchId || candidate.status !== "previewed"
      )
    ) {
      throw new VerticalDramaCharacterStockError(
        "candidate_batch_not_found",
        "Portrait candidate batch is unavailable for submission."
      );
    }
    return expectedCount;
  }

  /** Read one immutable portrait-candidate draft without requiring the rest of
   * the batch to remain in `previewed` state. This is used by the per-card
   * submit action after another candidate in the same preview batch may have
   * already been rendered. */
  async getPortraitCandidateForPreflight(
    owner: VerticalDramaCharacterStockOwner,
    characterId: number,
    batchId: string,
    candidateId: string,
  ): Promise<ClaimedPortraitCandidate> {
    const rows: Array<{ id: number; metadata: unknown }> = await db
      .select({
        id: verticalDramaCharacterAssets.id,
        metadata: verticalDramaCharacterAssets.metadata,
      })
      .from(verticalDramaCharacterAssets)
      .where(
        and(
          eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
          eq(verticalDramaCharacterAssets.userId, owner.userId),
          eq(verticalDramaCharacterAssets.seriesId, owner.seriesId),
          eq(verticalDramaCharacterAssets.characterId, characterId),
          eq(verticalDramaCharacterAssets.role, "portrait_candidate"),
          sql`${verticalDramaCharacterAssets.metadata}->'portraitCandidate'->>'batchId' = ${batchId}`,
          sql`${verticalDramaCharacterAssets.metadata}->'portraitCandidate'->>'candidateId' = ${candidateId}`,
          sql`${verticalDramaCharacterAssets.metadata}->'portraitCandidate'->>'status' = 'previewed'`,
        ),
      )
      .limit(1);
    const candidate = rows[0] ? readPortraitCandidatePrivateMetadata(rows[0].metadata) : null;
    if (!candidate || candidate.batchId !== batchId || candidate.status !== "previewed") {
      throw new VerticalDramaCharacterStockError(
        "candidate_not_ready",
        "Portrait candidate is unavailable for submission.",
      );
    }
    if (new Date(candidate.expiresAt).getTime() <= Date.now()) {
      throw new VerticalDramaCharacterStockError(
        "candidate_batch_expired",
        "Portrait candidate preview expired; generate a fresh batch.",
      );
    }
    return {
      assetLinkId: rows[0]!.id,
      batchId: candidate.batchId,
      candidateId: candidate.candidateId,
      index: candidate.index,
      count: candidate.count,
      portraitPrompt: candidate.portraitPrompt,
      negativePrompt: candidate.negativePrompt,
      promptContractVersion: candidate.visualBibleSnapshot?.promptContractVersion,
      promptProfile: candidate.visualBibleSnapshot?.promptProfile,
      castingPreferencesFingerprint: candidate.visualBibleSnapshot?.castingPreferencesFingerprint,
      semanticRetryCount: candidate.visualBibleSnapshot?.semanticRetryCount,
      ...(candidate.referenceGuided ? { referenceGuided: true } : {}),
      ...(candidate.referenceAssetLinkIds
        ? { referenceAssetLinkIds: candidate.referenceAssetLinkIds }
        : {}),
      ...(candidate.castingAgeProfile
        ? { castingAgeProfile: candidate.castingAgeProfile }
        : {}),
    };
  }

  /** Atomically claims one server-issued draft candidate exactly once. */
  async claimPortraitCandidate(
    owner: VerticalDramaCharacterStockOwner,
    characterId: number,
    batchId: string,
    candidateId: string,
  ): Promise<ClaimedPortraitCandidate> {
    return db.transaction(async tx => {
      const rows = await tx
        .select()
        .from(verticalDramaCharacterAssets)
        .where(
          and(
            eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
            eq(verticalDramaCharacterAssets.userId, owner.userId),
            eq(verticalDramaCharacterAssets.seriesId, owner.seriesId),
            eq(verticalDramaCharacterAssets.characterId, characterId),
            eq(verticalDramaCharacterAssets.role, "portrait_candidate"),
            sql`${verticalDramaCharacterAssets.metadata}->'portraitCandidate'->>'batchId' = ${batchId}`,
            sql`${verticalDramaCharacterAssets.metadata}->'portraitCandidate'->>'candidateId' = ${candidateId}`,
            sql`${verticalDramaCharacterAssets.metadata}->'portraitCandidate'->>'status' = 'previewed'`,
          ),
        )
        .for("update");
      const row = rows[0];
      const candidate = row ? readPortraitCandidatePrivateMetadata(row.metadata) : null;
      if (!row || !candidate) {
        throw new VerticalDramaCharacterStockError(
          "candidate_not_ready",
          "Portrait candidate is unavailable for submission.",
        );
      }
      if (candidate.status !== "previewed") {
        throw new VerticalDramaCharacterStockError(
          "candidate_batch_claimed",
          "Portrait candidate has already been submitted or superseded.",
        );
      }
      if (new Date(candidate.expiresAt).getTime() <= Date.now()) {
        throw new VerticalDramaCharacterStockError(
          "candidate_batch_expired",
          "Portrait candidate preview expired; generate a fresh batch.",
        );
      }
      const claimedAt = new Date().toISOString();
      await tx
        .update(verticalDramaCharacterAssets)
        .set({
          metadata: mergePortraitCandidateMetadata(row.metadata, {
            status: "submitting" satisfies VerticalDramaPortraitCandidateStatus,
            claimedAt,
          }),
          updatedAt: new Date(claimedAt),
        })
        .where(eq(verticalDramaCharacterAssets.id, row.id));
      return {
        assetLinkId: row.id,
        batchId: candidate.batchId,
        candidateId: candidate.candidateId,
        index: candidate.index,
        count: candidate.count,
        portraitPrompt: candidate.portraitPrompt,
        negativePrompt: candidate.negativePrompt,
        promptContractVersion: candidate.visualBibleSnapshot?.promptContractVersion,
        promptProfile: candidate.visualBibleSnapshot?.promptProfile,
        castingPreferencesFingerprint: candidate.visualBibleSnapshot?.castingPreferencesFingerprint,
        semanticRetryCount: candidate.visualBibleSnapshot?.semanticRetryCount,
        ...(candidate.referenceGuided ? { referenceGuided: true } : {}),
        ...(candidate.referenceAssetLinkIds
          ? { referenceAssetLinkIds: candidate.referenceAssetLinkIds }
          : {}),
        ...(candidate.castingAgeProfile
          ? { castingAgeProfile: candidate.castingAgeProfile }
          : {}),
      };
    });
  }

  /** Read immutable prompt fields for all or selected candidates before claim. */
  async getPortraitCandidateBatchForPreflight(
    owner: VerticalDramaCharacterStockOwner,
    characterId: number,
    batchId: string,
    candidateIds?: readonly string[]
  ): Promise<ClaimedPortraitCandidate[]> {
    const rows: Array<{ metadata: unknown }> = await db
      .select({ metadata: verticalDramaCharacterAssets.metadata })
      .from(verticalDramaCharacterAssets)
      .where(
        and(
          eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
          eq(verticalDramaCharacterAssets.userId, owner.userId),
          eq(verticalDramaCharacterAssets.seriesId, owner.seriesId),
          eq(verticalDramaCharacterAssets.characterId, characterId),
          eq(verticalDramaCharacterAssets.role, "portrait_candidate"),
          sql`${verticalDramaCharacterAssets.metadata}->'portraitCandidate'->>'batchId' = ${batchId}`
        )
      );
    const candidates = rows.map(row =>
      readPortraitCandidatePrivateMetadata(row.metadata)
    );
    const expectedCount = candidates[0]?.count;
    if (
      !expectedCount ||
      candidates.length !== expectedCount ||
      candidates.some(candidate => !candidate)
    ) {
      throw new VerticalDramaCharacterStockError(
        "candidate_batch_not_found",
        "Portrait candidate batch is unavailable for preflight."
      );
    }
    const parsedCandidates = candidates.filter(
      (candidate): candidate is PortraitCandidatePrivateMetadata =>
        Boolean(candidate)
    );
    const requestedIds = candidateIds ? new Set(candidateIds) : null;
    if (requestedIds && requestedIds.size !== candidateIds?.length) {
      throw new VerticalDramaCharacterStockError(
        "candidate_integrity_error",
        "Portrait candidate submission contains duplicate candidates."
      );
    }
    const selectedCandidates = requestedIds
      ? parsedCandidates.filter(candidate =>
          requestedIds.has(candidate.candidateId)
        )
      : parsedCandidates;
    if (
      selectedCandidates.length === 0 ||
      (requestedIds && selectedCandidates.length !== requestedIds.size) ||
      selectedCandidates.some(
        candidate =>
          candidate.status !== "previewed" ||
          new Date(candidate.expiresAt).getTime() <= Date.now()
      )
    ) {
      throw new VerticalDramaCharacterStockError(
        "candidate_batch_not_found",
        "Portrait candidate batch is unavailable for preflight."
      );
    }
    return selectedCandidates
      .map(candidate => ({
        assetLinkId: 0,
        batchId: candidate.batchId,
        candidateId: candidate.candidateId,
        index: candidate.index,
        count: candidate.count,
        portraitPrompt: candidate.portraitPrompt,
        negativePrompt: candidate.negativePrompt,
        promptContractVersion:
          candidate.visualBibleSnapshot?.promptContractVersion,
        promptProfile: candidate.visualBibleSnapshot?.promptProfile,
        castingPreferencesFingerprint:
          candidate.visualBibleSnapshot?.castingPreferencesFingerprint,
        semanticRetryCount: candidate.visualBibleSnapshot?.semanticRetryCount,
        ...(candidate.referenceGuided ? { referenceGuided: true } : {}),
        ...(candidate.referenceAssetLinkIds
          ? { referenceAssetLinkIds: candidate.referenceAssetLinkIds }
          : {}),
      }))
      .sort((left, right) => left.index - right.index);
  }

  async getPortraitCandidateTaskInfo(
    owner: VerticalDramaCharacterStockOwner,
    assetLinkId: number
  ): Promise<
    VerticalDramaPortraitCandidateProjection & {
      characterId: number;
      mediaAssetId: number | null;
      imageUrl: string | null;
    }
  > {
    const row = await this.loadOwnedRow(owner, assetLinkId);
    const candidate = projectPortraitCandidateMetadata(row.metadata);
    if (!candidate || row.characterId == null) {
      throw new VerticalDramaCharacterStockError(
        "candidate_not_ready",
        "Portrait candidate task metadata is unavailable."
      );
    }
    let imageUrl: string | null = null;
    if (row.mediaAssetId != null) {
      const [mediaRow] = await db
        .select({ url: mediaAssets.originalUrl })
        .from(mediaAssets)
        .where(
          and(
            eq(mediaAssets.id, row.mediaAssetId),
            eq(mediaAssets.tenantId, owner.tenantId),
            eq(mediaAssets.userId, owner.userId)
          )
        )
        .limit(1);
      imageUrl = mediaRow?.url ?? null;
    }
    return {
      ...candidate,
      characterId: row.characterId,
      mediaAssetId: row.mediaAssetId,
      imageUrl,
    };
  }

  async recordPortraitCandidateTask(
    params: VerticalDramaCharacterStockOwner & {
      assetLinkId: number;
      taskId: string;
      imageModel: string;
    }
  ): Promise<void> {
    const row = await this.loadOwnedRow(params, params.assetLinkId);
    const candidate = readPortraitCandidatePrivateMetadata(row.metadata);
    if (
      !candidate ||
      row.role !== "portrait_candidate" ||
      candidate.status !== "submitting"
    ) {
      throw new VerticalDramaCharacterStockError(
        "candidate_not_ready",
        "Portrait candidate is not awaiting task submission."
      );
    }
    await db
      .update(verticalDramaCharacterAssets)
      .set({
        metadata: mergePortraitCandidateMetadata(row.metadata, {
          status: "queued" satisfies VerticalDramaPortraitCandidateStatus,
          taskId: params.taskId,
          imageModel: params.imageModel,
        }),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(verticalDramaCharacterAssets.id, params.assetLinkId),
          eq(verticalDramaCharacterAssets.tenantId, params.tenantId),
          eq(verticalDramaCharacterAssets.userId, params.userId),
          eq(verticalDramaCharacterAssets.seriesId, params.seriesId)
        )
      );
  }

  /**
   * Durably fail one portrait-candidate submission — called both from a
   * client-triggered `settlePortraitCandidate` poll AND from the background
   * `reconcileStaleMcpMediaTasks` sweep (`mcpMediaAdapter.ts`) once a task
   * force-fails without a browser tab ever polling it again (2026-07-16
   * stuck-candidate fix, Set A gap 5). Both callers race each other and the
   * task's own hard-timeout/provider-rejection path, so this method is the
   * single idempotency boundary: only a candidate still awaiting its task
   * ("submitting"/"queued") can transition to "failed" here — a candidate
   * that already reached ANY other outcome (completed/selected/superseded,
   * or already failed) is left untouched so this can never downgrade a
   * successful render or double-process the same failure.
   *
   * Classifies `errorMessage` via `isCharacterLockPolicyFailureMessage`
   * (Set A gap 7, server half): a content-policy/safety rejection gets a
   * clear Thai `errorMessage` + `policyRejected: true` the client can key
   * off for a manual-retry affordance; the RAW provider/timeout text is
   * still preserved verbatim in `submissionError` for audit. No character-
   * portrait-candidate soften-authoring path exists (unlike the shot/
   * start-frame paths' `vertical-drama-shot-image-action` skill) — building
   * one is a real new feature, deliberately deferred; see plan.md Set A.
   */
  async markPortraitCandidateSubmissionFailed(
    params: VerticalDramaCharacterStockOwner & {
      assetLinkId: number;
      errorMessage: string;
    }
  ): Promise<void> {
    const row = await this.loadOwnedRow(params, params.assetLinkId);
    const candidate = readPortraitCandidatePrivateMetadata(row.metadata);
    if (!candidate) return;
    if (candidate.status !== "submitting" && candidate.status !== "queued")
      return;
    const rawErrorMessage = params.errorMessage.slice(0, 1000);
    const policyRejected = isCharacterLockPolicyFailureMessage(
      params.errorMessage
    );
    const displayErrorMessage = policyRejected
      ? VD_PORTRAIT_CANDIDATE_POLICY_REJECTED_MESSAGE
      : rawErrorMessage;
    const policyReason = policyRejected
      ? summarizePortraitCandidatePolicyReason(params.errorMessage)
      : undefined;
    await db
      .update(verticalDramaCharacterAssets)
      .set({
        approved: false,
        qcStatus: "failed",
        metadata: {
          ...mergePortraitCandidateMetadata(row.metadata, {
            status: "failed" satisfies VerticalDramaPortraitCandidateStatus,
            submissionError: rawErrorMessage,
            policyRejected,
            errorMessage: displayErrorMessage,
            ...(policyReason ? { policyReason } : {}),
          }),
          state: "rejected" satisfies VerticalDramaCharacterAssetState,
          // WHY: the A-client fix already shipped in parallel
          // (`VerticalDramaCharacterStockPanel.tsx`'s
          // `selectedPortraitCandidateBatches` merge) reads the failure
          // message from the asset-level `rejectionReason` — the field
          // `characterAssetRowToContract` already surfaces — because
          // `portraitCandidate.errorMessage` didn't exist yet when that wave
          // landed. Set BOTH so that already-shipped client code works today
          // without a follow-up client change, while `portraitCandidate.
          // errorMessage`/`policyRejected` remain the precise, future home.
          rejectionReason: displayErrorMessage,
        },
        updatedAt: new Date(),
      })
      .where(eq(verticalDramaCharacterAssets.id, params.assetLinkId));
  }

  async attachGeneratedPortraitCandidate(
    params: VerticalDramaCharacterStockOwner & {
      assetLinkId: number;
      mediaAssetId: number;
    }
  ): Promise<VerticalDramaCharacterAsset> {
    await this.assertMediaAssetAttachable(params, params.mediaAssetId);
    const row = await this.loadOwnedRow(params, params.assetLinkId);
    const candidate = readPortraitCandidatePrivateMetadata(row.metadata);
    if (
      candidate &&
      row.mediaAssetId != null &&
      ["completed", "selected", "superseded"].includes(candidate.status)
    ) {
      return characterAssetRowToContract(row as VerticalDramaCharacterAssetRow);
    }
    if (
      !candidate ||
      row.role !== "portrait_candidate" ||
      !["queued", "completed"].includes(candidate.status)
    ) {
      throw new VerticalDramaCharacterStockError(
        "candidate_not_ready",
        "Portrait candidate is not ready to attach a generated image."
      );
    }
    const [updated] = await db
      .update(verticalDramaCharacterAssets)
      .set({
        mediaAssetId: params.mediaAssetId,
        approved: false,
        containsHumanFace: true,
        qcStatus: "pending",
        metadata: {
          ...mergePortraitCandidateMetadata(row.metadata, {
            status: "completed" satisfies VerticalDramaPortraitCandidateStatus,
          }),
          state: "generated" satisfies VerticalDramaCharacterAssetState,
        },
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(verticalDramaCharacterAssets.id, params.assetLinkId),
          eq(verticalDramaCharacterAssets.tenantId, params.tenantId),
          eq(verticalDramaCharacterAssets.userId, params.userId),
          eq(verticalDramaCharacterAssets.seriesId, params.seriesId)
        )
      )
      .returning();
    if (!updated) {
      throw new VerticalDramaCharacterStockError(
        "asset_not_found",
        "Character asset not found"
      );
    }
    return characterAssetRowToContract(
      updated as VerticalDramaCharacterAssetRow
    );
  }

  /** Promote one completed candidate and its private DNA snapshot atomically.
   *
   * This also supports regeneration: an existing ordinary primary portrait is
   * demoted to an approved=false reference row instead of blocking replacement.
   */
  async selectPortraitCandidate(
    params: VerticalDramaCharacterStockOwner & {
      characterId: number;
      assetLinkId: number;
    }
  ): Promise<VerticalDramaCharacterAsset> {
    return db.transaction(async tx => {
      const [chosen] = await tx
        .select()
        .from(verticalDramaCharacterAssets)
        .where(
          and(
            eq(verticalDramaCharacterAssets.id, params.assetLinkId),
            eq(verticalDramaCharacterAssets.tenantId, params.tenantId),
            eq(verticalDramaCharacterAssets.userId, params.userId),
            eq(verticalDramaCharacterAssets.seriesId, params.seriesId),
            eq(verticalDramaCharacterAssets.characterId, params.characterId)
          )
        )
        .for("update")
        .limit(1);
      if (!chosen) {
        throw new VerticalDramaCharacterStockError(
          "asset_not_found",
          "Portrait candidate was not found."
        );
      }
      const candidate = readPortraitCandidatePrivateMetadata(chosen.metadata);
      if (!candidate || chosen.mediaAssetId == null) {
        throw new VerticalDramaCharacterStockError(
          "candidate_not_ready",
          "Portrait candidate has not completed generation."
        );
      }
      if (
        !["completed", "selected", "superseded"].includes(candidate.status) ||
        !["portrait_candidate", "primary_portrait"].includes(chosen.role ?? "")
      ) {
        throw new VerticalDramaCharacterStockError(
          "candidate_not_ready",
          "Portrait candidate is not selectable in its current state."
        );
      }

      if (
        candidate.status === "selected" &&
        chosen.role === "primary_portrait" &&
        chosen.approved
      ) {
        return characterAssetRowToContract(
          chosen as VerticalDramaCharacterAssetRow
        );
      }

      const existingPrimaries = await tx
        .select()
        .from(verticalDramaCharacterAssets)
        .where(
          and(
            eq(verticalDramaCharacterAssets.tenantId, params.tenantId),
            eq(verticalDramaCharacterAssets.userId, params.userId),
            eq(verticalDramaCharacterAssets.seriesId, params.seriesId),
            eq(verticalDramaCharacterAssets.characterId, params.characterId),
            eq(verticalDramaCharacterAssets.role, "primary_portrait"),
            ne(verticalDramaCharacterAssets.id, params.assetLinkId)
          )
        )
        .for("update");
      for (const row of existingPrimaries) {
        const demotedPatch = buildDemotedPrimaryPortraitPatch(row);
        await tx
          .update(verticalDramaCharacterAssets)
          .set({
            // Keep an old manually imported/generated portrait as a
            // primary_portrait reference row. Only the approval/state winner
            // changes, so it remains available for future promotion.
            ...demotedPatch,
            updatedAt: new Date(),
          })
          .where(eq(verticalDramaCharacterAssets.id, row.id));
      }

      const selectedAt = new Date().toISOString();
      const [updated] = await tx
        .update(verticalDramaCharacterAssets)
        .set({
          role: "primary_portrait",
          approved: true,
          qcStatus: "passed",
          metadata: {
            ...mergePortraitCandidateMetadata(chosen.metadata, {
              status: "selected" satisfies VerticalDramaPortraitCandidateStatus,
              selectedAt,
            }),
            state: "approved" satisfies VerticalDramaCharacterAssetState,
          },
          updatedAt: new Date(selectedAt),
        })
        .where(eq(verticalDramaCharacterAssets.id, chosen.id))
        .returning();
      if (!updated) {
        throw new VerticalDramaCharacterStockError(
          "candidate_integrity_error",
          "Unable to select portrait candidate."
        );
      }
      if (candidate.visualBibleSnapshot) {
        const [updatedCharacter] = await tx
          .update(verticalDramaCharacters)
          .set({
            data: sql`jsonb_set(COALESCE(${verticalDramaCharacters.data}, '{}'::jsonb), '{visualBible}', ${JSON.stringify(
              candidate.visualBibleSnapshot
            )}::jsonb, true)`,
            updatedAt: new Date(selectedAt),
          })
          .where(
            and(
              eq(verticalDramaCharacters.id, params.characterId),
              eq(verticalDramaCharacters.tenantId, params.tenantId),
              eq(verticalDramaCharacters.userId, params.userId),
              eq(verticalDramaCharacters.seriesId, params.seriesId)
            )
          )
          .returning({ id: verticalDramaCharacters.id });
        if (!updatedCharacter) {
          throw new VerticalDramaCharacterStockError(
            "candidate_integrity_error",
            "Unable to atomically select portrait candidate and Character DNA."
          );
        }
      }
      return characterAssetRowToContract(
        updated as VerticalDramaCharacterAssetRow
      );
    });
  }

  /**
   * Make ONE of a character's portraits the main image
   * (`planning/vd-character-primary-portrait-control/plan.md`).
   *
   * Every generated portrait, every dropped reference, and every candidate this
   * character has ever had is stored with `role: "primary_portrait"` — so a
   * character accumulates several rows that all claim to be "the" portrait, and
   * which one wins is decided implicitly (newest approved, then newest
   * updated). That is why the panel could show four tiles all labelled
   * "primary portrait" with no way to say which one is actually in use.
   *
   * `approved` is the tiebreaker every consumer already honors first —
   * `getPrimaryPortraitUrl` orders `approved DESC, updatedAt DESC`, and the
   * panel's `resolveCharacterCardPortraitAsset` takes the approved row before
   * any generated one. So making the choice explicit is exactly: approve the
   * chosen row, un-approve its siblings. No role churn, no new column, and
   * nothing downstream needs to learn a new concept.
   *
   * For an asset that belongs to a candidate batch this is the wrong entry
   * point — `selectPortraitCandidate` must run instead, because choosing a
   * candidate also locks the character's DNA snapshot. The router routes
   * between the two; this method rejects candidates rather than silently
   * skipping the DNA write.
   */
  async setPrimaryPortraitAsset(
    params: VerticalDramaCharacterStockOwner & {
      characterId: number;
      assetLinkId: number;
    }
  ): Promise<VerticalDramaCharacterAsset> {
    return db.transaction(async tx => {
      const [chosen] = await tx
        .select()
        .from(verticalDramaCharacterAssets)
        .where(
          and(
            eq(verticalDramaCharacterAssets.id, params.assetLinkId),
            eq(verticalDramaCharacterAssets.tenantId, params.tenantId),
            eq(verticalDramaCharacterAssets.userId, params.userId),
            eq(verticalDramaCharacterAssets.seriesId, params.seriesId),
            eq(verticalDramaCharacterAssets.characterId, params.characterId)
          )
        )
        .for("update")
        .limit(1);
      if (!chosen) {
        throw new VerticalDramaCharacterStockError(
          "asset_not_found",
          "Character asset not found."
        );
      }
      if (chosen.mediaAssetId == null) {
        throw new VerticalDramaCharacterStockError(
          "asset_not_found",
          "Character asset has no attached media and cannot be the main image."
        );
      }
      if (readPortraitCandidatePrivateMetadata(chosen.metadata)) {
        throw new VerticalDramaCharacterStockError(
          "asset_wrong_role",
          "This image is a first-portrait candidate — select it through selectPortraitCandidate so the Character DNA is locked with it."
        );
      }

      const siblings = await tx
        .select()
        .from(verticalDramaCharacterAssets)
        .where(
          and(
            eq(verticalDramaCharacterAssets.tenantId, params.tenantId),
            eq(verticalDramaCharacterAssets.userId, params.userId),
            eq(verticalDramaCharacterAssets.seriesId, params.seriesId),
            eq(verticalDramaCharacterAssets.characterId, params.characterId),
            eq(verticalDramaCharacterAssets.role, "primary_portrait"),
            ne(verticalDramaCharacterAssets.id, params.assetLinkId)
          )
        )
        .for("update");

      const now = new Date();
      for (const sibling of siblings) {
        const siblingState = deriveCharacterAssetState(sibling);
        if (!sibling.approved && siblingState !== "approved") continue;
        // Demote BOTH the column and `metadata.state`. `metadata.state` is not
        // decoration: `deriveCharacterAssetState` returns it in preference to
        // the column, and `linkAsset` stamps every linked image with
        // `state: "approved"` — so clearing only the column left every sibling
        // still REPORTING "approved" to the client, whose
        // `resolveCharacterCardPortraitAsset` then kept picking whichever one
        // happened to come first. Promoting an image visibly did nothing.
        // `"generated"` is the same demotion `selectPortraitCandidate` applies
        // to a superseded candidate, so both paths leave the character in one
        // shape.
        await tx
          .update(verticalDramaCharacterAssets)
          .set({
            approved: false,
            metadata: {
              ...((sibling.metadata as Record<string, unknown> | null) ?? {}),
              state: "generated" satisfies VerticalDramaCharacterAssetState,
            },
            updatedAt: now,
          })
          .where(eq(verticalDramaCharacterAssets.id, sibling.id));
      }

      const [updated] = await tx
        .update(verticalDramaCharacterAssets)
        .set({
          role: "primary_portrait",
          approved: true,
          qcStatus: "passed",
          metadata: {
            ...((chosen.metadata as Record<string, unknown> | null) ?? {}),
            state: "approved" satisfies VerticalDramaCharacterAssetState,
          },
          updatedAt: now,
        })
        .where(eq(verticalDramaCharacterAssets.id, chosen.id))
        .returning();
      if (!updated) {
        throw new VerticalDramaCharacterStockError(
          "asset_not_found",
          "Character asset not found."
        );
      }
      return characterAssetRowToContract(
        updated as VerticalDramaCharacterAssetRow
      );
    });
  }

  /**
   * The character's current identity-lock reference — the `primary_portrait`
   * asset to feed back into the model (as `referenceImageUrls`) whenever
   * generating another image of the same character, so the render is
   * conditioned on the actual face/likeness instead of relying on the text
   * prompt's "no identity drift" instruction alone. Prefers the newest
   * `approved` portrait; falls back to the newest portrait of any state (a
   * just-generated one is auto-approved already, but this stays defensive
   * for pre-auto-approve rows or a rejected-then-not-yet-replaced case).
   */
  async getPrimaryPortraitUrl(
    owner: VerticalDramaCharacterStockOwner,
    characterId: number
  ): Promise<string | null> {
    const [row] = await db
      .select({ url: mediaAssets.originalUrl })
      .from(verticalDramaCharacterAssets)
      .innerJoin(
        mediaAssets,
        and(
          eq(verticalDramaCharacterAssets.mediaAssetId, mediaAssets.id),
          ne(mediaAssets.status, "expired")
        )
      )
      .where(
        and(
          eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
          eq(verticalDramaCharacterAssets.userId, owner.userId),
          eq(verticalDramaCharacterAssets.seriesId, owner.seriesId),
          eq(verticalDramaCharacterAssets.characterId, characterId),
          eq(verticalDramaCharacterAssets.role, "primary_portrait")
        )
      )
      .orderBy(
        desc(verticalDramaCharacterAssets.approved),
        desc(verticalDramaCharacterAssets.updatedAt)
      )
      .limit(1);
    return row?.url ?? null;
  }

  /**
   * Explicit reference-image-picker override (Phase D1,
   * `planning/vertical-drama-reference-picker-outfit-lock/plan.md`): resolve
   * one specific `primary_portrait` asset link by id instead of letting
   * `getPrimaryPortraitUrl` auto-pick the newest approved one. Deliberately
   * scoped to `(tenantId, userId, seriesId)` only — NOT `characterId` — via
   * `loadOwnedRow`, so a variant/twin character can pin its parent's or
   * twin-source's portrait as its own identity-lock reference; tenant/user/
   * series ownership is still fully enforced by `loadOwnedRow`, so a caller
   * can never resolve another tenant's or user's asset this way.
   */
  async getReferenceImageUrlByAssetLinkId(
    owner: VerticalDramaCharacterStockOwner,
    assetLinkId: number
  ): Promise<string> {
    const resolved = await this.getReferenceImageByAssetLinkId(
      owner,
      assetLinkId
    );
    return resolved.url;
  }

  /**
   * Same resolution as {@link getReferenceImageUrlByAssetLinkId} (which now
   * delegates here), but ALSO reports which character row the pinned asset
   * link actually belongs to.
   *
   * That ownership fact is not cosmetic: because this lookup is deliberately
   * scoped to `(tenantId, userId, seriesId)` and NOT `characterId`, a "look"
   * (variant) or twin can legitimately pin its PARENT's portrait as its
   * identity-lock reference — and a borrowed portrait must never be announced
   * downstream as that character's own established likeness
   * (`hasOwnReferenceImage`), or the skill locks the new render's outfit to
   * the parent's outfit. See `ReferencePortraitSource` in
   * `routers/verticalDramaCharacters.ts` for the full contract; the caller
   * compares this `characterId` against its render target to pick between the
   * `"explicit"` and `"inherited"` tiers.
   */
  async getReferenceImageByAssetLinkId(
    owner: VerticalDramaCharacterStockOwner,
    assetLinkId: number,
    purpose: "identity" | "casting" = "identity"
  ): Promise<{ url: string; characterId: number | null }> {
    const row = await this.loadOwnedRow(owner, assetLinkId);
    const allowedCastingReference =
      purpose === "casting" && row.role === "casting_reference";
    if (row.role !== "primary_portrait" && !allowedCastingReference) {
      throw new VerticalDramaCharacterStockError(
        "asset_wrong_role",
        `Character asset ${assetLinkId} is not a primary_portrait or casting_reference (role=${row.role ?? "null"}) and cannot be used as a casting reference image`
      );
    }
    if (row.mediaAssetId == null) {
      throw new VerticalDramaCharacterStockError(
        "asset_not_found",
        "Character asset has no attached media"
      );
    }
    const [mediaRow] = await db
      .select({
        url: mediaAssets.originalUrl,
        status: mediaAssets.status,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, row.mediaAssetId))
      .limit(1);
    if (!mediaRow?.url || mediaRow.status === "expired") {
      throw new VerticalDramaCharacterStockError(
        "asset_not_found",
        "Character asset has no attached media"
      );
    }
    return { url: mediaRow.url, characterId: row.characterId ?? null };
  }

  /** Resolve only this character's own primary portraits for casting. */
  async getCharacterReferenceImageUrls(
    owner: VerticalDramaCharacterStockOwner,
    characterId: number,
    assetLinkIds: readonly number[]
  ): Promise<string[]> {
    const ids = Array.from(
      new Set(assetLinkIds.filter(id => Number.isInteger(id) && id > 0))
    );
    if (ids.length < 1 || ids.length > 6) {
      throw new VerticalDramaCharacterStockError(
        "asset_not_found",
        "Character casting accepts 1-6 reference images."
      );
    }
    const resolved: string[] = [];
    for (const assetLinkId of ids) {
      const reference = await this.getReferenceImageByAssetLinkId(
        owner,
        assetLinkId,
        "casting"
      );
      if (reference.characterId !== characterId) {
        throw new VerticalDramaCharacterStockError(
          "asset_not_found",
          "Reference image does not belong to this character."
        );
      }
      resolved.push(reference.url);
    }
    return resolved;
  }

  /**
   * Same query/ordering as `getPrimaryPortraitUrl` (identity-lock convention:
   * prefers the newest `approved` portrait, falls back to the newest of any
   * state) but selects the `media_assets` row's own id instead of its URL —
   * speaker-aware sub-shots task: lets a caller resolve a per-sub-shot clip's
   * `startFrameAssetId` (a media asset id) directly, without a second
   * URL->id lookup. No schema change (same tables/columns as
   * `getPrimaryPortraitUrl`).
   */
  async getPrimaryPortraitAssetId(
    owner: VerticalDramaCharacterStockOwner,
    characterId: number
  ): Promise<number | null> {
    const [row] = await db
      .select({ id: mediaAssets.id })
      .from(verticalDramaCharacterAssets)
      .innerJoin(
        mediaAssets,
        and(
          eq(verticalDramaCharacterAssets.mediaAssetId, mediaAssets.id),
          ne(mediaAssets.status, "expired")
        )
      )
      .where(
        and(
          eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
          eq(verticalDramaCharacterAssets.userId, owner.userId),
          eq(verticalDramaCharacterAssets.seriesId, owner.seriesId),
          eq(verticalDramaCharacterAssets.characterId, characterId),
          eq(verticalDramaCharacterAssets.role, "primary_portrait")
        )
      )
      .orderBy(
        desc(verticalDramaCharacterAssets.approved),
        desc(verticalDramaCharacterAssets.updatedAt)
      )
      .limit(1);
    return row?.id ?? null;
  }

  /** Resolve an approved angle-pack asset for a declared facing. */
  async getApprovedAngleAssetId(
    owner: VerticalDramaCharacterStockOwner,
    characterId: number,
    desiredFacing?: string
  ): Promise<number | null> {
    const angleRole = desiredFacing
      ? CHARACTER_ANGLE_ROLE_BY_FACING[
          desiredFacing
            .trim()
            .toLowerCase()
            .replace(/[\s-]+/g, "_")
        ]
      : undefined;
    if (!angleRole) return null;
    const [row] = await db
      .select({ id: mediaAssets.id })
      .from(verticalDramaCharacterAssets)
      .innerJoin(
        mediaAssets,
        eq(verticalDramaCharacterAssets.mediaAssetId, mediaAssets.id)
      )
      .where(
        and(
          eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
          eq(verticalDramaCharacterAssets.userId, owner.userId),
          eq(verticalDramaCharacterAssets.seriesId, owner.seriesId),
          eq(verticalDramaCharacterAssets.characterId, characterId),
          eq(verticalDramaCharacterAssets.role, angleRole),
          eq(verticalDramaCharacterAssets.approved, true)
        )
      )
      .orderBy(desc(verticalDramaCharacterAssets.updatedAt))
      .limit(1);
    return row?.id ?? null;
  }

  /**
   * The character's identity-lock reference SET for image generation (F131Z
   * `verticalDramaSeriesCharacterRefV2`, option A —
   * `planning/vertical-drama-character-consistency/research-2026-07-09.md`):
   * the primary portrait (via `getPrimaryPortraitUrl` — reused verbatim, so
   * its ordering/selection semantics are NOT duplicated or reimplemented
   * here) and, when `opts.includeSheet` is true, the best available
   * `character_sheet_turnaround`/`character_sheet_full` asset
   * (`pickBestCharacterSheetAsset`) appended after it — a second,
   * differently-posed reference of the SAME character that gives the image
   * model more identity signal than a single portrait alone (zero provider
   * cost; reuses stock the character-sheet flow already generates/imports).
   *
   * Order is always [portrait, sheet] — never [sheet, portrait] — never more
   * than 2 entries. A caller merging several characters' reference sets
   * relies on this fixed per-character order to re-interleave into
   * "all portraits, then all sheets" (see `resolveShotCharacterReferenceUrls`
   * in `verticalDramaEpisodes.ts`).
   *
   * Falls back to portrait-only when the character has no sheet asset yet
   * (older characters predating the sheet flow, or `opts.includeSheet` is
   * false) — documented risk, not a bug (research doc's option-A risk
   * column). Falls back to an empty array when neither exists.
   */
  async getCharacterReferenceUrls(
    owner: VerticalDramaCharacterStockOwner,
    characterId: number,
    opts: { includeSheet: boolean; desiredFacing?: string }
  ): Promise<string[]> {
    const portraitUrl = await this.getPrimaryPortraitUrl(owner, characterId);
    const urls: string[] = portraitUrl ? [portraitUrl] : [];
    if (!opts.includeSheet) return urls;

    const angleRole = opts.desiredFacing
      ? CHARACTER_ANGLE_ROLE_BY_FACING[opts.desiredFacing]
      : undefined;
    if (angleRole) {
      const [angleRow] = await db
        .select({ url: mediaAssets.originalUrl })
        .from(verticalDramaCharacterAssets)
        .innerJoin(
          mediaAssets,
          eq(verticalDramaCharacterAssets.mediaAssetId, mediaAssets.id)
        )
        .where(
          and(
            eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
            eq(verticalDramaCharacterAssets.userId, owner.userId),
            eq(verticalDramaCharacterAssets.seriesId, owner.seriesId),
            eq(verticalDramaCharacterAssets.characterId, characterId),
            eq(verticalDramaCharacterAssets.role, angleRole),
            eq(verticalDramaCharacterAssets.approved, true)
          )
        )
        .orderBy(desc(verticalDramaCharacterAssets.updatedAt))
        .limit(1);
      if (angleRow?.url && !urls.includes(angleRow.url))
        return [angleRow.url, ...urls];
    }

    const sheetRows: CharacterSheetAssetRow[] = await db
      .select({
        url: mediaAssets.originalUrl,
        role: verticalDramaCharacterAssets.role,
        approved: verticalDramaCharacterAssets.approved,
        updatedAt: verticalDramaCharacterAssets.updatedAt,
      })
      .from(verticalDramaCharacterAssets)
      .innerJoin(
        mediaAssets,
        eq(verticalDramaCharacterAssets.mediaAssetId, mediaAssets.id)
      )
      .where(
        and(
          eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
          eq(verticalDramaCharacterAssets.userId, owner.userId),
          eq(verticalDramaCharacterAssets.seriesId, owner.seriesId),
          eq(verticalDramaCharacterAssets.characterId, characterId),
          inArray(verticalDramaCharacterAssets.role, CHARACTER_SHEET_ROLES)
        )
      );
    const bestSheet = pickBestCharacterSheetAsset(
      sheetRows.filter((row): row is CharacterSheetAssetRow & { url: string } =>
        Boolean(row.url)
      )
    );
    if (bestSheet && !urls.includes(bestSheet.url)) urls.push(bestSheet.url);
    return urls;
  }

  /**
   * Link a new character/product reference asset into the durable stock. The
   * `media_assets` row (when provided) is validated for tenant+user ownership
   * and non-deleted status before insert (cross-tenant/deleted are rejected).
   *
   * Auto-approved on entry (product decision, 2026-07-04): a manual
   * approve-before-use step turned out to have no downstream consumer (no
   * other service checked `approved` before this), so every new link — from
   * either the generate or the import/drag-drop path — starts directly in
   * `approved`. `reject` is still available immediately after for
   * corrections, and assets can still cycle back through `stale` ->
   * `approved` later (e.g. after the character's identity anchors change),
   * so the approve action itself is kept in the state machine and UI.
   *
   * IDEMPOTENT on `(seriesId, characterId, mediaAssetId)` (bug repro
   * 2026-07-06, series 4 คุณหญิงเบญจวรรณ): re-linking the same media asset to
   * the same character — e.g. dragging a reference tile the panel already
   * shows onto the character card to "set as portrait" — previously always
   * INSERTed a new row, so the panel ended up showing two tiles for the same
   * image under different `role`/state (one "approved", one
   * "primary_portrait"). There is no DB unique constraint for this (avoided a
   * migration per the incident plan); this query-first-then-branch guard is
   * the service-level substitute: an existing link for the same
   * (seriesId, characterId, mediaAssetId) tuple is UPDATEd in place (new
   * role/source/state/metadata applied on top of it) instead of inserting a
   * sibling row. `characterId`/`mediaAssetId` both null (or either null) never
   * match an existing row via `and(eq(...))`'s null semantics, so this only
   * dedupes real character+asset pairs — never collapses distinct "browse
   * only" or product-reference rows that happen to share nulls.
   */
  async linkAsset(
    params: LinkCharacterAssetParams
  ): Promise<VerticalDramaCharacterAsset> {
    const approvalRequired = params.approvalRequired === true;
    const nextState: VerticalDramaCharacterAssetState = approvalRequired
      ? "generated"
      : "approved";
    if (params.mediaAssetId != null) {
      await this.assertMediaAssetAttachable(params, params.mediaAssetId);
    }

    return db.transaction(async tx => {
      let existing: VerticalDramaCharacterAssetRow | undefined;
      if (params.characterId != null && params.mediaAssetId != null) {
        [existing] = await tx
          .select()
          .from(verticalDramaCharacterAssets)
          .where(
            and(
              eq(verticalDramaCharacterAssets.tenantId, params.tenantId),
              eq(verticalDramaCharacterAssets.userId, params.userId),
              eq(verticalDramaCharacterAssets.seriesId, params.seriesId),
              eq(verticalDramaCharacterAssets.characterId, params.characterId),
              eq(verticalDramaCharacterAssets.mediaAssetId, params.mediaAssetId)
            )
          )
          .limit(1);
      }

      // A generated/imported portrait is linked only after its provider task
      // has completed. At that point it becomes the new current primary, while
      // every older primary remains in history but is no longer eligible for
      // auto-reference resolution. Keep this transition in the same DB
      // transaction as the insert/update so concurrent completions cannot
      // leave multiple approved primary portraits behind.
      if (
        params.characterId != null &&
        params.mediaAssetId != null &&
        params.role === "primary_portrait" &&
        !approvalRequired
      ) {
        const siblings = await tx
          .select()
          .from(verticalDramaCharacterAssets)
          .where(
            and(
              eq(verticalDramaCharacterAssets.tenantId, params.tenantId),
              eq(verticalDramaCharacterAssets.userId, params.userId),
              eq(verticalDramaCharacterAssets.seriesId, params.seriesId),
              eq(verticalDramaCharacterAssets.characterId, params.characterId),
              eq(verticalDramaCharacterAssets.role, "primary_portrait")
            )
          )
          .for("update");
        const now = new Date();
        for (const sibling of siblings) {
          if (sibling.id === existing?.id) continue;
          if (deriveCharacterAssetState(sibling) !== "approved") continue;
          await tx
            .update(verticalDramaCharacterAssets)
            .set({
              approved: false,
              metadata: {
                ...((sibling.metadata as Record<string, unknown> | null) ?? {}),
                state: "generated" satisfies VerticalDramaCharacterAssetState,
              },
              updatedAt: now,
            })
            .where(eq(verticalDramaCharacterAssets.id, sibling.id));
        }
      }

      if (existing) {
        const meta: Record<string, unknown> = {
          ...((existing.metadata as Record<string, unknown> | null) ?? {}),
          ...(params.metadata ?? {}),
          state: nextState,
          source: params.source,
        };
        const [updated] = await tx
          .update(verticalDramaCharacterAssets)
          .set({
            assetType: params.assetType,
            role: params.role ?? existing.role,
            approved: !approvalRequired,
            containsHumanFace:
              params.containsHumanFace ?? existing.containsHumanFace,
            checksumSha256: params.checksumSha256 ?? existing.checksumSha256,
            metadata: meta,
            updatedAt: new Date(),
          })
          .where(eq(verticalDramaCharacterAssets.id, existing.id))
          .returning();
        return characterAssetRowToContract(
          updated as VerticalDramaCharacterAssetRow
        );
      }

      const [row] = await tx
        .insert(verticalDramaCharacterAssets)
        .values({
          tenantId: params.tenantId,
          userId: params.userId,
          seriesId: params.seriesId,
          characterId: params.characterId ?? null,
          mediaAssetId: params.mediaAssetId ?? null,
          assetType: params.assetType,
          role: params.role ?? null,
          approved: !approvalRequired,
          containsHumanFace: params.containsHumanFace ?? null,
          qcStatus: "pending",
          checksumSha256: params.checksumSha256 ?? null,
          metadata: {
            ...(params.metadata ?? {}),
            state: nextState,
            source: params.source,
          },
        } as typeof verticalDramaCharacterAssets.$inferInsert)
        .returning();
      return characterAssetRowToContract(row as VerticalDramaCharacterAssetRow);
    });
  }

  private async loadOwnedRow(
    owner: VerticalDramaCharacterStockOwner,
    assetLinkId: number
  ): Promise<VerticalDramaCharacterAssetRow> {
    const [row] = await db
      .select()
      .from(verticalDramaCharacterAssets)
      .where(
        and(
          eq(verticalDramaCharacterAssets.id, assetLinkId),
          eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
          eq(verticalDramaCharacterAssets.userId, owner.userId),
          eq(verticalDramaCharacterAssets.seriesId, owner.seriesId)
        )
      )
      .limit(1);
    if (!row) {
      throw new VerticalDramaCharacterStockError(
        "asset_not_found",
        "Character asset not found"
      );
    }
    return row;
  }

  /**
   * Apply a lifecycle transition (draft -> generated/imported -> approved /
   * rejected / stale). Illegal transitions throw. Approval requires an explicit
   * `to: "approved"` call — the state machine forbids skipping review.
   */
  async transition(
    params: TransitionCharacterAssetParams
  ): Promise<VerticalDramaCharacterAsset> {
    const row = await this.loadOwnedRow(params, params.assetLinkId);
    const from = deriveCharacterAssetState(row);
    if (!canTransitionCharacterAssetState(from, params.to)) {
      throw new VerticalDramaCharacterStockError(
        "illegal_state_transition",
        `illegal_character_asset_transition: ${from} -> ${params.to}`
      );
    }
    const next = transitionCharacterAssetState(from, params.to);
    const meta: Record<string, unknown> = {
      ...((row.metadata as Record<string, unknown> | null) ?? {}),
      state: next,
    };
    if (params.rejectionReason != null)
      meta.rejectionReason = params.rejectionReason;
    const [updated] = await db
      .update(verticalDramaCharacterAssets)
      .set({
        approved: next === "approved",
        qcStatus:
          next === "rejected"
            ? "failed"
            : next === "approved"
              ? "passed"
              : row.qcStatus,
        metadata: meta,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(verticalDramaCharacterAssets.id, params.assetLinkId),
          eq(verticalDramaCharacterAssets.tenantId, params.tenantId),
          eq(verticalDramaCharacterAssets.userId, params.userId)
        )
      )
      .returning();
    return characterAssetRowToContract(
      updated as VerticalDramaCharacterAssetRow
    );
  }

  /** Mark a set of approved references stale (e.g. after an identity change). */
  async markStale(
    owner: VerticalDramaCharacterStockOwner,
    assetLinkIds: number[]
  ): Promise<number> {
    if (assetLinkIds.length === 0) return 0;
    const rows = await db
      .select()
      .from(verticalDramaCharacterAssets)
      .where(
        and(
          eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
          eq(verticalDramaCharacterAssets.userId, owner.userId),
          eq(verticalDramaCharacterAssets.seriesId, owner.seriesId),
          inArray(verticalDramaCharacterAssets.id, assetLinkIds)
        )
      );
    let count = 0;
    for (const row of rows) {
      const from = deriveCharacterAssetState(row);
      if (!canTransitionCharacterAssetState(from, "stale")) continue;
      const meta = {
        ...((row.metadata as Record<string, unknown> | null) ?? {}),
        state: "stale",
      };
      await db
        .update(verticalDramaCharacterAssets)
        .set({ metadata: meta, updatedAt: new Date() })
        .where(eq(verticalDramaCharacterAssets.id, row.id));
      count += 1;
    }
    return count;
  }

  /**
   * Permanently unlink a reference asset from a character's stock (product
   * decision, 2026-07-05: character references are a personal library, not
   * narrative content — "generate/import = add, unwanted = delete" is the
   * expected model, replacing the approve/reject/stale QC workflow that
   * carried over from the episode-shot review system but didn't fit here).
   * Only removes the `verticalDramaCharacterAssets` link row — the
   * underlying `media_assets` row is left untouched (it may still be
   * referenced from Media History/Library independent of this character).
   */
  async deleteAsset(
    owner: VerticalDramaCharacterStockOwner,
    assetLinkId: number
  ): Promise<void> {
    await this.loadOwnedRow(owner, assetLinkId);
    await db
      .delete(verticalDramaCharacterAssets)
      .where(
        and(
          eq(verticalDramaCharacterAssets.id, assetLinkId),
          eq(verticalDramaCharacterAssets.tenantId, owner.tenantId),
          eq(verticalDramaCharacterAssets.userId, owner.userId),
          eq(verticalDramaCharacterAssets.seriesId, owner.seriesId)
        )
      );
  }
}

/** Shared singleton. */
export const verticalDramaCharacterStockService =
  new VerticalDramaCharacterStockService();
