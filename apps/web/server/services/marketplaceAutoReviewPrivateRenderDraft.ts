import { parseManagedMediaUrl } from "./managedMediaAccessService";

const storageProxy = "/api/storage/files/";

type ArtifactReceipt = {
  id: string;
  workerJobId: string;
  storageRef: string;
  metadataJson: Record<string, unknown>;
};

type PrivateRenderDraft = {
  jobId: string;
  artifactId: string;
  checksumSha256: string;
  outputUrl: string;
  reasonCode: string;
};

export async function probeMarketplacePrivateRenderArtifact(input: {
  receipt: ArtifactReceipt | undefined;
  jobId: string;
  storageRef: string;
  head: (key: string) => Promise<{ contentType?: string; contentLength?: number } | null>;
}) {
  const { receipt, jobId, storageRef } = input;
  if (!receipt || receipt.workerJobId !== jobId || receipt.storageRef !== storageRef) {
    return null;
  }
  const checksumSha256 = String(receipt.metadataJson.checksumSha256 ?? "").toLowerCase();
  const sizeBytes = Number(receipt.metadataJson.sizeBytes);
  const outputUrl = storageProxy + storageRef.split("/").map(encodeURIComponent).join("/");
  if (
    parseManagedMediaUrl(outputUrl)?.key !== storageRef ||
    !storageRef.endsWith(".mp4") ||
    !/^[a-f0-9]{64}$/.test(checksumSha256) ||
    !Number.isSafeInteger(sizeBytes) ||
    sizeBytes < 1 ||
    receipt.metadataJson.contentType !== "video/mp4"
  ) {
    return null;
  }
  const stored = await input.head(storageRef);
  if (
    stored?.contentLength !== sizeBytes ||
    !["video/mp4", "application/octet-stream"].includes(stored.contentType ?? "")
  ) {
    return null;
  }
  return { artifactId: receipt.id, checksumSha256, sizeBytes, outputUrl };
}

export function readMarketplacePrivateRenderDraft(
  value: unknown,
  currentJobId: string,
): PrivateRenderDraft | null {
  if (!value || typeof value !== "object" || !currentJobId) return null;
  const draft = value as Partial<PrivateRenderDraft>;
  const managed = parseManagedMediaUrl(draft.outputUrl);
  if (
    draft.jobId !== currentJobId ||
    !draft.artifactId ||
    typeof draft.checksumSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(draft.checksumSha256) ||
    managed?.kind !== "storage" ||
    !managed.key.startsWith("worker-artifacts/") ||
    !managed.key.split("/").slice(0, -1).includes(currentJobId) ||
    !draft.reasonCode
  ) {
    return null;
  }
  return {
    jobId: currentJobId,
    artifactId: draft.artifactId,
    checksumSha256: draft.checksumSha256,
    outputUrl: draft.outputUrl!,
    reasonCode: draft.reasonCode,
  };
}
