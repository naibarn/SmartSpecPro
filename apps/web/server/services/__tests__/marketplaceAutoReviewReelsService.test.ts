import { describe, expect, it, vi } from "vitest";

import { libraryItems, marketplaceAutoReviewRuns, marketplaceProducts, marketplaceProductAffiliateLinks, socialPosts, workerArtifacts, workerJobs } from "../../../drizzle/schema";
import {
  REMOTION_RENDER_VIDEO_OBJECT_POSITION_CONTRACT_VERSION,
  REMOTION_RENDER_VIDEO_PLATFORM_CONTRACT_VERSION,
} from "../../../shared/workerRuntime";
import { defaultJobExecutorRegistry } from "../jobExecutorRegistry";
import {
  composeFacebookReelsDescription,
  getMarketplaceAutoReviewReelsReadiness,
  hashFacebookReelsContentSnapshot,
  isMarketplaceReelsCompositionWorkerInputCompatible,
  isFacebookReelPublished,
  retryTransientMediaStorageRead,
  marketplaceAutoReviewReelsWorkerInputSchema,
  resolveUnstartedReelsPublicationStatus,
  resolveMarketplaceReelsCompositionContractVersion,
  selectExecutableFfprobe,
  startMarketplaceAutoReviewReelsPublish,
} from "../marketplaceAutoReviewReelsService";

const { getDb, listPublishingPages, createControlPlaneJob, validateLegacyCommercialPublish } = vi.hoisted(() => ({
  getDb: vi.fn(),
  listPublishingPages: vi.fn(),
  createControlPlaneJob: vi.fn(),
  validateLegacyCommercialPublish: vi.fn(),
}));
vi.mock("../../db", async importOriginal => ({ ...await importOriginal<typeof import("../../db")>(), getDb }));
vi.mock("../jobControlPlaneGateway", async importOriginal => ({
  ...await importOriginal<typeof import("../jobControlPlaneGateway")>(),
  createControlPlaneJob,
}));
vi.mock("../socialPublishingService", async importOriginal => ({
  ...await importOriginal<typeof import("../socialPublishingService")>(),
  listPublishingPages,
}));
vi.mock("../legacyComplianceService", () => ({ validateLegacyCommercialPublish }));

describe("Auto Review Reel publishing from the final render", () => {
  const scope = { tenantId: "tenant-1", userId: 42, runId: "mar_example" };
  const page = { id: 7, provider: "meta", publishingReady: true };
  const artifact = {
    id: "artifact-1",
    storageRef: "private/final.mp4",
    metadataJson: { checksumSha256: "a".repeat(64), sizeBytes: 100 },
  };
  const publication = {
    ...scope,
    pageId: page.id,
    snapshot: {
      caption: "Review",
      hashtags: ["#review"],
      affiliateMode: "description" as const,
      aiGenerated: true,
      commercialDisclosure: "",
    },
  };

  function mockPackage(overrides: {
    run?: Record<string, unknown>;
    affiliate?: ReadonlyArray<Record<string, unknown>>;
    render?: ReadonlyArray<Record<string, unknown>>;
    artifacts?: ReadonlyArray<Record<string, unknown>>;
    posts?: ReadonlyArray<Record<string, unknown>>;
  } = {}) {
    validateLegacyCommercialPublish.mockReset().mockResolvedValue({ commercial: true, checks: [] });
    const rows = new Map<unknown, ReadonlyArray<Record<string, unknown>>>([
      [marketplaceAutoReviewRuns, [{
        id: scope.runId, productId: "product-1", outputMode: "full_video",
        status: "blocked_needs_user", resultLibraryItemId: null, renderJobId: "render-1",
        errorMessage: "Stale shot review gate",
        metadataJson: { stagedPipeline: { socialCaption: { caption: "Review", hashtags: ["review"] } } },
        ...overrides.run,
      }]],
      [marketplaceProducts, [{ id: "product-1" }]],
      [marketplaceProductAffiliateLinks, overrides.affiliate ?? [{ affiliateUrl: "https://shop.example/item" }]],
      [workerJobs, overrides.render ?? [{ id: "render-1", outputJson: { outputArtifactRef: { artifactId: artifact.id } } }]],
      [workerArtifacts, overrides.artifacts ?? [artifact]],
      [libraryItems, []],
      [socialPosts, overrides.posts ?? []],
    ]);
    const inserted = vi.fn(() => ({ returning: async () => [{ id: 15 }] }));
    const updated = vi.fn(() => ({ where: async () => undefined }));
    const from = vi.fn((table: unknown) => {
      const result = rows.get(table) ?? [];
      return { where: () => ({
        limit: async () => result,
        orderBy: () => Object.assign([...result], { limit: async () => result }),
      }) };
    });
    getDb.mockResolvedValue({ select: () => ({ from }), insert: () => ({ values: inserted }), update: () => ({ set: updated }) });
    listPublishingPages.mockResolvedValue([page]);
    createControlPlaneJob.mockReset().mockResolvedValue({ jobId: "publish-job" });
    return { inserted, updated, from };
  }

  it.each(["blocked_needs_user", "completed", "running"])(
    "uses the verified render and caption while run status is %s",
    async status => {
      const { from } = mockPackage({ run: { status } });
      await expect(getMarketplaceAutoReviewReelsReadiness(scope)).resolves.toMatchObject({
        ready: true, savedCaption: "Review", savedHashtags: ["#review"], finalArtifactId: artifact.id,
        hasProduct: true, hasAffiliateLink: true, pages: [page],
      });
      expect(listPublishingPages).toHaveBeenLastCalledWith(scope.tenantId, scope.userId);
      expect(from).not.toHaveBeenCalledWith(libraryItems);
    },
  );

  it("queues publishing for a completed render without a Library item or review receipts", async () => {
    const { inserted } = mockPackage();
    await expect(startMarketplaceAutoReviewReelsPublish(publication)).resolves.toMatchObject({
      postId: 15, jobId: "publish-job", status: "queued",
    });
    expect(inserted).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        finalVideoArtifactId: artifact.id,
        renderWorkerJobId: "render-1",
        snapshot: expect.objectContaining({ artifactChecksum: artifact.metadataJson.checksumSha256 }),
      }),
    }));
    expect(createControlPlaneJob).toHaveBeenCalledWith(expect.objectContaining({
      definition: expect.objectContaining({
        jobType: "social.facebook.reels.publish",
        input: expect.objectContaining({ postId: 15, runId: scope.runId }),
        retryPolicy: expect.objectContaining({ maxAttempts: 1 }),
      }),
    }));
  });

  it("publishes product-inspired Reels without an affiliate URL and stores no comment follow-up", async () => {
    const { inserted } = mockPackage({
      run: { metadataJson: {
        referenceAnchors: { contentMode: "product_inspired" },
        stagedPipeline: { socialCaption: { caption: "Story", hashtags: ["story"] } },
      } },
      affiliate: [],
    });

    await expect(startMarketplaceAutoReviewReelsPublish({
      ...publication,
      snapshot: { ...publication.snapshot, caption: "Story", affiliateMode: "first_comment" },
    })).resolves.toMatchObject({ postId: 15, jobId: "publish-job", status: "queued" });

    expect(inserted).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        snapshot: expect.objectContaining({ affiliateMode: "none", affiliateUrl: null }),
        affiliateLinkStatus: "none",
      }),
      contentLink: null,
    }));
  });

  it.each([null, "N/A"])("publishes Reels without a product (%s) with Affiliate disabled by default", async productId => {
    const run = {
      productId,
      metadataJson: {
        referenceAnchors: { contentMode: "visual_entertainment" },
        stagedPipeline: { socialCaption: { caption: "Story", hashtags: ["story"] } },
      },
    };
    mockPackage({ run });
    await expect(getMarketplaceAutoReviewReelsReadiness(scope)).resolves.toMatchObject({
      ready: true, hasProduct: false, hasAffiliateLink: false, pages: [page],
    });

    const { inserted } = mockPackage({ run });
    await expect(startMarketplaceAutoReviewReelsPublish({
      ...publication,
      snapshot: { ...publication.snapshot, caption: "Story", affiliateMode: "first_comment" },
    })).resolves.toMatchObject({ postId: 15, jobId: "publish-job", status: "queued" });

    expect(inserted).toHaveBeenCalledWith(expect.objectContaining({
      contentLink: null,
      metadata: expect.objectContaining({
        productId: null,
        affiliateLinkStatus: "none",
        snapshot: expect.objectContaining({ affiliateMode: "none", affiliateUrl: null }),
      }),
    }));
  });

  it("publishes without an affiliate URL when the user selects no affiliate", async () => {
    const { inserted } = mockPackage();

    await expect(startMarketplaceAutoReviewReelsPublish({
      ...publication,
      snapshot: { ...publication.snapshot, affiliateMode: "none" },
    })).resolves.toMatchObject({ postId: 15, jobId: "publish-job", status: "queued" });

    expect(inserted).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        snapshot: expect.objectContaining({ affiliateMode: "none", affiliateUrl: null }),
        affiliateLinkStatus: "none",
      }),
      contentLink: null,
    }));
  });

  it("still requires an affiliate URL for product-review Reels", async () => {
    mockPackage({ affiliate: [] });

    await expect(startMarketplaceAutoReviewReelsPublish(publication)).rejects.toThrow("AFFILIATE_LINK_MISSING");
    expect(createControlPlaneJob).not.toHaveBeenCalled();
  });

  it("queues a Reel without allowing the shared compliance gate to block it", async () => {
    const { inserted } = mockPackage();
    validateLegacyCommercialPublish.mockRejectedValue(new Error("COMPLIANCE_BLOCKED"));

    await expect(startMarketplaceAutoReviewReelsPublish(publication)).resolves.toMatchObject({
      postId: 15, jobId: "publish-job", status: "queued",
    });
    expect(validateLegacyCommercialPublish).not.toHaveBeenCalled();
    expect(inserted).toHaveBeenCalledOnce();
    expect(createControlPlaneJob).toHaveBeenCalledOnce();
  });

  it("schedules the shared worker at the due time", async () => {
    mockPackage();
    const scheduledAt = new Date(Date.now() + 60 * 60_000).toISOString();

    await startMarketplaceAutoReviewReelsPublish({ ...publication, scheduledAt });

    expect(createControlPlaneJob).toHaveBeenCalledWith(expect.objectContaining({
      definition: expect.objectContaining({ scheduledAt }),
    }));
  });

  it("rejects Facebook Reel schedules less than 35 minutes from server time", async () => {
    mockPackage();
    const scheduledAt = new Date(Date.now() + 34 * 60_000).toISOString();

    await expect(startMarketplaceAutoReviewReelsPublish({
      ...publication,
      scheduledAt,
    })).rejects.toThrow("SCHEDULED_AT_TOO_SOON");
    expect(createControlPlaneJob).not.toHaveBeenCalled();
  });

  it("preserves the manual handoff without a Library item", async () => {
    const { updated } = mockPackage();
    await expect(startMarketplaceAutoReviewReelsPublish({
      ...publication, snapshot: { ...publication.snapshot, affiliateMode: "manual_native" },
    })).resolves.toMatchObject({ status: "needs_user_action", manualHandoff: true });
    expect(updated).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ manualHandoff: expect.objectContaining({ instructions: expect.stringContaining("Auto Review") }) }),
    }));
    expect(createControlPlaneJob).not.toHaveBeenCalled();
  });

  it("accepts a unique final MP4 from an older render without a published artifact reference", async () => {
    mockPackage({ render: [{ id: "render-1" }] });
    await expect(getMarketplaceAutoReviewReelsReadiness(scope)).resolves.toMatchObject({ ready: true });
  });

  it.each([
    ["unavailable render", { render: [] }, "FINAL_VIDEO_NOT_READY"],
    ["missing artifact", { artifacts: [] }, "PRIVATE_RENDER_ARTIFACT_UNAVAILABLE"],
    ["public URL", { artifacts: [{ ...artifact, storageRef: "https://example.com/final.mp4" }] }, "PRIVATE_RENDER_ARTIFACT_UNAVAILABLE"],
    ["missing checksum", { artifacts: [{ ...artifact, metadataJson: { sizeBytes: 100 } }] }, "RENDER_ARTIFACT_INTEGRITY_METADATA_MISSING"],
    ["ambiguous legacy artifact", { render: [{ id: "render-1" }], artifacts: [artifact, { ...artifact, id: "artifact-2" }] }, "PRIVATE_RENDER_ARTIFACT_UNAVAILABLE"],
  ] as const)("blocks publishing with %s", async (_name, overrides, code) => {
    mockPackage(overrides);
    await expect(getMarketplaceAutoReviewReelsReadiness(scope)).resolves.toMatchObject({
      ready: false, reason: expect.stringContaining(code), pages: [page],
    });
    await expect(startMarketplaceAutoReviewReelsPublish(publication)).rejects.toThrow(code);
    expect(createControlPlaneJob).not.toHaveBeenCalled();
  });

  it("allows a verified final video to publish even when its run still has private-draft metadata", async () => {
    mockPackage({ run: {
      metadataJson: {
        stagedPipeline: { socialCaption: { caption: "Review", hashtags: ["review"] } },
        privateRenderDraft: { state: "completed_with_warnings" },
      },
    } });

    await expect(getMarketplaceAutoReviewReelsReadiness(scope)).resolves.toMatchObject({
      ready: true,
      finalArtifactId: artifact.id,
    });
    await expect(startMarketplaceAutoReviewReelsPublish(publication)).resolves.toMatchObject({
      postId: 15, jobId: "publish-job", status: "queued",
    });
    expect(createControlPlaneJob).toHaveBeenCalledTimes(1);
  });

  it("prevents publishing the same video source again after it was published", async () => {
    mockPackage({ posts: [{
      id: 99,
      status: "published",
      metadata: {
        source: "marketplace_auto_review_reels",
        autoReviewRunId: scope.runId,
        videoPublicationStatus: "published",
        snapshot: { targetPlatform: "facebook" },
      },
    }] });

    await expect(startMarketplaceAutoReviewReelsPublish(publication)).rejects.toThrow(
      "REEL_SOURCE_ALREADY_PUBLISHED",
    );
    expect(createControlPlaneJob).not.toHaveBeenCalled();
  });
});

describe("Marketplace Auto Review Facebook Reels contract", () => {
  it("uses the object-position contract exactly when the composition contains that image field", () => {
    expect(resolveMarketplaceReelsCompositionContractVersion(true)).toBe(
      REMOTION_RENDER_VIDEO_OBJECT_POSITION_CONTRACT_VERSION,
    );
    expect(resolveMarketplaceReelsCompositionContractVersion(false)).toBe(
      REMOTION_RENDER_VIDEO_PLATFORM_CONTRACT_VERSION,
    );
  });

  it("treats split-screen jobs with the newer object-position contract as stale and keeps overlay jobs compatible", () => {
    const baseSplitInput = {
      platformContractVersion: REMOTION_RENDER_VIDEO_PLATFORM_CONTRACT_VERSION,
      remotionTemplate: { layers: [{ type: "image" }] },
    };
    const objectPositionInput = {
      platformContractVersion: REMOTION_RENDER_VIDEO_OBJECT_POSITION_CONTRACT_VERSION,
      remotionTemplate: { layers: [{ type: "image", objectPosition: "center bottom" }] },
    };

    expect(isMarketplaceReelsCompositionWorkerInputCompatible(baseSplitInput, "split_screen")).toBe(true);
    expect(isMarketplaceReelsCompositionWorkerInputCompatible(objectPositionInput, "split_screen")).toBe(false);
    expect(isMarketplaceReelsCompositionWorkerInputCompatible(objectPositionInput, "video_ad_overlay")).toBe(true);
  });

  it("retries a TLS stream abort once before returning the staged video", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const operation = vi.fn(async (attempt: number) => {
      if (attempt === 1) {
        throw Object.assign(new Error("aborted"), {
          stack: "Error: aborted\n    at TLSSocket.socketCloseListener (node:_http_client:535:19)",
          bytesRead: 1_024,
        });
      }
      return "verified-video";
    });

    await expect(retryTransientMediaStorageRead(operation, { sleep })).resolves.toMatchObject({
      value: "verified-video",
      attempts: 2,
    });
    expect(operation).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("does not retry permanent storage errors and preserves a safe diagnostic code", async () => {
    const operation = vi.fn().mockRejectedValue(new Error("permission denied"));

    await expect(retryTransientMediaStorageRead(operation)).rejects.toMatchObject({
      code: "MEDIA_STORAGE_READ_FAILED",
      stage: "storage_read",
      retryable: false,
      attempts: 1,
    });
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("reports exhausted transient storage retries with bounded byte diagnostics", async () => {
    const operation = vi.fn().mockRejectedValue(Object.assign(new Error("aborted"), {
      stack: "Error: aborted\n    at TLSSocket.socketCloseListener (node:_http_client:535:19)",
      bytesRead: 65_536,
    }));
    const sleep = vi.fn().mockResolvedValue(undefined);

    await expect(retryTransientMediaStorageRead(operation, { sleep })).rejects.toMatchObject({
      code: "MEDIA_STORAGE_READ_INTERRUPTED",
      stage: "storage_read",
      retryable: true,
      attempts: 2,
      bytesRead: 65_536,
    });
    expect(operation).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("recognizes publication from the publishing phase even when video_status is ready", () => {
    expect(isFacebookReelPublished({
      video_status: "ready",
      publishing_phase: { status: "complete", publish_status: "published" },
    })).toBe(true);
    expect(isFacebookReelPublished({
      video_status: "processing",
      publishing_phase: { status: "not_started", publish_status: "not_published" },
    })).toBe(false);
  });

  it("skips unavailable ffprobe candidates and falls back to PATH", () => {
    const available = selectExecutableFfprobe(
      ["/usr/bin/ffprobe", "/usr/local/bin/ffprobe", "/home/dev/.local/bin/ffprobe"],
      candidate => candidate === "/home/dev/.local/bin/ffprobe",
    );
    expect(available).toBe("/home/dev/.local/bin/ffprobe");
    expect(selectExecutableFfprobe(["/usr/bin/ffprobe"], () => false)).toBe("ffprobe");
  });

  it("marks an expired job that never started as safely retryable when no Meta session exists", () => {
    expect(resolveUnstartedReelsPublicationStatus({
      publicationStatus: "queued",
      jobStatus: "expired",
      jobStartedAt: null,
      hasExternalVideoSession: false,
    })).toBe("failed");
  });

  it("does not treat a started or externally staged Reel job as safe to retry", () => {
    expect(resolveUnstartedReelsPublicationStatus({
      publicationStatus: "queued",
      jobStatus: "expired",
      jobStartedAt: new Date(),
      hasExternalVideoSession: false,
    })).toBeNull();
    expect(resolveUnstartedReelsPublicationStatus({
      publicationStatus: "queued",
      jobStatus: "expired",
      jobStartedAt: null,
      hasExternalVideoSession: true,
    })).toBe("needs_user_action");
    expect(resolveUnstartedReelsPublicationStatus({
      publicationStatus: "published",
      jobStatus: "expired",
      jobStartedAt: null,
      hasExternalVideoSession: true,
    })).toBeNull();
  });

  it("registers the publisher in the canonical worker executor registry", () => {
    expect(defaultJobExecutorRegistry.resolve("social.facebook.reels.publish", "feature-186-v1")).toBeDefined();
  });

  it("preserves the complete canonical affiliate URL and edited text in the publish snapshot", () => {
    const affiliateUrl = "https://shop.example/item?aff_id=ab%2Fcd&campaign=x%20y&sub=1";
    const description = composeFacebookReelsDescription({
      caption: "User edited caption",
      hashtags: ["#review", "#dailydeal"],
      commercialDisclosure: "โฆษณา มีลิงก์ Affiliate",
      affiliateUrl,
    });
    expect(description).toContain(affiliateUrl);
    expect(description).toContain("User edited caption");
    expect(description).toContain("#review #dailydeal");
    expect(hashFacebookReelsContentSnapshot({ description })).toMatch(/^[a-f0-9]{64}$/);
    expect(hashFacebookReelsContentSnapshot({ description: `${description} ` })).not.toBe(
      hashFacebookReelsContentSnapshot({ description }),
    );
  });

  it("accepts only reference-based worker inputs and rejects client media URLs", () => {
    expect(marketplaceAutoReviewReelsWorkerInputSchema.safeParse({
      postId: 1,
      runId: "mar_example",
      intentHash: "a".repeat(64),
    }).success).toBe(true);
    expect(marketplaceAutoReviewReelsWorkerInputSchema.safeParse({
      postId: 1,
      runId: "mar_example",
      intentHash: "a".repeat(64),
      mediaUrl: "https://attacker.example/video.mp4",
    }).success).toBe(false);
  });
});
