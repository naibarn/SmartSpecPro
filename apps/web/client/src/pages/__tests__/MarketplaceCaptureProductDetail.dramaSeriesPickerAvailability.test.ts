import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const sourcePath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../MarketplaceCaptureProductDetail.tsx"
);
const source = readFileSync(sourcePath, "utf-8");

describe("productless Auto Review Drama Universe picker", () => {
  it("exposes the picker action when the default character mode is AI-created", () => {
    expect(source).toContain(
      'isProductlessAutoReview ? "described_character" : "uploaded_reference"'
    );
    expect(source).toContain(
      '{tenantFeatureFlags.verticalDramaSeries && !autoReviewModeUsesCast ? ('
    );
    const shortcutStart = source.indexOf(
      'data-testid="auto-review-drama-series-picker-shortcut"'
    );
    expect(shortcutStart).toBeGreaterThanOrEqual(0);
    const shortcutStartTag = source.lastIndexOf("<button", shortcutStart);
    const shortcut = source.slice(
      shortcutStartTag,
      source.indexOf("</button>", shortcutStart)
    );
    expect(shortcut).toContain("setAutoReviewDramaPickerOpen(true)");

    const characterPanelStart = source.indexOf(
      "const characterChoicePanel = ("
    );
    const characterPanelEnd = source.indexOf(
      "const creativeDirectionPanel = (",
      characterPanelStart
    );
    const characterPanel = source.slice(characterPanelStart, characterPanelEnd);
    expect(characterPanel).toContain(
      "{tenantFeatureFlags.verticalDramaSeries ? (\n        <MarketplaceDramaCharacterPickerDialog"
    );
    const castBlockStart = characterPanel.indexOf(
      "{tenantFeatureFlags.verticalDramaSeries && autoReviewModeUsesCast ? ("
    );
    const castBlockEnd = characterPanel.indexOf(
      '{autoReviewCharacterMode === "described_character" ? (',
      castBlockStart
    );
    expect(characterPanel.slice(castBlockStart, castBlockEnd)).not.toContain(
      "<MarketplaceDramaCharacterPickerDialog"
    );
  });

  it("uses uploaded-reference mode after the user confirms series characters", () => {
    const start = source.indexOf(
      "const addAutoReviewDramaCharacters = useCallback("
    );
    const end = source.indexOf("/** Patch one creation-time cast member", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(source.slice(start, end)).toContain(
      'setAutoReviewCharacterMode("uploaded_reference")'
    );
  });
});
