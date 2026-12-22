import { describe, expect, it } from "vitest";
import {
  MARKETPLACE_STORY_WARDROBE_STYLES,
  MarketplaceCharacterCastEntrySchema,
  marketplaceStoryWardrobeStylePrompt,
  normalizeMarketplaceStoryWardrobeStyle,
} from "../characterCast";

describe("Marketplace Drama Series wardrobe styles", () => {
  it("keeps automatic content matching as the default for old and new cast entries", () => {
    expect(normalizeMarketplaceStoryWardrobeStyle(undefined)).toBe("auto_content");
    expect(normalizeMarketplaceStoryWardrobeStyle("unknown-style")).toBe(
      "auto_content"
    );
    expect(
      MarketplaceCharacterCastEntrySchema.safeParse({
        characterName: "โสภา",
        url: "https://cdn.example.com/sopha.png",
        storyWardrobeContinuity: true,
      }).success
    ).toBe(true);
    expect(marketplaceStoryWardrobeStylePrompt(undefined)).toContain(
      "Choose a concrete outfit for each character"
    );
  });

  it("accepts every wardrobe choice in the creation-time cast contract", () => {
    expect(MARKETPLACE_STORY_WARDROBE_STYLES).toEqual([
      "auto_content",
      "thai_traditional",
      "historical",
      "futuristic_fashion",
      "future_era",
      "chinese_historical",
      "japanese_historical",
      "space_suit",
      "mascot",
      "different_eras_per_character",
    ]);

    for (const storyWardrobeStyle of MARKETPLACE_STORY_WARDROBE_STYLES) {
      const result = MarketplaceCharacterCastEntrySchema.safeParse({
        characterName: "โสภา",
        url: "https://cdn.example.com/sopha.png",
        storyWardrobeContinuity: true,
        storyWardrobeStyle,
      });
      expect(result.success, storyWardrobeStyle).toBe(true);
    }
  });
});
