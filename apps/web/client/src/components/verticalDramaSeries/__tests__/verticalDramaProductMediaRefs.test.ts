import { describe, expect, it } from "vitest";

import { collectVerticalDramaProductFrameMediaRefs } from "@/components/verticalDramaSeries/verticalDramaProductMediaRefs";

describe("collectVerticalDramaProductFrameMediaRefs", () => {
  it("returns only distinct numeric assets from product-linked shots", () => {
    expect(
      collectVerticalDramaProductFrameMediaRefs({
        tieInEnabled: true,
        tiedShotNumbers: [2, 4],
        frames: [
          { shotNumber: 1, approvedMediaAssetId: "101" },
          { shotNumber: 2, approvedMediaAssetId: 102 },
          { shotNumber: 4, approvedMediaAssetId: "102" },
          {
            shotNumber: 4,
            approvedMediaAssetId: "https://cdn.example/frame.png",
          },
        ],
      })
    ).toEqual([{ mediaRef: "102", shotNumber: 2 }]);
  });

  it("does not scan frames when the commercial tie-in is disabled", () => {
    expect(
      collectVerticalDramaProductFrameMediaRefs({
        tieInEnabled: false,
        tiedShotNumbers: [1],
        frames: [{ shotNumber: 1, approvedMediaAssetId: "101" }],
      })
    ).toEqual([]);
  });

  it("caps a single scan request at the shared service's ten-asset limit", () => {
    expect(
      collectVerticalDramaProductFrameMediaRefs({
        tieInEnabled: true,
        tiedShotNumbers: Array.from({ length: 12 }, (_, index) => index + 1),
        frames: Array.from({ length: 12 }, (_, index) => ({
          shotNumber: index + 1,
          approvedMediaAssetId: String(index + 1),
        })),
      })
    ).toHaveLength(10);
  });
});
