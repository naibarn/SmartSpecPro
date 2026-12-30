import { describe, expect, it } from "vitest";

import { collectMarketplaceAutoReviewCharacterLineage } from "../marketplaceAutoReviewJobPreviewService";

describe("Marketplace Auto Review character series lineage", () => {
  it("keeps explicit series ids and recovers selected character ids from older manifests", () => {
    expect(
      collectMarketplaceAutoReviewCharacterLineage({
        characterSeriesIds: ["12", 12],
        customReferenceManifest: [
          {
            role: "character",
            vdCharacterId: "42",
          },
          {
            role: "character",
            vdCharacterId: "43",
            vdSeriesId: "13",
          },
          {
            role: "product",
            vdCharacterId: "99",
            vdSeriesId: "14",
          },
        ],
      })
    ).toEqual({
      seriesIds: ["12", "13"],
      characterIds: ["42", "43"],
    });
  });
});
