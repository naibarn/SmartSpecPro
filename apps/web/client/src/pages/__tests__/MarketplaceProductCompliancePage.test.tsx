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
      suggestProductClassification: { useMutation: mocks.useMutation },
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
  const mutate = vi.fn();
  mocks.useQuery.mockReturnValue({
    data: profileResponse,
    isLoading: false,
    isError: false,
    error: null,
    refetch,
    ...queryState,
  });
  mocks.useUtils.mockReturnValue({ marketplaceCapture: { getProductComplianceProfile: { invalidate: vi.fn() } } });
  mocks.useMutation.mockReturnValue({ mutate, mutateAsync: vi.fn(), isPending: false });
  return { refetch, mutate };
}

beforeEach(() => {
  vi.clearAllMocks();
  setup();
});

describe("MarketplaceProductCompliancePage", () => {
  it("shows the full Skill category explanation and evidence on the compliance page", () => {
    const suggestion = {
      categoryId: "GENERAL",
      productKind: "GENERAL_CONSUMER",
      confidence: "high",
      summary: "Women's 2-in-1 running shorts for sports and everyday use.",
      evidence: [
        "The product name and description identify women's athletic shorts.",
        "The product image shows shorts with the SELCS brand mark.",
        "The marketplace category identifies sportswear and fashion.",
      ],
      uncertainties: ["No product authorization evidence was provided."],
      skillId: "marketplace-product-classifier",
      skillVersion: "1.0.0",
      suggestedAt: "2026-12-02T00:00:00.000Z",
    };
    setup({
      data: {
        ...profileResponse,
        product: { ...profileResponse.product, productName: "Women's athletic shorts", classificationInputDigest: "digest-current" },
        profile: { ...profileResponse.profile, categoryId: "GENERAL", classificationStatus: "UNVERIFIED" },
        latestAssessment: null,
        classificationSuggestion: suggestion,
        savedClassificationProposal: {
          categoryId: "GENERAL",
          inputDigest: "digest-current",
          suggestion,
          savedAt: "2026-12-02T00:00:00.000Z",
        },
      },
    });
    render(<MarketplaceProductCompliancePage />);

    expect(screen.getByText(/ai suggestion: general consumer product \(general\) · high confidence/i)).toBeTruthy();
    expect(screen.getByText(suggestion.summary)).toBeTruthy();
    for (const evidence of suggestion.evidence) expect(screen.getByText(evidence)).toBeTruthy();
    expect(screen.getByText(/no product authorization evidence was provided/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /save ai category and analysis/i })).toBeNull();
  });

  it("lets the user save the AI category and complete analysis when the category already matches", async () => {
    const user = userEvent.setup();
    const suggestion = {
      categoryId: "GENERAL",
      productKind: "GENERAL_CONSUMER",
      confidence: "high",
      summary: "Women's 2-in-1 running shorts for sports and everyday use.",
      evidence: ["The product name and description identify women's athletic shorts."],
      uncertainties: ["No product authorization evidence was provided."],
      skillId: "marketplace-product-classifier",
      skillVersion: "1.0.0",
      suggestedAt: "2026-12-02T00:00:00.000Z",
    };
    const productIdentity = { brand: "VIBRA", intendedUse: "Running and fitness" };
    const { mutate } = setup({
      data: {
        ...profileResponse,
        profile: { ...profileResponse.profile, categoryId: "GENERAL", productIdentity },
        classificationSuggestion: suggestion,
      },
    });
    render(<MarketplaceProductCompliancePage />);

    await user.click(screen.getByRole("button", { name: /save ai category and analysis/i }));

    expect(mutate).toHaveBeenCalledWith({ productId: "product-1", categoryId: "GENERAL", productIdentity });
  });

  it("explains a commercial hold with scoped reason, policy version, and only allowed recovery actions", () => {
    render(<MarketplaceProductCompliancePage />);

    expect(screen.getByText(/commercial publishing is not cleared/i)).toBeTruthy();
    expect(screen.getByText(/legal requirement/i)).toBeTruthy();
    expect(screen.getByText(/product authorization review required/i)).toBeTruthy();
    expect(screen.getByText(/TH_FDA_HERBAL · 2026-11-30-r1/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /official policy source/i }).getAttribute("href"))
      .toBe("https://example.org/fda-policy");
    expect(screen.getByText(/replace the product/i)).toBeTruthy();
    expect(screen.getAllByText(/save an unpublished draft/i).length).toBeGreaterThan(0);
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
