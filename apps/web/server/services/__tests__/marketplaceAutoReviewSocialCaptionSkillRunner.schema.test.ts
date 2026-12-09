import { describe, expect, it } from "vitest";

import {
  buildMarketplaceSocialCaptionContentInstruction,
  createMarketplaceSocialCaptionResponseSchema,
} from "../marketplaceAutoReviewSocialCaptionSkillRunner";

const response = (caption: string) => ({
  caption,
  hashtags: ["home"],
});

describe("Marketplace Auto Review social caption response schema", () => {
  it("keeps Tips & Knowledge captions informative and follows the selected CTA", () => {
    expect(
      buildMarketplaceSocialCaptionContentInstruction({
        contentMode: "tips_knowledge_commerce",
        tipsKnowledge: {
          subTone: "tutorial",
          topicCount: 5,
          ctaStrategy: "follow_for_more_tips",
        },
        selectedTopicTitle: "วิธีดูแลผิวหลังออกกำลังกาย",
      })
    ).toContain("Follow CTA strategy follow_for_more_tips");
    expect(
      buildMarketplaceSocialCaptionContentInstruction({
        contentMode: "product_review",
      })
    ).toBe("");
  });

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
