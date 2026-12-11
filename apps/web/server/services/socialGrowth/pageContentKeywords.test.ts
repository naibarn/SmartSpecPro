import { describe, expect, it } from "vitest";

import { aggregatePageContentKeywords } from "./pageContentKeywords";

describe("page content keyword aggregation", () => {
  it("counts unique published posts for hashtags and verified content keywords", () => {
    const summary = aggregatePageContentKeywords([
      {
        socialPostId: 1,
        providerPostId: "fb-1",
        publishedAt: "2026-12-10T00:00:00.000Z",
        contentText: "รีวิว #ครีมกันแดด #ครีมกันแดด ผิวแพ้ง่าย",
        permalinkUrl: "https://facebook.com/posts/fb-1",
        keywords: [
          { value: "ผิวแพ้ง่าย", provenance: "source_fact" },
          { value: "ไม่ควรนับคำเดา", provenance: "unknown" },
        ],
        product: { productId: "product-1", productName: "Sunscreen" },
      },
      {
        socialPostId: 2,
        providerPostId: "fb-2",
        publishedAt: "2026-12-09T00:00:00.000Z",
        contentText: "#ครีมกันแดด ใช้ดี",
        permalinkUrl: "https://facebook.com/posts/fb-2",
        keywords: [{ value: "ผิวแพ้ง่าย", provenance: "user_override" }],
        product: null,
      },
      {
        socialPostId: 9,
        providerPostId: "fb-1",
        publishedAt: "2026-12-10T00:00:00.000Z",
        contentText: "สำเนา #ห้ามนับซ้ำ",
        keywords: [],
        product: null,
      },
      {
        socialPostId: 3,
        providerPostId: null,
        publishedAt: null,
        contentText: "draft #ไม่เผยแพร่",
        keywords: [],
        product: null,
      },
    ]);

    expect(summary).toMatchObject({
      analyzedPublishedPostCount: 2,
      analyzedCaptionPostCount: 2,
      postsWithoutCaptionCount: 0,
      historyCapped: false,
      terms: [
        {
          keyword: "#ครีมกันแดด",
          kind: "hashtag",
          source: "caption_hashtag",
          postCount: 2,
          products: [
            { productId: "product-1", productName: "Sunscreen", postCount: 1 },
          ],
        },
        {
          keyword: "ผิวแพ้ง่าย",
          kind: "keyword",
          source: "verified_content_keyword",
          postCount: 2,
          products: [
            { productId: "product-1", productName: "Sunscreen", postCount: 1 },
          ],
        },
      ],
    });
    expect(summary.terms[0]?.posts).toMatchObject([
      {
        providerPostId: "fb-1",
        caption: "รีวิว #ครีมกันแดด #ครีมกันแดด ผิวแพ้ง่าย",
        permalinkUrl: "https://facebook.com/posts/fb-1",
      },
      {
        providerPostId: "fb-2",
        caption: "#ครีมกันแดด ใช้ดี",
        permalinkUrl: "https://facebook.com/posts/fb-2",
      },
    ]);
  });

  it("normalizes Unicode and does not duplicate a term within one post", () => {
    const summary = aggregatePageContentKeywords([
      {
        socialPostId: 1,
        providerPostId: "fb-1",
        publishedAt: null,
        contentText: "＃SkinCare #skincare",
        keywords: [],
        product: null,
      },
    ]);

    expect(summary.terms).toMatchObject([
      { keyword: "#SkinCare", normalizedKeyword: "skincare", postCount: 1 },
    ]);
  });

  it("keeps missing post text separate from a true zero hashtag result", () => {
    const summary = aggregatePageContentKeywords([
      {
        socialPostId: 1,
        providerPostId: "fb-1",
        publishedAt: null,
        contentText: null,
        keywords: [],
        product: null,
      },
    ]);

    expect(summary).toMatchObject({
      analyzedPublishedPostCount: 1,
      analyzedCaptionPostCount: 0,
      postsWithoutCaptionCount: 1,
      terms: [],
    });
  });

  it("marks the analysis when the source history is capped", () => {
    const summary = aggregatePageContentKeywords(
      Array.from({ length: 5_000 }, (_, index) => ({
        socialPostId: index + 1,
        providerPostId: `fb-${index + 1}`,
        publishedAt: null,
        contentText: "#updates",
        keywords: [],
        product: null,
      })),
      { historyCapped: true }
    );

    expect(summary.historyCapped).toBe(true);
    expect(summary.analyzedCaptionPostCount).toBe(5_000);
    expect(summary.terms[0]?.postCount).toBe(5_000);
  });
});
