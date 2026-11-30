import crypto from "node:crypto";

import { TRPCError } from "@trpc/server";
import { SignJWT } from "jose";

const APP_ID = "smartaihub-legacy";
const TOKEN_AUDIENCE = "smartaihub-compliance-core";
const TOKEN_ISSUER = `smartaihub-compliance-module:${APP_ID}`;
const TOKEN_TTL_SECONDS = 60;
const MAX_RESPONSE_BYTES = 64 * 1024;

export type LegacyComplianceDecision = "ALLOW" | "WARN" | "RESTRICT" | "LICENSE_REQUIRED" | "BLOCK";
export type LegacyComplianceVerification = "CLASSIFICATION_REQUIRED" | "UNVERIFIED" | "VERIFIED";
export type LegacyCompliancePlatform = "SHOPEE_AFFILIATE" | "SHOPEE" | "TIKTOK_SHOP" | "TIKTOK" | "META" | string;
export type LegacyComplianceAdvisoryCandidate = {
  reasonCode: string;
  decision?: LegacyComplianceDecision;
  confidence?: number;
};
const RECOVERY_ACTIONS = new Set([
  "SAFE_REWRITE",
  "REMOVE_CLAIM",
  "REPLACE_PRODUCT",
  "REMOVE_COMMERCIAL_TIE_IN",
  "CONTINUE_STORY_GENERATION",
  "SAVE_UNPUBLISHED_DRAFT",
  "LIMITED_REVIEW",
]);

export type LegacyComplianceSubmission = {
  action: "PUBLISH_COMMERCIAL" | "PUBLISH_NONCOMMERCIAL" | "CONTINUE_STORY" | "SAVE_DRAFT" | "CHECK_COMPLIANCE";
  checkpoint: "PRODUCT_INTAKE" | "SCRIPT_STORYBOARD" | "GENERATED_MEDIA" | "FINAL_PUBLISH";
  jurisdiction: string;
  platform: LegacyCompliancePlatform | null;
  commerciality: "COMMERCIAL" | "NON_COMMERCIAL" | "UNKNOWN";
  product?: {
    ref: string;
    categoryId: string | null;
    classificationStatus: LegacyComplianceVerification;
  } | null;
  disclosure?: { platformDisclosureEnabled?: boolean };
  aiGenerated?: boolean;
  mediaType?: string;
  claimRefs?: string[];
  modelCandidates?: LegacyComplianceAdvisoryCandidate[];
  evidence: Array<{
    ref: string;
    type: string;
    verificationStatus: LegacyComplianceVerification;
    productRef?: string;
    licenseeRef?: string;
    jurisdiction?: string;
    platform?: LegacyCompliancePlatform;
    mediaType?: string;
    claimRefs?: string[];
    validFrom?: string;
    validUntil?: string;
    digest?: string;
  }>;
  contentDigest: string;
  contentVersion: string;
  idempotencyKey: string;
};

export type LegacyComplianceCheckResponse = {
  receipt: {
    receiptId: string;
    contentDigest: string;
    contentVersion: string;
    decision: LegacyComplianceDecision;
    verificationStatus: LegacyComplianceVerification;
    expiresAt: string;
    policyVersions: Array<{ packId: string; version: string }>;
  };
  evaluation: {
    decision: LegacyComplianceDecision;
    verificationStatus: LegacyComplianceVerification;
    commercialPublishAllowed: boolean;
    storyContinuationAllowed: true;
    allowedActions: string[];
    advisoryCandidates?: LegacyComplianceAdvisoryCandidate[];
    findings: Array<{
      reasonCode: string;
      decision: LegacyComplianceDecision;
      scope: "LEGAL" | "PLATFORM" | "INTERNAL_RISK";
      verificationStatus: LegacyComplianceVerification;
      sourceUrl: string | null;
      affectedScope: string;
    }>;
    policyVersions: Array<{ packId: string; version: string }>;
  };
};
export type LegacyComplianceEvidenceResponse = { productRef: string; evidenceRef: string; verificationStatus: "UNVERIFIED" };
export type LegacyCompliancePoliciesResponse = {
  schemaVersion: "smartaihub.compliance-policies.v1";
  policyVersions: Array<{
    packId: string;
    version: string;
    status: "ACTIVE" | "CANDIDATE" | "SUPERSEDED";
    verificationStatus: "VERIFIED" | "UNVERIFIED";
    scope: "LEGAL" | "PLATFORM" | "INTERNAL_RISK";
    jurisdiction: string;
    applicableCategories: string[];
    applicablePlatforms: string[];
    sourceUrl: string | null;
    sourceDigest: string | null;
    legalReference: string | null;
    effectiveFrom: string | null;
    effectiveUntil: string | null;
    lastVerifiedAt: string | null;
    regressionCaseCount: number;
  }>;
};

export type LegacyCompliancePolicyAdminResponse = {
  schemaVersion: "smartaihub.compliance-admin-policies.v1";
  policyVersions: LegacyCompliancePoliciesResponse["policyVersions"];
  policyRules: Array<{
    ruleId: string;
    packId: string;
    version: string;
    scope: "LEGAL" | "PLATFORM" | "INTERNAL_RISK";
    status: "ACTIVE" | "CANDIDATE" | "SUPERSEDED";
    verificationStatus: "VERIFIED" | "UNVERIFIED";
    applicability: Record<string, unknown>;
    predicate: Record<string, unknown>;
    requiredEvidence: string[];
    exceptions: Array<Record<string, unknown>>;
    decision: LegacyComplianceDecision;
    reasonCode: string;
    sourceUrl: string | null;
    effectiveFrom?: string;
    effectiveUntil?: string;
    allowedRecoveryActions?: string[];
  }>;
};

export type LegacyCompliancePolicyCandidate = {
  source: {
    sourceId: string;
    sourceUrl: string;
    authority: string;
    legalReference: string | null;
    sourceDigest: string | null;
    jurisdiction: string;
    fetchedAt: string;
    lastVerifiedAt: string | null;
    metadata: Record<string, unknown>;
  };
  policy: {
    packId: string;
    version: string;
    verificationStatus: "UNVERIFIED" | "VERIFIED";
    scope: "LEGAL" | "PLATFORM" | "INTERNAL_RISK";
    jurisdiction: string;
    applicableCategories: string[];
    applicablePlatforms: string[];
    effectiveFrom: string | null;
    effectiveUntil: string | null;
    lastVerifiedAt: string | null;
    legalReference: string | null;
  };
  rules: Array<{
    ruleId: string;
    packId: string;
    version: string;
    scope: "LEGAL" | "PLATFORM" | "INTERNAL_RISK";
    verificationStatus: "UNVERIFIED" | "VERIFIED";
    applicability: Record<string, unknown>;
    predicate: Record<string, unknown>;
    decision: LegacyComplianceDecision;
    reasonCode: string;
    requiredEvidence?: string[];
    exceptions?: Array<Record<string, unknown>>;
    allowedRecoveryActions?: string[];
  }>;
  regressionCases: Array<{
    ruleId: string | null;
    caseName: string;
    input: Partial<LegacyComplianceSubmission>;
    expectedDecision: LegacyComplianceDecision;
    expectedVerificationStatus: LegacyComplianceVerification;
  }>;
  reason: string;
};

export class LegacyComplianceApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
    this.name = "LegacyComplianceApiError";
  }
}

export type LegacyComplianceClientOptions = {
  readonly env?: NodeJS.ProcessEnv;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
};

export class LegacyComplianceClient {
  private readonly env: NodeJS.ProcessEnv;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;

  constructor(options: LegacyComplianceClientOptions = {}) {
    this.env = options.env ?? process.env;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.now = options.now ?? Date.now;
  }

  async check(tenantId: string, submission: LegacyComplianceSubmission): Promise<LegacyComplianceCheckResponse> {
    if (submission.action === "PUBLISH_COMMERCIAL" || submission.checkpoint === "FINAL_PUBLISH") {
      throw new Error("USE_PUBLISH_VALIDATION_FOR_FINAL_COMMERCIAL_CONTENT");
    }
    return this.request(tenantId, "/v1/compliance/checks", submission);
  }

  async mediaScan(tenantId: string, submission: LegacyComplianceSubmission): Promise<LegacyComplianceCheckResponse> {
    if (submission.checkpoint !== "GENERATED_MEDIA" || submission.action === "PUBLISH_COMMERCIAL") {
      throw new Error("GENERATED_MEDIA_ADVISORY_CONTEXT_REQUIRED");
    }
    return this.request(tenantId, "/v1/compliance/media-scans", submission);
  }

  async publishValidation(tenantId: string, submission: LegacyComplianceSubmission): Promise<LegacyComplianceCheckResponse> {
    if (submission.action !== "PUBLISH_COMMERCIAL" || submission.checkpoint !== "FINAL_PUBLISH" ||
        submission.commerciality !== "COMMERCIAL" || !submission.platform) {
      throw new Error("FINAL_COMMERCIAL_PUBLISH_CONTEXT_REQUIRED");
    }
    return this.request(tenantId, "/v1/compliance/publish-validation", submission);
  }

  async submitProductEvidence(
    tenantId: string,
    productRef: string,
    evidence: { evidenceRef: string; evidenceType: string; digest: string },
  ): Promise<LegacyComplianceEvidenceResponse> {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,191}$/.test(productRef) ||
        !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,191}$/.test(evidence.evidenceRef) ||
        !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,191}$/.test(evidence.evidenceType) ||
        !/^[a-f0-9]{64}$/.test(evidence.digest)) {
      throw new LegacyComplianceApiError(400, "compliance_evidence_reference_invalid");
    }
    return this.request(tenantId, `/v1/compliance/products/${encodeURIComponent(productRef)}/evidence`, evidence);
  }

  async listPolicies(tenantId: string): Promise<LegacyCompliancePoliciesResponse> {
    return this.request<LegacyCompliancePoliciesResponse>(tenantId, "/v1/compliance/policies");
  }

  async listPolicyAdminRegistry(tenantId: string): Promise<LegacyCompliancePolicyAdminResponse> {
    return this.request<LegacyCompliancePolicyAdminResponse>(tenantId, "/v1/compliance/admin/policies");
  }

  async createPolicyCandidate(tenantId: string, actorUserId: number, input: LegacyCompliancePolicyCandidate) {
    return this.request<{ packId: string; version: string; status: "CANDIDATE" }>(tenantId, "/v1/compliance/admin/policies", { ...input, actorRef: `admin:${actorUserId}` });
  }

  async activatePolicy(tenantId: string, actorUserId: number, packId: string, version: string, reason: string) {
    return this.request<{ packId: string; version: string; operation: "ACTIVATE" }>(tenantId, `/v1/compliance/admin/policies/${encodeURIComponent(packId)}/${encodeURIComponent(version)}/activate`, {
      actorRef: `admin:${actorUserId}`,
      reason,
    });
  }

  async rollbackPolicy(tenantId: string, actorUserId: number, packId: string, version: string, reason: string) {
    return this.request<{ packId: string; version: string; operation: "ROLLBACK" }>(tenantId, `/v1/compliance/admin/policies/${encodeURIComponent(packId)}/${encodeURIComponent(version)}/rollback`, {
      actorRef: `admin:${actorUserId}`,
      reason,
    });
  }

  private async request<Result = LegacyComplianceCheckResponse>(
    tenantId: string,
    path: string,
    body?: unknown,
  ): Promise<Result> {
    assertTenantId(tenantId);
    const { url, secret } = this.resolveConfig();
    const serialized = body === undefined ? undefined : JSON.stringify(body);
    if (serialized && Buffer.byteLength(serialized, "utf8") > 32 * 1024) {
      throw new LegacyComplianceApiError(413, "compliance_request_too_large");
    }
    const issuedAt = Math.floor(this.now() / 1000);
    const token = await new SignJWT({ tokenUse: "compliance-module", appId: APP_ID, tenantId })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer(TOKEN_ISSUER)
      .setAudience(TOKEN_AUDIENCE)
      .setSubject(tenantId)
      .setJti(crypto.randomUUID())
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + TOKEN_TTL_SECONDS)
      .sign(new TextEncoder().encode(secret));

    let response: Response;
    try {
      response = await this.fetcher(new URL(path, url), {
        method: serialized ? "POST" : "GET",
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
          ...(serialized ? { "content-type": "application/json" } : {}),
          "cache-control": "no-store",
        },
        ...(serialized ? { body: serialized } : {}),
        signal: AbortSignal.timeout(5_000),
        redirect: "error",
      });
    } catch {
      throw new LegacyComplianceApiError(503, "compliance_unavailable");
    }

    const payload = await readJsonBounded(response);
    if (!response.ok) {
      const code = isRecord(payload) && typeof payload.error === "string" && /^[a-z0-9_]{1,80}$/.test(payload.error)
        ? payload.error
        : "compliance_request_rejected";
      throw new LegacyComplianceApiError(response.status, code);
    }
    if (path.includes("/checks") || path.endsWith("/publish-validation") || path.endsWith("/media-scans")) {
      if (!isComplianceResponse(payload)) throw new LegacyComplianceApiError(502, "compliance_response_invalid");
    }
    return payload as Result;
  }

  private resolveConfig(): { url: string; secret: string } {
    const rawUrl = this.env.SMARTAIHUB_COMPLIANCE_CORE_URL;
    const secret = this.env.SMARTAIHUB_COMPLIANCE_SERVICE_KEY;
    if (!rawUrl || !secret || Buffer.byteLength(secret, "utf8") < 32) {
      throw new LegacyComplianceApiError(503, "compliance_unavailable");
    }
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new LegacyComplianceApiError(503, "compliance_unavailable");
    }
    const isLocalHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !isLocalHttp) || url.username || url.password || url.search || url.hash ||
        (url.pathname !== "/" && url.pathname !== "")) {
      throw new LegacyComplianceApiError(503, "compliance_unavailable");
    }
    return { url: url.origin, secret };
  }
}

export function assertCommercialPublishAllowed(response: LegacyComplianceCheckResponse, nowMs = Date.now()): void {
  const receiptExpiry = Date.parse(response.receipt.expiresAt);
  if (!Number.isFinite(receiptExpiry) || receiptExpiry <= nowMs ||
      response.receipt.contentDigest.length !== 64 ||
      (response.evaluation.advisoryCandidates?.length ?? 0) > 0 ||
      response.evaluation.commercialPublishAllowed !== true ||
      response.evaluation.verificationStatus !== "VERIFIED" ||
      !["ALLOW", "WARN"].includes(response.evaluation.decision)) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "โฆษณาสินค้านี้ยังเผยแพร่เชิงพาณิชย์ไม่ได้ กรุณาตรวจสอบสินค้าและหลักฐานตามรายการที่ระบบแสดง",
      cause: {
        decision: response.evaluation.decision,
        verificationStatus: response.evaluation.verificationStatus,
        reasonCodes: response.evaluation.findings.map((finding) => finding.reasonCode),
        advisoryCandidates: response.evaluation.advisoryCandidates ?? [],
        allowedActions: response.evaluation.allowedActions,
      },
    });
  }
}

function assertTenantId(value: string): void {
  if (typeof value !== "string" || value.trim() !== value || value.length < 1 || value.length > 128 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new LegacyComplianceApiError(400, "compliance_tenant_context_invalid");
  }
}

async function readJsonBounded(response: Response): Promise<unknown> {
  const length = response.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_RESPONSE_BYTES)) {
    await response.body?.cancel();
    throw new LegacyComplianceApiError(response.status, "compliance_response_too_large");
  }
  if (!response.body) throw new LegacyComplianceApiError(response.status, "compliance_response_invalid");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new LegacyComplianceApiError(response.status, "compliance_response_too_large");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch (error) {
    if (error instanceof LegacyComplianceApiError) throw error;
    throw new LegacyComplianceApiError(response.status, "compliance_response_invalid");
  } finally {
    reader.releaseLock();
  }
}

function isComplianceResponse(value: unknown): value is LegacyComplianceCheckResponse {
  if (!isRecord(value) || !isRecord(value.receipt) || !isRecord(value.evaluation)) return false;
  return typeof value.receipt.receiptId === "string" &&
    typeof value.receipt.contentDigest === "string" &&
    typeof value.receipt.contentVersion === "string" &&
    typeof value.receipt.expiresAt === "string" &&
    isDecision(value.receipt.decision) &&
    isVerification(value.receipt.verificationStatus) &&
    isDecision(value.evaluation.decision) &&
    isVerification(value.evaluation.verificationStatus) &&
    typeof value.evaluation.commercialPublishAllowed === "boolean" &&
    value.evaluation.storyContinuationAllowed === true &&
    isComplianceFindings(value.evaluation.findings) &&
    isRecoveryActions(value.evaluation.allowedActions) &&
    (value.evaluation.advisoryCandidates === undefined || isAdvisoryCandidates(value.evaluation.advisoryCandidates)) &&
    isPolicyVersions(value.receipt.policyVersions) &&
    isPolicyVersions(value.evaluation.policyVersions);
}

function isAdvisoryCandidates(value: unknown): value is LegacyComplianceAdvisoryCandidate[] {
  return Array.isArray(value) && value.length <= 100 && value.every((item) =>
    isRecord(item) &&
    typeof item.reasonCode === "string" && /^[A-Z0-9][A-Z0-9._-]{0,127}$/.test(item.reasonCode) &&
    (item.decision === undefined || isDecision(item.decision)) &&
    (item.confidence === undefined || (typeof item.confidence === "number" && Number.isFinite(item.confidence) && item.confidence >= 0 && item.confidence <= 1))
  );
}

function isComplianceFindings(value: unknown): value is LegacyComplianceCheckResponse["evaluation"]["findings"] {
  return Array.isArray(value) && value.length <= 256 && value.every((item) =>
    isRecord(item) &&
    typeof item.reasonCode === "string" && item.reasonCode.length > 0 && item.reasonCode.length <= 128 &&
    isDecision(item.decision) &&
    (item.scope === "LEGAL" || item.scope === "PLATFORM" || item.scope === "INTERNAL_RISK") &&
    isVerification(item.verificationStatus) &&
    (item.sourceUrl === null || typeof item.sourceUrl === "string") &&
    typeof item.affectedScope === "string" && item.affectedScope.length <= 128
  );
}

function isRecoveryActions(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= RECOVERY_ACTIONS.size &&
    value.every((action) => typeof action === "string" && RECOVERY_ACTIONS.has(action));
}

function isPolicyVersions(value: unknown): value is Array<{ packId: string; version: string }> {
  return Array.isArray(value) && value.length <= 128 && value.every((item) =>
    isRecord(item) &&
    typeof item.packId === "string" && item.packId.length > 0 && item.packId.length <= 96 &&
    typeof item.version === "string" && item.version.length > 0 && item.version.length <= 96
  );
}

function isDecision(value: unknown): value is LegacyComplianceDecision {
  return value === "ALLOW" || value === "WARN" || value === "RESTRICT" || value === "LICENSE_REQUIRED" || value === "BLOCK";
}

function isVerification(value: unknown): value is LegacyComplianceVerification {
  return value === "CLASSIFICATION_REQUIRED" || value === "UNVERIFIED" || value === "VERIFIED";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
