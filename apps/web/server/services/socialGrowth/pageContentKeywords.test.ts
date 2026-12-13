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

  it("keeps publishing hashtags, verified topics, and knowledge hypotheses distinct and links age-matched performance", () => {
    const hashtagPerformance = {
      dimension: "publishingHashtag",
      value: "ครีมกันแดด",
      provenance: "source_fact" as const,
      targetAgeDays: 7 as const,
      eligiblePosts: 4,
      snapshotPosts: 3,
      coverage: 0.75,
      metrics: {
        views: {
          value: 100,
          median: 80,
          minimum: 40,
          maximum: 140,
          availability: "partial" as const,
          sampleCount: 3,
          source: "meta_age_checkpoint_7d",
        },
        likes: {
          value: null,
          median: null,
          minimum: null,
          maximum: null,
          availability: "unavailable" as const,
          sampleCount: 0,
          source: "meta_age_checkpoint_7d",
        },
        comments: {
          value: null,
          median: null,
          minimum: null,
          maximum: null,
          availability: "unavailable" as const,
          sampleCount: 0,
          source: "meta_age_checkpoint_7d",
        },
        shares: {
          value: null,
          median: null,
          minimum: null,
          maximum: null,
          availability: "unavailable" as const,
          sampleCount: 0,
          source: "meta_age_checkpoint_7d",
        },
      },
    };
    const hashtagFormatPerformance = {
      ...hashtagPerformance,
      dimension: "publishingHashtagFormat",
      value: JSON.stringify(["ครีมกันแดด", "video"]),
      metrics: {
        ...hashtagPerformance.metrics,
        views: {
          ...hashtagPerformance.metrics.views,
          value: 90,
          median: 90,
          sampleCount: 2,
        },
      },
    };
    const csvHashtagPerformance = {
      hashtag: "ครีมกันแดด",
      postCount: 1,
      metrics: {
        views: [
          {
            mean: 120,
            median: 120,
            minimum: 120,
            maximum: 120,
            sampleCount: 1,
            eligibleCount: 1,
            coverage: 1,
            unit: "views",
            period: "lifetime",
            source: "meta_csv:Views",
          },
        ],
      },
      followsPer1000Views: [],
      contentTypeCohorts: [],
    };
    const summary = aggregatePageContentKeywords(
      [
        {
          socialPostId: 1,
          providerPostId: "fb-1",
          publishedAt: null,
          contentText: "#ครีมกันแดด",
          keywords: [
            { value: "ผิวแพ้ง่าย", provenance: "source_fact" },
            {
              value: "กันแดดอย่างปลอดภัย",
              provenance: "hypothesis",
              termType: "knowledge_topic",
            },
          ],
          product: null,
        },
      ],
      {
        performanceCohorts: [hashtagPerformance, hashtagFormatPerformance],
        csvHashtagCohorts: [csvHashtagPerformance],
      }
    );

    expect(summary.terms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "publishing_hashtag:ครีมกันแดด",
          termType: "publishing_hashtag",
          postCount: 1,
          agePerformance: [hashtagPerformance],
          agePerformanceByContentType: [
            { ...hashtagFormatPerformance, contentType: "video" },
          ],
          csvPerformance: csvHashtagPerformance,
        }),
        expect.objectContaining({
          id: "content_topic:ผิวแพ้ง่าย",
          termType: "content_topic",
          source: "verified_content_keyword",
          agePerformance: [],
        }),
        expect.objectContaining({
          id: "knowledge_topic:กันแดดอย่างปลอดภัย",
          termType: "knowledge_topic",
          source: "hypothesis_knowledge_topic",
          agePerformance: [],
        }),
      ])
    );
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
