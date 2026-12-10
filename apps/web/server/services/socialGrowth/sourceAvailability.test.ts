import { describe, expect, it } from "vitest";

import { readOptionalSocialGrowthSource } from "./sourceAvailability";

describe("Social Growth optional source reads", () => {
  it("reports a missing relation without fabricating source rows", async () => {
    const result = await readOptionalSocialGrowthSource(
      "social_page_analytics_daily",
      async () => {
        throw Object.assign(new Error("relation does not exist"), {
          code: "42P01",
        });
      }
    );

    expect(result).toEqual({
      rows: [],
      sourceName: "social_page_analytics_daily",
      sourceStatus: "missing_optional_source",
    });
  });

  it("reports a missing optional column the same way as an unavailable source", async () => {
    const result = await readOptionalSocialGrowthSource(
      "social_post_analytics_snapshots",
      async () => {
        throw Object.assign(new Error("column does not exist"), {
          code: "42703",
        });
      }
    );

    expect(result.sourceStatus).toBe("missing_optional_source");
    expect(result.rows).toEqual([]);
  });

  it("does not hide unrelated database failures", async () => {
    const failure = Object.assign(new Error("connection refused"), {
      code: "08006",
    });

    await expect(
      readOptionalSocialGrowthSource(
        "social_page_analytics_daily",
        async () => {
          throw failure;
        }
      )
    ).rejects.toBe(failure);
  });
});
