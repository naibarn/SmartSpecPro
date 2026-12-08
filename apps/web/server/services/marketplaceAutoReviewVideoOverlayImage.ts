import sharp from "sharp";

const OVERLAY_WIDTH = 1080;
const OVERLAY_HEIGHT = 1920;
const TRANSPARENT_TOP_HEIGHT = 1080;
const MAX_SOURCE_IMAGE_BYTES = 10 * 1024 * 1024;

/** Normalize generated artwork to a vertical overlay and guarantee the upper
 * 56.25% of the PNG is truly transparent so the video remains visible there. */
export async function prepareMarketplaceAutoReviewVideoOverlayPng(
  source: Buffer | Uint8Array,
): Promise<Buffer> {
  const input = Buffer.isBuffer(source) ? source : Buffer.from(source);
  if (!input.length || input.length > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error("VIDEO_AD_OVERLAY_IMAGE_SIZE_INVALID");
  }

  let resized: { data: Buffer; info: sharp.OutputInfo };
  try {
    resized = await sharp(input, { failOn: "error" })
      .rotate()
      .resize(OVERLAY_WIDTH, OVERLAY_HEIGHT, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new Error("VIDEO_AD_OVERLAY_IMAGE_INVALID");
  }

  if (
    resized.info.width !== OVERLAY_WIDTH ||
    resized.info.height !== OVERLAY_HEIGHT ||
    resized.info.channels !== 4
  ) {
    throw new Error("VIDEO_AD_OVERLAY_IMAGE_INVALID");
  }

  for (let y = 0; y < TRANSPARENT_TOP_HEIGHT; y += 1) {
    const rowOffset = y * OVERLAY_WIDTH * 4;
    for (let x = 0; x < OVERLAY_WIDTH; x += 1) {
      resized.data[rowOffset + x * 4 + 3] = 0;
    }
  }

  return sharp(resized.data, {
    raw: {
      width: OVERLAY_WIDTH,
      height: OVERLAY_HEIGHT,
      channels: 4,
    },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();
}
