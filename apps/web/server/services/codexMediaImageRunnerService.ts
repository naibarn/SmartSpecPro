import { and, eq, gt, isNull, or } from "drizzle-orm";

import { runnerNodes } from "../../drizzle/schema";
import { getDb } from "../db";
import { getCachedRunnerControlPlaneOrigin } from "./appRuntimeConfig";
import { normalizeControlPlaneOrigin } from "./runnerContracts";

export type ReadyCodexMediaImageRunner = {
  runnerId: string;
  runnerSessionId: string;
  capabilitySnapshotId: string;
  capabilitySnapshotRevision: string;
  authorizationEvidenceRef: string;
  adapterVersion?: string;
};

const REQUIRED_MEDIA_IMAGE_CONTRACT = "codex-media-image-v1";

function readyCodexTool(snapshot: Record<string, unknown>): Record<string, unknown> | null {
  const capabilities = Array.isArray(snapshot.capabilities)
    ? snapshot.capabilities.filter((value): value is string => typeof value === "string")
    : [];
  const inventory = Array.isArray(snapshot.toolInventory) ? snapshot.toolInventory : [];
  for (const rawTool of inventory) {
    if (!rawTool || typeof rawTool !== "object" || Array.isArray(rawTool)) continue;
    const tool = rawTool as Record<string, unknown>;
    const toolId = typeof tool.toolId === "string" ? tool.toolId : "";
    if (
      tool.adapterId === "codex.v1" &&
      toolId &&
      capabilities.includes(`tool.execute.${toolId}`) &&
      tool.installState === "installed" &&
      tool.configurationState === "configured" &&
      tool.authState === "authenticated" &&
      tool.healthState === "healthy" &&
      tool.availabilityState === "available" &&
      tool.trustState === "ready" &&
      tool.versionProbeState === "passed" &&
      tool.taskProbeState === "passed" &&
      typeof tool.taskProbeEvidenceRef === "string" &&
      tool.taskProbeEvidenceRef.trim() &&
      typeof tool.authorizationEvidenceRef === "string" &&
      tool.authorizationEvidenceRef.trim()
    ) return tool;
  }
  return null;
}

export async function getReadyCodexMediaImageRunner(input: {
  tenantId: string;
  userId: number;
  now?: Date;
}): Promise<ReadyCodexMediaImageRunner | null> {
  const tenantId = input.tenantId.trim();
  if (!tenantId || !Number.isSafeInteger(input.userId) || input.userId <= 0) return null;
  const db = await getDb();
  const now = input.now ?? new Date();
  const recentAfter = new Date(now.getTime() - 5 * 60 * 1000);
  let expectedOrigin: string;
  try {
    expectedOrigin = normalizeControlPlaneOrigin(getCachedRunnerControlPlaneOrigin());
  } catch {
    return null;
  }
  const rows = await db
    .select({
      runnerId: runnerNodes.runnerId,
      ownerUserId: runnerNodes.ownerUserId,
      trustState: runnerNodes.trustState,
      status: runnerNodes.status,
      activeSessionId: runnerNodes.activeSessionId,
      lastSeenAt: runnerNodes.lastSeenAt,
      snapshotExpiresAt: runnerNodes.snapshotExpiresAt,
      currentSnapshotRevision: runnerNodes.currentSnapshotRevision,
      currentSnapshotJson: runnerNodes.currentSnapshotJson,
      revokedAt: runnerNodes.revokedAt,
    })
    .from(runnerNodes)
    .where(and(
      eq(runnerNodes.tenantId, tenantId),
      eq(runnerNodes.trustState, "trusted"),
      eq(runnerNodes.status, "online"),
      isNull(runnerNodes.revokedAt),
      gt(runnerNodes.lastSeenAt, recentAfter),
      gt(runnerNodes.snapshotExpiresAt, now),
      or(isNull(runnerNodes.ownerUserId), eq(runnerNodes.ownerUserId, input.userId)),
    ))
    .limit(20);

  const eligible: ReadyCodexMediaImageRunner[] = [];
  for (const row of rows) {
    const snapshot = row.currentSnapshotJson;
    const sessionId = row.activeSessionId?.trim();
    if (!snapshot || !sessionId || snapshot.runnerSessionId !== sessionId) continue;
    const supportedMediaImageContracts = Array.isArray(snapshot.supportedMediaImageContracts)
      ? snapshot.supportedMediaImageContracts.filter((value): value is string => typeof value === "string")
      : [];
    if (!supportedMediaImageContracts.includes(REQUIRED_MEDIA_IMAGE_CONTRACT)) continue;
    if (snapshot.controlPlaneOrigin !== expectedOrigin) continue;
    const snapshotId = typeof snapshot.capabilitySnapshotId === "string"
      ? snapshot.capabilitySnapshotId.trim()
      : "";
    const revision = row.currentSnapshotRevision?.trim() ||
      (typeof snapshot.revision === "string" ? snapshot.revision.trim() : "");
    if (!snapshotId || !revision) continue;
    const tool = readyCodexTool(snapshot);
    if (!tool) continue;
    eligible.push({
      runnerId: row.runnerId,
      runnerSessionId: sessionId,
      capabilitySnapshotId: snapshotId,
      capabilitySnapshotRevision: revision,
      authorizationEvidenceRef: String(tool.authorizationEvidenceRef),
      ...(typeof tool.adapterVersion === "string" && tool.adapterVersion.trim()
        ? { adapterVersion: tool.adapterVersion.trim() }
        : {}),
    });
  }
  // A request must bind to one unambiguous current Runner session.
  return eligible.length === 1 ? eligible[0] : null;
}
