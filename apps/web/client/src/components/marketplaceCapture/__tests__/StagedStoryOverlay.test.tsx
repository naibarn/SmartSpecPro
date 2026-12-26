import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { editorialFinishIds } from "@shared/marketplaceAutoReview/editorialTitles";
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
        hybridShotPlanning: false,
        checkpoints: [],
        shots: [
          {
            shotId: 1,
            title: "เปิดเรื่อง",
            storySummary: "สินค้า",
            dialogue: "สวัสดี",
            imagePrompt: "ภาพสินค้า",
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
  const toggle = screen.getByRole("checkbox", {name: /เพิ่มแอนิเมชัน/});
  expect(toggle).not.toBeChecked();
  fireEvent.click(toggle);
  expect(toggle).toBeChecked();
  fireEvent.click(screen.getByText("ดูตัวอย่างและเลือกรูปแบบ"));
  await screen.findByText("วงแหวนเปอร์เซ็นต์");
  for (const { label } of Object.values(storyOverlays)) {
    expect(screen.getAllByText(label)).toHaveLength(1);
  }
  const thumbnails = within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .map(option => option.querySelector("img")?.getAttribute("src"));
  expect(thumbnails).toHaveLength(37);
  expect(new Set(thumbnails).size).toBe(37);
  for (const src of thumbnails) expect(src).toMatch(/^\/images\/story-animations\/[a-z]+\.webp$/);
  for (const src of [...thumbnails, ...editorialFinishIds.map(id => `/images/story-animations/${id}.webp`)]) {
    expect(existsSync(`client/public${src}`), src).toBe(true);
  }
  expect(preview).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("วงแหวนเปอร์เซ็นต์"));
  expect(screen.getByAltText("ตัวอย่าง วงแหวนเปอร์เซ็นต์")).toHaveAttribute(
    "src",
    "/images/story-animations/gauge.webp"
  );
  expect(preview).not.toHaveBeenCalled();
  const copy = screen.getByLabelText("ข้อความบนวิดีโอ");
  const generate = screen.getByRole("button", { name: "สร้าง Preview Animation" });
  fireEvent.change(copy, { target: { value: "101%\nยอดขาย" } });
  expect(generate).not.toHaveAttribute("aria-disabled", "true");
  fireEvent.click(generate);
  await waitFor(() => expect(preview).toHaveBeenCalledWith({ shotId: 1, preset: "gauge", instruction: "101%\nยอดขาย" }));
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
  preview.mockResolvedValueOnce({skillSlug:"story-overlay-shuffle", options:[{
    templateId:"story_overlay", templateParams:{preset:"doodle", lines:["สวัสดี"], placement:"lower"},
    label:"โน้ต", motion:{ intensity:"medium", camera:"static" }, rationale:"ทักทาย"
  }]});
  fireEvent.click(screen.getByText("ให้ AI สุ่มแบบให้เข้ากับช็อตนี้"));
  await waitFor(() => expect(screen.getByLabelText("ข้อความบนวิดีโอ")).toHaveValue("สวัสดี"));
  expect(preview).toHaveBeenLastCalledWith({shotId:1, instruction:"", shuffle:true, preset:"gauge"});
  expect(save).toHaveBeenCalledTimes(1);
});

it("offers the same layers on a legacy job without staged review actions", async () => {
  const noop = vi.fn();
  const suggest = vi.fn().mockResolvedValue({ instruction: "เปิดตัว" });
  const preview = vi.fn().mockResolvedValue({
    skillSlug: "story-overlay-shuffle",
    options: [{
      templateId: "story_overlay",
      templateParams: { preset: "doodle", lines: ["เปิดตัว"], placement: "lower" },
      label: "โน้ต", motion: { intensity: "medium", camera: "static" }, rationale: "เปิดคลิป",
    }],
  });
  render(<StagedCheckpointReviewPanel layersOnly runId="original" state={{
    stateDigest:"v2", planRevision:1, planReview:{status:"approved"},checkpoints:[],
    shots:[{shotId:1,storySummary:"สินค้า",dialogue:"เปิดตัว"}],
  }} onSaveRenderSettings={noop} onGenerateStoryAnimationOptions={preview}
    onSuggestAnimationInstruction={suggest}
    onRefresh={noop} onApprove={noop} onReject={noop} onEdit={noop}
    onGeneratePrompt={noop} onGenerateAndDispatch={noop} onRetry={noop}/>);
  expect(screen.getByText(/เพิ่มหรือแก้ไข B-Roll/)).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", {name: /เพิ่มแอนิเมชัน/}));
  expect(screen.getByText("ดูตัวอย่างและเลือกรูปแบบ")).toBeVisible();
  expect(screen.getByText("ให้ AI สุ่มแบบให้เข้ากับช็อตนี้")).toBeVisible();
  expect(screen.queryByText("Prompt วิดีโอ")).toBeNull();
  fireEvent.click(screen.getByText("ให้ AI คิดคำสั่ง Animation"));
  expect(await screen.findByText("Preview · โน้ตขีดเขียน")).toBeVisible();
  expect(preview).toHaveBeenCalledWith({ shotId: 1, instruction: "", shuffle: true });
  expect(suggest).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("ให้ AI คิดคำสั่ง Animation"));
  await waitFor(() => expect(suggest).toHaveBeenCalledWith(1, "doodle"));
  expect(preview).toHaveBeenCalledTimes(1);
  expect(screen.getByAltText("ตัวอย่าง โน้ตขีดเขียน")).toBeVisible();
});

it("keeps a manual choice through suggestion, unrelated polling, collapse and preview",async()=>{
  const noop = vi.fn();
  const suggest = vi.fn().mockResolvedValue({instruction:"สีดำ"});
  const option = {templateId:"story_overlay", templateParams:{preset:"doodle",lines:["สีดำ"],placement:"upper"},
    label:"โน้ต", motion:{intensity:"medium",camera:"static"}, rationale:"ด้านบน"};
  const preview=vi.fn().mockResolvedValue({skillSlug:"story-overlay",options:[option]});
  const editor=(stateDigest:string)=>(
    <StagedCheckpointReviewPanel layersOnly runId="run-style" state={{
      stateDigest,planRevision:1,planReview:{status:"approved"},checkpoints:[],
      shots:[{shotId:1,storySummary:"สินค้า",dialogue:"Nida: สีดำ",imageArtifactUrl:"/uploads/shot.png"}],
    }} onSaveRenderSettings={noop} onGenerateStoryAnimationOptions={preview}
      onSuggestAnimationInstruction={suggest}
      onRefresh={noop} onApprove={noop} onReject={noop} onEdit={noop}
      onGeneratePrompt={noop} onGenerateAndDispatch={noop} onRetry={noop}/>);
  const {rerender}=render(editor("v1"));
  expect(screen.getByText("ขยาย Animation")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox",{name:/เพิ่มแอนิเมชัน/}));
  fireEvent.click(screen.getByText("ดูตัวอย่างและเลือกรูปแบบ"));
  fireEvent.click(await screen.findByText("โน้ตขีดเขียน"));
  fireEvent.click(screen.getByText("ให้ AI คิดคำสั่ง Animation"));
  await waitFor(()=>expect(screen.getByLabelText("ข้อความบนวิดีโอ")).toHaveValue("สีดำ"));
  expect(suggest).toHaveBeenCalledWith(1,"doodle");
  expect(preview).not.toHaveBeenCalled();
  rerender(editor("v2"));
  fireEvent.click(screen.getByText("ย่อ Animation"));
  expect(screen.getByText(/เปิด · โน้ตขีดเขียน · ยังไม่ได้บันทึก/)).toBeVisible();
  expect(screen.queryByLabelText("ข้อความบนวิดีโอ")).toBeNull();
  fireEvent.click(screen.getByText("ขยาย Animation"));
  expect(screen.getByLabelText("ข้อความบนวิดีโอ")).toHaveValue("สีดำ");
  expect(screen.getByAltText("ตัวอย่าง โน้ตขีดเขียน")).toBeVisible();
  fireEvent.click(screen.getByText("สร้าง Preview Animation"));
  expect(await screen.findByText("Preview · โน้ตขีดเขียน")).toBeVisible();
  expect(preview).toHaveBeenCalledWith({shotId:1,preset:"doodle",instruction:"สีดำ"});
  fireEvent.click(screen.getByText("ย่อ Animation"));
  fireEvent.click(screen.getByText("ขยาย Animation"));
  expect(screen.getByText("ใช้รูปแบบนี้ในช็อต")).toBeVisible();
});
