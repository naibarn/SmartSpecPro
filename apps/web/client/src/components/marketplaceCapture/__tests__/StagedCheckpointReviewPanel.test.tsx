import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { StagedCheckpointReviewPanel } from "../StagedCheckpointReviewPanel";
import { AUTO_STORYBOARD_OVERRIDES_STORAGE_KEY } from "@/lib/marketplaceCaptureAutoReviewPreferences";

// UI/UX/a11y audit fixes (two-character-conversation feature) — the "2
// characters added" nudge (A3) uses Sonner, same convention as the rest of
// this codebase (see CustomToolCreator.test.tsx for the established mock
// shape).
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const stagedCharacterSeriesMocks = vi.hoisted(() => ({
  enabled: false,
  series: [] as Array<{
    id: string;
    title: string;
    facebookPageLinked: boolean;
    facebookPageName: string | null;
    referenceCharacterIds: string[];
  }>,
  listQuery: vi.fn(),
}));

// Two-character-conversation feature (planning/marketplace-two-character-
// conversation/plan.md §3.7/§3.8) — the Panel now calls `useTenantFeatureFlag`
// directly (bypassing the mocked `trpc` client entirely, via raw
// `@tanstack/react-query`), same convention as `FeatureFlagGate.test.tsx`:
// mock the hook out so no real QueryClientProvider is needed. Every existing
// test in this file exercises the flag-off/no-VD-characters default, so a
// constant `false` return keeps their assertions byte-identical.
vi.mock("@/hooks/useTenantFeatureFlag", () => ({
  useTenantFeatureFlag: () => stagedCharacterSeriesMocks.enabled,
}));

// Keep this panel suite focused on the storyboard UI. Caption authoring has
// its own component tests and uses a separate tRPC surface.
vi.mock("../StagedSocialCaptionComposer", () => ({
  StagedSocialCaptionComposer: () => null,
}));
vi.mock("../FacebookReelsPublishCard", () => ({
  FacebookReelsPublishCard: () => null,
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    marketplaceCapture: {
      listProductPreviewVideos: {
        useQuery: () => ({ data: [], isLoading: false }),
      },
      listQualityPlanningModels: {
        useQuery: () => ({ data: [], isLoading: false }),
      },
      // Look families for the per-shot cast row
      // (`planning/marketplace-four-character-cast/plan.md` §6). Called
      // unconditionally like the others, so the shape must exist even though
      // it is `enabled: false` without a VD-sourced cast.
      listDramaCharactersForPicker: {
        useQuery: () => ({ data: undefined, isLoading: false, isError: false }),
      },
    },
    media: {
      getModels: {
        useQuery: () => ({
          data: {
            models: [
              {
                id: "google-banana-2",
                name: "Google Banana 2",
                provider: "google",
              },
              {
                id: "seedream/5-5-text-to-image",
                name: "Seedream 5.5",
                provider: "kie.ai",
              },
              {
                id: "veo3/generate-veo-3-video-lite",
                name: "Veo 3",
                provider: "google",
              },
            ],
            defaults: { image: "google-banana-2", video: "veo3/generate-veo-3-video-lite" },
          },
          isLoading: false,
        }),
      },
    },
    // Stubbed even though `useTenantFeatureFlag` above always resolves the
    // gate to `false` (so this query stays effectively `enabled: false`) —
    // the Panel still calls the hook unconditionally, so the mocked client
    // needs the shape present or the call throws before `enabled` is ever
    // read.
    verticalDramaSeries: {
      list: {
        useQuery: (...args: unknown[]) => {
          stagedCharacterSeriesMocks.listQuery(...args);
          return {
            data: { series: stagedCharacterSeriesMocks.series },
            isLoading: false,
            isError: false,
          };
        },
      },
    },
  },
}));

const baseCheckpoint = {
  checkpointId: "image-prompt:run-1:shot-1:r1",
  kind: "image_prompt",
  shotId: 1,
  state: "awaiting",
  revision: 1,
  contentHash: "prompt-hash",
  estimatedCredits: 3,
  approvedModel: "google-banana-2",
  approvedProvider: "media-provider",
  approvedSafetyVerdict: "passed",
  approvedReferenceManifestHash: "refs-1",
};

function stateFixture() {
  return {
    stateDigest: "digest-1",
    outputMode: "full_video",
    planRevision: 1,
    planReview: { status: "awaiting", redraftCount: 0 },
    storyPlan: { title: "รีวิวแก้วน้ำ", storySummary: "เรื่องย่อ" },
    shots: [
      {
        shotId: 1,
        title: "เปิดเรื่อง",
        storySummary: "เปิดภาพสินค้า",
        dialogue: "สวัสดี",
        imagePrompt: "สร้างภาพสินค้า",
        videoPrompt: null,
        imageArtifactUrl: null,
        imageArtifactHash: null,
      },
    ],
    checkpoints: [baseCheckpoint],
  };
}

function props() {
  return {
    runId: "run-1",
    state: stateFixture(),
    onRefresh: vi.fn(),
    onApprove: vi.fn(),
    onReject: vi.fn(),
    onEdit: vi.fn(),
    onDetectShotPeople: vi.fn(),
    onGeneratePrompt: vi.fn(),
    onGenerateAndDispatch: vi.fn(),
    onSubmitFinalRender: vi.fn(),
    onRetry: vi.fn(),
    onUploadShotMedia: vi.fn().mockResolvedValue(undefined),
  };
}

function clickAndConfirmGeneration(button: HTMLElement) {
  fireEvent.click(button);
  expect(screen.getByTestId("staged-generation-confirmation-dialog")).toBeTruthy();
  fireEvent.click(screen.getByTestId("staged-generation-confirm-submit"));
}

describe("StagedCheckpointReviewPanel", () => {
  it("resumes a failed concept draft and uses the parent-selected image model for auto continuation", () => {
    const storageBeforeTest = localStorage.getItem(
      AUTO_STORYBOARD_OVERRIDES_STORAGE_KEY
    );
    localStorage.setItem(
      AUTO_STORYBOARD_OVERRIDES_STORAGE_KEY,
      JSON.stringify({ imageModel: "seedream/5-5-text-to-image" })
    );

    try {
      const input = props();
      input.state = {
        ...input.state,
        runStatus: "failed",
        metadataInitializationPending: true,
        shots: [],
        storyPlan: {
          ...input.state.storyPlan,
          planRevision: 1,
          conceptOptions: [
            {
              conceptId: "idea-1",
              title: "ใช้ระหว่างเดินทาง",
              angle: "เล่าจากกิจวัตรจริง",
              storySummary: "แสดงวิธีใช้สินค้าในกิจวัตรประจำวัน",
              dialoguePreview: "พิม: หยิบใช้สะดวกดีนะ\nนัท: พกติดตัวได้ง่ายเลย",
              storyDraft: "เริ่มจากเพื่อนสองคนรีบออกจากบ้านและนึกได้ว่าลืมน้ำไว้ที่โต๊ะ ต่อมาอีกคนหยิบขวดจากกระเป๋าและชวนดูรายละเอียดที่ระบุบนสินค้า ก่อนทั้งคู่เดินทางต่อโดยไม่เปลี่ยนบทสนทนาเป็นการขาย ปิดเรื่องด้วยมุกเล็ก ๆ ว่าคนที่บอกว่าไม่หิวน้ำกลับเป็นคนขอจิบก่อน",
              dialogueDraft: "พิม: เรารีบจนฉันลืมหยิบน้ำอีกแล้ว\nนัท: ฉันพกขวดมา แต่เดี๋ยวดูข้อมูลบนสินค้าก่อนนะ\nพิม: พกใส่กระเป๋าแล้วเป็นยังไงบ้าง\nนัท: วันนี้ยังไม่เลอะ แล้วความจุตรงตามที่ระบุไว้\nพิม: งั้นขอจิบก่อน คนที่พกน้ำน่ะห้ามปฏิเสธ",
            },
          ],
        },
        // The failed initializer can persist the ideas before it creates a
        // story checkpoint. The saved concepts must still be selectable.
        checkpoints: [],
      };

      render(
        <StagedCheckpointReviewPanel
          {...input}
          preferredImageModel="codex-cli-image-generation"
        />
      );

      expect(screen.getByLabelText("โมเดล AI สร้างภาพ")).toHaveValue(
        "codex-cli-image-generation"
      );
      expect(screen.getByText(/ร่างเรื่องตั้งแต่ต้นจนจบ/)).toBeTruthy();
      expect(screen.getByText(/บทพูดฉบับร่าง/)).toBeTruthy();
      fireEvent.click(
        screen.getByRole("button", {
          name: "ยืนยันแนวคิดและทำต่ออัตโนมัติ",
        })
      );

      expect(input.onRetry).toHaveBeenCalledWith(
        expect.objectContaining({
          stage: "story",
          autoContinue: true,
          imageModel: "codex-cli-image-generation",
        })
      );
    } finally {
      if (storageBeforeTest === null) {
        localStorage.removeItem(AUTO_STORYBOARD_OVERRIDES_STORAGE_KEY);
      } else {
        localStorage.setItem(
          AUTO_STORYBOARD_OVERRIDES_STORAGE_KEY,
          storageBeforeTest
        );
      }
    }
  });

  it("explains and resumes a stale automatic continuation", () => {
    const input = props();
    const onResumeAutoContinuation = vi.fn();
    input.state = {
      ...input.state,
      autoContinuation: {
        status: "running",
        stage: "video_prompts",
        updatedAt: "2020-01-01T00:00:00.000Z",
      },
    };

    render(
      <StagedCheckpointReviewPanel
        {...input}
        onResumeAutoContinuation={onResumeAutoContinuation}
      />
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "ไม่พบงาน Worker ที่กำลังทำงาน"
    );
    fireEvent.click(screen.getByRole("button", { name: "ทำต่อจาก Run เดิม" }));
    expect(onResumeAutoContinuation).toHaveBeenCalledTimes(1);
  });

  it("shows the resume action when automation stopped at story draft", () => {
    const input = props();
    const onResumeAutoContinuation = vi.fn();
    input.state = {
      ...input.state,
      autoContinuation: {
        status: "paused_error",
        stage: "story_draft",
        updatedAt: "2026-12-08T00:00:00.000Z",
        canResume: true,
        safeMessage: "ร่างเนื้อเรื่องไม่สำเร็จ",
        nextAction: "กดทำต่อจาก Run เดิม",
      },
    };

    render(
      <StagedCheckpointReviewPanel
        {...input}
        onResumeAutoContinuation={onResumeAutoContinuation}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "ทำต่อจาก Run เดิม" }));
    expect(onResumeAutoContinuation).toHaveBeenCalledOnce();
  });

  it("shows a non-error wait for an approved wardrobe reference", () => {
    const input = props();
    input.state = {
      ...input.state,
      autoContinuation: {
        status: "running",
        stage: "images",
        waitingFor: "wardrobe_reference_approval",
        waitingShotIds: [2, 3],
        waitingOnShotIds: [1],
        updatedAt: "2026-12-22T03:00:00.000Z",
        safeMessage:
          "รออนุมัติภาพช็อต 1 เพื่อเริ่มสร้างภาพช็อต 2 จากนั้นระบบจะทำช็อตต่อไปตามลำดับ",
        nextAction:
          "ตรวจและอนุมัติภาพช็อต 1 แล้วระบบจะเริ่มคิวช็อตถัดไปและอัปเดตสถานะต่อให้อัตโนมัติ",
      },
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    expect(
      screen.getByText(
        "รออนุมัติภาพช็อต 1 เพื่อเริ่มสร้างภาพช็อต 2 จากนั้นระบบจะทำช็อตต่อไปตามลำดับ"
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(/รออนุมัติภาพอ้างอิงเพื่อสร้างช็อตถัดไป/)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "ทำต่อจาก Run เดิม" })
    ).not.toBeInTheDocument();
  });

  it("keeps resume available when speaker matching is paused on a generated image", () => {
    const input = props();
    const onResumeAutoContinuation = vi.fn();
    input.state = {
      ...input.state,
      storyPlan: {
        ...input.state.storyPlan,
        cast: [
          {
            castId: "cast-1",
            name: "ชานนท์",
            source: "uploaded",
            role: "host",
            ageRange: "32 ปี",
            depictsMinor: false,
          },
        ],
      },
      shots: [
        {
          ...input.state.shots[0],
          dialogue: "ชานนท์: สินค้าชิ้นนี้ใช้งานอย่างไร",
          castInShot: ["cast-1"],
          imageArtifactUrl: "https://example.test/generated.png",
          imageArtifactHash: "generated-image-hash",
        },
      ],
      checkpoints: [
        ...input.state.checkpoints,
        {
          checkpointId: "image-result:run-1:shot-1:r1",
          kind: "image_result",
          shotId: 1,
          state: "awaiting",
          revision: 1,
          contentHash: "generated-image-hash",
        },
      ],
      autoContinuation: {
        status: "paused_error",
        stage: "speaker_matching",
        updatedAt: "2026-12-08T00:00:00.000Z",
        canResume: true,
        warningShotIds: [1],
        safeMessage: "ภาพสร้างแล้ว ผู้ใช้เลือกได้ว่าจะใช้ต่อหรือสร้างใหม่",
        nextAction: "กดทำต่อจาก Run เดิม",
      },
    };

    render(
      <StagedCheckpointReviewPanel
        {...input}
        onResumeAutoContinuation={onResumeAutoContinuation}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "ทำต่อจาก Run เดิม" }));
    expect(onResumeAutoContinuation).toHaveBeenCalledOnce();
  });

  it("shows content ideas with content-mode labels instead of review labels", () => {
    const input = props();
    input.state = {
      ...input.state,
      storyPlan: {
        title: "Content ideas",
        contentMode: "product_inspired",
        planRevision: 1,
        conceptOptions: [
          {
            conceptId: "idea-1",
            title: "กลิ่นกับความทรงจำ",
            angle: "เล่าเรื่องความทรงจำที่เชื่อมกับกลิ่น",
            storySummary: "คุยเรื่องกลิ่นที่พาให้นึกถึงคนสำคัญ",
            dialoguePreview: "มิน: กลิ่นนี้ทำให้นึกถึงบ้านเก่าเลย\nพลอย: เพราะกลิ่นกับความทรงจำเชื่อมกันเหรอ",
          },
        ],
      },
      checkpoints: [{ ...baseCheckpoint, kind: "story_plan", state: "awaiting" }],
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    expect(screen.getByRole("region", { name: "Content ideas" })).toBeTruthy();
    expect(screen.getByText("CONTENT IDEAS")).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "เลือกหนึ่งไอเดียคอนเทนต์" })).toBeTruthy();
    expect(screen.queryByText("REVIEW CONCEPTS")).toBeNull();
  });

  it("keeps the existing review labels as the default content mode", () => {
    const input = props();
    input.state = {
      ...input.state,
      storyPlan: {
        title: "Review concepts",
        contentMode: "product_review",
        planRevision: 1,
        conceptOptions: [
          {
            conceptId: "idea-1",
            title: "ลองใช้สินค้า",
            angle: "เล่าจากการทดลองใช้",
            storySummary: "แสดงการใช้สินค้าตามข้อมูลจริง",
            dialoguePreview: "มิน: ลองใช้ตามวิธีบนฉลากกัน\nพลอย: ได้เลย เราดูรายละเอียดที่ระบุไว้ด้วย",
          },
        ],
      },
      checkpoints: [{ ...baseCheckpoint, kind: "story_plan", state: "awaiting" }],
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    expect(screen.getByRole("region", { name: "Review concepts" })).toBeTruthy();
    expect(screen.getByText("REVIEW CONCEPTS")).toBeTruthy();
  });

  it("keeps a product-fidelity warning advisory and lets the user create the video", () => {
    const input = props();
    const shot = {
      ...input.state.shots[0],
      imageArtifactUrl: "/uploads/frame.png",
      imageArtifactHash: "frame",
      videoPrompt: "Slow camera pan around the product.",
      productReferenceUrls: ["/uploads/green-pump.png"],
      speakerVisualBindingsComplete: true,
    };
    render(<StagedCheckpointReviewPanel {...input} state={{
      ...input.state,
      shots: [
        { ...shot, productFidelity: { verdict: "mismatch", reason: "components", imageArtifactHash: "frame" } },
        { ...shot, shotId: 2, productFidelity: { verdict: "matched", reason: null, imageArtifactHash: "frame" } },
      ],
      checkpoints: [
        {
          ...baseCheckpoint,
          kind: "image_result",
          state: "approved",
          contentHash: "frame",
          estimatedCredits: 0,
        },
        {
          ...baseCheckpoint,
          checkpointId: "image-result:run-1:shot-2:r1",
          kind: "image_result",
          shotId: 2,
          state: "approved",
          contentHash: "frame",
          estimatedCredits: 0,
        },
      ],
    }} />);
    expect(screen.getByText(/ชิ้นส่วนของสินค้า เช่น ฝาหรือหัวปั๊ม ไม่ตรง/)).toBeVisible();
    expect(screen.getByRole("button", { name: "สร้าง Prompt วิดีโอช็อตที่ 1" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "สร้าง Prompt วิดีโอช็อตที่ 2" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "สร้างวิดีโอช็อตที่ 1" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "ตรวจแล้ว ใช้ภาพนี้" })).toBeNull();
  });

  it("lets the user approve an awaiting image regardless of the AI fidelity verdict", () => {
    const input = props();
    const checkpoint = { ...baseCheckpoint, kind: "image_result", contentHash: "frame", estimatedCredits: 0 };
    render(<StagedCheckpointReviewPanel {...input} state={{
      ...input.state,
      checkpoints: [checkpoint],
      shots: [{
        ...input.state.shots[0],
        imageArtifactUrl: "/uploads/frame.png",
        imageArtifactHash: "frame",
        productReferenceUrls: ["/uploads/green-pump.png"],
        productFidelity: { verdict: "mismatch", reason: "components", imageArtifactHash: "frame" },
      }],
    }} />);
    fireEvent.click(screen.getByRole("button", { name: "ตรวจแล้ว ใช้ภาพนี้" }));
    expect(input.onApprove).toHaveBeenCalledWith(expect.objectContaining({ checkpoint }));
  });

  it("allows video prompt authoring while the user reviews the image, but holds video dispatch", () => {
    const input = props();
    const checkpoint = {
      ...baseCheckpoint,
      checkpointId: "image-result:run-1:shot-1:r1",
      kind: "image_result",
      state: "awaiting",
      contentHash: "frame",
      estimatedCredits: 0,
    };
    input.state = {
      ...input.state,
      shots: [{
        ...input.state.shots[0],
        imageArtifactUrl: "/uploads/frame.png",
        imageArtifactHash: "frame",
        videoPrompt: "Slow camera pan around the product.",
        speakerVisualBindingsComplete: true,
      }],
      checkpoints: [checkpoint],
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    const videoPromptButton = screen.getByRole("button", {
      name: "สร้าง Prompt วิดีโอช็อตที่ 1",
    });
    expect(videoPromptButton).toBeEnabled();
    clickAndConfirmGeneration(videoPromptButton);
    expect(input.onGeneratePrompt).toHaveBeenCalledWith(
      expect.objectContaining({ shotId: 1, stage: "video" })
    );
    expect(
      screen.getByRole("button", { name: "สร้างวิดีโอช็อตที่ 1" })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "ตรวจแล้ว ใช้ภาพนี้" })
    ).toBeEnabled();
  });

  it("uses the server speaker-binding completeness status when reporting manual matches", () => {
    const input = props();
    input.state = {
      ...input.state,
      shots: Array.from({ length: 5 }, (_, index) => ({
        ...input.state.shots[0],
        shotId: index + 1,
        dialogue: `ผู้พูด${index + 1}: สวัสดี`,
        imageArtifactHash: `frame-${index + 1}`,
        imageArtifactUrl: `/media/frame-${index + 1}.png`,
        speakerVisualBindingsComplete: true,
      })),
    };
    render(
      <StagedCheckpointReviewPanel
        {...input}
        onDetectAllShotPeople={vi.fn()}
      />
    );

    expect(screen.getByText(/จับคู่ครบแล้ว 5\/5 ช็อต/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "จับคู่ครบแล้ว (5/5)" })
    ).toBeDisabled();
  });

  it("keeps video-prompt actions available when speaker bindings are unresolved", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
      shots: [
        {
          ...input.state.shots[0],
          imageArtifactUrl: "/media/approved-shot.png",
          imageArtifactHash: "approved-frame-1",
          speakerVisualBindingsComplete: false,
        },
      ],
      checkpoints: [
        ...input.state.checkpoints,
        {
          ...baseCheckpoint,
          checkpointId: "image-result:run-1:shot-1:r1",
          kind: "image_result",
          state: "approved",
          contentHash: "approved-frame-1",
          estimatedCredits: 0,
        },
      ],
    };
    render(
      <StagedCheckpointReviewPanel
        {...input}
        onBulkGenerate={vi.fn()}
      />
    );

    expect(
      screen.getByRole("button", { name: /สร้าง Prompt วิดีโอช็อตที่ 1/ })
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: /สร้าง Prompt วิดีโอทุกช็อต/ })
    ).toBeEnabled();
    expect(
      screen.getByText(/สร้าง Prompt วิดีโอต่อโดยไม่เดาคู่ผู้พูด/)
    ).toBeTruthy();
  });

  it("queues manual person detection for the shot's approved image", () => {
    const input = props();
    input.state = {
      ...input.state,
      shots: [
        {
          ...input.state.shots[0],
          dialogue: "พิมพ์ชนก: เห็นไหม",
          imageArtifactUrl: "/media/approved-shot.png",
          imageArtifactHash: "approved-frame-1",
        },
      ],
      checkpoints: [
        {
          ...baseCheckpoint,
          kind: "image_result",
          state: "approved",
          contentHash: "approved-frame-1",
          estimatedCredits: 0,
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    expect(screen.getByText(/ผลตรวจจับจะบันทึกแยกจากงานสร้าง Prompt/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ตรวจจับและจับคู่ผู้พูดด้วย AI" }));

    expect(input.onDetectShotPeople).toHaveBeenCalledWith(1);
  });

  it("locks speaker choices while a fresh detection is running", () => {
    const input = props();
    input.detectingPeopleShotId = 1;
    input.state = {
      ...input.state,
      shots: [
        {
          ...input.state.shots[0],
          dialogue: "พิมพ์ชนก: เห็นไหม",
          imageArtifactUrl: "/media/approved-shot.png",
          imageArtifactHash: "approved-frame-1",
          detectedPeople: [
            {
              id: "person-1",
              appearance: "ผู้หญิงผมยาว",
              confidence: 0.96,
              boundingBox: { x: 0.05, y: 0.1, width: 0.4, height: 0.8 },
            },
          ],
        },
      ],
      checkpoints: [
        {
          ...baseCheckpoint,
          kind: "image_result",
          state: "approved",
          contentHash: "approved-frame-1",
          estimatedCredits: 0,
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    expect(
      screen.getByText(/กำลังตรวจจับคนจากภาพเริ่มต้นที่อนุมัติ/)
    ).toBeTruthy();
    expect(
      screen.getByRole("combobox", { name: "คนในภาพที่ตรงกับ พิมพ์ชนก" })
    ).toBeDisabled();
  });

  it("lets the user inspect one approved shot image and save a manual speaker mapping", () => {
    const input = props();
    input.state = {
      ...input.state,
      shots: [
        {
          ...input.state.shots[0],
          dialogue: "พิมพ์ชนก: เห็นไหม\nธีร์: เห็นแล้ว",
          imageArtifactUrl: "/media/approved-shot.png",
          imageArtifactHash: "approved-frame-1",
          detectedPeople: [
            {
              id: "person-1",
              appearance: "ผู้หญิงผมยาว",
              confidence: 0.96,
              boundingBox: { x: 0.05, y: 0.1, width: 0.4, height: 0.8 },
            },
            {
              id: "person-2",
              appearance: "ผู้ชายใส่สูท",
              confidence: 0.92,
              boundingBox: { x: 0.55, y: 0.1, width: 0.4, height: 0.8 },
            },
          ],
        },
      ],
      checkpoints: [
        {
          ...baseCheckpoint,
          kind: "image_result",
          state: "approved",
          contentHash: "approved-frame-1",
          estimatedCredits: 0,
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    fireEvent.click(screen.getByRole("button", { name: "ตรวจจับและจับคู่ผู้พูดอีกครั้ง" }));
    expect(input.onDetectShotPeople).toHaveBeenCalledWith(1);

    fireEvent.change(screen.getByRole("combobox", { name: "คนในภาพที่ตรงกับ พิมพ์ชนก" }), {
      target: { value: "person-2" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "คนในภาพที่ตรงกับ ธีร์" }), {
      target: { value: "person-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกการจับคู่" }));

    expect(input.onEdit).toHaveBeenCalledWith({
      shotId: 1,
      speakerVisualBindings: { พิมพ์ชนก: "person-2", ธีร์: "person-1" },
    });
  });

  it("requires confirmation before generation and ignores a duplicate confirm click", () => {
    const input = props();
    render(<StagedCheckpointReviewPanel {...input} />);

    fireEvent.click(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 1" })
    );
    expect(input.onGeneratePrompt).not.toHaveBeenCalled();
    expect(screen.getByText(/ยืนยันสร้าง Prompt ภาพช็อตที่ 1/)).toBeTruthy();

    const cancel = screen.getByTestId("staged-generation-confirm-cancel");
    fireEvent.click(cancel);
    expect(input.onGeneratePrompt).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 1" })
    );
    const confirm = screen.getByTestId("staged-generation-confirm-submit");
    expect(confirm.className).toContain("bg-sky-800");
    expect(confirm.className).toContain("text-white");
    expect(confirm.className).toContain("disabled:bg-slate-200");
    expect(confirm.className).toContain("disabled:text-slate-700");
    expect(confirm.className).not.toContain("bg-violet-");
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    expect(input.onGeneratePrompt).toHaveBeenCalledTimes(1);
    expect(input.onGeneratePrompt).toHaveBeenCalledWith({
      shotId: 1,
      stage: "image",
    });
    expect(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 1" })
    ).toBeDisabled();
  });

  it("does not enqueue image generation until the confirmation dialog is accepted", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    fireEvent.click(screen.getByRole("button", { name: "สร้างภาพช็อตที่ 1" }));
    expect(input.onGenerateAndDispatch).not.toHaveBeenCalled();
    expect(screen.getByText(/ยืนยันสร้างภาพช็อตที่ 1/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("staged-generation-confirm-submit"));
    expect(input.onGenerateAndDispatch).toHaveBeenCalledWith(
      expect.objectContaining({ shotId: 1, stage: "image", replaceExisting: true })
    );
  });

  it("hides the per-shot image-prompt approve action (auto-approved server-side now) but keeps reject and prompt editing available", () => {
    const input = props();
    const { container } = render(<StagedCheckpointReviewPanel {...input} />);
    expect(
      screen.getByText(
        "ตรวจเนื้อเรื่อง → ตรวจ Prompt ภาพ → Storyboard Review / ผลภาพ → ยืนยัน Prompt วิดีโอ → ตรวจผลวิดีโอ → ตรวจเสียง → ตรวจและยืนยันการประกอบ"
      )
    ).toBeTruthy();
    expect(screen.getByText("Checkpoint progress")).toBeTruthy();
    expect(screen.getByText("ถัดไป: Prompt ภาพ")).toBeTruthy();
    const bulkActions = screen.getByRole("region", {
      name: "สร้างงานทุกช็อต",
    });
    const shotList = container.querySelector("#staged-auto-review-shot-list");
    expect(shotList).not.toBeNull();
    expect(
      bulkActions.compareDocumentPosition(shotList!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // image_prompt checkpoints now auto-approve at construction — neither
    // render site (the media placeholder or the "1 · Prompt ภาพ" action bar)
    // exposes an approve trigger for them anymore.
    expect(
      screen.queryByRole("button", { name: "ยืนยันสร้างภาพช็อตที่ 1" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "🎨 สั่งสร้างภาพช็อตที่ 1 ทันที" })
    ).toBeNull();
    expect(input.onApprove).not.toHaveBeenCalled();

    const reject = screen.getByRole("button", {
      name: "ขอแก้ Prompt ภาพช็อตที่ 1",
    });
    fireEvent.click(reject);
    expect(input.onReject).toHaveBeenCalledWith(baseCheckpoint);

    fireEvent.change(screen.getByLabelText("Prompt ภาพช็อตที่ 1"), {
      target: { value: "Prompt ภาพฉบับแก้ไข" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "บันทึก Prompt ภาพช็อตที่ 1" })
    );
    expect(input.onEdit).toHaveBeenCalledWith({
      shotId: 1,
      imagePrompt: "Prompt ภาพฉบับแก้ไข",
    });
  });

  it("lets the user approve or regenerate an awaiting image result and keeps the artifact preview", () => {
    const input = props();
    input.state = {
      ...input.state,
      shots: [
        {
          ...input.state.shots[0],
          imageArtifactUrl: "/media/staged-image.png",
          imageArtifactHash: "image-hash",
        },
      ],
      checkpoints: [
        { ...baseCheckpoint, state: "approved", consumed: true },
        {
          ...baseCheckpoint,
          checkpointId: "image-result:run-1:shot-1:r1",
          kind: "image_result",
          state: "awaiting",
          contentHash: "image-hash",
          estimatedCredits: 0,
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);
    fireEvent.click(screen.getByRole("button", { name: "ตรวจแล้ว ใช้ภาพนี้" }));
    expect(input.onApprove).toHaveBeenCalledWith(
      expect.objectContaining({
        checkpoint: expect.objectContaining({ kind: "image_result", shotId: 1 }),
      })
    );
    clickAndConfirmGeneration(
      screen.getByRole("button", { name: "🔄 สร้างใหม่" })
    );
    expect(input.onGenerateAndDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: "image",
        shotId: 1,
        replaceExisting: true,
      })
    );
    expect(screen.getByAltText("ผลภาพช็อตที่ 1")).toHaveAttribute(
      "src",
      "/media/staged-image.png"
    );
  });

  it("keeps the story approve action but hides approve for every other run-level checkpoint kind, leaving reject/edit/retry available", () => {
    const input = props();
    input.state = {
      ...input.state,
      storyPlan: { title: "รีวิวแก้วน้ำ", storySummary: "เรื่องย่อเดิม" },
      audioPlan: {
        text: "บทพูดเดิม",
        language: "th",
        model: "elevenlabs-tts",
        estimatedCredits: 2,
      },
      finalAssembly: {
        shotCount: 1,
        hasAudio: true,
        includeAudio: true,
        shots: [{ shotId: 1 }],
      },
      checkpoints: [
        {
          ...baseCheckpoint,
          kind: "story_plan",
          shotId: null,
          checkpointId: "story:run-1",
          state: "awaiting",
          estimatedCredits: 0,
        },
        {
          ...baseCheckpoint,
          kind: "image_prompt",
          checkpointId: "image:run-1",
          state: "awaiting",
        },
        {
          ...baseCheckpoint,
          kind: "image_result",
          checkpointId: "image-result:run-1",
          state: "awaiting",
          contentHash: "image-hash",
          estimatedCredits: 0,
        },
        {
          ...baseCheckpoint,
          kind: "video_prompt",
          checkpointId: "video:run-1",
          state: "awaiting",
          estimatedCredits: 4,
        },
        {
          ...baseCheckpoint,
          kind: "audio_plan",
          shotId: null,
          checkpointId: "audio:run-1",
          state: "awaiting",
          estimatedCredits: 2,
        },
        {
          ...baseCheckpoint,
          kind: "final_assembly",
          shotId: null,
          checkpointId: "final:run-1",
          state: "awaiting",
          estimatedCredits: 10,
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);
    expect(
      screen.getByRole("button", { name: /ยืนยันเนื้อเรื่อง/ })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "ขอแก้เนื้อเรื่อง" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /ร่างเนื้อเรื่องใหม่/ })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "ขอแก้ Prompt ภาพช็อตที่ 1" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "ปฏิเสธผลภาพช็อตที่ 1" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "ขอแก้ Prompt วิดีโอช็อตที่ 1" })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "ขอแก้แผนเสียง" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "ขอแก้การประกอบ" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "สร้าง preview การประกอบใหม่" })
    ).toBeTruthy();
    // Every non-story kind above is "awaiting" in this fixture too, but none
    // of them expose an approve trigger anymore — only story_plan keeps its
    // manual gate.
    expect(
      screen.queryByRole("button", { name: "ยืนยันสร้างภาพช็อตที่ 1" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "ยอมรับผลภาพช็อตที่ 1" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "ยืนยันและสร้างวิดีโอช็อตที่ 1" })
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "ยืนยันเสียง" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "ยืนยันการประกอบ" })
    ).toBeNull();
  });

  it("keeps story and dialogue repair available after the story checkpoint was approved", () => {
    const input = props();
    input.state = {
      ...input.state,
      runStatus: "running",
      planReview: { status: "approved", redraftCount: 0 },
      checkpoints: [
        {
          ...baseCheckpoint,
          kind: "story_plan",
          shotId: null,
          checkpointId: "story:run-1:r1",
          state: "approved",
          estimatedCredits: 0,
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    fireEvent.change(screen.getByLabelText("เรื่องราวช็อต"), {
      target: { value: "แก้ฉากเปิดเรื่องเฉพาะช็อตนี้" },
    });
    fireEvent.change(screen.getByLabelText("บทพูด"), {
      target: { value: "บทพูดใหม่เฉพาะช็อตนี้" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "บันทึกเรื่องและบทพูดช็อตที่ 1" })
    );

    expect(input.onEdit).toHaveBeenCalledWith({
      shotId: 1,
      storySummary: "แก้ฉากเปิดเรื่องเฉพาะช็อตนี้",
      dialogue: "บทพูดใหม่เฉพาะช็อตนี้",
    });
  });

  it("shows that image prompts are queued after the story is approved", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
      shots: [{ ...input.state.shots[0], imagePrompt: "" }],
      workerOperations: [
        {
          jobId: "worker-1",
          operation: "advance_run",
          status: "queued",
          progress: 0,
        },
      ],
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    const status = screen.getByTestId("story-image-prompt-status");
    expect(status.textContent).toContain("ส่งงานสร้าง Prompt ภาพ 1 ช็อตเข้าคิว Worker แล้ว");
    expect(status.textContent).toContain("กำลังรอเริ่มทำงาน");
    expect(status.textContent).toContain(
      "สถานะอัปเดตอัตโนมัติทุก 4 วินาที ไม่ต้อง refresh"
    );
  });

  it("keeps other shots queueable while a shot prompt worker is active", () => {
    const input = props();
    const firstShot = input.state.shots[0];
    input.state = {
      ...input.state,
      shots: [
        firstShot,
        {
          ...firstShot,
          shotId: 2,
          title: "ช็อตถัดไป",
          imagePrompt: "",
          imageArtifactUrl: "https://example.test/shot-2.png",
          imageArtifactHash: "image-hash-2",
        },
      ],
      checkpoints: [
        ...input.state.checkpoints,
        {
          ...baseCheckpoint,
          checkpointId: "image-result:run-1:shot-2:r1",
          kind: "image_result",
          shotId: 2,
          state: "approved",
          contentHash: "image-hash-2",
          estimatedCredits: 0,
        },
      ],
      workerOperations: [
        {
          jobId: "worker-shot-1",
          operation: "staged_prompt_generation",
          status: "queued",
          shotId: 1,
          targetStage: "image",
          progress: 0,
        },
      ],
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    expect(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 1" }).disabled
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 2" }).disabled
    ).toBe(false);
    expect(
      screen.getByRole("button", { name: "สร้าง Prompt วิดีโอช็อตที่ 2" }).disabled
    ).toBe(false);
    expect(screen.getByText(/Prompt ภาพ รอคิว Worker/)).toBeTruthy();

    clickAndConfirmGeneration(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 2" })
    );
    expect(input.onGeneratePrompt).toHaveBeenCalledWith({
      shotId: 2,
      stage: "image",
    });
  });

  it("shows video-prompt work as prompt-only even beside an older render task", () => {
    const input = props();
    input.state = {
      ...input.state,
      shots: [
        {
          ...input.state.shots[0],
          videoTaskStatus: "processing",
        },
      ],
      workerOperations: [
        {
          jobId: "image-prompt-job",
          operation: "staged_prompt_generation",
          status: "running",
          shotId: 1,
          targetStage: "image",
          progress: 42,
        },
        {
          jobId: "video-prompt-job",
          operation: "staged_prompt_generation",
          status: "running",
          shotId: 1,
          targetStage: "video",
          progress: 18,
        },
      ],
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    expect(
      screen.getByText("กำลังสร้าง Prompt วิดีโอ (ยังไม่ render)")
    ).toBeTruthy();
    expect(
      screen.getByText(/กำลังสร้าง Prompt วิดีโอใน Worker — งานนี้ยังไม่ส่ง render/)
    ).toBeTruthy();
    expect(
      screen.getByText(/มีงาน render วิดีโอเดิมที่ส่งไว้ก่อนหน้านี้กำลังทำงานอยู่/)
    ).toBeTruthy();
    expect(
      screen.queryByText("🎬 กำลังเรนเดอร์วิดีโอด้วย AI...")
    ).toBeNull();
  });

  it("keeps a shot's approved image prompt dispatchable while the run-level advance worker is queued", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
      checkpoints: [{ ...baseCheckpoint, state: "approved" }],
      workerOperations: [
        {
          jobId: "advance-run-1",
          operation: "advance_run",
          status: "queued",
          progress: 0,
        },
      ],
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    const dispatch = screen.getByRole("button", {
      name: "สร้างภาพช็อตที่ 1",
    });
    expect(dispatch).not.toBeDisabled();
    clickAndConfirmGeneration(dispatch);
    expect(input.onGenerateAndDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        shotId: 1,
        stage: "image",
        replaceExisting: true,
      })
    );
  });

  it("shows image prompt generation progress while its worker is running", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
      shots: [{ ...input.state.shots[0], imagePrompt: "" }],
      workerOperations: [
        {
          jobId: "worker-1",
          operation: "advance_run",
          status: "running",
          progress: 42,
        },
      ],
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    const status = screen.getByTestId("story-image-prompt-status");
    expect(status.textContent).toContain("Worker กำลังสร้าง Prompt ภาพ (0/1 ช็อตเสร็จ)");
    expect(status.textContent).toContain("42%");
  });

  it("shows completion when every shot has an image prompt", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    expect(screen.getByTestId("story-image-prompt-status").textContent).toContain(
      "สร้าง Prompt ภาพครบ 1/1 ช็อต"
    );
  });

  it("shows the queued image Worker Job on its shot while leaving sibling shots available", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
      shots: [
        input.state.shots[0],
        { ...input.state.shots[0], shotId: 2, title: "ช็อตสอง" },
      ],
      workerOperations: [
        {
          jobId: "image-job-1",
          operation: "staged_bulk_generation",
          status: "queued",
          targetShotIds: [1],
          targetStage: "image",
          targetPromptOnly: false,
        },
      ],
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    expect(
      screen.getByText("ส่งงานสร้างภาพแล้ว — รอคิว Worker")
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "สร้างภาพช็อตที่ 2" })
    ).not.toBeDisabled();
  });

  it("requires an approved image before exposing video prompt generation", () => {
    const input = props();
    input.state = {
      ...input.state,
      shots: [1, 2, 3].map(shotId => ({
        ...input.state.shots[0],
        shotId,
        imagePrompt: null,
        videoPrompt: null,
      })),
      checkpoints: [],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    for (const shotId of [1, 2, 3]) {
      expect(
        screen.getAllByRole("button", {
          name: `สร้าง Prompt ภาพช็อตที่ ${shotId}`,
        })
      ).toHaveLength(1);
      expect(
        screen.getByRole("button", { name: `สร้าง Prompt ภาพช็อตที่ ${shotId}` })
      ).not.toBeDisabled();
      const videoPromptButton = screen.getByRole("button", {
        name: `สร้าง Prompt วิดีโอช็อตที่ ${shotId}`,
      });
      expect(videoPromptButton).toBeDisabled();
      expect(videoPromptButton).toHaveAttribute(
        "title",
        "ต้องสร้างภาพของช็อตนี้ก่อน เพื่อให้ระบบใช้เป็นภาพอ้างอิง"
      );
      expect(
        screen.getByRole("button", { name: `สร้างภาพช็อตที่ ${shotId}` })
      ).toBeDisabled();
      expect(
        screen.getByRole("button", { name: `สร้างวิดีโอช็อตที่ ${shotId}` })
      ).toBeDisabled();
    }
    expect(
      screen.getAllByText(
        /ขั้นตอนถัดไป: สร้างภาพก่อน แล้วสร้าง Prompt วิดีโอได้/
      )
    ).toHaveLength(3);

    clickAndConfirmGeneration(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 1" })
    );
    expect(input.onGeneratePrompt).toHaveBeenNthCalledWith(1, {
      shotId: 1,
      stage: "image",
    });
    expect(input.onGeneratePrompt).toHaveBeenCalledTimes(1);
  });

  it("lets users queue prompt repair while that shot's image or video is rendering", () => {
    const input = props();
    input.state = {
      ...input.state,
      shots: [
        {
          ...input.state.shots[0],
          imageArtifactUrl: "https://example.test/accepted-image.png",
          imageArtifactHash: "accepted-image-hash",
          imageTaskStatus: "processing",
          videoTaskStatus: "processing",
        },
      ],
      checkpoints: [
        ...input.state.checkpoints,
        {
          ...baseCheckpoint,
          checkpointId: "image-result:run-1:shot-1:r1",
          kind: "image_result",
          state: "approved",
          contentHash: "accepted-image-hash",
          estimatedCredits: 0,
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    const imagePromptButton = screen.getByRole("button", {
      name: "สร้าง Prompt ภาพช็อตที่ 1",
    });
    const videoPromptButton = screen.getByRole("button", {
      name: "สร้าง Prompt วิดีโอช็อตที่ 1",
    });
    expect(imagePromptButton).not.toBeDisabled();
    expect(videoPromptButton).not.toBeDisabled();
    expect(
      screen.getByRole("button", { name: "สร้างภาพช็อตที่ 1" })
    ).toBeDisabled();

    fireEvent.click(videoPromptButton);
    expect(
      screen.getByTestId("staged-generation-confirmation-dialog").textContent
    ).toContain("ไม่ผูกผลนั้นกับ Prompt ใหม่");
    fireEvent.click(screen.getByTestId("staged-generation-confirm-submit"));
    expect(input.onGeneratePrompt).toHaveBeenCalledWith({
      shotId: 1,
      stage: "video",
    });
  });

  it("allows editing the rejected image prompt for its shot and dispatch-only generation (onRetry, current prompt) for it", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
      checkpoints: [
        {
          ...baseCheckpoint,
          state: "rejected",
          rejectionReasonCode: "user_requested_correction",
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    fireEvent.change(screen.getByLabelText("Prompt ภาพช็อตที่ 1"), {
      target: { value: "Prompt ภาพฉบับแก้ไขเฉพาะช็อตที่ 1" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "บันทึก Prompt ภาพช็อตที่ 1" })
    );
    // Image dispatch reuses the saved prompt and enters the durable worker
    // queue for this shot.
    clickAndConfirmGeneration(
      screen.getByRole("button", { name: "สร้างภาพช็อตที่ 1" })
    );

    expect(input.onEdit).toHaveBeenCalledWith({
      shotId: 1,
      imagePrompt: "Prompt ภาพฉบับแก้ไขเฉพาะช็อตที่ 1",
    });
    expect(input.onGenerateAndDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        shotId: 1,
        stage: "image",
        replaceExisting: true,
      })
    );
    expect(input.onGeneratePrompt).not.toHaveBeenCalled();
    expect(input.onRetry).not.toHaveBeenCalled();
  });

  it("shows exactly one generate-image button for a stuck submission and queues a Worker Job", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
      // Approved (and consumed) but no artifact ever arrived: the "task
      // stuck" recovery path, not a content dispute — same prompt, just
      // needs resubmitting.
      checkpoints: [{ ...baseCheckpoint, state: "approved", consumed: true }],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    // Old behavior duplicated this button — one inside the image
    // placeholder ("🔄 รีเซ็ตและสร้างภาพช็อตที่ 1 ใหม่") and one in the action
    // bar below it. There must be exactly ONE, in the action bar, with the
    // "รีเซ็ทและ...ใหม่" wording dropped.
    expect(
      screen.queryByRole("button", {
        name: "🔄 รีเซ็ตและสร้างภาพช็อตที่ 1 ใหม่",
      })
    ).toBeNull();
    const generateButtons = screen.getAllByRole("button", {
      name: "สร้างภาพช็อตที่ 1",
    });
    expect(generateButtons).toHaveLength(1);
    // The placeholder still tells the user where to click, just without its
    // own button.
    expect(
      screen.getByText(/Prompt พร้อมแล้ว กดปุ่มสร้างภาพด้านล่าง/)
    ).toBeTruthy();

    clickAndConfirmGeneration(generateButtons[0]);

    expect(input.onGenerateAndDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        shotId: 1,
        stage: "image",
        replaceExisting: true,
      })
    );
    expect(input.onRetry).not.toHaveBeenCalled();
  });

  it("dispatches a saved image prompt while a newer story revision awaits confirmation", () => {
    const input = props();
    input.state = {
      ...input.state,
      // A stale summary must not override the current awaiting checkpoint.
      planReview: { status: "approved", redraftCount: 0 },
      checkpoints: [
        {
          ...baseCheckpoint,
          kind: "story_plan",
          shotId: null,
          checkpointId: "story:run-1:r2",
          state: "awaiting",
          revision: 2,
          estimatedCredits: 0,
        },
        {
          ...baseCheckpoint,
          kind: "story_plan",
          shotId: null,
          checkpointId: "story:run-1:r1",
          state: "approved",
          revision: 1,
          estimatedCredits: 0,
        },
        { ...baseCheckpoint, state: "approved", consumed: true },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    const imageButton = screen.getByRole("button", {
      name: "สร้างภาพช็อตที่ 1",
    });
    expect(imageButton).not.toBeDisabled();
    expect(screen.getByText("Prompt พร้อมแล้ว กดปุ่มสร้างภาพด้านล่างเพื่อส่งงานเข้า Worker และรอผลที่นี่")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 1" })
    ).not.toBeDisabled();

    fireEvent.click(imageButton);
    expect(input.onGenerateAndDispatch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("staged-generation-confirm-submit"));
    expect(input.onGenerateAndDispatch).toHaveBeenCalledWith(
      expect.objectContaining({ shotId: 1, stage: "image", replaceExisting: true })
    );
  });

  it("dispatches a saved video prompt without requiring story confirmation", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "awaiting", redraftCount: 0 },
      shots: [
        {
          ...input.state.shots[0],
          imageArtifactHash: "accepted-image-hash",
          imageArtifactUrl: "https://example.test/accepted-image.png",
          videoPrompt: "Saved video prompt",
        },
      ],
      checkpoints: [
        {
          ...baseCheckpoint,
          kind: "story_plan",
          shotId: null,
          checkpointId: "story:run-1:r2",
          state: "awaiting",
          revision: 2,
          estimatedCredits: 0,
        },
        {
          ...baseCheckpoint,
          kind: "image_result",
          checkpointId: "image-result:run-1:shot-1:r1",
          state: "approved",
          contentHash: "accepted-image-hash",
          estimatedCredits: 0,
        },
        {
          ...baseCheckpoint,
          kind: "video_prompt",
          checkpointId: "video-prompt:run-1:shot-1:r1",
          state: "approved",
          estimatedCredits: 4,
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    const videoButton = screen.getByRole("button", {
      name: "สร้างวิดีโอช็อตที่ 1",
    });
    expect(videoButton).not.toBeDisabled();
    clickAndConfirmGeneration(videoButton);
    expect(input.onGenerateAndDispatch).toHaveBeenCalledWith(
      expect.objectContaining({ shotId: 1, stage: "video", replaceExisting: true })
    );
  });

  it("explains that existing image prompts remain when a newer story revision awaits confirmation", () => {
    const input = props();
    input.state = {
      ...input.state,
      planRevision: 2,
      planReview: { status: "approved", redraftCount: 0 },
      checkpoints: [
        {
          ...baseCheckpoint,
          kind: "story_plan",
          shotId: null,
          checkpointId: "story:run-1:r2",
          state: "awaiting",
          revision: 2,
          estimatedCredits: 0,
        },
        { ...baseCheckpoint, state: "approved", consumed: true },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    expect(screen.getByText("✨ เนื้อเรื่องฉบับที่ 2 รอยืนยัน")).toBeTruthy();
    expect(
      screen.getByText(/ส่งสร้างภาพจาก Prompt ที่บันทึกไว้ได้เลย ไม่ต้องยืนยันซ้ำ/)
    ).toBeTruthy();
    const confirm = screen.getByRole("button", {
      name: "✅ ยืนยันเนื้อเรื่องฉบับล่าสุด",
    });
    fireEvent.click(confirm);
    expect(input.onApprove).toHaveBeenCalledWith(
      expect.objectContaining({
        checkpoint: expect.objectContaining({
          checkpointId: "story:run-1:r2",
          revision: 2,
          state: "awaiting",
        }),
      })
    );
  });

  it("dispatches the video generation (onRetry, current prompt) when the video prompt was rejected", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
      shots: [
        {
          ...input.state.shots[0],
          imagePrompt: "ภาพที่ผ่านแล้ว",
          imageArtifactHash: "accepted-image-hash",
          imageArtifactUrl: "https://example.test/accepted-image.png",
          videoPrompt: "วิดีโอที่ต้องแก้",
        },
      ],
      checkpoints: [
        {
          ...baseCheckpoint,
          kind: "video_prompt",
          checkpointId: "video-prompt:run-1:shot-1:r1",
          state: "rejected",
          estimatedCredits: 4,
        },
        {
          ...baseCheckpoint,
          kind: "image_result",
          checkpointId: "image-result:run-1:shot-1:r1",
          state: "approved",
          contentHash: "accepted-image-hash",
          estimatedCredits: 0,
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    // The old separate "สร้าง Prompt วิดีโอ...ใหม่" (prompt-only) button is
    // gone from THIS spot (a plain "สร้าง Prompt วิดีโอ..." step-1 button now
    // lives here instead) — "สร้างวิดีโอช็อตที่ N" is dispatch-only.
    clickAndConfirmGeneration(
      screen.getByRole("button", { name: "สร้างวิดีโอช็อตที่ 1" })
    );
    expect(input.onGenerateAndDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        shotId: 1,
        stage: "video",
        replaceExisting: true,
      })
    );
    expect(input.onGeneratePrompt).not.toHaveBeenCalled();
    expect(input.onRetry).not.toHaveBeenCalled();
  });

  it("keeps video generation visible but disabled until the shot image is approved", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
      shots: [
        {
          ...input.state.shots[0],
          imagePrompt: "ภาพที่ยังไม่อนุมัติ",
          imageArtifactHash: null,
          videoPrompt: "วิดีโอพร้อมส่ง",
        },
      ],
      checkpoints: [
        {
          ...baseCheckpoint,
          kind: "video_prompt",
          checkpointId: "video-prompt:run-1:shot-1:r1",
          state: "approved",
          estimatedCredits: 4,
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    const videoButton = screen.getByRole("button", {
      name: "สร้างวิดีโอช็อตที่ 1",
    });
    expect(videoButton).toBeDisabled();
    expect(videoButton).toHaveAttribute(
      "title",
      "ต้องสร้างภาพของช็อตนี้ให้เสร็จก่อน"
    );
    expect(input.onRetry).not.toHaveBeenCalled();
  });

  /**
   * 2026-07-30 dead-button incident: the generate-image button used to be
   * `disabled` whenever the client thought the shot had no prompt. Any
   * client/server mismatch then turned it into a silently dead button — the
   * user saw a prompt on screen, clicked, and nothing happened with no
   * error. The button must now ALWAYS be clickable; the hint stays as
   * guidance and the server is the authority (it rejects a promptless
   * dispatch with `staged_image_prompt_missing`, which the Surface maps to
   * a plain-Thai message).
   */
  it("keeps image generation visible but disabled until its prompt exists", () => {
    const input = props();
    input.state = {
      ...input.state,
      shots: [{ ...input.state.shots[0], imagePrompt: null }],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    const dispatchButton = screen.getByRole("button", {
      name: "สร้างภาพช็อตที่ 1",
    });
    expect(dispatchButton).toBeDisabled();
    expect(dispatchButton).toHaveAttribute("title", "สร้าง Prompt ภาพก่อน");
    expect(screen.queryByText("สร้าง Prompt ภาพก่อน")).toBeNull();

    fireEvent.click(dispatchButton);
    expect(input.onRetry).not.toHaveBeenCalled();

    // The other two steps stay fully available regardless.
    expect(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 1" })
    ).not.toBeDisabled();
    expect(
      screen.getByRole("button", {
        name: "ปรับปรุง Prompt ภาพช็อตที่ 1 ด้วยคำสั่ง",
      })
    ).not.toBeDisabled();
  });

  /**
   * The root cause of the same incident: `props.pending` was a SINGLE
   * panel-wide flag, so one slow mutation disabled every button on all 9
   * shots — and the Surface's `onSuccess` awaits a refetch, so the flag
   * stayed raised even after the new prompt had rendered. Only the exact
   * running button may be disabled now.
   */
  it("with a mutation in flight, disables ONLY the button that is running — every other shot's buttons stay clickable", () => {
    const input = props();
    input.state = {
      ...input.state,
      planReview: { status: "approved", redraftCount: 0 },
    };
    input.pending = true;
    input.pendingAction = "generate-prompt-image-1";
    render(<StagedCheckpointReviewPanel {...input} />);

    // The running button reports itself and is the only one blocked.
    const running = screen.getByRole("button", {
      name: "สร้าง Prompt ภาพช็อตที่ 1",
    });
    expect(running).toBeDisabled();
    expect(running.textContent).toContain("กำลังดำเนินการ");

    // Wait for the replacement prompt before dispatching an image.
    expect(
      screen.getByRole("button", { name: "สร้างภาพช็อตที่ 1" })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", {
        name: "ปรับปรุง Prompt ภาพช็อตที่ 1 ด้วยคำสั่ง",
      })
    ).not.toBeDisabled();
  });

  it("keeps image dispatch locked after requesting a new image prompt until the new checkpoint is visible", () => {
    const input = props();
    const { rerender } = render(<StagedCheckpointReviewPanel {...input} />);

    clickAndConfirmGeneration(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 1" })
    );
    expect(input.onGeneratePrompt).toHaveBeenCalledWith(
      expect.objectContaining({ shotId: 1, stage: "image" })
    );
    expect(
      screen.getByRole("button", { name: "สร้างภาพช็อตที่ 1" })
    ).toBeDisabled();

    input.state = {
      ...input.state,
      shots: [{ ...input.state.shots[0], imagePrompt: "Prompt ภาพฉบับใหม่" }],
      checkpoints: [
        {
          ...baseCheckpoint,
          revision: baseCheckpoint.revision + 1,
          contentHash: "new-image-prompt-hash",
          state: "approved",
        },
      ],
    };
    rerender(<StagedCheckpointReviewPanel {...input} />);
    expect(
      screen.getByRole("button", { name: "สร้างภาพช็อตที่ 1" })
    ).not.toBeDisabled();
  });

  it("releases the image dispatch lock when the requested image-prompt worker job fails", () => {
    const input = props();
    const { rerender } = render(<StagedCheckpointReviewPanel {...input} />);

    clickAndConfirmGeneration(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 1" })
    );
    expect(
      screen.getByRole("button", { name: "สร้างภาพช็อตที่ 1" })
    ).toBeDisabled();

    input.state = {
      ...input.state,
      workerOperations: [
        {
          jobId: "failed-image-prompt-job",
          operation: "staged_prompt_generation",
          status: "failed",
          shotId: 1,
          targetStage: "image",
        },
      ],
    };
    rerender(<StagedCheckpointReviewPanel {...input} />);

    expect(
      screen.getByRole("button", { name: "สร้างภาพช็อตที่ 1" })
    ).not.toBeDisabled();
  });

  it("does not release a new image-prompt lock because of an older failed job", () => {
    const input = props();
    const previousFailure = {
      jobId: "previously-failed-image-prompt-job",
      operation: "staged_prompt_generation",
      status: "failed",
      shotId: 1,
      targetStage: "image" as const,
    };
    input.state = { ...input.state, workerOperations: [previousFailure] };
    const { rerender } = render(<StagedCheckpointReviewPanel {...input} />);

    clickAndConfirmGeneration(
      screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 1" })
    );
    input.state = {
      ...input.state,
      workerOperations: [{ ...previousFailure }],
    };
    rerender(<StagedCheckpointReviewPanel {...input} />);

    expect(
      screen.getByRole("button", { name: "สร้างภาพช็อตที่ 1" })
    ).toBeDisabled();
  });

  it("no longer exposes a video-result approve action (auto-approved server-side now) but keeps reject and shot-local video repair", () => {
    const input = props();
    input.state = {
      ...input.state,
      shots: [
        {
          ...input.state.shots[0],
          imageArtifactUrl: "/media/staged-image.png",
          imageArtifactHash: "image-hash",
          videoPrompt: "ขยับกล้องช้า ๆ",
          videoArtifactUrl: "/media/staged-video.mp4",
          videoArtifactHash: "video-hash",
        },
      ],
      checkpoints: [
        { ...baseCheckpoint, state: "approved", consumed: true },
        {
          ...baseCheckpoint,
          checkpointId: "image-result:run-1:shot-1:r1",
          kind: "image_result",
          state: "approved",
          contentHash: "image-hash",
          estimatedCredits: 0,
          consumed: true,
        },
        {
          ...baseCheckpoint,
          checkpointId: "video-prompt:run-1:shot-1:r1",
          kind: "video_prompt",
          state: "approved",
          contentHash: "video-prompt-hash",
          consumed: true,
          estimatedCredits: 4,
        },
        {
          ...baseCheckpoint,
          checkpointId: "video-result:run-1:shot-1:r1",
          kind: "video_result",
          state: "awaiting",
          contentHash: "video-hash",
          estimatedCredits: 0,
        },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);
    expect(
      screen.queryByRole("button", { name: "ยอมรับผลวิดีโอช็อตที่ 1" })
    ).toBeNull();
    expect(screen.getByLabelText("ผลวิดีโอช็อตที่ 1")).toHaveAttribute(
      "src",
      "/media/staged-video.mp4"
    );
    fireEvent.click(
      screen.getByRole("button", { name: "ปฏิเสธผลวิดีโอช็อตที่ 1" })
    );
    expect(input.onReject).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "video_result", shotId: 1 })
    );
  });

  it("renders the complete shot board with separate prompt editors and media slots", () => {
    const input = props();
    input.state = {
      ...input.state,
      shots: Array.from({ length: 9 }, (_, index) => ({
        shotId: index + 1,
        title: `ช็อต ${index + 1}`,
        state: "image_prompt_awaiting",
        storySummary: `เรื่องย่อช็อต ${index + 1}`,
        dialogue: `บทพูดช็อต ${index + 1}`,
        imagePrompt: `image prompt ${index + 1}`,
        videoPrompt: `video prompt ${index + 1}`,
        imageArtifactUrl: index === 0 ? "/media/shot-1.png" : null,
        videoArtifactUrl: index === 0 ? "/media/shot-1.mp4" : null,
      })),
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    expect(screen.getAllByText(/Shot 0[1-9]/)).toHaveLength(9);
    expect(
      screen.getAllByRole("textbox", { name: /Prompt ภาพช็อตที่/ })
    ).toHaveLength(9);
    expect(
      screen.getAllByRole("textbox", { name: /Prompt วิดีโอช็อตที่/ })
    ).toHaveLength(9);
    expect(screen.getByAltText("ผลภาพช็อตที่ 1")).toHaveAttribute(
      "src",
      "/media/shot-1.png"
    );
    expect(screen.getByLabelText("ผลวิดีโอช็อตที่ 1")).toHaveAttribute(
      "src",
      "/media/shot-1.mp4"
    );
    expect(
      screen.getAllByText("ภาพของช็อตนี้จะแสดงที่นี่หลังจากกดยืนยันสร้างภาพ")
    ).toHaveLength(8);
  });

  it("renders Character and Product reference image cards with drag and drop zones and selection checkboxes", () => {
    const input = props();
    input.state = {
      ...input.state,
      referenceManifest: [
        { index: 1, role: "character", url: "https://example.com/char.png", label: "พรีเซนเตอร์", active: true },
        { index: 2, role: "primary_product", url: "https://example.com/prod1.png", label: "สินค้าหลัก", active: true },
        { index: 3, role: "product_angle", url: "https://example.com/prod2.png", label: "มุมข้าง", active: false },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    expect(screen.getByText(/ภาพตัวละครอ้างอิง/)).toBeTruthy();
    expect(screen.getByText(/ภาพสินค้าอ้างอิง/)).toBeTruthy();
    expect(screen.getByText("ลากภาพตัวละครมาวางที่นี่ หรือคลิกเพื่อเพิ่ม")).toBeTruthy();
    expect(screen.getByText(/แก้ไข\/เพิ่มภาพสินค้า — ลากภาพมาวางหรือคลิกเพื่อเลือกไฟล์/)).toBeTruthy();
    // Character label now renders as an editable name input (falls back to
    // the legacy `label` value) rather than plain text — see the two-
    // character-conversation feature's per-card name field.
    expect(screen.getByDisplayValue("พรีเซนเตอร์")).toBeTruthy();
    expect(screen.getByText("สินค้าหลัก")).toBeTruthy();
    expect(screen.getByText("มุมข้าง")).toBeTruthy();
  });

  it("resolves a bold series name for every selected drama character, including older references", () => {
    stagedCharacterSeriesMocks.enabled = true;
    stagedCharacterSeriesMocks.series = [
      {
        id: "101",
        title: "สวนดอกไม้หลังฝน",
        facebookPageLinked: true,
        facebookPageName: "เพจสวนดอกไม้",
        referenceCharacterIds: ["501"],
      },
      {
        id: "202",
        title: "คืนแสงเหนือ",
        facebookPageLinked: false,
        facebookPageName: null,
        referenceCharacterIds: ["502"],
      },
    ];
    stagedCharacterSeriesMocks.listQuery.mockClear();

    const input = props();
    input.state = {
      ...input.state,
      referenceManifest: [
        {
          index: 1,
          role: "character",
          url: "https://example.com/character-1.png",
          label: "นลิน",
          characterName: "นลิน",
          vdCharacterId: "501",
          vdSeriesId: "101",
          active: true,
        },
        {
          index: 2,
          role: "character",
          url: "https://example.com/character-2.png",
          label: "ธารา",
          characterName: "ธารา",
          vdCharacterId: "502",
          active: true,
        },
      ],
    };

    render(<StagedCheckpointReviewPanel {...input} />);

    expect(screen.getByText("สวนดอกไม้หลังฝน")).toBeTruthy();
    expect(screen.getByText("คืนแสงเหนือ")).toBeTruthy();
    expect(screen.getByText("Facebook Page: เพจสวนดอกไม้")).toBeTruthy();
    expect(stagedCharacterSeriesMocks.listQuery).toHaveBeenCalledWith(
      { seriesIds: ["101"], characterIds: ["501", "502"] },
      { enabled: true, staleTime: 60_000 }
    );

    stagedCharacterSeriesMocks.enabled = false;
    stagedCharacterSeriesMocks.series = [];
  });

  it("keeps both edits when two reference checkboxes are toggled before the server round-trip reflects the first one", () => {
    const input = props();
    input.onUpdateReferenceManifest = vi.fn();
    input.state = {
      ...input.state,
      referenceManifest: [
        { index: 1, role: "primary_product", url: "https://example.com/prod1.png", label: "สินค้าหลัก", active: true },
        { index: 2, role: "product_angle", url: "https://example.com/prod2.png", label: "มุมข้าง", active: false },
      ],
    };
    render(<StagedCheckpointReviewPanel {...input} />);

    // Real usage never re-renders with fresh props between two quick clicks
    // — the mutation + refetch round-trip takes longer than a click. Firing
    // both without updating input.state in between reproduces that.
    fireEvent.click(screen.getByRole("checkbox", { name: "สินค้าหลัก" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "มุมข้าง" }));

    expect(input.onUpdateReferenceManifest).toHaveBeenCalledTimes(2);
    const lastCall =
      input.onUpdateReferenceManifest.mock.calls[
        input.onUpdateReferenceManifest.mock.calls.length - 1
      ][0];
    expect(lastCall.find((item: any) => item.label === "สินค้าหลัก").active).toBe(
      false
    );
    expect(lastCall.find((item: any) => item.label === "มุมข้าง").active).toBe(
      true
    );
  });

  it("shows the reference manifest once the query resolves, even though state is still undefined on first mount", () => {
    const input = props();
    // Mirrors real usage: the Surface passes `state={stateQuery.data}` and
    // `loading={stateQuery.isLoading}` — state is undefined until the query
    // resolves, never a pre-populated object.
    input.state = undefined as any;
    (input as any).loading = true;
    const { rerender } = render(<StagedCheckpointReviewPanel {...input} />);

    expect(screen.getByRole("status")).toHaveTextContent("กำลังโหลด");

    const loaded = {
      ...stateFixture(),
      referenceManifest: [
        { index: 1, role: "character", url: "https://example.com/char.png", label: "พรีเซนเตอร์", active: true },
        { index: 2, role: "primary_product", url: "https://example.com/prod1.png", label: "สินค้าหลัก", active: true },
      ],
    };
    rerender(<StagedCheckpointReviewPanel {...input} state={loaded} loading={false} />);

    // Character label now renders as an editable name input (falls back to
    // the legacy `label` value) rather than plain text — see the two-
    // character-conversation feature's per-card name field.
    expect(screen.getByDisplayValue("พรีเซนเตอร์")).toBeTruthy();
    expect(screen.getByText("สินค้าหลัก")).toBeTruthy();
  });

  describe("per-shot pipeline steps split back into 3 explicit actions (reverses the earlier one-click consolidation)", () => {
    it("the plain 'สร้าง Prompt ภาพช็อตที่ N' button calls onGeneratePrompt with no instruction, and never onGenerateAndDispatch/onRetry", () => {
      const input = props();
      render(<StagedCheckpointReviewPanel {...input} />);

      clickAndConfirmGeneration(
        screen.getByRole("button", { name: "สร้าง Prompt ภาพช็อตที่ 1" })
      );

      expect(input.onGeneratePrompt).toHaveBeenCalledTimes(1);
      expect(input.onGeneratePrompt).toHaveBeenCalledWith({
        shotId: 1,
        stage: "image",
      });
      expect(input.onGenerateAndDispatch).not.toHaveBeenCalled();
      expect(input.onRetry).not.toHaveBeenCalled();
    });

    it("the 'สร้างภาพช็อตที่ N' button queues the saved prompt through Worker Jobs", () => {
      const input = props();
      input.state = {
        ...input.state,
        planReview: { status: "approved", redraftCount: 0 },
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      clickAndConfirmGeneration(
        screen.getByRole("button", { name: "สร้างภาพช็อตที่ 1" })
      );

      expect(input.onGenerateAndDispatch).toHaveBeenCalledTimes(1);
      const call = input.onGenerateAndDispatch.mock.calls[0][0];
      expect(call).toMatchObject({
        shotId: 1,
        stage: "image",
        replaceExisting: true,
      });
      expect(input.onGeneratePrompt).not.toHaveBeenCalled();
      expect(input.onRetry).not.toHaveBeenCalled();
    });

    it("keeps other shot image buttons available during a coarse retry mutation and uses a high-contrast primary style", () => {
      const input = props() as ReturnType<typeof props> & {
        pending?: boolean;
        pendingAction?: string;
      };
      input.state = {
        ...input.state,
        planReview: { status: "approved", redraftCount: 0 },
        shots: [
          ...input.state.shots,
          {
            ...input.state.shots[0],
            shotId: 2,
            title: "ช็อตสอง",
          },
        ],
        checkpoints: [
          { ...baseCheckpoint, state: "approved" },
          {
            ...baseCheckpoint,
            checkpointId: "image-prompt:run-1:shot-2:r1",
            shotId: 2,
            state: "approved",
          },
        ],
      };
      input.pending = true;
      input.pendingAction = "dispatch-image-1";
      render(<StagedCheckpointReviewPanel {...input} />);

      const firstShot = screen.getByRole("button", {
        name: "สร้างภาพช็อตที่ 1",
      });
      const secondShot = screen.getByRole("button", {
        name: "สร้างภาพช็อตที่ 2",
      });
      expect(firstShot).toBeDisabled();
      expect(secondShot).not.toBeDisabled();
      expect(firstShot.className).toContain("bg-violet-700");
      expect(firstShot.className).toContain("disabled:bg-violet-200");

      clickAndConfirmGeneration(secondShot);
      expect(input.onGenerateAndDispatch).toHaveBeenCalledWith(
        expect.objectContaining({ shotId: 2, stage: "image", replaceExisting: true })
      );
    });

    it("opening the AI-instruction dialog (now labeled 'ปรับปรุง Prompt...'), typing an instruction, and submitting calls onGeneratePrompt with the instruction text included", () => {
      const input = props();
      render(<StagedCheckpointReviewPanel {...input} />);

      fireEvent.click(
        screen.getByRole("button", {
          name: "ปรับปรุง Prompt ภาพช็อตที่ 1 ด้วยคำสั่ง",
        })
      );

      const textarea = screen.getByTestId("staged-ai-instruction-textarea");
      fireEvent.change(textarea, {
        target: { value: "มีเด็กชาวไทยอายุ 8 เดือนในฉาก" },
      });
      fireEvent.click(screen.getByTestId("staged-ai-instruction-submit"));

      expect(input.onGeneratePrompt).not.toHaveBeenCalled();
      expect(
        screen.queryByTestId("staged-ai-instruction-textarea")
      ).toBeNull();
      fireEvent.click(screen.getByTestId("staged-generation-confirm-cancel"));
      expect(input.onGeneratePrompt).not.toHaveBeenCalled();
      expect(screen.getByTestId("staged-ai-instruction-textarea")).toHaveValue(
        "มีเด็กชาวไทยอายุ 8 เดือนในฉาก"
      );
      fireEvent.click(screen.getByTestId("staged-ai-instruction-submit"));
      fireEvent.click(screen.getByTestId("staged-generation-confirm-submit"));

      expect(input.onGeneratePrompt).toHaveBeenCalledTimes(1);
      expect(input.onGeneratePrompt).toHaveBeenCalledWith({
        shotId: 1,
        stage: "image",
        instruction: "มีเด็กชาวไทยอายุ 8 เดือนในฉาก",
      });

      // Dialog closes after submit.
      expect(
        screen.queryByTestId("staged-ai-instruction-textarea")
      ).toBeNull();
    });

    it("clicking an example chip appends it to the instruction textarea instead of replacing it", () => {
      const input = props();
      render(<StagedCheckpointReviewPanel {...input} />);

      fireEvent.click(
        screen.getByRole("button", {
          name: "ปรับปรุง Prompt ภาพช็อตที่ 1 ด้วยคำสั่ง",
        })
      );
      fireEvent.click(screen.getByTestId("staged-ai-instruction-example-0"));

      const textarea = screen.getByTestId(
        "staged-ai-instruction-textarea"
      ) as HTMLTextAreaElement;
      expect(textarea.value.length).toBeGreaterThan(0);
    });

    it("video prompt repair actions remain available after an image is approved", () => {
      const input = props();
      input.state = {
        ...input.state,
        planReview: { status: "approved", redraftCount: 0 },
        shots: [
          {
            ...input.state.shots[0],
            imageArtifactHash: "accepted-image-hash",
            imageArtifactUrl: "https://example.test/accepted-image.png",
            videoPrompt: "ขยับกล้องช้า ๆ",
          },
        ],
        checkpoints: [
          { ...baseCheckpoint, state: "approved", consumed: true },
          {
            ...baseCheckpoint,
            checkpointId: "image-result:run-1:shot-1:r1",
            kind: "image_result",
            state: "approved",
            contentHash: "accepted-image-hash",
            estimatedCredits: 0,
            consumed: true,
          },
          {
            ...baseCheckpoint,
            checkpointId: "video-prompt:run-1:shot-1:r1",
            kind: "video_prompt",
            state: "approved",
            contentHash: "video-prompt-hash",
            estimatedCredits: 4,
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      clickAndConfirmGeneration(
        screen.getByRole("button", { name: "สร้าง Prompt วิดีโอช็อตที่ 1" })
      );
      expect(input.onGeneratePrompt).toHaveBeenCalledWith({
        shotId: 1,
        stage: "video",
      });

      fireEvent.click(
        screen.getByRole("button", {
          name: "ปรับปรุง Prompt วิดีโอช็อตที่ 1 ด้วยคำสั่ง",
        })
      );
      expect(
        screen.getByTestId("staged-ai-instruction-textarea")
      ).toBeTruthy();

      expect(input.onGenerateAndDispatch).not.toHaveBeenCalled();
      expect(input.onRetry).not.toHaveBeenCalled();
    });

    it("video section: the dispatch-only 'สร้างวิดีโอช็อตที่ N' button calls onRetry (current prompt, stage: video)", () => {
      const input = props();
      input.state = {
        ...input.state,
        planReview: { status: "approved", redraftCount: 0 },
        shots: [
          {
            ...input.state.shots[0],
            videoPrompt: "ขยับกล้องช้า ๆ",
            imageArtifactHash: "image-hash",
            imageArtifactUrl: "https://example.test/image.png",
          },
        ],
        checkpoints: [
          {
            ...baseCheckpoint,
            kind: "image_result",
            checkpointId: "image-result:run-1:shot-1:r1",
            state: "approved",
            contentHash: "image-hash",
          },
          {
            ...baseCheckpoint,
            kind: "video_prompt",
            checkpointId: "video-prompt:run-1:shot-1:r1",
            state: "approved",
            estimatedCredits: 4,
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      clickAndConfirmGeneration(
        screen.getByRole("button", { name: "สร้างวิดีโอช็อตที่ 1" })
      );

      expect(input.onGenerateAndDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          shotId: 1,
          stage: "video",
          replaceExisting: true,
        })
      );
      expect(input.onGeneratePrompt).not.toHaveBeenCalled();
      expect(input.onRetry).not.toHaveBeenCalled();
    });
  });

  describe("bulk generate actions", () => {
    it("keeps supported bulk prompt and image actions visible on a completed draft", () => {
      const input = props();
      input.onBulkGenerate = vi.fn();
      input.state = {
        ...input.state,
        runStatus: "completed",
        planReview: { ...input.state.planReview, status: "approved" },
        shots: [
          {
            ...input.state.shots[0],
            imagePrompt: "ภาพที่ยืนยันแล้ว",
            videoPrompt: "วิดีโอที่ยืนยันแล้ว",
            imageArtifactUrl: "/media/shot-1.png",
            imageArtifactHash: "image-1",
            videoArtifactUrl: null,
            videoArtifactHash: null,
          },
        ],
        checkpoints: [
          {
            ...baseCheckpoint,
            checkpointId: "image-result-1",
            kind: "image_result",
            state: "approved",
            contentHash: "image-1",
          },
          {
            ...baseCheckpoint,
            checkpointId: "video-prompt-1",
            kind: "video_prompt",
            state: "approved",
            contentHash: "video-prompt-1",
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(
        screen.getByRole("button", { name: "สร้าง Prompt ภาพทุกช็อต (1)" })
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "สร้างภาพทุกช็อต (1)" })
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "สร้าง Prompt วิดีโอทุกช็อต (1)" })
      ).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "สร้างวิดีโอทุกช็อต (1)" })
      ).toBeNull();
    });

    it("creates fresh image prompts for every shot, including shots with existing images", () => {
      const input = props();
      input.onBulkGenerate = vi.fn();
      input.state = {
        ...input.state,
        outputMode: "full_video",
        planReview: { ...input.state.planReview, status: "approved" },
        shots: [
          { ...input.state.shots[0], shotId: 1, imageArtifactUrl: null },
          {
            ...input.state.shots[0],
            shotId: 2,
            imageArtifactUrl: "/media/shot-2.png",
            imageArtifactHash: "shot-2-hash",
            videoArtifactUrl: null,
          },
        ],
        checkpoints: [],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      const bulkButton = screen.getByRole("button", {
        name: "สร้าง Prompt ภาพทุกช็อต (2)",
      });
      expect(input.onBulkGenerate).not.toHaveBeenCalled();
      fireEvent.click(bulkButton);
      expect(input.onBulkGenerate).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId("staged-generation-confirm-submit"));

      expect(input.onBulkGenerate).toHaveBeenCalledTimes(1);
      expect(input.onBulkGenerate).toHaveBeenCalledWith([
        expect.objectContaining({ shotId: 1, stage: "image", promptOnly: true, refreshPrompt: true }),
        expect.objectContaining({ shotId: 2, stage: "image", promptOnly: true, refreshPrompt: true }),
      ]);
    });

    it("creates images for every shot from the saved prompts", () => {
      const input = props();
      input.onBulkGenerate = vi.fn();
      input.state = {
        ...input.state,
        planReview: { ...input.state.planReview, status: "approved" },
        shots: [
          { ...input.state.shots[0], shotId: 1, imageArtifactUrl: null },
          { ...input.state.shots[0], shotId: 2, imageArtifactUrl: "/media/old.png" },
        ],
        checkpoints: [1, 2].map(shotId => ({
          ...baseCheckpoint,
          checkpointId: `image-prompt-${shotId}`,
          shotId,
          state: "approved",
        })),
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      clickAndConfirmGeneration(
        screen.getByRole("button", { name: "สร้างภาพทุกช็อต (2)" })
      );

      expect(input.onBulkGenerate).toHaveBeenCalledWith([
        expect.objectContaining({ shotId: 1, stage: "image", model: "google-banana-2", replaceExisting: true }),
        expect.objectContaining({ shotId: 2, stage: "image", model: "google-banana-2", replaceExisting: true }),
      ]);
    });

    it("creates video prompts for all shots without dispatching video generation", () => {
      const input = props();
      input.onBulkGenerate = vi.fn();
      input.state = {
        ...input.state,
        planReview: { ...input.state.planReview, status: "approved" },
        shots: [
          {
            ...input.state.shots[0],
            shotId: 1,
            imageArtifactHash: null,
            imageTaskStatus: "processing",
          },
          {
            ...input.state.shots[0],
            shotId: 2,
            imageArtifactHash: "image-2",
            videoTaskStatus: "submitted",
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      const bulkVideoPromptButton = screen.getByRole("button", {
        name: "สร้าง Prompt วิดีโอทุกช็อต (2)",
      });
      expect(bulkVideoPromptButton).toBeDisabled();
      expect(bulkVideoPromptButton).toHaveAttribute(
        "title",
        "ต้องสร้างภาพให้เสร็จก่อน (2 ช็อต)"
      );
      expect(input.onBulkGenerate).not.toHaveBeenCalled();
      expect(
        screen.queryByTestId("staged-generation-confirmation-dialog")
      ).toBeNull();
    });

    it("includes all five shots in bulk video prompt creation when one product frame has a warning", () => {
      const input = props();
      input.onBulkGenerate = vi.fn();
      input.state = {
        ...input.state,
        planReview: { ...input.state.planReview, status: "approved" },
        shots: Array.from({ length: 5 }, (_, index) => ({
          ...input.state.shots[0],
          shotId: index + 1,
          imageArtifactUrl: `/media/shot-${index + 1}.png`,
          imageArtifactHash: `image-${index + 1}`,
          speakerVisualBindingsComplete: true,
          ...(index === 4
            ? {
                productFidelity: {
                  verdict: "mismatch",
                  reason: "components",
                  imageArtifactHash: "image-5",
                },
              }
            : {}),
        })),
        checkpoints: [
          baseCheckpoint,
          ...Array.from({ length: 5 }, (_, index) => ({
            ...baseCheckpoint,
            checkpointId: `image-result-${index + 1}`,
            kind: "image_result",
            shotId: index + 1,
            state: index === 4 ? "awaiting" : "approved",
            contentHash: `image-${index + 1}`,
            estimatedCredits: 0,
          })),
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      const bulkVideoPromptButton = screen
        .getAllByRole("button")
        .find(button => button.textContent?.includes("สร้าง Prompt วิดีโอ"));
      expect(bulkVideoPromptButton).toBeDefined();
      if (!bulkVideoPromptButton) return;
      expect(bulkVideoPromptButton.textContent).toContain("(5)");
      expect(bulkVideoPromptButton).toBeEnabled();
      clickAndConfirmGeneration(bulkVideoPromptButton);

      expect(input.onBulkGenerate).toHaveBeenCalledTimes(1);
      const targets = input.onBulkGenerate.mock.calls[0]?.[0];
      expect(targets?.map(target => target.shotId)).toEqual([1, 2, 3, 4, 5]);
      expect(targets?.every(target => target.stage === "video" && target.promptOnly)).toBe(true);
    });

    it("keeps prompt refresh batches available even when every shot already has an image", () => {
      const input = props();
      input.onBulkGenerate = vi.fn();
      input.state = {
        ...input.state,
        outputMode: "storyboard_images",
        shots: [
          { ...input.state.shots[0], imageArtifactUrl: "/media/shot-1.png" },
        ],
        checkpoints: [],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(
        screen.getByRole("button", { name: /สร้าง Prompt ภาพทุกช็อต/ })
      ).toBeTruthy();
    });

    it("creates videos for every shot from the saved video prompts", () => {
      const input = props();
      input.onBulkGenerate = vi.fn();
      input.state = {
        ...input.state,
        planReview: { ...input.state.planReview, status: "approved" },
        shots: [1, 2].map(shotId => ({
          ...input.state.shots[0],
          shotId,
          imageArtifactUrl: `/media/shot-${shotId}.png`,
          imageArtifactHash: `image-${shotId}`,
          videoPrompt: `Video prompt ${shotId}`,
        })),
        checkpoints: [
          baseCheckpoint,
          ...[1, 2].map(shotId => ({
            ...baseCheckpoint,
            checkpointId: `image-result-${shotId}`,
            kind: "image_result",
            shotId,
            state: "approved",
            contentHash: `image-${shotId}`,
          })),
          ...[1, 2].map(shotId => ({
            ...baseCheckpoint,
            checkpointId: `video-prompt-${shotId}`,
            kind: "video_prompt",
            shotId,
            state: "approved",
            contentHash: `video-prompt-${shotId}`,
          })),
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      clickAndConfirmGeneration(
        screen.getByRole("button", { name: "สร้างวิดีโอทุกช็อต (2)" })
      );

      expect(input.onBulkGenerate).toHaveBeenCalledWith([
        expect.objectContaining({ shotId: 1, stage: "video", model: "veo3/generate-veo-3-video-lite", replaceExisting: true }),
        expect.objectContaining({ shotId: 2, stage: "video", model: "veo3/generate-veo-3-video-lite", replaceExisting: true }),
      ]);
    });

    it("does not render the bulk action when onBulkGenerate is not provided", () => {
      const input = props();
      // input.onBulkGenerate intentionally left unset — the base props()
      // fixture's single shot has no imageArtifactUrl, so there would
      // otherwise be a target for it.
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(
        screen.queryByRole("button", {
          name: /สร้าง Prompt \+ ภาพ\/วิดีโอที่ยังขาด/,
        })
      ).toBeNull();
    });
  });

  describe("manual shot media upload (drag-and-drop / tap-to-browse replacement)", () => {
    function deferred<T>() {
      let resolve!: (value: T) => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    function oversizedFile(name: string, type: string, bytes: number) {
      const file = new File(["x"], name, { type });
      Object.defineProperty(file, "size", { value: bytes });
      return file;
    }

    it("dropping a valid image file on an EMPTY image slot calls onUploadShotMedia with the correct shotId/stage", async () => {
      const input = props();
      // base fixture's shot 1 has imageArtifactUrl: null already.
      render(<StagedCheckpointReviewPanel {...input} />);

      const dropZone = screen.getByTestId("staged-shot-image-drop-1");
      const file = new File(["fake-image-bytes"], "photo.png", {
        type: "image/png",
      });
      fireEvent.drop(dropZone, { dataTransfer: { files: [file] } });

      await waitFor(() =>
        expect(input.onUploadShotMedia).toHaveBeenCalledWith({
          shotId: 1,
          stage: "image",
          file,
        })
      );
    });

    it("dropping a valid image file on a slot that ALREADY has an image also works (replace case)", async () => {
      const input = props();
      input.state = {
        ...input.state,
        shots: [
          {
            ...input.state.shots[0],
            imageArtifactUrl: "/media/existing-shot-1.png",
            imageArtifactHash: "existing-hash",
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      // Sanity check: the slot really is in the "has artifact" branch.
      expect(screen.getByAltText("ผลภาพช็อตที่ 1")).toHaveAttribute(
        "src",
        "/media/existing-shot-1.png"
      );

      const dropZone = screen.getByTestId("staged-shot-image-drop-1");
      const file = new File(["replacement-bytes"], "replacement.jpg", {
        type: "image/jpeg",
      });
      fireEvent.drop(dropZone, { dataTransfer: { files: [file] } });

      await waitFor(() =>
        expect(input.onUploadShotMedia).toHaveBeenCalledWith({
          shotId: 1,
          stage: "image",
          file,
        })
      );
    });

    it("rejects a wrong-type file client-side with a clear Thai message and never calls the mutation", async () => {
      const input = props();
      render(<StagedCheckpointReviewPanel {...input} />);

      const dropZone = screen.getByTestId("staged-shot-image-drop-1");
      const file = new File(["not an image"], "notes.txt", {
        type: "text/plain",
      });
      fireEvent.drop(dropZone, { dataTransfer: { files: [file] } });

      await waitFor(() =>
        expect(screen.getByRole("alert").textContent).toContain(
          "ไม่ใช่ไฟล์ภาพ"
        )
      );
      expect(input.onUploadShotMedia).not.toHaveBeenCalled();
    });

    it("rejects an oversized image file client-side with a clear Thai message and never calls the mutation", async () => {
      const input = props();
      render(<StagedCheckpointReviewPanel {...input} />);

      const dropZone = screen.getByTestId("staged-shot-image-drop-1");
      const file = oversizedFile(
        "huge.png",
        "image/png",
        21 * 1024 * 1024 // over the 20MB image ceiling
      );
      fireEvent.drop(dropZone, { dataTransfer: { files: [file] } });

      await waitFor(() =>
        expect(screen.getByRole("alert").textContent).toContain("ใหญ่เกินไป")
      );
      expect(input.onUploadShotMedia).not.toHaveBeenCalled();
    });

    it("the tap-to-browse hidden file input exists and firing a change event on it also calls the mutation", async () => {
      const input = props();
      render(<StagedCheckpointReviewPanel {...input} />);

      // The always-visible fallback button for tablets/unreliable OS drag.
      expect(
        screen.getByRole("button", {
          name: "อัปโหลดไฟล์แทนที่ภาพช็อตที่ 1",
        })
      ).toBeTruthy();

      const fileInput = screen.getByTestId(
        "staged-shot-image-file-input-1"
      ) as HTMLInputElement;
      const file = new File(["tap-to-browse-bytes"], "browsed.png", {
        type: "image/png",
      });
      fireEvent.change(fileInput, { target: { files: [file] } });

      await waitFor(() =>
        expect(input.onUploadShotMedia).toHaveBeenCalledWith({
          shotId: 1,
          stage: "image",
          file,
        })
      );
    });

    it("the video slot's upload is fully independent of the image slot's — uploading one never touches the other's state or mutation calls", async () => {
      const input = props();
      const pendingImageUpload = deferred<void>();
      input.onUploadShotMedia = vi.fn(({ stage }) =>
        stage === "image" ? pendingImageUpload.promise : Promise.resolve()
      );
      render(<StagedCheckpointReviewPanel {...input} />);

      const imageDrop = screen.getByTestId("staged-shot-image-drop-1");
      const videoDrop = screen.getByTestId("staged-shot-video-drop-1");
      expect(imageDrop).toHaveAttribute("aria-busy", "false");
      expect(videoDrop).toHaveAttribute("aria-busy", "false");

      const imageFile = new File(["img"], "shot.png", { type: "image/png" });
      fireEvent.drop(imageDrop, { dataTransfer: { files: [imageFile] } });

      await waitFor(() => expect(imageDrop).toHaveAttribute("aria-busy", "true"));
      // The video slot stays completely unaffected while the image upload
      // for the SAME shot is still in flight.
      expect(videoDrop).toHaveAttribute("aria-busy", "false");
      expect(input.onUploadShotMedia).toHaveBeenCalledTimes(1);
      expect(input.onUploadShotMedia).toHaveBeenCalledWith(
        expect.objectContaining({ stage: "image" })
      );

      const videoFile = new File(["vid"], "shot.mp4", { type: "video/mp4" });
      fireEvent.drop(videoDrop, { dataTransfer: { files: [videoFile] } });

      await waitFor(() =>
        expect(input.onUploadShotMedia).toHaveBeenCalledTimes(2)
      );
      expect(input.onUploadShotMedia).toHaveBeenLastCalledWith({
        shotId: 1,
        stage: "video",
        file: videoFile,
      });
      // The still-pending image upload is untouched by the video drop.
      expect(imageDrop).toHaveAttribute("aria-busy", "true");

      pendingImageUpload.resolve();
      await waitFor(() =>
        expect(imageDrop).toHaveAttribute("aria-busy", "false")
      );
    });
  });

  describe("two-character-conversation UI/UX/a11y audit fixes", () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it("counts selected adult Visual Entertainment characters regardless of support role", () => {
      const input = props();
      input.state = {
        ...input.state,
        storyPlan: {
          ...input.state.storyPlan,
          contentMode: "visual_entertainment",
        },
        referenceManifest: [
          {
            index: 1,
            role: "character",
            url: "https://example.com/char1.png",
            label: "หนึ่ง",
            characterRole: "support",
            depictsMinor: false,
            active: true,
          },
          {
            index: 2,
            role: "character",
            url: "https://example.com/char2.png",
            label: "สอง",
            characterRole: "support",
            depictsMinor: false,
            active: true,
          },
          {
            index: 3,
            role: "character",
            url: "https://example.com/char3.png",
            label: "เด็ก",
            characterRole: "support",
            ageRange: "12 ปี",
            active: true,
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(screen.getByText("👥 บทพูด 2 คน")).toBeTruthy();
      expect(screen.queryByText("🎤 พูดคนเดียว")).toBeNull();
      expect(screen.queryByText(/\+ ตัวประกอบ 3/)).toBeNull();
    });

    it("warns inline on an uploaded character card with no name once conversation mode is active (2 characters)", () => {
      const input = props();
      input.state = {
        ...input.state,
        referenceManifest: [
          {
            index: 1,
            role: "character",
            url: "https://example.com/char1.png",
            label: "",
            active: true,
          },
          {
            index: 2,
            role: "character",
            url: "https://example.com/char2.png",
            label: "ชื่อสอง",
            active: true,
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      // Only the blank-named card gets the warning — the other, named card
      // does not.
      expect(
        screen.getAllByText(/ยังไม่ได้ตั้งชื่อ/)
      ).toHaveLength(1);
    });

    it("does not warn about a missing name while only 1 character is active (not conversation mode yet)", () => {
      const input = props();
      input.state = {
        ...input.state,
        referenceManifest: [
          {
            index: 1,
            role: "character",
            url: "https://example.com/char1.png",
            label: "",
            active: true,
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(screen.queryByText(/ยังไม่ได้ตั้งชื่อ/)).toBeNull();
    });

    /* Copy updated by `planning/marketplace-four-character-cast/plan.md` P1:
       with a five-person roster the nudge is about a duplicated LEAD role, not
       "both characters" — any number of `support` entries is fine. */
    it("shows a role-conflict warning when two characters share the same LEAD role", () => {
      const input = props();
      input.state = {
        ...input.state,
        referenceManifest: [
          {
            index: 1,
            role: "character",
            url: "https://example.com/char1.png",
            label: "หนึ่ง",
            characterRole: "host",
            active: true,
          },
          {
            index: 2,
            role: "character",
            url: "https://example.com/char2.png",
            label: "สอง",
            characterRole: "host",
            active: true,
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(
        screen.getByText(/ถือบทบาทหลักเดียวกัน/)
      ).toBeTruthy();
    });

    it("does NOT warn when several characters share the support role — that is the normal five-person shape", () => {
      const input = props();
      input.state = {
        ...input.state,
        referenceManifest: [
          {
            index: 1,
            role: "character",
            url: "https://example.com/char1.png",
            label: "หนึ่ง",
            characterRole: "host",
            active: true,
          },
          {
            index: 2,
            role: "character",
            url: "https://example.com/char2.png",
            label: "สอง",
            characterRole: "guest",
            active: true,
          },
          {
            index: 3,
            role: "character",
            url: "https://example.com/char3.png",
            label: "สาม",
            characterRole: "support",
            active: true,
          },
          {
            index: 4,
            role: "character",
            url: "https://example.com/char4.png",
            label: "สี่",
            characterRole: "support",
            active: true,
          },
          {
            index: 5,
            role: "character",
            url: "https://example.com/char5.png",
            label: "ห้า",
            characterRole: "support",
            active: true,
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(screen.queryByText(/ถือบทบาทหลักเดียวกัน/)).toBeNull();
      // Five characters is the cap, so the "roster full" notice shows.
      expect(screen.getByText(/ตัวละครครบ 5 คนแล้ว/)).toBeTruthy();
      // ...and supporting characters never make it a conversation on
      // their own — the badge still reports the two LEADS.
      expect(screen.getByText(/\+ ตัวประกอบ 3/)).toBeTruthy();
    });

    it("does not warn about role conflict when the two active characters have different roles", () => {
      const input = props();
      input.state = {
        ...input.state,
        referenceManifest: [
          {
            index: 1,
            role: "character",
            url: "https://example.com/char1.png",
            label: "หนึ่ง",
            characterRole: "host",
            active: true,
          },
          {
            index: 2,
            role: "character",
            url: "https://example.com/char2.png",
            label: "สอง",
            characterRole: "guest",
            active: true,
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(
        screen.queryByText(/ตัวละครทั้งสองมีบทบาทเดียวกัน/)
      ).toBeNull();
    });

    it("toasts exactly once when uploading crosses the 0/1 → 2 active-character threshold, and never re-toasts on a later re-render of the same instance", async () => {
      const input = props();
      const { rerender } = render(<StagedCheckpointReviewPanel {...input} />);

      expect(toast.success).not.toHaveBeenCalled();

      const fileInput = screen.getByLabelText("อัปโหลดภาพตัวละคร");
      const file1 = new File(["a"], "char1.png", { type: "image/png" });
      const file2 = new File(["b"], "char2.png", { type: "image/png" });
      fireEvent.change(fileInput, { target: { files: [file1, file2] } });

      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledTimes(1)
      );
      expect(toast.success).toHaveBeenCalledWith(
        "เพิ่ม 2 ตัวละครแล้ว — ระบบจะสร้างบทสนทนา 2 คนโดยอัตโนมัติ"
      );

      // A later, unrelated re-render of the SAME instance (e.g. a
      // pendingAction flip) must not fire the toast again.
      rerender(<StagedCheckpointReviewPanel {...input} pendingAction="refresh" />);
      expect(toast.success).toHaveBeenCalledTimes(1);
    });

    it("does not toast on initial mount of a run that already has 2 characters saved", () => {
      const input = props();
      input.state = {
        ...input.state,
        referenceManifest: [
          {
            index: 1,
            role: "character",
            url: "https://example.com/char1.png",
            label: "หนึ่ง",
            active: true,
          },
          {
            index: 2,
            role: "character",
            url: "https://example.com/char2.png",
            label: "สอง",
            active: true,
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(toast.success).not.toHaveBeenCalled();
    });

    it("renders adherenceWarnings on the story_plan checkpoint as an informational (non-blocking) list", () => {
      const input = props();
      input.state = {
        ...input.state,
        checkpoints: [
          {
            ...baseCheckpoint,
            kind: "story_plan",
            shotId: null,
            checkpointId: "story:run-1",
            state: "awaiting",
            estimatedCredits: 0,
            adherenceWarnings: [
              "staged_tone_not_adhered",
              "staged_conversation_turns_missing",
            ],
          },
        ],
      };
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(
        screen.getByText("บทพูดอาจไม่สะท้อนโทนที่เลือกไว้ชัดเจนพอ")
      ).toBeTruthy();
      expect(
        screen.getByText("บางช็อตอาจมีบทสนทนาสองคนไม่ครบ")
      ).toBeTruthy();
      // The approve action stays available — this QC is fail-open/advisory.
      expect(
        screen.getByRole("button", { name: /ยืนยันเนื้อเรื่อง/ })
      ).toBeTruthy();
    });
  });

  // Marketplace flexible-shots-and-creation-casting (planning/marketplace-
  // flexible-shots-and-creation-casting/plan.md, W3) — the staged pipeline's
  // shot count is now variable (7-30); the final-order editor must validate
  // against the run's ACTUAL shot count, never a hardcoded 9.
  describe("final shot order validation (flexible shot count)", () => {
    function twelveShotState() {
      const shots = Array.from({ length: 12 }, (_, index) => ({
        shotId: index + 1,
        title: `ช็อต ${index + 1}`,
        storySummary: `เนื้อหาช็อต ${index + 1}`,
        dialogue: "",
        imagePrompt: "",
        videoPrompt: null,
        imageArtifactUrl: null,
        imageArtifactHash: null,
      }));
      return {
        stateDigest: "digest-12",
        outputMode: "full_video",
        planRevision: 1,
        planReview: { status: "approved", redraftCount: 0 },
        storyPlan: { title: "รีวิว 12 ช็อต", storySummary: "เรื่องย่อ" },
        finalAssembly: {
          shotCount: 12,
          hasAudio: false,
          includeAudio: false,
          shots: shots.map(shot => ({ shotId: shot.shotId })),
        },
        shots,
        checkpoints: [
          {
            ...baseCheckpoint,
            kind: "final_assembly",
            shotId: null,
            checkpointId: "final:run-1",
            state: "awaiting",
            estimatedCredits: 10,
          },
        ],
      };
    }

    it("accepts a full 1..12 permutation as valid (no warning) on a 12-shot run", () => {
      const input = props();
      input.state = twelveShotState();
      render(<StagedCheckpointReviewPanel {...input} />);

      const orderInput = screen.getByLabelText("ลำดับช็อต (เช่น 1,2,3)");
      fireEvent.change(orderInput, {
        target: { value: "12,11,10,9,8,7,6,5,4,3,2,1" },
      });

      expect(
        screen.queryByText(/ลำดับต้องมีช็อต 1–\d+/)
      ).toBeNull();
    }, 10_000);

    it("rejects a 9-value order on a 12-shot run and reports the 1–12 range (not the old 1–9)", () => {
      const input = props();
      input.state = twelveShotState();
      render(<StagedCheckpointReviewPanel {...input} />);

      const orderInput = screen.getByLabelText("ลำดับช็อต (เช่น 1,2,3)");
      fireEvent.change(orderInput, {
        target: { value: "1,2,3,4,5,6,7,8,9" },
      });

      expect(
        screen.getByText("ลำดับต้องมีช็อต 1–12 ครบทุกหมายเลขและห้ามซ้ำ")
      ).toBeTruthy();
    });
  });

  describe("final Remotion render readiness", () => {
    function approvedVideoCheckpoints(shots: any[]) {
      shots.forEach((shot: any) => {
        if (shot.videoArtifactUrl && !shot.videoArtifactHash) {
          shot.videoArtifactHash = `video-hash-${shot.shotId}`;
        }
      });
      return shots
        .filter((shot: any) => shot.videoArtifactUrl)
        .map((shot: any) => ({
          checkpointId: `video-result:run-1:shot-${shot.shotId}:r1`,
          kind: "video_result",
          shotId: shot.shotId,
          state: "approved",
          revision: 1,
          contentHash: shot.videoArtifactHash,
          consumed: true,
        }));
    }

    function renderState(readyVideoCount: number, queuedClipCount: number) {
      const input = props() as any;
      input.state.shots = Array.from({ length: 9 }, (_, index) => ({
        shotId: index + 1,
        title: `ช็อต ${index + 1}`,
        storySummary: `เรื่องย่อ ${index + 1}`,
        dialogue: "บทพูด",
        imagePrompt: "image prompt",
        videoPrompt: "video prompt",
        imageArtifactUrl: "https://example.test/image.png",
        imageArtifactHash: "image-hash",
        videoArtifactUrl:
          index < readyVideoCount ? "https://example.test/shot.mp4" : null,
        videoArtifactHash: index < readyVideoCount ? `video-hash-${index + 1}` : null,
      }));
      input.state.checkpoints = approvedVideoCheckpoints(input.state.shots);
      input.state.finalRender = {
        settings: {
          subtitlePresetId: "classic_box",
          aiDisclosureEnabled: false,
          overlayText: null,
          overlayImage: null,
        },
        clipCount: queuedClipCount,
        jobId: null,
      };
      return input;
    }

    it("defaults to no captions and trimming silent intervals when render settings are missing", () => {
      const input = props();
      (input.state as any).finalRender = { settings: {}, clipCount: 0 };
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(screen.getByText(/วิดีโอรวมจะไม่มีคำบรรยาย/)).toBeTruthy();
      expect(
        screen.getByRole("checkbox", {
          name: /ตัดช่วงที่ไม่มีเสียงออกจากวิดีโอรวม/,
        })
      ).toBeChecked();
    });

    it("opens the product details page in a separate tab from the product reference section", () => {
      const input = props();
      (input as any).productId = "mp_test-product";
      (input.state as any).referenceManifest = [
        { url: "https://example.test/product.png", role: "product", active: true },
      ];
      render(<StagedCheckpointReviewPanel {...input} />);

      fireEvent.click(
        screen.getByText("ข้อมูลสินค้า — เปิดดูเพื่อเทียบกับเนื้อหาและบทพูด")
      );
      expect(
        screen.getByRole("link", { name: "เปิดหน้าสินค้า" })
      ).toHaveAttribute("href", "/marketplace-capture/products/mp_test-product");
      expect(
        screen.getByRole("link", { name: "เปิดหน้าสินค้า" })
      ).toHaveAttribute("target", "_blank");
    });

    it("explains the missing shots and blocks the combine action until all 9 videos are ready", () => {
      const input = renderState(7, 0);
      input.state.shots[7].videoArtifactUrl = "https://example.test/shot.mp4";
      input.state.shots[8].videoArtifactUrl = "https://example.test/shot.mp4";
      input.state.shots[4].videoArtifactUrl = null;
      input.state.shots[6].videoArtifactUrl = null;
      input.state.checkpoints = approvedVideoCheckpoints(input.state.shots);
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(screen.getByText(/วิดีโอที่ตรวจรับแล้ว 7\/9 ช็อต/)).toBeTruthy();
      expect(screen.getByText("ยังไม่มีวิดีโอช็อต 5, 7")).toBeTruthy();
      const combineButtons = screen.getAllByRole("button", {
        name: "รอวิดีโอครบ 9 ช็อต",
      });
      expect(combineButtons).toHaveLength(1);
      combineButtons.forEach(button =>
        expect(button).toHaveAttribute("aria-disabled", "true")
      );
      expect(input.onSubmitFinalRender).not.toHaveBeenCalled();
    });

    it("shows the combine action at the top and enables it from approved shot videos even before final assembly metadata exists", () => {
      const input = renderState(9, 9);
      input.state.finalRender.clipCount = 0;
      input.loading = true;
      render(<StagedCheckpointReviewPanel {...input} />);

      const actionPanel = screen.getByTestId("staged-final-render-action");
      const loadingMessage = screen.getByText("กำลังโหลดสถานะและผล Review concepts…");
      expect(actionPanel.compareDocumentPosition(loadingMessage)).not.toBe(0);
      const button = screen.getByRole("button", {
        name: "รวม 9 ช็อตเป็นวิดีโอเดียว",
      });
      expect(button).toBeEnabled();
      expect(button.closest("[data-testid='staged-final-render-action']")).toBeTruthy();
      fireEvent.click(button);
      expect(input.onSubmitFinalRender).toHaveBeenCalledTimes(1);
    });

    it("does not mark a shot ready when its approved video checkpoint is missing or superseded by a newer pending review", () => {
      const input = renderState(9, 0);
      input.state.checkpoints.push({
        checkpointId: "video-result:run-1:shot-4:r2",
        kind: "video_result",
        shotId: 4,
        state: "awaiting",
        revision: 2,
        contentHash: "video-hash-4",
      });
      render(<StagedCheckpointReviewPanel {...input} />);

      expect(screen.getByText(/วิดีโอที่ตรวจรับแล้ว 8\/9 ช็อต/)).toBeTruthy();
      expect(
        screen
          .getAllByRole("status")
          .some(status =>
            status.textContent?.replace(/\s/g, "").includes("ยังตรวจรับวิดีโอช็อต4")
          )
      ).toBe(true);
      const combineButtons = screen.getAllByRole("button", {
        name: "รอวิดีโอครบ 9 ช็อต",
      });
      expect(combineButtons).toHaveLength(1);
      combineButtons.forEach(button =>
        expect(button).toHaveAttribute("aria-disabled", "true")
      );
    });

    it("keeps the combine action visible when all shot videos are approved before final render state exists", () => {
      const input = props();
      (input as any).onSubmitFinalRender = vi.fn();
      const state = (input as any).state;
      state.shots = Array.from({ length: 9 }, (_, index) => ({
        shotId: index + 1,
        title: `ช็อต ${index + 1}`,
        storySummary: `เรื่องย่อ ${index + 1}`,
        dialogue: "บทพูด",
        imagePrompt: "image prompt",
        videoPrompt: "video prompt",
        imageArtifactUrl: `https://example.test/image-${index + 1}.png`,
        imageArtifactHash: `image-hash-${index + 1}`,
        videoArtifactUrl: `https://example.test/shot-${index + 1}.mp4`,
        videoArtifactHash: `video-hash-${index + 1}`,
      }));
      state.checkpoints = approvedVideoCheckpoints(state.shots);
      state.finalRender = undefined;
      render(<StagedCheckpointReviewPanel {...input} />);

      const actionPanel = screen.getByTestId("staged-final-render-action");
      const button = screen.getByRole("button", {
        name: "รวม 9 ช็อตเป็นวิดีโอเดียว",
      });
      expect(actionPanel).toBeTruthy();
      expect(button).toBeEnabled();
      fireEvent.click(button);
      expect((input as any).onSubmitFinalRender).toHaveBeenCalledTimes(1);
    });

    it("shows the completed video, download, and rerender action in one panel", () => {
      const input = renderState(9, 9);
      const outputUrl = "https://example.test/final.mp4";
      input.state.finalRender.outputUrl = outputUrl;
      input.state.finalRender.jobId = "completed-render-job";
      render(<StagedCheckpointReviewPanel {...input} />);

      const actionPanel = screen.getByTestId("staged-final-render-action");
      expect(screen.queryByTestId("staged-final-render-action-bottom")).toBeNull();
      expect(screen.getAllByTestId("staged-final-render-action")).toHaveLength(1);
      const player = actionPanel.querySelector("video");
      expect(player).toHaveAttribute("src", outputUrl);
      expect(player).toHaveAttribute("controls");
      expect(player).toHaveAttribute("data-testid", "staged-final-render-video");
      expect(
        screen.getByRole("link", { name: "ดาวน์โหลดวิดีโอรวม" })
      ).toHaveAttribute("href", outputUrl);
      const rerenderButton = screen.getByRole("button", {
        name: "สั่งรวมวิดีโอใหม่",
      });
      expect(rerenderButton).toBeEnabled();
      fireEvent.click(rerenderButton);
      expect(input.onSubmitFinalRender).toHaveBeenCalledTimes(1);
    });
  });
});
