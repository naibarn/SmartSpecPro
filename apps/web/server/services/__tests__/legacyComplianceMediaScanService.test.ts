import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getTenantFeatureFlags: vi.fn(),
  getDb: vi.fn(),
}));

vi.mock("../tenantFeatureFlagService", () => ({ getTenantFeatureFlags: mocks.getTenantFeatureFlags }));
vi.mock("../db", () => ({ getDb: mocks.getDb }));

import {
  getLegacyMediaScanCandidatesForPublish,
  requestLegacyComplianceMediaScans,
} from "../legacyComplianceMediaScanService";

function makeReadDb(rows: unknown[] = []) {
  const query = {
    from: () => query,
    where: async () => rows,
  };
  return { select: () => query } as any;
}

describe("Legacy compliance media scans", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getTenantFeatureFlags.mockResolvedValue({ documentOcrExternalProcessing: false });
    mocks.getDb.mockResolvedValue(null);
  });

  it("requires explicit processing consent before reading feature or database state", async () => {
    await expect(requestLegacyComplianceMediaScans({
      tenantId: "tenant-1",
      userId: 7,
      mediaRefs: ["asset-1"],
      processingConsentAccepted: false,
      db: makeReadDb(),
    })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    expect(mocks.getTenantFeatureFlags).not.toHaveBeenCalled();
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("fails closed when external OCR/vision processing is not enabled for the tenant", async () => {
    await expect(requestLegacyComplianceMediaScans({
      tenantId: "tenant-1",
      userId: 7,
      mediaRefs: ["asset-1"],
      processingConsentAccepted: true,
      db: makeReadDb(),
    })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    expect(mocks.getTenantFeatureFlags).toHaveBeenCalledWith("tenant-1");
  });

  it("does not fetch or scan external URLs that are not tenant-owned media assets", async () => {
    mocks.getTenantFeatureFlags.mockResolvedValue({ documentOcrExternalProcessing: true });
    const db = makeReadDb([]);

    await expect(requestLegacyComplianceMediaScans({
      tenantId: "tenant-1",
      userId: 7,
      mediaRefs: ["https://external.example/creative.mp4"],
      processingConsentAccepted: true,
      db,
    })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    await expect(getLegacyMediaScanCandidatesForPublish({
      tenantId: "tenant-1",
      userId: 7,
      mediaRefs: ["https://external.example/creative.mp4"],
      db,
    })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });

  it("requires an authenticated owner and current receipt for commercial media", async () => {
    await expect(getLegacyMediaScanCandidatesForPublish({
      tenantId: "tenant-1",
      userId: undefined,
      mediaRefs: ["owned-media-ref"],
      db: makeReadDb(),
    })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
});
