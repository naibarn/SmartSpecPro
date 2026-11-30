import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ useQuery: vi.fn(), useMutation: vi.fn(), useUtils: vi.fn() }));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: mocks.useUtils,
    marketplaceCapture: {
      listCompliancePolicyAdminRegistry: { useQuery: (...args: unknown[]) => mocks.useQuery(...args) },
      createCompliancePolicyCandidate: { useMutation: (...args: unknown[]) => mocks.useMutation(...args) },
      activateCompliancePolicy: { useMutation: (...args: unknown[]) => mocks.useMutation(...args) },
      rollbackCompliancePolicy: { useMutation: (...args: unknown[]) => mocks.useMutation(...args) },
    },
  },
}));
vi.mock("@/i18n/useScopedTranslation", () => ({
  useScopedTranslation: () => ({ i18n: { language: "en", resolvedLanguage: "en" } }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import AdminCompliancePolicyRegistry from "../AdminCompliancePolicyRegistry";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.useUtils.mockReturnValue({ marketplaceCapture: { listCompliancePolicyAdminRegistry: { invalidate: vi.fn() } } });
  mocks.useMutation.mockReturnValue({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  mocks.useQuery.mockReturnValue({
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
    data: {
      policyVersions: [{
        packId: "TH_FDA_HERBAL",
        version: "2026-11-30-r1",
        status: "ACTIVE",
        verificationStatus: "UNVERIFIED",
        scope: "LEGAL",
        jurisdiction: "TH",
        applicableCategories: ["HERBAL"],
        applicablePlatforms: [],
        sourceUrl: "https://example.org/fda",
        sourceDigest: null,
        legalReference: null,
        effectiveFrom: "2026-11-30T00:00:00.000Z",
        effectiveUntil: null,
        lastVerifiedAt: "2026-11-30T00:00:00.000Z",
        regressionCaseCount: 3,
      }],
      policyRules: [{
        ruleId: "rule-1",
        packId: "TH_FDA_HERBAL",
        version: "2026-11-30-r1",
        scope: "LEGAL",
        status: "ACTIVE",
        verificationStatus: "UNVERIFIED",
        applicability: {},
        predicate: { kind: "ALWAYS" },
        requiredEvidence: ["PRODUCT_AUTHORIZATION", "ADVERTISING_LICENSE"],
        exceptions: [{ description: "None recorded" }],
        decision: "LICENSE_REQUIRED",
        reasonCode: "TH_FDA_HERBAL_AUTHORIZATION_REVIEW_REQUIRED",
        sourceUrl: "https://example.org/fda",
        allowedRecoveryActions: ["REPLACE_PRODUCT", "SAVE_UNPUBLISHED_DRAFT"],
      }],
    },
  });
});

describe("AdminCompliancePolicyRegistry", () => {
  it("shows effective dates, evidence, exceptions, recovery actions, and a safe source link", () => {
    render(<AdminCompliancePolicyRegistry />);

    expect(screen.getByText(/TH_FDA_HERBAL · 2026-11-30-r1/)).toBeTruthy();
    expect(screen.getByText(/Required evidence: PRODUCT_AUTHORIZATION, ADVERTISING_LICENSE/)).toBeTruthy();
    expect(screen.getByText(/Exceptions: 1/)).toBeTruthy();
    expect(screen.getByText(/Allowed recovery actions: REPLACE_PRODUCT, SAVE_UNPUBLISHED_DRAFT/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /open source/i })).toHaveAttribute("href", "https://example.org/fda");
  });
});
