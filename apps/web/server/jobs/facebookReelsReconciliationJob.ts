import {
  startFeature186SystemSchedule,
  stopFeature186SystemSchedule,
  utcMinuteOccurrence,
} from "./feature186SystemScheduler";

export const FACEBOOK_REELS_RECONCILIATION_SWEEP_ID =
  "facebook-reels-reconciliation-sweep";
export const FACEBOOK_REELS_RECONCILIATION_SWEEP_JOB_TYPE =
  "social.facebook.reels.reconcile_sweep";
export const FACEBOOK_REELS_RECONCILIATION_POST_JOB_TYPE =
  "social.facebook.reels.reconcile_post";

export function initializeFacebookReelsReconciliationJob(): void {
  startFeature186SystemSchedule({
    scheduleId: FACEBOOK_REELS_RECONCILIATION_SWEEP_ID,
    jobType: FACEBOOK_REELS_RECONCILIATION_SWEEP_JOB_TYPE,
    executionClass: "short",
    priority: 55,
    scheduleVersion: "1",
    timezone: "UTC",
    missedOccurrencePolicy: "coalesce",
    isDue: () => true,
    occurrenceKey: now => utcMinuteOccurrence(now, 5),
    intervalMs: 60_000,
  });
}

export function shutdownFacebookReelsReconciliationJob(): void {
  stopFeature186SystemSchedule(FACEBOOK_REELS_RECONCILIATION_SWEEP_ID);
}
