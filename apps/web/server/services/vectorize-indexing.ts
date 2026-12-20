/**
 * Vectorize indexing operations — upsert, delete, and batch management.
 *
 * Uses Cloudflare Vectorize REST API for vector storage.
 * Two indexes: docs-index (text documents) and images-index (gallery images).
 */
import {
  generateEmbedding,
  chunkDocument,
  generateImageEmbeddingFromBuffer,
  generateImageEmbeddingFromUrl,
  generateImageDescription,
  generateImageDescriptionFromBuffer,
} from "./vectorize";
import {
  dispatchVectorOperation,
  getEffectiveVectorProviderConfig,
  type VectorEntry,
  type VectorProviderConfig,
} from "./vectorProvider";
import {
  toVectorizeSafeId,
  vectorizeNamespaceForTenant,
  vectorizeVisualImageNamespaceForTenant,
} from "./vectorizeContract";

const BATCH_SIZE = 1000;

function resolveKnowledgeIndex(config: VectorProviderConfig): string {
  return (
    config.vectorizeKnowledgeIndexName?.trim() ||
    config.vectorizeIndexName?.trim() ||
    process.env.VECTORIZE_KNOWLEDGE_INDEX?.trim() ||
    process.env.VECTORIZE_LIBRARY_INDEX?.trim() ||
    "smartaihub-knowledge-v1"
  );
}

function resolveMediaIndex(config: VectorProviderConfig): string {
  return (
    config.vectorizeMediaIndexName?.trim() ||
    process.env.VECTORIZE_MEDIA_INDEX?.trim() ||
    "smartaihub-media-v1"
  );
}

export interface VectorizeMutationEvidence {
  mutationIds: string[];
  vectorCount: number;
}

/**
 * Index a text document by chunking, embedding, and upserting to the active vector provider.
 */
export async function indexDocument(params: {
  id: string;
  text: string;
  tenantId: string;
  title: string;
  type: string;
  sourceUrl: string;
}): Promise<VectorizeMutationEvidence> {
  const chunks = chunkDocument(params.text);
  const vectors: VectorEntry[] = [];
  const providerConfig = await getEffectiveVectorProviderConfig({
    tenantId: params.tenantId,
  });
  const indexName = resolveKnowledgeIndex(providerConfig);
  const namespace = vectorizeNamespaceForTenant(params.tenantId);

  for (let i = 0; i < chunks.length; i++) {
    const embedding = await generateEmbedding(chunks[i], params.tenantId);
    vectors.push({
      id: toVectorizeSafeId(`${params.id}-chunk-${i}`),
      values: embedding,
      namespace,
      metadata: {
        tenantId: params.tenantId,
        type: params.type,
        sourceId: params.id,
        chunkIndex: i,
        createdAt: Date.now(),
        title: params.title,
        sourceUrl: params.sourceUrl,
      },
    });
  }

  // Batch upsert
  const mutationIds: string[] = [];
  for (let i = 0; i < vectors.length; i += BATCH_SIZE) {
    const result = await dispatchVectorOperation({
      operation: "index",
      indexName,
      vectors: vectors.slice(i, i + BATCH_SIZE),
      providerConfig,
    });
    if ("mutationId" in result && result.mutationId)
      mutationIds.push(result.mutationId);
  }
  return { mutationIds, vectorCount: vectors.length };
}

/**
 * Index a gallery image by generating a description, embedding it, and upserting.
 */
export async function indexImage(params: {
  id: string;
  imageUrl: string;
  tenantId: string;
  filename: string;
  type?: string;
  metadata?: Record<string, string | number | boolean | undefined>;
}): Promise<VectorizeMutationEvidence> {
  const description = await generateImageDescription(params.imageUrl, params.tenantId);
  return indexImageDescription({
    id: params.id,
    description,
    imageUrl: params.imageUrl,
    tenantId: params.tenantId,
    filename: params.filename,
    type: params.type,
    metadata: params.metadata,
  });
}

export async function indexImageBuffer(params: {
  id: string;
  imageBuffer: Buffer | Uint8Array;
  imageUrl: string;
  tenantId: string;
  filename: string;
  type?: string;
  metadata?: Record<string, string | number | boolean | undefined>;
}) {
  const description = await generateImageDescriptionFromBuffer(
    params.imageBuffer,
    params.tenantId,
  );
  return indexImageDescription({
    id: params.id,
    description,
    imageUrl: params.imageUrl,
    tenantId: params.tenantId,
    filename: params.filename,
    type: params.type,
    metadata: params.metadata,
  });
}

export async function indexImageEmbeddingBuffer(params: {
  id: string;
  imageBuffer: Buffer | Uint8Array;
  imageUrl: string;
  tenantId: string;
  filename: string;
  type?: string;
  metadata?: Record<string, string | number | boolean | undefined>;
}): Promise<VectorizeMutationEvidence> {
  const embedding = await generateImageEmbeddingFromBuffer(
    params.imageBuffer,
    params.tenantId,
  );
  return writeNativeImageEmbedding(params, embedding);
}

export async function indexImageEmbedding(params: {
  id: string;
  imageUrl: string;
  tenantId: string;
  filename: string;
  type?: string;
  metadata?: Record<string, string | number | boolean | undefined>;
}): Promise<VectorizeMutationEvidence> {
  const embedding = await generateImageEmbeddingFromUrl(
    params.imageUrl,
    params.tenantId,
  );
  return writeNativeImageEmbedding(params, embedding);
}

async function writeNativeImageEmbedding(
  params: {
    id: string;
    imageUrl: string;
    tenantId: string;
    filename: string;
    type?: string;
    metadata?: Record<string, string | number | boolean | undefined>;
  },
  embedding: number[],
): Promise<VectorizeMutationEvidence> {
  const providerConfig = await getEffectiveVectorProviderConfig({
    tenantId: params.tenantId,
  });
  const indexName = resolveMediaIndex(providerConfig);
  const namespace = vectorizeVisualImageNamespaceForTenant(params.tenantId);
  const result = await dispatchVectorOperation({
    operation: "index",
    indexName,
    vectors: [{
      id: toVectorizeSafeId(params.id),
      values: embedding,
      namespace,
      metadata: {
        ...params.metadata,
        tenantId: params.tenantId,
        type: params.type ?? "image",
        sourceId: params.id,
        createdAt: Date.now(),
        title: params.filename,
        sourceUrl: params.imageUrl,
      },
    }],
    providerConfig,
  });
  return {
    mutationIds: "mutationId" in result && result.mutationId ? [result.mutationId] : [],
    vectorCount: 1,
  };
}

async function indexImageDescription(params: {
  id: string;
  description: string;
  imageUrl: string;
  tenantId: string;
  filename: string;
  type?: string;
  metadata?: Record<string, string | number | boolean | undefined>;
}) {
  const searchableText = [
    params.filename,
    params.description,
    params.metadata?.productName,
    params.metadata?.productDescription,
    params.metadata?.platform,
    params.metadata?.imageKind,
  ]
    .filter(Boolean)
    .join("\n");
  const embedding = await generateEmbedding(searchableText, params.tenantId);
  const providerConfig = await getEffectiveVectorProviderConfig({
    tenantId: params.tenantId,
  });
  const indexName = resolveMediaIndex(providerConfig);
  const namespace = vectorizeNamespaceForTenant(params.tenantId);

  const result = await dispatchVectorOperation({
    operation: "index",
    indexName,
    vectors: [
      {
        id: toVectorizeSafeId(params.id),
        values: embedding,
        namespace,
        metadata: {
          ...params.metadata,
          tenantId: params.tenantId,
          type: params.type ?? "image",
          sourceId: params.id,
          createdAt: Date.now(),
          title: params.filename,
          sourceUrl: params.imageUrl,
          description: params.description,
        },
      },
    ],
    providerConfig,
  });
  return {
    mutationIds:
      "mutationId" in result && result.mutationId ? [result.mutationId] : [],
    vectorCount: 1,
  };
}

/**
 * Remove a vector by ID from the specified index.
 */
export async function removeVector(indexName: string, id: string) {
  const providerConfig = await getEffectiveVectorProviderConfig();
  await dispatchVectorOperation({
    operation: "delete",
    indexName,
    ids: [toVectorizeSafeId(id)],
    providerConfig,
  });
}

/**
 * Remove all chunk vectors for a document from the docs index.
 * Documents are stored as {id}-chunk-0, {id}-chunk-1, etc.
 */
export async function removeDocument(id: string, maxChunks = 100) {
  const chunkIds = Array.from({ length: maxChunks }, (_, i) =>
    toVectorizeSafeId(`${id}-chunk-${i}`)
  );
  const providerConfig = await getEffectiveVectorProviderConfig();
  const indexName = resolveKnowledgeIndex(providerConfig);
  await dispatchVectorOperation({
    operation: "delete",
    indexName,
    ids: chunkIds,
    providerConfig,
  });
}
