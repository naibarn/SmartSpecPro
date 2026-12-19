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
      th: "ทำให้ฉากและเหตุการณ์เป็นแนวเวทมนตร์อย่างเห็นได้ชัด ไม่ใช่เพียงบ้านหรือสถานที่จริงที่เปลี่ยนแสงให้อุ่นขึ้น ต้องมีองค์ประกอบเวทมนตร์ที่เข้ากับเรื่อง เช่น ร้านปรุงยาหรือห้องทดลองเวทมนตร์ วงแสงหรืออักขระเรืองแสงที่ฉากหลัง ประกายเวทลอยรอบตัวละคร หรือเหตุการณ์มหัศจรรย์ที่ทำให้ตัวละครต้องตอบสนอง เลือกใช้ให้เหมาะกับเรื่องและคงไว้ในสรุปเรื่องกับฉากที่เกี่ยวข้อง วางทั้งหมดไว้ในฉากรอบสินค้า สินค้าต้องเป็นวัตถุจริงตามภาพอ้างอิง ห้ามอ้างว่าสินค้าร่ายเวท มีพลัง หรือทำให้เกิดผลลัพธ์เหนือธรรมชาติ",
      en: "Make the setting and events unmistakably magical, not an ordinary real-world location with warmer lighting. Include story-fitting magical elements such as an enchanted apothecary or laboratory, glowing runes or a light circle in the background, magical sparks around the characters, or a wondrous event that gives the characters something to react to. Choose what fits the story and carry it through the story summary and relevant scenes. Keep these elements in the surroundings; the product must remain a real object matching its reference, with no claim that it casts spells, has powers, or produces supernatural results.",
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
          ? "ฉากเวทมนตร์ที่มองเห็นชัด เช่น อักขระหรือวงแสงเรืองรองและประกายเวทรอบตัวละคร ให้เหตุการณ์มหัศจรรย์ปรากฏในภาพด้วย แต่อย่าวางเอฟเฟกต์ทับหรือทำให้ตัวสินค้าดูมีเวทมนตร์"
          : "an unmistakably magical setting with visible glowing runes or light circles and magical sparks around the characters; show a wondrous event in the image, while keeping effects off the product and never making the product itself look magical"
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
