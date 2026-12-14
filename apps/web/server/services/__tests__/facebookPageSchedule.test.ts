import { describe, expect, it } from "vitest";
import {
  FACEBOOK_PAGE_POST_MIN_GAP_MS,
  moveFacebookScheduleAfterCollisions,
} from "../facebookPageSchedule";

describe("moveFacebookScheduleAfterCollisions", () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 12, minutes));

  it("moves a duplicate time ten minutes after the existing Facebook post", () => {
    expect(moveFacebookScheduleAfterCollisions(at(0), [at(0)]))
      .toEqual(new Date(at(0).getTime() + FACEBOOK_PAGE_POST_MIN_GAP_MS));
  });

  it("moves a requested time forward when it is less than ten minutes before an existing post", () => {
    expect(moveFacebookScheduleAfterCollisions(at(5), [at(10)]))
      .toEqual(at(20));
  });

  it("continues moving forward when the next slot also collides", () => {
    expect(moveFacebookScheduleAfterCollisions(at(0), [at(0), at(10), at(20)]))
      .toEqual(at(30));
  });

  it("allows posts exactly ten minutes apart", () => {
    expect(moveFacebookScheduleAfterCollisions(at(10), [at(0)]))
      .toEqual(at(10));
  });

  it("ignores invalid schedule values", () => {
    expect(moveFacebookScheduleAfterCollisions(at(0), [null, "invalid", at(0)]))
      .toEqual(at(10));
  });
});
