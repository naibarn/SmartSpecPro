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

  it("requires Reel overlay copy only when the caller requests it", () => {
    const caption = {
      caption: "สวัสดีค่ะ",
      hashtags: ["หนึ่ง", "สอง", "สาม", "สี่", "ห้า"],
    };
    const facebookPostSchema = createMarketplaceSocialCaptionResponseSchema(
      "short_social",
      "th",
      false,
      5,
    );
    const reelSchema = createMarketplaceSocialCaptionResponseSchema(
      "short_social",
      "th",
      true,
      5,
    );

    expect(facebookPostSchema.safeParse(caption).success).toBe(true);
    expect(reelSchema.safeParse(caption).success).toBe(false);
    expect(
      reelSchema.safeParse({
        ...caption,
        reelOverlay: { headline: "น่าสนใจ", detail: "กลิ่นดอกไม้" },
      }).success,
    ).toBe(true);
  });

  it("requires three distinct, detailed Facebook image ad copy variants", () => {
    const schema = createMarketplaceSocialCaptionResponseSchema(
      "facebook_image_ad_copy",
      "th"
    );
    const block = {
      headline: "รายละเอียดสินค้าที่ช่วยให้เลือกได้ตรงกับการใช้งาน",
      supporting: "ตรวจดูรายละเอียดและรูปแบบการใช้งานของสินค้าจากข้อมูลที่ระบุไว้ เพื่อพิจารณาว่าเหมาะกับสิ่งที่กำลังมองหาหรือไม่",
      points: [
        "ข้อมูลสินค้าอธิบายรูปแบบและส่วนประกอบที่ควรพิจารณาก่อนเลือกใช้งาน",
        "รายละเอียดการใช้งานช่วยให้เห็นภาพสินค้าในบริบทชีวิตประจำวันได้ชัดเจนขึ้น",
      ],
      cta: "อ่านข้อมูลสินค้าเพิ่มเติมก่อนตัดสินใจเลือก",
    };

    expect(schema.safeParse({
      adCopyByVariant: {
        caption_source: block,
        character_reference: block,
        product_reference: block,
      },
    }).success).toBe(true);
    expect(schema.safeParse({
      adCopyByVariant: { caption_source: block },
    }).success).toBe(false);
    expect(schema.safeParse({
      adCopyByVariant: {
        caption_source: { ...block, headline: "สั้น" },
        character_reference: block,
        product_reference: block,
      },
    }).success).toBe(false);
  });
});
