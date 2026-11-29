import { beforeEach, describe, expect, it, vi } from "vitest";

import { marketplaceAutoReviewRuns, verticalDramaSeries } from "../../../drizzle/schema";
import { getDb } from "../../db";
import {
  assertMarketplaceAutoReviewSeriesFacebookPage,
  getMarketplaceAutoReviewFacebookPagePreference,
} from "../marketplaceAutoReviewFacebookPagePreferenceService";

vi.mock("../../db", () => ({ getDb: vi.fn() }));

const auth = { userId: 7, tenantId: "tenant-1", runId: "review-1" };
const character = (seriesId: string) => ({ role: "character", vdCharacterId: "12", vdSeriesId: seriesId });

function fakePreference(metadataJson: Record<string, unknown>, seriesPageId: number | null) {
  const from = vi.fn((table: unknown) => ({
    where: () => ({
      limit: async () => table === marketplaceAutoReviewRuns
        ? [{ metadataJson }]
        : seriesPageId ? [{ pageId: seriesPageId }] : [],
    }),
  }));
  vi.mocked(getDb).mockResolvedValue({ select: () => ({ from }) } as unknown as Awaited<ReturnType<typeof getDb>>);
  return from;
}

describe("Auto Review Facebook Page routing", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses the persisted active cast series and preserves an existing deliberate override", async () => {
    const lookup = fakePreference({
      customReferenceManifest: [character("9"), character("9"), { ...character("3"), active: false }],
      facebookPublishing: { selectedPageId: 42 },
    }, 18);

    await expect(getMarketplaceAutoReviewFacebookPagePreference(auth)).resolves.toEqual({
      pageId: 42, seriesPageId: 18, seriesRouting: "linked",
    });
    expect(lookup).toHaveBeenCalledWith(verticalDramaSeries);
  });

  it("refuses to guess which series governs a mixed-series job", async () => {
    const lookup = fakePreference({ customReferenceManifest: [character("9"), character("10")] }, 18);
    await expect(getMarketplaceAutoReviewFacebookPagePreference(auth)).resolves.toEqual({
      pageId: null, seriesPageId: null, seriesRouting: "multiple_series",
    });
    expect(lookup).not.toHaveBeenCalledWith(verticalDramaSeries);
  });

  it("rejects a stale automatic Page at submission and accepts the current Page", async () => {
    fakePreference({ customReferenceManifest: [character("9")] }, 18);
    await expect(assertMarketplaceAutoReviewSeriesFacebookPage({ ...auth, pageId: 42 }))
      .rejects.toThrow("AUTO_REVIEW_FACEBOOK_SERIES_PAGE_CHANGED");
    await expect(assertMarketplaceAutoReviewSeriesFacebookPage({ ...auth, pageId: 18 }))
      .resolves.toBeUndefined();
  });
});
