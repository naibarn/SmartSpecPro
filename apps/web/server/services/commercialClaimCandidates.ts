/**
 * Conservative commercial-copy signals. These are review candidates only:
 * they do not establish a legal or platform violation and cannot authorize a
 * publish. The versioned Compliance Core policy registry remains authoritative.
 */
export type CommercialClaimCandidate = {
  reasonCode: string;
  confidence: number;
};

const CLAIM_TEXT_KEYS = new Set([
  "caption", "captions", "hashtags", "cta", "calltoaction", "title", "description",
  "script", "scripttext", "dialogue", "narration", "transcript", "subtitle", "subtitles",
  "overlaytext", "onscreentext", "storyboard", "text", "content",
]);

const CANDIDATE_PATTERNS: readonly { reasonCode: string; pattern: RegExp }[] = [
  { reasonCode: "CLAIM_REVIEW_THERAPEUTIC_OUTCOME", pattern: /รักษาโรค|บำบัดโรค|รักษาให้หาย|หายขาด|cure(?:s)?\s+(?:a\s+)?disease|treat(?:s)?\s+(?:an?\s+)?illness|prevent(?:s)?\s+disease/i },
  { reasonCode: "CLAIM_REVIEW_ABSOLUTE_RESULT", pattern: /ที่สุด|ที่หนึ่ง|ดีที่สุดในโลก|หายขาด\s*100%|100\s*%|the best in the world|best ever/i },
  { reasonCode: "CLAIM_REVIEW_GUARANTEE_OR_SAFETY", pattern: /ปลอดภัยแน่นอน|การันตี|รับประกันผล|guaranteed?\s+(?:results?|safe|to)|absolutely safe|no side effects/i },
  { reasonCode: "CLAIM_REVIEW_FINANCIAL_OR_MEASUREMENT", pattern: /double your money|lose\s+\d+\s*(?:kg|กิโล)|ลดน้ำหนัก\s*\d+|เห็นผล\s*ทันที|instant results/i },
];

const MAX_TEXT_CHARS = 50_000;
const MAX_VISITED_NODES = 300;

/** Extract bounded, whitelisted user-facing text fields without returning their contents. */
export function collectCommercialClaimText(input: {
  contentText?: string | null;
  metadata?: Record<string, unknown> | null;
}): string[] {
  const values: string[] = [];
  let visited = 0;
  let remaining = MAX_TEXT_CHARS;

  const add = (value: unknown) => {
    if (typeof value !== "string" || !value.trim() || remaining <= 0) return;
    const bounded = value.trim().slice(0, remaining);
    if (bounded) values.push(bounded);
    remaining -= bounded.length;
  };

  add(input.contentText);
  const visit = (value: unknown, parentIsClaimText: boolean, depth: number): void => {
    if (depth > 5 || visited >= MAX_VISITED_NODES || remaining <= 0 || value == null) return;
    visited += 1;
    if (typeof value === "string") {
      if (parentIsClaimText) add(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 100)) visit(item, parentIsClaimText, depth + 1);
      return;
    }
    if (typeof value !== "object") return;
    for (const [key, child] of Object.entries(value as Record<string, unknown>).slice(0, 100)) {
      visit(child, parentIsClaimText || CLAIM_TEXT_KEYS.has(key.replace(/[^a-z]/gi, "").toLowerCase()), depth + 1);
    }
  };

  visit(input.metadata ?? null, false, 0);
  return values;
}

/** Keyword/phrase matches are advisory candidate signals, never legal decisions. */
export function detectCommercialClaimCandidates(texts: readonly string[]): CommercialClaimCandidate[] {
  const candidates = new Map<string, CommercialClaimCandidate>();
  for (const text of texts) {
    for (const candidate of CANDIDATE_PATTERNS) {
      if (candidate.pattern.test(text)) {
        candidates.set(candidate.reasonCode, { reasonCode: candidate.reasonCode, confidence: 0.85 });
      }
    }
  }
  return [...candidates.values()];
}
