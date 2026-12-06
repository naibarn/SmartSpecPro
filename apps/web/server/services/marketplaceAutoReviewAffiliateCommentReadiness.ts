const SECOND = 1_000;
const MINUTE = 60 * SECOND;

export const AFFILIATE_COMMENT_MINIMUM_SETTLE_MS = 5 * MINUTE;
export const AFFILIATE_COMMENT_STABLE_READ_INTERVAL_MS = MINUTE;
export const AFFILIATE_COMMENT_MAX_WAIT_MS = 6 * 60 * MINUTE;
export const AFFILIATE_COMMENT_PHOTO_POST_MINIMUM_SETTLE_MS = SECOND;

export type AffiliateCommentFormat = "reels" | "photo_post";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function nonempty(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function affiliateCommentDueAt(
  scheduledAt: Date | null,
  publishedAt: Date,
  format: AffiliateCommentFormat = "reels",
): Date {
  const latestTime = Math.max(scheduledAt?.getTime() ?? 0, publishedAt.getTime());
  const settleMs = format === "photo_post"
    ? AFFILIATE_COMMENT_PHOTO_POST_MINIMUM_SETTLE_MS
    : AFFILIATE_COMMENT_MINIMUM_SETTLE_MS;
  return new Date(latestTime + settleMs);
}

/**
 * Meta's finish response only confirms that it accepted a publish request.
 * The provider must independently confirm publication and completed encoding
 * before the follow-up worker proceeds to its stable-read interval.
 */
export function isFacebookReelReadyForAffiliateComment(input: {
  status: unknown;
  finishResponse: unknown;
}): boolean {
  const status = record(input.status);
  const finishResponse = record(input.finishResponse);
  const publishingPhase = record(status.publishing_phase);
  const hasPostId = Boolean(
    nonempty(status.post_id) ??
    nonempty(finishResponse.post_id) ??
    nonempty(finishResponse.postId) ??
    nonempty(status.id),
  );
  const processingProgress = Number(status.processing_progress);
  const videoStatus = String(status.video_status ?? "").toLowerCase();
  const processingComplete = (videoStatus === "ready" || videoStatus === "published") &&
    (!Number.isFinite(processingProgress) || processingProgress >= 100);
  const publishConfirmed = videoStatus === "published" ||
    status.status === "published" ||
    publishingPhase.publish_status === "published";

  return hasPostId && publishConfirmed && processingComplete;
}

export function isReadinessStable(readySince: Date | null, now: Date): boolean {
  return readySince !== null &&
    now.getTime() - readySince.getTime() >= AFFILIATE_COMMENT_STABLE_READ_INTERVAL_MS;
}

export type AffiliateCommentFollowupDecision = {
  action: "wait" | "post_comment" | "needs_user_action";
  nextCheckAt: Date | null;
  readySince: Date | null;
};

export function decideAffiliateCommentFollowup(input: {
  format?: AffiliateCommentFormat;
  now: Date;
  scheduledAt: Date | null;
  publishedAt: Date;
  startedAt: Date;
  readySince: Date | null;
  attempt: number;
  providerReady: boolean;
}): AffiliateCommentFollowupDecision {
  const format = input.format ?? "reels";
  const minimumDueAt = affiliateCommentDueAt(input.scheduledAt, input.publishedAt, format);
  if (input.now.getTime() < minimumDueAt.getTime()) {
    return { action: "wait", nextCheckAt: minimumDueAt, readySince: null };
  }

  if (!input.providerReady) {
    if (input.now.getTime() - input.startedAt.getTime() >= AFFILIATE_COMMENT_MAX_WAIT_MS) {
      return { action: "needs_user_action", nextCheckAt: null, readySince: null };
    }
    return {
      action: "wait",
      nextCheckAt: new Date(input.now.getTime() + affiliateCommentPollDelayMs(input.attempt)),
      readySince: null,
    };
  }

  if (format === "photo_post") {
    return { action: "post_comment", nextCheckAt: null, readySince: null };
  }

  if (!input.readySince) {
    return {
      action: "wait",
      nextCheckAt: new Date(input.now.getTime() + AFFILIATE_COMMENT_STABLE_READ_INTERVAL_MS),
      readySince: input.now,
    };
  }
  if (!isReadinessStable(input.readySince, input.now)) {
    return {
      action: "wait",
      nextCheckAt: new Date(input.readySince.getTime() + AFFILIATE_COMMENT_STABLE_READ_INTERVAL_MS),
      readySince: input.readySince,
    };
  }
  return { action: "post_comment", nextCheckAt: null, readySince: input.readySince };
}

export function affiliateCommentPollDelayMs(attempt: number): number {
  if (!Number.isSafeInteger(attempt) || attempt < 0) throw new Error("AFFILIATE_COMMENT_ATTEMPT_INVALID");
  if (attempt <= 1) return 30 * SECOND;
  if (attempt === 2) return MINUTE;
  if (attempt === 3) return 2 * MINUTE;
  return 5 * MINUTE;
}
