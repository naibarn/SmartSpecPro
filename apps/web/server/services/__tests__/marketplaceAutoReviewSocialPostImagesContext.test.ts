import { describe, expect, it } from "vitest";
import {
  createPendingStagedSocialImageVariantStatesForTest,
  projectStagedSocialPostImagesForTest,
  resolveStagedSocialCaptionContextForTest,
  resolveStagedSocialPostImagesContextForTest,
} from "../marketplaceAutoReviewStagedCheckpointRouterService";

function makeContext() {
  const metadata = {
    productTruth: { brand: "Daily Brand" },
    customReferenceManifest: [
      {
        index: 10,
        role: "character",
        label: "Mali",
        characterName: "Mali",
        active: true,
        url: "/api/storage/files/character-1.jpg",
        portraitAssetId: "portrait-asset-1",
      },
      {
        index: 20,
        role: "product",
        label: "Daily Cream",
        active: true,
        url: "/api/storage/files/product-1.jpg",
      },
      {
        index: 11,
        role: "character",
        label: "Ani",
        characterName: "Ani",
        active: true,
        url: "/api/storage/files/character-2.jpg",
      },
      {
        index: 21,
        role: "product",
        label: "Daily Cream detail",
        active: true,
        url: "/api/storage/files/product-2.jpg",
      },
    ],
    stagedSequentialStoryboard: {
      shots: [
        {
          shotId: 1,
          imageArtifactUrl: "/api/storage/files/shot-1.jpg",
          imageArtifactHash: "shot-hash-1",
          storySummary: "Mali introduces her daily skin routine.",
          dialogue: "Mali: I use this every morning.",
        },
      ],
    },
    stagedPipeline: {
      plan: {
        product: {
          productName: "Daily Cream",
          description: "A light moisturizer.",
          specs: { size: "30 ml" },
          imageUrls: [
            "/api/storage/files/job-product-1.jpg",
            "/api/storage/files/job-product-2.jpg",
          ],
        },
        languagePlan: { summaryLanguage: "th" },
        shots: [
          {
            shotId: 1,
            title: "Morning routine",
            visualSummary: "Mali gets ready by a window.",
          },
        ],
      },
      socialCaption: {
        caption: "ดูแลผิวให้นุ่มชุ่มชื้นในทุกวัน",
        hashtags: ["ดูแลผิว", "มอยส์เจอไรเซอร์"],
        sourceType: "shot",
        shotId: 1,
        sourceHash: "",
        requestIdempotencyKey: "caption-request-1",
      },
    },
  };
  const run = {
    id: "run-social-1",
    userId: 7,
    tenantId: "tenant-1",
    metadataJson: metadata,
  } as any;
  const captionContext = resolveStagedSocialCaptionContextForTest(
    run,
    metadata as any,
    { sourceType: "shot", shotId: 1 }
  );
  metadata.stagedPipeline.socialCaption.sourceHash = captionContext.sourceHash;
  return { run, metadata: metadata as any };
}

describe("staged social post image context and projection", () => {
  it("carries the selected Tips & Knowledge topic and CTA into caption context", () => {
    const { run, metadata } = makeContext();
    metadata.referenceAnchors = {
      contentMode: "tips_knowledge_commerce",
      tipsKnowledge: {
        subTone: "life_hacks",
        topicCount: 5,
        ctaStrategy: "follow_for_more_tips",
      },
      pageDna: "Friendly practical family advice.",
      targetAudience: "Parents with young children.",
    };
    metadata.stagedPipeline.plan.contentMode = "tips_knowledge_commerce";
    metadata.stagedPipeline.plan.storySummary =
      "อธิบายวิธีดูแลผิวหลังทำกิจกรรมกลางแจ้ง พร้อมแนะนำขั้นตอนที่ทำได้ทุกวัน";
    metadata.stagedPipeline.plan.selectedConceptId = "topic-2";
    metadata.stagedPipeline.plan.conceptOptions = [
      {
        conceptId: "topic-2",
        title: "ดูแลผิวหลังเล่นกลางแจ้ง",
        storySummary: "เริ่มจากปัญหาผิวแห้ง แล้วสาธิตขั้นตอนดูแลผิวอย่างง่าย",
      },
    ];

    const context = resolveStagedSocialCaptionContextForTest(
      run,
      metadata,
      { sourceType: "shot", shotId: 1 }
    );

    expect(context.contentContext).toMatchObject({
      contentMode: "tips_knowledge_commerce",
      tipsKnowledge: {
        subTone: "life_hacks",
        topicCount: 3,
        ctaStrategy: "follow_for_more_tips",
      },
      selectedTopicTitle: "ดูแลผิวหลังเล่นกลางแจ้ง",
      selectedTopicSummary:
        "เริ่มจากปัญหาผิวแห้ง แล้วสาธิตขั้นตอนดูแลผิวอย่างง่าย",
      pageDna: "Friendly practical family advice.",
      targetAudience: "Parents with young children.",
    });
  });

  it("returns saved generated post images as part of the Caption projection", async () => {
    const projector = (
      await import("../marketplaceAutoReviewStagedCheckpointRouterService")
    ).projectStagedSocialCaptionForTest;
    expect(projector).toBeTypeOf("function");
    if (typeof projector !== "function") return;

    expect(
      projector({
        caption: "ดูแลผมทุกวัน",
        hashtags: ["ดูแลผม"],
        sourceType: "shot",
        shotId: 1,
        postImages: {
          batchId: "batch-1",
          requestHash: "request-hash",
          modelId: "image-model-a",
          aspectRatio: "9:16",
          status: "completed",
          variants: {
            caption_source: {
              status: "completed",
              imageStorageKey: "marketplace-auto-review/tenant/run/caption.png",
              sourceLabel: "Shot 1",
            },
          },
        },
      })
    ).toMatchObject({
      caption: "ดูแลผมทุกวัน",
      postImages: {
        batchId: "batch-1",
        variants: {
          caption_source: {
            status: "completed",
            imageUrl:
              "/api/storage/files/marketplace-auto-review/tenant/run/caption.png",
          },
        },
      },
    });
  });

  it("combines the saved caption source, every character, and every product reference in all three ads", () => {
    const { run, metadata } = makeContext();
    const context = resolveStagedSocialPostImagesContextForTest({
      run,
      metadata,
      modelId: "image-model-a",
      aspectRatio: "4:5",
    });

    expect(context).toMatchObject({
      caption: "ดูแลผิวให้นุ่มชุ่มชื้นในทุกวัน",
      language: "th",
      productBrand: "Daily Brand",
      sources: {
        caption_source: {
          imageUrls: [
            "/api/storage/files/shot-1.jpg",
            "/api/storage/files/character-1.jpg",
            "/api/storage/files/character-2.jpg",
            "/api/storage/files/product-1.jpg",
            "/api/storage/files/product-2.jpg",
          ],
          context: expect.stringContaining("Morning routine"),
        },
        character_reference: {
          imageUrls: [
            "/api/storage/files/shot-1.jpg",
            "/api/storage/files/character-1.jpg",
            "/api/storage/files/character-2.jpg",
            "/api/storage/files/product-1.jpg",
            "/api/storage/files/product-2.jpg",
          ],
        },
        product_reference: {
          imageUrls: [
            "/api/storage/files/shot-1.jpg",
            "/api/storage/files/character-1.jpg",
            "/api/storage/files/character-2.jpg",
            "/api/storage/files/product-1.jpg",
            "/api/storage/files/product-2.jpg",
          ],
        },
      },
    });
    expect(context.sources.caption_source.label).toContain(
      "Caption context only: Shot 1"
    );
    expect(context.sources.character_reference.label).toContain(
      "Character identity reference 1: Mali"
    );
    expect(context.sources.product_reference.label).toContain(
      "Product package reference 1: Daily Cream"
    );
    expect(
      context.sources.product_reference.references.map(ref => ref.roles)
    ).toEqual([
      ["caption_context"],
      ["character_reference"],
      ["character_reference"],
      ["product_reference"],
      ["product_reference"],
    ]);
  });

  it("fingerprints caption, selected references, model, and portrait ratio", () => {
    const { run, metadata } = makeContext();
    const getHash = () =>
      resolveStagedSocialPostImagesContextForTest({
        run,
        metadata,
        modelId: "image-model-a",
        aspectRatio: "4:5",
      }).requestHash;
    const original = getHash();
    metadata.stagedPipeline.socialCaption.caption = "Caption ใหม่";
    const updatedCaption = getHash();
    metadata.stagedPipeline.socialCaption.caption =
      "ดูแลผิวให้นุ่มชุ่มชื้นในทุกวัน";
    metadata.customReferenceManifest[0].characterName = "Mali variant";
    const updatedCharacterName = getHash();
    metadata.customReferenceManifest[0].url =
      "/api/storage/files/character-2.jpg";
    const updatedCharacter = getHash();
    metadata.customReferenceManifest[2].url =
      "/api/storage/files/character-3.jpg";
    const updatedSecondCharacter = getHash();
    metadata.customReferenceManifest[1].url =
      "/api/storage/files/product-2.jpg";
    const updatedProduct = getHash();
    metadata.customReferenceManifest[3].url =
      "/api/storage/files/product-3.jpg";
    const updatedSecondProduct = getHash();

    expect(updatedCaption).not.toBe(original);
    expect(updatedCharacterName).not.toBe(original);
    expect(updatedCharacter).not.toBe(updatedCharacterName);
    expect(updatedSecondCharacter).not.toBe(updatedCharacter);
    expect(updatedProduct).not.toBe(updatedSecondCharacter);
    expect(updatedSecondProduct).not.toBe(updatedProduct);
  });

  it("uses the job's product images when no product manifest references are active", () => {
    const { run, metadata } = makeContext();
    metadata.customReferenceManifest.forEach(item => {
      item.active = false;
    });

    const context = resolveStagedSocialPostImagesContextForTest({
      run,
      metadata,
      modelId: "image-model-a",
      aspectRatio: "4:5",
    });

    expect(context.sources.caption_source.imageUrls).toEqual([
      "/api/storage/files/shot-1.jpg",
      "/api/storage/files/job-product-1.jpg",
      "/api/storage/files/job-product-2.jpg",
    ]);
    expect(context.sources.character_reference.imageUrls).toEqual(
      context.sources.caption_source.imageUrls
    );
    expect(
      context.sources.product_reference.references
        .filter(reference => reference.roles.includes("product_reference"))
        .map(reference => reference.imageUrl)
    ).toEqual([
      "/api/storage/files/job-product-1.jpg",
      "/api/storage/files/job-product-2.jpg",
    ]);
    expect(context.sources.product_reference.references).toContainEqual(
      expect.objectContaining({
        label: "Product package reference 1: job product image 1",
        imageUrl: "/api/storage/files/job-product-1.jpg",
        roles: ["product_reference"],
      })
    );
  });

  it("resolves every carousel slide and initializes only requested slides", () => {
    const { run, metadata } = makeContext();
    const context = resolveStagedSocialPostImagesContextForTest({
      run,
      metadata,
      modelId: "image-model-a",
      aspectRatio: "4:5",
    });
    const requestedVariants = [
      "carousel_1",
      "carousel_2",
      "carousel_3",
      "carousel_4",
    ] as const;

    for (const [index, variant] of requestedVariants.entries()) {
      expect(context.sources[variant].label).toContain(`ภาพชุดที่ ${index + 1}`);
      expect(context.sources[variant].imageUrls).toEqual(
        context.sources.caption_source.imageUrls
      );
    }

    const pending = createPendingStagedSocialImageVariantStatesForTest(
      requestedVariants,
      context.sources
    );
    expect(Object.keys(pending)).toEqual([...requestedVariants]);
    expect(pending.carousel_4).toMatchObject({
      status: "pending",
      sourceLabel: expect.stringContaining("ภาพชุดที่ 4"),
      progress: 0,
    });
    expect(pending.carousel_5).toBeUndefined();
  });

  it("does not require a reference manifest when the caption source is a shot", () => {
    const { run, metadata } = makeContext();
    metadata.customReferenceManifest = [];

    const context = resolveStagedSocialPostImagesContextForTest({
      run,
      metadata,
      modelId: "image-model-a",
      aspectRatio: "4:5",
    });

    expect(context.sources.character_reference.imageUrls).toEqual([
      "/api/storage/files/shot-1.jpg",
      "/api/storage/files/job-product-1.jpg",
      "/api/storage/files/job-product-2.jpg",
    ]);
    expect(
      context.sources.product_reference.references
        .filter(reference => reference.roles.includes("product_reference"))
        .map(reference => reference.imageUrl)
    ).toEqual([
      "/api/storage/files/job-product-1.jpg",
      "/api/storage/files/job-product-2.jpg",
    ]);
  });

  it("changes the request hash when the fallback product image changes", () => {
    const { run, metadata } = makeContext();
    metadata.customReferenceManifest.forEach(item => {
      if (item.role === "product") item.active = false;
    });
    const getRequestHash = () =>
      resolveStagedSocialPostImagesContextForTest({
        run,
        metadata,
        modelId: "image-model-a",
        aspectRatio: "4:5",
      }).requestHash;

    const original = getRequestHash();
    metadata.stagedPipeline.plan.product.imageUrls[0] =
      "/api/storage/files/job-product-updated.jpg";

    expect(getRequestHash()).not.toBe(original);
  });

  it("uses the current shot image with a saved caption after its source changes", () => {
    const { run, metadata } = makeContext();
    metadata.stagedSequentialStoryboard.shots[0].imageArtifactHash =
      "shot-hash-updated";
    metadata.stagedSequentialStoryboard.shots[0].imageArtifactUrl =
      "/api/storage/files/shot-1-updated.jpg";

    const context = resolveStagedSocialPostImagesContextForTest({
      run,
      metadata,
      modelId: "image-model-a",
      aspectRatio: "4:5",
    });

    expect(context.caption).toBe("ดูแลผิวให้นุ่มชุ่มชื้นในทุกวัน");
    expect(context.sources.caption_source.imageUrls).toContain(
      "/api/storage/files/shot-1-updated.jpg"
    );
  });

  it("projects only completed app storage URLs and safe status metadata", () => {
    const projection = projectStagedSocialPostImagesForTest({
      batchId: "batch-1",
      requestHash: "request-hash",
      modelId: "image-model-a",
      aspectRatio: "4:5",
      variants: {
        caption_source: {
          status: "completed",
          imageStorageKey: "marketplace-auto-review/tenant/run/image.png",
          imagePrompt: "private provider prompt",
          providerUrl: "https://provider.example.test/private.png",
          totalCreditsUsed: 42,
        },
        character_reference: {
          status: "failed",
          imageStorageKey: "https://provider.example.test/failed.png",
          errorCode: "PRIVATE_PROVIDER_ERROR",
        },
        product_reference: {
          status: "failed",
          errorCode: "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_FAILED",
        },
      },
    });

    expect(projection.variants.caption_source).toMatchObject({
      status: "completed",
      imageUrl:
        "/api/storage/files/marketplace-auto-review/tenant/run/image.png",
    });
    expect(projection.variants.character_reference).toMatchObject({
      status: "failed",
      imageUrl: null,
    });
    expect(projection.variants.product_reference).toMatchObject({
      status: "failed",
      errorCode: "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_FAILED",
    });
    expect(projection.variants.caption_source).not.toHaveProperty(
      "imagePrompt"
    );
    expect(projection.variants.caption_source).not.toHaveProperty(
      "providerUrl"
    );
    expect(projection.variants.character_reference).not.toHaveProperty(
      "errorCode"
    );
  });
});
