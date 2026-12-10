import { startFeature186SystemSchedule, stopFeature186SystemSchedule, utcMinuteOccurrence } from "./feature186SystemScheduler";

export const SOCIAL_GROWTH_AUTOMATION_SWEEP_ID = "social-growth-daily-automation";
export const SOCIAL_GROWTH_AUTOMATION_SWEEP_JOB_TYPE = "social.growth.daily_sweep";
export const SOCIAL_GROWTH_PAGE_AUTOMATION_JOB_TYPE = "social.growth.page_automation";

export function initializeSocialGrowthAutomationJob(): void {
  startFeature186SystemSchedule({
    scheduleId: SOCIAL_GROWTH_AUTOMATION_SWEEP_ID,
    jobType: SOCIAL_GROWTH_AUTOMATION_SWEEP_JOB_TYPE,
    executionClass: "short",
    priority: 45,
    scheduleVersion: "1",
    timezone: "UTC",
    missedOccurrencePolicy: "coalesce",
    isDue: () => true,
    occurrenceKey: now => utcMinuteOccurrence(now, 30),
    intervalMs: 60_000,
  });
}

export function shutdownSocialGrowthAutomationJob(): void {
  stopFeature186SystemSchedule(SOCIAL_GROWTH_AUTOMATION_SWEEP_ID);
}
