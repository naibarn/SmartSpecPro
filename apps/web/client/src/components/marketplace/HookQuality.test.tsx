import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { HookQuality } from "./HookQuality";

it("does not label a stale frame as black when the browser cannot seek", () => {
  const { container } = render(
    <>
      <video id="clip" />
      <HookQuality videoElementId="clip" inspectionOnly />
    </>
  );
  const video = container.querySelector("video")!;
  Object.defineProperties(video, {
    duration: { value: 3 },
    readyState: { value: 4 },
    currentTime: { get: () => 0, set: () => {} },
    pause: { value: vi.fn() },
  });
  fireEvent.loadedMetadata(video);
  fireEvent.click(screen.getByRole("button", { name: /Near 2s/ }));
  expect(video.muted).toBe(true);
  fireEvent.seeked(video);
  expect(screen.getByText(/Frame check unavailable/)).toBeTruthy();
  expect(screen.queryByText(/Nearly black/)).toBeNull();
});
