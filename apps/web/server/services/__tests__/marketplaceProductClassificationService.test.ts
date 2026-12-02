import { beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  classify: vi.fn(),
  getAppRuntimeConfig: vi.fn(),
  selectResults: [] as unknown[][],
  insertedAudit: null as Record<string, unknown> | null,
  insertedCandidateProfile: null as Record<string, unknown> | null,
  updatedCandidateProfile: null as Record<string, unknown> | null,
}));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../marketplaceProductClassificationSkillRunner", () => ({
  classifyMarketplaceProductWithSkill: mocks.classify,
}));
vi.mock("../appRuntimeConfig", () => ({
  getAppRuntimeConfig: mocks.getAppRuntimeConfig,
}));

import {
  getMarketplaceProductComplianceProfile,
  saveMarketplaceProductComplianceClassification,
  suggestMarketplaceProductClassification,
} from "../marketplaceProductComplianceService";

const product = {
  id: "product-1",
  platform: "tiktok_shop",
  productName: "ครีมอาบน้ำ บำรุงผิวด้วยวิตามิน",
  brand: "Pruekphorn",
  productCategory: "Beauty and Personal Care",
  descriptionText: "ครีมอาบน้ำสำหรับผิวแพ้ง่าย มีวิตามินบำรุงผิว",
  descriptionJson: { use: "external rinse-off body cleanser" },
  specsJson: { volume: "3500ml" },
  updatedAt: new Date("2026-12-01T00:00:00.000Z"),
};

const productImages = [
  {
    url: "https://cdn.example.test/body-wash.jpg",
    storageKey: null,
    originalSourceUrl: "https://cdn.example.test/body-wash.jpg",
    sortOrder: 0,
  },
];

function setSelectResults(results: unknown[][]) {
  mocks.selectResults = [...results];
}

function setupDb() {
  const db = {
    select: vi.fn(() => {
      const result = mocks.selectResults.shift() ?? [];
      const query: Record<string, unknown> = {};
      const returnQuery = () => query;
      Object.assign(query, {
        from: vi.fn(returnQuery),
        where: vi.fn(returnQuery),
        orderBy: vi.fn(returnQuery),
        limit: vi.fn(returnQuery),
        then: (
          resolve: (value: unknown) => unknown,
          reject: (reason: unknown) => unknown
        ) => Promise.resolve(result).then(resolve, reject),
      });
      return query;
    }),
    insert: vi.fn(() => ({
      values: vi.fn((value: Record<string, unknown>) => {
        if (typeof value.eventType === "string") {
          mocks.insertedAudit = value;
          return Promise.resolve();
        }
        mocks.insertedCandidateProfile = value;
        return {
          onConflictDoUpdate: vi.fn(
            (config: { set?: Record<string, unknown> }) => {
              mocks.updatedCandidateProfile = config.set ?? null;
              return {
                returning: vi.fn().mockResolvedValue([
                  {
                    id: "profile-1",
                    aiSuggestedCategoryId: "COSMETICS",
                    categoryId:
                      typeof value.categoryId === "string"
                        ? value.categoryId
                        : null,
                    classificationStatus:
                      typeof value.classificationStatus === "string"
                        ? value.classificationStatus
                        : "CLASSIFICATION_REQUIRED",
                  },
                ]),
              };
            }
          ),
        };
      }),
    })),
  };
  mocks.getDb.mockResolvedValue(db);
}

describe("suggestMarketplaceProductClassification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.insertedAudit = null;
    mocks.insertedCandidateProfile = null;
    mocks.updatedCandidateProfile = null;
    mocks.getAppRuntimeConfig.mockResolvedValue({
      publicUrl: "https://smartaihub.example.test",
      appPublicUrl: "",
      appUrl: "",
    });
    mocks.classify.mockResolvedValue({
      suggestion: {
        categoryId: "COSMETICS",
        productKind: "COSMETIC",
        confidence: "high",
        summary: "A rinse-off body cleanser for external skin use.",
        evidence: [
          "The title says shower cream",
          "The product image shows a body wash bottle",
        ],
        uncertainties: ["Product authorization was not checked"],
        skillId: "marketplace-product-classifier",
        skillVersion: "1.0.0",
        suggestedAt: "2026-12-01T00:00:00.000Z",
      },
      model: "vision-model",
      provider: "test-provider",
      creditsUsed: 1,
    });
    setupDb();
  });

  it("sends the owner-scoped product image, name, and description through the shared classifier", async () => {
    setSelectResults([[product], productImages, []]);

    const result = await suggestMarketplaceProductClassification({
      tenantId: "tenant-1",
      userId: 9,
      productId: "product-1",
    });

    expect(mocks.classify).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        userId: 9,
        productId: "product-1",
        productName: "ครีมอาบน้ำ บำรุงผิวด้วยวิตามิน",
        brand: "Pruekphorn",
        description: expect.stringContaining(
          "ครีมอาบน้ำสำหรับผิวแพ้ง่าย มีวิตามินบำรุงผิว"
        ),
        marketplaceCategoryHint: "Beauty and Personal Care",
        specs: { volume: "3500ml" },
        imageUrls: ["https://cdn.example.test/body-wash.jpg"],
        publicUrl: "https://smartaihub.example.test",
      })
    );
    expect(result).toMatchObject({
      cached: false,
      suggestion: { categoryId: "COSMETICS" },
    });
    expect(mocks.insertedCandidateProfile).toMatchObject({
      tenantId: "tenant-1",
      productId: "product-1",
      aiSuggestedCategoryId: "COSMETICS",
      aiSuggestedProductKind: "COSMETIC",
      aiSuggestionConfidence: "high",
    });
    expect(mocks.updatedCandidateProfile).toMatchObject({
      aiSuggestedCategoryId: "COSMETICS",
      aiSuggestedProductKind: "COSMETIC",
      aiSuggestionConfidence: "high",
    });
    expect(mocks.updatedCandidateProfile).not.toHaveProperty("categoryId");
    expect(mocks.updatedCandidateProfile).not.toHaveProperty(
      "classificationStatus"
    );
    expect(mocks.insertedAudit).toMatchObject({
      tenantId: "tenant-1",
      actorUserId: 9,
      eventType: "PRODUCT_CLASSIFICATION_SUGGESTED",
      subjectRef: "marketplace-product:product-1",
      metadata: {
        suggestion: { categoryId: "COSMETICS", productKind: "COSMETIC" },
        imageCount: 1,
      },
    });
    expect(JSON.stringify(mocks.insertedAudit)).not.toContain(
      "https://cdn.example.test/body-wash.jpg"
    );
    expect(JSON.stringify(mocks.insertedAudit)).not.toContain("ครีมอาบน้ำ");
  });

  it("reuses the same-source suggestion without invoking the skill or charging credits again", async () => {
    setSelectResults([[product], productImages, []]);
    await suggestMarketplaceProductClassification({
      tenantId: "tenant-1",
      userId: 9,
      productId: "product-1",
    });
    const firstInputDigest = mocks.insertedAudit?.metadata
      ? (mocks.insertedAudit.metadata as Record<string, unknown>).inputDigest
      : null;
    const savedSuggestion = mocks.insertedAudit?.metadata
      ? (mocks.insertedAudit.metadata as Record<string, unknown>).suggestion
      : null;
    expect(typeof firstInputDigest).toBe("string");
    setSelectResults([
      [product],
      productImages,
      [
        {
          metadata: {
            inputDigest: firstInputDigest,
            skillVersion: "1.0.0",
            suggestion: savedSuggestion,
          },
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
        },
      ],
    ]);

    const result = await suggestMarketplaceProductClassification({
      tenantId: "tenant-1",
      userId: 9,
      productId: "product-1",
    });

    expect(result).toMatchObject({
      inputDigest: firstInputDigest,
      cached: true,
      creditsUsed: 0,
      suggestion: {
        categoryId: "COSMETICS",
        skillId: "marketplace-product-classifier",
      },
    });
    expect(mocks.classify).toHaveBeenCalledTimes(1);
    expect(mocks.getAppRuntimeConfig).toHaveBeenCalledTimes(1);
  });

  it("saves the full current Skill suggestion with the unverified category proposal", async () => {
    setSelectResults([[product], productImages, []]);
    await suggestMarketplaceProductClassification({
      tenantId: "tenant-1",
      userId: 9,
      productId: "product-1",
    });
    const suggestedEvent = mocks.insertedAudit;
    const suggestedMetadata = suggestedEvent?.metadata as Record<string, unknown>;

    setSelectResults([
      [product],
      productImages,
      [{ metadata: suggestedMetadata, createdAt: new Date("2026-12-01T00:00:00.000Z") }],
    ]);
    const result = await saveMarketplaceProductComplianceClassification({
      tenantId: "tenant-1",
      userId: 9,
      productId: "product-1",
      categoryId: "COSMETICS",
      productIdentity: { brand: "Pruekphorn" },
    });

    expect(result).toMatchObject({
      categoryId: "COSMETICS",
      classificationStatus: "UNVERIFIED",
    });
    expect(mocks.insertedAudit).toMatchObject({
      eventType: "PRODUCT_CLASSIFICATION_PROPOSED",
      subjectRef: "marketplace-product:product-1",
      metadata: {
        categoryId: "COSMETICS",
        classificationStatus: "UNVERIFIED",
        suggestion: {
          categoryId: "COSMETICS",
          productKind: "COSMETIC",
          confidence: "high",
          summary: "A rinse-off body cleanser for external skin use.",
          evidence: [
            "The title says shower cream",
            "The product image shows a body wash bottle",
          ],
          uncertainties: ["Product authorization was not checked"],
        },
      },
    });
  });

  it("returns the saved proposal only for the current product input and profile category", async () => {
    const description = [product.descriptionText, JSON.stringify(product.descriptionJson)].join("\n");
    const inputDigest = crypto.createHash("sha256").update(JSON.stringify({
      productId: product.id,
      productName: product.productName,
      brand: product.brand,
      marketplaceCategoryHint: product.productCategory,
      description,
      specs: JSON.stringify(product.specsJson),
      images: [{ storageKey: null, sourceUrl: productImages[0].originalSourceUrl, sortOrder: 0 }],
    })).digest("hex");
    const suggestedAt = "2026-12-01T00:00:00.000Z";
    const candidate = {
      categoryId: "COSMETICS",
      productKind: "COSMETIC",
      confidence: "high",
      summary: "A rinse-off body cleanser for external skin use.",
      evidence: ["The title says shower cream", "The product image shows a body wash bottle"],
      uncertainties: ["Product authorization was not checked"],
    };
    const proposalEventDate = new Date("2026-12-01T01:00:00.000Z");
    const profile = {
      id: "profile-1",
      categoryId: "COSMETICS",
      classificationStatus: "UNVERIFIED",
      productAuthorizationStatus: "UNVERIFIED",
      advertisingAuthorizationStatus: "UNVERIFIED",
      productIdentity: { brand: product.brand },
      verifiedAt: null,
      updatedAt: proposalEventDate,
    };
    setSelectResults([
      [product],
      productImages,
      [{ metadata: { inputDigest, skillVersion: "1.0.0", suggestion: candidate }, createdAt: new Date(suggestedAt) }],
      [profile],
      [],
      [],
      [{
        metadata: {
          inputDigest,
          categoryId: "COSMETICS",
          classificationStatus: "UNVERIFIED",
          suggestion: { ...candidate, skillId: "marketplace-product-classifier", skillVersion: "1.0.0", suggestedAt },
        },
        createdAt: proposalEventDate,
      }],
    ]);

    const result = await getMarketplaceProductComplianceProfile({
      tenantId: "tenant-1",
      userId: 9,
      productId: "product-1",
    });

    expect(result.product.classificationInputDigest).toBe(inputDigest);
    expect(result.savedClassificationProposal).toMatchObject({
      categoryId: "COSMETICS",
      inputDigest,
      suggestion: {
        categoryId: "COSMETICS",
        summary: candidate.summary,
        evidence: candidate.evidence,
        skillVersion: "1.0.0",
      },
      savedAt: proposalEventDate.toISOString(),
    });

    setSelectResults([
      [product],
      productImages,
      [{ metadata: { inputDigest, skillVersion: "1.0.0", suggestion: candidate }, createdAt: new Date(suggestedAt) }],
      [profile],
      [],
      [],
      [{
        metadata: {
          inputDigest: "stale-product-input",
          categoryId: "COSMETICS",
          suggestion: { ...candidate, skillId: "marketplace-product-classifier", skillVersion: "1.0.0", suggestedAt },
        },
        createdAt: proposalEventDate,
      }],
    ]);
    const changedProductResult = await getMarketplaceProductComplianceProfile({
      tenantId: "tenant-1",
      userId: 9,
      productId: "product-1",
    });
    expect(changedProductResult.savedClassificationProposal).toBeNull();
  });
});
