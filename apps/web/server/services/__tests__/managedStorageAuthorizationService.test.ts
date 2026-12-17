import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({
  mockGetDb: vi.fn(),
  mockGetLibraryItemById: vi.fn(),
}));

vi.mock("../../db", () => ({
  getDb: (...args: unknown[]) => mocks.mockGetDb(...args),
}));
vi.mock("../libraryService", () => ({
  getLibraryItemById: (...args: unknown[]) =>
    mocks.mockGetLibraryItemById(...args),
}));

import { canReadManagedStorageKey } from "../managedStorageAuthorizationService";

type FeedbackAttachmentRow = {
  ticketTenantId: string | null;
  submittedBy: number;
  submittedByType: "human" | "system";
  internalComment?: boolean | null;
};

function makeDb(...results: unknown[][]) {
  let queryIndex = 0;
  const db: any = {
    select: vi.fn(() => {
      const chain: any = {};
      chain.from = vi.fn(() => chain);
      chain.innerJoin = vi.fn(() => chain);
      chain.leftJoin = vi.fn(() => chain);
      chain.where = vi.fn(() => chain);
      chain.limit = vi.fn(async () => results[queryIndex++] ?? []);
      return chain;
    }),
  };
  return db;
}

function setFeedbackAttachment(row: FeedbackAttachmentRow) {
  mocks.mockGetDb.mockResolvedValue(makeDb([], [row]));
}

describe("managedStorageAuthorizationService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows a stored Marketplace reference only for its tenant and owner", async () => {
    mocks.mockGetDb.mockResolvedValue(makeDb());
    const key = `marketplace-auto-review/references/tenant-1/24/${"a".repeat(64)}.png`;
    await expect(canReadManagedStorageKey(key, { tenantId: "tenant-1", userId: 24 })).resolves.toBe(true);
    await expect(canReadManagedStorageKey(key, { tenantId: "tenant-1", userId: 25 })).resolves.toBe(false);
    await expect(canReadManagedStorageKey(key, { tenantId: "tenant-2", userId: 24 })).resolves.toBe(false);
    await expect(canReadManagedStorageKey(key, null)).resolves.toBe(false);
  });

  it("allows the requesting user to preview completed successful worker artifacts", async () => {
    const key = "worker-artifacts/tenant-1/job-1/final.mp4";
    const db = makeDb([], [], [], [{ id: "artifact-1" }]);
    mocks.mockGetDb.mockResolvedValue(db);

    await expect(canReadManagedStorageKey(key, { tenantId: "tenant-1", userId: 24 })).resolves.toBe(true);

    const artifactQuery = new PgDialect().sqlToQuery(db.select.mock.results[3].value.where.mock.calls[0][0]);
    expect(artifactQuery.sql).toContain("'succeeded'");
    expect(artifactQuery.params).toContain(key);
    expect(artifactQuery.params).toContain("tenant-1");
    expect(artifactQuery.params).toContain(24);
  });

  it.each([
    ["logo", "logoUrl"],
    ["website-logo", "websiteLogoUrl"],
    ["favicon", "faviconUrl"],
  ])("allows only the saved %s of the viewer's active tenant", async (kind, field) => {
    const key = `tenants/tenant-1/${kind}/saved.png`;
    const db = makeDb([], [{ [field]: `/api/storage/files/${key}` }]);
    mocks.mockGetDb.mockResolvedValue(db);
    await expect(canReadManagedStorageKey(key, { tenantId: "tenant-1", userId: 24 })).resolves.toBe(true);
    const query = new PgDialect().sqlToQuery(db.select.mock.results[1].value.where.mock.calls[0][0]);
    expect(query.params).toEqual(["tenant-1", true]);
    expect(query.sql).toContain('"tenants"."id"');
    expect(query.sql).toContain('"tenants"."isActive"');
  });

  it("rejects another tenant's branding even for an admin", async () => {
    const db = makeDb([]);
    mocks.mockGetDb.mockResolvedValue(db);
    await expect(canReadManagedStorageKey("tenants/tenant-2/logo/saved.png", {
      tenantId: "tenant-1", userId: 24, role: "admin",
    })).resolves.toBe(false);
    expect(db.select).toHaveBeenCalledTimes(1);
  });

  it.each([
    undefined,
    {},
    { logoUrl: "/api/storage/files/tenants/tenant-1/logo/replaced.png" },
    { websiteLogoUrl: "/api/storage/files/tenants/tenant-1/logo/saved.png" },
    { logoUrl: "https://external.invalid/api/storage/files/tenants/tenant-1/logo/saved.png" },
  ])("denies missing, inactive, replaced or incorrectly registered branding: %j", async tenant => {
    mocks.mockGetDb.mockResolvedValue(makeDb([], tenant ? [tenant] : []));
    await expect(canReadManagedStorageKey("tenants/tenant-1/logo/saved.png", {
      tenantId: "tenant-1", userId: 24,
    })).resolves.toBe(false);
  });

  it("requires an authenticated viewer for tenant branding", async () => {
    const db = makeDb([]);
    mocks.mockGetDb.mockResolvedValue(db);
    await expect(canReadManagedStorageKey("tenants/tenant-1/logo/saved.png")).resolves.toBe(false);
    expect(db.select).toHaveBeenCalledTimes(1);
  });

  it("allows the owner to read tenant-scoped Media Studio uploads", async () => {
    mocks.mockGetDb.mockResolvedValue(makeDb([]));

    await expect(
      canReadManagedStorageKey("chat/uploads/tenant-1/24/upload-1.png", {
        tenantId: "tenant-1",
        userId: 24,
        role: "user",
      })
    ).resolves.toBe(true);

    await expect(
      canReadManagedStorageKey("chat/uploads/tenant-1/99/upload-1.png", {
        tenantId: "tenant-1",
        userId: 24,
        role: "user",
      })
    ).resolves.toBe(false);

    await expect(
      canReadManagedStorageKey("chat/uploads/tenant-2/24/upload-1.png", {
        tenantId: "tenant-1",
        userId: 24,
        role: "user",
      })
    ).resolves.toBe(false);
  });

  it("keeps legacy user-scoped Media Studio uploads readable only by their owner", async () => {
    mocks.mockGetDb.mockResolvedValue(makeDb([]));

    await expect(
      canReadManagedStorageKey("chat/uploads/24/legacy.png", {
        tenantId: "tenant-1",
        userId: 24,
        role: "user",
      })
    ).resolves.toBe(true);

    await expect(
      canReadManagedStorageKey("chat/uploads/24/legacy.png", {
        tenantId: "tenant-1",
        userId: 99,
        role: "user",
      })
    ).resolves.toBe(false);
  });

  it("authorizes managed Library URLs by storage key while keeping tenant and owner checks", async () => {
    const key = "media-library/tenant-1/task-1/original.png";
    const db = makeDb([], [], [{ id: 761 }]);
    mocks.mockGetDb.mockResolvedValue(db);
    mocks.mockGetLibraryItemById.mockImplementation(
      async (_id: number, actor: { tenantId: string; userId: number }) =>
        actor.tenantId === "tenant-1" && actor.userId === 24
          ? { id: 761 }
          : null,
    );

    await expect(
      canReadManagedStorageKey(key, {
        tenantId: "tenant-1",
        userId: 24,
        role: "user",
      }),
    ).resolves.toBe(true);

    const libraryLookup = db.select.mock.results[2]!.value;
    const query = new PgDialect().sqlToQuery(
      libraryLookup.where.mock.calls[0]![0],
    );
    expect(query.params).toContain(
      "/api/storage/files/media-library/tenant-1/task-1/original.png",
    );
    expect(query.params).toContain("tenant-1");

    const deniedDb = makeDb([], [], [{ id: 761 }]);
    mocks.mockGetDb.mockResolvedValue(deniedDb);
    await expect(
      canReadManagedStorageKey(key, {
        tenantId: "tenant-2",
        userId: 24,
        role: "user",
      }),
    ).resolves.toBe(false);
  });

  it("allows the owner to read Marketplace Capture images without making them public", async () => {
    mocks.mockGetDb.mockResolvedValue(makeDb([], [{ id: "asset-1" }]));

    await expect(
      canReadManagedStorageKey(
        "marketplace-captures/cap-1/images/product.png",
        {
          tenantId: "tenant-1",
          userId: 24,
          role: "user",
        }
      )
    ).resolves.toBe(true);

    mocks.mockGetDb.mockResolvedValue(makeDb([], []));
    await expect(
      canReadManagedStorageKey(
        "marketplace-captures/cap-1/images/product.png",
        {
          tenantId: "tenant-1",
          userId: 99,
          role: "user",
        }
      )
    ).resolves.toBe(false);
  });

  it("keeps legacy tenantless Marketplace Capture assets readable only by their owner", async () => {
    mocks.mockGetDb.mockResolvedValue(makeDb([], [{ id: "legacy-asset-1" }]));

    await expect(
      canReadManagedStorageKey(
        "marketplace-captures/legacy-cap/images/product.png",
        { tenantId: "tenant-1", userId: 24, role: "user" },
      ),
    ).resolves.toBe(true);

    mocks.mockGetDb.mockResolvedValue(makeDb([], []));
    await expect(
      canReadManagedStorageKey(
        "marketplace-captures/legacy-cap/images/product.png",
        { tenantId: "tenant-1", userId: 99, role: "user" },
      ),
    ).resolves.toBe(false);
  });

  it("allows an owner to read tenant-bound Marketplace Auto Review media", async () => {
    mocks.mockGetDb.mockResolvedValue(makeDb([], [{ id: "run-1" }]));

    await expect(
      canReadManagedStorageKey(
        "marketplace-auto-review/tenant-1/run-1/media/image/shot-1.png",
        { tenantId: "tenant-1", userId: 24, role: "user" },
      ),
    ).resolves.toBe(true);

    mocks.mockGetDb.mockResolvedValue(makeDb([], []));
    await expect(
      canReadManagedStorageKey(
        "marketplace-auto-review/run-1/manual-uploads/1-image-a.png",
        { tenantId: "tenant-1", userId: 99, role: "user" },
      ),
    ).resolves.toBe(false);
  });

  it("allows an active group member to read a shared Marketplace Capture image", async () => {
    mocks.mockGetDb.mockResolvedValue(
      makeDb([], [], [{ id: "shared-image-1" }])
    );

    await expect(
      canReadManagedStorageKey(
        "marketplace-captures/cap-1/images/shared-product.png",
        {
          tenantId: "tenant-1",
          userId: 24,
          role: "user",
        }
      )
    ).resolves.toBe(true);
  });

  it("allows an episode cover to broker only its owner's configured series watermark images", async () => {
    const watermark = {
      imageUrl: "/api/storage/files/vertical-drama/21/watermark/title.png",
      secondary: {
        imageUrl: "/api/storage/files/vertical-drama/21/watermark/channel.png",
      },
    };
    mocks.mockGetDb.mockResolvedValue(
      makeDb(
        [],
        [
          {
            watermark,
          },
        ]
      )
    );

    await expect(
      canReadManagedStorageKey("vertical-drama/21/watermark/title.png", {
        tenantId: "tenant-1",
        userId: 24,
        role: "user",
      })
    ).resolves.toBe(true);

    mocks.mockGetDb.mockResolvedValue(makeDb([], [{ watermark }]));
    await expect(
      canReadManagedStorageKey("vertical-drama/21/watermark/other.png", {
        tenantId: "tenant-1",
        userId: 24,
        role: "user",
      })
    ).resolves.toBe(false);
  });

  it("enforces tenant and user ownership for Presentation media assets", async () => {
    mocks.mockGetDb.mockResolvedValue(makeDb([], [{ id: 77 }]));

    await expect(
      canReadManagedStorageKey(
        "presentation/tenant-1/deck-7/image/slot-1/asset.png",
        {
          tenantId: "tenant-1",
          userId: 24,
          role: "user",
        }
      )
    ).resolves.toBe(true);

    mocks.mockGetDb.mockResolvedValue(makeDb([], []));
    await expect(
      canReadManagedStorageKey(
        "presentation/tenant-1/deck-7/image/slot-1/asset.png",
        {
          tenantId: "tenant-1",
          userId: 99,
          role: "user",
        }
      )
    ).resolves.toBe(false);
  });

  it("allows only the owner of a completed durable presentation export to download it", async () => {
    mocks.mockGetDb.mockResolvedValue(makeDb([], [{ id: 501 }]));

    await expect(
      canReadManagedStorageKey("presentation-exports/398/task-1.zip", {
        tenantId: "tenant-1",
        userId: 24,
        role: "user",
      })
    ).resolves.toBe(true);

    mocks.mockGetDb.mockResolvedValue(makeDb([], []));
    await expect(
      canReadManagedStorageKey("presentation-exports/398/task-1.zip", {
        tenantId: "tenant-1",
        userId: 99,
        role: "user",
      })
    ).resolves.toBe(false);
  });

  it("allows the human ticket owner to read a feedback attachment in the same tenant", async () => {
    setFeedbackAttachment({
      ticketTenantId: "tenant-1",
      submittedBy: 24,
      submittedByType: "human",
    });

    await expect(
      canReadManagedStorageKey("feedback/315/screenshot.png", {
        tenantId: "tenant-1",
        userId: 24,
        role: "user",
      })
    ).resolves.toBe(true);
  });

  it("blocks ticket owners from reading images attached to internal notes", async () => {
    setFeedbackAttachment({
      ticketTenantId: "tenant-1",
      submittedBy: 24,
      submittedByType: "human",
      internalComment: true,
    });

    await expect(
      canReadManagedStorageKey("feedback/315/internal-note.png", {
        tenantId: "tenant-1",
        userId: 24,
        role: "user",
      })
    ).resolves.toBe(false);

    setFeedbackAttachment({
      ticketTenantId: "tenant-1",
      submittedBy: 24,
      submittedByType: "human",
      internalComment: true,
    });
    await expect(
      canReadManagedStorageKey("feedback/315/internal-note.png", {
        tenantId: "tenant-1",
        userId: 99,
        role: "domain_admin",
      })
    ).resolves.toBe(true);
  });

  it("blocks a user from another ticket owner or tenant", async () => {
    setFeedbackAttachment({
      ticketTenantId: "tenant-1",
      submittedBy: 24,
      submittedByType: "human",
    });

    await expect(
      canReadManagedStorageKey("feedback/315/screenshot.png", {
        tenantId: "tenant-1",
        userId: 99,
        role: "user",
      })
    ).resolves.toBe(false);

    setFeedbackAttachment({
      ticketTenantId: "tenant-1",
      submittedBy: 24,
      submittedByType: "human",
    });

    await expect(
      canReadManagedStorageKey("feedback/315/screenshot.png", {
        tenantId: "tenant-2",
        userId: 24,
        role: "user",
      })
    ).resolves.toBe(false);
  });

  it("allows admins in the same tenant to read feedback attachments", async () => {
    setFeedbackAttachment({
      ticketTenantId: "tenant-1",
      submittedBy: 24,
      submittedByType: "human",
    });

    await expect(
      canReadManagedStorageKey("feedback/315/screenshot.png", {
        tenantId: "tenant-1",
        userId: 99,
        role: "domain_admin",
      })
    ).resolves.toBe(true);

    setFeedbackAttachment({
      ticketTenantId: "tenant-1",
      submittedBy: 24,
      submittedByType: "human",
    });

    await expect(
      canReadManagedStorageKey("feedback/315/screenshot.png", {
        tenantId: "tenant-2",
        userId: 99,
        role: "admin",
      })
    ).resolves.toBe(false);
  });

  it("allows admins to read legacy unscoped system-ticket attachments", async () => {
    setFeedbackAttachment({
      ticketTenantId: null,
      submittedBy: 24,
      submittedByType: "system",
    });

    await expect(
      canReadManagedStorageKey("feedback/304/screenshot.png", {
        tenantId: "tenant-1",
        userId: 99,
        role: "admin",
      })
    ).resolves.toBe(true);

    setFeedbackAttachment({
      ticketTenantId: null,
      submittedBy: 24,
      submittedByType: "system",
    });

    await expect(
      canReadManagedStorageKey("feedback/304/screenshot.png", {
        tenantId: "tenant-1",
        userId: 24,
        role: "user",
      })
    ).resolves.toBe(false);
  });
});
