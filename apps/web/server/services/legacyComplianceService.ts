import crypto from "node:crypto";

import { TRPCError } from "@trpc/server";
import {
  LegacyComplianceApiError,
  LegacyComplianceClient,
  assertCommercialPublishAllowed,
  type LegacyComplianceCheckResponse,
  type LegacyCompliancePlatform,
  type LegacyComplianceSubmission,
} from "./legacyComplianceClient";
import { getMarketplaceProductComplianceForPublish } from "./marketplaceProductComplianceService";
import { collectCommercialClaimText, detectCommercialClaimCandidates } from "./commercialClaimCandidates";
import { getLegacyMediaScanCandidatesForPublish } from "./legacyComplianceMediaScanService";

export type LegacyPublishContext = {
  readonly tenantId: string;
  readonly userId?: number;
  readonly entityRef: string;
  readonly platform: string;
  readonly contentText?: string | null;
  readonly contentLink?: string | null;
  readonly mediaRefs?: readonly string[] | null;
  readonly metadata?: Record<string, unknown> | null;
  readonly updatedAt?: Date | string | null;
  readonly artifactDigest?: string | null;
  readonly destinationRef?: string;
};

export type LegacyPublishComplianceResult = {
  readonly commercial: boolean;
  readonly checks: readonly LegacyComplianceCheckResponse[];
  readonly mediaChecks?: readonly LegacyComplianceCheckResponse[];
};

const AUTO_REVIEW_SOURCES = new Set([
  "marketplace_auto_review_reels",
  "marketplace_auto_review_photo_post",
]);
const MARKETPLACE_HOSTS: Readonly<Record<string, LegacyCompliancePlatform>> = {
  "shopee.co.th": "SHOPEE_AFFILIATE",
  "shope.ee": "SHOPEE_AFFILIATE",
  "tiktok.com": "TIKTOK_SHOP",
  "www.tiktok.com": "TIKTOK_SHOP",
};

export function validateLegacyCommercialPublish(
  context: LegacyPublishContext,
  options: { readonly client?: Pick<LegacyComplianceClient, "publishValidation"> & Partial<Pick<LegacyComplianceClient, "mediaScan">>; readonly now?: () => number } = {},
): Promise<LegacyPublishComplianceResult> {
  const commercialSignals = deriveCommercialSignals(context);
  if (!commercialSignals.commercial) return Promise.resolve({ commercial: false, checks: [] });

  const client = options.client ?? new LegacyComplianceClient();
  const contentDigest = digestArtifact(context);
  const contentVersion = buildContentVersion(context);
  const productRef = commercialSignals.productRef ?? `legacy:${context.entityRef}`;
  const textCandidates = detectCommercialClaimCandidates(collectCommercialClaimText({
    contentText: context.contentText,
    metadata: context.metadata,
  }));
  const platformChecks = uniquePlatforms([
    resolveTargetPlatform(context.platform),
    ...(commercialSignals.affiliatePlatform ? [commercialSignals.affiliatePlatform] : []),
  ]);

  return (async () => {
    const mediaScan = await getLegacyMediaScanCandidatesForPublish({
      tenantId: context.tenantId,
      userId: context.userId,
      mediaRefs: context.mediaRefs ?? [],
    });
    const modelCandidates = [...new Map(
      [...textCandidates, ...mediaScan.candidates].map(candidate => [
        `${candidate.reasonCode}:${candidate.confidence ?? ""}`,
        candidate,
      ])
    ).values()];
    const checks: LegacyComplianceCheckResponse[] = [];
    const mediaChecks: LegacyComplianceCheckResponse[] = [];
    let productCompliance: Awaited<ReturnType<typeof getMarketplaceProductComplianceForPublish>> = null;
    if (context.userId && commercialSignals.productRef) {
      try {
        productCompliance = await getMarketplaceProductComplianceForPublish({
          tenantId: context.tenantId,
          userId: context.userId,
          productId: commercialSignals.productRef,
        });
      } catch {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "ยังตรวจสอบข้อมูลการอนุญาตของสินค้าไม่ได้ กรุณาบันทึกฉบับร่างและลองใหม่ภายหลัง",
        });
      }
    }
    if ((context.mediaRefs?.length ?? 0) > 0 && typeof client.mediaScan === "function") {
      for (const platform of platformChecks) {
        const mediaSubmission: LegacyComplianceSubmission = {
          action: "CONTINUE_STORY",
          checkpoint: "GENERATED_MEDIA",
          jurisdiction: "TH",
          platform,
          commerciality: "COMMERCIAL",
          product: productCompliance?.product ?? {
            ref: productRef,
            categoryId: null,
            classificationStatus: "CLASSIFICATION_REQUIRED",
          },
          disclosure: { platformDisclosureEnabled: false },
          aiGenerated: commercialSignals.aiGenerated,
          mediaType: mediaScan.mediaTypes.some((value) => value.startsWith("video/"))
            ? "video"
            : mediaScan.mediaTypes.some((value) => value.startsWith("audio/")) ? "audio" : "image",
          claimRefs: [
            crypto.createHash("sha256").update(context.contentText ?? "").digest("hex").slice(0, 32),
            ...mediaScan.claimRefs,
          ],
          modelCandidates,
          evidence: productCompliance?.evidence ?? [],
          contentDigest,
          contentVersion,
          idempotencyKey: `legacy-media-scan:${context.entityRef}:${platform}:${crypto.randomUUID()}`,
        };
        // This is an advisory multimodal checkpoint. The fresh final-publish
        // validation below remains the required gate and fails closed.
        try {
          mediaChecks.push(await client.mediaScan(context.tenantId, mediaSubmission));
        } catch {
          // Preserve the artifact and continue to the authoritative final gate.
        }
      }
    }
    for (const platform of platformChecks) {
      const submission: LegacyComplianceSubmission = {
        action: "PUBLISH_COMMERCIAL",
        checkpoint: "FINAL_PUBLISH",
        jurisdiction: "TH",
        platform,
        commerciality: "COMMERCIAL",
        product: productCompliance?.product ?? {
          ref: productRef,
          categoryId: null,
          classificationStatus: "CLASSIFICATION_REQUIRED",
        },
        // Disclosure metadata supplied with a post is user-controlled; until a
        // trusted product profile owns it, a commercial post cannot self-assert it.
        disclosure: { platformDisclosureEnabled: false },
        aiGenerated: commercialSignals.aiGenerated,
        modelCandidates,
        evidence: productCompliance?.evidence ?? [],
        contentDigest,
        contentVersion,
        idempotencyKey: `legacy-publish:${context.entityRef}:${platform}:${crypto.randomUUID()}`,
      };

      let response: LegacyComplianceCheckResponse;
      try {
        response = await client.publishValidation(context.tenantId, submission);
      } catch (error) {
        if (error instanceof LegacyComplianceApiError) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "ยังตรวจสอบการโฆษณาสินค้าไม่ได้ กรุณาบันทึกเป็นฉบับร่างและลองใหม่ภายหลัง",
            cause: { reasonCode: error.code },
          });
        }
        throw error;
      }

      if (response.receipt.contentDigest !== contentDigest || response.receipt.contentVersion !== contentVersion) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "ผลตรวจไม่ตรงกับเนื้อหาฉบับปัจจุบัน กรุณาตรวจสอบอีกครั้งก่อนเผยแพร่",
        });
      }
      assertCommercialPublishAllowed(response, options.now?.() ?? Date.now());
      checks.push(response);
    }
    return { commercial: true, checks, mediaChecks };
  })();
}

export function deriveCommercialSignals(context: LegacyPublishContext): {
  readonly commercial: boolean;
  readonly productRef: string | null;
  readonly affiliatePlatform: LegacyCompliancePlatform | null;
  readonly aiGenerated: boolean;
} {
  const metadata = isRecord(context.metadata) ? context.metadata : {};
  const snapshot = isRecord(metadata.snapshot) ? metadata.snapshot : {};
  const source = readString(metadata.source);
  const affiliateUrl = firstString(
    metadata.affiliateUrl,
    metadata.affiliateLink,
    snapshot.affiliateUrl,
    context.contentLink,
  );
  const affiliatePlatform =
    normalizeAffiliatePlatform(metadata.affiliatePlatform) ??
    normalizeAffiliatePlatform(snapshot.affiliatePlatform) ??
    detectAffiliatePlatform(affiliateUrl);
  const productRef = firstString(
    metadata.complianceProductRef,
    metadata.productRef,
    metadata.productId,
    metadata.marketplaceProductId,
    snapshot.productRef,
    snapshot.productId,
  );
  const explicitCommercial = metadata.isCommercial === true || metadata.paidPromotion === true ||
    metadata.brandedContent === true || metadata.commercialTieIn === true ||
    metadata.affiliateLinkStatus === "ready" || metadata.affiliateLinkStatus === "manual_handoff";
  const marketplaceReview = source !== null && AUTO_REVIEW_SOURCES.has(source);
  const hasProductSignal = Boolean(productRef || affiliateUrl && affiliatePlatform || affiliatePlatform);
  const commercial = explicitCommercial || marketplaceReview || hasProductSignal;

  return {
    commercial,
    productRef: productRef ? normalizeSafeRef(productRef) : null,
    affiliatePlatform,
    aiGenerated: metadata.aiGenerated === true || metadata.generatedByAi === true || marketplaceReview,
  };
}

export function digestArtifact(context: LegacyPublishContext): string {
  const mediaRefs = Array.isArray(context.mediaRefs) ? context.mediaRefs : [];
  const canonical = JSON.stringify({
    contentText: context.contentText ?? null,
    contentLink: context.contentLink ?? null,
    mediaRefs,
    commercialTextDigest: crypto.createHash("sha256").update(JSON.stringify(collectCommercialClaimText({
      contentText: context.contentText,
      metadata: context.metadata,
    }))).digest("hex"),
    artifactDigest: normalizeDigest(context.artifactDigest),
    ...(context.destinationRef ? { destinationRef: context.destinationRef } : {}),
    metadata: selectComplianceMetadata(context.metadata),
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

function normalizeDigest(value: string | null | undefined): string | null {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value.toLowerCase()) ? value.toLowerCase() : null;
}

export function buildContentVersion(context: LegacyPublishContext): string {
  const updatedAt = context.updatedAt instanceof Date
    ? context.updatedAt.toISOString()
    : typeof context.updatedAt === "string" ? context.updatedAt : "unknown";
  return `${context.entityRef}:${updatedAt}:${digestArtifact(context).slice(0, 16)}`.slice(0, 160);
}

function selectComplianceMetadata(input: unknown): Record<string, unknown> {
  const metadata = isRecord(input) ? input : {};
  const snapshot = isRecord(metadata.snapshot) ? metadata.snapshot : {};
  return {
    source: readString(metadata.source),
    productRef:
      readString(metadata.complianceProductRef) ??
      readString(metadata.productRef) ??
      readString(metadata.productId) ??
      readString(metadata.marketplaceProductId),
    affiliatePlatform: readString(metadata.affiliatePlatform) ?? readString(snapshot.affiliatePlatform),
    affiliateLinkStatus: readString(metadata.affiliateLinkStatus),
    aiGenerated: metadata.aiGenerated === true || metadata.generatedByAi === true,
    commercialTieIn: metadata.commercialTieIn === true,
    artifactChecksum: readString(metadata.artifactChecksum),
    finalArtifactRef: readString(metadata.finalVideoArtifactId),
  };
}

function resolveTargetPlatform(value: string): LegacyCompliancePlatform {
  const normalized = value.trim().toLowerCase();
  if (normalized.includes("tiktok")) return "TIKTOK";
  if (normalized.includes("meta") || normalized.includes("facebook") || normalized.includes("instagram")) return "META";
  if (normalized.includes("shopee")) return "SHOPEE";
  return normalized.toUpperCase().replace(/[^A-Z0-9_-]/g, "_").slice(0, 80) || "UNKNOWN_PLATFORM";
}

function normalizeAffiliatePlatform(value: unknown): LegacyCompliancePlatform | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (["shopee", "shopee_affiliate", "shopee-affiliate"].includes(normalized)) return "SHOPEE_AFFILIATE";
  if (["tiktok", "tiktok_shop", "tiktok-shop"].includes(normalized)) return "TIKTOK_SHOP";
  return null;
}

function detectAffiliatePlatform(value: string | null): LegacyCompliancePlatform | null {
  if (!value) return null;
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    if (MARKETPLACE_HOSTS[hostname]) return MARKETPLACE_HOSTS[hostname];
    if (hostname.endsWith(".shopee.co.th") || hostname.endsWith(".shopee.sg")) return "SHOPEE_AFFILIATE";
    if (hostname.endsWith(".tiktok.com")) return "TIKTOK_SHOP";
  } catch {
    return null;
  }
  return null;
}

function uniquePlatforms(values: readonly LegacyCompliancePlatform[]): LegacyCompliancePlatform[] {
  return [...new Set(values.filter(Boolean))];
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 192);
  }
  return null;
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 192) : null;
}

function normalizeSafeRef(value: string): string {
  return value.replace(/[^a-zA-Z0-9._:/-]/g, "_").slice(0, 192) || "legacy-product-unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
