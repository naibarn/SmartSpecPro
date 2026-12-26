import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { storyOverlays } from "@shared/marketplaceAutoReview/storyOverlays";
import { StagedCheckpointReviewPanel } from "../StagedCheckpointReviewPanel";

vi.mock("@/hooks/useTenantFeatureFlag", () => ({ useTenantFeatureFlag: () => false }));
vi.mock("../StagedSocialCaptionComposer", () => ({ StagedSocialCaptionComposer: () => null }));
vi.mock("../FacebookReelsPublishCard", () => ({ FacebookReelsPublishCard: () => null }));
vi.mock("@/components/videoStudio/RemotionProjectPreview", () => ({ RemotionProjectPreview: () => null }));
vi.mock("@/lib/trpc", () => {
  const query = { useQuery: () => ({ data: [], isLoading: false }) };
  return {
    trpc: {
      marketplaceCapture: {
        listProductPreviewVideos: query,
        listQualityPlanningModels: query,
        listDramaCharactersForPicker: query,
      },
      media: { getModels: { useQuery: () => ({ data: { models: [], defaults: {} } }) } },
      verticalDramaSeries: { list: query },
    },
  };
});

it("validates the selected preset, previews it and persists only the chosen placement", async () => {
  const templateParams = { preset: "gauge", lines: ["75%", "ยอดขาย"], placement: "upper" };
  const preview = vi.fn().mockResolvedValue({
    skillSlug: "story-overlay",
    options: [
      {
        templateId: "story_overlay",
        templateParams,
        label: "วงแหวนเปอร์เซ็นต์",
        motion: { intensity: "medium", camera: "static" },
        rationale: "ด้านบน",
      },
    ],
  });
  const save = vi.fn();
  render(
    <StagedCheckpointReviewPanel
      runId="run-1"
      state={{
        stateDigest: "v1",
        outputMode: "full_video",
        planRevision: 1,
        planReview: { status: "awaiting", redraftCount: 0 },
        storyPlan: { title: "รีวิว", storySummary: "เรื่องย่อ" },
        hybridShotPlanning: true,
        checkpoints: [],
        shots: [
          {
            shotId: 1,
            title: "เปิดเรื่อง",
            storySummary: "สินค้า",
            dialogue: "สวัสดี",
            imagePrompt: "ภาพสินค้า",
            storyAnimationPlan: {
              status: "planned",
              kind: "callout",
              label: "สินค้า",
              motion: "fadeIn",
              description: "แสดงสินค้า",
            },
          },
        ],
      }}
      onGenerateStoryAnimationOptions={preview}
      onSaveRenderSettings={save}
      onRefresh={vi.fn()}
      onApprove={vi.fn()}
      onReject={vi.fn()}
      onEdit={vi.fn()}
      onGeneratePrompt={vi.fn()}
      onGenerateAndDispatch={vi.fn()}
      onRetry={vi.fn()}
    />
  );
  fireEvent.click(screen.getByText("เลือกเพื่อเติมคำสั่ง"));
  await screen.findByText("วงแหวนเปอร์เซ็นต์");
  for (const { label } of Object.values(storyOverlays)) {
    expect(screen.getAllByText(label)).toHaveLength(1);
  }
  fireEvent.click(screen.getByText("วงแหวนเปอร์เซ็นต์"));
  const copy = screen.getByLabelText("ข้อความบนวิดีโอ");
  const generate = screen.getByRole("button", { name: "สร้างตัวเลือก Animation และ Preview" });
  fireEvent.change(copy, { target: { value: "101%\nยอดขาย" } });
  expect(generate).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(generate);
  expect(preview).not.toHaveBeenCalled();
  fireEvent.change(copy, { target: { value: "75%\nยอดขาย" } });
  fireEvent.click(generate);
  await waitFor(() =>
    expect(preview).toHaveBeenCalledWith({ shotId: 1, preset: "gauge", instruction: "75%\nยอดขาย" })
  );
  fireEvent.click(await screen.findByRole("button", { name: "ใช้รูปแบบนี้ในช็อต" }));
  const commit = screen.getByRole("button", { name: "บันทึก Animation ของช็อตนี้" });
  fireEvent.click(commit);
  expect(save).toHaveBeenCalledWith({
    storyAnimationChange: expect.objectContaining({
      shotId: 1,
      enabled: true,
      templateId: "story_overlay",
      templateParams,
      skillSlug: "story-overlay",
    }),
  });
  fireEvent.change(copy, { target: { value: "50%\nยอดขาย" } });
  expect(commit).toHaveAttribute("aria-disabled", "true");
  expect(screen.queryByText("เลือกแบบนี้แล้ว")).toBeNull();
});
