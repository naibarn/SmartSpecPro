import { describe, expect, it } from "vitest";
import {
  createMediaHistoryPollState,
  reserveMediaHistoryPoll,
  reserveNextMediaHistoryPoll,
  shouldFetchMediaHistoryTaskResult,
  shouldPollMediaHistoryTask,
  setMediaHistoryRateLimit,
} from "./mediaHistoryPolling";

describe("mediaHistoryPolling", () => {
  it("does not reserve the same task again before the minimum interval", () => {
    const state = createMediaHistoryPollState();

    expect(reserveMediaHistoryPoll(state, "task-1", 1_000)).toBe(true);
    expect(reserveMediaHistoryPoll(state, "task-1", 1_001)).toBe(false);
    expect(reserveMediaHistoryPoll(state, "task-1", 15_999)).toBe(false);
    expect(reserveMediaHistoryPoll(state, "task-1", 16_000)).toBe(true);
  });

  it("allows only one in-flight poll across tasks", () => {
    const state = createMediaHistoryPollState();

    expect(reserveMediaHistoryPoll(state, "task-1", 1_000)).toBe(true);
    state.inFlight = true;
    expect(reserveMediaHistoryPoll(state, "task-2", 20_000)).toBe(false);
  });

  it("honors a global server rate-limit cooldown", () => {
    const state = createMediaHistoryPollState();
    setMediaHistoryRateLimit(state, 1_000, 30_000);

    expect(reserveMediaHistoryPoll(state, "task-1", 30_999)).toBe(false);
    expect(reserveMediaHistoryPoll(state, "task-1", 31_000)).toBe(true);
  });

  it("round-robins due tasks so a pending first row cannot starve later rows", () => {
    const state = createMediaHistoryPollState();

    expect(reserveNextMediaHistoryPoll(state, ["task-1", "task-2"], 1_000)).toBe(
      "task-1"
    );
    expect(
      reserveNextMediaHistoryPoll(state, ["task-1", "task-2"], 16_000)
    ).toBe("task-2");
    expect(
      reserveNextMediaHistoryPoll(state, ["task-1", "task-2"], 31_000)
    ).toBe("task-1");
  });

  it("rechecks completed provider tasks that have not persisted a result URL", () => {
    expect(
      shouldPollMediaHistoryTask({ status: "completed", taskId: "provider-1" })
    ).toBe(true);
    expect(
      shouldFetchMediaHistoryTaskResult({
        status: "completed",
        taskId: "provider-1",
      })
    ).toBe(true);
    expect(
      shouldPollMediaHistoryTask({ status: "completed", resultUrl: "/image.png" })
    ).toBe(false);
    expect(shouldPollMediaHistoryTask({ status: "pending" })).toBe(true);
    expect(shouldFetchMediaHistoryTaskResult({ status: "pending" })).toBe(false);
  });
});
