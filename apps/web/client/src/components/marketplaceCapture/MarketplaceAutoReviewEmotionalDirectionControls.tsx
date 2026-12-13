import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Selector } from "@astryxdesign/core/Selector";
import { Slider } from "@astryxdesign/core/Slider";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  MARKETPLACE_AUTO_REVIEW_EMOTIONS,
  MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE,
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
  MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE,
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
  { value: "product_review", label: "โหมดรีวิวสินค้า (Product Review)" },
  { value: "product_inspired", label: "โหมด Content จากสินค้า (Product-Inspired)" },
  { value: "tips_knowledge_commerce", label: "เคล็ดลับและเรื่องน่ารู้พร้อมแนะนำสินค้า (Tips & Knowledge Commerce)" },
  { value: "visual_entertainment", label: "Visual Entertainment & Cinematic Shorts" },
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
];

const tipsCtaOptions = [
  { value: "no_sales_cta", label: "ไม่พูด CTA ขายสินค้า (ค่าเริ่มต้น)" },
  { value: "soft_product_recommendation", label: "แนะนำสินค้าอย่างนุ่มนวล" },
  { value: "follow_for_more_tips", label: "ชวนติดตามเคล็ดลับเพิ่มเติม" },
  { value: "auto", label: "ให้ AI เลือกให้เหมาะกับเรื่อง" },
];

const tipsTopicCountOptions = [1, 3, 5, 10].map(count => ({
  value: String(count),
  label: String(count),
}));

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

export type MarketplaceAutoReviewEmotionalDirectionControlsProps = {
  primaryValue: string;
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
  const isTipsKnowledge = contentMode === "tips_knowledge_commerce";
  const isVisualEntertainment = contentMode === "visual_entertainment";
  const visibleEmotionOptions = isProductInspired || isVisualEntertainment
    ? emotionOptions
        .map(section => ({
          ...section,
          options: section.options.filter(
            option => option.value !== MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE
          ),
        }))
        .filter(section => section.options.length > 0)
    : emotionOptions;
  const secondaryOptions = [
    { type: "section" as const, title: "ตัวเลือก", options: [{ value: "", label: "ไม่มี" }, { value: "auto", label: "Auto" }] },
    ...emotionOptions.slice(1).map(section => ({
      ...section,
      options: section.options.filter(
        option => option.value !== MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE
      ),
    })),
  ];
  const patchConfig = (patch: Partial<MarketplaceAutoReviewEmotionalDirectionConfig>) => {
    const next = { ...(config ?? {}), ...patch };
    if (Object.values(next).every(value => value === undefined)) onConfigChange(undefined);
    else onConfigChange(next);
  };

  return (
    <VStack gap={2}>
      <Selector
        label="โหมดเนื้อหา (แยกจากอารมณ์/โทนการพูด)"
        description="เลือกประเภทเนื้อหาก่อน; อารมณ์และวิธีพูดตั้งค่าแยกได้ด้านล่าง"
        value={contentMode}
        options={contentModeOptions}
        onChange={value => onContentModeChange?.(value as MarketplaceAutoReviewContentMode)}
      />
      <Text type="supporting">
        โหมดเนื้อหากำหนดแนวทางการเล่า ส่วนอารมณ์และวิธีพูดเป็นตัวเลือกแยกที่ใช้ร่วมกันได้
      </Text>
      {isProductInspired ? (
        <Text type="supporting">
          โหมด Content จากสินค้า: ใช้สินค้าเป็นแรงบันดาลใจ เช่น เรื่องน่ารู้ ไลฟ์สไตล์ ตลก สารคดี หรือเรื่องสั้น ไม่เน้นขาย และสินค้าอาจปรากฏเฉพาะฉากที่เหมาะสมหรือไม่ปรากฏเลยก็ได้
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
              topicCount: tipsKnowledgeConfig?.topicCount ?? 3,
              ctaStrategy: tipsKnowledgeConfig?.ctaStrategy ?? "no_sales_cta",
            })}
          />
          <Selector
            label="จำนวนหัวข้อให้เลือก"
            value={String(tipsKnowledgeConfig?.topicCount ?? 3)}
            options={tipsTopicCountOptions}
            onChange={value => onTipsKnowledgeConfigChange?.({
              subTone: tipsKnowledgeConfig?.subTone ?? "auto",
              topicCount: Number(value) as MarketplaceAutoReviewTipsKnowledgeConfig["topicCount"],
              ctaStrategy: tipsKnowledgeConfig?.ctaStrategy ?? "no_sales_cta",
            })}
          />
          <Selector
            label="แนวทางคำชวนทำต่อ (CTA)"
            value={tipsKnowledgeConfig?.ctaStrategy ?? "no_sales_cta"}
            options={tipsCtaOptions}
            onChange={value => onTipsKnowledgeConfigChange?.({
              subTone: tipsKnowledgeConfig?.subTone ?? "auto",
              topicCount: tipsKnowledgeConfig?.topicCount ?? 3,
              ctaStrategy: value as MarketplaceAutoReviewTipsKnowledgeConfig["ctaStrategy"],
            })}
          />
        </VStack>
      ) : null}
      {isVisualEntertainment ? (
        <Text type="supporting">
          สร้างคลิปสั้นที่ดึงดูดด้วยเหตุการณ์ ภาพยนตร์ แฟชั่น อารมณ์ หรือการเปลี่ยนฉาก ให้ AI เลือกจังหวะภาพ เสียง และบทบาทสินค้าให้เข้ากับเรื่อง โดยไม่บังคับพูดขายหรือเปลี่ยนภาพทุกไม่กี่วินาที
        </Text>
      ) : null}
      <Selector
        label="อารมณ์ / โทนการพูด (ใช้ร่วมกับทุกโหมดเนื้อหา)"
        description="เลือกวิธีพูดแยกจากแนวเนื้อหา โดยไม่เปลี่ยนโหมดที่เลือก"
        value={primaryValue}
        options={visibleEmotionOptions}
        hasSearch
        searchPlaceholder="ค้นหาอารมณ์"
        presentation="adaptive"
        onChange={value => onPrimaryChange(value)}
      />
      <Text type="supporting">
        {isProductInspired || isVisualEntertainment
          ? selected
            ? `ใช้โทน “${selected.label}” กับเนื้อหาและตัวละคร โดยคงแนวทางการเล่าโดยไม่บังคับขายสินค้า`
            : "ระบบเลือกอารมณ์ให้เข้ากับเรื่อง โดยคง Content mode แยกจากโทนการพูด"
          : selected?.description ?? "ระบบจะใช้โทนเดิมหรือเลือกแนวทางตามข้อมูลสินค้าที่มี"}
        {!isProductInspired && selected ? " · ตัวอย่างแนวทาง: ‘จุดนี้น่าสนใจตรงที่ [คุณสมบัติที่ระบุไว้]’" : ""}
      </Text>
      <Collapsible trigger="ปรับทิศทางอารมณ์เพิ่มเติม (ไม่บังคับ)" defaultIsOpen={false}>
        <VStack gap={3}>
          <Selector
            label="อารมณ์รอง"
            value={config?.secondaryEmotion ?? ""}
            options={secondaryOptions}
            hasSearch
            searchPlaceholder="ค้นหาอารมณ์รอง"
            presentation="adaptive"
            onChange={value => patchConfig({ secondaryEmotion: value ? value as MarketplaceAutoReviewEmotionalDirectionConfig["secondaryEmotion"] : null })}
          />
          <Selector
            label="ความเข้มข้น"
            value={typeof config?.intensity === "number" ? "custom" : "auto"}
            options={[{ value: "auto", label: "Auto" }, { value: "custom", label: "กำหนดเอง" }]}
            onChange={value => patchConfig({ intensity: value === "custom" ? (typeof config?.intensity === "number" ? config.intensity : 50) : "auto" })}
          />
          {typeof config?.intensity === "number" ? (
            <Slider
              label="ระดับความเข้มข้น"
              description="เป็นคำแนะนำด้านจังหวะและการแสดงออก ไม่ใช่คะแนนคุณภาพ"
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
            label="ลักษณะการสื่อสาร"
            value={config?.deliveryStyle ?? "auto"}
            options={deliveryOptions}
            onChange={value => patchConfig({ deliveryStyle: value === "auto" ? undefined : value as MarketplaceAutoReviewEmotionalDirectionConfig["deliveryStyle"] })}
          />
          <Selector
            label="เส้นอารมณ์"
            value={config?.emotionalArc ?? "auto"}
            options={arcOptions}
            onChange={value => patchConfig({ emotionalArc: value as MarketplaceAutoReviewEmotionalDirectionConfig["emotionalArc"] })}
          />
          <Text type="supporting">ทุกค่าเป็นตัวเลือกเสริม หากไม่พร้อม ระบบสร้างต่อด้วยโทนและ prompt เดิม</Text>
        </VStack>
      </Collapsible>
    </VStack>
  );
}

export { LEGACY_EMOTIONS };
