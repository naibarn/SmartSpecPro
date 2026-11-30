/**
 * @vitest-environment jsdom
 */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
  useUtils: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: mocks.useUtils,
    marketplaceCapture: {
      getProductComplianceProfile: { useQuery: mocks.useQuery },
      saveProductComplianceClassification: { useMutation: mocks.useMutation },
      createProductComplianceEvidenceUpload: { useMutation: mocks.useMutation },
      addProductComplianceEvidence: { useMutation: mocks.useMutation },
      recheckProductCompliance: { useMutation: mocks.useMutation },
    },
  },
}));

vi.mock("wouter", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
  useRoute: () => [true, { productId: "product-1" }],
}));

vi.mock("@/i18n/useScopedTranslation", () => ({
  useScopedTranslation: () => ({ i18n: { language: "en", resolvedLanguage: "en" } }),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import MarketplaceProductCompliancePage from "../MarketplaceProductCompliancePage";

const profileResponse = {
  product: { id: "product-1", productName: "Herbal balm", sourceMarketplace: "shopee" },
  profile: {
    id: "profile-1",
    categoryId: "HERBAL",
    classificationStatus: "UNVERIFIED",
    productAuthorizationStatus: "UNVERIFIED",
    advertisingAuthorizationStatus: "UNVERIFIED",
    productIdentity: {},
    verifiedAt: null,
    updatedAt: new Date("2026-11-30T00:00:00.000Z"),
  },
  evidence: [],
  latestAssessment: {
    id: "assessment-1",
    checkpoint: "PRODUCT_INTAKE",
    decision: "LICENSE_REQUIRED",
    verificationStatus: "UNVERIFIED",
    commercialPublishAllowed: false,
    allowedActions: ["REPLACE_PRODUCT", "SAVE_UNPUBLISHED_DRAFT"],
    policyVersions: [{ packId: "TH_FDA_HERBAL", version: "2026-11-30-r1" }],
    findingsSummary: [{
      reasonCode: "TH_FDA_HERBAL_AUTHORIZATION_REVIEW_REQUIRED",
      decision: "LICENSE_REQUIRED",
      scope: "LEGAL",
      verificationStatus: "UNVERIFIED",
      affectedScope: "COMMERCIAL_PRODUCT_TIE_IN",
      sourceUrl: "https://example.org/fda-policy",
    }],
    createdAt: new Date("2026-11-30T00:00:00.000Z"),
  },
};

function setup(queryState: Record<string, unknown> = {}) {
  const refetch = vi.fn();
  mocks.useQuery.mockReturnValue({
    data: profileResponse,
    isLoading: false,
    isError: false,
    error: null,
    refetch,
    ...queryState,
  });
  mocks.useUtils.mockReturnValue({ marketplaceCapture: { getProductComplianceProfile: { invalidate: vi.fn() } } });
  mocks.useMutation.mockReturnValue({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return { refetch };
}

beforeEach(() => {
  vi.clearAllMocks();
  setup();
});

describe("MarketplaceProductCompliancePage", () => {
  it("explains a commercial hold with scoped reason, policy version, and only allowed recovery actions", () => {
    render(<MarketplaceProductCompliancePage />);

    expect(screen.getByText(/commercial publishing is not cleared/i)).toBeTruthy();
    expect(screen.getByText(/legal requirement/i)).toBeTruthy();
    expect(screen.getByText(/product authorization review required/i)).toBeTruthy();
    expect(screen.getByText(/TH_FDA_HERBAL · 2026-11-30-r1/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /official policy source/i }).getAttribute("href"))
      .toBe("https://example.org/fda-policy");
    expect(screen.getByText(/replace the product/i)).toBeTruthy();
    expect(screen.getByText(/save an unpublished draft/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /choose a replacement product/i })).toHaveAttribute("href", "/marketplace-capture");
  });

  it("distinguishes a temporary profile service failure from a missing product and offers retry", async () => {
    const user = userEvent.setup();
    const { refetch } = setup({ isError: true, data: undefined });
    render(<MarketplaceProductCompliancePage />);

    expect(screen.getByText(/could not load compliance status/i)).toBeTruthy();
    expect(screen.queryByText(/product not found or access denied/i)).toBeNull();
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("does not treat a passed product-intake check as final commercial publish authorization", () => {
    setup({
      data: {
        ...profileResponse,
        latestAssessment: {
          ...profileResponse.latestAssessment,
          decision: "ALLOW",
          verificationStatus: "VERIFIED",
          commercialPublishAllowed: false,
          findingsSummary: [],
        },
      },
    });
    render(<MarketplaceProductCompliancePage />);

    expect(screen.getByText(/product intake check passed/i)).toBeTruthy();
    expect(screen.getByText(/until the final content and platform checks pass/i)).toBeTruthy();
    expect(screen.getByText(/commercial publishing is not cleared/i)).toBeTruthy();
  });
});
