import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { Slider } from "@astryxdesign/core/Slider";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  MARKETPLACE_AUTO_REVIEW_EMOTIONS,
  normalizeEmotionalDirectionConfig,
  type MarketplaceAutoReviewEmotionalDirectionConfig,
} from "@shared/marketplaceAutoReview/emotionalDirection";

const emotionOptions = [
  { type: "section" as const, title: "ล้างค่า", options: [{ value: "inherit", label: "ใช้ทิศทางอัตโนมัติ" }] },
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

export function MarketplaceAutoReviewSceneEmotionOverride(props: {
  currentEmotion?: string;
  value?: MarketplaceAutoReviewEmotionalDirectionConfig;
  isDisabled?: boolean;
  onSave: (value: MarketplaceAutoReviewEmotionalDirectionConfig | null) => void;
}) {
  const [draft, setDraft] = useState<MarketplaceAutoReviewEmotionalDirectionConfig | undefined>(props.value);
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    setDraft(props.value);
    setChanged(false);
  }, [props.value]);

  const currentEmotion = MARKETPLACE_AUTO_REVIEW_EMOTIONS.find(item => item.id === props.currentEmotion);
  const primaryValue = draft?.primaryEmotion ?? "inherit";
  const intensityValue = typeof draft?.intensity === "number" ? "custom" : "auto";
  const patch = (update: Partial<MarketplaceAutoReviewEmotionalDirectionConfig>) => {
    setDraft(current => ({ ...(current ?? {}), ...update }));
    setChanged(true);
  };

  return (
    <VStack gap={2}>
      <Text type="supporting">
        ทิศทางปัจจุบัน: {currentEmotion?.label ?? "ตามโครงเรื่อง"} · ปรับเฉพาะฉากนี้ได้โดยไม่เปลี่ยนค่าทั้งคลิป
      </Text>
      <Selector
        label="อารมณ์ฉาก (ไม่บังคับ)"
        value={primaryValue}
        options={emotionOptions}
        hasSearch
        presentation="adaptive"
        onChange={value => {
          if (value === "inherit") {
            const next = { ...(draft ?? {}) };
            delete next.primaryEmotion;
            setDraft(Object.keys(next).length ? next : undefined);
          } else {
            setDraft(current => ({ ...(current ?? {}), primaryEmotion: value as MarketplaceAutoReviewEmotionalDirectionConfig["primaryEmotion"] }));
          }
          setChanged(true);
        }}
      />
      <Selector
        label="ความเข้มข้นของฉาก"
        value={intensityValue}
        options={[{ value: "auto", label: "Auto" }, { value: "custom", label: "กำหนดเอง" }]}
        onChange={value => patch({ intensity: value === "custom" ? (typeof draft?.intensity === "number" ? draft.intensity : 50) : undefined })}
      />
      {typeof draft?.intensity === "number" ? (
        <Slider
          label="ระดับความเข้มข้น"
          description="คำแนะนำด้านการแสดงออก ไม่ใช่คะแนนคุณภาพ"
          value={draft.intensity}
          min={0}
          max={100}
          step={1}
          valueDisplay="text"
          formatValue={value => `${value}%`}
          onChange={value => typeof value === "number" && patch({ intensity: value })}
        />
      ) : null}
      {changed ? (
        <Button
          label="บันทึกทิศทางฉาก"
          variant="secondary"
          isDisabled={props.isDisabled}
          onClick={() => props.onSave(normalizeEmotionalDirectionConfig(draft) ?? null)}
        />
      ) : null}
    </VStack>
  );
}
