import { describe, expect, it } from "vitest";
import {
  buildHyperframesAutoPlanFromState,
  inferHyperframesProductReadiness,
} from "../hyperframesAutoPlanService";
import {
  approvedProductReferenceUrlsForTest,
  normalizeMarketplaceAutoReviewDatabaseProductId,
  resolveSequentialReferenceAttachmentPlanForTest,
  resolveMarketplaceAutoReviewReferenceAnchorsForTest,
} from "../marketplaceAutoReviewService";
import {
  buildLegacyConcept,
  deriveStagedCastFromManifestForTest,
} from "../marketplaceAutoReviewStagedPipelineService";

describe("productless Auto Review", () => {
  it("persists the N/A product sentinel as a nullable foreign key", () => {
    expect(normalizeMarketplaceAutoReviewDatabaseProductId("N/A")).toBeNull();
    expect(normalizeMarketplaceAutoReviewDatabaseProductId("mp_123")).toBe(
      "mp_123"
    );
  });

  it("keeps N/A plans startable without requiring a product reference", () => {
    const productBundle = {
      productContextMode: "none",
      product: {
        id: "N/A",
        productName: "Visual Entertainment",
        metadataJson: { productContextMode: "none" },
      },
      images: [],
    };

    expect(inferHyperframesProductReadiness(productBundle)).toMatchObject({
      productAnchorReady: true,
      characterAnchorRequired: false,
      environmentAnchorRequired: false,
    });
    const plan = buildHyperframesAutoPlanFromState({
      auth: { userId: 1, tenantId: "tenant_1" },
      productId: "N/A",
      productBundle,
      accessInput: {
        flags: { enabled: true, tenantAllowed: true, workerEnabled: true },
      },
      now: new Date("2026-12-13T00:00:00.000Z"),
    });

    expect(plan.canStart).toBe(true);
    expect(plan.blockers.map(blocker => blocker.code)).not.toContain(
      "missing_product_anchor"
    );
  });

  it("resolves productless reference anchors without requiring an image or product role", () => {
    const anchors = resolveMarketplaceAutoReviewReferenceAnchorsForTest({
      productTruth: { imageUrls: [] },
      productless: true,
    });

    expect(anchors.productImageUrl).toBeNull();
    expect(anchors.productImageRef).toBeNull();
    expect(anchors.productImageIndex).toBe(-1);
    expect(anchors.requiredRoles).toEqual([]);
  });

  it("sends no product references to visual providers for an N/A run", () => {
    expect(
      approvedProductReferenceUrlsForTest({
        metadata: { productContextMode: "none" } as never,
        plan: {} as never,
      })
    ).toEqual([]);
  });

  it("keeps productless sequential video planning startable when the image model accepts no references", () => {
    const result = resolveSequentialReferenceAttachmentPlanForTest({
      metadata: { productContextMode: "none" } as never,
      plan: {} as never,
      modelCap: 0,
    });

    expect(result.providerReferenceUrls).toEqual([]);
    expect(result.providerManifest).toEqual([]);
    expect(result.storedManifest).toEqual([]);
  });

  it("allows a productless staged story with no product or character references", () => {
    expect(deriveStagedCastFromManifestForTest([], true)).toEqual([]);
    expect(deriveStagedCastFromManifestForTest(undefined, true)).toEqual([]);
  });

  it("keeps product placement out of an N/A legacy story concept", () => {
    const concept = buildLegacyConcept({
      planRevision: 1,
      title: "The talking cat",
      storySummary: "A strange visitor interrupts a quiet afternoon.",
      product: {
        productId: "N/A",
        productName: "Visual Entertainment",
        imageUrls: [],
      },
      shots: [
        {
          shotId: 1,
          title: "The reveal",
          storySummary: "The cat speaks.",
          visualSummary: "A cat turns toward the camera.",
          dialogue: "Why are you wearing a tie?",
          durationSeconds: 10,
        },
      ],
      referenceManifestHash: "reference-hash",
      storyPlanHash: "story-plan-hash",
      source: "llm_story_arc",
      authoring: { model: "test-model", provider: "test-provider", creditsUsed: 0 },
    });

    expect(concept.productDetail).toBe("");
    expect(concept.shots[0]?.productRole).toContain("no product placement");
  });
});
