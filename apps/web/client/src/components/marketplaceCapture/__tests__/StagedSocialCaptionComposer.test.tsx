import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prepareImageCopy = vi.hoisted(() => vi.fn());
const mocks = vi.hoisted(() => ({
  generateCaption: vi.fn(),
  generatePostImages: vi.fn(),
  generatePhotoCaptions: vi.fn(),
  updateUserPreferences: vi.fn(),
  userPreferences: { marketplaceAutoReviewSocialPostAspectRatio: "4:5" as string },
  fetchAuthenticatedMedia: vi.fn(),
  openLightbox: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    marketplaceCapture: {
      generateStagedAutoReviewSocialCaption: {
        useMutation: () => ({
          isPending: false,
          mutate: mocks.generateCaption,
        }),
      },
      generateStagedAutoReviewSocialPostImages: {
        useMutation: () => ({
          isPending: false,
          mutate: mocks.generatePostImages,
        }),
      },
      prepareStagedAutoReviewSocialPostAdCopy: {
        useMutation: (options: { onSuccess?: (result: unknown) => void }) => ({
          isPending: false,
          mutate: (input: { variants: string[] }) => {
            prepareImageCopy(input);
            options.onSuccess?.({
              requestHash: "social-images-hash-1",
              adCopyByVariant: Object.fromEntries(
                input.variants.map(variant => [
                  variant,
                  {
                    headline: `Headline ${variant}`,
                    supporting: "Supporting copy",
                    points: ["Detail"],
                    cta: "Shop now",
                  },
                ])
              ),
            });
          },
        }),
      },
      generateStagedAutoReviewSocialPhotoPostCaptions: {
        useMutation: () => ({
          isPending: false,
          mutate: mocks.generatePhotoCaptions,
        }),
      },
    },
    users: {
      getPreferences: {
        useQuery: () => ({ data: mocks.userPreferences, isLoading: false }),
      },
      updatePreferences: {
        useMutation: () => ({ mutate: mocks.updateUserPreferences }),
      },
    },
    mediaModels: {
      list: {
        useQuery: () => ({
          data: {
            models: [
              {
                modelId: "image-model-a",
                name: "Portrait Image Model",
                provider: "provider-a",
                maxReferenceImages: 1,
                aspectRatios: ["1:1", "4:5"],
              },
              {
                modelId: "image-model-limited",
                name: "Limited Image Model",
                provider: "provider-a",
                maxReferenceImages: 4,
                aspectRatios: ["4:5", "9:16"],
              },
              {
                modelId: "image-model-transparent",
                name: "Transparent Image Model",
                provider: "provider-a",
                maxReferenceImages: 5,
                aspectRatios: ["9:16"],
                configJson: {
                  inputFields: [{ key: "background", options: [{ value: "transparent" }] }],
                },
              },
            ],
          },
          isLoading: false,
          isError: false,
        }),
      },
    },
  },
}));

vi.mock("@astryxdesign/core/hooks", () => ({
  useClipboard: () => ({ isCopied: false, copy: vi.fn() }),
}));

vi.mock("@astryxdesign/core/Lightbox", () => ({
  useLightbox: () => ({
    open: mocks.openLightbox,
    getTriggerProps: (index: number) => ({
      role: "button",
      tabIndex: 0,
      "aria-haspopup": "dialog",
      "data-gallery-index": index,
    }),
    element: null,
  }),
}));

vi.mock("@/components/media/AuthenticatedMediaImage", async importOriginal => {
  const actual =
    await importOriginal<
      typeof import("@/components/media/AuthenticatedMediaImage")
    >();
  return { ...actual, fetchAuthenticatedMedia: mocks.fetchAuthenticatedMedia };
});

import { StagedSocialCaptionComposer } from "../StagedSocialCaptionComposer";

function stateFixture(overrides: Record<string, unknown> = {}) {
  return {
    stateDigest: "state-digest-1",
    planRevision: 1,
    planReview: { status: "approved" },
    shots: [
      {
        shotId: 1,
        title: "Morning routine",
        imageArtifactUrl: "/api/storage/files/shot-1.jpg",
        imageArtifactHash: "shot-hash-1",
      },
    ],
    referenceManifest: [
      {
        index: 1,
        role: "product",
        label: "Daily Cream",
        url: "/api/storage/files/product-1.jpg",
        active: true,
      },
      {
        index: 2,
        role: "character",
        characterName: "Mali",
        label: "Mali portrait",
        url: "/api/storage/files/character-1.jpg",
        active: true,
      },
      {
        index: 3,
        role: "character",
        characterName: "Ani",
        label: "Ani portrait",
        url: "/api/storage/files/character-2.jpg",
        active: true,
      },
      {
        index: 4,
        role: "product",
        label: "Daily Cream detail",
        url: "/api/storage/files/product-2.jpg",
        active: true,
      },
    ],
    ...overrides,
    socialCaption: {
      caption: "ดูแลผิวให้นุ่มชุ่มชื้นในทุกวัน",
      hashtags: ["ดูแลผิว"],
      sourceType: "shot",
      shotId: 1,
      ...((overrides.socialCaption as Record<string, unknown>) ?? {}),
    },
  };
}

describe("StagedSocialCaptionComposer social post images", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.userPreferences = { marketplaceAutoReviewSocialPostAspectRatio: "4:5" };
    mocks.fetchAuthenticatedMedia.mockResolvedValue(new Blob(["image"]));
  });

  it("keeps three ads after one image finishes even with all carousel placeholders", () => {
    const view = (batchId: string, postImageMode: string, status: string) => (
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={stateFixture({ socialCaption: { postImages: {
          batchId, postImageMode, status,
          carouselTotal: postImageMode === "carousel" ? 5 : null,
          variants: {
            caption_source: { status },
            ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [
              "carousel_" + (i + 1), { status: "pending", sourceLabel: "" },
            ])),
          },
        } } }) as any}
        onRefresh={vi.fn()}
      />
    );
    const { rerender } = render(view("previous", "carousel", "completed"));
    expect(screen.getByText("เตรียมข้อความบนภาพ 5 แบบ")).toBeTruthy();
    const selector = screen.getByRole("combobox", { name: "รูปแบบการสร้างภาพ" });
    fireEvent.click(selector);
    fireEvent.click(screen.getByRole("option", { name: "3 ภาพโฆษณาคนละแนว" }));
    rerender(view("previous", "carousel", "completed"));
    expect(screen.getByText("เตรียมข้อความบนภาพ 3 แบบ")).toBeTruthy();
    rerender(view("current", "three_variants", "running"));
    rerender(view("current", "three_variants", "completed"));
    expect(screen.queryByRole("combobox", { name: "จำนวนภาพในโพสต์" })).toBeNull();
    expect(screen.getByText("เตรียมข้อความบนภาพ 3 แบบ")).toBeTruthy();
    expect(mocks.generatePostImages).not.toHaveBeenCalled();
  });

  it("offers 1:1 for a compatible model, saves the choice, and uses it for generation", async () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={stateFixture() as any}
        onRefresh={vi.fn()}
      />
    );

    const ratioSelector = screen.getByRole("combobox", {
      name: "อัตราส่วนภาพโพสต์",
    });
    fireEvent.click(ratioSelector);
    const squareOption = screen.getByRole("option", {
      name: "1:1 · สี่เหลี่ยมจัตุรัส",
    });

    fireEvent.click(squareOption);
    expect(mocks.updateUserPreferences).toHaveBeenCalledWith({
      marketplaceAutoReviewSocialPostAspectRatio: "1:1",
    });

    fireEvent.click(screen.getByRole("button", { name: "เตรียมข้อความบนภาพ 3 แบบ" }));
    fireEvent.click(screen.getByRole("button", { name: "ยืนยันข้อความและสร้างภาพ 3 ภาพ" }));
    expect(mocks.generatePostImages).toHaveBeenCalledWith(
      expect.objectContaining({ aspectRatio: "1:1" })
    );
  });

  it("restores the saved aspect ratio in another Auto Review project", () => {
    mocks.userPreferences = {
      marketplaceAutoReviewSocialPostAspectRatio: "1:1",
    };
    render(
      <StagedSocialCaptionComposer
        runId="another-auto-review-run"
        state={stateFixture() as any}
        onRefresh={vi.fn()}
      />
    );

    expect(
      screen.getByRole("combobox", { name: "อัตราส่วนภาพโพสต์" })
    ).toHaveTextContent("1:1 · สี่เหลี่ยมจัตุรัส");
  });

  it("shows the selected creation tone in the workbench content mode summary", () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-tone"
        state={stateFixture({
          reviewTone: "skeptical",
          storyPlan: { contentMode: "tips_knowledge_commerce" },
        }) as any}
        onRefresh={vi.fn()}
      />
    );

    expect(screen.getByText("โหมด Tips & Knowledge")).toBeInTheDocument();
    expect(
      screen.getByText("โทนที่เลือกตอนสร้าง: ไม่เชื่อจนต้องพิสูจน์")
    ).toBeInTheDocument();
  });

  it("shows whether storytelling animation was enabled", () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-animation"
        state={stateFixture({
          storyPlan: { contentMode: "tips_knowledge_commerce" },
          hybridShotPlanning: true,
        }) as any}
        onRefresh={vi.fn()}
      />
    );

    expect(
      screen.getByText((_content, element) =>
        element?.textContent === "เพิ่มแอนิเมชันช่วยเล่าเรื่อง: เปิดใช้"
      )
    ).toBeInTheDocument();
  });

  it("uses a supported ratio for a model that cannot create the saved square ratio", async () => {
    mocks.userPreferences = {
      marketplaceAutoReviewSocialPostAspectRatio: "1:1",
    };
    render(
      <StagedSocialCaptionComposer
        runId="run-social-limited-model"
        state={stateFixture() as any}
        onRefresh={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("combobox", { name: "โมเดล AI สร้างภาพโพสต์" }));
    fireEvent.click(screen.getByRole("option", { name: /Limited Image Model/ }));
    expect(screen.getByText(/ค่าที่จำไว้ 1:1 ไม่รองรับโดยโมเดลนี้/)).toHaveTextContent(
      "รอบนี้จะใช้ 4:5"
    );

    fireEvent.click(screen.getByRole("button", { name: "เตรียมข้อความบนภาพ 3 แบบ" }));
    fireEvent.click(screen.getByRole("button", { name: "ยืนยันข้อความและสร้างภาพ 3 ภาพ" }));
    expect(mocks.generatePostImages).toHaveBeenCalledWith(
      expect.objectContaining({ modelId: "image-model-limited", aspectRatio: "4:5" })
    );
  });

  it("frames the image sections and gives each collapsed heading its own icon", () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={
          stateFixture({
            socialCaption: {
              postImages: {
                batchId: "social-images-1",
                requestHash: "social-images-hash-1",
                modelId: "image-model-a",
                aspectRatio: "4:5",
                status: "completed",
                variants: {},
              },
            },
          }) as any
        }
        onRefresh={vi.fn()}
      />
    );

    const sections = [
      {
        testId: "facebook-post-images-collapsible",
        iconClass: "lucide-image",
      },
      {
        testId: "video-overlay-images-collapsible",
        iconClass: "lucide-clapperboard",
      },
      {
        testId: "photo-captions-collapsible",
        iconClass: "lucide-captions",
      },
    ];

    for (const section of sections) {
      const container = screen.getByTestId(section.testId);
      expect(container).toHaveClass(
        "border-[var(--color-border-emphasized)]",
        "rounded-[var(--radius-container)]"
      );
      expect(container.querySelector(`svg.${section.iconClass}`)).toBeInTheDocument();
    }
  });

  it("prepares editable copy before image generation, then sends the edited copy on confirmation", async () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={stateFixture() as any}
        onRefresh={vi.fn()}
      />
    );

    const generateButton = screen.getByRole("button", {
      name: "เตรียมข้อความบนภาพ 3 แบบ",
    });
    await waitFor(() =>
      expect(generateButton).not.toHaveAttribute("aria-disabled", "true")
    );
    expect(
      screen.queryByRole("combobox", { name: "ภาพตัวละครอ้างอิง" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "ภาพสินค้าอ้างอิง" })
    ).not.toBeInTheDocument();
    fireEvent.click(generateButton);

    expect(prepareImageCopy).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: "run-social-1",
        expectedStateDigest: "state-digest-1",
        modelId: "image-model-a",
        aspectRatio: "4:5",
        variants: ["caption_source", "character_reference", "product_reference"],
      })
    );
    expect(mocks.generatePostImages).not.toHaveBeenCalled();
    const headlineFields = screen.getAllByLabelText("หัวข้อบนภาพ");
    expect(headlineFields[0]).toHaveValue("Headline caption_source");
    fireEvent.change(headlineFields[0], {
      target: { value: "แก้หัวข้อก่อนสร้าง" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "ยืนยันข้อความและสร้างภาพ 3 ภาพ" })
    );

    expect(mocks.generatePostImages).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: "run-social-1",
        expectedStateDigest: "state-digest-1",
        modelId: "image-model-a",
        aspectRatio: "4:5",
        variants: [
          "caption_source",
          "character_reference",
          "product_reference",
        ],
        adCopyOverrides: expect.objectContaining({
          caption_source: expect.objectContaining({ headline: "แก้หัวข้อก่อนสร้าง" }),
        }),
      })
    );
    expect(mocks.generatePostImages.mock.calls[0][0]).not.toHaveProperty(
      "characterReferenceIndex"
    );
    expect(mocks.generatePostImages.mock.calls[0][0]).not.toHaveProperty(
      "productReferenceIndex"
    );
  });

  it("clearly explains that Caption is required before images can be generated", () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={stateFixture({ socialCaption: { caption: "" } }) as any}
        onRefresh={vi.fn()}
      />
    );

    expect(screen.getByText("ยังขาด Caption")).toBeInTheDocument();
    expect(
      screen.getByText(
        "กรุณากด “สร้าง Caption และ Hashtag” ด้านบนก่อน แล้วจึงสร้างภาพโพสต์ได้"
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "เตรียมข้อความบนภาพ 3 แบบ" })
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("requests a separate 9:16 transparent PNG overlay set", async () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={stateFixture() as any}
        onRefresh={vi.fn()}
      />
    );

    const generateButton = screen.getByRole("button", { name: "สร้าง PNG โปร่งใส 3 ภาพ" });
    await waitFor(() => expect(generateButton).toBeEnabled());
    fireEvent.click(generateButton);

    expect(mocks.generatePostImages).toHaveBeenCalledWith(expect.objectContaining({
      runId: "run-social-1",
      modelId: "image-model-a",
      aspectRatio: "9:16",
      imageSet: "video_overlay",
      variants: ["caption_source", "character_reference", "product_reference"],
    }));
    expect(
      screen.queryByRole("combobox", { name: "โมเดล AI ที่รองรับ PNG พื้นหลังโปร่งใส" })
    ).not.toBeInTheDocument();
  });

  it("does not block image creation when a job has no separate character or product refs", async () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={stateFixture({ referenceManifest: [] }) as any}
        onRefresh={vi.fn()}
      />
    );

    const generateButton = screen.getByRole("button", {
      name: "เตรียมข้อความบนภาพ 3 แบบ",
    });
    await waitFor(() =>
      expect(generateButton).not.toHaveAttribute("aria-disabled", "true")
    );
    fireEvent.click(generateButton);

    expect(mocks.generatePostImages).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "ยืนยันข้อความและสร้างภาพ 3 ภาพ" })
    );

    expect(mocks.generatePostImages).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: "run-social-1",
        variants: [
          "caption_source",
          "character_reference",
          "product_reference",
        ],
      })
    );
  });

  it("shows a generated overlay awaiting brand review and retries review without regenerating", async () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={
          stateFixture({
            socialCaption: {
              videoOverlays: {
                batchId: "overlay-batch-1",
                requestHash: "overlay-hash-1",
                modelId: "image-model-a",
                aspectRatio: "9:16",
                transparentTopFraction: 0.7,
                status: "review_required",
                variants: {
                  caption_source: {
                    status: "review_required",
                    imageUrl: "/api/storage/files/overlay.png",
                    sourceLabel: "Shot 1",
                    transparentTopFraction: 0.7,
                    errorCode:
                      "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
                  },
                  character_reference: {
                    status: "pending",
                    imageUrl: null,
                    sourceLabel: "Mali",
                  },
                  product_reference: {
                    status: "pending",
                    imageUrl: null,
                    sourceLabel: "Daily Cream",
                  },
                },
              },
            },
          }) as any
        }
        onRefresh={vi.fn()}
      />
    );

    expect(
      screen.getByAltText("PNG โปร่งใส · โฆษณาเล่าเรื่องจากภาพต้นทาง")
    ).toHaveAttribute("src", "/api/storage/files/overlay.png");
    expect(
      screen.getByText(/ภาพสร้างเสร็จแล้ว แต่ระบบตรวจโลโก้และแบรนด์ไม่สำเร็จ/)
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "ตรวจแบรนด์ PNG นี้ซ้ำ" })
    );

    expect(mocks.generatePostImages).toHaveBeenCalledWith(
      expect.objectContaining({
        imageSet: "video_overlay",
        batchId: "overlay-batch-1",
        expectedRequestHash: "overlay-hash-1",
        variants: ["caption_source"],
        reviewExistingImages: true,
      })
    );
  });

  it("shows a generated post image awaiting brand review and retries review without regenerating", () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={
          stateFixture({
            socialCaption: {
              postImages: {
                batchId: "post-batch-1",
                requestHash: "post-hash-1",
                modelId: "image-model-a",
                aspectRatio: "4:5",
                status: "review_required",
                variants: {
                  caption_source: {
                    status: "review_required",
                    imageUrl: "/api/storage/files/post.png",
                    sourceLabel: "Shot 1",
                    errorCode:
                      "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
                  },
                  character_reference: { status: "pending", imageUrl: null },
                  product_reference: { status: "pending", imageUrl: null },
                },
              },
            },
          }) as any
        }
        onRefresh={vi.fn()}
      />
    );

    expect(screen.getByAltText(/โฆษณาเล่าเรื่องจากภาพต้นทาง/)).toHaveAttribute(
      "src",
      "/api/storage/files/post.png"
    );
    expect(
      screen.getByText(/ภาพสร้างเสร็จแล้ว แต่ระบบตรวจโลโก้และแบรนด์ไม่สำเร็จ/)
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "ตรวจแบรนด์ภาพนี้ซ้ำ" })
    );

    expect(mocks.generatePostImages).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: "run-social-1",
        batchId: "post-batch-1",
        expectedRequestHash: "post-hash-1",
        variants: ["caption_source"],
        reviewExistingImages: true,
      })
    );
  });

  it("shows generated variants with accessible lightbox triggers and authenticated download", async () => {
    const state = stateFixture({
      socialCaption: {
        postImages: {
          batchId: "batch-1",
          requestHash: "hash-1",
          modelId: "image-model-a",
          aspectRatio: "4:5",
          status: "completed",
          variants: {
            caption_source: {
              status: "completed",
              imageUrl: "/api/storage/files/caption-source.png",
              sourceLabel: "Shot 1",
            },
            character_reference: {
              status: "completed",
              imageUrl: "/api/storage/files/character.png",
              sourceLabel: "Mali",
            },
            product_reference: {
              status: "completed",
              imageUrl: "/api/storage/files/product.png",
              sourceLabel: "Daily Cream",
            },
          },
        },
      },
    });
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={state as any}
        onRefresh={vi.fn()}
      />
    );

    const image = screen.getByAltText("โฆษณาเล่าเรื่องจากภาพต้นทาง · Shot 1");
    expect(image).toHaveAttribute("role", "button");
    expect(image).toHaveAttribute("data-gallery-index", "0");
    fireEvent.click(screen.getAllByRole("button", { name: "ขยายภาพ" })[0]);
    expect(mocks.openLightbox).toHaveBeenCalledWith(0);
    const download = screen.getAllByRole("button", { name: "ดาวน์โหลดภาพนี้" })[0];
    fireEvent.click(download);

    await waitFor(() => {
      expect(mocks.fetchAuthenticatedMedia).toHaveBeenCalledWith(
        "/api/storage/files/caption-source.png"
      );
    });
  });

  it("queues missing Facebook captions separately for each completed photo image", () => {
    const state = stateFixture({
      socialCaption: {
        postImages: {
          batchId: "batch-1",
          requestHash: "hash-1",
          modelId: "image-model-a",
          aspectRatio: "4:5",
          status: "completed",
          variants: {
            caption_source: { status: "completed", imageUrl: "/caption.png", sourceLabel: "Source" },
            character_reference: { status: "completed", imageUrl: "/character.png", sourceLabel: "Character" },
            product_reference: { status: "completed", imageUrl: "/product.png", sourceLabel: "Product" },
          },
        },
      },
    });
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={state as any}
        onRefresh={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "สร้าง Caption Facebook ที่ยังขาด" }));

    expect(mocks.generatePhotoCaptions).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: "run-social-1",
        variants: ["caption_source", "character_reference", "product_reference"],
        expectedStateDigest: "state-digest-1",
      })
    );
  });

  it("shows the complete long-form photo caption and its character count", () => {
    const longCaption = "ก".repeat(900);
    const state = stateFixture({
      socialCaption: {
        photoCaptions: {
          status: "completed",
          updatedAt: "2026-11-29T00:00:00.000Z",
          variants: {
            caption_source: {
              status: "completed",
              caption: longCaption,
              hashtags: ["แต่งบ้าน"],
              storyAngle: "lifestyle_daily_story",
              sourceLabel: "Source",
              generatedAt: "2026-11-29T00:00:00.000Z",
            },
          },
        },
        postImages: {
          batchId: "batch-1",
          requestHash: "hash-1",
          modelId: "image-model-a",
          aspectRatio: "4:5",
          status: "completed",
          variants: {
            caption_source: { status: "completed", imageUrl: "/caption.png", sourceLabel: "Source" },
            character_reference: { status: "completed", imageUrl: "/character.png", sourceLabel: "Character" },
            product_reference: { status: "completed", imageUrl: "/product.png", sourceLabel: "Product" },
          },
        },
      },
    });

    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={state as any}
        onRefresh={vi.fn()}
      />
    );

    expect(screen.getByText(longCaption)).toBeInTheDocument();
    expect(screen.getByText("พร้อมเผยแพร่ · 900 ตัวอักษร")).toBeInTheDocument();
  });

  it("prepares copy for a failed variant before retrying with the saved batch/model selection", async () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={
          stateFixture({
            socialCaption: {
              postImages: {
                batchId: "batch-1",
                requestHash: "hash-1",
                modelId: "image-model-a",
                aspectRatio: "9:16",
                status: "partial",
                variants: {
                  caption_source: {
                    status: "completed",
                    imageUrl: "/api/storage/files/caption-source.png",
                    sourceLabel: "Shot 1",
                  },
                  character_reference: {
                    status: "failed",
                    imageUrl: null,
                    sourceLabel: "Mali",
                  },
                  product_reference: {
                    status: "completed",
                    imageUrl: "/api/storage/files/product.png",
                    sourceLabel: "Daily Cream",
                  },
                },
              },
            },
          }) as any
        }
        onRefresh={vi.fn()}
      />
    );

    fireEvent.click(
      screen.getAllByRole("button", { name: "เตรียมข้อความสำหรับภาพนี้" })[1]
    );
    expect(mocks.generatePostImages).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "ยืนยันข้อความและสร้างภาพนี้" })
    );

    expect(mocks.generatePostImages).toHaveBeenCalledWith(
      expect.objectContaining({
        batchId: "batch-1",
        expectedRequestHash: "hash-1",
        modelId: "image-model-a",
        aspectRatio: "9:16",
        variants: ["character_reference"],
      })
    );
  });

  it("sends the free-text repair instruction for only the selected completed image", () => {
    const adCopy = {
      headline: "ดูแลผิวลูกน้อย",
      supporting: "อ่อนโยน ใช้ง่าย",
      points: ["สูตรสำหรับเด็ก"],
      cta: "ดูรายละเอียด",
    };
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={
          stateFixture({
            socialCaption: {
              postImages: {
                batchId: "batch-repair-1",
                requestHash: "hash-repair-1",
                modelId: "image-model-a",
                aspectRatio: "4:5",
                status: "completed",
                variants: {
                  caption_source: { status: "pending", imageUrl: null },
                  character_reference: {
                    status: "completed",
                    imageUrl: "/api/storage/files/character-ad.png",
                    sourceLabel: "เด็ก",
                    adCopy,
                  },
                  product_reference: { status: "pending", imageUrl: null },
                },
              },
            },
          }) as any
        }
        onRefresh={vi.fn()}
      />
    );

    fireEvent.change(
      screen.getAllByLabelText(
        "สิ่งที่ไม่ผ่านหรือสิ่งที่ต้องการแก้ในภาพนี้ (ไม่บังคับ)"
      )[1],
      { target: { value: "แก้ไขเป็นเด็กใส่เสื้อยืดคอกลม" } }
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "ยืนยันข้อความและสร้างภาพนี้ใหม่เฉพาะใบ",
      })
    );

    expect(mocks.generatePostImages).toHaveBeenCalledWith(
      expect.objectContaining({
        batchId: "batch-repair-1",
        expectedRequestHash: "hash-repair-1",
        variants: ["character_reference"],
        replaceCompletedVariants: true,
        repairInstructions: {
          character_reference: "แก้ไขเป็นเด็กใส่เสื้อยืดคอกลม",
        },
        adCopyOverrides: { character_reference: adCopy },
      })
    );
  });

  it("allows per-image recovery after a worker stops with pending variants", () => {
    render(
      <StagedSocialCaptionComposer
        runId="run-social-1"
        state={
          stateFixture({
            workerOperations: [
              {
                operation: "staged_social_post_images_generation",
                status: "completed",
              },
            ],
            socialCaption: {
              postImages: {
                batchId: "batch-crashed",
                requestHash: "hash-crashed",
                modelId: "image-model-a",
                aspectRatio: "4:5",
                status: "partial",
                variants: {
                  caption_source: {
                    status: "completed",
                    imageUrl: "/api/storage/files/caption-source.png",
                    sourceLabel: "Shot 1",
                  },
                  character_reference: {
                    status: "running",
                    imageUrl: null,
                    sourceLabel: "Mali",
                  },
                  product_reference: {
                    status: "pending",
                    imageUrl: null,
                    sourceLabel: "Daily Cream",
                  },
                },
              },
            },
          }) as any
        }
        onRefresh={vi.fn()}
      />
    );

    const retryButtons = screen.getAllByRole("button", {
      name: "เตรียมข้อความสำหรับภาพนี้",
    });
    expect(retryButtons).toHaveLength(3);
    fireEvent.click(retryButtons[1]);
    expect(mocks.generatePostImages).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "ยืนยันข้อความและสร้างภาพนี้" })
    );

    expect(mocks.generatePostImages).toHaveBeenCalledWith(
      expect.objectContaining({
        batchId: "batch-crashed",
        variants: ["character_reference"],
      })
    );
  });
});
