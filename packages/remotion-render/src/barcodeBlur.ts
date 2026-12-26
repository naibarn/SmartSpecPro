import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from "@zxing/library";
import {
  closeSync,
  mkdtempSync,
  openSync,
  readSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";

import type { FfmpegRunner } from "./ffmpegUtil";

const BARCODE_SCAN_WIDTH = 640;
const BARCODE_SCAN_MAX_FRAMES = 240;
const LINEAR_BARCODE_FORMATS = [
  BarcodeFormat.CODABAR,
  BarcodeFormat.CODE_39,
  BarcodeFormat.CODE_93,
  BarcodeFormat.CODE_128,
  BarcodeFormat.AZTEC,
  BarcodeFormat.DATA_MATRIX,
  BarcodeFormat.EAN_8,
  BarcodeFormat.EAN_13,
  BarcodeFormat.ITF,
  BarcodeFormat.PDF_417,
  BarcodeFormat.QR_CODE,
  BarcodeFormat.RSS_14,
  BarcodeFormat.RSS_EXPANDED,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
];

interface BarcodeRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  startSec: number;
  endSec: number;
  lastSeenSec: number;
}

interface BarcodeBlurPassInput {
  ffmpeg: FfmpegRunner;
  inputPath: string;
  outputPath: string;
  workspaceDir: string;
  width: number;
  height: number;
  durationSec: number;
}

/**
 * Find visible retail barcodes and QR codes in sampled frames and blur their
 * boxes for the matching portions of the final video. Decoded contents are
 * deliberately discarded and never persisted or logged.
 */
export async function applyBarcodeBlurPass(
  input: BarcodeBlurPassInput,
): Promise<{ detectedRegions: number; outputPath: string | null }> {
  if (
    !Number.isSafeInteger(input.width) || input.width < 2 ||
    !Number.isSafeInteger(input.height) || input.height < 2 ||
    !Number.isFinite(input.durationSec) || input.durationSec <= 0
  ) {
    throw new Error("Barcode blur needs valid final video dimensions and duration");
  }

  const scanWidth = Math.min(BARCODE_SCAN_WIDTH, input.width);
  const scanHeight = Math.max(
    2,
    Math.round((input.height * scanWidth) / input.width / 2) * 2,
  );
  const frameBytes = scanWidth * scanHeight;
  const sampleFps = Math.min(2, BARCODE_SCAN_MAX_FRAMES / input.durationSec);
  const sampleFpsText = sampleFps.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  const scanDirectory = mkdtempSync(join(input.workspaceDir, "barcode-scan-"));
  const rawFramesPath = join(scanDirectory, "frames.gray");
  const regions: BarcodeRegion[] = [];
  const reader = new MultiFormatReader();
  reader.setHints(new Map<DecodeHintType, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, LINEAR_BARCODE_FORMATS],
    [DecodeHintType.TRY_HARDER, true],
  ]));

  try {
    const scanResult = await input.ffmpeg([
      "-y",
      "-i", input.inputPath,
      "-an",
      "-sn",
      "-dn",
      "-vf", `fps=${sampleFpsText},scale=${scanWidth}:${scanHeight}:flags=area`,
      "-vsync", "0",
      "-frames:v", String(BARCODE_SCAN_MAX_FRAMES),
      "-pix_fmt", "gray",
      "-f", "rawvideo",
      rawFramesPath,
    ]);
    if (scanResult.code !== 0) {
      throw new Error(
        `Barcode frame scan exited with code ${scanResult.code}: ${scanResult.stderr.slice(-1_000)}`,
      );
    }

    const descriptor = openSync(rawFramesPath, "r");
    try {
      const frame = Buffer.allocUnsafe(frameBytes);
      let frameIndex = 0;
      while (frameIndex < BARCODE_SCAN_MAX_FRAMES) {
        let bytesRead = 0;
        while (bytesRead < frameBytes) {
          const count = readSync(
            descriptor,
            frame,
            bytesRead,
            frameBytes - bytesRead,
            null,
          );
          if (count === 0) break;
          bytesRead += count;
        }
        if (bytesRead !== frameBytes) break;

        const timestampSec = frameIndex / sampleFps;
        frameIndex += 1;
        const luminance = new Uint8ClampedArray(
          frame.buffer,
          frame.byteOffset,
          frameBytes,
        );
        try {
          const bitmap = new BinaryBitmap(
            new HybridBinarizer(
              new RGBLuminanceSource(luminance, scanWidth, scanHeight),
            ),
          );
          const result = reader.decodeWithState(bitmap);
          const points = result.getResultPoints().filter(point =>
            Number.isFinite(point.getX()) && Number.isFinite(point.getY()),
          );
          const bounds = barcodeBoundsFromPoints(
            points,
            scanWidth,
            scanHeight,
            result.getBarcodeFormat(),
          );
          if (bounds) {
            const fullFrameBounds = {
              x: bounds.x * (input.width / scanWidth),
              y: bounds.y * (input.height / scanHeight),
              width: bounds.width * (input.width / scanWidth),
              height: bounds.height * (input.height / scanHeight),
            };
            addDetection(regions, fullFrameBounds, timestampSec, input.durationSec, 1 / sampleFps);
          }
        } catch {
          // A frame without a decodable barcode is expected. The code
          // value is never read from the result and is not part of our output.
        } finally {
          reader.reset();
        }
      }
    } finally {
      closeSync(descriptor);
    }

    if (regions.length === 0) {
      return { detectedRegions: 0, outputPath: null };
    }

    const filterGraph = buildBarcodeBlurFilterGraph(
      regions,
      input.width,
      input.height,
    );
    const blurResult = await input.ffmpeg([
      "-y",
      "-i", input.inputPath,
      "-filter_complex", filterGraph,
      "-map", "[barcode_blurred]",
      "-map", "0:a?",
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "18",
      "-pix_fmt", "yuv420p",
      "-c:a", "copy",
      "-movflags", "+faststart",
      input.outputPath,
    ]);
    if (blurResult.code !== 0) {
      throw new Error(
        `Barcode blur exited with code ${blurResult.code}: ${blurResult.stderr.slice(-1_000)}`,
      );
    }
    return { detectedRegions: regions.length, outputPath: input.outputPath };
  } finally {
    reader.reset();
    rmSync(scanDirectory, { recursive: true, force: true });
  }
}

function barcodeBoundsFromPoints(
  points: Array<{ getX(): number; getY(): number }>,
  width: number,
  height: number,
  format: BarcodeFormat,
): { x: number; y: number; width: number; height: number } | null {
  if (points.length < 2) return null;
  const xs = points.map(point => point.getX());
  const ys = points.map(point => point.getY());
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const twoDimensional = [
    BarcodeFormat.AZTEC,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.PDF_417,
    BarcodeFormat.QR_CODE,
  ].includes(format);
  if (twoDimensional) {
    const paddingX = Math.max(10, (maxX - minX) * 0.16);
    const paddingY = Math.max(10, (maxY - minY) * 0.16);
    const x = Math.max(0, minX - paddingX);
    const y = Math.max(0, minY - paddingY);
    const right = Math.min(width, maxX + paddingX);
    const bottom = Math.min(height, maxY + paddingY);
    if (right - x < 16 || bottom - y < 16) return null;
    return { x, y, width: right - x, height: bottom - y };
  }
  const horizontal = maxX - minX >= maxY - minY;
  const length = Math.max(horizontal ? maxX - minX : maxY - minY, 22);
  const thickness = Math.max(24, length * 0.42);
  const lengthPadding = Math.max(8, length * 0.08);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const raw = horizontal
    ? {
        x: minX - lengthPadding,
        y: centerY - thickness / 2,
        width: maxX - minX + lengthPadding * 2,
        height: thickness,
      }
    : {
        x: centerX - thickness / 2,
        y: minY - lengthPadding,
        width: thickness,
        height: maxY - minY + lengthPadding * 2,
      };
  const x = Math.max(0, raw.x);
  const y = Math.max(0, raw.y);
  const right = Math.min(width, raw.x + raw.width);
  const bottom = Math.min(height, raw.y + raw.height);
  if (right - x < 16 || bottom - y < 16) return null;
  return { x, y, width: right - x, height: bottom - y };
}

function addDetection(
  regions: BarcodeRegion[],
  box: { x: number; y: number; width: number; height: number },
  timestampSec: number,
  durationSec: number,
  sampleIntervalSec: number,
) {
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  const candidates = regions.filter(region =>
    timestampSec - region.lastSeenSec <= sampleIntervalSec * 1.6,
  );
  const match = candidates
    .map(region => ({
      region,
      distance: Math.hypot(
        centerX - (region.x + region.width / 2),
        centerY - (region.y + region.height / 2),
      ),
      threshold: Math.max(28, Math.max(region.width, box.width) * 0.28),
    }))
    .filter(candidate => candidate.distance <= candidate.threshold)
    .sort((left, right) => left.distance - right.distance)[0]?.region;
  const startSec = Math.max(0, timestampSec - sampleIntervalSec * 0.55);
  const endSec = Math.min(durationSec, timestampSec + sampleIntervalSec * 0.55);
  if (!match) {
    regions.push({ ...box, startSec, endSec, lastSeenSec: timestampSec });
    return;
  }
  const right = Math.max(match.x + match.width, box.x + box.width);
  const bottom = Math.max(match.y + match.height, box.y + box.height);
  match.x = Math.min(match.x, box.x);
  match.y = Math.min(match.y, box.y);
  match.width = right - match.x;
  match.height = bottom - match.y;
  match.startSec = Math.min(match.startSec, startSec);
  match.endSec = Math.max(match.endSec, endSec);
  match.lastSeenSec = timestampSec;
}

function buildBarcodeBlurFilterGraph(
  regions: BarcodeRegion[],
  frameWidth: number,
  frameHeight: number,
): string {
  const splitLabels = ["barcode_base", ...regions.map((_, index) => `barcode_src_${index}`)];
  const filters = [`[0:v]split=${splitLabels.length}${splitLabels.map(label => `[${label}]`).join("")}`];
  let previous = "barcode_base";
  for (const [index, region] of regions.entries()) {
    const x = clampEven(region.x, 0, frameWidth - 2);
    const y = clampEven(region.y, 0, frameHeight - 2);
    const right = clampEven(region.x + region.width, x + 2, frameWidth);
    const bottom = clampEven(region.y + region.height, y + 2, frameHeight);
    const width = Math.max(2, right - x);
    const height = Math.max(2, bottom - y);
    const radius = Math.max(1, Math.min(24, Math.floor(Math.min(width, height) / 3)));
    const chromaRadius = Math.max(1, Math.floor(radius / 2));
    const blurredLabel = `barcode_blur_${index}`;
    const outputLabel = index === regions.length - 1
      ? "barcode_blurred"
      : `barcode_composite_${index}`;
    const start = Math.max(0, region.startSec).toFixed(3);
    const end = Math.max(region.startSec, region.endSec).toFixed(3);
    filters.push(
      `[barcode_src_${index}]crop=${width}:${height}:${x}:${y},boxblur=${radius}:2:${chromaRadius}:2[${blurredLabel}]`,
      `[${previous}][${blurredLabel}]overlay=${x}:${y}:eof_action=pass:enable='between(t,${start},${end})'[${outputLabel}]`,
    );
    previous = outputLabel;
  }
  return filters.join(";");
}

function clampEven(value: number, minimum: number, maximum: number): number {
  const clamped = Math.max(minimum, Math.min(maximum, Math.round(value)));
  return clamped - (clamped % 2);
}
