import { describe, expect, it } from "vitest";

import {
  buildSocialCsvImportIdentityIndex,
  normalizeSocialPermalink,
  parseSocialAnalyticsCsv,
  reconcileSocialAnalyticsCsvRow,
  reconcileSocialAnalyticsCsvRowWithIndex,
} from "../socialAnalyticsCsvImport";

describe("social analytics CSV import parser", () => {
  it("preserves source definitions, true zero, missing metrics, and local timezone", () => {
    const result = parseSocialAnalyticsCsv({
      originalTimezone: "Asia/Bangkok",
      csvText: [
        "Post ID,Video ID,Permalink,Published At,Report Date,Content Type,Lifetime Views,7-day Views,Reach,Average Watch Time,Revenue,Duration,Comments,Caption",
        'post-1,video-1,"https://www.facebook.com/Page/posts/post-1?utm_source=dashboard",2026-12-01 12:30:00,2026-12-02,Reel,0,5,23,00:01:30,$12.50,00:00:20,N/A,"A caption, with a comma"',
      ].join("\r\n"),
    });

    expect(result.rows).toHaveLength(1);
    const row = result.rows[0]!;
    expect(row.publishedAt).toBe("2026-12-01T05:30:00.000Z");
    expect(row.observedAt).toBe("2026-12-01T17:00:00.000Z");
    expect(row.contentType).toBe("reel");
    expect(row.contentText).toBe("A caption, with a comma");
    expect(row.rawValues.caption_14).toBe("A caption, with a comma");
    const metrics = Object.values(row.metrics);
    expect(
      metrics.find(metric => metric.rawHeader === "Lifetime Views")
    ).toMatchObject({
      canonicalName: "views",
      value: 0,
      period: "lifetime",
      status: "available",
    });
    expect(
      metrics.find(metric => metric.rawHeader === "7-day Views")
    ).toMatchObject({
      canonicalName: "views",
      value: 5,
      period: "age:7d",
    });
    expect(
      metrics.find(metric => metric.rawHeader === "Average Watch Time")
    ).toMatchObject({
      value: 90,
      status: "available",
    });
    expect(
      metrics.find(metric => metric.rawHeader === "Comments")
    ).toMatchObject({
      value: null,
      status: "missing",
    });
  });

  it("keeps multiple definitions for one metric in separate fields", () => {
    const result = parseSocialAnalyticsCsv({
      csvText:
        "Post ID,Date,Views,Lifetime Views,7-day Views\npost-1,Lifetime,12,10,4",
    });
    expect(Object.keys(result.rows[0]!.metrics)).toHaveLength(3);
    expect(
      new Set(
        Object.values(result.rows[0]!.metrics).map(metric => metric.period)
      )
    ).toEqual(new Set(["lifetime", "age:7d"]));
  });

  it("combines separate publish date and publish time columns", () => {
    const result = parseSocialAnalyticsCsv({
      originalTimezone: "Asia/Bangkok",
      csvText:
        "Post ID,Publish Date,Publish Time,Views\npost-1,2026-12-01,12:30 PM,10",
    });
    expect(result.rows[0]?.publishedAt).toBe("2026-12-01T05:30:00.000Z");
  });

  it("marks exact duplicate source rows without merging different definitions", () => {
    const result = parseSocialAnalyticsCsv({
      csvText: "Post ID,Views\npost-1,10\npost-1,10\npost-1,11",
    });
    expect(result.rows.map(row => row.duplicateOfRowNumber)).toEqual([
      null,
      2,
      null,
    ]);
  });

  it("bounds input and rejects malformed or unsupported CSV", () => {
    expect(() =>
      parseSocialAnalyticsCsv({
        csvText: 'Post ID,Views\n"post-1,12',
      })
    ).toThrow("SOCIAL_ANALYTICS_CSV_UNCLOSED_QUOTE");
    expect(() =>
      parseSocialAnalyticsCsv({ csvText: "Name,Unknown\nA,B" })
    ).toThrow("SOCIAL_ANALYTICS_CSV_UNSUPPORTED_HEADERS");
  });
});

describe("social analytics CSV identity reconciliation", () => {
  const candidates = [
    {
      providerPostId: "post-1",
      providerVideoIds: ["video-1"],
      permalinks: ["https://www.facebook.com/Page/posts/post-1"],
    },
    {
      providerPostId: "post-2",
      providerVideoIds: ["video-2"],
      permalinks: ["https://www.facebook.com/Page/posts/post-2"],
    },
  ];

  it("normalizes safe Facebook permalinks and ignores tracking parameters", () => {
    expect(
      normalizeSocialPermalink(
        "https://www.facebook.com/Page/posts/post-1?utm_source=dashboard#comments"
      )
    ).toBe("https://facebook.com/page/posts/post-1");
    expect(normalizeSocialPermalink("https://evil.example/post-1")).toBeNull();
  });

  it("matches by verified post, video, or permalink identity", () => {
    expect(
      reconcileSocialAnalyticsCsvRow(
        { postId: "post-1", videoId: "video-1", permalink: null },
        candidates
      ).status
    ).toBe("matched");
    expect(
      reconcileSocialAnalyticsCsvRow(
        { postId: null, videoId: "video-2", permalink: null },
        candidates
      ).status
    ).toBe("matched");
    expect(
      reconcileSocialAnalyticsCsvRow(
        {
          postId: null,
          videoId: null,
          permalink: "https://www.facebook.com/Page/posts/post-2?ref=x",
        },
        candidates
      ).status
    ).toBe("matched");
  });

  it("allows a CSV Post ID to establish page-scoped identity before Meta sync", () => {
    const index = buildSocialCsvImportIdentityIndex(
      [],
      [
        {
          postId: "csv-only-post",
          videoId: "csv-only-video",
          permalink: "https://www.facebook.com/page/posts/csv-only-post",
          publishedAt: "2026-12-01T00:00:00.000Z",
        },
      ]
    );
    const result = reconcileSocialAnalyticsCsvRowWithIndex(
      {
        postId: "csv-only-post",
        videoId: "csv-only-video",
        permalink: "https://www.facebook.com/page/posts/csv-only-post",
      },
      index
    );

    expect(result.status).toBe("matched");
    expect(result.candidates[0]).toMatchObject({
      providerPostId: "csv-only-post",
      identityOrigin: "csv_post_id",
    });
  });

  it("leaves conflicting identities ambiguous and unknown identities unmatched", () => {
    expect(
      reconcileSocialAnalyticsCsvRow(
        { postId: "post-1", videoId: "video-2", permalink: null },
        candidates
      ).status
    ).toBe("ambiguous");
    expect(
      reconcileSocialAnalyticsCsvRow(
        { postId: "unknown", videoId: null, permalink: null },
        candidates
      ).status
    ).toBe("unmatched");
  });
});
