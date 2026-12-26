import { TRPCError } from "@trpc/server";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import {
  bRollIdSchema,
  bRollLimit,
  bRollDurationLimit,
  bRollMediaType,
} from "../../shared/marketplaceAutoReview/bRoll";
import {
  assertR2StorageActive,
  storageHeadFile,
  storagePut,
  storageDelete,
  storagePresignPut,
  storageReadBuffer,
} from "../storage";
import { generateSignedUrl } from "./mediaAssetService";

type Owner = { userId: number; tenantId: string; runId: string };
const digest = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");
const prefix = ({ tenantId, userId, runId }: Owner) =>
  `marketplace-b-roll/${digest(JSON.stringify([tenantId, userId, runId]))}/`;

function invalid(): never {
  throw new TRPCError({
    code: "BAD_REQUEST",
    message: "ตรวจสอบไฟล์ B-Roll ชนิด ขนาด และความยาวอีกครั้ง",
  });
}

export async function beginBRoll(owner: Owner, mime: string, bytes: number) {
  if (
    !bRollMediaType.safeParse(mime).success ||
    bytes < 1 ||
    bytes > bRollLimit(mime)
  )
    invalid();
  await assertR2StorageActive();
  const uploadId = randomUUID();
  const signed = await storagePresignPut(
    prefix(owner) + "pending/" + uploadId,
    mime,
    bytes,
    600
  );
  if (!signed)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "ยังอัปโหลด B-Roll ไม่ได้",
    });
  return {
    uploadId,
    uploadUrl: signed.url,
    requiredHeaders: { "Content-Type": mime },
  };
}

export async function validateBRoll(bytes: Buffer, mime: string) {
  if (bytes.length < 12 || bytes.length > bRollLimit(mime)) invalid();
  if (mime !== "video/mp4") {
    const png = bytes
      .subarray(0, 8)
      .equals(Buffer.from("89504e470d0a1a0a", "hex"));
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!((mime === "image/png" && png) || (mime === "image/jpeg" && jpeg)))
      invalid();
    // Re-encode raster only. User-supplied SVG never reaches an inline DOM or a server SVG parser.
    const pipeline = sharp(bytes, { limitInputPixels: 25_000_000 })
      .rotate()
      .resize(2160, 2160, { fit: "inside", withoutEnlargement: true });
    const data = await (png ? pipeline.png() : pipeline.jpeg({ quality: 92 }))
      .toBuffer()
      .catch(invalid);
    if (data.length > bRollLimit(mime)) invalid();
    return { data, extension: png ? "png" : "jpg" };
  }
  if (bytes.toString("ascii", 4, 8) !== "ftyp") invalid();
  const directory = await mkdtemp(join(tmpdir(), "b-roll-"));
  try {
    const path = join(directory, "clip.mp4");
    await writeFile(path, bytes);
    const { stdout } = await promisify(execFile)(
      "ffprobe",
      [
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-f",
        "mov",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=codec_name,width,height,duration:format=duration",
        "-of",
        "json",
        path,
      ],
      { timeout: 10000, maxBuffer: 65536 }
    ).catch(invalid);
    const probe = JSON.parse(stdout);
    const stream = probe.streams?.[0];
    const duration = Number(probe.format?.duration);
    if (
      !stream?.width ||
      !stream.height ||
      stream.width * stream.height > 3840 * 2160 ||
      !["h264", "hevc", "av1", "vp9"].includes(stream.codec_name) ||
      !(duration > 0 && duration <= bRollDurationLimit) ||
      Number(stream.duration) > bRollDurationLimit
    )
      invalid();
    return { data: bytes, extension: "mp4" };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function completeBRoll(owner: Owner, uploadId: string) {
  const pending = prefix(owner) + "pending/" + uploadId;
  try {
    const head = await storageHeadFile(pending);
    const mime = bRollMediaType.safeParse(head?.contentType).data;
    if (!mime || !head?.contentLength || head.contentLength > bRollLimit(mime))
      invalid();
    const raw = await storageReadBuffer(pending);
    if (!raw || raw.length !== head.contentLength) invalid();
    const { data, extension } = await validateBRoll(raw, mime);
    const id =
      (extension === "mp4" ? "brv_" : "bri_") + digest(data).slice(0, 60);
    // Publish only validated bytes under a fresh key inaccessible to the temporary PUT.
    await storagePut(prefix(owner) + id + "." + extension, data, mime);
    return { id };
  } finally {
    await storageDelete(pending).catch(() => false);
  }
}

export async function resolveBRoll(owner: Owner, id: string) {
  if (!bRollIdSchema.safeParse(id).success) invalid();
  const image = id.startsWith("bri_");
  for (const extension of image ? ["png", "jpg"] : ["mp4"]) {
    const key = prefix(owner) + id + "." + extension;
    if (!(await storageHeadFile(key))) continue;
    const url = await generateSignedUrl(key, 3600);
    if (url) return { url, image };
  }
  throw new TRPCError({
    code: "NOT_FOUND",
    message: "ไม่พบไฟล์ B-Roll ในงานนี้",
  });
}
