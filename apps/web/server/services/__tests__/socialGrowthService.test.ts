import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";

const { listPagesMock, getDbMock } = vi.hoisted(() => ({
  listPagesMock: vi.fn(),
  getDbMock: vi.fn(),
}));

vi.mock("../socialAnalyticsService", () => ({
  listSocialAnalyticsPages: listPagesMock,
}));
vi.mock("../../db", () => ({ getDb: getDbMock }));

import {
  buildCoverage,
  getSocialGrowthPage,
  isVideoReadyStage,
  metric,
} from "../socialGrowthService";

function post(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    tenantId: "tenant-a",
    pageId: 10,
    providerPostId: null,
    status: "scheduled",
    contentText: "Scheduled content",
    contentLink: null,
    mediaRefs: ["asset"],
    scheduledAt: new Date("2026-12-10T04:00:00.000Z"),
    publishedAt: null,
    approvedByUserId: null,
    metadata: {},
    createdAt: new Date("2026-12-09T00:00:00.000Z"),
    updatedAt: new Date("2026-12-09T00:00:00.000Z"),
    ...overrides,
  };
}

describe("socialGrowthService", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T05:00:00.000Z"));
    listPagesMock.mockReset();
    getDbMock.mockReset();
  });

  afterEach(() => vi.useRealTimers());

  it("keeps missing analytics unknown while preserving a measured zero", () => {
    expect(metric([null, undefined], "fixture")).toMatchObject({
      value: null,
      availability: "unavailable",
      sampleCount: 0,
    });
    expect(metric([0], "fixture")).toMatchObject({
      value: 0,
      availability: "available",
      sampleCount: 1,
    });
  });

  it("counts scheduled posts without a provider receipt as unverified", () => {
    const days = buildCoverage(
      [10],
      [post() as never],
      new Map(),
      new Map(),
      new Set()
    ).get(10)!;

    expect(days[0]).toMatchObject({
      scheduledVerified: 0,
      scheduledUnverified: 1,
      missing: 0,
    });
    expect(days[1].missing).toBe(1);
  });

  it("keeps ready-to-publish coverage separate from unfinished planned coverage", () => {
    const days = buildCoverage(
      [10],
      [
        post({
          status: "draft",
          approvedByUserId: 7,
          scheduledAt: new Date("2026-12-10T04:00:00.000Z"),
        }) as never,
      ],
      new Map(),
      new Map(),
      new Set()
    ).get(10)!;

    expect(days[0]).toMatchObject({ planned: 0, readyToPublish: 1, missing: 0 });
  });

  it("only treats the explicit awaiting user render submit stage as video ready", () => {
    expect(
      isVideoReadyStage({
        status: "blocked_needs_user",
        outputJson: { statusDetail: { state: "awaiting_user_render_submit" } },
      })
    ).toBe(true);
    expect(
      isVideoReadyStage({
        status: "blocked_needs_user",
        outputJson: {
          statusDetail: { state: "awaiting_final_assembly_review" },
        },
      })
    ).toBe(false);
  });

  it("does not read another tenant or user Page", async () => {
    listPagesMock.mockResolvedValue([
      {
        id: 10,
        label: "Page A",
        pageCategory: null,
        provider: "meta",
        status: "active",
        canAnalyze: true,
        missingScopes: [],
        lastSyncedAt: null,
        firstDataDate: null,
      },
    ]);

    await expect(
      getSocialGrowthPage({
        tenantId: "tenant-a",
        userId: 7,
        pageId: 11,
      })
    ).rejects.toMatchObject<Partial<TRPCError>>({ code: "NOT_FOUND" });
    expect(getDbMock).not.toHaveBeenCalled();
  });

  it("requires Page attribution before counting a ready render run", () => {
    const result = buildCoverage(
      [10],
      [post({ metadata: { autoReviewRunId: "run-1" } }) as never],
      new Map([
        [
          "run-1",
          {
            id: "run-1",
            productId: "product-1",
            status: "running",
            currentStage: "render",
          },
        ],
      ]),
      new Map([
        [
          "run-1",
          {
            status: "blocked_needs_user",
            outputJson: {
              statusDetail: { state: "awaiting_user_render_submit" },
            },
          },
        ],
      ]),
      new Set()
    ).get(10)!;

    expect(result[0].videoReady).toBe(1);
  });
});
