import { Selector, type SelectorOptionData } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { editorialFinishIds } from "@shared/marketplaceAutoReview/editorialTitles";
import {
  storyOverlays,
  readOverlayPreset,
  type StoryOverlay,
} from "@shared/marketplaceAutoReview/storyOverlays";

import {
  directedStyles,
  directedStyleIds,
  directedStyleSchema,
  styleLabel,
} from "@shared/marketplaceAutoReview/animationStyles";

function overlaySection(title: string, presets: StoryOverlay[]) {
  return {
    type: "section" as const,
    title: `${title} · ไม่ใช้เครดิต AI`,
    options: presets.map(value => ({
      value,
      label: storyOverlays[value].label,
    })),
  };
}

const animationStyleOptions = [
  overlaySection("เปิดคลิป", [
    "quiz",
    "countdown",
    "comic",
    "flip",
    "stack",
    "doodle",
  ]),
  overlaySection("รีวิวสินค้า", [
    "pointer",
    "exploded",
    "ticket",
    "measure",
    "checklist",
  ]),
  overlaySection("หน้าจอและบทพูด", [
    "click",
    "terminal",
    "pixel",
    "sms",
    "speaker",
  ]),
  overlaySection("เล่าด้วยข้อมูล", ["timeline", "route", "equation", "gauge"]),
  overlaySection("กราฟิกเคลื่อนไหว", ["liquid", "wire", "orbit", "bloom"]),
  {
    type: "section" as const,
    title: "เติมคำสั่งสำหรับ AI · ภาพตัวอย่างแนวทาง",
    options: directedStyleIds.map(value => ({
      value,
      label: directedStyles[value].label,
    })),
  },
];

function sampleUrl(style: string) {
  const key =
    readOverlayPreset(style) ??
    editorialFinishIds.find(id => id === style) ??
    directedStyleSchema.safeParse(style).data;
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
          props.onChange(
            value,
            directedStyles[value as keyof typeof directedStyles]?.direction
          )
        }
      />
      {sample ? (
        <>
          <img
            src={sample}
            alt={`ตัวอย่าง ${styleLabel(style) ?? style}`}
            style={{
              width: "100%",
              aspectRatio: "8 / 3",
              borderRadius: "var(--radius-element)",
            }}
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
