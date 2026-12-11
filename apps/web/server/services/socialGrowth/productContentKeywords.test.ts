import { describe, expect, it } from "vitest";

import {
  matchTrackedProductKeywords,
  normalizeTrackedProductKeyword,
  type ProductContentKeywordPost,
  type TrackedProductKeyword,
} from "./productContentKeywords";

const trackedKeyword = (
  id: string,
  keyword: string,
  kind: "keyword" | "hashtag" = "keyword"
): TrackedProductKeyword => ({
  id,
  keyword,
  normalizedKeyword: normalizeTrackedProductKeyword(keyword, kind),
  kind,
  source: "user_entered",
  status: "active",
  createdAt: "2026-12-11T00:00:00.000Z",
});

const post = (
  overrides: Partial<ProductContentKeywordPost> = {}
): ProductContentKeywordPost => ({
  socialPostId: 1,
  productId: "product-a",
  providerPostId: "fb-post-1",
  publishedAt: "2026-12-10T00:00:00.000Z",
  caption: "แนะนำ #ครีมกันแดด ใช้แล้วไม่เหนอะหนะ",
  contentKeywords: [],
  contentKeywordsVerified: false,
  permalinkUrl: "https://facebook.com/posts/fb-post-1",
  views: 120,
  likes: 12,
  ...overrides,
});

describe("Social Growth tracked product keywords", () => {
  it("normalizes hashtag markers, Unicode, and duplicate whitespace", () => {
    expect(
      normalizeTrackedProductKeyword("  ＃ครีม   กันแดด ", "hashtag")
    ).toBe("ครีม กันแดด");
  });

  it("counts a published product post once per exact hashtag or verified keyword", () => {
    const keywords = [
      trackedKeyword("tag-1", "#ครีมกันแดด", "hashtag"),
      trackedKeyword("keyword-1", "กันแดด SPF 50"),
    ];
    const matches = matchTrackedProductKeywords("product-a", keywords, [
      post({ caption: "#ครีมกันแดด #ครีมกันแดด ใช้ดี" }),
      post({
        socialPostId: 9,
        caption: "#ครีมกันแดด สำเนารายการเดียวกัน",
      }),
      post({
        socialPostId: 2,
        providerPostId: "fb-post-2",
        caption: "โพสต์ทดสอบ",
        contentKeywords: ["กันแดด SPF 50"],
        contentKeywordsVerified: true,
      }),
    ]);

    expect(matches).toMatchObject([
      { id: "tag-1", postCount: 1 },
      { id: "keyword-1", postCount: 1 },
    ]);
    expect(matches[0]?.posts[0]?.socialPostId).toBe(1);
  });

  it("does not count unverified metadata or posts attributed to another product", () => {
    const matches = matchTrackedProductKeywords(
      "product-a",
      [trackedKeyword("keyword-1", "face serum")],
      [
        post({
          contentKeywords: ["face serum"],
          contentKeywordsVerified: false,
        }),
        post({
          socialPostId: 2,
          productId: "product-b",
          caption: "face serum",
        }),
      ]
    );

    expect(matches[0]?.postCount).toBe(0);
  });

  it("keeps the total count while bounding the returned matching-post list", () => {
    const posts = Array.from({ length: 101 }, (_, index) =>
      post({
        socialPostId: index + 1,
        providerPostId: `fb-${index + 1}`,
        caption: "#ครีมกันแดด",
      })
    );
    const [match] = matchTrackedProductKeywords(
      "product-a",
      [trackedKeyword("tag-1", "#ครีมกันแดด", "hashtag")],
      posts
    );

    expect(match).toMatchObject({
      postCount: 101,
      postsCapped: true,
    });
    expect(match?.posts).toHaveLength(100);
  });
});
