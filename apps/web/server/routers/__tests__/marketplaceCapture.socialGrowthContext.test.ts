import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    process.env.JWT_SECRET = "test-jwt-secret-for-marketplace-capture-router";
  }
  return {
    getDb: vi.fn(async () => null),
    enqueueRun: vi.fn(),
    resolveContext: vi.fn(),
  };
});

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../../services/socialGrowth/autoReviewContext", () => ({
  resolveSocialGrowthAutoReviewContext: mocks.resolveContext,
}));
vi.mock("../../services/marketplaceAutoReviewService", async importOriginal => {
  const actual =
    await importOriginal<
      typeof import("../../services/marketplaceAutoReviewService")
    >();
  return { ...actual, enqueueMarketplaceAutoReviewRun: mocks.enqueueRun };
});

import { marketplaceCaptureRouter } from "../marketplaceCapture";
import type { TrpcContext } from "../../_core/context";

function createContext(user: Record<string, unknown> | null): TrpcContext {
  return {
    req: {} as TrpcContext["req"],
    res: {} as TrpcContext["res"],
    user: user as TrpcContext["user"],
    userToken: null,
    privateVaultToken: null,
    protectedSurfaceToken: null,
    tenantId: "tenant-growth",
    publicUrl: "https://example.test",
    trustedAppContext: null,
  };
}

const authenticatedUser = {
  id: 21,
  email: "creator@example.test",
  role: "user",
  currentTenantId: "tenant-growth",
};

const verifiedContext = {
  schemaVersion: 1 as const,
  dailyActionId: "7b57573f-829c-49f5-a841-d7c6cb713e44",
  pageId: 7,
  productId: "product-1",
  pageDnaSnapshotId: "4675467a-f51e-4f81-83ea-12474253dcd2",
  contentObjective: "product_angle_rotation" as const,
  contentKeywords: ["face cream review", "daily moisturizer"],
  creativeDirection: {
    angle: "morning routine demonstration",
    contentMode: "product_inspired",
    emotionalTone: "warm_honest",
    reviewFormat: "drama_tie_in",
    storyStructure: "problem_solution",
    characterReferences: ["host-1"],
  },
};

describe("marketplaceCapture Social Growth context integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enqueueRun.mockResolvedValue({ run: { id: "run-1" } });
    mocks.resolveContext.mockResolvedValue(verifiedContext);
  });

  it("forwards authorized, verified creative context into the existing Auto Review enqueue path", async () => {
    const caller = marketplaceCaptureRouter.createCaller(
      createContext(authenticatedUser)
    );

    await caller.startAutoReview({
      productId: "product-1",
      outputMode: "full_video",
      frameStrategy: "auto",
      audioStrategy: "auto",
      shotCount: 7,
      overlayTextMode: "no_text",
      imageModel: "test-image-model",
      additionalIdeaGuidance: "Keep the creator's original note.",
      socialGrowthContext: {
        ...verifiedContext,
        contentKeywords: ["client supplied unverified keyword"],
      },
    });

    expect(mocks.resolveContext).toHaveBeenCalledWith({
      tenantId: "tenant-growth",
      userId: 21,
      dailyActionId: verifiedContext.dailyActionId,
      productId: "product-1",
    });
    const [queuedInput, auth] = mocks.enqueueRun.mock.calls[0];
    expect(queuedInput).toMatchObject({
      productId: "product-1",
      idempotencyKey: `social-growth:${verifiedContext.dailyActionId}`,
      additionalIdeaGuidance: expect.stringContaining(
        "Keep the creator's original note."
      ),
      referenceAnchors: {
        auditMetadata: { socialGrowth: verifiedContext },
      },
    });
    expect(queuedInput.additionalIdeaGuidance).toContain(
      "face cream review, daily moisturizer"
    );
    expect(queuedInput.additionalIdeaGuidance).toContain(
      "warm_honest; reviewFormat: drama_tie_in"
    );
    expect(auth).toMatchObject({ userId: 21, tenantId: "tenant-growth" });
  });

  it("keeps legacy manual Auto Review requests unchanged when no Growth context is supplied", async () => {
    const caller = marketplaceCaptureRouter.createCaller(
      createContext(authenticatedUser)
    );

    await caller.startAutoReview({
      productId: "product-1",
      outputMode: "full_video",
      frameStrategy: "auto",
      audioStrategy: "auto",
      shotCount: 7,
      overlayTextMode: "no_text",
      imageModel: "test-image-model",
      additionalIdeaGuidance: "Manual request guidance.",
    });

    expect(mocks.resolveContext).not.toHaveBeenCalled();
    expect(mocks.enqueueRun.mock.calls[0][0]).toMatchObject({
      productId: "product-1",
      additionalIdeaGuidance: "Manual request guidance.",
    });
    expect(mocks.enqueueRun.mock.calls[0][0]).not.toHaveProperty(
      "idempotencyKey"
    );
    expect(mocks.enqueueRun.mock.calls[0][0]).not.toHaveProperty(
      "referenceAnchors"
    );
  });
});
