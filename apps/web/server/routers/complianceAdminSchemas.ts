import { z } from "zod";

const complianceDecisionSchema = z.enum(["ALLOW", "WARN", "RESTRICT", "LICENSE_REQUIRED", "BLOCK"]);
const verificationStatusSchema = z.enum(["VERIFIED", "UNVERIFIED", "CLASSIFICATION_REQUIRED"]);
const requirementScopeSchema = z.enum(["LEGAL", "PLATFORM", "INTERNAL_RISK"]);

const predicateSchema = z.union([
  z.object({ kind: z.literal("ALWAYS") }).strict(),
  z.object({ kind: z.literal("PLATFORM_DISCLOSURE_MISSING") }).strict(),
  z.object({ kind: z.literal("AI_GENERATED_CONTENT") }).strict(),
  z.object({ kind: z.literal("PRODUCT_CATEGORY_IN"), categories: z.array(z.string().min(1).max(96)).max(50) }).strict(),
  z.object({ kind: z.literal("REQUIRES_EVIDENCE"), evidenceType: z.string().min(1).max(64) }).strict(),
]);

const exceptionSchema = z.object({
  exceptionCode: z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,127}$/),
  when: z.string().max(500),
  requiredEvidence: z.array(z.string().min(1).max(64)).max(20).optional(),
  note: z.string().max(500).optional(),
}).strict();

const applicabilitySchema = z.object({
  jurisdiction: z.string().regex(/^[A-Z]{2,8}$/).optional(),
  platform: z.string().regex(/^[A-Z0-9_-]{1,64}$/).optional(),
  categories: z.array(z.string().min(1).max(96)).max(50).optional(),
  commercialOnly: z.boolean().optional(),
}).strict();

const evidenceSchema = z.object({
  ref: z.string().min(1).max(192),
  type: z.string().min(1).max(64),
  verificationStatus: verificationStatusSchema,
  productRef: z.string().min(1).max(192).optional(),
  licenseeRef: z.string().min(1).max(192).optional(),
  jurisdiction: z.string().min(2).max(8).optional(),
  platform: z.string().max(64).optional(),
  mediaType: z.string().max(64).optional(),
  claimRefs: z.array(z.string().min(1).max(192)).max(100).optional(),
  validFrom: z.string().datetime().optional(),
  validUntil: z.string().datetime().optional(),
  digest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();

const productSchema = z.object({
  ref: z.string().min(1).max(192),
  categoryId: z.string().max(96).nullable(),
  classificationStatus: verificationStatusSchema,
}).strict();

const regressionInputSchema = z.object({
  action: z.enum(["PUBLISH_COMMERCIAL", "PUBLISH_NONCOMMERCIAL", "CONTINUE_STORY", "SAVE_DRAFT", "CHECK_COMPLIANCE"]).optional(),
  checkpoint: z.enum(["PRODUCT_INTAKE", "SCRIPT_STORYBOARD", "GENERATED_MEDIA", "FINAL_PUBLISH"]).optional(),
  jurisdiction: z.string().regex(/^[A-Z]{2,8}$/).optional(),
  platform: z.string().max(64).nullable().optional(),
  commerciality: z.enum(["COMMERCIAL", "NON_COMMERCIAL", "UNKNOWN"]).optional(),
  contentDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  contentVersion: z.string().max(160).optional(),
  idempotencyKey: z.string().max(160).optional(),
  workerJobId: z.string().uuid().optional(),
  product: productSchema.nullable().optional(),
  disclosure: z.object({ platformDisclosureEnabled: z.boolean().optional() }).strict().optional(),
  aiGenerated: z.boolean().optional(),
  mediaType: z.string().max(64).optional(),
  claimRefs: z.array(z.string().min(1).max(192)).max(100).optional(),
  evidence: z.array(evidenceSchema).max(100).optional(),
}).strict();

export const compliancePolicyCandidateSchema = z.object({
  source: z.object({
    sourceId: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,127}$/),
    sourceUrl: z.string().url().max(2048).refine((value) => value.startsWith("https://"), "HTTPS source URL required"),
    authority: z.string().min(2).max(64),
    legalReference: z.string().max(2000).nullable(),
    sourceDigest: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
    jurisdiction: z.string().regex(/^[A-Z]{2,8}$/),
    fetchedAt: z.string().datetime(),
    lastVerifiedAt: z.string().datetime().nullable(),
    metadata: z.object({
      verificationMethod: z.string().max(500).optional(),
      coverage: z.string().max(500).optional(),
      apiAvailability: z.string().max(500).optional(),
      termsUrl: z.string().max(500).optional(),
      authRequirements: z.string().max(500).optional(),
      rateLimit: z.string().max(500).optional(),
      reviewNote: z.string().max(500).optional(),
    }).strict(),
  }).strict(),
  policy: z.object({
    packId: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,95}$/),
    version: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
    verificationStatus: z.enum(["UNVERIFIED", "VERIFIED"]),
    scope: requirementScopeSchema,
    jurisdiction: z.string().regex(/^[A-Z]{2,8}$/),
    applicableCategories: z.array(z.string().min(1).max(96)).max(50),
    applicablePlatforms: z.array(z.string().min(1).max(64)).max(50),
    effectiveFrom: z.string().datetime().nullable(),
    effectiveUntil: z.string().datetime().nullable(),
    lastVerifiedAt: z.string().datetime().nullable(),
    legalReference: z.string().max(2000).nullable(),
  }).strict(),
  rules: z.array(z.object({
    ruleId: z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,127}$/),
    packId: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,95}$/),
    version: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
    scope: requirementScopeSchema,
    verificationStatus: z.enum(["UNVERIFIED", "VERIFIED"]),
    applicability: applicabilitySchema,
    predicate: predicateSchema,
    decision: complianceDecisionSchema,
    reasonCode: z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,127}$/),
    requiredEvidence: z.array(z.string().min(1).max(64)).max(50).optional(),
    exceptions: z.array(exceptionSchema).max(20).optional(),
    allowedRecoveryActions: z.array(z.string().min(1).max(64)).max(10).optional(),
  }).strict()).min(1).max(100),
  regressionCases: z.array(z.object({
    ruleId: z.string().max(128).nullable(),
    caseName: z.string().min(1).max(160),
    input: regressionInputSchema,
    expectedDecision: complianceDecisionSchema,
    expectedVerificationStatus: verificationStatusSchema,
  }).strict()).min(1).max(100),
  reason: z.string().trim().min(10).max(1000),
}).strict();

export const compliancePolicyActionSchema = z.object({
  packId: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,95}$/),
  version: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
  reason: z.string().trim().min(10).max(1000),
}).strict();
