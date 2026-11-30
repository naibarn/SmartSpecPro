import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listProducts: vi.fn(),
  getProfile: vi.fn(),
  useUtils: vi.fn(),
  updateSeries: vi.fn(),
  mutateUpdateSeries: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: mocks.useUtils,
    marketplaceCapture: {
      listCaptures: { useQuery: () => ({ data: [] }) },
      listProducts: { useQuery: (...args: unknown[]) => mocks.listProducts(...args) },
      getProductComplianceProfile: { useQuery: (...args: unknown[]) => mocks.getProfile(...args) },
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
  it("shows the linked marketplace product assessment and a route to manage evidence", () => {
    render(<VerticalDramaProductTieInTab
      lang="en"
      seriesId="series-1"
      productTieIn={{ enabled: true, productId: "product-1", productName: "Herbal balm" }}
      readOnly={false}
    />);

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

  it("turns supported recovery options into contextual actions and does not expose unsupported claim actions here", async () => {
    const user = userEvent.setup();
    mocks.getProfile.mockReturnValue({
      data: {
        latestAssessment: {
          decision: "RESTRICT",
          verificationStatus: "UNVERIFIED",
          commercialPublishAllowed: false,
          allowedActions: [
            "REPLACE_PRODUCT",
            "REMOVE_COMMERCIAL_TIE_IN",
            "CONTINUE_STORY_GENERATION",
            "SAVE_UNPUBLISHED_DRAFT",
            "SAFE_REWRITE",
            "REMOVE_CLAIM",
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
      productTieIn={{ enabled: true, productId: "product-1", productName: "Herbal balm" }}
      readOnly={false}
    />);

    const replaceButton = screen.getByRole("button", { name: "Replace product" });
    await user.click(replaceButton);
    const productSelect = screen.getByRole("combobox", { name: "Marketplace product used for compliance review" });
    expect(productSelect).toHaveFocus();
    expect(screen.getByText(/you can continue the script and storyboard/i)).toBeInTheDocument();
    expect(screen.getByText(/keep the work as an unpublished draft/i)).toBeInTheDocument();
    expect(screen.queryByText(/safe rewrite|remove affected claim/i)).not.toBeInTheDocument();
  });
});
