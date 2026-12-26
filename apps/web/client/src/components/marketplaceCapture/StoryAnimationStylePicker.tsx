import { Selector, type SelectorOptionData } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { editorialFinishIds } from "@shared/marketplaceAutoReview/editorialTitles";
import {
  storyOverlays,
  readOverlayPreset,
  type StoryOverlay,
} from "@shared/marketplaceAutoReview/storyOverlays";

const animationStyles = {
  "ไตเติลหรู · 8 ธีม": {
    sample: "champagne",
    direction: "ใช้ kinetic_typography เลือกวลีสั้นจากช็อตทีละวลีเพื่อเทียบไตเติล 8 ธีม",
  },
  "แชต iMessage": {
    sample: "imessage",
    direction: "แสดงบทสนทนาแบบ iMessage ทีละข้อความ มีจุดกำลังพิมพ์และสถานะอ่านแล้ว",
  },
  "แชต WhatsApp": { sample: "whatsapp", direction: "แสดงบทสนทนาแบบ WhatsApp ทีละข้อความพร้อมเด้งเบา ๆ" },
  การ์ดจุดเด่น: { sample: "cards", direction: "เลื่อนการ์ดจุดเด่นเข้ามาทีละใบ" },
  ขั้นตอน: { sample: "steps", direction: "เผยขั้นตอนตามลำดับ เน้นขั้นตอนปัจจุบัน" },
  ก่อนและหลัง: { sample: "compare", direction: "เลื่อนเปิดข้อมูลเปรียบเทียบก่อนและหลัง" },
  คำสำคัญ: { sample: "keywords", direction: "เน้นคำสำคัญทีละคำตามจังหวะเสียงพูด" },
  คำรีวิว: { sample: "review", direction: "เฟดประโยครีวิวพร้อมเน้นวลีสำคัญ" },
  การ์ดปิดท้าย: { sample: "end", direction: "เผยข้อความปิดท้ายแบบเรียบหรู" },
  แผนผัง: { sample: "flow", direction: "ลากเส้นเชื่อมประเด็นตามลำดับ" },
  กราฟ: { sample: "chart", direction: "แสดงกราฟจากตัวเลขในบทพูดเท่านั้น" },
  ประกายแสง: { sample: "particles", direction: "ให้ประกายแสงลอยรอบข้อความ" },
  วงแสง: { sample: "sphere", direction: "ให้วงแสงเต้นเบา ๆ เน้นข้อความ" },
};

function overlaySection(title: string, presets: StoryOverlay[]) {
  return {
    type: "section" as const,
    title: `${title} · ไม่ใช้เครดิต AI`,
    options: presets.map(value => ({ value, label: storyOverlays[value].label })),
  };
}

const animationStyleOptions = [
  overlaySection("เปิดคลิป", ["quiz", "countdown", "comic", "flip", "stack", "doodle"]),
  overlaySection("รีวิวสินค้า", ["pointer", "exploded", "ticket", "measure", "checklist"]),
  overlaySection("หน้าจอและบทพูด", ["click", "terminal", "pixel", "sms", "speaker"]),
  overlaySection("เล่าด้วยข้อมูล", ["timeline", "route", "equation", "gauge"]),
  overlaySection("กราฟิกเคลื่อนไหว", ["liquid", "wire", "orbit", "bloom"]),
  {
    type: "section" as const,
    title: "เติมคำสั่งสำหรับ AI · ภาพตัวอย่างแนวทาง",
    options: Object.keys(animationStyles).map(value => ({ value, label: value })),
  },
];

function sampleUrl(style: string) {
  const key =
    readOverlayPreset(style) ??
    editorialFinishIds.find(id => id === style) ??
    animationStyles[style as keyof typeof animationStyles]?.sample;
  return key ? `/images/story-animations/${key}.webp` : undefined;
}

export function renderAnimationOption({ value, label }: SelectorOptionData) {
  return (
    <>
      <img
        src={sampleUrl(value)}
        alt=""
        decoding="async"
        style={{
          width: "min(40%, calc(var(--spacing-4) * 9))",
          aspectRatio: "8 / 3",
          flexShrink: 0,
          borderRadius: "var(--radius-element)",
        }}
      />
      <Text type="label" color="primary">
        {label}
      </Text>
    </>
  );
}

export function StoryAnimationStylePicker(props: {
  value?: string;
  disabled: boolean;
  onChange: (style: string, direction?: string) => void;
}) {
  const style = props.value ?? "";
  const preset = readOverlayPreset(style);
  const sample = sampleUrl(style);
  return (
    <>
      <Selector
        label="รูปแบบ Animation"
        placeholder="ดูตัวอย่างและเลือกรูปแบบ"
        hasSearch
        searchPlaceholder="ค้นหารูปแบบ"
        emptySearchText="ไม่พบรูปแบบที่ค้นหา"
        value={style}
        options={animationStyleOptions}
        renderOption={renderAnimationOption}
        isDisabled={props.disabled}
        onChange={value =>
          props.onChange(value, animationStyles[value as keyof typeof animationStyles]?.direction)
        }
      />
      {sample ? (
        <>
          <img
            src={sample}
            alt={`ตัวอย่าง ${preset ? storyOverlays[preset].label : style}`}
            style={{ width: "100%", aspectRatio: "8 / 3", borderRadius: "var(--radius-element)" }}
          />
          <Text type="supporting" color="secondary">
            {preset
              ? "ภาพตัวอย่าง ใช้ข้อความของคุณด้านล่างเพื่อดูภาพเคลื่อนไหวจริง"
              : "ภาพตัวอย่างแนวทาง ผลที่ AI สร้างอาจต่างจากภาพนี้"}
          </Text>
        </>
      ) : null}
    </>
  );
}
