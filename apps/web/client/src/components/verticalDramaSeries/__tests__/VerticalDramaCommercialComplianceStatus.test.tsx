import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { VerticalDramaCommercialComplianceStatus } from "@/components/verticalDramaSeries/VerticalDramaCommercialComplianceStatus";
import { collectVerticalDramaCommercialComplianceWarnings } from "@/components/verticalDramaSeries/verticalDramaCommercialComplianceStatus";

describe("Vertical Drama commercial compliance status", () => {
  it("keeps compliance findings from completed stages visible after the pipeline advances", () => {
    const warnings = collectVerticalDramaCommercialComplianceWarnings([
      {
        warnings: [
          {
            code: "VD_SHARED_SCRIPT_COMPLIANCE_REVIEW_REQUIRED",
            message: "Technical backend detail",
          },
        ],
      },
      { warnings: [] },
      {
        warnings: [
          {
            code: "UNRELATED_IMAGE_WARNING",
            message: "Unrelated media issue",
          },
        ],
      },
    ]);

    render(
      <VerticalDramaCommercialComplianceStatus
        locale="th"
        warnings={warnings}
        reviewHref="/drama-series/series-1?tab=objects"
      />
    );

    expect(
      screen.getByTestId("vd-commercial-compliance-status")
    ).toHaveTextContent("พักการเผยแพร่เชิงพาณิชย์ชั่วคราว");
    expect(
      screen.getByRole("link", { name: "ตรวจสินค้าผูกเรื่อง" })
    ).toHaveAttribute("href", "/drama-series/series-1?tab=objects");
    expect(screen.queryByText(/VD_SHARED_SCRIPT/)).not.toBeInTheDocument();
    expect(screen.queryByText("Unrelated media issue")).not.toBeInTheDocument();
  });

  it("distinguishes service unavailability from a policy warning", () => {
    const unavailable = collectVerticalDramaCommercialComplianceWarnings([
      {
        warnings: [
          {
            code: "VD_SHARED_SCRIPT_COMPLIANCE_UNAVAILABLE",
            message: "Service unavailable",
          },
        ],
      },
    ]);

    const { rerender } = render(
      <VerticalDramaCommercialComplianceStatus
        locale="en"
        warnings={unavailable}
        reviewHref="/review"
      />
    );

    expect(
      screen.getByTestId("vd-commercial-compliance-status")
    ).toHaveTextContent("Commercial publishing is on hold");
    expect(
      screen.getByTestId("vd-commercial-compliance-status")
    ).toHaveTextContent("story generation can continue");

    rerender(
      <VerticalDramaCommercialComplianceStatus
        locale="en"
        warnings={[
          {
            code: "VD_SHARED_STORYBOARD_COMPLIANCE_WARN",
            message: "Policy warning",
          },
        ]}
        reviewHref="/review"
      />
    );

    expect(
      screen.getByTestId("vd-commercial-compliance-status")
    ).toHaveTextContent(
      "Review the product tie-in before commercial publishing"
    );
    expect(
      screen.getByTestId("vd-commercial-compliance-status")
    ).not.toHaveTextContent("is on hold");
  });

  it("renders nothing when there are no shared compliance findings", () => {
    render(
      <VerticalDramaCommercialComplianceStatus
        locale="en"
        warnings={[]}
        reviewHref="/review"
      />
    );

    expect(
      screen.queryByTestId("vd-commercial-compliance-status")
    ).not.toBeInTheDocument();
  });
});
