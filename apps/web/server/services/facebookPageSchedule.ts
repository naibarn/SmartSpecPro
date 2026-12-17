import { and, asc, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { socialPosts } from "../../drizzle/schema";
import type { DrizzleDB } from "../db";

export const FACEBOOK_PAGE_POST_BASE_GAP_MS = 30 * 60_000;
export const FACEBOOK_PAGE_POST_JITTER_MIN_MS = 5 * 60_000;
export const FACEBOOK_PAGE_POST_JITTER_MAX_MS = 10 * 60_000;
export const FACEBOOK_PAGE_POST_MIN_GAP_MS = FACEBOOK_PAGE_POST_BASE_GAP_MS + FACEBOOK_PAGE_POST_JITTER_MIN_MS;
export const FACEBOOK_PAGE_POST_MAX_GAP_MS = FACEBOOK_PAGE_POST_BASE_GAP_MS + FACEBOOK_PAGE_POST_JITTER_MAX_MS;

export function facebookPagePostGapMs(random = Math.random): number {
  const jitterMinute = 5 + Math.max(0, Math.min(5, Math.floor(random() * 6)));
  return FACEBOOK_PAGE_POST_BASE_GAP_MS + jitterMinute * 60_000;
}

function scheduledFacebookPostsWhere(input: { tenantId: string; pageId: number; excludePostId?: number }) {
  return and(
    eq(socialPosts.tenantId, input.tenantId),
    eq(socialPosts.pageId, input.pageId),
    eq(socialPosts.status, "scheduled"),
    isNotNull(socialPosts.scheduledAt),
    sql`COALESCE(${socialPosts.metadata}->>'targetPlatform', 'facebook') = 'facebook'`,
    ...(input.excludePostId ? [ne(socialPosts.id, input.excludePostId)] : []),
  );
}

/**
 * Keep scheduled posts on one Facebook Page at least 35 minutes apart.
 * When a requested time collides, move the new post forward to the next free
 * slot and continue checking because that move can collide with another post.
 */
export function moveFacebookScheduleAfterCollisions(
  requestedAt: Date,
  existingScheduleTimes: Array<Date | string | null | undefined>,
  gapMs = facebookPagePostGapMs(),
): Date {
  let candidateMs = requestedAt.getTime();
  if (!Number.isFinite(candidateMs)) throw new Error("FACEBOOK_SCHEDULE_INVALID");

  const bookedTimes = existingScheduleTimes
    .map(value => value instanceof Date ? value.getTime() : typeof value === "string" ? Date.parse(value) : Number.NaN)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);

  let moved = true;
  while (moved) {
    moved = false;
    for (const bookedAtMs of bookedTimes) {
      if (Math.abs(candidateMs - bookedAtMs) < gapMs) {
        candidateMs = bookedAtMs + gapMs;
        moved = true;
      }
    }
  }

  return new Date(candidateMs);
}

export async function resolveFacebookPageScheduledAt(
  db: DrizzleDB,
  input: {
    tenantId: string;
    pageId: number;
    requestedAt: Date;
    excludePostId?: number;
  },
): Promise<Date> {
  const rows = await db
    .select({ scheduledAt: socialPosts.scheduledAt })
    .from(socialPosts)
    .where(scheduledFacebookPostsWhere(input))
    .orderBy(asc(socialPosts.scheduledAt));

  return moveFacebookScheduleAfterCollisions(
    input.requestedAt,
    rows.map(row => row.scheduledAt),
  );
}

export async function recommendFacebookPageScheduledAt(
  db: DrizzleDB,
  input: { tenantId: string; pageId: number; requestedAt: Date },
  gapMs = facebookPagePostGapMs(),
): Promise<{ suggestedAt: Date; latestScheduledAt: Date | null; gapMs: number }> {
  const rows = await db
    .select({ scheduledAt: socialPosts.scheduledAt })
    .from(socialPosts)
    .where(scheduledFacebookPostsWhere(input))
    .orderBy(desc(socialPosts.scheduledAt))
    .limit(1);
  const latestScheduledAt = rows[0]?.scheduledAt ? new Date(rows[0].scheduledAt) : null;
  if (latestScheduledAt && !Number.isFinite(latestScheduledAt.getTime())) {
    throw new Error("FACEBOOK_SCHEDULE_INVALID");
  }
  const suggestedAt = latestScheduledAt && input.requestedAt.getTime() < latestScheduledAt.getTime() + gapMs
    ? new Date(latestScheduledAt.getTime() + gapMs)
    : input.requestedAt;
  return { suggestedAt, latestScheduledAt, gapMs };
}
