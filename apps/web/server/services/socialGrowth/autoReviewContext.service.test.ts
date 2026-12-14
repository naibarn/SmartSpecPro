import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  getPage: vi.fn(),
  listProductOpportunities: vi.fn(),
  listDramaSeriesCharactersForPicker: vi.fn(),
}));

const ACTION_ID = "00000000-0000-4000-8000-000000000001";
const DNA_SNAPSHOT_ID = "00000000-0000-4000-8000-000000000003";

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../socialGrowthService", () => ({
  getSocialGrowthPage: mocks.getPage,
}));
vi.mock("./productIntelligence", () => ({
  listSocialGrowthProductOpportunities: mocks.listProductOpportunities,
}));
vi.mock("../verticalDramaExtensionReadService", () => ({
  listDramaSeriesCharactersForPicker: mocks.listDramaSeriesCharactersForPicker,
}));

import { resolveSocialGrowthAutoReviewContext } from "./autoReviewContext";

function selectChain(rows: unknown[]) {
  const chain: any = {};
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.limit = vi.fn(async () => rows);
  chain.then = (
    resolve: (value: unknown[]) => unknown,
    reject: (reason?: unknown) => unknown
  ) => Promise.resolve(rows).then(resolve, reject);
  return chain;
}

function createDb(selectRows: unknown[][]) {
  const selects = [...selectRows];
  return {
    select: vi.fn(() => selectChain(selects.shift() ?? [])),
  };
}

describe("Social Growth Auto Review context service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPage.mockResolvedValue({
      page: { pageId: 7 },
      dna: { version: 3 },
    });
    mocks.listProductOpportunities.mockResolvedValue([
      {
        productId: "product-1",
        control: { state: "active" },
        recommendation: "rotate_content_angle",
        suitability: "strong_match",
        matchingPageTerms: ["face cream"],
      },
    ]);
    mocks.listDramaSeriesCharactersForPicker.mockResolvedValue([]);
  });

  it("resolves accepted creative context and pins it to the current Page DNA snapshot", async () => {
    const action = {
      id: ACTION_ID,
      pageId: 7,
      actionType: "create_content",
      state: "accepted",
      productId: "product-1",
      recommendedContentJson: {
        contentObjective: "product_angle_rotation",
        contentKeywords: ["face cream review", "daily moisturizer"],
        contentAngle: "hands-on demonstration",
        contentMode: "product_inspired",
        emotionalTone: "warm",
        autoReviewContentMode: "tips_knowledge_commerce",
        autoReviewTone: "expert_confident",
        reviewFormat: "drama_tie_in",
        storyStructure: "problem_solution",
        characterReferences: [" character-1 ", ""],
        seriesPreferences: [" Demo Series ", ""],
        characterPreferences: [" Host A ", ""],
      },
    };
    mocks.getDb.mockReturnValue(
      createDb([
        [action],
        [{ id: DNA_SNAPSHOT_ID, version: 3 }],
        [{ id: "series-1", title: "Demo Series", genre: "drama", tone: "warm" }],
      ])
    );
    mocks.listDramaSeriesCharactersForPicker.mockResolvedValue({
      seriesId: "series-1",
      seriesTitle: "Demo Series",
      characters: [{
        characterId: "character-1",
        name: "Host A",
        role: "host",
        narrativeRole: null,
        occupation: null,
        description: null,
        ageRange: null,
        portraitUrl: null,
        portraitAssetId: null,
      }],
    });

    await expect(
      resolveSocialGrowthAutoReviewContext({
        tenantId: "tenant-a",
        userId: 21,
        dailyActionId: ACTION_ID,
        productId: "product-1",
      })
    ).resolves.toEqual({
      schemaVersion: 1,
      dailyActionId: ACTION_ID,
      pageId: 7,
      productId: "product-1",
      pageDnaSnapshotId: DNA_SNAPSHOT_ID,
      contentObjective: "product_angle_rotation",
      contentKeywords: ["face cream review", "daily moisturizer"],
      creativeDirection: {
        angle: "hands-on demonstration",
        contentMode: "product_inspired",
        emotionalTone: "warm",
        autoReviewContentMode: "tips_knowledge_commerce",
        autoReviewTone: "expert_confident",
        reviewFormat: "drama_tie_in",
        storyStructure: "problem_solution",
        characterReferences: ["character-1"],
        seriesPreferences: ["Demo Series"],
        characterPreferences: ["Host A"],
      },
      channelSeries: {
        seriesId: "series-1",
        title: "Demo Series",
        genre: "drama",
        tone: "warm",
        characters: [{
          characterId: "character-1",
          name: "Host A",
          role: "host",
          narrativeRole: null,
          occupation: null,
          description: null,
          ageRange: null,
          portraitUrl: null,
          portraitAssetId: null,
        }],
      },
      pageStrategy: undefined,
    });
  });

  it("loads draft product context for the growth planner without accepting it", async () => {
    const action = {
      id: ACTION_ID,
      pageId: 7,
      actionType: "create_content",
      state: "recommended",
      productId: "product-1",
      recommendedContentJson: {
        contentObjective: "product_angle_rotation",
        autoReviewContentMode: "visual_entertainment",
        autoReviewTone: "product_sales_direct",
      },
    };
    mocks.getDb.mockReturnValue(createDb([[action], [], []]));

    await expect(resolveSocialGrowthAutoReviewContext({
      tenantId: "tenant-a",
      userId: 21,
      dailyActionId: ACTION_ID,
      productId: "product-1",
      allowRecommended: true,
    })).resolves.toMatchObject({
      creativeDirection: {
        autoReviewContentMode: "visual_entertainment",
        autoReviewTone: "warm_honest",
      },
    });
  });

  it("refuses Auto Review preparation when the current product control is excluded", async () => {
    mocks.listProductOpportunities.mockResolvedValue([
      {
        productId: "product-1",
        control: { state: "excluded" },
        recommendation: "excluded",
      },
    ]);
    mocks.getDb.mockReturnValue(
      createDb([
        [
          {
            id: ACTION_ID,
            pageId: 7,
            actionType: "create_content",
            state: "accepted",
            productId: "product-1",
            recommendedContentJson: {},
          },
        ],
      ])
    );

    await expect(
      resolveSocialGrowthAutoReviewContext({
        tenantId: "tenant-a",
        userId: 21,
        dailyActionId: ACTION_ID,
        productId: "product-1",
      })
    ).rejects.toMatchObject<Partial<TRPCError>>({ code: "FORBIDDEN" });
  });

  it("refuses Auto Review preparation when the Page does not recommend new product work", async () => {
    mocks.listProductOpportunities.mockResolvedValue([
      {
        productId: "product-1",
        control: { state: "active" },
        recommendation: "reduce_category_output",
        suitability: "strong_match",
        matchingPageTerms: ["face cream"],
      },
    ]);
    mocks.getDb.mockReturnValue(createDb([[
      {
        id: ACTION_ID,
        pageId: 7,
        actionType: "create_content",
        state: "accepted",
        productId: "product-1",
        recommendedContentJson: {},
      },
    ]]));

    await expect(
      resolveSocialGrowthAutoReviewContext({
        tenantId: "tenant-a",
        userId: 21,
        dailyActionId: ACTION_ID,
        productId: "product-1",
      })
    ).rejects.toMatchObject<Partial<TRPCError>>({ code: "PRECONDITION_FAILED" });
  });
});
