/**
 * Embedding generation service using Cloudflare Workers AI.
 *
 * Provides text embedding generation (768-dim via bge-base-en-v1.5),
 * document chunking, and image description via vision model.
 */

import { VECTORIZE_EMBEDDING_DIMENSIONS } from "./vectorizeContract";
import { getEffectiveVectorProviderConfig } from "./vectorProvider";
import { getMarketplaceImageEmbeddingSettings } from "./marketplaceImageEmbeddingSettings";
import sharp from "sharp";

const EMBEDDING_MODEL = "@cf/baai/bge-base-en-v1.5";
const SPEC229_DENSE_EVAL_MODEL = "@cf/baai/bge-m3";
const VISION_MODEL = "@cf/qwen/qwen3.8-27b";
const CHUNK_SIZE = 2000; // ~500 tokens
const CHUNK_OVERLAP = 200;

type WorkersAiCredentials = { accountId: string; apiKey: string };

function getWorkersAiUrl(model: string, accountId: string): string {
  if (!accountId) throw new Error("CLOUDFLARE_ACCOUNT_ID not set");
  return `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;
}

async function getWorkersAiCredentials(tenantId?: string): Promise<WorkersAiCredentials> {
  const envAccountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
    || process.env.CF_ACCOUNT_ID?.trim();
  const envApiKey = process.env.CLOUDFLARE_AI_API_KEY?.trim();
  let config: Awaited<ReturnType<typeof getEffectiveVectorProviderConfig>> = {};
  try {
    config = await getEffectiveVectorProviderConfig(
      tenantId ? { tenantId } : undefined,
    );
  } catch (error) {
    if (!envAccountId || !envApiKey) throw error;
  }
  const accountId = config.vectorizeAccountId?.trim() || envAccountId;
  // Admin Vector Database settings are authoritative for both Vectorize and
  // Workers AI. Environment credentials remain a bootstrap fallback.
  const apiKey = config.vectorizeApiToken?.trim() || envApiKey;
  if (!accountId) throw new Error("CLOUDFLARE_ACCOUNT_ID not set");
  if (!apiKey) throw new Error("CLOUDFLARE_AI_API_KEY not set");
  return { accountId, apiKey };
}

/**
 * Split text into overlapping chunks of ~2000 characters (~500 tokens).
 */
export function chunkDocument(text: string): string[] {
  if (text.length <= CHUNK_SIZE) {
    return [text];
  }

  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += CHUNK_SIZE - CHUNK_OVERLAP) {
    chunks.push(text.slice(i, i + CHUNK_SIZE));
  }
  return chunks;
}

/**
 * Generate a 768-dimension embedding vector from text using Workers AI.
 */
export async function generateEmbedding(text: string, tenantId?: string): Promise<number[]> {
  return generateEmbeddingForProfile(text, EMBEDDING_MODEL, VECTORIZE_EMBEDDING_DIMENSIONS, tenantId);
}

/** Generate text in the same multimodal space used by Marketplace image search. */
export async function generateMarketplaceTextEmbedding(
  text: string,
  tenantId?: string,
): Promise<number[]> {
  const settings = await getMarketplaceImageEmbeddingSettings(tenantId);
  const credentials = await getWorkersAiCredentials(tenantId);
  const response = await fetch(getWorkersAiUrl(settings.model, credentials.accountId), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${credentials.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ input: [text], dimensions: VECTORIZE_EMBEDDING_DIMENSIONS }),
  });
  if (!response.ok) {
    throw new Error(`Workers AI text embedding failed: ${response.status} ${response.statusText}`);
  }
  const data = await response.json() as {
    result?: { data?: Array<{ embedding?: unknown }> };
    success?: boolean;
  };
  const embedding = data.result?.data?.[0]?.embedding;
  if (
    data.success === false
    || !Array.isArray(embedding)
    || embedding.length !== VECTORIZE_EMBEDDING_DIMENSIONS
    || embedding.some(value => typeof value !== "number" || !Number.isFinite(value))
  ) {
    throw new Error(`Workers AI text embedding returned an invalid ${VECTORIZE_EMBEDDING_DIMENSIONS}-dimensional vector`);
  }
  return embedding as number[];
}

/**
 * Generate the SPEC-229 comparison profile B vector. It is deliberately
 * separate from the production 768D helper and rejects any output that does
 * not match the SPEC's pinned 1024D contract.
 */
export async function generateSpec229DenseEvaluationEmbedding(
  text: string,
  credentials?: { accountId: string; apiKey: string },
): Promise<number[]> {
  const [vector] = await generateSpec229DenseEvaluationEmbeddings([text], credentials);
  return vector;
}

export async function generateSpec229DenseEvaluationEmbeddings(
  texts: string[],
  credentials?: { accountId: string; apiKey: string },
): Promise<number[][]> {
  if (texts.length === 0 || texts.some(text => !text.trim())) {
    throw new Error("SPEC-229 profile B embedding input must be non-empty");
  }
  return generateEmbeddingBatchForProfile(texts, SPEC229_DENSE_EVAL_MODEL, 1024, credentials);
}

async function generateEmbeddingForProfile(
  text: string,
  model: string,
  dimensions: number,
  tenantId?: string,
): Promise<number[]> {
  const [vector] = await generateEmbeddingBatchForProfile([text], model, dimensions, undefined, tenantId);
  return vector;
}

async function generateEmbeddingBatchForProfile(
  texts: string[],
  model: string,
  dimensions: number,
  credentials?: WorkersAiCredentials,
  tenantId?: string,
): Promise<number[][]> {
  const resolvedCredentials = credentials ?? await getWorkersAiCredentials(tenantId);
  const response = await fetch(getWorkersAiUrl(model, resolvedCredentials.accountId), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resolvedCredentials.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text: texts }),
  });

  if (!response.ok) {
    throw new Error(
      `Workers AI embedding failed: ${response.status} ${response.statusText}`,
    );
  }

  const data = (await response.json()) as {
    result?: { data?: unknown };
    success: boolean;
  };
  const vectors = data.result?.data;
  if (
    data.success === false
    || !Array.isArray(vectors)
    || vectors.length !== texts.length
    || vectors.some(vector =>
      !Array.isArray(vector)
      || vector.length !== dimensions
      || vector.some((value) => typeof value !== "number" || !Number.isFinite(value))
    )
  ) {
    throw new Error(`Workers AI embedding returned an invalid ${dimensions}-dimensional vector`);
  }
  return vectors as number[][];
}

/**
 * Generate a text description of an image using Workers AI vision model.
 */
export async function generateImageDescription(
  imageUrl: string,
  tenantId?: string,
): Promise<string> {
  // Fetch image bytes
  const imgResponse = await fetch(imageUrl);
  if (!imgResponse.ok) {
    throw new Error(`Failed to fetch image: ${imgResponse.status}`);
  }
  const imageBuffer = await imgResponse.arrayBuffer();
  return describeImageForMatching(new Uint8Array(imageBuffer), tenantId,
    "Describe the main subject of this image in 1-2 concise sentences.");
}

export async function generateImageDescriptionFromBuffer(
  imageBuffer: Buffer | Uint8Array,
  tenantId?: string,
): Promise<string> {
  return describeImageForMatching(imageBuffer,
    tenantId,
    "For product matching, describe the visible product itself: package shape, dominant colors, container type, label text or brand if readable, and product type. Ignore people, rooms, counters, and other background details. If the product is small, focus on its visible packaging. Use one concise sentence.");
}

/** Generate a native multimodal image embedding for visual similarity search. */
export async function generateImageEmbeddingFromBuffer(
  imageBuffer: Buffer | Uint8Array,
  tenantId?: string,
): Promise<number[]> {
  const settings = await getMarketplaceImageEmbeddingSettings(tenantId);
  if (!imageBuffer.byteLength) throw new Error("Image embedding input is empty");
  const jpeg = await sharp(Buffer.from(imageBuffer), {
    animated: false,
    limitInputPixels: 40_000_000,
  })
    .rotate()
    .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
  const imageDataUrl = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  const credentials = await getWorkersAiCredentials(tenantId);
  const response = await fetch(
    getWorkersAiUrl(settings.model, credentials.accountId),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [[{
          role: "user",
          content: [{
            type: "image_url",
            image_url: { url: imageDataUrl },
          }],
        }]],
        dimensions: VECTORIZE_EMBEDDING_DIMENSIONS,
      }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Workers AI image embedding failed: ${response.status} ${response.statusText}`,
    );
  }
  const data = await response.json() as {
    result?: { data?: Array<{ embedding?: unknown }> };
    success?: boolean;
  };
  const embedding = data.result?.data?.[0]?.embedding;
  if (
    data.success === false
    || !Array.isArray(embedding)
    || embedding.length !== VECTORIZE_EMBEDDING_DIMENSIONS
    || embedding.some(value => typeof value !== "number" || !Number.isFinite(value))
  ) {
    throw new Error(
      `Workers AI image embedding returned an invalid ${VECTORIZE_EMBEDDING_DIMENSIONS}-dimensional vector`,
    );
  }
  return embedding as number[];
}

export async function generateImageEmbeddingFromUrl(
  imageUrl: string,
  tenantId?: string,
): Promise<number[]> {
  const response = await fetch(imageUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch image: ${response.status}`);
  }
  return generateImageEmbeddingFromBuffer(
    new Uint8Array(await response.arrayBuffer()),
    tenantId,
  );
}

async function describeImageForMatching(
  imageBuffer: Buffer | Uint8Array,
  tenantId: string | undefined,
  prompt: string,
): Promise<string> {
  const jpeg = await sharp(Buffer.from(imageBuffer), {
    animated: false,
    limitInputPixels: 40_000_000,
  })
    .rotate()
    .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
  const imageDataUrl = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  const credentials = await getWorkersAiCredentials(tenantId);

  const response = await fetch(getWorkersAiUrl(VISION_MODEL, credentials.accountId), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${credentials.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messages: [
        {
          role: "system",
          content: "Describe images for visual product matching. Focus on visible packaging and product attributes; ignore unrelated background details. Do not guess unreadable brand or label text.",
        },
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: imageDataUrl } },
          ],
        },
      ],
      max_tokens: 180,
      temperature: 0.2,
      reasoning_effort: "low",
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Workers AI vision failed: ${response.status} ${response.statusText}`,
    );
  }

  const data = (await response.json()) as {
    result?: {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    success: boolean;
  };
  const description = data.result?.choices?.[0]?.message?.content;
  if (data.success === false || typeof description !== "string" || !description.trim()) {
    throw new Error("Workers AI vision returned an invalid description");
  }
  return description.trim();
}
