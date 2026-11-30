import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetAppRuntimeConfig = vi.fn();
const mockFetch = vi.fn();

vi.mock("../../services/appRuntimeConfig", () => ({
  getAppRuntimeConfig: mockGetAppRuntimeConfig,
}));

describe("Meta webhook public relay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAppRuntimeConfig.mockResolvedValue({ pythonBackendUrl: "http://python.internal:8000" });
    vi.stubGlobal("fetch", mockFetch);
  });

  it("forwards exact signed POST bytes to the scoped Python endpoint", async () => {
    const { createMetaWebhookRelayRouter } = await import("../metaWebhookRelay");
    const rawBody = Buffer.from('{"entry":[{"id":"page-1"}]}', "utf8");
    mockFetch.mockResolvedValue(new Response('{"ok":true}', {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    const app = express();
    app.use("/api/webhooks/meta", createMetaWebhookRelayRouter());
    app.use(express.json());

    const response = await request(app)
      .post("/api/webhooks/meta/2db1a9d2-1fa6-4d36-ae8a-a7f8e8a495f9?ignored=drop")
      .set("content-type", "application/json")
      .set("x-hub-signature-256", "sha256=signed")
      .set("x-untrusted", "drop")
      .send(rawBody.toString("utf8"));

    expect(response.status).toBe(200);
    const [upstream, init] = mockFetch.mock.calls[0];
    expect(upstream).toBe("http://python.internal:8000/api/webhooks/meta/2db1a9d2-1fa6-4d36-ae8a-a7f8e8a495f9");
    expect(init.redirect).toBe("error");
    expect(Buffer.compare(Buffer.from(init.body), rawBody)).toBe(0);
    expect(init.headers).toEqual({
      "content-type": "application/json",
      "x-hub-signature-256": "sha256=signed",
    });
  });

  it("relays scoped verification GETs with only hub query fields", async () => {
    const { createMetaWebhookRelayRouter } = await import("../metaWebhookRelay");
    mockFetch.mockResolvedValue(new Response("challenge-1", { status: 200, headers: { "content-type": "text/plain" } }));
    const app = express();
    app.use("/api/webhooks/meta", createMetaWebhookRelayRouter());

    const response = await request(app)
      .get("/api/webhooks/meta/2db1a9d2-1fa6-4d36-ae8a-a7f8e8a495f9?hub.mode=subscribe&hub.verify_token=v&hub.challenge=c&ignored=drop");

    expect(response.status).toBe(200);
    expect(response.text).toBe("challenge-1");
    expect(mockFetch).toHaveBeenCalledWith(
      "http://python.internal:8000/api/webhooks/meta/2db1a9d2-1fa6-4d36-ae8a-a7f8e8a495f9?hub.mode=subscribe&hub.verify_token=v&hub.challenge=c",
      expect.objectContaining({ method: "GET", redirect: "error" }),
    );
  });

  it("keeps the legacy Meta callback path available", async () => {
    const { createMetaWebhookRelayRouter } = await import("../metaWebhookRelay");
    mockFetch.mockResolvedValue(new Response("legacy-challenge", { status: 200 }));
    const app = express();
    app.use("/api/webhooks/meta", createMetaWebhookRelayRouter());

    const response = await request(app).get("/api/webhooks/meta?hub.mode=subscribe&hub.challenge=c");

    expect(response.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledWith(
      "http://python.internal:8000/api/webhooks/meta?hub.mode=subscribe&hub.challenge=c",
      expect.objectContaining({ method: "GET" }),
    );
  });
});
