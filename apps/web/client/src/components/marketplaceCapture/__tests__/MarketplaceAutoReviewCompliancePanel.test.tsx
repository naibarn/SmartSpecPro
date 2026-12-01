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
      recheckProductCompliance: { useMutation: mocks.useMutation },
    },
  },
}));

vi.mock("wouter", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

vi.mock("@/i18n/useScopedTranslation", () => ({
  useScopedTranslation: () => ({ i18n: { language: "en", resolvedLanguage: "en" } }),
}));

import { MarketplaceAutoReviewCompliancePanel } from "../MarketplaceAutoReviewCompliancePanel";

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
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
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
      affectedScope: "PRODUCT",
      sourceUrl: "https://example.org/fda-policy",
    }],
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
  },
};

function setup(queryState: Record<string, unknown> = {}) {
  const refetch = vi.fn();
  const mutate = vi.fn();
  mocks.useQuery.mockReturnValue({
    data: profileResponse,
    isLoading: false,
    isError: false,
    error: null,
    refetch,
    ...queryState,
  });
  mocks.useUtils.mockReturnValue({
    marketplaceCapture: { getProductComplianceProfile: { invalidate: vi.fn() } },
  });
  mocks.useMutation.mockReturnValue({ mutate, isPending: false });
  return { refetch, mutate };
}

beforeEach(() => {
  vi.clearAllMocks();
  setup();
});

describe("MarketplaceAutoReviewCompliancePanel", () => {
  it("shows product hold, evidence states, source, and review navigation without blocking story generation", () => {
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getByText(/preliminary risk signal: herbal products/i)).toBeTruthy();
    expect(screen.getByText(/not a legal classification or advertising clearance/i)).toBeTruthy();
    expect(screen.getByText(/license evidence is required/i)).toBeTruthy();
    expect(screen.getByText(/product authorization needs review/i)).toBeTruthy();
    expect(screen.getByText(/this check covers product intake only/i)).toBeTruthy();
    expect(screen.getByText(/TH_FDA_HERBAL · 2026-11-30-r1/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /open policy source/i }).getAttribute("href")).toBe("https://example.org/fda-policy");
    expect(screen.getByRole("link", { name: /review category and evidence/i }).getAttribute("href"))
      .toBe("/marketplace-capture/products/product-1/compliance");
  });

  it("warns when product metadata is not enough to classify risk before starting generation", () => {
    setup({
      data: {
        ...profileResponse,
        product: { ...profileResponse.product, productName: "Everyday item", marketplaceCategoryHint: null },
        profile: { ...profileResponse.profile, categoryId: null, classificationStatus: "CLASSIFICATION_REQUIRED" },
        latestAssessment: null,
      },
    });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getByText(/product risk could not be classified/i)).toBeTruthy();
    expect(screen.getByText(/no matching signal does not mean the product is cleared/i)).toBeTruthy();
  });

  it("offers retry when the compliance service is temporarily unavailable", async () => {
    const user = userEvent.setup();
    const { refetch } = setup({ isError: true, data: undefined });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getByRole("alert").textContent).toMatch(/saved work remains available/i);
    await user.click(screen.getByRole("button", { name: /retry loading/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("rechecks product intake on request while explaining that final publish is checked separately", async () => {
    const user = userEvent.setup();
    const { mutate } = setup({
      data: {
        ...profileResponse,
        latestAssessment: {
          ...profileResponse.latestAssessment,
          decision: "ALLOW",
          verificationStatus: "VERIFIED",
          findingsSummary: [],
        },
      },
    });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getByText(/allowed at product intake/i)).toBeTruthy();
    expect(screen.getByText(/publishing rechecks the script, media, licenses, and platform rules/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /recheck product/i }));
    expect(mutate).toHaveBeenCalledWith({ productId: "product-1" });
  });

  it("does not present an unverified ALLOW decision as advertising clearance", () => {
    setup({
      data: {
        ...profileResponse,
        latestAssessment: {
          ...profileResponse.latestAssessment,
          decision: "ALLOW",
          verificationStatus: "UNVERIFIED",
        },
      },
    });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getAllByRole("alert").some(element => /not verified advertising clearance/i.test(element.textContent ?? ""))).toBe(true);
    expect(screen.queryByText(/allowed at product intake/i)).toBeNull();
  });
});
