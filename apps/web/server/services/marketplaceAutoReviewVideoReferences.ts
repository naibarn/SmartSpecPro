export function selectPrimaryMarketplaceProductVideoReference<T extends {
  role?: unknown;
  url?: unknown;
}>(references: readonly T[]): T | undefined {
  return references.find(reference =>
    (reference.role === "product" || reference.role === "product_angle") &&
    typeof reference.url === "string" &&
    reference.url.trim().length > 0
  );
}

export function buildMarketplaceProductVideoReferenceUrls(input: {
  startFrameUrl: string;
  productReferenceUrls: readonly string[];
  productVisible: boolean;
  maxReferenceImages: number;
}): string[] {
  const startFrameUrl = input.startFrameUrl.trim();
  if (!startFrameUrl) {
    throw new Error("STAGED_VIDEO_START_FRAME_REFERENCE_REQUIRED");
  }
  if (!Number.isFinite(input.maxReferenceImages) || input.maxReferenceImages < 1) {
    throw new Error("STAGED_VIDEO_START_FRAME_REFERENCE_UNSUPPORTED");
  }

  const productReferenceUrl = input.productReferenceUrls
    .map(url => url.trim())
    .find(Boolean);
  if (input.productVisible && !productReferenceUrl) {
    throw new Error("STAGED_ACTIVE_PRODUCT_REFERENCE_REQUIRED");
  }
  if (input.productVisible && input.maxReferenceImages < 2) {
    throw new Error(
      `STAGED_VIDEO_PRODUCT_REFERENCE_CAPACITY_INSUFFICIENT:${input.maxReferenceImages}`
    );
  }

  return input.productVisible
    ? [startFrameUrl, productReferenceUrl!]
    : [startFrameUrl];
}
