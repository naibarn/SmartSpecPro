import { describe, expect, it } from "vitest";

import { POSTGRES_NODE_JOB_TYPES } from "../../jobs/feature186JobTypes";
import { defaultJobExecutorRegistry } from "../jobExecutorRegistry";

describe("Social Growth automation worker registration", () => {
  it("uses the canonical PostgreSQL worker for the system sweep and Page-scoped preparation", () => {
    for (const jobType of ["social.growth.daily_sweep", "social.growth.page_automation"]) {
      expect(POSTGRES_NODE_JOB_TYPES.has(jobType)).toBe(true);
      expect(defaultJobExecutorRegistry.resolve(jobType, "feature-186-v1")).toMatchObject({
        jobType,
        contractVersions: new Set(["feature-186-v1"]),
      });
    }
  });
});
