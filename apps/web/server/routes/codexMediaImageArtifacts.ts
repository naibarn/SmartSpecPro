import express, { type Express, type Request, type Response } from "express";
import { createHash } from "node:crypto";

import { storagePut, storageReadBuffer } from "../storage";
import { canReadManagedStorageKey } from "../services/managedStorageAuthorizationService";
import {
  CODEX_MEDIA_IMAGE_MAX_BYTES,
  codexMediaImageStorageKey,
  validateCodexMediaImagePng,
  verifyCodexMediaImageGrant,
} from "../services/codexMediaImageArtifactService";

function safeFailure(res: Response, status: number, code: string) {
  return res.status(status).json({ error: code });
}

function referenceImageType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

export function registerCodexMediaImageArtifactRoutes(app: Express): void {
  app.post(
    "/api/runners/media-artifacts/upload",
    express.raw({ type: "image/png", limit: CODEX_MEDIA_IMAGE_MAX_BYTES }),
    async (req: Request, res: Response) => {
      const claims = verifyCodexMediaImageGrant(
        req.header("x-media-artifact-grant"),
        "upload",
      );
      if (!claims) return safeFailure(res, 401, "CODEX_MEDIA_IMAGE_UPLOAD_GRANT_INVALID");
      if (req.header("content-type")?.split(";")[0]?.trim().toLowerCase() !== "image/png") {
        return safeFailure(res, 415, "CODEX_MEDIA_IMAGE_CONTENT_TYPE_INVALID");
      }
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!validateCodexMediaImagePng(bytes)) {
        return safeFailure(res, 400, "CODEX_MEDIA_IMAGE_CONTENT_INVALID");
      }
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const storageKey = codexMediaImageStorageKey(claims, sha256);
      try {
        await storagePut(storageKey, bytes, "image/png");
        res.setHeader("cache-control", "no-store");
        return res.json({ storageKey, sha256, contentType: "image/png", sizeBytes: bytes.length });
      } catch {
        return safeFailure(res, 503, "CODEX_MEDIA_IMAGE_STORAGE_UNAVAILABLE");
      }
    },
  );

  app.get(
    "/api/runners/media-artifacts/reference",
    async (req: Request, res: Response) => {
      const claims = verifyCodexMediaImageGrant(
        req.header("x-media-artifact-grant"),
        "reference",
      );
      if (!claims?.storageKey) return safeFailure(res, 401, "CODEX_MEDIA_IMAGE_REFERENCE_GRANT_INVALID");
      const allowed = await canReadManagedStorageKey(claims.storageKey, {
        tenantId: claims.tenantId,
        userId: claims.userId,
      }).catch(() => false);
      if (!allowed) return safeFailure(res, 403, "CODEX_MEDIA_IMAGE_REFERENCE_FORBIDDEN");
      const bytes = await storageReadBuffer(claims.storageKey).catch(() => null);
      if (!bytes || bytes.length > CODEX_MEDIA_IMAGE_MAX_BYTES) {
        return safeFailure(res, 404, "CODEX_MEDIA_IMAGE_REFERENCE_NOT_FOUND");
      }
      const contentType = referenceImageType(bytes);
      if (!contentType) return safeFailure(res, 415, "CODEX_MEDIA_IMAGE_REFERENCE_INVALID");
      res.setHeader("cache-control", "no-store");
      res.setHeader("content-type", contentType);
      res.setHeader("content-length", String(bytes.length));
      return res.status(200).end(bytes);
    },
  );
}
