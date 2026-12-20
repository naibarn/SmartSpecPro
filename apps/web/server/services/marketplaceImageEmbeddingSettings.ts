import { getEffectiveVectorProviderConfig } from "./vectorProvider";

export const MARKETPLACE_IMAGE_EMBEDDING_MODEL = "@cf/google/embeddinggemma-2";

export async function getMarketplaceImageEmbeddingSettings(tenantId?: string) {
  const config = await getEffectiveVectorProviderConfig(
    tenantId ? { tenantId } : undefined,
  );
  return {
    enabled: config.marketplaceImageEmbeddingEnabled ?? false,
    model: config.marketplaceImageEmbeddingModel === MARKETPLACE_IMAGE_EMBEDDING_MODEL
      ? config.marketplaceImageEmbeddingModel
      : MARKETPLACE_IMAGE_EMBEDDING_MODEL,
  };
}

/** Keep legacy caption search active until an admin opts into native image indexing. */
export async function isMarketplaceImageEmbeddingEnabled(tenantId?: string): Promise<boolean> {
  return (await getMarketplaceImageEmbeddingSettings(tenantId)).enabled;
}
