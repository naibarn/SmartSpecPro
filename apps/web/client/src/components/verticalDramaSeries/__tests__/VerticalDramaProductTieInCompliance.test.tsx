import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listProducts: vi.fn(),
  getProfile: vi.fn(),
  useUtils: vi.fn(),
  updateSeries: vi.fn(),
  mutateUpdateSeries: vi.fn(),
  suggestProductClassification: vi.fn(),
  saveProductComplianceClassification: vi.fn(),
  runProductClassification: vi.fn(),
  saveClassification: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: mocks.useUtils,
    marketplaceCapture: {
      listCaptures: { useQuery: () => ({ data: [] }) },
      listProducts: { useQuery: (...args: unknown[]) => mocks.listProducts(...args) },
      getProductComplianceProfile: { useQuery: (...args: unknown[]) => mocks.getProfile(...args) },
      suggestProductClassification: { useMutation: (...args: unknown[]) => mocks.suggestProductClassification(...args) },
      saveProductComplianceClassification: { useMutation: (...args: unknown[]) => mocks.saveProductComplianceClassification(...args) },
      getStorytellingHandoff: { useQuery: () => ({ data: undefined }) },
    },
    verticalDramaSeries: {
      updateSeries: { useMutation: (...args: unknown[]) => mocks.updateSeries(...args) },
    },
  },
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useTenantFeatureFlag", () => ({ useTenantFeatureFlag: () => false }));
vi.mock("@/components/media/AuthenticatedMediaImage", () => ({ AuthenticatedMediaImage: () => null }));
vi.mock("@/components/verticalDramaSeries/VerticalDramaAdBannerStudio", () => ({ VerticalDramaAdBannerStudio: () => null }));

import { VerticalDramaProductTieInTab } from "../VerticalDramaProductTieInTab";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.useUtils.mockReturnValue({ verticalDramaSeries: { get: { invalidate: vi.fn() } } });
  mocks.updateSeries.mockReturnValue({ mutate: mocks.mutateUpdateSeries, isPending: false });
  mocks.suggestProductClassification.mockReturnValue({ mutate: mocks.runProductClassification, data: undefined, isPending: false, isError: false });
  mocks.saveProductComplianceClassification.mockReturnValue({ mutate: mocks.saveClassification, isPending: false, isError: false, isSuccess: false });
  mocks.listProducts.mockReturnValue({ data: [
    { id: "product-1", productName: "Herbal balm", platform: "shopee" },
    { id: "product-2", productName: "Herbal lotion", platform: "shopee" },
  ], isLoading: false, isError: false });
  mocks.getProfile.mockReturnValue({
    data: {
      profile: { classificationStatus: "VERIFIED", productAuthorizationStatus: "UNVERIFIED", advertisingAuthorizationStatus: "UNVERIFIED" },
      latestAssessment: {
        decision: "LICENSE_REQUIRED",
        verificationStatus: "UNVERIFIED",
        commercialPublishAllowed: false,
        allowedActions: ["REMOVE_COMMERCIAL_TIE_IN"],
        policyVersions: [{ packId: "TH_FDA_HERBAL", version: "2026-11-30-r1" }],
        findingsSummary: [{ reasonCode: "TH_FDA_HERBAL_AUTHORIZATION_REVIEW_REQUIRED", scope: "LEGAL", sourceUrl: "https://example.org/fda" }],
      },
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
});

describe("VerticalDramaProductTieInTab compliance status", () => {
  it("preflights a manually selected supplement category before a Marketplace product is linked", () => {
    mocks.getProfile.mockReturnValue({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() });
    render(<VerticalDramaProductTieInTab
      lang="en"
      seriesId="series-1"
      productTieIn={{ enabled: true, productName: "Daily wellness box", productCategory: "supplement" }}
      readOnly={false}
    />);
    expect(screen.getByText(/product group to review: supplements or health products/i)).toBeInTheDocument();
    expect(screen.getByText(/does not decide whether an advertising license is required/i)).toBeInTheDocument();
  });

  it("shows the linked marketplace product assessment and a route to manage evidence", () => {
    render(<VerticalDramaProductTieInTab
      lang="en"
      seriesId="series-1"
      productTieIn={{ enabled: true, productId: "product-1", productName: "Herbal balm" }}
      readOnly={false}
    />);

    expect(screen.getByText(/product group to review: herbal products/i)).toBeInTheDocument();
    expect(screen.getByText(/does not decide whether an advertising license is required/i)).toBeInTheDocument();
    expect(screen.getByText(/commercial publishing is not cleared/i)).toBeInTheDocument();
    expect(screen.getByText(/license required/i)).toBeInTheDocument();
    expect(screen.getByText(/TH_FDA_HERBAL · 2026-11-30-r1/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /review product classification and evidence/i })).toHaveAttribute(
      "href",
      "/marketplace-capture/products/product-1/compliance",
    );
  });

  it("persists tie-in removal immediately only when the current assessment allows it", async () => {
    const user = userEvent.setup();
    render(<VerticalDramaProductTieInTab
      lang="en"
      seriesId="series-1"
      productTieIn={{ enabled: true, productId: "product-1", productName: "Herbal balm" }}
      readOnly={false}
    />);

    const removeButton = screen.getByRole("button", { name: /remove commercial tie-in/i });
    await user.click(removeButton);
    expect(screen.getByRole("checkbox", { name: /enable product tie-in/i })).toHaveAttribute("aria-checked", "false");
    expect(mocks.mutateUpdateSeries).toHaveBeenCalledWith({
      seriesId: "series-1",
      productTieIn: { enabled: false, productId: "product-1", productName: "Herbal balm" },
    });
  });

  it("creates and applies a neutral rewrite only after the user accepts it and saves", async () => {
    const user = userEvent.setup();
    mocks.getProfile.mockReturnValue({
      data: {
        latestAssessment: {
          decision: "RESTRICT",
          verificationStatus: "UNVERIFIED",
          commercialPublishAllowed: false,
          allowedActions: [
            "SAFE_REWRITE",
          ],
          findingsSummary: [],
          policyVersions: [],
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(<VerticalDramaProductTieInTab
      lang="en"
      seriesId="series-1"
      productTieIn={{
        enabled: true,
        productId: "product-1",
        productName: "Cure Eczema Herbal Balm",
        videoNarrationCaption: "This balm cures eczema and restores skin overnight.",
      }}
      readOnly={false}
    />);

    await user.click(screen.getByRole("button", { name: "Create neutral rewrite" }));
    const draft = screen.getByRole("textbox", { name: "Safe rewrite draft" });
    expect((draft as HTMLTextAreaElement).value).not.toContain("cures eczema");
    expect((draft as HTMLTextAreaElement).value).not.toContain("Cure Eczema");
    expect(mocks.mutateUpdateSeries).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Use this draft" }));
    const narration = screen.getByRole("textbox", { name: "Video narration caption" });
    const narrationValue = (narration as HTMLTextAreaElement).value;
    expect(narrationValue).toBeTruthy();
    expect(mocks.mutateUpdateSeries).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(mocks.mutateUpdateSeries).toHaveBeenCalledWith(expect.objectContaining({
      seriesId: "series-1",
      productTieIn: expect.objectContaining({
        videoNarrationCaption: narrationValue,
        complianceRecoveryHistory: [expect.objectContaining({
          action: "SAFE_REWRITE",
          sourceCaption: "This balm cures eczema and restores skin overnight.",
          candidateCaption: narrationValue,
        })],
      }),
    }));
    expect(screen.getByText(/recheck the script, media, and platform before publishing/i)).toBeInTheDocument();
  });

  it("removes the narration claim as an unpublished candidate while preserving its source", async () => {
    const user = userEvent.setup();
    mocks.getProfile.mockReturnValue({
      data: {
        latestAssessment: {
          decision: "RESTRICT",
          verificationStatus: "UNVERIFIED",
          commercialPublishAllowed: false,
          allowedActions: ["REMOVE_CLAIM"],
          findingsSummary: [],
          policyVersions: [],
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(<VerticalDramaProductTieInTab
      lang="en"
      seriesId="series-1"
      productTieIn={{ enabled: true, productId: "product-1", productName: "Herbal balm", videoNarrationCaption: "This balm cures eczema." }}
      readOnly={false}
    />);

    await user.click(screen.getByRole("button", { name: "Remove affected claim" }));
    expect(screen.getByRole("textbox", { name: "Safe rewrite draft" })).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Use this draft" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(mocks.mutateUpdateSeries).toHaveBeenCalledWith(expect.objectContaining({
      productTieIn: expect.objectContaining({
        videoNarrationCaption: undefined,
        complianceRecoveryHistory: [expect.objectContaining({
          action: "REMOVE_CLAIM",
          sourceCaption: "This balm cures eczema.",
          candidateCaption: "",
        })],
      }),
    }));
  });

  it("does not offer claim recovery actions when the assessment does not allow them", () => {
    render(<VerticalDramaProductTieInTab
      lang="en"
      seriesId="series-1"
      productTieIn={{ enabled: true, productId: "product-1", productName: "Herbal balm" }}
      readOnly={false}
    />);
    expect(screen.queryByRole("button", { name: "Create neutral rewrite" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove affected claim" })).not.toBeInTheDocument();
  });
});
