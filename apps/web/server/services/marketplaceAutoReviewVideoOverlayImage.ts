import sharp from "sharp";

const OVERLAY_WIDTH = 1080;
const OVERLAY_HEIGHT = 1920;
const MAX_ART_HEIGHT = Math.round(OVERLAY_HEIGHT * 0.3);
const MAX_SOURCE_IMAGE_BYTES = 10 * 1024 * 1024;
const MIN_TRANSPARENT_ART_AREA_RATIO = 0.15;
const MIN_TRANSPARENT_CANVAS_AREA_RATIO = 0.65;

/** Keep the generated ad artwork genuinely transparent and compact at the
 * bottom of the vertical video canvas. */
export async function prepareMarketplaceAutoReviewVideoOverlayPng(
  source: Buffer | Uint8Array,
): Promise<Buffer> {
  const input = Buffer.isBuffer(source) ? source : Buffer.from(source);
  if (!input.length || input.length > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error("VIDEO_AD_OVERLAY_IMAGE_SIZE_INVALID");
  }

  let sourceHasAlpha = false;
  try {
    sourceHasAlpha = (await sharp(input, { failOn: "error" }).metadata()).hasAlpha === true;
  } catch {
    throw new Error("VIDEO_AD_OVERLAY_IMAGE_INVALID");
  }
  if (!sourceHasAlpha) {
    throw new Error("VIDEO_AD_OVERLAY_ALPHA_MISSING");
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

  let minX = OVERLAY_WIDTH;
  let minY = OVERLAY_HEIGHT;
  let maxX = -1;
  let maxY = -1;
  let transparentCanvasPixels = 0;
  for (let y = 0; y < OVERLAY_HEIGHT; y += 1) {
    const rowOffset = y * OVERLAY_WIDTH * 4;
    for (let x = 0; x < OVERLAY_WIDTH; x += 1) {
      const alphaOffset = rowOffset + x * 4 + 3;
      if (resized.data[alphaOffset] <= 8) {
        resized.data[alphaOffset] = 0;
        transparentCanvasPixels += 1;
      } else {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  if (transparentCanvasPixels / (OVERLAY_WIDTH * OVERLAY_HEIGHT) < MIN_TRANSPARENT_CANVAS_AREA_RATIO) {
    throw new Error("VIDEO_AD_OVERLAY_BACKGROUND_NOT_TRANSPARENT");
  }
  if (maxX < minX || maxY < minY) {
    throw new Error("VIDEO_AD_OVERLAY_ARTWORK_EMPTY");
  }

  const artWidth = maxX - minX + 1;
  const artHeight = maxY - minY + 1;
  let transparentPixels = 0;
  for (let y = minY; y <= maxY; y += 1) {
    const rowOffset = y * OVERLAY_WIDTH * 4;
    for (let x = minX; x <= maxX; x += 1) {
      if (resized.data[rowOffset + x * 4 + 3] === 0) {
        transparentPixels += 1;
      }
    }
  }
  if (transparentPixels / (artWidth * artHeight) < MIN_TRANSPARENT_ART_AREA_RATIO) {
    throw new Error("VIDEO_AD_OVERLAY_BACKGROUND_NOT_TRANSPARENT");
  }

  const artwork = await sharp(resized.data, {
    raw: {
      width: OVERLAY_WIDTH,
      height: OVERLAY_HEIGHT,
      channels: 4,
    },
  })
    .extract({ left: minX, top: minY, width: artWidth, height: artHeight })
    .resize(OVERLAY_WIDTH, MAX_ART_HEIGHT, {
      fit: "inside",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png({ compressionLevel: 9 })
    .toBuffer();

  return sharp({
    create: {
      width: OVERLAY_WIDTH,
      height: OVERLAY_HEIGHT,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: artwork, gravity: "south" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}
