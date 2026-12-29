import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMarketplaceAutoReviewRun: vi.fn(),
  getStagedAutoReviewCheckpointState: vi.fn(),
}));

vi.mock("../../db", () => ({ getDb: vi.fn(async () => null) }));
vi.mock(
  "../../services/marketplaceAutoReviewService",
  async importOriginal => ({
    ...(await importOriginal<
      typeof import("../../services/marketplaceAutoReviewService")
    >()),
    getMarketplaceAutoReviewRun: mocks.getMarketplaceAutoReviewRun,
  })
);
vi.mock(
  "../../services/marketplaceAutoReviewStagedCheckpointRouterService",
  async importOriginal => ({
    ...(await importOriginal<
      typeof import("../../services/marketplaceAutoReviewStagedCheckpointRouterService")
    >()),
    getStagedAutoReviewCheckpointState:
      mocks.getStagedAutoReviewCheckpointState,
  })
);

import { marketplaceCaptureRouter } from "../marketplaceCapture";
import type { TrpcContext } from "../../_core/context";

function createContext(): TrpcContext {
  return {
    req: {} as TrpcContext["req"],
    res: {} as TrpcContext["res"],
    user: { id: 42 } as TrpcContext["user"],
    userToken: null,
    privateVaultToken: null,
    tenantId: "tenant_router",
    publicUrl: "https://example.test",
  };
}

describe("marketplaceCapture.getAutoReviewRun recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("runs staged checkpoint recovery before returning an opened run", async () => {
    const runId = "mar_staged_run";
    const initialRun = {
      id: runId,
      metadataJson: { planningArchitecture: "staged_two_skill_v2" },
    };
    const recoveredRun = {
      ...initialRun,
      metadataJson: {
        planningArchitecture: "staged_two_skill_v2",
        recoveredOnRead: true,
      },
    };
    mocks.getMarketplaceAutoReviewRun
      .mockResolvedValueOnce(initialRun)
      .mockResolvedValueOnce(recoveredRun);

    const caller = marketplaceCaptureRouter.createCaller(createContext());
    const result = await caller.getAutoReviewRun({ runId });

    expect(mocks.getStagedAutoReviewCheckpointState).toHaveBeenCalledWith(
      runId,
      { userId: 42, tenantId: "tenant_router" }
    );
    expect(mocks.getMarketplaceAutoReviewRun).toHaveBeenCalledTimes(2);
    expect(result.metadataJson.recoveredOnRead).toBe(true);
  });

  it("does not run staged recovery for a legacy run", async () => {
    const runId = "mar_legacy_run";
    const legacyRun = {
      id: runId,
      metadataJson: { planningArchitecture: "legacy" },
    };
    mocks.getMarketplaceAutoReviewRun.mockResolvedValueOnce(legacyRun);

    const caller = marketplaceCaptureRouter.createCaller(createContext());
    const result = await caller.getAutoReviewRun({ runId });

    expect(result).toEqual(legacyRun);
    expect(mocks.getStagedAutoReviewCheckpointState).not.toHaveBeenCalled();
    expect(mocks.getMarketplaceAutoReviewRun).toHaveBeenCalledTimes(1);
  });
});
