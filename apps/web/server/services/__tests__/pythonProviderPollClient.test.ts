import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../appRuntimeConfig", () => ({
  getCachedPythonBackendUrl: () => "http://python.test",
  getCachedPythonProviderPollToken: () => "proxy-token-test",
}));

import { createPythonProviderPollClient } from "../pythonProviderPollClient";

describe("Python provider poll client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the Python proxy token and returns the provider observation", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "pending", providerStatus: "processing" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(createPythonProviderPollClient("kie_ai").inspect({
      providerJobId: "provider-task-1",
      operationKey: "operation-1",
    })).resolves.toEqual({ status: "pending", providerStatus: "processing" });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://python.test/api/v1/internal/provider/poll",
      expect.objectContaining({
        headers: expect.objectContaining({ "x-proxy-token": "proxy-token-test" }),
      }),
    );
  });

  it.each([
    [401, null, 30_000],
    [429, "2", 2_000],
    [503, null, 30_000],
  ])("keeps HTTP %i poll errors retryable", async (status, retryAfter, retryAfterMs) => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status,
      headers: { get: () => retryAfter },
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(createPythonProviderPollClient("kie_ai").inspect({
      providerJobId: "provider-task-1",
      operationKey: "operation-1",
    })).resolves.toEqual({
      status: "pending",
      providerStatus: `poll_http_${status}`,
      retryAfterMs,
    });
  });
});
