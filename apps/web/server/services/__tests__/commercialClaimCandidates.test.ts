import { describe, expect, it } from "vitest";

import { collectCommercialClaimText, detectCommercialClaimCandidates } from "../commercialClaimCandidates";

describe("commercial claim candidates", () => {
  it("collects bounded user-facing script, caption, hashtag, subtitle, and overlay fields", () => {
    expect(collectCommercialClaimText({
      contentText: "ดูรายละเอียดสินค้า",
      metadata: {
        snapshot: { caption: "เห็นผลทันที", hashtags: ["#ลดน้ำหนัก 5 กิโล"] },
        storyboard: [{ dialogue: "ผลิตภัณฑ์นี้รักษาโรคได้" }],
        unrelated: { privateNote: "100% guaranteed" },
      },
    })).toEqual([
      "ดูรายละเอียดสินค้า",
      "เห็นผลทันที",
      "#ลดน้ำหนัก 5 กิโล",
      "ผลิตภัณฑ์นี้รักษาโรคได้",
    ]);
  });

  it("returns advisory reason codes without retaining claim text or making a decision", () => {
    expect(detectCommercialClaimCandidates([
      "ผลิตภัณฑ์นี้รักษาโรคได้",
      "เห็นผลทันที รับประกันผล",
    ])).toEqual([
      { reasonCode: "CLAIM_REVIEW_THERAPEUTIC_OUTCOME", confidence: 0.85 },
      { reasonCode: "CLAIM_REVIEW_GUARANTEE_OR_SAFETY", confidence: 0.85 },
      { reasonCode: "CLAIM_REVIEW_FINANCIAL_OR_MEASUREMENT", confidence: 0.85 },
    ]);
    expect(detectCommercialClaimCandidates(["สินค้าคุณภาพดี ใช้งานง่าย"])).toEqual([]);
  });
});
