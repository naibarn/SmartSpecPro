import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StagedAutoReviewInitializationStatusBanner } from "../StagedAutoReviewInitializationStatusBanner";

const failedStatus = {
  status: "failed" as const,
  attempt: 1,
  maxAttempts: 1,
  nextRetryAt: null,
  lastProgressAt: null,
  manualRetryAttempts: 0,
  retryAvailable: true,
};

describe("StagedAutoReviewInitializationStatusBanner", () => {
  it("offers a same-run retry after story initialization fails", () => {
    const onRetry = vi.fn();
    render(
      <StagedAutoReviewInitializationStatusBanner
        status={failedStatus}
        onRefresh={vi.fn()}
        onRetry={onRetry}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "ลองเตรียมแผนอีกครั้ง" }));

    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.getByText(/Run เดิม/)).toBeTruthy();
    expect(screen.getByText(/เครดิต AI/)).toBeTruthy();
  });

  it("does not offer another retry when the server reports the limit is reached", () => {
    render(
      <StagedAutoReviewInitializationStatusBanner
        status={{ ...failedStatus, manualRetryAttempts: 20, retryAvailable: false }}
        onRefresh={vi.fn()}
        onRetry={vi.fn()}
      />
    );

    expect(
      screen.queryByRole("button", { name: "ลองเตรียมแผนอีกครั้ง" })
    ).toBeNull();
    expect(screen.getByText(/ครบจำนวนครั้งที่กำหนด/)).toBeTruthy();
  });
});
