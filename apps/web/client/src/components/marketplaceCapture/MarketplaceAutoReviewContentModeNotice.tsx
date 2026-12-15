import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  MARKETPLACE_AUTO_REVIEW_EMOTIONS,
  type MarketplaceAutoReviewContentMode,
} from "@shared/marketplaceAutoReview/emotionalDirection";

const CONTENT_MODE_COPY: Record<
  MarketplaceAutoReviewContentMode,
  { title: string; description: string }
> = {
  product_review: {
    title: "โหมดรีวิวสินค้า",
    description: "เล่าประสบการณ์และข้อมูลของสินค้าโดยยึดข้อเท็จจริงที่มี",
  },
  product_inspired: {
    title: "โหมด Content จากสินค้า",
    description:
      "ใช้สินค้าเป็นแรงบันดาลใจในการเล่าเรื่อง โดยไม่จำเป็นต้องรีวิวหรือขายสินค้าโดยตรง",
  },
  tips_knowledge_commerce: {
    title: "โหมด Tips & Knowledge",
    description:
      "เน้นเคล็ดลับหรือความรู้ที่เป็นประโยชน์ แล้วเชื่อมสินค้าเมื่อเกี่ยวข้อง",
  },
  visual_entertainment: {
    title: "Visual Entertainment & Cinematic Shorts",
    description:
      "สร้างเรื่องสั้นจากตัวละคร เหตุการณ์ อารมณ์ และภาพยนตร์ โดยสินค้าเป็นตัวเลือก ไม่ใช้โครงรีวิวหรือบังคับขาย",
  },
  documentary_visual_explainer: {
    title: "Documentary & Visual Explainer",
    description:
      "ค้นคว้าความรู้พร้อมแหล่งอ้างอิง สร้างภาพให้ตรงกับเนื้อหา และมี mascot ตัวเล็กช่วยบรรยาย",
  },
};

export function MarketplaceAutoReviewContentModeNotice(props: {
  contentMode?: MarketplaceAutoReviewContentMode | null;
  tone?: string | null;
}) {
  if (!props.contentMode) return null;
  const copy = CONTENT_MODE_COPY[props.contentMode];
  const tone = props.tone?.trim() ?? "";
  const toneLabel =
    tone === "auto"
      ? "ให้ระบบเลือก"
      : tone === "warm_friendly"
        ? "จริงใจเป็นกันเอง"
        : tone
          ? (MARKETPLACE_AUTO_REVIEW_EMOTIONS.find(
              emotion => emotion.id === tone
            )?.label ?? tone)
          : "ไม่ได้ระบุ";

  return (
    <Card variant="cyan" padding={3}>
      <VStack gap={1}>
        <Heading level={3}>{copy.title}</Heading>
        <Text type="supporting">{copy.description}</Text>
        {props.tone !== undefined ? (
          <Text type="supporting">โทนที่เลือกตอนสร้าง: {toneLabel}</Text>
        ) : null}
      </VStack>
    </Card>
  );
}
