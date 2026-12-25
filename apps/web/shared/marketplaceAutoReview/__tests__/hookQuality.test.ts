import { describe, expect, it } from "vitest";
import { assessHookQuality, classifyHookQuality, hookClipSampleTimes, isMostlyBlackFrame } from "../hookQuality";

describe("hook quality", () => {
  it.each([[0, "replace"], [59, "replace"], [60, "improve"], [79, "improve"], [80, "ready"], [100, "ready"]] as const)("classifies %i", (score, status) => {
    expect(classifyHookQuality(score)).toBe(status);
  });
  it("does not turn missing evidence into a score", () => {
    expect(assessHookQuality({}).status).toBe("unavailable");
  });
  it("uses half points without rounding and keeps explanations", () => {
    const complete = { level: "complete" as const, reason: "Clear", suggestion: "Keep" };
    const result = assessHookQuality({ clarity: { ...complete, level: "partial" }, curiosity: complete, relevance: complete, payoff: complete, feasibility: complete });
    expect(result.score).toBe(87.5);
    expect(result.dimensions[0].evidence?.reason).toBe("Clear");
  });
  it("samples only within the clip", () => {
    expect(hookClipSampleTimes(1.5)).toEqual([0, 1, 1.46, 1.46]);
    expect(hookClipSampleTimes(6)).toEqual([0, 1, 2, 2.96]);
    expect(hookClipSampleTimes(0)).toEqual([]);
  });
});

describe("existing draft QC integration", () => {
  it("retains optional evidence without changing the weighted draft score", async () => {
    const { MARKETPLACE_DRAFT_QC_CRITERIA, computeMarketplaceDraftQcReport, marketplaceDraftQcJudgeOutputSchema } = await import("../draftQualityQc");
    const base = {
      criteria: MARKETPLACE_DRAFT_QC_CRITERIA.map(({ id }) => ({ criterionId: id, rawScore: 4, evidence: "Observed" })),
      criticalFails: [], strengths: [], weaknesses: [], recommendations: [],
    };
    const item = { level: "complete", reason: "Visible", suggestion: "Keep" };
    const evidence = { clarity: item, curiosity: item, relevance: item, payoff: item, feasibility: item };
    const report = computeMarketplaceDraftQcReport(marketplaceDraftQcJudgeOutputSchema.parse({ ...base, hookQualityEvidence: evidence }));
    expect(assessHookQuality(report.hookQualityEvidence ?? {}).score).toBe(100);
    expect(report.overallScore).toBe(computeMarketplaceDraftQcReport(marketplaceDraftQcJudgeOutputSchema.parse(base)).overallScore);
    expect(marketplaceDraftQcJudgeOutputSchema.parse({ ...base, hookQualityEvidence: "invalid" }).hookQualityEvidence).toBeUndefined();
  });
});


it("distinguishes black and light frame pixel fixtures", () => {
  expect(isMostlyBlackFrame(new Uint8ClampedArray([0, 0, 0, 255, 8, 8, 8, 255]))).toBe(true);
  expect(isMostlyBlackFrame(new Uint8ClampedArray([240, 240, 240, 255, 255, 255, 255, 255]))).toBe(false);
  expect(isMostlyBlackFrame([])).toBeNull();
});
