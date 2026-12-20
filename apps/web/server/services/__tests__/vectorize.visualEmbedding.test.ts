import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { getEffectiveVectorProviderConfig } from "../vectorProvider";
import {
  generateImageEmbeddingFromBuffer,
  generateMarketplaceTextEmbedding,
} from "../vectorize";

vi.mock("../vectorProvider", () => ({
  getEffectiveVectorProviderConfig: vi.fn().mockResolvedValue({}),
}));

describe("native marketplace image embeddings", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("sends image bytes to EmbeddingGemma 2 and validates its 768D result", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "test-account");
    vi.stubEnv("CLOUDFLARE_AI_API_KEY", "test-token");
    const imageBuffer = await sharp({
      create: {
        width: 2,
        height: 2,
        channels: 3,
        background: { r: 250, g: 245, b: 230 },
      },
    }).png().toBuffer();
    const embedding = Array.from({ length: 768 }, (_, index) => index / 768);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        success: true,
        result: { data: [{ embedding }] },
      }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );

    await expect(generateImageEmbeddingFromBuffer(imageBuffer, "tenant-1"))
      .resolves.toEqual(embedding);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.cloudflare.com/client/v4/accounts/test-account/ai/run/@cf/google/embeddinggemma-2",
      expect.objectContaining({ method: "POST" }),
    );
    const request = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(request.dimensions).toBe(768);
    expect(request.messages[0][0].content[0]).toMatchObject({
      type: "image_url",
      image_url: { url: expect.stringMatching(/^data:image\/jpeg;base64,/) },
    });
  });

  it("uses the saved Vector Database token for Workers AI when configured", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "env-account");
    vi.stubEnv("CLOUDFLARE_AI_API_KEY", "env-token");
    vi.mocked(getEffectiveVectorProviderConfig).mockResolvedValue({
      vectorizeAccountId: "saved-account",
      vectorizeApiToken: "saved-token",
    });
    const imageBuffer = await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 3,
        background: { r: 250, g: 245, b: 230 },
      },
    }).png().toBuffer();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        success: true,
        result: { data: [{ embedding: Array.from({ length: 768 }, () => 0.1) }] },
      }), { status: 200 }),
    );

    await generateImageEmbeddingFromBuffer(imageBuffer, "tenant-1");

    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://api.cloudflare.com/client/v4/accounts/saved-account/ai/run/@cf/google/embeddinggemma-2",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer saved-token" }),
      }),
    );
  });

  it("embeds marketplace text with the same configured multimodal model", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "test-account");
    vi.stubEnv("CLOUDFLARE_AI_API_KEY", "test-token");
    vi.mocked(getEffectiveVectorProviderConfig).mockResolvedValue({
      marketplaceImageEmbeddingEnabled: true,
      marketplaceImageEmbeddingModel: "@cf/google/embeddinggemma-2",
    });
    const embedding = Array.from({ length: 768 }, () => 0.12);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        success: true,
        result: { data: [{ embedding }] },
      }), { status: 200 }),
    );

    await expect(generateMarketplaceTextEmbedding("แก้วน้ำสำหรับเด็ก", "tenant-1"))
      .resolves.toEqual(embedding);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.cloudflare.com/client/v4/accounts/test-account/ai/run/@cf/google/embeddinggemma-2",
      expect.objectContaining({ method: "POST" }),
    );
    const request = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(request).toMatchObject({
      input: ["แก้วน้ำสำหรับเด็ก"],
      dimensions: 768,
    });
  });

  it("rejects malformed multimodal vectors", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "test-account");
    vi.stubEnv("CLOUDFLARE_AI_API_KEY", "test-token");
    const imageBuffer = await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 3,
        background: { r: 255, g: 255, b: 255 },
      },
    }).png().toBuffer();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        success: true,
        result: { data: [{ embedding: [0.1, 0.2] }] },
      }), { status: 200 }),
    );

    await expect(generateImageEmbeddingFromBuffer(imageBuffer, "tenant-1"))
      .rejects.toThrow("invalid 768-dimensional vector");
  });
});
