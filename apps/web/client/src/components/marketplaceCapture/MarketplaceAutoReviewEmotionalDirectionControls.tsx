import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Selector } from "@astryxdesign/core/Selector";
import { Slider } from "@astryxdesign/core/Slider";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  MARKETPLACE_AUTO_REVIEW_EMOTIONS,
  MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE,
  MARKETPLACE_AUTO_REVIEW_FRIEND_PRODUCT_RECOMMENDATION_TONE,
  MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE,
  MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE,
  MARKETPLACE_AUTO_REVIEW_VISUAL_ENTERTAINMENT_EMOTION_GROUPS,
  getMarketplaceAutoReviewEmotionLabelForMode,
  type MarketplaceAutoReviewContentMode,
  type MarketplaceAutoReviewEmotionalDirectionConfig,
  type MarketplaceAutoReviewTipsKnowledgeConfig,
  type MarketplaceAutoReviewTipsSubtone,
} from "@shared/marketplaceAutoReview/emotionalDirection";

const LEGACY_EMOTIONS = new Set([
  "warm_honest",
  "funny_light",
  "irritated_problem",
  "energetic_excited",
  "empathetic_soft",
  "expert_confident",
  "straight_serious",
  MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE,
  MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE,
  MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE,
]);

const emotionOptions = [
  { type: "section" as const, title: "อัตโนมัติ", options: [{ value: "auto", label: "Auto", description: "เลือกแนวทางจากสินค้าและโครงเรื่องที่มี" }] },
  ...Array.from(new Set(MARKETPLACE_AUTO_REVIEW_EMOTIONS.map(item => item.group))).map(group => ({
    type: "section" as const,
    title: group,
    options: MARKETPLACE_AUTO_REVIEW_EMOTIONS.filter(item => item.group === group).map(item => ({
      value: item.id,
      label: item.label,
      description: item.description,
    })),
  })),
];

const contentModeOptions = [
  {
    value: "product_review",
    th: "โหมดรีวิวสินค้า (Product Review)",
    en: "Product Review",
  },
  {
    value: "product_inspired",
    th: "โหมด Content จากสินค้า (Product-Inspired)",
    en: "Product-Inspired Content",
  },
  {
    value: "tips_knowledge_commerce",
    th: "เคล็ดลับและเรื่องน่ารู้พร้อมแนะนำสินค้า (Tips & Knowledge Commerce)",
    en: "Tips & Knowledge Commerce",
  },
  {
    value: "visual_entertainment",
    th: "บันเทิงด้วยภาพและหนังสั้น",
    en: "Visual Entertainment & Cinematic Shorts",
  },
  {
    value: "documentary_visual_explainer",
    th: "สารคดีและภาพอธิบายความรู้",
    en: "Documentary & Visual Explainer",
  },
  {
    value: "product_showcase",
    th: "โชว์สินค้า งานสถาปัตย์ และการประกอบ (Product Showcase)",
    en: "Product Showcase",
  },
];

const tipsSubtoneOptions = [
  { value: "auto", label: "Auto · ให้ระบบเลือกตามสินค้า" },
  { value: "life_hacks", label: "เคล็ดลับในชีวิตประจำวัน" },
  { value: "tutorial", label: "สอนวิธีทำ / วิธีใช้" },
  { value: "knowledge", label: "ความรู้และเรื่องน่ารู้" },
  { value: "problem_solving", label: "วิธีแก้ปัญหา" },
  { value: "mistakes", label: "ข้อผิดพลาดที่พบบ่อย" },
  { value: "professional", label: "มุมมองมืออาชีพ" },
  { value: "smart_living", label: "การใช้ชีวิตอย่างชาญฉลาด" },
  { value: "time_saving", label: "วิธีประหยัดเวลา" },
  { value: "money_saving", label: "วิธีประหยัดเงิน" },
  { value: "creative", label: "ไอเดียสร้างสรรค์" },
  { value: "diy", label: "ลงมือทำเอง (DIY)" },
  { value: "maintenance", label: "การดูแลและบำรุงรักษา" },
  { value: "before_after", label: "เปรียบเทียบก่อนและหลัง" },
  { value: "experiment", label: "ทดลองหรือสาธิต" },
  { value: "secret", label: "เคล็ดลับที่คนมักไม่รู้" },
  { value: "curiosity_product_story", label: "เรื่องแปลกชวนรู้ → สินค้าที่เกี่ยวข้อง" },
];

const tipsCtaOptions = [
  { value: "no_sales_cta", label: "ไม่พูด CTA ขายสินค้า (ค่าเริ่มต้น)" },
  { value: "soft_product_recommendation", label: "แนะนำสินค้าอย่างนุ่มนวล" },
  { value: "follow_for_more_tips", label: "ชวนติดตามเคล็ดลับเพิ่มเติม" },
  { value: "auto", label: "ให้ AI เลือกให้เหมาะกับเรื่อง" },
];

const deliveryOptions = [
  { value: "auto", label: "Auto" },
  { value: "natural", label: "เป็นธรรมชาติ" },
  { value: "friend", label: "เหมือนเพื่อนคุยกัน" },
  { value: "storyteller", label: "นักเล่าเรื่อง" },
  { value: "professional_host", label: "พิธีกรมืออาชีพ" },
  { value: "creator_energy", label: "มีพลังแบบครีเอเตอร์" },
  { value: "premium_calm", label: "สุขุมแบบพรีเมียม" },
];

const arcOptions = [
  { value: "auto", label: "Auto" },
  { value: "single", label: "อารมณ์เดียวตลอดคลิป" },
  { value: "scene_based", label: "เปลี่ยนอารมณ์ตามฉาก" },
  { value: "build", label: "ค่อย ๆ เพิ่มความเข้มข้น" },
  { value: "open_strong_then_soften", label: "เปิดแรงแล้วค่อยผ่อนลง" },
];

const VISUAL_ENTERTAINMENT_EMOTION_COPY_EN: Record<
  string,
  { group: string; label: string; description: string }
> = {
  funny_light: {
    group: "Humor and playfulness",
    label: "Lighthearted comedy",
    description: "Use comic timing with the situation and character contrast.",
  },
  playful: {
    group: "Humor and playfulness",
    label: "Playful and rhythmic",
    description: "Give the characters and events a natural, lively energy.",
  },
  curiosity: {
    group: "Mystery and reversals",
    label: "Curiosity",
    description: "Raise a question through an event, then reveal the answer as the story unfolds.",
  },
  intriguing: {
    group: "Mystery and reversals",
    label: "Mysterious and compelling",
    description: "Reveal story information and clues gradually.",
  },
  unexpected_discovery: {
    group: "Mystery and reversals",
    label: "Unexpected discovery",
    description: "Create a discovery that surprises the character or audience.",
  },
  energetic_excited: {
    group: "Adventure and suspense",
    label: "Adventurous excitement",
    description: "Bring energy to movement and important story events.",
  },
  straight_serious: {
    group: "Adventure and suspense",
    label: "Serious and suspenseful",
    description: "Emphasize tension and the consequences of a character's choices.",
  },
  warm_honest: {
    group: "Warmth and connection",
    label: "Naturally warm",
    description: "Make dialogue and relationships feel sincere.",
  },
  empathetic_soft: {
    group: "Warmth and connection",
    label: "Gentle and empathetic",
    description: "Understand the characters' feelings and circumstances.",
  },
  relatable: {
    group: "Warmth and connection",
    label: "Relatable",
    description: "Connect events to everyday life without forcing the connection.",
  },
  relief: {
    group: "Warmth and connection",
    label: "A comforting resolution",
    description: "Move from a complication toward a satisfying release.",
  },
  delight: {
    group: "Warmth and connection",
    label: "Wonder and delight",
    description: "Create a warm or memorable feeling through the events.",
  },
  thought_provoking: {
    group: "Reflection",
    label: "Thought-provoking",
    description: "Offer a perspective or question without forcing drama.",
  },
};

function visualEntertainmentEmotionOptionsFor(locale: "th" | "en") {
  const isThai = locale === "th";
  return [
    {
      type: "section" as const,
      title: isThai ? "อัตโนมัติ" : "Automatic",
      options: [
        {
          value: "auto",
          label: isThai ? "ให้ AI เลือก" : "Let AI choose",
          description: isThai
            ? "ให้ AI เลือกอารมณ์ตามตัวละคร เหตุการณ์ และจังหวะเรื่อง"
            : "Let AI choose an emotion that fits the characters, events, and pacing.",
        },
      ],
    },
    ...MARKETPLACE_AUTO_REVIEW_VISUAL_ENTERTAINMENT_EMOTION_GROUPS.map(group => ({
      type: "section" as const,
      title: isThai
        ? group.title
        : VISUAL_ENTERTAINMENT_EMOTION_COPY_EN[group.options[0]?.id ?? ""]?.group ?? group.title,
      options: group.options.map(option => ({
        value: option.id,
        label: isThai
          ? option.label
          : VISUAL_ENTERTAINMENT_EMOTION_COPY_EN[option.id]?.label ?? option.label,
        description: isThai
          ? option.description
          : VISUAL_ENTERTAINMENT_EMOTION_COPY_EN[option.id]?.description ?? option.description,
      })),
    })),
  ];
}

function visualEntertainmentDeliveryOptionsFor(locale: "th" | "en") {
  const labels = locale === "th"
    ? ["ให้ AI เลือกตามตัวละครและฉาก", "บทสนทนาธรรมชาติ", "ตัวละครคุยกันเป็นกันเอง", "ผู้บรรยายเล่าเรื่อง", "ผู้บรรยายชัดเจน", "จังหวะสดใสและมีพลัง", "ผู้บรรยายสุขุมแบบภาพยนตร์"]
    : ["Let AI choose for the characters and scene", "Natural dialogue", "Characters speak casually", "Narrator-led storytelling", "Clear narration", "Upbeat and energetic", "Calm cinematic narration"];
  return ["auto", "natural", "friend", "storyteller", "professional_host", "creator_energy", "premium_calm"].map((value, index) => ({ value, label: labels[index]! }));
}

function visualEntertainmentArcOptionsFor(locale: "th" | "en") {
  const labels = locale === "th"
    ? ["ให้ AI ปรับตามเรื่อง", "คุมอารมณ์หลักให้ต่อเนื่อง", "เปลี่ยนอารมณ์ตามฉาก", "ค่อย ๆ เพิ่มแรงลุ้น", "เปิดด้วยเหตุการณ์เด่นแล้วผ่อนลง"]
    : ["Let AI adapt to the story", "Keep one consistent emotional tone", "Shift emotion by scene", "Build suspense gradually", "Open strongly, then ease the pace"];
  return ["auto", "single", "scene_based", "build", "open_strong_then_soften"].map((value, index) => ({ value, label: labels[index]! }));
}

export function getMarketplaceAutoReviewEmotionDisplayLabel(
  emotionId: string,
  contentMode: MarketplaceAutoReviewContentMode,
  locale: "th" | "en" = "th"
): string | undefined {
  if (contentMode === "visual_entertainment" && locale === "en") {
    return VISUAL_ENTERTAINMENT_EMOTION_COPY_EN[emotionId]?.label ??
      getMarketplaceAutoReviewEmotionLabelForMode(emotionId, contentMode);
  }
  return getMarketplaceAutoReviewEmotionLabelForMode(emotionId, contentMode);
}

export type MarketplaceAutoReviewEmotionalDirectionControlsProps = {
  primaryValue: string;
  locale?: "th" | "en";
  contentMode?: MarketplaceAutoReviewContentMode;
  config?: MarketplaceAutoReviewEmotionalDirectionConfig;
  tipsKnowledgeConfig?: MarketplaceAutoReviewTipsKnowledgeConfig;
  onPrimaryChange: (value: string) => void;
  onContentModeChange?: (value: MarketplaceAutoReviewContentMode) => void;
  onConfigChange: (value: MarketplaceAutoReviewEmotionalDirectionConfig | undefined) => void;
  onTipsKnowledgeConfigChange?: (value: MarketplaceAutoReviewTipsKnowledgeConfig) => void;
};

export function MarketplaceAutoReviewEmotionalDirectionControls({
  primaryValue,
  locale = "th",
  contentMode = "product_review",
  config,
  tipsKnowledgeConfig,
  onPrimaryChange,
  onContentModeChange,
  onConfigChange,
  onTipsKnowledgeConfigChange,
}: MarketplaceAutoReviewEmotionalDirectionControlsProps) {
  const selected = MARKETPLACE_AUTO_REVIEW_EMOTIONS.find(item => item.id === primaryValue);
  const isProductInspired = contentMode === "product_inspired";
  const isProductReview = contentMode === "product_review";
  const isTipsKnowledge = contentMode === "tips_knowledge_commerce";
  const isCuriosityProductStory =
    isTipsKnowledge &&
    tipsKnowledgeConfig?.subTone === "curiosity_product_story";
  const isVisualEntertainment = contentMode === "visual_entertainment";
  const isDocumentaryVisualExplainer =
    contentMode === "documentary_visual_explainer";
  const isProductShowcase = contentMode === "product_showcase";
  const selectedLabel = getMarketplaceAutoReviewEmotionDisplayLabel(
    primaryValue,
    contentMode,
    locale
  );
  const isThaiLocale = locale === "th";
  const localizedContentModeOptions = contentModeOptions.map(option => ({
    value: option.value,
    label: option[locale],
  }));
  const visualEntertainmentEmotionOptions =
    visualEntertainmentEmotionOptionsFor(locale);
  const visibleEmotionOptions = isVisualEntertainment
    ? visualEntertainmentEmotionOptions
    : emotionOptions
        .map(section => {
          const options = section.options.filter(option => {
            if (
              option.value === MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE &&
              !isProductReview
            ) {
              return false;
            }
            if (
              option.value === MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE &&
              !isProductReview
            ) {
              return false;
            }
            if (
              option.value ===
                MARKETPLACE_AUTO_REVIEW_FRIEND_PRODUCT_RECOMMENDATION_TONE &&
              !isProductReview
            ) {
              return false;
            }
            if (
              (isProductInspired || isDocumentaryVisualExplainer) &&
              option.value === MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE
            ) {
              return false;
            }
            return true;
          });
          return { ...section, options };
        })
        .filter(section => section.options.length > 0);
  const secondaryOptions = [
    { type: "section" as const, title: "ตัวเลือก", options: [{ value: "", label: "ไม่มี" }, { value: "auto", label: "Auto" }] },
    ...emotionOptions.slice(1).map(section => ({
      ...section,
      options: section.options.filter(
        option =>
          option.value !== MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE &&
          option.value !== MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE &&
          (isProductReview ||
            option.value !==
              MARKETPLACE_AUTO_REVIEW_FRIEND_PRODUCT_RECOMMENDATION_TONE) &&
          (isProductReview ||
            option.value !== MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE)
      ),
    })),
  ].filter(section => section.options.length > 0);
  const visualEntertainmentSecondaryOptions = [
    {
      type: "section" as const,
      title: isThaiLocale ? "ตัวเลือก" : "Options",
      options: [
        { value: "", label: isThaiLocale ? "ไม่มี" : "None" },
        { value: "auto", label: isThaiLocale ? "ให้ AI เลือก" : "Let AI choose" },
      ],
    },
    ...visualEntertainmentEmotionOptions.slice(1),
  ];
  const visibleSecondaryOptions = isVisualEntertainment
    ? visualEntertainmentSecondaryOptions
    : secondaryOptions;
  const visiblePrimaryValue = isVisualEntertainment
    ? selectedLabel
      ? primaryValue
      : "auto"
    : primaryValue;
  const patchConfig = (patch: Partial<MarketplaceAutoReviewEmotionalDirectionConfig>) => {
    const next = { ...(config ?? {}), ...patch };
    if (Object.values(next).every(value => value === undefined)) onConfigChange(undefined);
    else onConfigChange(next);
  };

  return (
    <VStack gap={2}>
      <Selector
        label={isVisualEntertainment && !isThaiLocale
          ? "Content mode (separate from emotion and delivery)"
          : "โหมดเนื้อหา (แยกจากอารมณ์/โทนการพูด)"}
        description={isVisualEntertainment && !isThaiLocale
          ? "Choose a content type first; set emotion and delivery separately below."
          : "เลือกประเภทเนื้อหาก่อน; อารมณ์และวิธีพูดตั้งค่าแยกได้ด้านล่าง"}
        value={contentMode}
        options={localizedContentModeOptions}
        onChange={value => onContentModeChange?.(value as MarketplaceAutoReviewContentMode)}
      />
      <Text type="supporting">
        {isVisualEntertainment && !isThaiLocale
          ? "Content mode guides the story; emotion and delivery are separate options that work alongside it."
          : "โหมดเนื้อหากำหนดแนวทางการเล่า ส่วนอารมณ์และวิธีพูดเป็นตัวเลือกแยกที่ใช้ร่วมกันได้"}
      </Text>
      {isProductInspired ? (
        <Text type="supporting">
          โหมด Content จากสินค้า: ใช้สินค้าเป็นแรงบันดาลใจ เช่น เรื่องน่ารู้ ไลฟ์สไตล์ ตลก สารคดี หรือเรื่องสั้น ไม่เน้นขาย และสินค้าอาจปรากฏเฉพาะฉากที่เหมาะสมหรือไม่ปรากฏเลยก็ได้
        </Text>
      ) : null}
      {isProductShowcase ? (
        <Text type="supporting">
          เปิดด้วยภาพสินค้าที่โดดเด่นและให้สินค้าเป็นจุดสนใจหลัก เหมาะกับสินค้าหรูหรา เครื่องประดับ รถยนต์ เฟอร์นิเจอร์ ของตกแต่ง บ้านและสถาปัตยกรรม รวมถึงสินค้าหลายชิ้นส่วนที่ต้องการเล่าการประกอบหรือภาพแยกชิ้นส่วน คนไม่จำเป็นต้องปรากฏ; หากมีให้เป็นเพียงองค์ประกอบรอง 1–2 ช็อต และใช้เสียงบรรยายแทนการพูดหน้ากล้อง
        </Text>
      ) : null}
      {isTipsKnowledge ? (
        <VStack gap={2}>
          <Text type="supporting">
            ให้สาระหรือเคล็ดลับเป็นประโยชน์หลัก แล้วเชื่อมสินค้าเป็นตัวอย่างหรือเครื่องมือเมื่อเกี่ยวข้อง โดยไม่บังคับขายตรง
          </Text>
          <Selector
            label="แนวทางเนื้อหา (Content Sub-tone)"
            description="เลือกมุมการเล่าเรื่องความรู้และเคล็ดลับ"
            value={tipsKnowledgeConfig?.subTone ?? "auto"}
            options={tipsSubtoneOptions}
            onChange={value => onTipsKnowledgeConfigChange?.({
              subTone: value as MarketplaceAutoReviewTipsSubtone,
              topicCount: 3,
              ctaStrategy: tipsKnowledgeConfig?.ctaStrategy ?? "no_sales_cta",
            })}
          />
          <Selector
            label="แนวทางคำชวนทำต่อ (CTA)"
            value={tipsKnowledgeConfig?.ctaStrategy ?? "no_sales_cta"}
            options={tipsCtaOptions}
            onChange={value => onTipsKnowledgeConfigChange?.({
              subTone: tipsKnowledgeConfig?.subTone ?? "auto",
              topicCount: 3,
              ctaStrategy: value as MarketplaceAutoReviewTipsKnowledgeConfig["ctaStrategy"],
            })}
          />
          {isCuriosityProductStory ? (
            <Text type="supporting">
              เปิดด้วยเหตุการณ์ชวนสงสัย แล้วให้ตัวละครถามและคุยกัน ก่อนเชื่อมสินค้าจากข้อมูลที่มี พร้อมชวนดูรายละเอียดหรือวิธีใช้
            </Text>
          ) : null}
        </VStack>
      ) : null}
      {isVisualEntertainment ? (
        <Text type="supporting">
          {isThaiLocale
            ? "สร้างเรื่องสั้นจากตัวละครและเหตุการณ์ ให้ AI เลือกรูปแบบ จังหวะภาพ เสียง และวิธีเล่าโดยอิสระ ไม่ใช้โครงรีวิวสินค้า ไม่บังคับพูดขายหรือเปลี่ยนภาพทุกไม่กี่วินาที"
            : "Create a short story from characters and events. Let AI choose the format, visual and audio pacing, and storytelling approach. Do not use a product-review structure or force sales dialogue or rapid cuts."}
        </Text>
      ) : null}
      {isDocumentaryVisualExplainer ? (
        <Text type="supporting">
          {isThaiLocale
            ? "ค้นคว้าหัวข้อความรู้พร้อมแหล่งอ้างอิง แล้วเล่าด้วยกราฟิกหรือภาพอธิบายเป็นหลัก พร้อม mascot ตัวเล็กที่ไม่มีบทพูดคอยชี้ภาพ โดยแยกจากตัวละครที่พูด"
            : "Research source-backed topics and explain them mainly through graphics or explanatory images, with a small silent mascot pointing to the visuals, separate from speaking characters."}
        </Text>
      ) : null}
      <Selector
        label={isVisualEntertainment
          ? isThaiLocale ? "โทนอารมณ์ของเรื่อง (ไม่บังคับ)" : "Story emotion (optional)"
          : "อารมณ์ / โทนการพูด (ใช้ร่วมกับทุกโหมดเนื้อหา)"}
        description={isVisualEntertainment
          ? isThaiLocale
            ? "เป็นแนวทางประกอบการเล่า AI ปรับอารมณ์ตามตัวละครและเหตุการณ์ได้"
            : "Use this as story guidance; AI may adapt emotion to the characters and events."
          : "เลือกวิธีพูดแยกจากแนวเนื้อหา โดยไม่เปลี่ยนโหมดที่เลือก"}
        value={visiblePrimaryValue}
        options={visibleEmotionOptions}
        hasSearch
        searchPlaceholder={isVisualEntertainment
          ? isThaiLocale ? "ค้นหาโทนอารมณ์ของเรื่อง" : "Search story emotions"
          : isThaiLocale ? "ค้นหาอารมณ์" : "Search emotions"}
        presentation="adaptive"
        onChange={value => onPrimaryChange(value)}
      />
      <Text type="supporting">
        {isVisualEntertainment
          ? selectedLabel
            ? isThaiLocale
              ? `ใช้ “${selectedLabel}” เป็นแนวทางเท่านั้น; AI ปรับจังหวะและอารมณ์ตามเรื่องได้`
              : `Use “${selectedLabel}” as guidance; AI may adapt pacing and emotion to the story.`
            : isThaiLocale
              ? "ให้ AI เลือกอารมณ์ตามตัวละครและเหตุการณ์ แล้วปรับเปลี่ยนได้ตามเรื่อง"
              : "Let AI choose an emotion for the characters and events, then adapt it as the story unfolds."
          : isProductInspired || isDocumentaryVisualExplainer
          ? selected
            ? `ใช้โทน “${selectedLabel}” กับเนื้อหาและตัวละคร โดยคงแนวทางการเล่าโดยไม่บังคับขายสินค้า`
            : "ระบบเลือกอารมณ์ให้เข้ากับเรื่อง โดยคง Content mode แยกจากโทนการพูด"
          : selected?.description ?? "ระบบจะใช้โทนเดิมหรือเลือกแนวทางตามข้อมูลสินค้าที่มี"}
        {!isProductInspired && !isDocumentaryVisualExplainer && !isVisualEntertainment && selected
          ? " · ตัวอย่างแนวทาง: ‘จุดนี้น่าสนใจตรงที่ [คุณสมบัติที่ระบุไว้]’"
          : ""}
      </Text>
      {isProductReview &&
      primaryValue === MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE ? (
        <Text type="supporting">
          เริ่มจากปัญหาที่พบได้จริง แล้วอธิบายว่าคุณสมบัติที่ระบุในข้อมูลสินค้าช่วยอย่างไร พร้อมสาธิตหรือชี้หลักฐานเมื่อทำได้ หากข้อมูลไม่รองรับว่าช่วยแก้ปัญหานั้น ให้เลือกคุณสมบัติจริงข้ออื่นแทน ห้ามแต่งคุณสมบัติ ผลลัพธ์ หรือประสบการณ์ใช้สินค้า
        </Text>
      ) : null}
      {isProductReview && primaryValue === MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE ? (
        <Text type="supporting">
          ถ้ามีฟุตเทจจริง ให้ใช้เป็นหลัก เปิดด้วยผลที่เห็นได้จริง แล้วเรียงสถานการณ์ สินค้า วิธีใช้ และการทดสอบให้เป็นเรื่องเดียวกัน หากมีเพียงภาพสินค้า ให้อิงภาพนั้นและอย่าแสดงฉากจำลองเป็นผลทดสอบจริง ถ้าไม่มีหลักฐานผลทดสอบ ให้บรรยายเฉพาะสิ่งที่เห็นหรือข้อมูลสินค้าที่ระบุไว้ ห้ามแต่งผลทดสอบหรือคุณสมบัติ
        </Text>
      ) : null}
      <Collapsible
        trigger={isVisualEntertainment
          ? isThaiLocale ? "กำหนดจังหวะการเล่าเพิ่มเติม (ไม่บังคับ)" : "More story pacing options (optional)"
          : "ปรับทิศทางอารมณ์เพิ่มเติม (ไม่บังคับ)"}
        defaultIsOpen={false}
      >
        <VStack gap={3}>
          <Selector
            label={isVisualEntertainment
              ? isThaiLocale ? "โทนอารมณ์เสริม" : "Secondary story emotion"
              : "อารมณ์รอง"}
            value={config?.secondaryEmotion ?? ""}
            options={visibleSecondaryOptions}
            hasSearch
            searchPlaceholder={isVisualEntertainment
              ? isThaiLocale ? "ค้นหาโทนอารมณ์เสริม" : "Search secondary story emotions"
              : isThaiLocale ? "ค้นหาอารมณ์รอง" : "Search secondary emotions"}
            presentation="adaptive"
            onChange={value => patchConfig({ secondaryEmotion: value ? value as MarketplaceAutoReviewEmotionalDirectionConfig["secondaryEmotion"] : null })}
          />
          <Selector
            label={isVisualEntertainment && !isThaiLocale ? "Intensity" : "ความเข้มข้น"}
            value={typeof config?.intensity === "number" ? "custom" : "auto"}
            options={[
              { value: "auto", label: "Auto" },
              { value: "custom", label: isThaiLocale ? "กำหนดเอง" : "Custom" },
            ]}
            onChange={value => patchConfig({ intensity: value === "custom" ? (typeof config?.intensity === "number" ? config.intensity : 50) : "auto" })}
          />
          {typeof config?.intensity === "number" ? (
            <Slider
              label={isVisualEntertainment && !isThaiLocale ? "Intensity level" : "ระดับความเข้มข้น"}
              description={isVisualEntertainment && !isThaiLocale
                ? "This guides pacing and performance; it is not a quality score."
                : "เป็นคำแนะนำด้านจังหวะและการแสดงออก ไม่ใช่คะแนนคุณภาพ"}
              value={config.intensity}
              min={0}
              max={100}
              step={1}
              valueDisplay="text"
              formatValue={value => `${value}%`}
              onChange={value => typeof value === "number" && patchConfig({ intensity: value })}
            />
          ) : null}
          <Selector
            label={isVisualEntertainment
              ? isThaiLocale ? "วิธีเล่าเรื่อง" : "Storytelling delivery"
              : isThaiLocale ? "ลักษณะการสื่อสาร" : "Delivery style"}
            value={config?.deliveryStyle ?? "auto"}
            options={isVisualEntertainment
              ? visualEntertainmentDeliveryOptionsFor(locale)
              : deliveryOptions}
            onChange={value => patchConfig({ deliveryStyle: value === "auto" ? undefined : value as MarketplaceAutoReviewEmotionalDirectionConfig["deliveryStyle"] })}
          />
          <Selector
            label={isVisualEntertainment
              ? isThaiLocale ? "จังหวะอารมณ์ของเรื่อง" : "Story emotion arc"
              : isThaiLocale ? "เส้นอารมณ์" : "Emotional arc"}
            value={config?.emotionalArc ?? "auto"}
            options={isVisualEntertainment
              ? visualEntertainmentArcOptionsFor(locale)
              : arcOptions}
            onChange={value => patchConfig({ emotionalArc: value as MarketplaceAutoReviewEmotionalDirectionConfig["emotionalArc"] })}
          />
          <Text type="supporting">
            {isVisualEntertainment && !isThaiLocale
              ? "All settings are optional. If none are selected, story generation continues with the existing guidance."
              : "ทุกค่าเป็นตัวเลือกเสริม หากไม่พร้อม ระบบสร้างต่อด้วยโทนและ prompt เดิม"}
          </Text>
        </VStack>
      </Collapsible>
    </VStack>
  );
}

export { LEGACY_EMOTIONS };
