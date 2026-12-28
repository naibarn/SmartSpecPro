export interface MediaHistoryPollState {
  inFlight: boolean;
  rateLimitedUntil: number;
  nextAttemptAtByTask: Map<string, number>;
  lastPolledTaskId: string | null;
}

export const MEDIA_HISTORY_POLL_INTERVAL_MS = 15_000;

export function shouldPollMediaHistoryTask(task: {
  status: string;
  resultUrl?: string | null;
  taskId?: string | null;
}): boolean {
  if (task.resultUrl) return false;
  return (
    task.status === "pending" ||
    task.status === "processing" ||
    (task.status === "completed" && Boolean(task.taskId))
  );
}

export function shouldFetchMediaHistoryTaskResult(task: {
  status: string;
  resultUrl?: string | null;
  taskId?: string | null;
}): boolean {
  return Boolean(task.taskId) && shouldPollMediaHistoryTask(task);
}

export function createMediaHistoryPollState(): MediaHistoryPollState {
  return {
    inFlight: false,
    rateLimitedUntil: 0,
    nextAttemptAtByTask: new Map(),
    lastPolledTaskId: null,
  };
}

export function reserveMediaHistoryPoll(
  state: MediaHistoryPollState,
  taskId: string,
  now: number,
  intervalMs = MEDIA_HISTORY_POLL_INTERVAL_MS,
): boolean {
  if (
    state.inFlight ||
    now < state.rateLimitedUntil ||
    now < (state.nextAttemptAtByTask.get(taskId) ?? 0)
  ) {
    return false;
  }
  state.nextAttemptAtByTask.set(taskId, now + intervalMs);
  return true;
}

export function reserveNextMediaHistoryPoll(
  state: MediaHistoryPollState,
  taskIds: readonly string[],
  now: number,
  intervalMs = MEDIA_HISTORY_POLL_INTERVAL_MS,
): string | null {
  if (state.inFlight || now < state.rateLimitedUntil || taskIds.length === 0) {
    return null;
  }

  const lastIndex = state.lastPolledTaskId
    ? taskIds.indexOf(state.lastPolledTaskId)
    : -1;
  const startIndex = lastIndex < 0 ? 0 : (lastIndex + 1) % taskIds.length;
  for (let offset = 0; offset < taskIds.length; offset += 1) {
    const taskId = taskIds[(startIndex + offset) % taskIds.length];
    if (reserveMediaHistoryPoll(state, taskId, now, intervalMs)) {
      state.lastPolledTaskId = taskId;
      return taskId;
    }
  }

  return null;
}

export async function withMediaHistoryProviderPollLock<T>(
  operation: () => Promise<T>,
): Promise<T | null> {
  if (typeof navigator === "undefined") return operation();

  const lockManager = (navigator as Navigator & {
    locks?: {
      request: <R>(
        name: string,
        options: { ifAvailable: true },
        callback: (lock: unknown | null) => Promise<R>,
      ) => Promise<R>;
    };
  }).locks;
  if (!lockManager) return operation();

  return lockManager.request(
    "smartaihub:media-history-provider-poll",
    { ifAvailable: true },
    lock => (lock ? operation() : Promise.resolve(null)),
  );
}

export function setMediaHistoryRateLimit(
  state: MediaHistoryPollState,
  now: number,
  backoffMs: number,
): void {
  state.rateLimitedUntil = Math.max(
    state.rateLimitedUntil,
    now + Math.max(0, backoffMs),
  );
}
