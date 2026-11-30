import {
  buildProductionStableHash,
} from "../../shared/mediaProduction";
import {
  STAGED_PLANNING_ARCHITECTURE,
  type HumanApprovalCheckpointV1,
  type StagedCheckpointApprovalExpectationV1,
  type StagedSequentialStoryboardMetadataV1,
} from "@shared/marketplaceAutoReview/stagedContracts";
import { getStagedProductFidelity } from "@shared/marketplaceAutoReview/stagedProductFidelity";
import {
  buildStagedOperationEnvelope,
  transitionStagedCheckpoint,
  updateStagedCheckpointById,
  type StagedCheckpointMutation,
} from "./marketplaceAutoReviewStagedCheckpointService";

export type StagedCheckpointSafeProjection = Pick<
  HumanApprovalCheckpointV1,
  | "checkpointId"
  | "kind"
  | "scope"
  | "shotId"
  | "state"
  | "revision"
  | "contentHash"
  | "approvedHash"
  | "approvedByUserId"
  | "approvedAt"
  | "consumedAt"
  | "rejectionReasonCode"
  | "estimatedCredits"
  | "approvedModel"
  | "approvedProvider"
  | "approvedSafetyVerdict"
  | "approvedReferenceManifestHash"
> & { consumed: boolean; adherenceWarnings?: string[] };

export type StagedCheckpointMutationResult =
  | {
      ok: true;
      metadata: StagedSequentialStoryboardMetadataV1;
      checkpoint: HumanApprovalCheckpointV1;
      operation: ReturnType<typeof buildStagedOperationEnvelope>;
    }
  | { ok: false; reasonCode: string };

export function stagedMetadataStateDigest(
  metadata: StagedSequentialStoryboardMetadataV1
): string {
  return buildProductionStableHash({
    planningArchitecture: metadata.planningArchitecture,
    planningArchitectureVersion: metadata.planningArchitectureVersion,
    planReview: metadata.planReview,
    stagedSequentialStoryboard: metadata.stagedSequentialStoryboard,
  });
}

export function projectStagedCheckpoints(
  checkpoints: HumanApprovalCheckpointV1[]
): StagedCheckpointSafeProjection[] {
  return checkpoints.map(checkpoint => ({
    checkpointId: checkpoint.checkpointId,
    kind: checkpoint.kind,
    scope: checkpoint.scope,
    shotId: checkpoint.shotId,
    state: checkpoint.state,
    revision: checkpoint.revision,
    contentHash: checkpoint.contentHash,
    approvedHash: checkpoint.approvedHash,
    approvedByUserId: checkpoint.approvedByUserId,
    approvedAt: checkpoint.approvedAt,
    consumedAt: checkpoint.consumedAt,
    rejectionReasonCode: checkpoint.rejectionReasonCode,
    estimatedCredits: checkpoint.estimatedCredits,
    approvedModel: checkpoint.approvedModel,
    approvedProvider: checkpoint.approvedProvider,
    approvedSafetyVerdict: checkpoint.approvedSafetyVerdict,
    approvedReferenceManifestHash: checkpoint.approvedReferenceManifestHash,
    consumed: Boolean(checkpoint.consumedAt || checkpoint.consumedByOperationId),
    adherenceWarnings: (checkpoint as { adherenceWarnings?: string[] }).adherenceWarnings ?? undefined,
  }));
}

export function mutateStagedCheckpointMetadata(input: {
  metadata: StagedSequentialStoryboardMetadataV1;
  checkpointId: string;
  expectedStateDigest: string;
  operationId: string;
  mutation: StagedCheckpointMutation;
}): StagedCheckpointMutationResult {
  if (input.metadata.planningArchitecture !== STAGED_PLANNING_ARCHITECTURE) {
    return { ok: false, reasonCode: "staged_wrong_architecture" };
  }
  const currentDigest = stagedMetadataStateDigest(input.metadata);
  if (currentDigest !== input.expectedStateDigest) {
    return { ok: false, reasonCode: "staged_state_drift" };
  }
  if (input.mutation.type === "approve") {
    const checkpoint = input.metadata.stagedSequentialStoryboard.reviewCheckpoints.find(
      item => item.checkpointId === input.checkpointId && item.kind === "image_result"
    );
    const shot = checkpoint && input.metadata.stagedSequentialStoryboard.shots.find(item => item.shotId === checkpoint.shotId);
    if (getStagedProductFidelity(shot)?.verdict === "mismatch") {
      return { ok: false, reasonCode: "staged_product_fidelity_review_required" };
    }
  }
  const result = updateStagedCheckpointById(
    input.metadata.stagedSequentialStoryboard.reviewCheckpoints,
    input.checkpointId,
    input.mutation
  );
  if (!result.ok) return result;
  const shots =
    input.mutation.type === "approve" &&
    result.checkpoint.kind === "image_result"
      ? input.metadata.stagedSequentialStoryboard.shots.map(shot =>
          shot.shotId === result.checkpoint.shotId
            ? { ...shot, state: "image_result_approved" as const }
            : shot
        )
      : input.metadata.stagedSequentialStoryboard.shots;
  const metadata: StagedSequentialStoryboardMetadataV1 = {
    ...input.metadata,
    planReview: {
      ...input.metadata.planReview,
      lastOperationId: input.operationId,
    },
    stagedSequentialStoryboard: {
      ...input.metadata.stagedSequentialStoryboard,
      shots,
      reviewCheckpoints: result.checkpoints,
    },
  };
  return {
    ok: true,
    metadata,
    checkpoint: result.checkpoint,
    operation: buildStagedOperationEnvelope({
      operationId: input.operationId,
      runId: "metadata-only",
      stateDigest: stagedMetadataStateDigest(metadata),
      planRevision: metadata.stagedSequentialStoryboard.planRevision,
    }),
  };
}

export function buildCheckpointApprovalMutation(input: {
  expected: StagedCheckpointApprovalExpectationV1;
  userId: number;
  approvedAt: string;
}): StagedCheckpointMutation {
  return {
    type: "approve",
    expected: input.expected,
    userId: input.userId,
    approvedAt: input.approvedAt,
  };
}
