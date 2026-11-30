import {
  startFeature186SystemSchedule,
  stopFeature186SystemSchedule,
  utcMinuteOccurrence,
} from "./feature186SystemScheduler";

export const UPLOAD_POST_SCHEDULE_SWEEP_JOB_TYPE = "social.upload_post.schedule_sweep" as const;
export const UPLOAD_POST_SCHEDULE_SWEEP_ID = "upload-post-scheduled-publish-sweep";

/** The timer only submits a canonical worker_jobs occurrence; due posts are dispatched by that worker. */
export function initializeUploadPostScheduledPublishJob(): void {
  startFeature186SystemSchedule({
    scheduleId: UPLOAD_POST_SCHEDULE_SWEEP_ID,
    jobType: UPLOAD_POST_SCHEDULE_SWEEP_JOB_TYPE,
    executionClass: "short",
    priority: 70,
    scheduleVersion: "1",
    timezone: "UTC",
    missedOccurrencePolicy: "coalesce",
    isDue: () => true,
    occurrenceKey: now => utcMinuteOccurrence(now, 1),
    intervalMs: 60_000,
  });
}

export function shutdownUploadPostScheduledPublishJob(): void {
  stopFeature186SystemSchedule(UPLOAD_POST_SCHEDULE_SWEEP_ID);
}
