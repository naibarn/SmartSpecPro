import { describe, expect, it } from "vitest";

import {
  readStagedFinalRenderSettings,
  STAGED_FINAL_RENDER_SETTINGS_DEFAULTS,
} from "../marketplaceAutoReviewStagedRemotionRender";

describe("staged final render defaults", () => {
  it("hides subtitles and trims silent intervals by default", () => {
    expect(STAGED_FINAL_RENDER_SETTINGS_DEFAULTS).toMatchObject({
      subtitlePresetId: "no_subtitle_style",
      silenceTrimEnabled: true,
    });
    expect(readStagedFinalRenderSettings({})).toMatchObject({
      subtitlePresetId: "no_subtitle_style",
      silenceTrimEnabled: true,
    });
  });

  it("preserves explicitly saved render preferences", () => {
    expect(
      readStagedFinalRenderSettings({
        stagedPipeline: {
          finalRenderSettings: {
            subtitlePresetId: "classic_box",
            silenceTrimEnabled: false,
          },
        },
      })
    ).toMatchObject({
      subtitlePresetId: "classic_box",
      silenceTrimEnabled: false,
    });
  });
});
