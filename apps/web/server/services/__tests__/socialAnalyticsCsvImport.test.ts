import { describe, expect, it } from "vitest";

import {
  assertSocialAnalyticsCsvPageIdentity,
  buildSocialCsvImportIdentityIndex,
  normalizeSocialPermalink,
  parseSocialAnalyticsCsv,
  reconcileSocialAnalyticsCsvPageIdentity,
  reconcileSocialAnalyticsCsvRow,
  reconcileSocialAnalyticsCsvRowWithIndex,
} from "../socialAnalyticsCsvImport";
import { buildSocialGrowthCsvPerformanceReport } from "../socialGrowth/performanceWindows";

function encodeCsvRow(values: string[]): string {
  return values
    .map(value => `"${value.replace(/"/gu, '""')}"`)
    .join(",");
}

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

  it("parses Thai Meta Business Suite headers and feeds post metrics into the report", () => {
    const headers = [
      "ID โพสต์",
      "ID เพจ",
      "ชื่อเพจ",
      "ชื่อ",
      "ระยะเวลา (วินาที)",
      "เวลาที่เผยแพร่",
      "ลิงก์ถาวร",
      "ประเภทโพสต์",
      "ความคิดเห็นเกี่ยวกับข้อมูล",
      "วันที่",
      "ความคิดเห็น",
      "การเผยแพร่",
      "รายได้โดยประมาณ (USD)",
      "การสร้างรายได้จากเนื้อหา (USD)",
      "อิมเพรสชั่น",
      "การโต้ตอบ",
      "จำนวนผู้ติดตามสุทธิ",
      "ความรู้สึก",
      "รายการที่บันทึก",
      "การแชร์",
      "ผู้ชม",
      "ยอดดู",
      "จำนวนวินาทีที่รับชมโดยเฉลี่ย",
      "จำนวนวินาทีที่รับชม",
    ];
    const values = [
      "1149191001213836",
      "100083688407011",
      "เรื่องดีมาเล่า",
      "ล้างมือให้ทั่วถึง, ดูแลผิวอย่างอ่อนโยน\n\n#Protex #ล้างมือ",
      "50",
      "12/13/2026 06:25",
      "https://www.facebook.com/reel/2342374040016917/",
      "คลิป Reels",
      "",
      "อายุการใช้งาน",
      "0",
      "+0.6x",
      "0",
      "0",
      "85",
      "1",
      "0",
      "1",
      "0",
      "1",
      "83",
      "102",
      "14.06",
      "1167.02",
    ];
    const result = parseSocialAnalyticsCsv({
      originalTimezone: "Asia/Bangkok",
      csvText: `\uFEFF${encodeCsvRow(headers)}\r\n${encodeCsvRow(values)}`,
    });

    expect(result.rows).toHaveLength(1);
    const row = result.rows[0]!;
    expect(row).toMatchObject({
      postId: "1149191001213836",
      pageId: "100083688407011",
      pageName: "เรื่องดีมาเล่า",
      permalink: "https://www.facebook.com/reel/2342374040016917/",
      publishedAt: "2026-12-12T23:25:00.000Z",
      contentType: "reel",
      observedAtRaw: "อายุการใช้งาน",
      invalidFields: [],
    });
    expect(row.contentText).toContain("#Protex #ล้างมือ");
    const metrics = Object.values(row.metrics);
    const metric = (name: string) =>
      metrics.find(value => value.canonicalName === name);
    expect(metric("views")).toMatchObject({ value: 102, period: "lifetime" });
    expect(metric("reach")).toMatchObject({ value: 83, period: "lifetime" });
    expect(metric("impressions")).toMatchObject({
      value: 85,
      period: "lifetime",
    });
    expect(metric("engagements")).toMatchObject({
      value: 1,
      period: "lifetime",
    });
    expect(metric("follows")).toMatchObject({ value: 0, status: "available" });
    expect(metric("average_watch_time")).toMatchObject({ value: 14.06 });
    expect(metric("watch_time")).toMatchObject({ value: 1167.02 });
    expect(metric("revenue")).toMatchObject({
      value: 0,
      unit: "USD",
      status: "available",
    });
    expect(metric("content_monetization_revenue")).toMatchObject({
      value: 0,
      unit: "USD",
      status: "available",
    });

    const report = buildSocialGrowthCsvPerformanceReport([
      {
        providerPostId: row.postId,
        importedAt: "2026-12-14T00:00:00.000Z",
        sourceFileName: "meta-insights.csv",
        sourceFileDigest: result.fileDigest,
        sourceDefinition: {
          contentText: row.contentText,
          contentType: row.contentType,
          publishedAt: row.publishedAt,
          permalink: row.permalink,
        },
        metrics: row.metrics,
      },
    ]);
    expect(report.posts[0]).toMatchObject({
      providerPostId: "1149191001213836",
      contentType: "reel",
      metrics: {
        views: { value: 102, period: "lifetime" },
        reach: { value: 83, period: "lifetime" },
        impressions: { value: 85, period: "lifetime" },
        engagements: { value: 1, period: "lifetime" },
        follows: { value: 0, period: "lifetime" },
        average_watch_time: { value: 14.06 },
        revenue: { value: 0, unit: "USD" },
        content_monetization_revenue: { value: 0, unit: "USD" },
      },
    });
    expect(report.posts[0]?.permalink).toContain("facebook.com/reel/");
    expect(report.contentTypeCohorts[0]).toMatchObject({
      contentType: "reel",
      postCount: 1,
      metrics: expect.objectContaining({
        revenue: [expect.objectContaining({ sampleCount: 1 })],
        content_monetization_revenue: [
          expect.objectContaining({ sampleCount: 1 }),
        ],
      }),
    });
    expect(report.hashtagCohorts.map(cohort => cohort.hashtag)).toContain(
      "protex"
    );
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

describe("social analytics CSV Page binding", () => {
  it("uses the Meta export Post ID when the connected Page ID matches", () => {
    const result = reconcileSocialAnalyticsCsvPageIdentity({
      rows: [
        {
          pageId: "selected-page",
          pageName: "Selected Page",
          postId: "csv-post-id",
          videoId: null,
          permalink: "https://facebook.com/reel/legacy-permalink-id/",
          publishedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      expectedProviderPageId: "selected-page",
      expectedPageName: "Selected Page",
      resolvedRows: [
        {
          status: "ambiguous" as const,
          candidate: null,
          candidates: [
            {
              providerPostId: "legacy-db-id",
              providerVideoIds: [],
              permalinks: ["https://facebook.com/reel/legacy-permalink-id/"],
              identityOrigin: "page_record" as const,
            },
          ],
          rowNumber: 2,
        },
      ],
    });

    expect(result.resolvedRows[0]).toMatchObject({
      status: "matched",
      candidate: {
        providerPostId: "csv-post-id",
        identityOrigin: "csv_page_export",
      },
    });
  });

  it("accepts a complete export when its Page name matches the selected Page", () => {
    const result = reconcileSocialAnalyticsCsvPageIdentity({
      rows: [
        {
          pageId: "export-page",
          pageName: " เรื่องดีมาเล่า ",
          postId: "export-post-1",
          videoId: null,
          permalink: "https://facebook.com/reel/export-1/",
          publishedAt: "2026-12-01T00:00:00.000Z",
        },
        {
          pageId: "export-page",
          pageName: "เรื่องดีมาเล่า",
          postId: "export-post-2",
          videoId: null,
          permalink: "https://facebook.com/reel/export-2/",
          publishedAt: "2026-12-02T00:00:00.000Z",
        },
      ],
      expectedProviderPageId: "connected-page",
      expectedPageName: "เรื่องดีมาเล่า",
      resolvedRows: [
        {
          status: "ambiguous" as const,
          candidate: null,
          candidates: [],
          rowNumber: 2,
        },
        {
          status: "unmatched" as const,
          candidate: null,
          candidates: [],
          rowNumber: 3,
        },
      ],
    });

    expect(result.mismatch).toMatchObject({
      csvPageIds: ["export-page"],
      selectedProviderPageId: "connected-page",
      verifiedRows: 2,
      identitySource: "csv_page_name",
    });
    expect(result.resolvedRows.map(row => row.status)).toEqual([
      "matched",
      "matched",
    ]);
    expect(
      result.resolvedRows.map(row => row.candidate?.providerPostId)
    ).toEqual(["export-post-1", "export-post-2"]);
  });

  it("does not use the Page-name fallback for a mixed-Page export", () => {
    expect(() =>
      reconcileSocialAnalyticsCsvPageIdentity({
        rows: [
          {
            pageId: "export-page-1",
            pageName: "เรื่องดีมาเล่า",
            postId: "export-post-1",
          },
          {
            pageId: "export-page-2",
            pageName: "เรื่องดีมาเล่า",
            postId: "export-post-2",
          },
        ],
        expectedProviderPageId: "connected-page",
        expectedPageName: "เรื่องดีมาเล่า",
        resolvedRows: [
          {
            status: "matched" as const,
            candidate: {
              providerPostId: "export-post-1",
              providerVideoIds: [],
              permalinks: [],
              identityOrigin: "csv_post_id" as const,
            },
            candidates: [],
          },
          {
            status: "matched" as const,
            candidate: {
              providerPostId: "export-post-2",
              providerVideoIds: [],
              permalinks: [],
              identityOrigin: "csv_post_id" as const,
            },
            candidates: [],
          },
        ],
      })
    ).toThrow("SOCIAL_ANALYTICS_CSV_PAGE_ID_MISMATCH");
  });

  it("rejects exports whose embedded Page ID does not match the selected Page", () => {
    expect(() =>
      assertSocialAnalyticsCsvPageIdentity(
        [{ pageId: "100083688407011" }, { pageId: null }],
        "100083688407011"
      )
    ).not.toThrow();
    expect(() =>
      assertSocialAnalyticsCsvPageIdentity(
        [{ pageId: "different-page" }],
        "100083688407011"
      )
    ).toThrow("SOCIAL_ANALYTICS_CSV_PAGE_ID_MISMATCH");
    expect(() =>
      assertSocialAnalyticsCsvPageIdentity(
        [{ pageId: "100083688407011" }, { pageId: "different-page" }],
        "100083688407011"
      )
    ).toThrow("SOCIAL_ANALYTICS_CSV_PAGE_ID_MISMATCH");
  });

  it("accepts only selected-Page post records when Meta Page IDs differ", () => {
    const result = reconcileSocialAnalyticsCsvPageIdentity({
      rows: [{ pageId: "100083688407011" }, { pageId: "100083688407011" }],
      expectedProviderPageId: "100890042715380",
      resolvedRows: [
        {
          status: "matched" as const,
          candidate: {
            providerPostId: "page-post",
            providerVideoIds: [],
            permalinks: [],
            identityOrigin: "page_record" as const,
          },
          candidates: [],
          rowNumber: 1,
        },
        {
          status: "matched" as const,
          candidate: {
            providerPostId: "csv-only-post",
            providerVideoIds: [],
            permalinks: [],
            identityOrigin: "csv_post_id" as const,
          },
          candidates: [],
          rowNumber: 2,
        },
      ],
    });

    expect(result.mismatch).toEqual({
      csvPageIds: ["100083688407011"],
      selectedProviderPageId: "100890042715380",
      verifiedRows: 1,
      identitySource: "page_records",
    });
    expect(result.resolvedRows.map(row => row.status)).toEqual([
      "matched",
      "unmatched",
    ]);
    expect(result.resolvedRows[1]).toMatchObject({
      candidate: null,
      candidates: [],
    });
  });

  it("still rejects a mismatched Page ID when no post can be verified", () => {
    expect(() =>
      reconcileSocialAnalyticsCsvPageIdentity({
        rows: [{ pageId: "another-page" }],
        expectedProviderPageId: "selected-page",
        resolvedRows: [
          {
            status: "matched" as const,
            candidate: {
              providerPostId: "csv-only-post",
              providerVideoIds: [],
              permalinks: [],
              identityOrigin: "csv_post_id" as const,
            },
            candidates: [],
          },
        ],
      })
    ).toThrow("SOCIAL_ANALYTICS_CSV_PAGE_ID_MISMATCH");
  });

  it("preserves CSV-only reconciliation when Page IDs agree", () => {
    const result = reconcileSocialAnalyticsCsvPageIdentity({
      rows: [{ pageId: "selected-page" }],
      expectedProviderPageId: "selected-page",
      resolvedRows: [
        {
          status: "matched" as const,
          candidate: {
            providerPostId: "csv-only-post",
            providerVideoIds: [],
            permalinks: [],
            identityOrigin: "csv_post_id" as const,
          },
          candidates: [],
        },
      ],
    });

    expect(result.mismatch).toBeNull();
    expect(result.resolvedRows[0]?.status).toBe("matched");
  });
});

describe("three-second CSV counts", () => {
  it("keeps 24h and 7d observations separate and excludes clips shorter than three seconds", async () => {
    const { aggregateHookObservations } = await import("../socialAnalyticsService");
    const parsed = parseSocialAnalyticsCsv({
      originalTimezone: "UTC",
      csvText: [
        "Post ID,Report Date,eligible_starts,starts_reached_3_seconds,metric_version,observation_window,traffic_type,content_category",
        "p-1,2026-12-02 12:00:00,400,240,1,24h,organic,beauty",
        "p-2,2026-12-02 12:00:00,100,60,1,24h,organic,beauty",
        "p-1,2026-12-08 12:00:00,900,450,1,7d,organic,beauty",
        "p-3,2026-12-02 12:00:00,100,90,1,24h,organic,beauty",
      ].join("\n"),
    });
    const groups = aggregateHookObservations(parsed.rows.map((row, index) => ({
      provider_post_id: row.postId!,
      metadata: { creativeAttribution: { format: "reel", durationSeconds: index === 3 ? 2 : 12,
        openingHookMechanism: "macro_reveal", openingHookIntensity: "attention" } },
      metrics: row.metrics, raw_source_values: row.rawValues, captured_at: row.observedAt!,
      post_age_seconds: index === 2 ? 604800 : 86400,
    })));
    expect(groups).toHaveLength(2);
    expect(groups.find(group => group.window === "24h")).toMatchObject({ starts: 500, reached: 300, rate: 60 });
    expect(groups.find(group => group.window === "7d")).toMatchObject({ starts: 900, rate: 50 });
  });

  it("preserves explicit lifetime count definitions and the observation time", () => {
    const result = parseSocialAnalyticsCsv({
      originalTimezone: "UTC",
      csvText: "Post ID,Report Date,eligible_starts,starts_reached_3_seconds\np-1,2026-12-02 12:00:00,100,60",
    });
    expect(result.rows[0]?.observedAt).toBe("2026-12-02T12:00:00.000Z");
    const metrics = Object.values(result.rows[0]!.metrics);
    expect(metrics).toEqual(expect.arrayContaining([
      expect.objectContaining({ canonicalName: "eligible_starts", value: 100, period: "lifetime", unit: "count" }),
      expect.objectContaining({ canonicalName: "starts_reached_3_seconds", value: 60, period: "lifetime", unit: "count" }),
    ]));
  });
});
