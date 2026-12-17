import { describe, expect, it, vi } from "vitest";
import type { DrizzleDB } from "../../db";
import {
  FACEBOOK_PAGE_POST_MAX_GAP_MS,
  FACEBOOK_PAGE_POST_MIN_GAP_MS,
  facebookPagePostGapMs,
  moveFacebookScheduleAfterCollisions,
  recommendFacebookPageScheduledAt,
} from "../facebookPageSchedule";

describe("moveFacebookScheduleAfterCollisions", () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 12, minutes));
  const gap = 35 * 60_000;

  it("moves a duplicate time after the scheduled post by the selected queue gap", () => {
    expect(moveFacebookScheduleAfterCollisions(at(0), [at(0)], gap))
      .toEqual(new Date(at(0).getTime() + gap));
  });

  it("moves a requested time forward when it is too close to an existing post", () => {
    expect(moveFacebookScheduleAfterCollisions(at(5), [at(10)], gap))
      .toEqual(at(45));
  });

  it("continues moving forward when the next slot also collides", () => {
    expect(moveFacebookScheduleAfterCollisions(at(0), [at(0), at(10), at(20)], gap))
      .toEqual(at(55));
  });

  it("allows posts exactly the selected queue gap apart", () => {
    expect(moveFacebookScheduleAfterCollisions(at(35), [at(0)], gap))
      .toEqual(at(35));
  });

  it("ignores invalid schedule values", () => {
    expect(moveFacebookScheduleAfterCollisions(at(0), [null, "invalid", at(0)], gap))
      .toEqual(at(35));
  });

  it("randomizes the queue gap from 35 through 40 minutes", () => {
    expect(FACEBOOK_PAGE_POST_MIN_GAP_MS).toBe(35 * 60_000);
    expect(FACEBOOK_PAGE_POST_MAX_GAP_MS).toBe(40 * 60_000);
    expect(facebookPagePostGapMs(() => 0)).toBe(FACEBOOK_PAGE_POST_MIN_GAP_MS);
    expect(facebookPagePostGapMs(() => 0.999)).toBe(FACEBOOK_PAGE_POST_MAX_GAP_MS);
  });

  it("recommends after the latest scheduled Facebook post", async () => {
    const rows = [{ scheduledAt: at(20) }];
    const query = {
      from: vi.fn(),
      where: vi.fn(),
      orderBy: vi.fn(),
      limit: vi.fn().mockResolvedValue(rows),
    };
    query.from.mockReturnValue(query);
    query.where.mockReturnValue(query);
    query.orderBy.mockReturnValue(query);
    const db = { select: vi.fn().mockReturnValue(query) } as unknown as DrizzleDB;

    const result = await recommendFacebookPageScheduledAt(db, {
      tenantId: "tenant-1",
      pageId: 12,
      requestedAt: at(0),
    }, gap);

    expect(result.latestScheduledAt).toEqual(at(20));
    expect(result.suggestedAt).toEqual(at(55));
    expect(result.gapMs).toBe(gap);
  });
});
