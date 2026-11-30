/**
 * Vertical Drama Series — legacy commercial-copy review heuristics.
 *
 * Extends (does not duplicate) `verticalDramaProductTieIn.ts`'s existing
 * regulated-claim screening (`VERTICAL_DRAMA_REGULATED_CLAIM_PATTERNS`,
 * `screenClaims`) with phrase patterns and suggested copy. Matches are review
 * candidates only: this module cannot make legal/platform decisions or verify
 * that a disclosure is required. The reviewed, versioned Compliance Core
 * policy registry is authoritative.
 *
 * Pure module — no DB/server imports, safe for both client (category select
 * UI, tooltip) and server (dialogue-generation compliance injection) use.
 */

/* -------------------------------------------------------------------------- */
/* Product category (additive `productTieIn.productCategory` field)          */
/* -------------------------------------------------------------------------- */

/**
 * Broad product categories the tie-in tab's "หมวดหมู่สินค้า" select offers.
 * The existing strings remain backward-compatible suggested copy; they do
 * not assert a statutory disclosure obligation.
 */
export const VERTICAL_DRAMA_PRODUCT_CATEGORIES = [
  "cosmetics",
  "supplement",
  "food_beverage",
  "general_goods",
  "service",
  "other",
] as const;

export type VerticalDramaProductCategory = (typeof VERTICAL_DRAMA_PRODUCT_CATEGORIES)[number];

export const VERTICAL_DRAMA_PRODUCT_CATEGORY_LABELS_TH: Record<VerticalDramaProductCategory, string> = {
  cosmetics: "เครื่องสำอาง",
  supplement: "อาหารเสริม",
  food_beverage: "อาหาร-เครื่องดื่ม",
  general_goods: "ของใช้ทั่วไป",
  service: "บริการ",
  other: "อื่นๆ",
};

export const VERTICAL_DRAMA_PRODUCT_CATEGORY_LABELS_EN: Record<VerticalDramaProductCategory, string> = {
  cosmetics: "Cosmetics",
  supplement: "Supplements",
  food_beverage: "Food & beverage",
  general_goods: "General goods",
  service: "Service",
  other: "Other",
};

export function normalizeVerticalDramaProductCategory(
  value: unknown,
): VerticalDramaProductCategory | undefined {
  if (
    typeof value === "string" &&
    (VERTICAL_DRAMA_PRODUCT_CATEGORIES as readonly string[]).includes(value)
  ) {
    return value as VerticalDramaProductCategory;
  }
  return undefined;
}

/* -------------------------------------------------------------------------- */
/* Category -> legacy suggested copy (kept for compatibility)                */
/* warning map with a sensible default)                                      */
/* -------------------------------------------------------------------------- */

/**
 * Legacy category-based suggested disclosure copy. Treat these values as
 * optional internal guidance until a reviewed policy rule establishes a
 * specific legal or platform requirement:
 *   - Supplements: suggested label reminder.
 *   - Cosmetics: suggested individual-results note.
 *   - Food and beverages: suggested balanced-diet note.
 *   - General goods, services and other: no suggestion by default.
 * These values are legacy UX/prompt guidance and must not be presented as
 * statutory requirements without a verified, applicable registry rule.
 */
export const VERTICAL_DRAMA_PRODUCT_CATEGORY_REQUIRED_DISCLOSURE_TH: Record<
  VerticalDramaProductCategory,
  string | undefined
> = {
  supplement: "อ่านคำเตือนในฉลากก่อนบริโภค",
  cosmetics: "ผลลัพธ์อาจแตกต่างกันไปในแต่ละบุคคล",
  food_beverage: "ควรบริโภคอาหารหลากหลายครบ 5 หมู่ในสัดส่วนที่เหมาะสม",
  general_goods: undefined,
  service: undefined,
  other: undefined,
};

/**
 * Resolve the mandatory disclosure line for a product category. Returns
 * `undefined` when the category has no mandated line (or is absent/unknown —
 * absent category is treated as "no category set", not an error, so tie-ins
 * created before this field existed keep working unchanged).
 */
export function resolveRequiredDisclosureForCategory(
  category: VerticalDramaProductCategory | string | null | undefined,
): string | undefined {
  const normalized = normalizeVerticalDramaProductCategory(category);
  if (!normalized) return undefined;
  return VERTICAL_DRAMA_PRODUCT_CATEGORY_REQUIRED_DISCLOSURE_TH[normalized];
}

/* -------------------------------------------------------------------------- */
/* Phrase review-candidate patterns — never a legal decision                 */
/* generic `VERTICAL_DRAMA_REGULATED_CLAIM_PATTERNS` in                       */
/* `verticalDramaProductTieIn.ts`.                                            */
/* -------------------------------------------------------------------------- */

/**
 * Heuristic phrase patterns, matched case-insensitively against Thai and
 * English text. A match does not establish applicability, falsity, or a legal
 * violation:
 *   - เครื่องสำอาง/อาหารเสริมห้ามอ้างรักษา/บำบัดโรค (cosmetics/supplements
 *     must never claim to cure/treat/prevent disease).
 *   - ห้ามคำเด็ดขาดเกินจริง (absolute/exaggerated claim words).
 *   - ยา/สมุนไพรต้องไม่โฆษณาสรรพคุณเกินทะเบียน (unregistered drug/herbal
 *     efficacy claims).
 */
export const VERTICAL_DRAMA_THAI_PROHIBITED_CLAIM_PATTERNS: readonly string[] = [
  // Disease cure/treatment claims (cosmetics/supplements/general).
  "รักษาโรค",
  "บำบัดโรค",
  "รักษาให้หาย",
  "หายขาด",
  "cure disease",
  "cures disease",
  "treats disease",
  "treat illness",
  // Absolute/exaggerated claim words.
  "ที่สุด",
  "ที่หนึ่ง",
  "ดีที่สุดในโลก",
  "หายขาด100%",
  "100%",
  "ปลอดภัยแน่นอน",
  "การันตี",
  "รับประกันผล",
  "the best in the world",
  "guaranteed results",
  "absolutely safe",
  // Unregistered drug/herbal efficacy over-claiming.
  "สรรพคุณเกินทะเบียน",
  "เกินกว่าที่ขึ้นทะเบียน",
  "ไม่ต้องพึ่งหมอ",
  "เลิกยาได้",
];

/**
 * Screen a list of proposed claims (dialogue lines, on-screen captions, etc.)
 * against legacy phrase patterns. It returns review candidates only; it does
 * not determine legal or platform applicability.
 */
export interface ThaiAdComplianceScreenResult {
  reviewCandidates: Array<{ claim: string; matchedPattern: string }>;
  hasCandidates: boolean;
  /** @deprecated Compatibility alias; these are candidates, not violations. */
  violations: Array<{ claim: string; matchedPattern: string }>;
  /** @deprecated Compatibility alias; a match does not establish a violation. */
  hasViolations: boolean;
}

export function screenThaiAdCompliance(claims: string[]): ThaiAdComplianceScreenResult {
  const reviewCandidates: Array<{ claim: string; matchedPattern: string }> = [];
  for (const claim of claims) {
    const lower = claim.toLowerCase();
    const matched = VERTICAL_DRAMA_THAI_PROHIBITED_CLAIM_PATTERNS.find((p) =>
      lower.includes(p.toLowerCase()),
    );
    if (matched) reviewCandidates.push({ claim, matchedPattern: matched });
  }
  return {
    reviewCandidates,
    hasCandidates: reviewCandidates.length > 0,
    violations: reviewCandidates,
    hasViolations: reviewCandidates.length > 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Dialogue-generation compliance instruction block                          */
/* -------------------------------------------------------------------------- */

/**
 * Build conservative internal copywriting guidance for tie-in dialogue. It is
 * not a legal decision. Suggested category copy remains optional unless the
 * active policy registry independently requires it.
 */
export function buildThaiAdComplianceInstruction(
  category: VerticalDramaProductCategory | string | null | undefined,
): string {
  const requiredDisclosure = resolveRequiredDisclosureForCategory(category);
  const lines = [
    "Commercial copy safety guidance (internal heuristic, not a legal determination): keep product " +
      "statements factual, avoid unsupported or absolute outcome claims, and do not invent efficacy, " +
      "safety, testimonial, or measurement claims. A phrase match requires review against current " +
      "product evidence and the active policy registry; it is not itself a violation.",
  ];
  if (requiredDisclosure) {
    lines.push(
      `Suggested category-related note: "${requiredDisclosure}". Treat this as optional copy guidance; ` +
        "include it only when a reviewed, active policy or an authorized reviewer requires it for this content.",
    );
  }
  return lines.join(" ");
}
