/**
 * Tests for embedding generation and document chunking.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import sharp from "sharp";

// Mock the global fetch
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);
const { mockGetEffectiveVectorProviderConfig } = vi.hoisted(() => ({
  mockGetEffectiveVectorProviderConfig: vi.fn(),
}));
vi.mock("../services/vectorProvider", () => ({
  getEffectiveVectorProviderConfig: mockGetEffectiveVectorProviderConfig,
}));

// Mock environment
vi.stubEnv("CLOUDFLARE_AI_API_KEY", "test-api-key");
vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "test-account-id");

// Mock fetch for Workers AI API calls
beforeEach(() => {
  vi.clearAllMocks();
  mockGetEffectiveVectorProviderConfig.mockReset();
  vi.stubEnv("CLOUDFLARE_AI_API_KEY", "test-api-key");
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "test-account-id");
  vi.stubEnv("CF_ACCOUNT_ID", "");
});

async function createTestImage() {
  return sharp({
    create: { width: 2, height: 2, channels: 3, background: "white" },
  }).png().toBuffer();
}

function visionResponse(description: string) {
  return {
    ok: true,
    json: async () => ({
      result: { choices: [{ message: { content: description } }] },
      success: true,
    }),
  };
}

// Import after mocks
const {
  chunkDocument,
  generateEmbedding,
  generateImageDescription,
  generateImageDescriptionFromBuffer,
  generateSpec229DenseEvaluationEmbedding,
  generateSpec229DenseEvaluationEmbeddings,
} =
  await import("../services/vectorize");

describe("Embedding Generation", () => {
  it("chunks documents into ~500 token segments", () => {
    // ~2000 chars per chunk, with 200 char overlap
    const longText = "a".repeat(5000);
    const chunks = chunkDocument(longText);

    // With 2000 char chunks and 200 overlap, 5000 chars produces ~3 chunks
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks.length).toBeLessThanOrEqual(4);
    // Each chunk should be <= 2000 characters
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(2000);
    }
  });

  it("returns single chunk for short documents", () => {
    const shortText = "Hello, this is a short document.";
    const chunks = chunkDocument(shortText);
    expect(chunks.length).toBe(1);
    expect(chunks[0]).toBe(shortText);
  });

  it("generates 768-dimension embeddings from text", async () => {
    const mockEmbedding = Array.from({ length: 768 }, () => Math.random());
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        result: { data: [mockEmbedding] },
        success: true,
      }),
    });

    const result = await generateEmbedding("test text");
    expect(result).toHaveLength(768);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("generates the isolated SPEC-229 BGE-M3 1024D profile", async () => {
    const mockEmbedding = Array.from({ length: 1024 }, () => 0.1);
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ result: { data: [mockEmbedding] }, success: true }),
    });

    const result = await generateSpec229DenseEvaluationEmbedding("Thai retrieval query");

    expect(result).toHaveLength(1024);
    expect(String(mockFetch.mock.calls[0][0])).toContain("/@cf/baai/bge-m3");
  });

  it("rejects profile B output whose dimension differs from the SPEC", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ result: { data: [[0.1, 0.2]] }, success: true }),
    });

    await expect(generateSpec229DenseEvaluationEmbedding("invalid shape"))
      .rejects.toThrow(/invalid 1024-dimensional/);
  });

  it("batches profile B inputs with explicitly injected evaluation credentials", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        result: { data: [Array(1024).fill(0.1), Array(1024).fill(0.2)] },
        success: true,
      }),
    });

    const result = await generateSpec229DenseEvaluationEmbeddings(
      ["one", "two"],
      { accountId: "eval-account", apiKey: "eval-api-key" },
    );

    expect(result).toHaveLength(2);
    expect(result[0]).toHaveLength(1024);
    expect(String(mockFetch.mock.calls[0][0])).toContain("eval-account/ai/run/@cf/baai/bge-m3");
    expect(mockFetch.mock.calls[0][1]?.headers).toMatchObject({
      Authorization: "Bearer eval-api-key",
    });
  });

  it("generates image descriptions via vision model", async () => {
    const image = await createTestImage();
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => image.buffer.slice(
          image.byteOffset,
          image.byteOffset + image.byteLength,
        ),
      })
      .mockResolvedValueOnce(visionResponse("A product image with visible packaging."));

    const desc = await generateImageDescription("https://example.com/img.png");
    expect(desc).toBeTruthy();
    expect(typeof desc).toBe("string");
    expect(desc.length).toBeGreaterThan(0);
    expect(String(mockFetch.mock.calls[1][0])).toContain("/@cf/qwen/qwen3.8-27b");
    const requestBody = JSON.parse(String(mockFetch.mock.calls[1][1]?.body));
    expect(requestBody.messages[1].content[0].text).toContain("main subject");
    expect(requestBody.messages[1].content[1].image_url.url).toContain("data:image/jpeg;base64,");
  });

  it("uses the stored Vectorize account and token when runtime AI env vars are absent", async () => {
    vi.stubEnv("CLOUDFLARE_AI_API_KEY", "");
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "");
    vi.stubEnv("CF_ACCOUNT_ID", "");
    mockGetEffectiveVectorProviderConfig.mockResolvedValue({
      vectorizeAccountId: "stored-account-id",
      vectorizeApiToken: "stored-vectorize-token",
    });
    const image = await createTestImage();
    mockFetch
      .mockResolvedValueOnce(visionResponse("Pink bottle of body wash"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ result: { data: [Array(768).fill(0.1)] }, success: true }),
      });

    const description = await generateImageDescriptionFromBuffer(
      image,
      "tenant-1",
    );

    expect(description).toBe("Pink bottle of body wash");
    expect(String(mockFetch.mock.calls[0][0])).toContain(
      "/accounts/stored-account-id/ai/run/",
    );
    expect(mockFetch.mock.calls[0][1]?.headers).toMatchObject({
      Authorization: "Bearer stored-vectorize-token",
    });
    const visionBody = JSON.parse(String(mockFetch.mock.calls[0][1]?.body));
    expect(visionBody.messages[1].content[0].text).toContain("Ignore people, rooms, counters");
    expect(visionBody.messages[1].content[1].image_url.url).toContain("data:image/jpeg;base64,");

    const embedding = await generateEmbedding("Pink body wash", "tenant-1");
    expect(embedding).toHaveLength(768);
    expect(String(mockFetch.mock.calls[1][0])).toContain(
      "/accounts/stored-account-id/ai/run/",
    );
    expect(mockFetch.mock.calls[1][1]?.headers).toMatchObject({
      Authorization: "Bearer stored-vectorize-token",
    });
    expect(mockGetEffectiveVectorProviderConfig).toHaveBeenCalledWith({
      tenantId: "tenant-1",
    });
    expect(mockGetEffectiveVectorProviderConfig).toHaveBeenCalledTimes(2);
  });

  it("rejects empty vision model output", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ result: { choices: [{ message: { content: " " } }] }, success: true }),
    });

    await expect(generateImageDescriptionFromBuffer(await createTestImage()))
      .rejects.toThrow(/invalid description/);
  });

  it("throws on API error", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
    });

    await expect(generateEmbedding("test")).rejects.toThrow();
  });

  it("rejects a successful provider response with the wrong vector contract", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        result: { data: [[0.1, 0.2]] },
        success: true,
      }),
    });

    await expect(generateEmbedding("wrong dimension")).rejects.toThrow(/768-dimensional/);
  });

  it("rejects Workers AI responses when the account is not configured", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "");
    vi.stubEnv("CF_ACCOUNT_ID", "");
    vi.stubEnv("CLOUDFLARE_AI_API_KEY", "");
    mockGetEffectiveVectorProviderConfig.mockResolvedValueOnce({});
    await expect(generateEmbedding("missing account")).rejects.toThrow(/CLOUDFLARE_ACCOUNT_ID/);
  });
});
