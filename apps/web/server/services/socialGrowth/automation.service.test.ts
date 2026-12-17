import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  getTenantFeatureFlag: vi.fn(),
  getAutoPlan: vi.fn(),
  startAutoReview: vi.fn(),
  getPage: vi.fn(),
  refreshDna: vi.fn(),
  listProductOpportunities: vi.fn(),
  resolveAutoReviewContext: vi.fn(),
  generateDailyPlan: vi.fn(),
  linkPreparedRun: vi.fn(),
}));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../featureFlags", () => ({
  getTenantFeatureFlag: mocks.getTenantFeatureFlag,
}));
vi.mock("../hyperframesAutoPlanService", () => ({
  getHyperframesAutoStoryboardReviewPlan: mocks.getAutoPlan,
}));
vi.mock("../hyperframesRuntimeApiService", () => ({
  startAutoStoryboardReviewForApi: mocks.startAutoReview,
}));
vi.mock("../socialGrowthService", () => ({
  getSocialGrowthPage: mocks.getPage,
  refreshSocialPageDna: mocks.refreshDna,
  isVideoReadyStage: vi.fn(() => false),
}));
vi.mock("./productIntelligence", () => ({
  listSocialGrowthProductOpportunities: mocks.listProductOpportunities,
}));
vi.mock("./autoReviewContext", () => ({
  resolveSocialGrowthAutoReviewContext: mocks.resolveAutoReviewContext,
}));
vi.mock("./dailyPlanning", () => ({
  generateSocialGrowthDailyPlan: mocks.generateDailyPlan,
  linkSocialGrowthPreparedAutoReviewRun: mocks.linkPreparedRun,
}));

import {
  approveSocialGrowthDailyPlanDay,
  executeSocialGrowthPageAutomation,
} from "./automation";

function selectChain(rows: unknown[]) {
  const chain: any = {};
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.limit = vi.fn(async () => rows);
  chain.for = vi.fn(() => chain);
  chain.then = (
    resolve: (value: unknown[]) => unknown,
    reject: (reason?: unknown) => unknown
  ) => Promise.resolve(rows).then(resolve, reject);
  return chain;
}

function createDb(selectRows: unknown[][]) {
  const selects = [...selectRows];
  const updates: Array<Record<string, unknown>> = [];
  const insertedValues: Array<Record<string, unknown>> = [];
  const db: any = {
    select: vi.fn(() => selectChain(selects.shift() ?? [])),
    update: vi.fn(() => {
      const chain: any = {};
      let values: Record<string, unknown> = {};
      chain.set = vi.fn((next: Record<string, unknown>) => {
        values = next;
        return chain;
      });
      chain.where = vi.fn(() => {
        updates.push(values);
        return chain;
      });
      chain.then = (
        resolve: (value: unknown[]) => unknown,
        reject: (reason?: unknown) => unknown
      ) => Promise.resolve([]).then(resolve, reject);
      return chain;
    }),
    insert: vi.fn(() => {
      const chain: any = {};
      chain.values = vi.fn((values: Record<string, unknown>) => {
        insertedValues.push(values);
        return chain;
      });
      chain.onConflictDoNothing = vi.fn(() => chain);
      chain.then = (
        resolve: (value: unknown[]) => unknown,
        reject: (reason?: unknown) => unknown
      ) => Promise.resolve([]).then(resolve, reject);
      return chain;
    }),
    updates,
    insertedValues,
  };
  db.transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) =>
    callback(db)
  );
  return db;
}

function setting() {
  return {
    id: "00000000-0000-4000-8000-000000000010",
    tenantId: "tenant-a",
    pageId: 7,
    configuredByUserId: 21,
    timezone: "Asia/Bangkok",
    enabled: true,
    prepareContent: true,
    dailyBudgetLocalDate: "2026-12-11",
    dailyPreparationCount: 0,
    dailyEstimatedCreditsUsed: 0,
    maxPreparationsPerDay: 1,
    maxEstimatedCreditsPerDay: 20,
  };
}

describe("Social Growth automation execution-time checks", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T17:30:00.000Z"));
    vi.clearAllMocks();
    mocks.getTenantFeatureFlag.mockResolvedValue(true);
    mocks.getPage.mockResolvedValue({ page: { pageId: 7 } });
    mocks.refreshDna.mockResolvedValue({ version: 2 });
    mocks.generateDailyPlan.mockResolvedValue({
      actions: [
        {
          id: "action-1",
          localDate: "2026-12-11",
          actionType: "create_content",
          productId: "product-1",
          state: "recommended",
        },
      ],
    });
    mocks.getAutoPlan.mockResolvedValue({
      canStart: true,
      creditEstimate: { estimatedCredits: 5 },
      planHash: "plan-hash-1",
    });
  });

  afterEach(() => vi.useRealTimers());

  it("approves one Page day and starts Auto Review for its matching product", async () => {
    const currentSetting = setting();
    const planId = "00000000-0000-4000-8000-000000000030";
    const action = {
      id: "00000000-0000-4000-8000-000000000020",
      tenantId: "tenant-a",
      pageId: 7,
      planId,
      localDate: "2026-12-11",
      actionType: "create_content",
      state: "recommended",
      productId: "product-1",
      recommendedContentJson: { contentObjective: "new_product_test", productName: "Decor lights" },
      updatedAt: new Date("2026-12-10T17:00:00.000Z"),
    };
    const plan = {
      id: planId,
      tenantId: "tenant-a",
      pageId: 7,
      startDate: "2026-12-11",
      horizonDays: 3,
    };
    const db = createDb([
      [currentSetting],
      [plan],
      [action],
      [], // no existing Auto Review run for this action
      [currentSetting], // lock current Page settings
      [action], // lock this action
      [], // no prior budget reservation
    ]);
    mocks.getDb.mockReturnValue(db);
    mocks.listProductOpportunities.mockResolvedValue([
      {
        productId: "product-1",
        productName: "Decor lights",
        pageState: "new_to_page",
        recommendation: "try_new_product",
        suitability: "strong_match",
        matchingPageTerms: ["ตกแต่งบ้าน"],
        control: { state: "active" },
      },
    ]);
    mocks.resolveAutoReviewContext.mockResolvedValue({
      schemaVersion: 1,
      dailyActionId: action.id,
      pageId: 7,
      productId: "product-1",
      pageDnaSnapshotId: null,
      contentObjective: "new_product_test",
      contentKeywords: ["ตกแต่งบ้าน"],
      creativeDirection: {
        angle: "problem_solution",
        contentMode: "product_inspired",
        emotionalTone: null,
        reviewFormat: null,
        storyStructure: null,
        characterReferences: [],
        seriesPreferences: ["Home Decor Stories"],
        characterPreferences: [],
      },
    });
    mocks.startAutoReview.mockResolvedValue({ run: { id: "run-1" } });

    const result = await approveSocialGrowthDailyPlanDay({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
      planId,
      localDate: "2026-12-11",
      requestId: "00000000-0000-4000-8000-000000000040",
    });

    expect(result).toEqual({
      localDate: "2026-12-11",
      submitted: 1,
      reused: 0,
      runs: [{ actionId: action.id, productName: "Decor lights", runId: "run-1", reused: false }],
      blocked: [],
    });
    expect(mocks.startAutoReview).toHaveBeenCalledWith(expect.objectContaining({
      productId: "product-1",
      idempotencyKey: `social-growth:${action.id}`,
      additionalIdeaGuidance: expect.stringContaining("Home Decor Stories"),
    }));
    expect(mocks.linkPreparedRun).toHaveBeenCalledWith(expect.objectContaining({
      dailyActionId: action.id,
      autoReviewRunId: "run-1",
      actorType: "user",
    }));
    expect(db.updates).toHaveLength(2);
    expect(db.insertedValues.map(value => value.eventType)).toContain("day_approval_auto_review_submitted");
  });

  it("keeps product-free growth actions on the manual workflow during day approval", async () => {
    const currentSetting = setting();
    const planId = "00000000-0000-4000-8000-000000000030";
    const action = {
      id: "00000000-0000-4000-8000-000000000021",
      tenantId: "tenant-a",
      pageId: 7,
      planId,
      localDate: "2026-12-11",
      actionType: "create_content",
      state: "accepted",
      productId: null,
      recommendedContentJson: {
        contentObjective: "product_free_growth_content",
        productName: null,
      },
      updatedAt: new Date("2026-12-10T17:00:00.000Z"),
    };
    const plan = {
      id: planId,
      tenantId: "tenant-a",
      pageId: 7,
      startDate: "2026-12-11",
      horizonDays: 3,
    };
    mocks.getDb.mockReturnValue(createDb([[currentSetting], [plan], [action]]));
    mocks.listProductOpportunities.mockResolvedValue([]);

    const result = await approveSocialGrowthDailyPlanDay({
      tenantId: "tenant-a",
      userId: 21,
      pageId: 7,
      planId,
      localDate: "2026-12-11",
      actionIds: [action.id],
      requestId: "00000000-0000-4000-8000-000000000042",
    });

    expect(result).toEqual({
      localDate: "2026-12-11",
      submitted: 0,
      reused: 0,
      runs: [],
      blocked: [{ productName: null, reason: "manual_workflow_required" }],
    });
    expect(mocks.startAutoReview).not.toHaveBeenCalled();
  });

  it("approves only the selected product actions within the requested day", async () => {
    const currentSetting = { ...setting(), maxPreparationsPerDay: 10, maxEstimatedCreditsPerDay: 100 };
    const planId = "00000000-0000-4000-8000-000000000030";
    const action1 = {
      id: "00000000-0000-4000-8000-000000000020",
      tenantId: "tenant-a", pageId: 7, planId, localDate: "2026-12-11",
      actionType: "create_content", state: "recommended", productId: "product-1",
      recommendedContentJson: { contentObjective: "new_product_test", productName: "Decor lights" },
      updatedAt: new Date("2026-12-10T17:00:00.000Z"),
    };
    const action2 = {
      ...action1,
      id: "00000000-0000-4000-8000-000000000021",
      productId: "product-2",
      recommendedContentJson: { contentObjective: "new_product_test", productName: "Decor wreath" },
    };
    const plan = {
      id: planId, tenantId: "tenant-a", pageId: 7,
      startDate: "2026-12-11", horizonDays: 3,
    };
    mocks.getDb.mockReturnValue(createDb([
      [currentSetting],
      [plan],
      [action1, action2],
      [], // action 2 has no existing Auto Review run
      [currentSetting], // lock current Page settings
      [action2], // lock selected action
      [], // no prior budget reservation
    ]));
    mocks.listProductOpportunities.mockResolvedValue([
      {
        productId: "product-1", productName: "Decor lights", pageState: "new_to_page",
        recommendation: "try_new_product", suitability: "strong_match",
        matchingPageTerms: ["ตกแต่งบ้าน"], control: { state: "active" },
      },
      {
        productId: "product-2", productName: "Decor wreath", pageState: "new_to_page",
        recommendation: "try_new_product", suitability: "strong_match",
        matchingPageTerms: ["ตกแต่งบ้าน"], control: { state: "active" },
      },
    ]);
    mocks.resolveAutoReviewContext.mockResolvedValue({
      schemaVersion: 1, dailyActionId: action2.id, pageId: 7, productId: "product-2",
      pageDnaSnapshotId: null, contentObjective: "new_product_test", contentKeywords: ["ตกแต่งบ้าน"],
      creativeDirection: { angle: null, contentMode: null, emotionalTone: null, reviewFormat: null,
        storyStructure: null, characterReferences: [], seriesPreferences: [], characterPreferences: [] },
    });
    mocks.startAutoReview.mockResolvedValue({ run: { id: "run-2" } });

    const result = await approveSocialGrowthDailyPlanDay({
      tenantId: "tenant-a", userId: 21, pageId: 7, planId,
      localDate: "2026-12-11",
      actionIds: [action2.id],
      requestId: "00000000-0000-4000-8000-000000000041",
    });

    expect(result).toMatchObject({
      localDate: "2026-12-11",
      submitted: 1,
      reused: 0,
      runs: [{ actionId: action2.id, productName: "Decor wreath", runId: "run-2", reused: false }],
      blocked: [],
    });
    expect(mocks.startAutoReview).toHaveBeenCalledTimes(1);
    expect(mocks.startAutoReview).toHaveBeenCalledWith(expect.objectContaining({ productId: "product-2" }));
  });

  it("rechecks current product exclusion before invoking Auto Review preparation", async () => {
    mocks.getDb.mockReturnValue(createDb([[setting()], [], []]));
    mocks.listProductOpportunities.mockResolvedValue([
      {
        productId: "product-1",
        pageState: "new_to_page",
        recommendation: "excluded",
        control: { state: "excluded" },
      },
    ]);

    const result = await executeSocialGrowthPageAutomation({
      tenantId: "tenant-a",
      automationSettingId: setting().id,
      pageId: 7,
      localDate: "2026-12-11",
    });

    expect(result).toMatchObject({
      state: "skipped",
      reason: "product_paused_or_excluded",
    });
    expect(mocks.startAutoReview).not.toHaveBeenCalled();
    expect(mocks.resolveAutoReviewContext).not.toHaveBeenCalled();
    expect(mocks.linkPreparedRun).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: "daily preparation limit",
      changedSetting: {
        ...setting(),
        dailyPreparationCount: 1,
        maxPreparationsPerDay: 1,
      },
      reason: "daily_limit_reached",
    },
    {
      label: "daily credit budget",
      changedSetting: {
        ...setting(),
        dailyEstimatedCreditsUsed: 18,
        maxEstimatedCreditsPerDay: 20,
      },
      reason: "daily_budget_exceeded",
    },
  ])(
    "rechecks the live $label inside the reservation transaction",
    async ({ changedSetting, reason }) => {
      const db = createDb([
        [setting()],
        [], // no existing run for this action
        [], // no reservation before the transactional check
        [changedSetting], // current settings may have changed since scheduling
        [
          {
            id: "action-1",
            state: "recommended",
            updatedAt: new Date("2026-12-10T17:00:00.000Z"),
          },
        ],
        [], // no matching reservation under the row lock
      ]);
      mocks.getDb.mockReturnValue(db);
      mocks.listProductOpportunities.mockResolvedValue([
        {
          productId: "product-1",
          pageState: "new_to_page",
          recommendation: "try_new_product",
          control: { state: "active" },
        },
      ]);

      const result = await executeSocialGrowthPageAutomation({
        tenantId: "tenant-a",
        automationSettingId: setting().id,
        pageId: 7,
        localDate: "2026-12-11",
      });

      expect(result).toMatchObject({ state: "skipped", reason });
      expect(mocks.startAutoReview).not.toHaveBeenCalled();
      expect(mocks.resolveAutoReviewContext).not.toHaveBeenCalled();
      expect(mocks.linkPreparedRun).not.toHaveBeenCalled();
    }
  );

  it("stops with attention when the Page is no longer authorized at worker execution", async () => {
    mocks.getDb.mockReturnValue(createDb([[setting()]]));
    mocks.getPage.mockRejectedValue(new TRPCError({ code: "NOT_FOUND" }));

    const result = await executeSocialGrowthPageAutomation({
      tenantId: "tenant-a",
      automationSettingId: setting().id,
      pageId: 7,
      localDate: "2026-12-11",
    });

    expect(result).toEqual({
      state: "attention",
      reason: "page_access_unavailable",
    });
    expect(mocks.getTenantFeatureFlag).not.toHaveBeenCalled();
    expect(mocks.generateDailyPlan).not.toHaveBeenCalled();
    expect(mocks.startAutoReview).not.toHaveBeenCalled();
  });

  it("reconciles a matching existing Auto Review run instead of creating a replacement", async () => {
    const existingRun = {
      id: "existing-run-1",
      status: "running",
      metadataJson: {
        referenceAnchors: {
          sourceMetadata: {
            auditMetadata: {
              socialGrowth: { dailyActionId: "action-1", pageId: 7 },
            },
          },
        },
      },
    };
    const db = createDb([
      [setting()],
      [existingRun],
      [
        {
          stageKey: "storyboard",
          status: "running",
          outputJson: null,
        },
      ],
      [{ status: "running" }],
    ]);
    mocks.getDb.mockReturnValue(db);

    const result = await executeSocialGrowthPageAutomation({
      tenantId: "tenant-a",
      automationSettingId: setting().id,
      pageId: 7,
      localDate: "2026-12-11",
    });

    expect(result).toMatchObject({
      state: "queued",
      actionId: "action-1",
      runId: "existing-run-1",
      reconciled: true,
    });
    expect(mocks.linkPreparedRun).toHaveBeenCalledWith(
      expect.objectContaining({
        autoReviewRunId: "existing-run-1",
        dailyActionId: "action-1",
        actorType: "automation",
      })
    );
    expect(mocks.startAutoReview).not.toHaveBeenCalled();
    expect(mocks.resolveAutoReviewContext).not.toHaveBeenCalled();
    expect(mocks.listProductOpportunities).not.toHaveBeenCalled();
  });

  it("surfaces a terminal failed Auto Review run without creating a replacement", async () => {
    const existingRun = {
      id: "failed-run-1",
      status: "failed",
      metadataJson: {
        referenceAnchors: {
          sourceMetadata: {
            auditMetadata: {
              socialGrowth: { dailyActionId: "action-1", pageId: 7 },
            },
          },
        },
      },
    };
    const db = createDb([
      [setting()],
      [existingRun],
      [{ stageKey: "script", status: "failed", outputJson: null }],
      [{ status: "failed" }],
    ]);
    mocks.getDb.mockReturnValue(db);

    const result = await executeSocialGrowthPageAutomation({
      tenantId: "tenant-a",
      automationSettingId: setting().id,
      pageId: 7,
      localDate: "2026-12-11",
    });

    expect(result).toMatchObject({
      state: "attention",
      actionId: "action-1",
      runId: "failed-run-1",
      reconciled: true,
    });
    expect(mocks.startAutoReview).not.toHaveBeenCalled();
    expect(mocks.resolveAutoReviewContext).not.toHaveBeenCalled();
    expect(mocks.linkPreparedRun).toHaveBeenCalledTimes(1);
    expect(mocks.generateDailyPlan).toHaveBeenCalledTimes(1);
  });

  it("stops after the existing Auto Review video-ready boundary without rendering or publishing", async () => {
    const currentSetting = setting();
    const recommendedAction = {
      id: "action-1",
      localDate: "2026-12-11",
      actionType: "create_content",
      productId: "product-1",
      state: "recommended",
      updatedAt: new Date("2026-12-10T17:00:00.000Z"),
    };
    const acceptedAction = {
      ...recommendedAction,
      state: "accepted",
    };
    const context = {
      schemaVersion: 1,
      dailyActionId: "action-1",
      pageId: 7,
      productId: "product-1",
      pageDnaSnapshotId: null,
      contentObjective: "new_product_test",
      contentKeywords: [],
      creativeDirection: {},
    };
    const db = createDb([
      [currentSetting], // current setting
      [], // existing Auto Review run reconciliation
      [], // existing preparation reservation
      [currentSetting], // locked live setting at reservation
      [recommendedAction], // locked action at reservation
      [], // prior reservation event
      [{ enabled: true, prepareContent: true }], // final execution-time setting recheck
    ]);
    mocks.getDb.mockReturnValue(db);
    mocks.listProductOpportunities.mockResolvedValue([
      {
        productId: "product-1",
        pageState: "new_to_page",
        recommendation: "try_new_product",
        control: { state: "active" },
      },
    ]);
    mocks.resolveAutoReviewContext.mockResolvedValue(context);
    mocks.startAutoReview.mockResolvedValue({ run: { id: "run-1" } });

    const result = await executeSocialGrowthPageAutomation({
      tenantId: "tenant-a",
      automationSettingId: currentSetting.id,
      pageId: 7,
      localDate: "2026-12-11",
    });

    expect(result).toMatchObject({
      state: "queued",
      actionId: "action-1",
      runId: "run-1",
    });
    expect(mocks.startAutoReview).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: "product-1",
        idempotencyKey: "social-growth:action-1",
        socialGrowthContext: context,
      })
    );
    expect(mocks.linkPreparedRun).toHaveBeenCalledWith(
      expect.objectContaining({
        autoReviewRunId: "run-1",
        dailyActionId: "action-1",
      })
    );
    expect(db.insertedValues.map(value => value.eventType)).not.toContain(
      "render"
    );
    expect(db.insertedValues.map(value => value.eventType)).not.toContain(
      "publish"
    );
  });

  it.each([
    {
      label: "permanent authorization failures",
      error: new TRPCError({ code: "FORBIDDEN" }),
      expectedClass: "permanent",
    },
    {
      label: "transient provider failures",
      error: new Error("provider unavailable"),
      expectedClass: "retryable",
    },
  ])(
    "classifies $label for the canonical worker retry path",
    async ({ error, expectedClass }) => {
      const currentSetting = setting();
      const action = {
        id: "action-1",
        localDate: "2026-12-11",
        actionType: "create_content",
        productId: "product-1",
        state: "recommended",
        updatedAt: new Date("2026-12-10T17:00:00.000Z"),
      };
      const db = createDb([
        [currentSetting],
        [],
        [],
        [currentSetting],
        [action],
        [],
        [{ enabled: true, prepareContent: true }],
      ]);
      mocks.getDb.mockReturnValue(db);
      mocks.listProductOpportunities.mockResolvedValue([
        {
          productId: "product-1",
          pageState: "new_to_page",
          recommendation: "try_new_product",
          control: { state: "active" },
        },
      ]);
      mocks.resolveAutoReviewContext.mockResolvedValue({
        schemaVersion: 1,
        dailyActionId: "action-1",
        pageId: 7,
        productId: "product-1",
        pageDnaSnapshotId: null,
        contentObjective: "new_product_test",
        contentKeywords: [],
        creativeDirection: {},
      });
      mocks.startAutoReview.mockRejectedValue(error);

      await expect(
        executeSocialGrowthPageAutomation({
          tenantId: "tenant-a",
          automationSettingId: currentSetting.id,
          pageId: 7,
          localDate: "2026-12-11",
        })
      ).rejects.toMatchObject({
        class: expectedClass,
        diagnosticCode: "preparation_failed",
      });
      expect(db.updates.at(-1)).toMatchObject({
        lastOutcome: "attention",
        lastOutcomeCode: "preparation_failed",
      });
      expect(db.insertedValues.map(value => value.eventType)).toContain(
        "auto_prepare_failed"
      );
      expect(mocks.generateDailyPlan).toHaveBeenCalledTimes(1);
      expect(mocks.generateDailyPlan).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
        })
      );
    }
  );
});
