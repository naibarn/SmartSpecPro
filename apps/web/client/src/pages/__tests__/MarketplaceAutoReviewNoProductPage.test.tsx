/**
 * @vitest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  setLocation: vi.fn(),
  startPayload: vi.fn(),
  invalidateRuns: vi.fn().mockResolvedValue(undefined),
  invalidateRun: vi.fn().mockResolvedValue(undefined),
  plan: {
    canStart: true,
    planHash: "plan-hash-no-product",
    blockers: [],
  },
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/marketplace/auto-review/new/N/A", mocks.setLocation],
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

vi.mock("@/components/AppPage", () => ({
  AppPage: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  ),
  Heading: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  Section: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
  Text: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  VStack: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
  TextArea: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
  }) => (
    <label>
      {label}
      <textarea value={value} onChange={event => onChange(event.target.value)} />
    </label>
  ),
  AppButton: ({
    label,
    onClick,
    isDisabled,
  }: {
    label: string;
    onClick: () => void;
    isDisabled?: boolean;
  }) => (
    <button type="button" disabled={isDisabled} onClick={onClick}>
      {label}
    </button>
  ),
}));

vi.mock("@/components/marketplaceCapture/StagedCheckpointReviewSurface", () => ({
  StagedCheckpointReviewSurface: ({
    runId,
    onStoryConceptConfirmed,
  }: {
    runId: string;
    onStoryConceptConfirmed: () => void;
  }) => (
    <section>
      <p>Draft review for {runId}</p>
      <button type="button" onClick={onStoryConceptConfirmed}>
        Confirm story
      </button>
    </section>
  ),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      marketplaceCapture: {
        listAutoReviewRuns: { invalidate: mocks.invalidateRuns },
        getAutoReviewRun: { invalidate: mocks.invalidateRun },
      },
    }),
    marketplaceCapture: {
      getAutoStoryboardReviewPlan: {
        useQuery: () => ({ data: { plan: mocks.plan }, isLoading: false }),
      },
      startAutoStoryboardReview: {
        useMutation: (options: {
          onSuccess: (result: { run: { id: string } }, variables: unknown) => void;
        }) => ({
          isPending: false,
          mutate: (payload: unknown) => {
            mocks.startPayload(payload);
            void options.onSuccess({ run: { id: "run-no-product-1" } }, payload);
          },
        }),
      },
    },
  },
}));

import MarketplaceAutoReviewNoProductPage from "../MarketplaceAutoReviewNoProductPage";

describe("MarketplaceAutoReviewNoProductPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.plan = { canStart: true, planHash: "plan-hash-no-product", blockers: [] };
  });

  it("starts an N/A entertainment run, reviews its draft, then opens the workflow", async () => {
    render(<MarketplaceAutoReviewNoProductPage />);

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "แมวพูดได้ในร้านกาแฟ แล้วจบด้วยมุกหักมุม" },
    });
    fireEvent.click(screen.getByRole("button", { name: "สร้างแนวคิด 3 แบบ" }));

    await waitFor(() =>
      expect(mocks.startPayload).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: "N/A",
          workflowMode: "job_workbench",
          additionalIdeaGuidance: "แมวพูดได้ในร้านกาแฟ แล้วจบด้วยมุกหักมุม",
        })
      )
    );
    fireEvent.click(await screen.findByRole("button", { name: "Confirm story" }));

    expect(mocks.setLocation).toHaveBeenCalledWith(
      "/marketplace/auto-review/run-no-product-1"
    );
  });
});
