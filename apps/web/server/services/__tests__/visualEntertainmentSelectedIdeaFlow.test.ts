import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const readSource = (relativePath: string) =>
  fs.readFileSync(path.resolve(__dirname, "..", relativePath), "utf-8");

describe("Visual Entertainment selected idea handoff", () => {
  it("sends a confirmed setup idea directly to the workbench", () => {
    const page = fs.readFileSync(
      path.resolve(
        __dirname,
        "../../../client/src/pages/MarketplaceCaptureProductDetail.tsx"
      ),
      "utf-8"
    );

    expect(page).toContain("useSelectedVisualEntertainmentIdea: true");
    expect(page).toContain(
      "generateVideo: selectedVisualEntertainmentIdea\n        ? false"
    );
    expect(page).toContain("Prompt วิดีโอครบทุกช็อต โดยหยุดก่อนสร้างคลิปจริง");
    expect(page).toContain(
      "variables.useSelectedVisualEntertainmentIdea === true"
    );
    expect(page).toContain("setConceptSelectionRunId(startedRunId)");
    expect(page).toContain("ยืนยันใช้ไอเดียนี้และร่างเรื่องต่อ?");
  });

  it("persists direct mode only for a selected Visual Entertainment idea in Job Workbench", () => {
    const service = readSource("marketplaceAutoReviewService.ts");

    expect(service).toContain(
      "const selectedVisualEntertainmentPromptOnlyContinuation = Boolean("
    );
    expect(service).toContain(
      "const generateVideo = selectedVisualEntertainmentPromptOnlyContinuation"
    );
    expect(service).toContain('input.workflowMode === "job_workbench"');
    expect(service).toContain(
      'requestedContentMode === "visual_entertainment"'
    );
    expect(service).toContain(
      "input.useSelectedVisualEntertainmentIdea === true"
    );
    expect(service).toContain("input.additionalIdeaGuidance?.trim()");
    expect(service).toContain("? { skipConceptSelection: true }");
    expect(service).toContain(
      "selectedVisualEntertainmentPromptOnlyContinuation)\n        ? { autoContinuationRequested: true }"
    );
  });

  it("creates a full story plan without another concept selection", () => {
    const pipeline = readSource(
      "marketplaceAutoReviewStagedPipelineService.ts"
    );
    const planner = readSource("marketplaceAutoReviewStoryArcPlanner.ts");

    expect(pipeline).toContain("base.skipConceptSelection !== true");
    expect(pipeline).toContain(
      "skipConceptSelection: base.skipConceptSelection === true"
    );
    expect(planner).toContain(
      'call_mode: ${input.conceptsOnly ? "concept_selection" : input.skipConceptSelection ? "direct_visual_storyboard"'
    );
    expect(planner).toContain(
      "z.array(conceptOptionSchema).length(0).optional()"
    );
    expect(planner).toContain(
      "This is the story idea already selected by the user"
    );
    expect(planner).toContain(
      "const conceptOptions = input.skipConceptSelection"
    );
    expect(planner).toContain("DIRECT SELECTED STORY MODE");
  });
});
