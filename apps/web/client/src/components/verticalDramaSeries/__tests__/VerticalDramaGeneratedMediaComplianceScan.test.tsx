import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listScans: vi.fn(),
  useRequestScans: vi.fn(),
  mutateScans: vi.fn(),
  resetScans: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      marketplaceCapture: {
        listComplianceMediaScans: { invalidate: mocks.invalidate },
      },
    }),
    marketplaceCapture: {
      listComplianceMediaScans: { useQuery: mocks.listScans },
      requestComplianceMediaScans: { useMutation: mocks.useRequestScans },
    },
  },
}));

import { VerticalDramaGeneratedMediaComplianceScan } from "@/components/verticalDramaSeries/VerticalDramaGeneratedMediaComplianceScan";

describe("VerticalDramaGeneratedMediaComplianceScan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listScans.mockReturnValue({
      data: { scans: [], unresolvedRefCount: 0 },
      isLoading: false,
      isError: false,
    });
    mocks.useRequestScans.mockReturnValue({
      mutateAsync: mocks.mutateScans,
      isPending: false,
      error: null,
      reset: mocks.resetScans,
    });
  });

  it("requires fresh consent before scanning only the linked product frames", async () => {
    render(
      <VerticalDramaGeneratedMediaComplianceScan
        lang="th"
        mediaItems={[
          { mediaRef: "101", shotNumber: 1 },
          { mediaRef: "102", shotNumber: 2 },
        ]}
        reviewHref="/drama-series/series-1?tab=objects"
      />
    );

    expect(
      screen.getByTestId("vd-generated-media-compliance-scan")
    ).toHaveTextContent("ภาพสินค้าผูกเรื่อง");
    expect(mocks.listScans).toHaveBeenCalledWith(
      { mediaRefs: ["101", "102"] },
      expect.objectContaining({ enabled: true })
    );

    const checkbox = screen.getByRole("checkbox");
    const button = screen.getByRole("button", { name: "เริ่มตรวจภาพ" });
    fireEvent.click(button);
    expect(mocks.mutateScans).not.toHaveBeenCalled();

    fireEvent.click(checkbox);
    fireEvent.click(button);
    expect(mocks.mutateScans).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaRefs: ["101", "102"],
        processingConsentAccepted: true,
      })
    );
  });

  it("shows scan candidates as advisory without exposing reason codes", () => {
    mocks.listScans.mockReturnValue({
      data: {
        scans: [
          {
            assessmentId: "assessment-1",
            assetId: 101,
            status: "COMPLETE",
            candidates: [
              { reasonCode: "POSSIBLE_MEDICAL_CLAIM", confidence: 0.92 },
            ],
          },
        ],
        unresolvedRefCount: 0,
      },
      isLoading: false,
      isError: false,
    });

    render(
      <VerticalDramaGeneratedMediaComplianceScan
        lang="en"
        mediaItems={[{ mediaRef: "101", shotNumber: 3 }]}
        reviewHref="/review"
      />
    );

    expect(
      screen.getByTestId("vd-generated-media-compliance-scan")
    ).toHaveTextContent("Possible content issue found");
    expect(
      screen.getByTestId("vd-generated-media-compliance-scan")
    ).toHaveTextContent("advisory");
    expect(
      screen.getByTestId("vd-generated-media-compliance-scan")
    ).toHaveTextContent("Shot 3: 1");
    expect(
      screen.queryByText("POSSIBLE_MEDICAL_CLAIM")
    ).not.toBeInTheDocument();
  });

  it("keeps the workflow available when no linked product frame is ready", () => {
    render(
      <VerticalDramaGeneratedMediaComplianceScan
        lang="en"
        mediaItems={[]}
        reviewHref="/review"
      />
    );

    expect(
      screen.getByTestId("vd-generated-media-compliance-scan")
    ).toHaveTextContent("Generate or approve a product frame to scan it here");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(mocks.listScans).toHaveBeenCalledWith(
      { mediaRefs: [] },
      expect.objectContaining({ enabled: false })
    );
  });
});
