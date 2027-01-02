export function buildStagedProductScaleInstruction(input: {
  productName: string;
  description?: string | null;
  specs?: Record<string, unknown>;
  language: "th" | "en";
}): string {
  const productFacts = [
    input.productName,
    input.description,
    ...Object.values(input.specs ?? {}).map(value =>
      typeof value === "string" || typeof value === "number"
        ? String(value)
        : ""
    ),
  ].join(" ");
  const volumeMatch = productFacts.match(
    /(\d+(?:[.,]\d+)?)\s*(?:ml|millilit(?:er|re)s?|มล\.?|มิลลิลิตร)/i
  );
  const volume = volumeMatch ? Number(volumeMatch[1].replace(",", ".")) : null;
  const listedVolume = volumeMatch
    ? `${volumeMatch[1].replace(",", ".")} ml`
    : null;

  if (input.language === "th") {
    const sizeClass =
      volume !== null && volume <= 100
        ? "ขวดขนาดเล็กที่ถือได้ด้วยมือเดียวและเล็กกว่าช่วงลำตัวอย่างชัดเจน"
        : volume !== null && volume <= 500
          ? "ขวดดูแลส่วนบุคคลแบบถือใช้งานจริง มีขนาดต่ำกว่าช่วงปลายแขนและเล็กกว่าลำตัวอย่างชัดเจน"
          : "สินค้าขนาดใช้งานจริงตามประเภทและภาพอ้างอิง ไม่ขยายให้ใหญ่กว่าคนหรือเฟอร์นิเจอร์";
    return [
      `ล็อกสเกลสินค้า: ภาพอ้างอิงสินค้าเป็นหลัก ห้ามขยายขนาดจริงเพื่อทำให้เด่น${listedVolume ? ` ข้อมูลบรรจุภัณฑ์ระบุ ${listedVolume} จึงต้องแสดงเป็น ${sizeClass}` : ` ให้คง ${sizeClass}`}.`,
      "เมื่อมีมือ คน หรือเคาน์เตอร์อยู่ในฉาก ให้คงสิ่งเหล่านั้นเป็นจุดเทียบขนาดที่มองเห็นได้ สินค้าต้องมีสัดส่วนสมจริงเมื่อเทียบกับมือและช่วงลำตัว เน้นสินค้าด้วยระยะกล้อง แสง หรือโฟกัสเท่านั้น ห้ามใช้ forced perspective หรือทำสินค้าให้ใหญ่เกือบเท่าคน",
      "ความต่อเนื่องข้ามช็อต: ใช้ขนาดจริงและสัดส่วนสินค้าเทียบกับมือ ร่างกาย และพื้นผิวใกล้เคียงอย่างสม่ำเสมอ เมื่อระยะกล้องใกล้กัน สินค้าต้องมีขนาดที่เห็นใกล้เคียงกันทุกช็อต อนุญาตให้เห็นใหญ่ขึ้นเฉพาะเมื่อคำบรรยายช็อตระบุภาพมาโครหรือระยะใกล้ชัดเจน และห้ามเปลี่ยนสัดส่วนจริงของสินค้าต่อสิ่งเทียบขนาด",
    ].join(" ");
  }

  const sizeClass =
    volume !== null && volume <= 100
      ? "a small bottle that fits in one adult hand and is clearly smaller than the person's torso"
      : volume !== null && volume <= 500
        ? "an ordinary handheld personal-care bottle, shorter than an adult forearm and clearly smaller than the person's torso"
        : "the realistic everyday size for its product type, consistent with the reference image";
  return [
    `PRODUCT SCALE LOCK: Use the reference image as the product-size authority and never enlarge the real item for emphasis.${listedVolume ? ` The package is listed as ${listedVolume}, so show ${sizeClass}.` : ` Keep ${sizeClass}.`}`,
    "When a hand, person, or counter is present, keep a visible scale cue. Preserve believable proportions against the hand and torso; emphasize the product through camera distance, lighting, or focus only. No forced perspective or person-sized packaging.",
    "CROSS-SHOT SCALE CONTINUITY: Keep the same real-world size and proportions against nearby hands, people, and surfaces across every shot. When camera distance is similar, keep the product's apparent size similar in every shot. A larger close-up is allowed only when the shot description explicitly calls for a macro or close-up; never change the product's proportions against its scale cues.",
  ].join(" ");
}
