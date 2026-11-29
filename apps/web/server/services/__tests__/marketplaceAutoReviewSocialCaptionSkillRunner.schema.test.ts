import { describe, expect, it } from "vitest";

import {
  createMarketplaceSocialCaptionResponseSchema,
} from "../marketplaceAutoReviewSocialCaptionSkillRunner";

const response = (caption: string) => ({
  caption,
  hashtags: ["home"],
});

describe("Marketplace Auto Review social caption response schema", () => {
  it("requires long storytelling captions for photo posts while keeping short social captions concise", () => {
    const photoPostSchema = createMarketplaceSocialCaptionResponseSchema(
      "facebook_photo_storytelling",
      "th"
    );
    const shortSocialSchema = createMarketplaceSocialCaptionResponseSchema(
      "short_social",
      "th"
    );

    expect(photoPostSchema.safeParse(response("ก".repeat(749))).success).toBe(
      false
    );
    expect(photoPostSchema.safeParse(response("ก".repeat(750))).success).toBe(
      true
    );
    expect(shortSocialSchema.safeParse(response("สวัสดีค่ะ")).success).toBe(
      true
    );
  });
});
