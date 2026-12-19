export const MARKETPLACE_AUTO_REVIEW_VISUAL_STYLES = [
  "supernatural",
  "magic",
  "futuristic",
  "graphic_explainer",
] as const;

export type MarketplaceAutoReviewVisualStyle =
  (typeof MARKETPLACE_AUTO_REVIEW_VISUAL_STYLES)[number];

export function isMarketplaceAutoReviewVisualStyle(
  value: unknown
): value is MarketplaceAutoReviewVisualStyle {
  return MARKETPLACE_AUTO_REVIEW_VISUAL_STYLES.some(style => style === value);
}

export function marketplaceAutoReviewVisualStyleLabel(
  style: MarketplaceAutoReviewVisualStyle,
  language: "th" | "en"
): string {
  const labels: Record<MarketplaceAutoReviewVisualStyle, { th: string; en: string }> = {
    supernatural: {
      th: "เหนือจินตนาการ / เหนือธรรมชาติ",
      en: "Surreal / supernatural",
    },
    magic: { th: "เวทมนตร์", en: "Magic" },
    futuristic: { th: "โลกอนาคต", en: "Futuristic world" },
    graphic_explainer: {
      th: "กราฟิกอธิบาย / เอฟเฟกต์พิเศษ",
      en: "Graphic explainer / special effects",
    },
  };
  return labels[style][language];
}

export function marketplaceAutoReviewVisualStyleStoryDirective(
  style: MarketplaceAutoReviewVisualStyle,
  language: "th" | "en"
): string {
  const directions: Record<MarketplaceAutoReviewVisualStyle, { th: string; en: string }> = {
    supernatural: {
      th: "ใช้บรรยากาศเหนือจินตนาการหรือเหนือธรรมชาติเป็นฉากและเหตุการณ์แวดล้อม เพื่อกำหนดอารมณ์และจุดสนใจของเรื่องเท่านั้น สินค้าต้องคงเป็นสินค้าจริงตามข้อมูล ห้ามสื่อว่าสินค้ามีพลังหรือให้ผลลัพธ์เหนือธรรมชาติ",
      en: "Use surreal or supernatural atmosphere only in the surrounding setting and events to shape the story mood and hook. Keep the product an ordinary real item as documented; never imply supernatural product powers or results.",
    },
    magic: {
      th: "ใช้ธีมเวทมนตร์กับฉาก บรรยากาศ แสง หรือเหตุการณ์รอบตัวละครได้ แต่สินค้าเป็นวัตถุจริงตามต้นฉบับ ห้ามอ้างว่าสินค้าร่ายเวท มีพลัง หรือทำให้เกิดผลลัพธ์ที่ไม่มีข้อมูลรองรับ",
      en: "Use a magical theme in the setting, atmosphere, lighting, or events around the characters. The product remains a real object matching its reference; never claim it casts spells, has powers, or produces unsupported results.",
    },
    futuristic: {
      th: "ใช้ฉากและบรรยากาศโลกอนาคตกับองค์ประกอบรอบตัวละครได้ แต่สินค้าและความสามารถต้องตรงกับข้อมูลจริง ห้ามเพิ่มเทคโนโลยี หน้าจอ คุณสมบัติ หรือการทำงานที่ไม่มีในต้นฉบับ",
      en: "Use a futuristic setting and atmosphere around the characters, but keep the product and its capabilities grounded in the supplied facts. Do not add technology, displays, features, or functions absent from the source.",
    },
    graphic_explainer: {
      th: "ใช้กราฟิกหรือเอฟเฟกต์ช่วยอธิบายเหตุการณ์ วิธีใช้ หรือข้อมูลที่มีหลักฐานได้ โดยกราฟิกต้องสอดคล้องกับข้อมูลจริง ห้ามสร้างตัวเลข ป้ายข้อความ แผนภาพ หรือคุณสมบัติใหม่ขึ้นเอง",
      en: "Use graphics or effects to clarify the scene, supported usage, or documented facts. Keep every graphic grounded in evidence; do not invent numbers, labels, diagrams, or product features.",
    },
  };
  return directions[style][language];
}

export function marketplaceAutoReviewVisualStyleShotDirective(
  style: MarketplaceAutoReviewVisualStyle,
  language: "th" | "en"
): string {
  const styleLabel = marketplaceAutoReviewVisualStyleLabel(style, language);
  const artDirection =
    style === "supernatural"
      ? language === "th"
        ? "ฉาก แสง และองค์ประกอบเหนือจริงอยู่ด้านหลังหรือรอบฉาก"
        : "surreal setting, light, and visual elements in the surrounding scene"
      : style === "magic"
        ? language === "th"
          ? "แสงและเอฟเฟกต์เวทมนตร์อยู่ในฉากรอบตัวละคร"
          : "magical lighting and effects in the environment around the characters"
        : style === "futuristic"
          ? language === "th"
            ? "ฉากและแสงโลกอนาคตรอบตัวละคร โดยไม่เพิ่มความสามารถให้สินค้า"
            : "futuristic setting and lighting around the characters, without adding product capabilities"
          : language === "th"
            ? "กราฟิกหรือเอฟเฟกต์อธิบายเฉพาะข้อมูลและการใช้งานที่รองรับ"
            : "explanatory graphics or effects only for supported facts and usage";
  return language === "th"
    ? `แนวภาพที่เลือก: ${styleLabel} — ${artDirection}. ทำกับฉาก แสง องค์ประกอบ และเอฟเฟกต์รอบสินค้าเท่านั้น ห้ามเปลี่ยน แก้ไข บิดเบือน ยืด/บีบ หมุน เปลี่ยนสี รีทัช แทนที่ หรือปรับขนาดตัวสินค้าและบรรจุภัณฑ์ ต้องคงรูปร่าง สัดส่วน ขนาดเมื่อเทียบกับคน/ฉาก วัสดุ สี ส่วนประกอบ โลโก้ ฉลาก และข้อความพิมพ์ให้ตรงภาพอ้างอิงทุกช็อต ห้ามเอฟเฟกต์ทับหรือบังสินค้า ห้ามทำให้สินค้าเองดูมีพลังเวทมนตร์หรือเทคโนโลยีที่ไม่มีจริง`
    : `Selected visual style: ${styleLabel} — ${artDirection}. Apply the style only to the setting, lighting, surrounding composition, and effects. Never change, edit, distort, stretch, compress, rotate, recolor, retouch, replace, or resize the product or its packaging. Preserve its exact shape, proportions, scale relative to people and scene, material, colors, components, logo, label, and printed text from the reference in every shot. Do not let effects overlap or obscure the item. Never make the product itself appear to have magical powers or unsupported technology.`;
}
