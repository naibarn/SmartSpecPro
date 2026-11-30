import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));

import {
  readMarketplaceAutoReviewUnpublishedDraft,
  saveMarketplaceAutoReviewUnpublishedDraft,
} from "../marketplaceAutoReviewDraftService";

const validDraft = {
  schemaVersion: 1,
  format: "facebook_reel",
  savedAt: "2026-11-30T12:00:00.000Z",
  snapshot: { caption: "Draft caption", hashtags: ["#review"] },
  contentDigest: "a".repeat(64),
};

beforeEach(() => vi.clearAllMocks());

describe("readMarketplaceAutoReviewUnpublishedDraft", () => {
  it("reads only the requested format from the tenant-scoped run projection", () => {
    const metadata = {
      complianceDrafts: {
        facebook_reel: validDraft,
        facebook_photo_post: { ...validDraft, format: "facebook_photo_post" },
      },
    };

    expect(readMarketplaceAutoReviewUnpublishedDraft(metadata, "facebook_reel")).toEqual(validDraft);
    expect(readMarketplaceAutoReviewUnpublishedDraft(metadata, "facebook_photo_post")).toEqual({
      ...validDraft,
      format: "facebook_photo_post",
    });
  });

  it("ignores malformed or mismatched draft metadata", () => {
    expect(readMarketplaceAutoReviewUnpublishedDraft({ complianceDrafts: { facebook_reel: { ...validDraft, contentDigest: "bad" } } }, "facebook_reel")).toBeNull();
    expect(readMarketplaceAutoReviewUnpublishedDraft({ complianceDrafts: { facebook_reel: { ...validDraft, format: "facebook_photo_post" } } }, "facebook_reel")).toBeNull();
    expect(readMarketplaceAutoReviewUnpublishedDraft({ complianceDrafts: "not-an-object" }, "facebook_reel")).toBeNull();
  });

  it("saves an unpublished snapshot with run, tenant, and user scoped in the update", async () => {
    const returning = vi.fn().mockResolvedValue([{ id: "run-1" }]);
    const where = vi.fn().mockReturnValue({ returning });
    const set = vi.fn().mockReturnValue({ where });
    mocks.getDb.mockResolvedValue({ update: vi.fn().mockReturnValue({ set }) });

    const saved = await saveMarketplaceAutoReviewUnpublishedDraft({
      tenantId: "tenant-1",
      userId: 42,
      runId: "run-1",
      format: "facebook_reel",
      snapshot: { caption: "Unpublished copy", hashtags: ["#review"] },
      savedAt: "2026-11-30T12:00:00.000Z",
    });

    expect(saved).toEqual({ runId: "run-1", format: "facebook_reel", savedAt: "2026-11-30T12:00:00.000Z" });
    const dialect = new PgDialect();
    const scopeQuery = dialect.sqlToQuery(where.mock.calls[0][0]);
    expect(scopeQuery.params).toEqual(expect.arrayContaining(["run-1", "tenant-1", 42]));
    const metadataQuery = dialect.sqlToQuery(set.mock.calls[0][0].metadataJson);
    expect(metadataQuery.params).toContain("facebook_reel");
    expect(metadataQuery.params.some(value => String(value).includes("Unpublished copy"))).toBe(true);
  });

  it("does not save when the caller does not own the run in the given tenant", async () => {
    const returning = vi.fn().mockResolvedValue([]);
    const where = vi.fn().mockReturnValue({ returning });
    const set = vi.fn().mockReturnValue({ where });
    mocks.getDb.mockResolvedValue({ update: vi.fn().mockReturnValue({ set }) });

    await expect(saveMarketplaceAutoReviewUnpublishedDraft({
      tenantId: "tenant-other",
      userId: 99,
      runId: "run-1",
      format: "facebook_photo_post",
      snapshot: { variant: "product_reference", caption: "Unpublished copy" },
    })).rejects.toThrow("AUTO_REVIEW_RUN_NOT_FOUND");
  });
});
