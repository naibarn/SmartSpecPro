export const MARKETPLACE_AUTO_REVIEW_FRIEND_PRODUCT_RECOMMENDATION_TONE =
  "friend_product_recommendation";

export const MARKETPLACE_AUTO_REVIEW_EMOTIONS = [
  { id: "warm_honest", label: "จริงใจเป็นกันเอง", group: "ธรรมชาติ", description: "พูดตรงและเป็นธรรมชาติ เหมือนบอกต่อสิ่งที่รู้จริง" },
  { id: "funny_light", label: "ตลกขำเบา ๆ", group: "พลังและความสนุก", description: "ใช้จังหวะสนุกพอดี โดยไม่ให้มุกกลบข้อมูลสินค้า" },
  { id: "irritated_problem", label: "หงุดหงิดกับปัญหา", group: "สร้างความรู้สึกร่วม", description: "เริ่มจากความไม่สะดวกที่เกี่ยวข้องกับสินค้า" },
  { id: "energetic_excited", label: "ตื่นเต้นพลังสูง", group: "พลังและความสนุก", description: "มีพลังและจังหวะชัด โดยไม่กล่าวเกินข้อมูล" },
  { id: "empathetic_soft", label: "อบอุ่นเห็นใจ", group: "สร้างความรู้สึกร่วม", description: "เข้าใจสถานการณ์ของผู้ชมและเล่าอย่างอ่อนโยน" },
  { id: "expert_confident", label: "ผู้เชี่ยวชาญมั่นใจ", group: "พิสูจน์และวิเคราะห์", description: "อธิบายชัดจากคุณสมบัติและหลักฐานที่มี" },
  { id: "straight_serious", label: "ตรงไปตรงมา จริงจัง", group: "สุขุมและพรีเมียม", description: "สื่อสารตรงประเด็น ไม่เติมอารมณ์เกินจำเป็น" },
  { id: "product_education", label: "รีวิวให้ความรู้เรื่องสินค้า", group: "ให้ความรู้และแก้ปัญหา", description: "อธิบายปัญหาที่เกี่ยวข้อง คุณสมบัติจริง และวิธีที่คุณสมบัตินั้นช่วยได้จากข้อมูลสินค้าที่มี" },
  { id: "product_sales_direct", label: "รีวิวสินค้าแบบนำเสนอขาย", group: "นำเสนอสินค้า", description: "พูดคุณสมบัติสินค้าและสาธิตการใช้งานโดยตรง พร้อมเหตุผลประกอบและคำชวนซื้อที่ไม่กล่าวเกินข้อมูล" },
  { id: "product_field_demo_review", label: "สาธิตหน้างาน / รีวิวทดสอบจริง", group: "พิสูจน์และวิเคราะห์", description: "เรียงฟุตเทจสินค้าและการสาธิตตามหลักฐานที่เห็น พร้อมบรรยายเฉพาะผลที่มีภาพหรือข้อมูลรองรับ" },
  { id: "curiosity", label: "สงสัยใคร่รู้", group: "ชวนสนใจ", description: "เปิดคำถามเกี่ยวกับสินค้าแล้วค่อยให้คำตอบ" },
  { id: "unexpected_discovery", label: "ประหลาดใจเกินคาด", group: "ชวนสนใจ", description: "เผยรายละเอียดน่าสนใจโดยไม่แสดงเกินจริง" },
  { id: "discovery", label: "ค้นพบของดี", group: "ชวนสนใจ", description: "ชวนสังเกตจุดเด่นที่อาจถูกมองข้าม" },
  { id: "skeptical", label: "ไม่เชื่อจนต้องพิสูจน์", group: "พิสูจน์และวิเคราะห์", description: "ตั้งคำถามเป็นกลางและอ้างอิงข้อมูลหรือภาพสาธิตที่มี" },
  { id: "insider_recommendation", label: "กระซิบบอกเพื่อน", group: "ธรรมชาติ", description: "แนะนำอย่างเป็นกันเองเหมือนคุยกับเพื่อน" },
  { id: MARKETPLACE_AUTO_REVIEW_FRIEND_PRODUCT_RECOMMENDATION_TONE, label: "เพื่อนบอกเพื่อน · เล่าจุดเด่นสินค้า", group: "ธรรมชาติ", description: "เล่าแบบเพื่อนคุยกัน เลือกข้อดีที่ข้อมูลสินค้ารองรับ และบอกว่าได้ลองใช้จริงเฉพาะเมื่อมีข้อมูลยืนยัน" },
  { id: "fascinated", label: "หลงใหลในรายละเอียด", group: "ชวนสนใจ", description: "ใส่ใจวัสดุ การออกแบบ หรือการใช้งานที่มีข้อมูลรองรับ" },
  { id: "playful", label: "ขี้เล่น มีเสน่ห์", group: "พลังและความสนุก", description: "สนุกแบบมีจังหวะ ไม่ใช้มุกที่กลบสาระ" },
  { id: "thought_provoking", label: "ชวนคิด ชวนถกเถียง", group: "ชวนสนใจ", description: "เปิดประเด็นให้คิดโดยไม่สร้างข้อกล่าวหาหรือดราม่าปลอม" },
  { id: "relatable", label: "รู้สึกร่วม ตรงกับชีวิต", group: "สร้างความรู้สึกร่วม", description: "สะท้อนสถานการณ์ประจำวันที่สัมพันธ์กับสินค้า" },
  { id: "relief", label: "โล่งใจเมื่อเจอทางออก", group: "สร้างความรู้สึกร่วม", description: "เชื่อมปัญหาไปสู่ทางเลือกที่มีข้อมูลรองรับ" },
  { id: "sophisticated", label: "สุขุม ดูแพง", group: "สุขุมและพรีเมียม", description: "ใช้จังหวะเรียบและเน้นรายละเอียดที่ปรากฏจริง" },
  { id: "delight", label: "น่ารัก ชวนเอ็นดู", group: "พลังและความสนุก", description: "สื่อความประทับใจอย่างพอดี" },
  { id: "intriguing", label: "น่าค้นหา มีปริศนา", group: "ชวนสนใจ", description: "เผยข้อมูลเป็นลำดับโดยไม่ใช้ clickbait ที่ไม่เกี่ยวข้อง" },
  { id: "challenge", label: "ท้าทายให้พิสูจน์", group: "พิสูจน์และวิเคราะห์", description: "ชวนดูการสาธิตหรือเทียบคุณสมบัติที่ตรวจสอบได้" },
  { id: "admiration", label: "ชื่นชมอย่างมีรสนิยม", group: "สุขุมและพรีเมียม", description: "ชื่นชมเฉพาะรายละเอียดที่ปรากฏจริง" },
] as const;

export type MarketplaceAutoReviewEmotionId =
  (typeof MARKETPLACE_AUTO_REVIEW_EMOTIONS)[number]["id"];
export type MarketplaceAutoReviewDeliveryStyle =
  | "natural"
  | "friend"
  | "storyteller"
  | "professional_host"
  | "creator_energy"
  | "premium_calm";
export type MarketplaceAutoReviewEmotionalArc =
  | "single"
  | "scene_based"
  | "build"
  | "open_strong_then_soften";
export const MARKETPLACE_AUTO_REVIEW_CONTENT_MODES = [
  "product_review",
  "product_inspired",
  "tips_knowledge_commerce",
  "visual_entertainment",
  "documentary_visual_explainer",
  "product_showcase",
] as const;
export type MarketplaceAutoReviewContentMode =
  (typeof MARKETPLACE_AUTO_REVIEW_CONTENT_MODES)[number];
export const MARKETPLACE_AUTO_REVIEW_PRODUCT_CONTENT_MODES = [
  "product_review",
  "product_inspired",
  "tips_knowledge_commerce",
  "product_showcase",
] as const satisfies readonly MarketplaceAutoReviewContentMode[];

export const MARKETPLACE_AUTO_REVIEW_VISUAL_ENTERTAINMENT_EMOTION_GROUPS: ReadonlyArray<{
  title: string;
  options: ReadonlyArray<{
    id: MarketplaceAutoReviewEmotionId;
    label: string;
    description: string;
  }>;
}> = [
  {
    title: "ตลกและความขี้เล่น",
    options: [
      { id: "funny_light", label: "ตลกขำขัน", description: "ใช้จังหวะมุกกับสถานการณ์และความต่างของตัวละคร" },
      { id: "playful", label: "ขี้เล่น มีจังหวะ", description: "ให้ตัวละครและเหตุการณ์มีพลังสนุกอย่างเป็นธรรมชาติ" },
    ],
  },
  {
    title: "ปริศนาและความพลิกผัน",
    options: [
      { id: "curiosity", label: "ชวนสงสัย", description: "เปิดคำถามจากเหตุการณ์ แล้วค่อยเผยคำตอบตามเรื่อง" },
      { id: "intriguing", label: "ลึกลับ ชวนติดตาม", description: "ค่อย ๆ เผยข้อมูลและเบาะแสในเรื่อง" },
      { id: "unexpected_discovery", label: "พลิกความคาดหมาย", description: "สร้างจังหวะพบสิ่งที่ตัวละครหรือผู้ชมคาดไม่ถึง" },
    ],
  },
  {
    title: "ผจญภัยและความตึงเครียด",
    options: [
      { id: "energetic_excited", label: "ตื่นเต้นแบบผจญภัย", description: "เพิ่มพลังให้การเคลื่อนไหวและเหตุการณ์สำคัญ" },
      { id: "straight_serious", label: "จริงจังและลุ้นระทึก", description: "เน้นแรงกดดันและผลของการตัดสินใจในเรื่อง" },
    ],
  },
  {
    title: "อบอุ่นและความผูกพัน",
    options: [
      { id: "warm_honest", label: "อบอุ่นเป็นธรรมชาติ", description: "ให้บทสนทนาและความสัมพันธ์ดูจริงใจ" },
      { id: "empathetic_soft", label: "อ่อนโยนและเห็นอกเห็นใจ", description: "เข้าใจความรู้สึกและสถานการณ์ของตัวละคร" },
      { id: "relatable", label: "ใกล้ตัวและเชื่อมโยงได้", description: "เชื่อมเหตุการณ์กับชีวิตประจำวันโดยไม่บังคับ" },
      { id: "relief", label: "คลี่คลายชวนโล่งใจ", description: "พาอารมณ์จากความติดขัดไปสู่จังหวะคลี่คลาย" },
      { id: "delight", label: "มหัศจรรย์และชวนประทับใจ", description: "สร้างความรู้สึกอบอุ่นหรือประทับใจจากเหตุการณ์" },
    ],
  },
  {
    title: "ชวนคิด",
    options: [
      { id: "thought_provoking", label: "ชวนคิด", description: "เปิดมุมมองหรือคำถามจากเรื่องโดยไม่ฝืนสร้างดราม่า" },
    ],
  },
];

export function getMarketplaceAutoReviewEmotionLabelForMode(
  emotionId: string,
  contentMode: MarketplaceAutoReviewContentMode,
): string | undefined {
  if (contentMode === "visual_entertainment") {
    return MARKETPLACE_AUTO_REVIEW_VISUAL_ENTERTAINMENT_EMOTION_GROUPS
      .flatMap(group => group.options)
      .find(option => option.id === emotionId)?.label;
  }
  return MARKETPLACE_AUTO_REVIEW_EMOTIONS.find(item => item.id === emotionId)?.label;
}

export function isMarketplaceAutoReviewEmotionAllowedForMode(
  emotionId: string,
  contentMode: MarketplaceAutoReviewContentMode,
): boolean {
  if (contentMode !== "visual_entertainment") {
    return EMOTION_IDS.has(emotionId);
  }
  return MARKETPLACE_AUTO_REVIEW_VISUAL_ENTERTAINMENT_EMOTION_GROUPS
    .some(group => group.options.some(option => option.id === emotionId));
}

export const MARKETPLACE_AUTO_REVIEW_TIPS_SUBTONES = [
  "auto",
  "life_hacks",
  "tutorial",
  "knowledge",
  "problem_solving",
  "mistakes",
  "professional",
  "smart_living",
  "time_saving",
  "money_saving",
  "creative",
  "diy",
  "maintenance",
  "before_after",
  "experiment",
  "secret",
  "curiosity_product_story",
] as const;

export type MarketplaceAutoReviewTipsSubtone =
  (typeof MARKETPLACE_AUTO_REVIEW_TIPS_SUBTONES)[number];
export type MarketplaceAutoReviewTipsCtaStrategy =
  | "no_sales_cta"
  | "soft_product_recommendation"
  | "follow_for_more_tips"
  | "auto";
export type MarketplaceAutoReviewTipsKnowledgeConfig = {
  subTone: MarketplaceAutoReviewTipsSubtone;
  topicCount: 1 | 3 | 5 | 10;
  ctaStrategy: MarketplaceAutoReviewTipsCtaStrategy;
};

export const DEFAULT_MARKETPLACE_AUTO_REVIEW_TIPS_KNOWLEDGE_CONFIG: MarketplaceAutoReviewTipsKnowledgeConfig = {
  subTone: "auto",
  topicCount: 3,
  ctaStrategy: "no_sales_cta",
};

export const MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE = "product_sales_direct";
export const MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_STRUCTURE =
  "product_sales_direct_feature_demo_proof_fit_cta";
export const MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE =
  "product_education";
export const MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_STRUCTURE =
  "product_problem_feature_solution_proof_fit";
export const MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE =
  "product_field_demo_review";
export const MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_STRUCTURE =
  "product_field_demo_proof_fit_cta";

export function resolveMarketplaceAutoReviewStorytellingStructure(input: {
  contentMode?: unknown;
  reviewTone?: string | null;
  storytellingStructure?: string | null;
}): string | null {
  const existing = input.storytellingStructure?.trim();
  if (existing) return existing;
  if (input.contentMode !== "product_review") return null;
  if (input.reviewTone === MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE) {
    return MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_STRUCTURE;
  }
  if (input.reviewTone === MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE) {
    return MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_STRUCTURE;
  }
  return input.reviewTone === MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE
    ? MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_STRUCTURE
    : null;
}

export type MarketplaceAutoReviewEmotionalDirectionConfig = {
  primaryEmotion?: MarketplaceAutoReviewEmotionId | "auto";
  secondaryEmotion?: MarketplaceAutoReviewEmotionId | "auto" | null;
  intensity?: number | "auto";
  deliveryStyle?: MarketplaceAutoReviewDeliveryStyle;
  emotionalArc?: MarketplaceAutoReviewEmotionalArc | "auto";
};

export type MarketplaceAutoReviewSceneDirection = {
  shotId: number;
  role: "hook" | "problem" | "insight" | "demo" | "result" | "cta" | "story";
  emotion: MarketplaceAutoReviewEmotionId;
  intensity?: number;
  deliveryStyle?: MarketplaceAutoReviewDeliveryStyle;
  hint: string;
};

const EMOTION_IDS = new Set<string>(MARKETPLACE_AUTO_REVIEW_EMOTIONS.map(item => item.id));
const DELIVERY_IDS = new Set<MarketplaceAutoReviewDeliveryStyle>([
  "natural", "friend", "storyteller", "professional_host", "creator_energy", "premium_calm",
]);
const ARC_IDS = new Set<MarketplaceAutoReviewEmotionalArc>([
  "single", "scene_based", "build", "open_strong_then_soften",
]);

export function normalizeMarketplaceAutoReviewContentMode(
  value: unknown,
): MarketplaceAutoReviewContentMode | undefined {
  return typeof value === "string" &&
    MARKETPLACE_AUTO_REVIEW_CONTENT_MODES.includes(
      value as MarketplaceAutoReviewContentMode
    )
    ? (value as MarketplaceAutoReviewContentMode)
    : undefined;
}

/** Reads optional Tips & Knowledge creative settings without rejecting a run. */
export function normalizeMarketplaceAutoReviewTipsKnowledgeConfig(
  value: unknown,
): MarketplaceAutoReviewTipsKnowledgeConfig {
  const source = asRecord(value);
  const defaults = DEFAULT_MARKETPLACE_AUTO_REVIEW_TIPS_KNOWLEDGE_CONFIG;
  const ctaStrategy = source.ctaStrategy;
  return {
    subTone: MARKETPLACE_AUTO_REVIEW_TIPS_SUBTONES.includes(
      source.subTone as MarketplaceAutoReviewTipsSubtone,
    )
      ? (source.subTone as MarketplaceAutoReviewTipsSubtone)
      : defaults.subTone,
    // Kept in the config for saved-run compatibility; Auto Review always drafts three ideas.
    topicCount: defaults.topicCount,
    ctaStrategy:
      ctaStrategy === "no_sales_cta" ||
      ctaStrategy === "soft_product_recommendation" ||
      ctaStrategy === "follow_for_more_tips" ||
      ctaStrategy === "auto"
        ? ctaStrategy
        : defaults.ctaStrategy,
  };
}

/**
 * Content mode is a first-class creative choice. The nested lookup is kept
 * only to read runs created before the field was separated from emotion.
 */
export function resolveMarketplaceAutoReviewContentMode(input: {
  contentMode?: unknown;
  legacyEmotionalDirection?: unknown;
}): MarketplaceAutoReviewContentMode {
  return (
    normalizeMarketplaceAutoReviewContentMode(input.contentMode) ??
    normalizeMarketplaceAutoReviewContentMode(
      asRecord(input.legacyEmotionalDirection).contentMode,
    ) ??
    "product_review"
  );
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function validEmotion(value: unknown): value is MarketplaceAutoReviewEmotionId {
  return typeof value === "string" && EMOTION_IDS.has(value);
}

/** Parses optional creative metadata without rejecting otherwise valid requests. */
export function normalizeEmotionalDirectionConfig(
  value: unknown,
): MarketplaceAutoReviewEmotionalDirectionConfig | undefined {
  try {
    const source = asRecord(value);
    const result: MarketplaceAutoReviewEmotionalDirectionConfig = {};
    if (source.primaryEmotion === "auto" || validEmotion(source.primaryEmotion)) {
      result.primaryEmotion = source.primaryEmotion;
    }
    if (source.secondaryEmotion === null) result.secondaryEmotion = null;
    else if (source.secondaryEmotion === "auto" || validEmotion(source.secondaryEmotion)) {
      result.secondaryEmotion = source.secondaryEmotion;
    }
    if (source.intensity === "auto") result.intensity = "auto";
    else if (typeof source.intensity === "number" && Number.isFinite(source.intensity)) {
      result.intensity = Math.max(0, Math.min(100, Math.round(source.intensity)));
    }
    if (typeof source.deliveryStyle === "string" && DELIVERY_IDS.has(source.deliveryStyle as MarketplaceAutoReviewDeliveryStyle)) {
      result.deliveryStyle = source.deliveryStyle as MarketplaceAutoReviewDeliveryStyle;
    }
    if (source.emotionalArc === "auto" || (typeof source.emotionalArc === "string" && ARC_IDS.has(source.emotionalArc as MarketplaceAutoReviewEmotionalArc))) {
      result.emotionalArc = source.emotionalArc as MarketplaceAutoReviewEmotionalArc | "auto";
    }
    if (validEmotion(result.primaryEmotion) && result.primaryEmotion === result.secondaryEmotion) {
      delete result.secondaryEmotion;
    }
    return Object.keys(result).length ? result : undefined;
  } catch {
    return undefined;
  }
}

function guessAutoEmotion(input: {
  contentMode?: MarketplaceAutoReviewContentMode;
  productName?: string;
  description?: string;
  reviewTone?: string | null;
  variantSeed?: string;
}): MarketplaceAutoReviewEmotionId {
  const source = `${input.productName ?? ""} ${input.description ?? ""}`.toLocaleLowerCase();
  const choose = (ids: MarketplaceAutoReviewEmotionId[]) => {
    const hash = Array.from(input.variantSeed ?? "").reduce(
      (value, character) => ((value * 33) ^ character.charCodeAt(0)) >>> 0,
      5381,
    );
    return ids[hash % ids.length]!;
  };
  if (input.contentMode === "visual_entertainment") {
    return choose([
      "curiosity",
      "unexpected_discovery",
      "playful",
      "intriguing",
      "funny_light",
      "energetic_excited",
    ]);
  }
  if (/น้ำหอม|perfume|fragrance/.test(source)) return choose(["sophisticated", "intriguing", "fascinated"]);
  if (/เครื่องประดับ|jewelry|นาฬิกา|watch/.test(source)) return choose(["sophisticated", "fascinated", "admiration"]);
  if (/เครื่องสำอาง|cosmetic|makeup|เมคอัพ/.test(source)) return choose(["discovery", "insider_recommendation", "delight"]);
  if (/สกินแคร์|skin.?care|เซรั่ม|serum/.test(source)) return choose(["curiosity", "skeptical", "insider_recommendation"]);
  if (/เครื่องใช้ไฟฟ้า|appliance|gadget|อุปกรณ์|แกดเจ็ต/.test(source)) return choose(["skeptical", "unexpected_discovery", "fascinated"]);
  if (/ของใช้ในบ้าน|home|ทำความสะอาด|cleaning|ปัญหา|pain.?point/.test(source)) return choose(["relatable", "relief", "insider_recommendation"]);
  if (/พรีเมียม|premium|หรู|luxury/.test(source)) return choose(["sophisticated", "admiration", "fascinated"]);
  if (input.reviewTone === "funny_light") return "playful";
  if (input.reviewTone === "empathetic_soft" || input.reviewTone === "irritated_problem") return "relatable";
  if (input.reviewTone === "expert_confident" || input.reviewTone === "straight_serious") return "skeptical";
  if (input.reviewTone === "warm_honest") return "insider_recommendation";
  if (input.reviewTone === "energetic_excited") return "delight";
  return "curiosity";
}

export function resolveEmotionalDirectionBestEffort(input: {
  config?: unknown;
  contentMode?: unknown;
  reviewTone?: string | null;
  storytellingStructure?: string | null;
  productName?: string;
  description?: string;
  variantSeed?: string;
}): MarketplaceAutoReviewEmotionalDirectionConfig | undefined {
  try {
    const config = normalizeEmotionalDirectionConfig(input.config);
    if (!config) return undefined;
    const contentMode = resolveMarketplaceAutoReviewContentMode({
      contentMode: input.contentMode,
      legacyEmotionalDirection: input.config,
    });
    const allowedPrimaryEmotion =
      config.primaryEmotion &&
      config.primaryEmotion !== "auto" &&
      isMarketplaceAutoReviewEmotionAllowedForMode(
        config.primaryEmotion,
        contentMode,
      )
        ? config.primaryEmotion
        : undefined;
    const primaryEmotion = config.primaryEmotion && config.primaryEmotion !== "auto"
      ? allowedPrimaryEmotion ?? guessAutoEmotion({ ...input, contentMode })
      : guessAutoEmotion({ ...input, contentMode });
    const resolved = {
      ...config,
      primaryEmotion,
    };
    if (
      contentMode === "visual_entertainment" &&
      config.secondaryEmotion &&
      config.secondaryEmotion !== "auto" &&
      !isMarketplaceAutoReviewEmotionAllowedForMode(
        config.secondaryEmotion,
        contentMode,
      )
    ) {
      delete resolved.secondaryEmotion;
    }
    return resolved;
  } catch {
    return undefined;
  }
}

function sceneRole(index: number, count: number, text: string): MarketplaceAutoReviewSceneDirection["role"] {
  const value = text.toLocaleLowerCase();
  if (/cta|เชิญ|ลองดู|พิจารณา|เหมาะกับ/u.test(value) || (count > 1 && index === count - 1)) return "cta";
  if (/problem|ปัญหา|หงุดหงิด|ไม่สะดวก/u.test(value)) return "problem";
  if (/proof|demo|ทดสอบ|สาธิต|ดูให้เห็น/u.test(value)) return "demo";
  if (/result|ผลลัพธ์|เหมาะ|ใช้งานจริง/u.test(value)) return "result";
  if (/insight|ค้นพบ|รายละเอียด|จุดเด่น/u.test(value)) return "insight";
  if (index === 0) return "hook";
  return "story";
}

const ROLE_EMOTIONS: Record<MarketplaceAutoReviewSceneDirection["role"], MarketplaceAutoReviewEmotionId> = {
  hook: "curiosity", problem: "relatable", insight: "discovery", demo: "skeptical",
  result: "relief", cta: "warm_honest", story: "insider_recommendation",
};

export function assignSceneEmotionalDirectionsBestEffort(input: {
  shots: Array<{ shotId: number; title?: string; storySummary?: string; visualSummary?: string }>;
  config?: unknown;
  contentMode?: MarketplaceAutoReviewContentMode;
  reviewTone?: string | null;
  storytellingStructure?: string | null;
  productName?: string;
  description?: string;
  variantSeed?: string;
}): MarketplaceAutoReviewSceneDirection[] {
  try {
    const resolved = resolveEmotionalDirectionBestEffort(input);
    if (!resolved || !input.shots.length) return [];
    const secondary = resolved.secondaryEmotion && resolved.secondaryEmotion !== "auto"
      ? resolved.secondaryEmotion
      : undefined;
    const arc = resolved.emotionalArc === "single" ? "single" : resolved.emotionalArc ?? "scene_based";
    return input.shots.flatMap((shot, index) => {
      if (!Number.isSafeInteger(shot.shotId) || shot.shotId < 1) return [];
      const isVisualEntertainment = input.contentMode === "visual_entertainment";
      const role = isVisualEntertainment
        ? index === 0
          ? "hook"
          : "story"
        : sceneRole(index, input.shots.length, `${shot.title ?? ""} ${shot.storySummary ?? ""}`);
      let emotion = resolved.primaryEmotion as MarketplaceAutoReviewEmotionId;
      if (arc !== "single" && role !== "hook" && role !== "story" && role !== "cta") {
        emotion = ROLE_EMOTIONS[role];
      }
      if (
        secondary &&
        (role === "cta" ||
          (isVisualEntertainment && index === input.shots.length - 1))
      ) emotion = secondary;
      const emotionLabel =
        getMarketplaceAutoReviewEmotionLabelForMode(
          emotion,
          isVisualEntertainment ? "visual_entertainment" : "product_review",
        ) ?? emotion;
      const progress = input.shots.length <= 1 ? 0 : index / (input.shots.length - 1);
      const arcIntensity = arc === "build"
        ? Math.round(45 + progress * 30)
        : arc === "open_strong_then_soften"
          ? Math.round(78 - progress * 33)
          : undefined;
      const intensity = typeof resolved.intensity === "number"
        ? resolved.intensity
        : arcIntensity;
      const hint = `อารมณ์${emotionLabel}: ${isVisualEntertainment ? "ถ่ายทอดอารมณ์ของตัวละครและเหตุการณ์ โดยไม่บังคับให้พูดถึงหรือสาธิตสินค้า" : role === "demo" ? "แสดงการสาธิตตามข้อมูลที่มีและใช้ท่าทางพอดี" : role === "cta" ? "ชวนพิจารณาอย่างจริงใจ ไม่กดดัน" : "ถ่ายทอดอย่างเป็นธรรมชาติและยึดรายละเอียดสินค้าที่มี"}${typeof intensity === "number" ? `; พลังการแสดงประมาณ ${intensity}/100` : ""}${resolved.deliveryStyle ? `; วิธีเล่า ${resolved.deliveryStyle}` : ""}`;
      return [{ shotId: shot.shotId, role, emotion, ...(typeof intensity === "number" ? { intensity } : {}), ...(resolved.deliveryStyle ? { deliveryStyle: resolved.deliveryStyle } : {}), hint: `${hint}; สีหน้าและสายตาสอดคล้องกับอารมณ์ ใช้ท่าทางเล็กน้อยตามการกระทำที่วางไว้` }];
    });
  } catch {
    return [];
  }
}

/** Wraps enrichment composition so a failure preserves the exact base prompt. */
export function appendEmotionalDirectionBestEffort(
  basePrompt: string,
  buildHint: () => string | null | undefined,
  maxChars = Number.POSITIVE_INFINITY,
): string {
  try {
    const hint = buildHint()?.trim();
    if (!hint || basePrompt.length + hint.length + 2 > maxChars) return basePrompt;
    return `${basePrompt}\n\n${hint}`;
  } catch {
    return basePrompt;
  }
}

export function buildEmotionalDirectionStoryHintBestEffort(input: {
  config?: unknown;
  contentMode?: unknown;
  reviewTone?: string | null;
  storytellingStructure?: string | null;
  productName?: string;
  description?: string;
  variantSeed?: string;
}): string | undefined {
  try {
    const direction = resolveEmotionalDirectionBestEffort(input);
    const contentMode = resolveMarketplaceAutoReviewContentMode({
      contentMode: input.contentMode,
      legacyEmotionalDirection: input.config,
    });
    if (
      !direction &&
      contentMode !== "product_inspired" &&
      contentMode !== "visual_entertainment"
    ) return undefined;
    const primaryLabel = direction
      ? getMarketplaceAutoReviewEmotionLabelForMode(direction.primaryEmotion ?? "", contentMode)
      : undefined;
    const secondaryLabel = direction?.secondaryEmotion
      ? getMarketplaceAutoReviewEmotionLabelForMode(direction.secondaryEmotion, contentMode)
      : undefined;
    if (
      direction?.primaryEmotion ===
      MARKETPLACE_AUTO_REVIEW_FRIEND_PRODUCT_RECOMMENDATION_TONE
    ) {
      return "Friend-to-friend product review: talk naturally, open with a relatable need, explain 2–3 distinct product advantages grounded in supplied facts, and show supported use. Claim ‘I tried it’ only when supplied context confirms firsthand use; otherwise never invent a testimonial or result. Preserve the selected story structure.";
    }
    const parts = [
      ...(contentMode === "product_inspired"
        ? ["product-inspired content: use the product/category as a creative seed for an engaging standalone story or useful topic; no sales pitch; product appearance and mention are optional per scene"]
        : []),
      ...(contentMode === "visual_entertainment"
        ? ["visual entertainment: character- and event-led story; product presence is optional and is never the reason for the story"]
        : []),
      ...(direction ? [`optional emotional direction: primary=${primaryLabel ?? "natural"}`] : []),
      ...(secondaryLabel ? [`secondary=${secondaryLabel}`] : []),
      ...(direction?.deliveryStyle ? [`delivery=${direction.deliveryStyle}`] : []),
      ...(typeof direction?.intensity === "number" ? [`intensity=${direction.intensity}/100`] : []),
      ...(input.storytellingStructure ? [`fit the existing story structure (${input.storytellingStructure})`] : []),
    ];
    const groundingDirection =
      contentMode === "product_inspired" || contentMode === "visual_entertainment"
        ? "Keep the story or content topic central; ground any product facts only if the product is mentioned, and preserve the existing output contract."
        : "Keep dialogue natural, grounded in supplied product facts, and preserve the existing output contract.";
    return `${parts.join("; ")}. Treat as a creative suggestion only; ${groundingDirection}`.slice(0, 420);
  } catch {
    return undefined;
  }
}

export function composeSceneEmotionHintBestEffort(direction: unknown): string | undefined {
  try {
    const candidate = asRecord(direction);
    return typeof candidate.hint === "string" && candidate.hint.trim()
      ? candidate.hint.trim().slice(0, 220)
      : undefined;
  } catch {
    return undefined;
  }
}
