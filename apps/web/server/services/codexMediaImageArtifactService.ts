import crypto from "node:crypto";

import { getCachedPreferredInternalToken } from "./appRuntimeConfig";
import { storageReadBuffer } from "../storage";

export const CODEX_MEDIA_IMAGE_MAX_BYTES = 20 * 1024 * 1024;
const GRANT_TTL_MS = 60 * 60 * 1000;
const PNG_CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < table.length; index += 1) {
    let crc = index;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb8_8320 : 0);
    }
    table[index] = crc >>> 0;
  }
  return table;
})();

export type CodexMediaImageGrantClaims = {
  version: 1;
  operation: "upload" | "reference";
  tenantId: string;
  userId: number;
  mediaTaskId: string;
  jobId: string;
  attempt: number;
  runnerId: string;
  runnerSessionId: string;
  expiresAt: number;
  storageKeyPrefix?: string;
  storageKey?: string;
};

export type CodexMediaImageArtifact = {
  storageKey: string;
  sha256: string;
  contentType: "image/png";
  sizeBytes: number;
};

function signingKey(): Buffer {
  const internalToken = getCachedPreferredInternalToken();
  if (!internalToken) throw new Error("CODEX_MEDIA_IMAGE_GRANT_SIGNING_UNAVAILABLE");
  return crypto.createHmac("sha256", internalToken).update("codex-media-image-artifact:v1").digest();
}

function validIdentity(claims: CodexMediaImageGrantClaims): boolean {
  return claims.version === 1 &&
    (claims.operation === "upload" || claims.operation === "reference") &&
    typeof claims.tenantId === "string" && claims.tenantId.length > 0 && claims.tenantId.length <= 64 &&
    Number.isSafeInteger(claims.userId) && claims.userId > 0 &&
    typeof claims.mediaTaskId === "string" && claims.mediaTaskId.length > 0 && claims.mediaTaskId.length <= 128 &&
    typeof claims.jobId === "string" && claims.jobId.length > 0 && claims.jobId.length <= 160 &&
    Number.isSafeInteger(claims.attempt) && claims.attempt > 0 &&
    typeof claims.runnerId === "string" && claims.runnerId.length > 0 && claims.runnerId.length <= 160 &&
    typeof claims.runnerSessionId === "string" && claims.runnerSessionId.length > 0 && claims.runnerSessionId.length <= 160 &&
    Number.isSafeInteger(claims.expiresAt) && claims.expiresAt > Date.now() &&
    (claims.operation === "upload"
      ? typeof claims.storageKeyPrefix === "string" && /^media-jobs\/[A-Za-z0-9_-]+\/[0-9]+\/[A-Za-z0-9_-]+\/codex-[A-Za-z0-9._:-]+-[0-9]+$/.test(claims.storageKeyPrefix)
      : typeof claims.storageKey === "string" && claims.storageKey.length > 0 && claims.storageKey.length <= 1024 && !claims.storageKey.includes(".."));
}

export function issueCodexMediaImageGrant(
  input: Omit<CodexMediaImageGrantClaims, "version" | "expiresAt"> & { expiresAt?: number },
): string {
  const claims: CodexMediaImageGrantClaims = {
    ...input,
    version: 1,
    expiresAt: input.expiresAt ?? Date.now() + GRANT_TTL_MS,
  };
  if (!validIdentity(claims)) throw new Error("CODEX_MEDIA_IMAGE_GRANT_SCOPE_INVALID");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = crypto.createHmac("sha256", signingKey()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyCodexMediaImageGrant(
  value: string | null | undefined,
  operation: CodexMediaImageGrantClaims["operation"],
): CodexMediaImageGrantClaims | null {
  if (!value || value.length > 8192) return null;
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  let expected: Buffer;
  try {
    expected = crypto.createHmac("sha256", signingKey()).update(payload).digest();
  } catch {
    return null;
  }
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as CodexMediaImageGrantClaims;
    return claims.operation === operation && validIdentity(claims) ? claims : null;
  } catch {
    return null;
  }
}

export function validateCodexMediaImagePng(bytes: Buffer): boolean {
  if (
    bytes.length < 45 ||
    bytes.length > CODEX_MEDIA_IMAGE_MAX_BYTES ||
    !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) return false;

  let offset = 8;
  let sawHeader = false;
  let sawImageData = false;
  while (offset + 12 <= bytes.length) {
    const chunkLength = bytes.readUInt32BE(offset);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkLength;
    const chunkEnd = dataEnd + 4;
    if (!Number.isSafeInteger(chunkEnd) || chunkEnd > bytes.length) return false;
    const chunkType = bytes.toString("ascii", offset + 4, dataStart);
    const crc = pngCrc32(bytes, offset + 4, dataEnd);
    if (crc !== bytes.readUInt32BE(dataEnd)) return false;

    if (!sawHeader) {
      if (chunkType !== "IHDR" || chunkLength !== 13) return false;
      const width = bytes.readUInt32BE(dataStart);
      const height = bytes.readUInt32BE(dataStart + 4);
      const bitDepth = bytes[dataStart + 8];
      const colorType = bytes[dataStart + 9];
      const validDepth = colorType === 0
        ? [1, 2, 4, 8, 16].includes(bitDepth)
        : colorType === 2
          ? [8, 16].includes(bitDepth)
          : colorType === 3
            ? [1, 2, 4, 8].includes(bitDepth)
            : colorType === 4 || colorType === 6
              ? [8, 16].includes(bitDepth)
              : false;
      if (
        width === 0 || height === 0 || width > 16_384 || height > 16_384 ||
        width * height > 100_000_000 || !validDepth ||
        bytes[dataStart + 10] !== 0 || bytes[dataStart + 11] !== 0 || bytes[dataStart + 12] > 1
      ) return false;
      sawHeader = true;
    } else if (chunkType === "IHDR") {
      return false;
    }

    if (chunkType === "IDAT") sawImageData ||= chunkLength > 0;
    offset = chunkEnd;
    if (chunkType === "IEND") {
      return chunkLength === 0 && sawHeader && sawImageData && offset === bytes.length;
    }
  }
  return false;
}

function pngCrc32(bytes: Buffer, start: number, end: number): number {
  let crc = 0xffff_ffff;
  for (let index = start; index < end; index += 1) {
    crc = PNG_CRC32_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffff_ffff) >>> 0;
}

export async function verifyCodexMediaImageArtifact(input: {
  value: unknown;
  expectedStorageKeyPrefix: string;
}): Promise<CodexMediaImageArtifact | null> {
  if (!input.value || typeof input.value !== "object" || Array.isArray(input.value)) return null;
  const value = input.value as Record<string, unknown>;
  const allowedKeys = ["storageKey", "sha256", "contentType", "sizeBytes"];
  if (Object.keys(value).length !== allowedKeys.length || Object.keys(value).some(key => !allowedKeys.includes(key))) return null;
  const storageKey = value.storageKey;
  const sha256 = value.sha256;
  const sizeBytes = value.sizeBytes;
  if (
    typeof storageKey !== "string" || storageKey.length > 1024 ||
    typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256) ||
    value.contentType !== "image/png" ||
    !Number.isSafeInteger(sizeBytes) || Number(sizeBytes) <= 0 || Number(sizeBytes) > CODEX_MEDIA_IMAGE_MAX_BYTES ||
    storageKey !== `${input.expectedStorageKeyPrefix}-${sha256}.png`
  ) return null;
  const bytes = await storageReadBuffer(storageKey).catch(() => null);
  if (!bytes || bytes.length !== sizeBytes || !validateCodexMediaImagePng(bytes)) return null;
  const actualDigest = crypto.createHash("sha256").update(bytes).digest("hex");
  if (actualDigest !== sha256) return null;
  return {
    storageKey,
    sha256,
    contentType: "image/png",
    sizeBytes: Number(sizeBytes),
  };
}

export function codexMediaImageStorageKey(
  claims: CodexMediaImageGrantClaims,
  sha256: string,
): string {
  if (claims.operation !== "upload" || !claims.storageKeyPrefix || !/^[a-f0-9]{64}$/.test(sha256)) {
    throw new Error("CODEX_MEDIA_IMAGE_GRANT_SCOPE_INVALID");
  }
  return `${claims.storageKeyPrefix}-${sha256}.png`;
}
