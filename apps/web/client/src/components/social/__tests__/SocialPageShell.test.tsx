/**
 * @vitest-environment jsdom
 */

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Workflow } from "lucide-react";
import { Suspense, type ReactNode } from "react";

const setLocationMock = vi.fn();

vi.mock("wouter", () => ({
  useLocation: () => ["/social/publishing", setLocationMock] as const,
}));

import { SocialPageShell } from "../SocialPageShell";

function renderShell(children: ReactNode = <div>Content</div>) {
  return render(
    <Suspense fallback={<p>Loading social navigation</p>}>
      <SocialPageShell
        icon={Workflow}
        title="Example"
        description="Example description"
        tone="publishing"
        badge={<span>Badge</span>}
        hero={<div>Hero content</div>}
      >
        {children}
      </SocialPageShell>
    </Suspense>
  );
}

describe("SocialPageShell", () => {
  it("renders social workspace navigation and highlights the current page", async () => {
    renderShell();

    expect(await screen.findByText("Social Workspace")).toBeInTheDocument();
    const publishing = await screen.findByRole("button", {
      name: /publishing/i,
    });
    expect(publishing).toHaveClass("bg-fuchsia-600");
    expect(await screen.findByText("Hero content")).toBeInTheDocument();
  });

  it("navigates when a different social tab is clicked", async () => {
    renderShell();

    fireEvent.click(await screen.findByRole("button", { name: /inbox/i }));

    expect(setLocationMock).toHaveBeenCalledWith("/social/inbox");
  });

  it("adds Social Growth alongside the existing Analytics and Publishing tabs", async () => {
    renderShell();

    expect(
      await screen.findByRole("button", { name: /analytics/i })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: /growth/i })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: /publishing/i })
    ).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: /analytics/i }));
    fireEvent.click(await screen.findByRole("button", { name: /growth/i }));
    expect(setLocationMock).toHaveBeenLastCalledWith("/social/growth");
  });
});
