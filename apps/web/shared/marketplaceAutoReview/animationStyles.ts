import { z } from "zod";
import {
  readOverlayPreset,
  storyOverlaySchema,
  storyOverlays,
} from "./storyOverlays";
import type { MarketplaceStoryAnimationSettingData } from "./storyAnimation";

// Stable picker IDs distinguish variants sharing a renderer (chat platforms and titles).
export const directedStyles = {
  champagne: {
    label: "ไตเติลหรู · 8 ธีม",
    templateId: "kinetic_typography",
    direction:
      "ใช้ kinetic_typography เลือกวลีสั้นจากช็อตทีละวลีเพื่อเทียบไตเติล 8 ธีม",
  },
  imessage: {
    label: "แชต iMessage",
    templateId: "chat_conversation",
    direction:
      "แสดงบทสนทนาแบบ iMessage ทีละข้อความ มีจุดกำลังพิมพ์และสถานะอ่านแล้ว",
  },
  whatsapp: {
    label: "แชต WhatsApp",
    templateId: "chat_conversation",
    direction: "แสดงบทสนทนาแบบ WhatsApp ทีละข้อความพร้อมเด้งเบา ๆ",
  },
  cards: {
    label: "การ์ดจุดเด่น",
    templateId: "glass_feature_cards",
    direction: "เลื่อนการ์ดจุดเด่นเข้ามาทีละใบ",
  },
  steps: {
    label: "ขั้นตอน",
    templateId: "how_to_steps",
    direction: "เผยขั้นตอนตามลำดับ เน้นขั้นตอนปัจจุบัน",
  },
  compare: {
    label: "ก่อนและหลัง",
    templateId: "comparison_stage",
    direction: "เลื่อนเปิดข้อมูลเปรียบเทียบก่อนและหลัง",
  },
  keywords: {
    label: "คำสำคัญ",
    templateId: "kinetic_typography",
    direction: "เน้นคำสำคัญทีละคำตามจังหวะเสียงพูด",
  },
  review: {
    label: "คำรีวิว",
    templateId: "review_highlight",
    direction: "เฟดประโยครีวิวพร้อมเน้นวลีสำคัญ",
  },
  end: {
    label: "การ์ดปิดท้าย",
    templateId: "luxury_end_card",
    direction: "เผยข้อความปิดท้ายแบบเรียบหรู",
  },
  flow: {
    label: "แผนผัง",
    templateId: "data_flow",
    direction: "ลากเส้นเชื่อมประเด็นตามลำดับ",
  },
  chart: {
    label: "กราฟ",
    templateId: "animated_chart_basic",
    direction: "แสดงกราฟจากตัวเลขในบทพูดเท่านั้น",
  },
  particles: {
    label: "ประกายแสง",
    templateId: "particle_field",
    direction: "ให้ประกายแสงลอยรอบข้อความ",
  },
  sphere: {
    label: "วงแสง",
    templateId: "glowing_sphere",
    direction: "ให้วงแสงเต้นเบา ๆ เน้นข้อความ",
  },
} as const satisfies Record<
  string,
  {
    label: string;
    templateId: NonNullable<MarketplaceStoryAnimationSettingData["templateId"]>;
    direction: string;
  }
>;

export type DirectedStyle = keyof typeof directedStyles;
export const directedStyleIds = Object.keys(directedStyles) as [
  DirectedStyle,
  ...DirectedStyle[],
];
export const directedStyleSchema = z.enum(directedStyleIds);
export const animationStyleSchema = z.union([
  storyOverlaySchema,
  directedStyleSchema,
]);
export type AnimationStyle = z.infer<typeof animationStyleSchema>;

export function styleLabel(style?: string) {
  const preset = readOverlayPreset(style);
  const id = directedStyleSchema.safeParse(style).data;
  return preset
    ? storyOverlays[preset].label
    : id
      ? directedStyles[id].label
      : undefined;
}
export function savedAnimationStyle(
  setting?: Pick<
    MarketplaceStoryAnimationSettingData,
    "templateId" | "templateParams"
  > | null
): AnimationStyle | undefined {
  if (setting?.templateId === "story_overlay")
    return readOverlayPreset(setting.templateParams?.preset);
  if (setting?.templateId === "chat_conversation")
    return setting.templateParams?.platform === "whatsapp"
      ? "whatsapp"
      : "imessage";
  if (setting?.templateId === "kinetic_typography")
    return setting.templateParams?.finish ? "champagne" : "keywords";
  return directedStyleIds.find(
    id => directedStyles[id].templateId === setting?.templateId
  );
}
