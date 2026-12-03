import { getStagedProductFidelity } from "@shared/marketplaceAutoReview/stagedProductFidelity";

type ShotMedia = {
  shotId: number;
  imageArtifactHash?: string | null;
  imageArtifactUrl?: string | null;
  videoArtifactHash?: string | null;
  videoArtifactUrl?: string | null;
  productFidelity?: unknown;
};

type ResultCheckpoint = {
  shotId?: number | null;
  kind: string;
  state: string;
  revision: number;
  contentHash: string;
};

export function chooseMarketplaceBasicVideoSources(input: {
  orderedShotIds: number[];
  clips: readonly ShotMedia[];
  checkpoints: readonly ResultCheckpoint[];
  primaryProductUrl: string | null;
}) {
  if (!input.orderedShotIds.length) return null;
  const clips = new Map(input.clips.map(clip => [clip.shotId, clip]));
  const videoClipUrls: string[] = [];
  const fallbackImageUrls: Record<number, string> = {};
  for (const shotId of input.orderedShotIds) {
    const clip = clips.get(shotId);
    const fidelity = getStagedProductFidelity(clip);
    const approved = (kind: string, mediaHash?: string | null) => {
      if (!mediaHash) return false;
      const checkpoint = input.checkpoints.filter(item =>
        item.shotId === shotId && item.kind === kind && item.state !== "superseded"
      ).sort((left, right) => right.revision - left.revision)[0];
      return checkpoint?.state === "approved" && checkpoint.contentHash === mediaHash;
    };
    const videoUrl = clip?.videoArtifactUrl?.trim();
    if (videoUrl && fidelity?.verdict !== "mismatch" && approved("video_result", clip?.videoArtifactHash)) {
      videoClipUrls.push(videoUrl);
      continue;
    }
    const imageUrl = fidelity?.verdict === "matched" && approved("image_result", clip?.imageArtifactHash)
      ? clip?.imageArtifactUrl?.trim()
      : null;
    const fallback = imageUrl || input.primaryProductUrl;
    if (!fallback) return null;
    fallbackImageUrls[shotId] = fallback;
    videoClipUrls.push("");
  }
  return { videoClipUrls, fallbackImageUrls };
}

export function shouldQueueMarketplaceBasicVideo(input: {
  enabled: unknown;
  runStatus: string;
  outputMode: string;
  continuationStatus: unknown;
  continuationStage: unknown;
  renderJobId: unknown;
}) {
  return input.enabled === true &&
    input.outputMode === "full_video" &&
    !["completed", "failed", "cancelled"].includes(input.runStatus) &&
    !input.renderJobId &&
    (
      (input.continuationStatus === "completed" && input.continuationStage === "complete") ||
      (input.continuationStatus === "paused_error" &&
        ["images", "speaker_matching", "video_prompts"].includes(String(input.continuationStage)))
    );
}
