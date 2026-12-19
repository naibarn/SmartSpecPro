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
      th: "ทำให้ฉากหรือเหตุการณ์เหนือจริง/เหนือธรรมชาติเป็นส่วนสำคัญที่มองเห็นได้ของเรื่อง เช่น ปรากฏการณ์ผิดธรรมชาติ วัตถุลอยได้ เงาสะท้อนที่เคลื่อนไหวเอง หรือสถานที่ที่เปลี่ยนแปลงอย่างเป็นไปไม่ได้ ห้ามใช้เพียงแสงหรือโทนสีแปลกตา สินค้าต้องคงเป็นสินค้าจริงตามข้อมูล ห้ามสื่อว่าสินค้ามีพลังหรือให้ผลลัพธ์เหนือธรรมชาติ",
      en: "Make a visible surreal or supernatural setting or event an important part of the story, such as an impossible phenomenon, an object floating on its own, a moving reflection, or a place changing impossibly. Do not rely on unusual lighting or color alone. Keep the product an ordinary real item as documented; never imply supernatural product powers or results.",
    },
    magic: {
      th: "ทำให้ฉากและเหตุการณ์เป็นแนวเวทมนตร์อย่างเห็นได้ชัด ไม่ใช่เพียงบ้านหรือสถานที่จริงที่เปลี่ยนแสงให้อุ่นขึ้น ต้องมีองค์ประกอบเวทมนตร์ที่เข้ากับเรื่อง เช่น ร้านปรุงยาหรือห้องทดลองเวทมนตร์ วงแสงหรืออักขระเรืองแสงที่ฉากหลัง ประกายเวทลอยรอบตัวละคร หรือเหตุการณ์มหัศจรรย์ที่ทำให้ตัวละครต้องตอบสนอง เลือกใช้ให้เหมาะกับเรื่องและคงไว้ในสรุปเรื่องกับฉากที่เกี่ยวข้อง วางทั้งหมดไว้ในฉากรอบสินค้า สินค้าต้องเป็นวัตถุจริงตามภาพอ้างอิง ห้ามอ้างว่าสินค้าร่ายเวท มีพลัง หรือทำให้เกิดผลลัพธ์เหนือธรรมชาติ",
      en: "Make the setting and events unmistakably magical, not an ordinary real-world location with warmer lighting. Include story-fitting magical elements such as an enchanted apothecary or laboratory, glowing runes or a light circle in the background, magical sparks around the characters, or a wondrous event that gives the characters something to react to. Choose what fits the story and carry it through the story summary and relevant scenes. Keep these elements in the surroundings; the product must remain a real object matching its reference, with no claim that it casts spells, has powers, or produces supernatural results.",
    },
    futuristic: {
      th: "กำหนดฉากเรื่องให้อยู่ในโลกอนาคตที่ดูออกชัด เช่น เมืองหรือสถานีอนาคต ระบบขนส่งล้ำยุค หรือจอ/ส่วนติดต่อดิจิทัลในฉากหลัง และให้บรรยากาศนี้มีบทบาทกับเหตุการณ์ ไม่ใช่แค่ปรับแสงให้ดูไฮเทค สินค้าและความสามารถต้องตรงกับข้อมูลจริง ห้ามเพิ่มเทคโนโลยี หน้าจอ คุณสมบัติ หรือการทำงานให้ตัวสินค้าที่ไม่มีในต้นฉบับ",
      en: "Set the story in an unmistakably futuristic world, such as a future city or station, advanced public transit, or digital displays and interfaces in the environment, and let that setting matter to the event. Do not rely on high-tech lighting alone. Keep the product and its capabilities grounded in supplied facts; do not add technology, displays, features, or functions to the product that are absent from the source.",
    },
    graphic_explainer: {
      th: "ให้แต่ละไอเดียมีภาพกราฟิกอธิบายที่เห็นชัดและช่วยให้เข้าใจข้อมูลหรือวิธีใช้สินค้าตามหลักฐาน เช่น แผนภาพขั้นตอน ป้ายกำกับส่วนประกอบ หรือภาพเปรียบเทียบที่อิงข้อมูลจริง ต้องอธิบายจากข้อมูลที่มีเท่านั้น ห้ามแต่งตัวเลข ป้ายข้อความ คุณสมบัติ หรือผลลัพธ์ใหม่ หากข้อมูลไม่พอ ให้เลือกอธิบายเฉพาะสิ่งที่ยืนยันได้",
      en: "Give every idea a clear, visible explanatory graphic that helps viewers understand documented product information or usage, such as a step diagram, a label for a component, or a comparison grounded in supplied facts. Explain only what the evidence supports. Do not invent numbers, labels, product features, or results; when information is limited, explain only what can be verified.",
    },
  };
  const requiredStyleContract =
    language === "th"
      ? "ข้อกำหนดแนวภาพที่ผู้ใช้เลือก (บังคับ): ตอนเสนอ 3 ไอเดีย ให้ทั้ง 3 ไอเดียคิดตามแนวนี้จริง และระบุองค์ประกอบหรือเหตุการณ์ที่ทำให้เห็นแนวนี้ใน premise และสรุปของแต่ละไอเดีย ห้ามเสนอไอเดียทั่วไปแล้วใส่ชื่อแนวภาพเป็นเพียงของตกแต่ง เมื่อนำไอเดียที่ยืนยันแล้วมาขยาย ให้คงแนวนี้ในโครงเรื่อง สรุปแต่ละฉาก และ prompt ภาพ/วิดีโอของฉากที่เกี่ยวข้อง แสดงแนวภาพผ่านฉากและองค์ประกอบรอบสินค้า โดยคงข้อเท็จจริงและรูปลักษณ์สินค้าตามต้นฉบับ"
      : "USER-SELECTED VISUAL STYLE REQUIREMENT (mandatory): When proposing three ideas, make all three genuinely follow this style and name the concrete element or event that makes the style apparent in each idea's premise and summary. Do not offer generic ideas and add the style only as decoration. When expanding the confirmed idea, preserve the style in the story arc, each relevant scene summary, and the image/video prompts for relevant scenes. Express the style through the setting and elements around the product while preserving product facts and appearance.";
  return `${directions[style][language]} ${requiredStyleContract}`;
}

export function marketplaceAutoReviewVisualStyleShotDirective(
  style: MarketplaceAutoReviewVisualStyle,
  language: "th" | "en"
): string {
  const styleLabel = marketplaceAutoReviewVisualStyleLabel(style, language);
  const artDirection =
    style === "supernatural"
      ? language === "th"
        ? "ให้มีปรากฏการณ์หรือองค์ประกอบเหนือธรรมชาติที่เห็นได้ชัดในฉากและมีผลต่อเหตุการณ์ เช่น วัตถุลอยหรือเงาสะท้อนเคลื่อนไหวเอง โดยอยู่รอบสินค้า"
        : "show a clear supernatural phenomenon or element in the setting that affects the event, such as a floating object or a reflection moving on its own, around the product"
      : style === "magic"
        ? language === "th"
          ? "ฉากเวทมนตร์ที่มองเห็นชัด เช่น อักขระหรือวงแสงเรืองรองและประกายเวทรอบตัวละคร ให้เหตุการณ์มหัศจรรย์ปรากฏในภาพด้วย แต่อย่าวางเอฟเฟกต์ทับหรือทำให้ตัวสินค้าดูมีเวทมนตร์"
          : "an unmistakably magical setting with visible glowing runes or light circles and magical sparks around the characters; show a wondrous event in the image, while keeping effects off the product and never making the product itself look magical"
        : style === "futuristic"
          ? language === "th"
            ? "แสดงสถานที่โลกอนาคตและเทคโนโลยีในฉากหลังที่มีบทบาทต่อเหตุการณ์ โดยไม่เพิ่มความสามารถให้สินค้า"
            : "show a future-world location and background technology that matters to the event, without adding product capabilities"
          : language === "th"
            ? "แสดงกราฟิกอธิบายข้อมูลหรือวิธีใช้ที่ตรวจสอบได้อย่างชัดเจน เช่น แผนภาพขั้นตอนหรือป้ายกำกับ โดยไม่แต่งข้อมูลเพิ่ม"
            : "show a clear explanatory graphic for verified information or usage, such as a step diagram or label, without inventing details";
  return language === "th"
    ? `แนวภาพที่เลือก: ${styleLabel} — ${artDirection}. ทำกับฉาก แสง องค์ประกอบ และเอฟเฟกต์รอบสินค้าเท่านั้น ห้ามเปลี่ยน แก้ไข บิดเบือน ยืด/บีบ หมุน เปลี่ยนสี รีทัช แทนที่ หรือปรับขนาดตัวสินค้าและบรรจุภัณฑ์ ต้องคงรูปร่าง สัดส่วน ขนาดเมื่อเทียบกับคน/ฉาก วัสดุ สี ส่วนประกอบ โลโก้ ฉลาก และข้อความพิมพ์ให้ตรงภาพอ้างอิงทุกช็อต ห้ามเอฟเฟกต์ทับหรือบังสินค้า ห้ามทำให้สินค้าเองดูมีพลังเวทมนตร์หรือเทคโนโลยีที่ไม่มีจริง`
    : `Selected visual style: ${styleLabel} — ${artDirection}. Apply the style only to the setting, lighting, surrounding composition, and effects. Never change, edit, distort, stretch, compress, rotate, recolor, retouch, replace, or resize the product or its packaging. Preserve its exact shape, proportions, scale relative to people and scene, material, colors, components, logo, label, and printed text from the reference in every shot. Do not let effects overlap or obscure the item. Never make the product itself appear to have magical powers or unsupported technology.`;
}
