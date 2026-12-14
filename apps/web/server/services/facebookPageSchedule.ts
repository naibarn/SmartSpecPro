import { and, asc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { socialPosts } from "../../drizzle/schema";
import type { DrizzleDB } from "../db";

export const FACEBOOK_PAGE_POST_MIN_GAP_MS = 10 * 60_000;

/**
 * Keep scheduled posts on one Facebook Page at least ten minutes apart.
 * When a requested time collides, move the new post forward to the next free
 * slot and continue checking because that move can collide with another post.
 */
export function moveFacebookScheduleAfterCollisions(
  requestedAt: Date,
  existingScheduleTimes: Array<Date | string | null | undefined>,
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
      if (Math.abs(candidateMs - bookedAtMs) < FACEBOOK_PAGE_POST_MIN_GAP_MS) {
        candidateMs = bookedAtMs + FACEBOOK_PAGE_POST_MIN_GAP_MS;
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
  const where = and(
    eq(socialPosts.tenantId, input.tenantId),
    eq(socialPosts.pageId, input.pageId),
    eq(socialPosts.status, "scheduled"),
    isNotNull(socialPosts.scheduledAt),
    sql`COALESCE(${socialPosts.metadata}->>'targetPlatform', 'facebook') = 'facebook'`,
    ...(input.excludePostId ? [ne(socialPosts.id, input.excludePostId)] : []),
  );
  const rows = await db
    .select({ scheduledAt: socialPosts.scheduledAt })
    .from(socialPosts)
    .where(where)
    .orderBy(asc(socialPosts.scheduledAt));

  return moveFacebookScheduleAfterCollisions(
    input.requestedAt,
    rows.map(row => row.scheduledAt),
  );
}
