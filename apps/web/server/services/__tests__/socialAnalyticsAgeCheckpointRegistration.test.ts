import { describe, expect, it } from "vitest";

import { POSTGRES_NODE_JOB_TYPES } from "../../jobs/feature186JobTypes";
import { defaultJobExecutorRegistry } from "../jobExecutorRegistry";

describe("Social Analytics age checkpoint worker registration", () => {
  it("registers the durable sweep and targeted capture job types", () => {
    for (const [jobType, executionClass] of [
      ["social.analytics.age_checkpoint_sweep", "short"],
      ["social.analytics.age_checkpoint_sync", "long"],
    ] as const) {
      expect(POSTGRES_NODE_JOB_TYPES.has(jobType)).toBe(true);
      expect(
        defaultJobExecutorRegistry.resolve(jobType, "feature-186-v1")
      ).toMatchObject({ jobType, executionClass });
    }
  });
});
