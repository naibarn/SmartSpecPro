import { z } from "zod";

// Line order is part of the template contract. Never guess a price, a
// destination, a percentage or a calculation from unrelated dialogue.
export const storyOverlays = {
  click: {
    label: "เคอร์เซอร์คลิกปุ่ม",
    hint: "บรรทัดแรกใส่คำบนปุ่ม บรรทัดถัดไปใส่ข้อความหลังคลิก",
    min: 2,
    max: 2,
    length: 18,
  },
  terminal: {
    label: "หน้าจอเทอร์มินัล",
    hint: "ใส่คำสั่งและผลลัพธ์คนละบรรทัด ข้อความเป็นภาพประกอบเท่านั้น",
    min: 2,
    max: 2,
    length: 22,
  },
  exploded: {
    label: "แยกชั้นไอโซเมตริก",
    hint: "ระบุส่วนประกอบสามชั้นจากบนลงล่างทีละบรรทัด ใช้รูปทรงจำลอง",
    min: 3,
    max: 3,
    length: 14,
  },
  flip: { label: "ป้ายพลิกเปลี่ยนคำ", hint: "ใส่คำก่อนและหลังพลิกคนละบรรทัด", min: 2, max: 2, length: 16 },
  liquid: { label: "คลื่นเส้นแสง", hint: "วลีสั้นกลางคลื่นเคลื่อนไหว", min: 1, max: 1, length: 16 },
  wire: { label: "วงแหวนตาข่ายหมุน", hint: "หัวข้อข้างวงแหวนลวดลายเรขาคณิต", min: 1, max: 1, length: 14 },
  pixel: { label: "หัวใจพิกเซล", hint: "ข้อความสั้นคู่หัวใจและแถบพลังแบบเกม", min: 1, max: 1, length: 14 },
  doodle: { label: "โน้ตขีดเขียน", hint: "วลีที่ต้องการขีดเน้นบนกระดาษโน้ต", min: 1, max: 1, length: 18 },
  comic: {
    label: "คำกระแทกแบบคอมิก",
    hint: "คำอุทานหรือประโยคสั้นกลางกรอบการ์ตูน",
    min: 1,
    max: 1,
    length: 12,
  },
  quiz: {
    label: "ถามแล้วเฉลย",
    hint: "บรรทัดแรกใส่คำถาม บรรทัดที่สองใส่คำตอบที่จะเผยช่วงกลางช็อต",
    min: 2,
    max: 2,
    length: 24,
  },
  countdown: {
    label: "นับ 3 · 2 · 1 แล้วเปิดข้อความ",
    hint: "ใส่ข้อความที่จะเผยหลังนับสามจังหวะตามความยาวช็อต",
    min: 1,
    max: 1,
    length: 20,
  },
  pointer: {
    label: "เส้นชี้จุดเด่นสินค้า",
    hint: "ใส่ชื่อจุดเด่น แล้วเลือกตำแหน่งหัวเส้นให้ตรงกับภาพ เส้นอยู่กับที่",
    min: 1,
    max: 1,
    length: 20,
  },
  speaker: {
    label: "ป้ายชื่อผู้พูด",
    hint: "ชื่อผู้พูด แล้วขึ้นบรรทัดใหม่เพื่อใส่บทบาท (ถ้ามี)",
    min: 1,
    max: 2,
    length: 24,
  },
  timeline: {
    label: "ไทม์ไลน์เหตุการณ์",
    hint: "เรียงเหตุการณ์ตามเวลา บรรทัดละหนึ่งเหตุการณ์",
    min: 2,
    max: 3,
    length: 14,
  },
  orbit: { label: "วงโคจรแสง", hint: "หัวข้อสั้น ๆ กลางวงโคจร", min: 1, max: 1, length: 18 },
  bloom: { label: "กลีบแสงคลี่ตัว", hint: "หัวข้อข้างดอกไม้เรขาคณิต", min: 1, max: 1, length: 18 },
  equation: {
    label: "สมการทีละขั้น",
    hint: "ใส่สมการและผลลัพธ์เองทีละบรรทัด เช่น 3 × 4 แล้วขึ้นบรรทัดใหม่ใส่ = 12",
    min: 2,
    max: 3,
    length: 22,
  },
  stack: {
    label: "พาดหัวซ้อนจังหวะ",
    hint: "วลีสั้น ๆ ทีละบรรทัด เน้นวลีสุดท้าย",
    min: 2,
    max: 3,
    length: 16,
  },
  route: {
    label: "เส้นทางปักหมุด",
    hint: "ต้นทาง จุดแวะ (ถ้ามี) และปลายทาง คนละบรรทัด เป็นผังเส้นทางโดยสังเขป",
    min: 2,
    max: 3,
    length: 14,
  },
  gauge: {
    label: "วงแหวนเปอร์เซ็นต์",
    hint: "บรรทัดแรกใส่ค่า 0% ถึง 100% บรรทัดถัดไปใส่คำอธิบาย",
    min: 2,
    max: 2,
    length: 18,
  },
  sms: {
    label: "SMS ลอยบนวิดีโอ",
    hint: "ข้อความสั้นสลับซ้ายและขวา เริ่มจากฝั่งซ้าย บรรทัดละหนึ่งข้อความ",
    min: 2,
    max: 3,
    length: 22,
  },
  ticket: {
    label: "ป้ายราคาแบบคูปอง",
    hint: "ชื่อสินค้า แล้วขึ้นบรรทัดใหม่ใส่ราคาพร้อมหน่วยตามจริง",
    min: 2,
    max: 2,
    length: 18,
  },
  checklist: {
    label: "เช็กลิสต์ติ๊กทีละข้อ",
    hint: "ใส่รายการที่ตรวจแล้ว บรรทัดละหนึ่งข้อ",
    min: 2,
    max: 3,
    length: 24,
  },
  measure: {
    label: "เส้นบอกขนาดสินค้า",
    hint: "ความกว้างและความสูงพร้อมหน่วย คนละบรรทัด ภาพประกอบไม่อิงมาตราส่วน",
    min: 2,
    max: 2,
    length: 14,
  },
} as const;

export type StoryOverlay = keyof typeof storyOverlays;
const overlayIds = Object.keys(storyOverlays) as [StoryOverlay, ...StoryOverlay[]];
export const storyOverlaySchema = z.enum(overlayIds);

export function readOverlayPreset(value: unknown): StoryOverlay | undefined {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(storyOverlays, value)
    ? (value as StoryOverlay)
    : undefined;
}

export function overlayLines(input: string) {
  return input
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
}

export function overlayError(preset: StoryOverlay, lines: string[]): string | undefined {
  const { min, max, length } = storyOverlays[preset];
  if (lines.length < min || lines.length > max) {
    return `ใส่ข้อความ ${min === max ? min : `${min}–${max}`} บรรทัด`;
  }
  if (lines.some(line => line.length > length)) return `แต่ละบรรทัดยาวได้ไม่เกิน ${length} ตัวอักษร`;
  if (preset === "gauge" && (!/^\d{1,3}(?:\.\d{1,2})?%$/.test(lines[0]) || parseFloat(lines[0]) > 100)) {
    return "ใส่เปอร์เซ็นต์ในบรรทัดแรก เช่น 72.5%";
  }
  if (preset === "ticket" && !/[0-9๐-๙]/u.test(lines[1])) return "ใส่ราคาเป็นตัวเลขในบรรทัดที่สอง";
  if (preset === "measure" && lines.some(line => !/[0-9๐-๙]/u.test(line))) return "ระบุตัวเลขทั้งสองขนาด";
}

export const storyOverlayParamsSchema = z
  .object({
    preset: storyOverlaySchema,
    lines: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(24)
          .regex(/^[^\r\n]+$/)
      )
      .min(1)
      .max(3),
    placement: z.enum(["lower", "upper"]),
    timing: z.literal("hook").optional(),
    side: z.enum(["left", "right"]).optional(),
  })
  .strict()
  .refine(({ preset, lines, side }) => (preset === "pointer" || !side) && !overlayError(preset, lines));
