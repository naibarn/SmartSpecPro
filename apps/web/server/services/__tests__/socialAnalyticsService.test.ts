import { describe, expect, it } from "vitest";

import {
  compareSocialMetric,
  defaultSocialAnalyticsDateRange,
} from "../socialAnalyticsService";

describe("social analytics metric helpers", () => {
  it("compares the selected period to the previous value", () => {
    expect(compareSocialMetric(120, 100)).toEqual({
      current: 120,
      previous: 100,
      changePercent: 20,
    });
    expect(compareSocialMetric(80, 100).changePercent).toBe(-20);
  });

  it("does not invent a percentage without a nonzero previous baseline", () => {
    expect(compareSocialMetric(0, 0).changePercent).toBeNull();
    expect(compareSocialMetric(12, null).changePercent).toBeNull();
    expect(compareSocialMetric(null, 10).changePercent).toBeNull();
  });

  it("sets the rolling default range to 90 calendar days", () => {
    expect(defaultSocialAnalyticsDateRange(new Date("2026-12-01T08:00:00.000Z"))).toEqual({
      dateFrom: "2026-09-03",
      dateTo: "2026-12-01",
    });
  });
});
