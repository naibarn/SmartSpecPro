import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MarketplaceShotProductVideoOverlay } from "../MarketplaceShotProductVideoOverlay";
import { putMarketplaceShotMediaToR2 } from "@/lib/marketplaceShotMediaUpload";

const mocks = vi.hoisted(() => ({
  begin: vi.fn(async () => ({
    uploadId: "id",
    uploadUrl: "upload",
    requiredHeaders: {},
  })),
  complete: vi.fn(async () => ({ id: "brv_" + "a".repeat(60) })),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    marketplaceCapture: {
      beginBRollUpload: { useMutation: () => ({ mutateAsync: mocks.begin }) },
      completeBRollUpload: {
        useMutation: () => ({ mutateAsync: mocks.complete }),
      },
      previewBRoll: { useQuery: () => ({ data: { url: "/insert.mp4" } }) },
    },
  },
}));
vi.mock("@/lib/marketplaceShotMediaUpload", () => ({
  putMarketplaceShotMediaToR2: vi.fn(),
}));

it("uploads MP4 without a product, previews, saves and removes it on one shot", async () => {
  const save = vi.fn();
  const props = { runId: "run", shotId: 2, videos: [], onSave: save };
  const { container, rerender } = render(
    <MarketplaceShotProductVideoOverlay {...props} />
  );
  fireEvent.click(screen.getByText(/เพิ่มหรือแก้ไข B-Roll/));
  const input = container.querySelector("input[type=file]")!;
  const file = new File(["movie"], "clip.mp4", { type: "video/mp4" });
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() =>
    expect(mocks.begin).toHaveBeenCalledWith({
      runId: "run",
      mime: "video/mp4",
      bytes: 5,
    })
  );
  expect(putMarketplaceShotMediaToR2).toHaveBeenCalledWith(file, "upload", {});
  expect(mocks.complete).toHaveBeenCalledWith({ runId: "run", uploadId: "id" });
  expect(await screen.findByText("ขยายกรอบเต็มช็อต")).toBeVisible();
  expect(container.querySelector("video")?.getAttribute("src")).toBe(
    "/insert.mp4"
  );
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("ขยายกรอบเต็มช็อต"));
  fireEvent.click(screen.getByText("บันทึก B-Roll ช็อตนี้"));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ shotId: 2, widthPercent: 100, effect: "auto" })
    )
  );
  rerender(
    <MarketplaceShotProductVideoOverlay
      {...props}
      value={save.mock.calls[0][0]}
    />
  );
  fireEvent.click(screen.getByText("เอา B-Roll ออกจากช็อตนี้"));
  fireEvent.click(screen.getByText("บันทึก B-Roll ช็อตนี้"));
  expect(save).toHaveBeenLastCalledWith(null);
});
