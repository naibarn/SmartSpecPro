/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("wouter", () => ({
  useRoute: () => [true, { productId: "product-setup-1" }],
}));

vi.mock("@astryxdesign/core/VStack", () => ({
  VStack: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
}));

vi.mock("@/components/marketplaceCapture/MarketplaceAutoReviewCompliancePanel", () => ({
  MarketplaceAutoReviewCompliancePanel: ({ productId }: { productId: string }) => (
    <p>Compliance panel: {productId}</p>
  ),
}));

vi.mock("../MarketplaceCaptureProductDetail", () => ({
  default: () => <p>Existing product setup</p>,
}));

import MarketplaceAutoReviewSetupPage from "../MarketplaceAutoReviewSetupPage";

describe("MarketplaceAutoReviewSetupPage", () => {
  it("adds a product compliance summary without replacing the existing setup screen", () => {
    render(<MarketplaceAutoReviewSetupPage />);

    expect(screen.getByText("Compliance panel: product-setup-1")).toBeTruthy();
    expect(screen.getByText("Existing product setup")).toBeTruthy();
  });
});
