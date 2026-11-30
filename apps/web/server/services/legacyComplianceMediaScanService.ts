import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, or } from "drizzle-orm";

import {
  legacyComplianceAssessments,
  legacyComplianceAuditEvents,
  mediaAssets,
} from "../../drizzle/schema";
import { detectCommercialClaimCandidates, collectCommercialClaimText } from "./commercialClaimCandidates";
import { getDb, type DrizzleDB } from "../db";
import { storageReadBuffer } from "../storage";
import { analyzeLocalAiAttachmentAssist } from "./localAiMediaAssist";
import { getTenantFeatureFlags } from "./tenantFeatureFlagService";
import { transcribe } from "./sttService";
import { createControlPlaneJob } from "./jobControlPlaneGateway";
import type { LegacyComplianceAdvisoryCandidate } from "./legacyComplianceClient";

const CONSENT_POLICY_VERSION = "media-scan-processing-2026-11-30-v1";
const MAX_MEDIA_REFS = 10;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_AUDIO_VIDEO_BYTES = 64 * 1024 * 1024;
const MAX_MEDIA_DURATION_SECONDS = 5 * 60;
const FRAME_SAMPLE_RATIOS = [0.1, 0.5, 0.9] as const;
const AUDIO_CHUNK_SECONDS = 55;
const execFileAsync = promisify(execFile);

type ScanStatus = "QUEUED" | "RUNNING" | "COMPLETE" | "INCOMPLETE" | "FAILED";
type Candidate = { reasonCode: string; confidence?: number; locationRef?: string };
type MediaAssetRow = Pick<typeof mediaAssets.$inferSelect,
  "id" | "tenantId" | "userId" | "status" | "storageKey" | "originalUrl" | "mimeType" |
  "fileSize" | "checksumSha256" | "createdAt" | "updatedAt"
>;

export type LegacyMediaScanSummary = {
  assessmentId: string;
  assetId: number;
  contentDigest: string;
  status: ScanStatus;
  coverage: Record<string, unknown>;
  candidates: Candidate[];
  createdAt: Date;
  updatedAt: Date;
};

function dbOrThrow(db: DrizzleDB | null): DrizzleDB {
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
  return db;
}

async function getDatabase(): Promise<DrizzleDB> {
  return dbOrThrow(await getDb());
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
}

function mediaVersion(asset: MediaAssetRow): string {
  const timestamp = asset.updatedAt ?? asset.createdAt;
  return `${CONSENT_POLICY_VERSION}:${timestamp instanceof Date ? timestamp.toISOString() : "unknown"}:${asset.fileSize ?? "unknown"}`;
}

function allowedMediaType(mimeType: string): "image" | "video" | "audio" | null {
  const normalized = mimeType.trim().toLowerCase().split(";")[0];
  if (["image/jpeg", "image/png", "image/webp"].includes(normalized)) return "image";
  if (["video/mp4", "video/quicktime", "video/webm"].includes(normalized)) return "video";
  if (["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/mp4"].includes(normalized)) return "audio";
  return null;
}

function assetExtension(asset: MediaAssetRow): string {
  const mimeType = asset.mimeType.toLowerCase().split(";")[0];
  const extensions: Record<string, string> = {
    "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp",
    "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm",
    "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/wav": ".wav",
    "audio/x-wav": ".wav", "audio/mp4": ".m4a",
  };
  return extensions[mimeType] ?? ".bin";
}

function parseMediaRefs(refs: readonly string[]): {
  ids: number[];
  storageKeys: string[];
  originalUrls: string[];
} {
  const ids: number[] = [];
  const storageKeys: string[] = [];
  const originalUrls: string[] = [];
  for (const ref of refs) {
    if (/^[1-9]\d{0,14}$/.test(ref)) {
      const id = Number(ref);
      if (Number.isSafeInteger(id)) ids.push(id);
      continue;
    }
    try {
      const parsed = new URL(ref);
      if (["https:", "http:"].includes(parsed.protocol)) {
        originalUrls.push(ref);
        continue;
      }
    } catch {
      // A non-URL ref is compared exactly to a tenant-owned storage key below.
    }
    storageKeys.push(ref);
  }
  return { ids: [...new Set(ids)], storageKeys: [...new Set(storageKeys)], originalUrls: [...new Set(originalUrls)] };
}

async function resolveOwnedAssets(input: {
  tenantId: string;
  userId: number;
  mediaRefs: readonly string[];
  db: DrizzleDB;
}): Promise<{ assets: MediaAssetRow[]; unresolvedRefs: string[] }> {
  if (input.mediaRefs.length < 1 || input.mediaRefs.length > MAX_MEDIA_REFS) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Provide between 1 and 10 media references." });
  }
  const parsed = parseMediaRefs(input.mediaRefs);
  const matchers = [
    ...(parsed.ids.length ? [inArray(mediaAssets.id, parsed.ids)] : []),
    ...(parsed.storageKeys.length ? [inArray(mediaAssets.storageKey, parsed.storageKeys)] : []),
    ...(parsed.originalUrls.length ? [inArray(mediaAssets.originalUrl, parsed.originalUrls)] : []),
  ];
  if (matchers.length === 0) return { assets: [], unresolvedRefs: [...input.mediaRefs] };
  const assets = await input.db.select({
    id: mediaAssets.id,
    tenantId: mediaAssets.tenantId,
    userId: mediaAssets.userId,
    status: mediaAssets.status,
    storageKey: mediaAssets.storageKey,
    originalUrl: mediaAssets.originalUrl,
    mimeType: mediaAssets.mimeType,
    fileSize: mediaAssets.fileSize,
    checksumSha256: mediaAssets.checksumSha256,
    createdAt: mediaAssets.createdAt,
    updatedAt: mediaAssets.updatedAt,
  }).from(mediaAssets).where(and(
    eq(mediaAssets.tenantId, input.tenantId),
    eq(mediaAssets.userId, input.userId),
    eq(mediaAssets.status, "ready"),
    or(...matchers),
  ));
  const matched = new Set<string>();
  for (const asset of assets) {
    matched.add(String(asset.id));
    matched.add(asset.storageKey);
    if (asset.originalUrl) matched.add(asset.originalUrl);
  }
  return {
    assets,
    unresolvedRefs: input.mediaRefs.filter(ref => {
      if (matched.has(ref)) return false;
      const numeric = /^[1-9]\d{0,14}$/.test(ref) ? Number(ref) : null;
      return numeric === null || !assets.some(asset => asset.id === numeric);
    }),
  };
}

function updateFinding(reasonCode: string, status: ScanStatus): Array<Record<string, unknown>> {
  return [{
    reasonCode,
    decision: "WARN",
    scope: "INTERNAL_RISK",
    verificationStatus: "UNVERIFIED",
    affectedScope: "ARTIFACT",
    scanStatus: status,
  }];
}

export async function requestLegacyComplianceMediaScans(input: {
  tenantId: string;
  userId: number;
  mediaRefs: readonly string[];
  processingConsentAccepted: boolean;
  db?: DrizzleDB | null;
}): Promise<{
  scans: Array<{ assessmentId: string; assetId: number; workerJobId: string | null; status: ScanStatus; reused: boolean }>;
  unresolvedRefCount: number;
}> {
  if (input.processingConsentAccepted !== true) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Confirm media-processing consent before starting a scan." });
  }
  const flags = await getTenantFeatureFlags(input.tenantId);
  if (!flags.documentOcrExternalProcessing) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Workspace media analysis is not enabled. Ask a workspace administrator to enable its approved OCR/vision processing route." });
  }
  const db = dbOrThrow(input.db ?? await getDb());
  const resolved = await resolveOwnedAssets({ ...input, db });
  if (resolved.assets.length === 0) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "No ready media assets owned by this workspace and user matched these references. External URLs are never fetched for compliance scanning." });
  }

  const scans: Array<{ assessmentId: string; assetId: number; workerJobId: string | null; status: ScanStatus; reused: boolean }> = [];
  for (const asset of resolved.assets) {
    const kind = allowedMediaType(asset.mimeType);
    const byteLimit = kind === "image" ? MAX_IMAGE_BYTES : MAX_AUDIO_VIDEO_BYTES;
    if (asset.status !== "ready" || !kind || !isSha256(asset.checksumSha256) ||
        !Number.isSafeInteger(asset.fileSize) || asset.fileSize! < 1 || asset.fileSize! > byteLimit) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "A selected media asset is unsupported, missing a verified checksum, or exceeds the scan size limit. Keep it as a draft and upload a supported copy.",
      });
    }
    const contentDigest = asset.checksumSha256.toLowerCase();
    const contentVersion = mediaVersion(asset);
    const [existing] = await db.select({
      id: legacyComplianceAssessments.id,
      mediaScanWorkerJobId: legacyComplianceAssessments.mediaScanWorkerJobId,
      mediaScanStatus: legacyComplianceAssessments.mediaScanStatus,
    }).from(legacyComplianceAssessments).where(and(
      eq(legacyComplianceAssessments.tenantId, input.tenantId),
      eq(legacyComplianceAssessments.createdByUserId, input.userId),
      eq(legacyComplianceAssessments.mediaAssetId, asset.id),
      eq(legacyComplianceAssessments.contentDigest, contentDigest),
      eq(legacyComplianceAssessments.contentVersion, contentVersion),
      inArray(legacyComplianceAssessments.mediaScanStatus, ["QUEUED", "RUNNING", "COMPLETE"]),
    )).orderBy(desc(legacyComplianceAssessments.createdAt)).limit(1);
    if (existing) {
      scans.push({
        assessmentId: existing.id,
        assetId: asset.id,
        workerJobId: existing.mediaScanWorkerJobId,
        status: existing.mediaScanStatus as ScanStatus,
        reused: true,
      });
      continue;
    }

    const consentAt = new Date();
    const [assessment] = await db.insert(legacyComplianceAssessments).values({
      tenantId: input.tenantId,
      productId: null,
      productRef: null,
      artifactRef: `media_asset:${asset.id}`,
      checkpoint: "GENERATED_MEDIA",
      action: "CHECK_COMPLIANCE",
      platform: null,
      jurisdiction: "TH",
      contentDigest,
      contentVersion,
      decision: "WARN",
      verificationStatus: "UNVERIFIED",
      commercialPublishAllowed: false,
      allowedActions: ["SAVE_UNPUBLISHED_DRAFT"],
      policyVersions: [],
      findingsSummary: updateFinding("MEDIA_SCAN_QUEUED", "QUEUED"),
      mediaAssetId: asset.id,
      mediaScanStatus: "QUEUED",
      mediaScanCoverage: {},
      mediaScanCandidates: [],
      processingConsentAt: consentAt,
      processingConsentByUserId: input.userId,
      mediaScanUpdatedAt: consentAt,
      createdByUserId: input.userId,
    }).onConflictDoNothing().returning({ id: legacyComplianceAssessments.id });
    if (!assessment) {
      const [existing] = await db.select({
        id: legacyComplianceAssessments.id,
        mediaScanWorkerJobId: legacyComplianceAssessments.mediaScanWorkerJobId,
        mediaScanStatus: legacyComplianceAssessments.mediaScanStatus,
      }).from(legacyComplianceAssessments).where(and(
        eq(legacyComplianceAssessments.tenantId, input.tenantId),
        eq(legacyComplianceAssessments.createdByUserId, input.userId),
        eq(legacyComplianceAssessments.mediaAssetId, asset.id),
        eq(legacyComplianceAssessments.contentDigest, contentDigest),
        eq(legacyComplianceAssessments.contentVersion, contentVersion),
        inArray(legacyComplianceAssessments.mediaScanStatus, ["QUEUED", "RUNNING", "COMPLETE"]),
      )).orderBy(desc(legacyComplianceAssessments.createdAt)).limit(1);
      if (!existing) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Unable to create or reuse compliance scan record." });
      scans.push({
        assessmentId: existing.id,
        assetId: asset.id,
        workerJobId: existing.mediaScanWorkerJobId,
        status: existing.mediaScanStatus as ScanStatus,
        reused: true,
      });
      continue;
    }

    const idempotencyKey = `compliance-media-scan:${input.tenantId}:${asset.id}:${contentDigest.slice(0, 16)}:${assessment.id}`;
    try {
      await db.insert(legacyComplianceAuditEvents).values({
        tenantId: input.tenantId,
        actorUserId: input.userId,
        eventType: "MEDIA_SCAN_CONSENTED",
        subjectRef: `media_asset:${asset.id}`,
        reasonCode: "EXTERNAL_MEDIA_ANALYSIS_CONSENTED",
        metadata: {
          assessmentId: assessment.id,
          contentDigest,
          consentPolicyVersion: CONSENT_POLICY_VERSION,
          processorScope: ["OCR", "VISION", "ASR"],
          userConfirmed: true,
        },
      });
      const job = await createControlPlaneJob({
        context: {
          tenantId: input.tenantId,
          actorType: "user",
          actorId: input.userId,
          authorizationScope: "compliance.media_scan",
          correlationId: `compliance-media-scan:${assessment.id}`,
          idempotencyKey,
        },
        definition: {
          contractVersion: "feature-186-v1",
          jobType: "compliance.media.scan",
          executionClass: "long",
          input: { assessmentId: assessment.id },
          idempotencyKey,
          retryPolicy: {
            maxAttempts: 3,
            baseDelayMs: 5_000,
            maxDelayMs: 60_000,
            jitter: "bounded",
            deadlineMs: 20 * 60_000,
            allowedErrorClasses: ["retryable", "timeout", "unavailable"],
          },
          timeoutPolicy: { softTimeoutMs: 8 * 60_000, hardTimeoutMs: 15 * 60_000 },
        },
      });
      await db.update(legacyComplianceAssessments).set({
        mediaScanWorkerJobId: job.jobId,
        mediaScanUpdatedAt: new Date(),
      }).where(and(
        eq(legacyComplianceAssessments.id, assessment.id),
        eq(legacyComplianceAssessments.tenantId, input.tenantId),
        eq(legacyComplianceAssessments.createdByUserId, input.userId),
      ));
      scans.push({ assessmentId: assessment.id, assetId: asset.id, workerJobId: job.jobId, status: "QUEUED", reused: false });
    } catch (error) {
      await db.update(legacyComplianceAssessments).set({
        mediaScanStatus: "FAILED",
        findingsSummary: updateFinding("MEDIA_SCAN_JOB_UNAVAILABLE", "FAILED"),
        mediaScanUpdatedAt: new Date(),
      }).where(and(
        eq(legacyComplianceAssessments.id, assessment.id),
        eq(legacyComplianceAssessments.tenantId, input.tenantId),
        eq(legacyComplianceAssessments.createdByUserId, input.userId),
      ));
      throw error;
    }
  }
  return { scans, unresolvedRefCount: resolved.unresolvedRefs.length };
}

export async function listLegacyComplianceMediaScans(input: {
  tenantId: string;
  userId: number;
  mediaRefs: readonly string[];
  db?: DrizzleDB | null;
}): Promise<{ scans: LegacyMediaScanSummary[]; unresolvedRefCount: number }> {
  const db = dbOrThrow(input.db ?? await getDb());
  const resolved = await resolveOwnedAssets({ ...input, db });
  if (resolved.assets.length === 0) return { scans: [], unresolvedRefCount: resolved.unresolvedRefs.length };
  const rows = await db.select({
    id: legacyComplianceAssessments.id,
    mediaAssetId: legacyComplianceAssessments.mediaAssetId,
    contentDigest: legacyComplianceAssessments.contentDigest,
    contentVersion: legacyComplianceAssessments.contentVersion,
    mediaScanStatus: legacyComplianceAssessments.mediaScanStatus,
    mediaScanCoverage: legacyComplianceAssessments.mediaScanCoverage,
    mediaScanCandidates: legacyComplianceAssessments.mediaScanCandidates,
    createdAt: legacyComplianceAssessments.createdAt,
    updatedAt: legacyComplianceAssessments.mediaScanUpdatedAt,
  }).from(legacyComplianceAssessments).where(and(
    eq(legacyComplianceAssessments.tenantId, input.tenantId),
    eq(legacyComplianceAssessments.createdByUserId, input.userId),
    inArray(legacyComplianceAssessments.mediaAssetId, resolved.assets.map(asset => asset.id)),
    inArray(legacyComplianceAssessments.mediaScanStatus, ["QUEUED", "RUNNING", "COMPLETE", "INCOMPLETE", "FAILED"]),
  )).orderBy(desc(legacyComplianceAssessments.createdAt)).limit(MAX_MEDIA_REFS * 4);
  const latest = new Map<number, typeof rows[number]>();
  for (const row of rows) {
    if (row.mediaAssetId !== null && !latest.has(row.mediaAssetId)) latest.set(row.mediaAssetId, row);
  }
  const scans = [...latest.values()].flatMap(row => {
    if (!row.mediaAssetId || !(["QUEUED", "RUNNING", "COMPLETE", "INCOMPLETE", "FAILED"] as string[]).includes(row.mediaScanStatus)) return [];
    const asset = resolved.assets.find(value => value.id === row.mediaAssetId);
    const isStale = row.mediaScanStatus === "COMPLETE" && asset !== undefined && (
      row.contentDigest !== asset.checksumSha256?.toLowerCase() || row.contentVersion !== mediaVersion(asset)
    );
    return [{
      assessmentId: row.id,
      assetId: row.mediaAssetId,
      contentDigest: row.contentDigest,
      status: isStale ? "INCOMPLETE" as const : row.mediaScanStatus as ScanStatus,
      coverage: isStale ? { status: "asset_changed" } : row.mediaScanCoverage ?? {},
      candidates: isStale ? [] : row.mediaScanCandidates ?? [],
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }];
  });
  return { scans, unresolvedRefCount: resolved.unresolvedRefs.length };
}

export async function getLegacyMediaScanCandidatesForPublish(input: {
  tenantId: string;
  userId: number | undefined;
  mediaRefs: readonly string[];
  db?: DrizzleDB | null;
}): Promise<{
  candidates: LegacyComplianceAdvisoryCandidate[];
  claimRefs: string[];
  mediaTypes: string[];
}> {
  if (input.mediaRefs.length === 0) return { candidates: [], claimRefs: [], mediaTypes: [] };
  if (!input.userId) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Commercial media needs an authenticated owner and a completed media compliance scan." });
  }
  const db = dbOrThrow(input.db ?? await getDb());
  const resolved = await resolveOwnedAssets({
    tenantId: input.tenantId,
    userId: input.userId,
    mediaRefs: input.mediaRefs,
    db,
  });
  if (resolved.unresolvedRefs.length > 0 || resolved.assets.length === 0) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Commercial media must be uploaded as tenant-owned media assets and scanned before publishing. External URLs are not fetched for scanning.",
    });
  }

  const assetIds = resolved.assets.map(asset => asset.id);
  const rows = await db.select({
    mediaAssetId: legacyComplianceAssessments.mediaAssetId,
    contentDigest: legacyComplianceAssessments.contentDigest,
    contentVersion: legacyComplianceAssessments.contentVersion,
    mediaScanStatus: legacyComplianceAssessments.mediaScanStatus,
    mediaScanCandidates: legacyComplianceAssessments.mediaScanCandidates,
  }).from(legacyComplianceAssessments).where(and(
    eq(legacyComplianceAssessments.tenantId, input.tenantId),
    eq(legacyComplianceAssessments.createdByUserId, input.userId),
    inArray(legacyComplianceAssessments.mediaAssetId, assetIds),
    inArray(legacyComplianceAssessments.mediaScanStatus, ["COMPLETE", "INCOMPLETE", "FAILED"]),
  )).orderBy(desc(legacyComplianceAssessments.createdAt)).limit(MAX_MEDIA_REFS * 4);
  const latest = new Map<number, typeof rows[number]>();
  for (const row of rows) {
    if (row.mediaAssetId !== null && !latest.has(row.mediaAssetId)) latest.set(row.mediaAssetId, row);
  }

  const candidates: LegacyComplianceAdvisoryCandidate[] = [];
  const claimRefs: string[] = [];
  const mediaTypes: string[] = [];
  for (const asset of resolved.assets) {
    const scan = latest.get(asset.id);
    if (!scan || scan.mediaScanStatus !== "COMPLETE" || scan.contentDigest !== asset.checksumSha256?.toLowerCase() || scan.contentVersion !== mediaVersion(asset)) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Commercial media scan is missing, incomplete, or stale. Scan the current asset again or save an unpublished draft." });
    }
    for (const candidate of scan.mediaScanCandidates ?? []) {
      candidates.push({ reasonCode: candidate.reasonCode, confidence: candidate.confidence });
    }
    claimRefs.push(createHash("sha256").update(`media-asset:${asset.id}:${scan.contentDigest}`).digest("hex").slice(0, 32));
    mediaTypes.push(asset.mimeType);
  }
  return {
    candidates: [...new Map(candidates.map(candidate => [`${candidate.reasonCode}:${candidate.confidence ?? ""}`, candidate])).values()],
    claimRefs,
    mediaTypes: [...new Set(mediaTypes)],
  };
}

type ProbeOutput = { duration?: number; streams?: Array<{ codec_type?: string }> };

async function runBinary(command: string, args: string[], maxBuffer: number): Promise<Buffer> {
  try {
    const { stdout } = await execFileAsync(command, args, {
      encoding: "buffer",
      maxBuffer,
      timeout: 120_000,
      killSignal: "SIGKILL",
      windowsHide: true,
    }) as unknown as { stdout: Buffer };
    return stdout;
  } catch (error) {
    const value = error as { code?: unknown; killed?: unknown; message?: unknown };
    const code = String(value.code ?? "");
    const reasonCode = code === "ENOENT" ? "MEDIA_SCAN_DECODER_UNAVAILABLE" : value.killed ? "MEDIA_SCAN_DECODER_LIMIT_EXCEEDED" : "MEDIA_SCAN_DECODER_FAILED";
    throw Object.assign(new Error(reasonCode), { class: "permanent" as const });
  }
}

async function probeMedia(filePath: string): Promise<ProbeOutput> {
  const output = await runBinary("ffprobe", ["-protocol_whitelist", "file,pipe,data", "-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", filePath], 1024 * 1024);
  try {
    const parsed = JSON.parse(output.toString("utf8")) as { format?: { duration?: string }; streams?: Array<{ codec_type?: string }> };
    const duration = Number(parsed.format?.duration ?? 0);
    return { duration, streams: parsed.streams ?? [] };
  } catch {
    throw Object.assign(new Error("MEDIA_SCAN_PROBE_INVALID"), { class: "permanent" as const });
  }
}

async function extractFrame(filePath: string, timestamp: number): Promise<Buffer> {
  return runBinary("ffmpeg", [
    "-protocol_whitelist", "file,pipe,data", "-hide_banner", "-loglevel", "error", "-ss", timestamp.toFixed(2), "-i", filePath,
    "-frames:v", "1", "-vf", "scale=min(1280\\,iw):-2", "-f", "image2pipe", "-vcodec", "png", "pipe:1",
  ], MAX_IMAGE_BYTES);
}

async function extractAudioChunk(filePath: string, offsetSeconds: number): Promise<Buffer> {
  return runBinary("ffmpeg", [
    "-protocol_whitelist", "file,pipe,data", "-hide_banner", "-loglevel", "error", "-ss", offsetSeconds.toFixed(2), "-t", String(AUDIO_CHUNK_SECONDS),
    "-i", filePath, "-vn", "-ac", "1", "-ar", "16000", "-f", "wav", "pipe:1",
  ], 2_000_000);
}

function candidatesForText(text: string, locationRef: string): Candidate[] {
  const normalized = text.trim();
  if (!normalized) return [];
  const candidates = detectCommercialClaimCandidates(collectCommercialClaimText({ contentText: normalized, metadata: null }));
  return candidates.map(candidate => ({
    reasonCode: candidate.reasonCode,
    confidence: candidate.confidence,
    locationRef,
  }));
}

function uniqueCandidates(values: Candidate[]): Candidate[] {
  const unique = new Map<string, Candidate>();
  for (const value of values) unique.set(`${value.reasonCode}:${value.locationRef ?? ""}`, value);
  return [...unique.values()].slice(0, 100);
}

async function analyzeImage(input: { buffer: Buffer; fileName: string; mimeType: string; tenantId: string; locationRef: string }): Promise<{ candidates: Candidate[]; coverage: Record<string, unknown> }> {
  const result = await analyzeLocalAiAttachmentAssist({
    fileName: input.fileName,
    mimeType: input.mimeType,
    contentBase64: input.buffer.toString("base64"),
    mode: "document_ocr",
    analysisProfile: "document_ocr",
    tenantId: input.tenantId,
  });
  const text = [result.ocrText, result.extractedText, result.caption].filter((part): part is string => Boolean(part?.trim())).join("\n");
  return {
    candidates: candidatesForText(text, input.locationRef),
    coverage: { imageVision: true, ocr: true, textFound: Boolean(text), extractor: result.extractor, warning: result.warning ? "ANALYZER_WARNING" : null },
  };
}

async function analyzeAudio(input: {
  filePath: string;
  tenantId: string;
  hasAudio: boolean;
  duration: number;
  initialBuffer?: Buffer;
}): Promise<{ candidates: Candidate[]; transcriptChunks: number; transcriptAvailable: boolean }> {
  if (!input.hasAudio) return { candidates: [], transcriptChunks: 0, transcriptAvailable: false };
  if (!Number.isFinite(input.duration) || input.duration <= 0 || input.duration > MAX_MEDIA_DURATION_SECONDS) {
    throw Object.assign(new Error("MEDIA_SCAN_DURATION_LIMIT_EXCEEDED"), { class: "permanent" as const });
  }
  const candidates: Candidate[] = [];
  let chunks = 0;
  for (let offset = 0; offset < input.duration; offset += AUDIO_CHUNK_SECONDS) {
    const wav = input.initialBuffer && offset === 0
      ? input.initialBuffer
      : await extractAudioChunk(input.filePath, offset);
    if (wav.byteLength > 1_920_000) throw Object.assign(new Error("MEDIA_SCAN_AUDIO_CHUNK_LIMIT_EXCEEDED"), { class: "permanent" as const });
    const transcript = await transcribe(wav, { format: "wav", language: "th" });
    candidates.push(...candidatesForText(transcript.text, `audio@${offset.toFixed(0)}s`));
    chunks += 1;
  }
  return { candidates, transcriptChunks: chunks, transcriptAvailable: chunks > 0 };
}

async function markScan(input: {
  db: DrizzleDB;
  assessmentId: string;
  tenantId: string;
  userId: number;
  status: ScanStatus;
  reasonCode?: string;
  coverage?: Record<string, unknown>;
  candidates?: Candidate[];
}): Promise<void> {
  const timestamp = new Date();
  await input.db.update(legacyComplianceAssessments).set({
    mediaScanUpdatedAt: timestamp,
    mediaScanStatus: input.status,
    mediaScanCoverage: input.coverage ?? {},
    mediaScanCandidates: input.candidates ?? [],
    verificationStatus: "UNVERIFIED",
    commercialPublishAllowed: false,
    decision: "WARN",
    findingsSummary: updateFinding(input.reasonCode ?? `MEDIA_SCAN_${input.status}`, input.status),
  }).where(and(
    eq(legacyComplianceAssessments.id, input.assessmentId),
    eq(legacyComplianceAssessments.tenantId, input.tenantId),
    eq(legacyComplianceAssessments.createdByUserId, input.userId),
  ));
}

export async function executeLegacyComplianceMediaScan(input: {
  tenantId: string;
  userId: number;
  assessmentId: string;
  reportProgress?: (progress: { progress: number; stage: string }) => Promise<void>;
  db?: DrizzleDB | null;
}): Promise<{ assessmentId: string; status: "COMPLETE" | "INCOMPLETE"; candidateCount: number; coverage: Record<string, unknown> }> {
  const db = dbOrThrow(input.db ?? await getDb());
  const [assessment] = await db.select({
    id: legacyComplianceAssessments.id,
    mediaAssetId: legacyComplianceAssessments.mediaAssetId,
    contentDigest: legacyComplianceAssessments.contentDigest,
    contentVersion: legacyComplianceAssessments.contentVersion,
    mediaScanStatus: legacyComplianceAssessments.mediaScanStatus,
    processingConsentAt: legacyComplianceAssessments.processingConsentAt,
    processingConsentByUserId: legacyComplianceAssessments.processingConsentByUserId,
  }).from(legacyComplianceAssessments).where(and(
    eq(legacyComplianceAssessments.id, input.assessmentId),
    eq(legacyComplianceAssessments.tenantId, input.tenantId),
    eq(legacyComplianceAssessments.createdByUserId, input.userId),
  )).limit(1);
  if (!assessment?.mediaAssetId || !assessment.processingConsentAt || assessment.processingConsentByUserId !== input.userId) {
    throw Object.assign(new Error("COMPLIANCE_MEDIA_SCAN_SCOPE_INVALID"), { class: "permanent" as const });
  }
  const flags = await getTenantFeatureFlags(input.tenantId);
  if (!flags.documentOcrExternalProcessing) {
    await markScan({ db, assessmentId: input.assessmentId, tenantId: input.tenantId, userId: input.userId, status: "INCOMPLETE", reasonCode: "MEDIA_SCAN_PROCESSING_DISABLED" });
    return { assessmentId: input.assessmentId, status: "INCOMPLETE", candidateCount: 0, coverage: { status: "processing_disabled" } };
  }

  const [asset] = await db.select({
    id: mediaAssets.id,
    tenantId: mediaAssets.tenantId,
    userId: mediaAssets.userId,
    status: mediaAssets.status,
    storageKey: mediaAssets.storageKey,
    originalUrl: mediaAssets.originalUrl,
    mimeType: mediaAssets.mimeType,
    fileSize: mediaAssets.fileSize,
    checksumSha256: mediaAssets.checksumSha256,
    createdAt: mediaAssets.createdAt,
    updatedAt: mediaAssets.updatedAt,
  }).from(mediaAssets).where(and(
    eq(mediaAssets.id, assessment.mediaAssetId),
    eq(mediaAssets.tenantId, input.tenantId),
    eq(mediaAssets.userId, input.userId),
    eq(mediaAssets.status, "ready"),
  )).limit(1);
  const kind = asset ? allowedMediaType(asset.mimeType) : null;
  if (!asset || !kind || asset.checksumSha256?.toLowerCase() !== assessment.contentDigest || mediaVersion(asset) !== assessment.contentVersion) {
    await markScan({ db, assessmentId: input.assessmentId, tenantId: input.tenantId, userId: input.userId, status: "INCOMPLETE", reasonCode: "MEDIA_SCAN_ASSET_CHANGED" });
    return { assessmentId: input.assessmentId, status: "INCOMPLETE", candidateCount: 0, coverage: { status: "asset_changed" } };
  }

  await markScan({ db, assessmentId: input.assessmentId, tenantId: input.tenantId, userId: input.userId, status: "RUNNING", reasonCode: "MEDIA_SCAN_RUNNING" });
  await input.reportProgress?.({ progress: 5, stage: "load_owned_media" });
  let tempDir: string | null = null;
  try {
    const buffer = await storageReadBuffer(asset.storageKey);
    const byteLimit = kind === "image" ? MAX_IMAGE_BYTES : MAX_AUDIO_VIDEO_BYTES;
    if (!buffer || buffer.byteLength < 1 || buffer.byteLength > byteLimit) {
      await markScan({ db, assessmentId: input.assessmentId, tenantId: input.tenantId, userId: input.userId, status: "INCOMPLETE", reasonCode: "MEDIA_SCAN_SOURCE_UNAVAILABLE" });
      return { assessmentId: input.assessmentId, status: "INCOMPLETE", candidateCount: 0, coverage: { status: "source_unavailable" } };
    }
    const actualDigest = createHash("sha256").update(buffer).digest("hex");
    if (actualDigest !== assessment.contentDigest) {
      await markScan({ db, assessmentId: input.assessmentId, tenantId: input.tenantId, userId: input.userId, status: "INCOMPLETE", reasonCode: "MEDIA_SCAN_DIGEST_MISMATCH" });
      return { assessmentId: input.assessmentId, status: "INCOMPLETE", candidateCount: 0, coverage: { status: "digest_mismatch" } };
    }
    await input.reportProgress?.({ progress: 12, stage: "verify_media_digest" });

    const candidates: Candidate[] = [];
    let coverage: Record<string, unknown>;
    if (kind === "image") {
      const analyzed = await analyzeImage({ buffer, fileName: `media-${asset.id}${assetExtension(asset)}`, mimeType: asset.mimeType, tenantId: input.tenantId, locationRef: "image@0s" });
      candidates.push(...analyzed.candidates);
      coverage = { mediaType: kind, frameCount: 1, audioTranscriptChunks: 0, ...analyzed.coverage };
    } else {
      tempDir = await mkdtemp(path.join(os.tmpdir(), "smartaihub-compliance-scan-"));
      const filePath = path.join(tempDir, `asset${assetExtension(asset)}`);
      await writeFile(filePath, buffer, { flag: "wx", mode: 0o600 });
      const probe = await probeMedia(filePath);
      const duration = Number(probe.duration ?? 0);
      const hasVideo = kind === "video";
      const hasAudio = kind === "audio" || probe.streams?.some(stream => stream.codec_type === "audio") === true;
      if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_MEDIA_DURATION_SECONDS) {
        await markScan({ db, assessmentId: input.assessmentId, tenantId: input.tenantId, userId: input.userId, status: "INCOMPLETE", reasonCode: "MEDIA_SCAN_DURATION_LIMIT_EXCEEDED" });
        return { assessmentId: input.assessmentId, status: "INCOMPLETE", candidateCount: 0, coverage: { mediaType: kind, durationSeconds: Number.isFinite(duration) ? duration : null, status: "duration_limit" } };
      }
      let frameCount = 0;
      if (hasVideo) {
        for (let index = 0; index < FRAME_SAMPLE_RATIOS.length; index += 1) {
          const timestamp = Math.min(duration - 0.1, Math.max(0, duration * FRAME_SAMPLE_RATIOS[index]));
          const frame = await extractFrame(filePath, timestamp);
          if (frame.byteLength < 1 || frame.byteLength > MAX_IMAGE_BYTES) throw Object.assign(new Error("MEDIA_SCAN_FRAME_INVALID"), { class: "permanent" as const });
          const analyzed = await analyzeImage({ buffer: frame, fileName: `media-${asset.id}-frame-${index + 1}.png`, mimeType: "image/png", tenantId: input.tenantId, locationRef: `frame_${index + 1}@${timestamp.toFixed(2)}s` });
          candidates.push(...analyzed.candidates);
          frameCount += 1;
          await input.reportProgress?.({ progress: 20 + Math.floor((index + 1) * 35 / FRAME_SAMPLE_RATIOS.length), stage: `analyze_frame_${index + 1}` });
        }
      }
      const audioResult = await analyzeAudio({ filePath, tenantId: input.tenantId, hasAudio, duration });
      candidates.push(...audioResult.candidates);
      coverage = {
        mediaType: kind,
        durationSeconds: Math.round(duration * 100) / 100,
        frameCount,
        frameSampleRatios: hasVideo ? [...FRAME_SAMPLE_RATIOS] : [],
        audioTrackPresent: hasAudio,
        audioTranscriptChunks: audioResult.transcriptChunks,
        transcriptAvailable: audioResult.transcriptAvailable,
        imageVision: hasVideo,
        ocr: hasVideo,
      };
    }
    const normalizedCandidates = uniqueCandidates(candidates);
    await markScan({
      db,
      assessmentId: input.assessmentId,
      tenantId: input.tenantId,
      userId: input.userId,
      status: "COMPLETE",
      reasonCode: normalizedCandidates.length ? "MEDIA_SCAN_CANDIDATES_FOUND" : "MEDIA_SCAN_COMPLETE_ADVISORY_ONLY",
      coverage,
      candidates: normalizedCandidates,
    });
    await db.insert(legacyComplianceAuditEvents).values({
      tenantId: input.tenantId,
      actorUserId: input.userId,
      eventType: "MEDIA_SCAN_COMPLETED",
      subjectRef: `media_asset:${asset.id}`,
      reasonCode: normalizedCandidates.length ? "MEDIA_SCAN_CANDIDATES_FOUND" : "MEDIA_SCAN_COMPLETE_ADVISORY_ONLY",
      metadata: {
        assessmentId: input.assessmentId,
        contentDigest: actualDigest,
        coverage,
        candidateReasonCodes: normalizedCandidates.map(candidate => candidate.reasonCode),
      },
    });
    await input.reportProgress?.({ progress: 98, stage: "persist_scan_receipt" });
    return { assessmentId: input.assessmentId, status: "COMPLETE", candidateCount: normalizedCandidates.length, coverage };
  } catch (error) {
    const diagnosticCode = error instanceof Error && /^[A-Z0-9_]{1,80}$/.test(error.message)
      ? error.message
      : "MEDIA_SCAN_ANALYZER_FAILED";
    const errorClass = (error as { class?: unknown } | null)?.class;
    await markScan({
      db,
      assessmentId: input.assessmentId,
      tenantId: input.tenantId,
      userId: input.userId,
      status: errorClass === "permanent" ? "INCOMPLETE" : "FAILED",
      reasonCode: diagnosticCode,
    });
    if (errorClass === "permanent") {
      return { assessmentId: input.assessmentId, status: "INCOMPLETE", candidateCount: 0, coverage: { status: diagnosticCode } };
    }
    throw Object.assign(error instanceof Error ? error : new Error("MEDIA_SCAN_ANALYZER_FAILED"), { class: "retryable" as const });
  } finally {
    if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
