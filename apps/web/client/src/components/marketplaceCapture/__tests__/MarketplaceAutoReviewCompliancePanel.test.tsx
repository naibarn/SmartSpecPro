/**
 * @vitest-environment jsdom
 */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  useQuery: vi.fn(),
  recheckMutation: vi.fn(),
  suggestMutation: vi.fn(),
  saveClassificationMutation: vi.fn(),
  useUtils: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: mocks.useUtils,
    marketplaceCapture: {
      getProductComplianceProfile: { useQuery: mocks.useQuery },
      recheckProductCompliance: { useMutation: mocks.recheckMutation },
      suggestProductClassification: { useMutation: mocks.suggestMutation },
      saveProductComplianceClassification: { useMutation: mocks.saveClassificationMutation },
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
  classificationSuggestion: null,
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
  const suggest = vi.fn();
  const saveClassification = vi.fn();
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
  mocks.recheckMutation.mockReturnValue({ mutate, isPending: false });
  mocks.suggestMutation.mockReturnValue({ mutate: suggest, data: undefined, isPending: false, isError: false });
  mocks.saveClassificationMutation.mockReturnValue({ mutate: saveClassification, isPending: false, isSuccess: false });
  return { refetch, mutate, suggest, saveClassification };
}

beforeEach(() => {
  vi.clearAllMocks();
  setup();
});

describe("MarketplaceAutoReviewCompliancePanel", () => {
  it("keeps a saved AI category and the advertising-clearance warning compact", () => {
    const suggestion = {
      categoryId: "HERBAL",
      productKind: "HERBAL_PRODUCT",
      confidence: "high",
      summary: "Herbal balm for external use.",
      evidence: ["The product name says herbal balm"],
      uncertainties: ["Authorization details were not provided"],
      skillId: "marketplace-product-classifier",
      skillVersion: "1.0.0",
      suggestedAt: "2026-12-01T00:00:00.000Z",
    };
    const { suggest } = setup({
      data: {
        ...profileResponse,
        product: { ...profileResponse.product, classificationInputDigest: "digest-current" },
        classificationSuggestion: suggestion,
        savedClassificationProposal: {
          categoryId: "HERBAL",
          inputDigest: "digest-current",
          suggestion,
          savedAt: "2026-12-01T00:00:00.000Z",
        },
      },
    });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getByText(/category: herbal product \(herbal\)/i)).toBeTruthy();
    expect(screen.getByText(/ai category saved · this result is not advertising clearance/i)).toBeTruthy();
    expect(screen.queryByText(/TH_FDA_HERBAL · 2026-11-30-r1/)).toBeNull();
    expect(screen.queryByRole("button", { name: /recheck product/i })).toBeNull();
    expect(suggest).not.toHaveBeenCalled();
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

    expect(screen.getByText(/product category has not been classified yet/i)).toBeTruthy();
    expect(screen.getByText(/analyze the product image, name, and description/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /analyze product category with ai/i })).toBeTruthy();
  });

  it("automatically runs the shared product classifier before generation when classification is missing", async () => {
    const { suggest } = setup({
      data: {
        ...profileResponse,
        profile: { ...profileResponse.profile, categoryId: null, classificationStatus: "CLASSIFICATION_REQUIRED" },
        latestAssessment: null,
      },
    });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    await waitFor(() => expect(suggest).toHaveBeenCalledWith({ productId: "product-1" }));
  });

  it("does not charge for a new classification scan when the category is already verified", () => {
    const { suggest } = setup({
      data: {
        ...profileResponse,
        profile: { ...profileResponse.profile, categoryId: "COSMETICS", classificationStatus: "VERIFIED" },
      },
    });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getByText(/category: cosmetics \(cosmetics\)/i)).toBeTruthy();
    expect(screen.getByText(/category verified · this result is not advertising clearance/i)).toBeTruthy();
    expect(suggest).not.toHaveBeenCalled();
  });

  it("shows an AI category candidate and saves it only as an unverified proposal", async () => {
    const user = userEvent.setup();
    const suggestion = {
      categoryId: "COSMETICS",
      productKind: "COSMETIC",
      confidence: "high",
      summary: "A rinse-off body cleanser for external skin use.",
      evidence: ["The title says shower cream", "The image shows a body wash bottle"],
      uncertainties: ["Product authorization was not checked"],
      skillId: "marketplace-product-classifier",
      skillVersion: "1.0.0",
      suggestedAt: "2026-12-01T00:00:00.000Z",
    };
    const { saveClassification } = setup({
      data: {
        ...profileResponse,
        product: { ...profileResponse.product, productName: "Body wash with vitamins" },
        profile: { ...profileResponse.profile, categoryId: null, classificationStatus: "CLASSIFICATION_REQUIRED", productIdentity: { brand: "Example" } },
        latestAssessment: null,
        classificationSuggestion: suggestion,
      },
    });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getByText(/ai suggests cosmetic · review before commercial use/i)).toBeTruthy();
    expect(screen.getByText(/ai suggestion: cosmetic \(cosmetics\) · high confidence/i)).toBeTruthy();
    expect(screen.getByText(/did not check fda registration, licenses, or platform eligibility/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /save ai category and analysis/i }));

    expect(saveClassification).toHaveBeenCalledWith({
      productId: "product-1",
      categoryId: "COSMETICS",
      productIdentity: { brand: "Example" },
    });
  });

  it("shows a saved classification as a compact warning without repeating the AI save action", () => {
    const suggestion = {
      categoryId: "COSMETICS",
      productKind: "COSMETIC",
      confidence: "high",
      summary: "A rinse-off body cleanser for external skin use.",
      evidence: ["The title says shower cream", "The image shows a body wash bottle"],
      uncertainties: ["No product registration details were provided"],
      skillId: "marketplace-product-classifier",
      skillVersion: "1.0.0",
      suggestedAt: "2026-12-01T00:00:00.000Z",
    };
    const { suggest, saveClassification } = setup({
      data: {
        ...profileResponse,
        product: { ...profileResponse.product, classificationInputDigest: "digest-current" },
        profile: { ...profileResponse.profile, categoryId: "COSMETICS", classificationStatus: "UNVERIFIED" },
        classificationSuggestion: suggestion,
        savedClassificationProposal: {
          categoryId: "COSMETICS",
          inputDigest: "digest-current",
          suggestion,
          savedAt: "2026-12-01T00:00:00.000Z",
        },
      },
    });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getByText(/category: cosmetic \(cosmetics\)/i)).toBeTruthy();
    expect(screen.getByText(/category needs review · this result is not advertising clearance/i)).toBeTruthy();
    expect(screen.queryByText(/no product registration details were provided/i)).toBeNull();
    expect(screen.queryByText(/did not check fda registration, licenses, or platform eligibility/i)).toBeNull();
    expect(screen.queryByText("A rinse-off body cleanser for external skin use.")).toBeNull();
    expect(screen.queryByText("The title says shower cream")).toBeNull();
    expect(screen.queryByRole("button", { name: /save ai category and analysis/i })).toBeNull();
    expect(suggest).not.toHaveBeenCalled();
    expect(saveClassification).not.toHaveBeenCalled();
  });

  it("does not reuse a saved proposal after the product input changes", () => {
    const suggestion = {
      categoryId: "COSMETICS",
      productKind: "COSMETIC",
      confidence: "high",
      summary: "A rinse-off body cleanser for external skin use.",
      evidence: ["The product image shows a body wash bottle"],
      uncertainties: ["No product registration details were provided"],
      skillId: "marketplace-product-classifier",
      skillVersion: "1.0.0",
      suggestedAt: "2026-12-01T00:00:00.000Z",
    };
    setup({
      data: {
        ...profileResponse,
        product: { ...profileResponse.product, classificationInputDigest: "digest-new" },
        profile: { ...profileResponse.profile, categoryId: "COSMETICS", classificationStatus: "UNVERIFIED" },
        classificationSuggestion: suggestion,
        savedClassificationProposal: {
          categoryId: "COSMETICS",
          inputDigest: "digest-old",
          suggestion,
          savedAt: "2026-12-01T00:00:00.000Z",
        },
      },
    });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getByText("A rinse-off body cleanser for external skin use.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /save ai category and analysis/i })).toBeTruthy();
  });

  it("keeps an existing risk signal visible when the AI category suggestion conflicts", () => {
    const suggestion = {
      categoryId: "COSMETICS",
      productKind: "COSMETIC",
      confidence: "medium",
      summary: "A rinse-off body cleanser.",
      evidence: ["The description says shower cream"],
      uncertainties: ["The readable label is unclear"],
      skillId: "marketplace-product-classifier",
      skillVersion: "1.0.0",
      suggestedAt: "2026-12-01T00:00:00.000Z",
    };
    setup({
      data: {
        ...profileResponse,
        product: { ...profileResponse.product, productName: "Body wash with vitamins" },
        profile: { ...profileResponse.profile, categoryId: "FOOD", classificationStatus: "UNVERIFIED" },
        latestAssessment: null,
        classificationSuggestion: suggestion,
      },
    });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getByText(/ai suggests cosmetic · review before commercial use/i)).toBeTruthy();
    expect(screen.getByText(/existing check has a food or beverages signal/i).textContent).toMatch(/existing signal remains/i);
  });

  it("offers retry when the compliance service is temporarily unavailable", async () => {
    const user = userEvent.setup();
    const { refetch } = setup({ isError: true, data: undefined });
    render(<MarketplaceAutoReviewCompliancePanel productId="product-1" />);

    expect(screen.getByRole("alert").textContent).toMatch(/saved work remains available/i);
    await user.click(screen.getByRole("button", { name: /retry loading/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("keeps assessment details out of the compact pre-generation warning", () => {
    setup({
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

    expect(screen.getByText(/category needs review · this result is not advertising clearance/i)).toBeTruthy();
    expect(screen.queryByText(/allowed at product intake/i)).toBeNull();
    expect(screen.queryByText(/publishing rechecks the script, media, licenses, and platform rules/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /recheck product/i })).toBeNull();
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

    expect(screen.getAllByRole("alert").some(element => /not advertising clearance/i.test(element.textContent ?? ""))).toBe(true);
    expect(screen.queryByText(/allowed at product intake/i)).toBeNull();
  });
});
