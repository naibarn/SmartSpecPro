import { and, eq } from "drizzle-orm";
import { getDb } from "../db";
import { systemSettings } from "../../drizzle/schema";

export const MARKETPLACE_CAPTURE_SETTINGS_CATEGORY = "marketplace_capture";
export const MARKETPLACE_IMAGE_EMBEDDING_KEY = "image_embedding_enabled";

/** Keep legacy search active until an admin opts into native image indexing. */
export async function isMarketplaceImageEmbeddingEnabled(): Promise<boolean> {
  const db = getDb();
  const [row] = await db.select({ value: systemSettings.value })
    .from(systemSettings)
    .where(and(
      eq(systemSettings.category, MARKETPLACE_CAPTURE_SETTINGS_CATEGORY),
      eq(systemSettings.key, MARKETPLACE_IMAGE_EMBEDDING_KEY),
    ))
    .limit(1);
  return row?.value === "true";
}
