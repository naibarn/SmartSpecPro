import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  MARKETPLACE_AUTO_REVIEW_EMOTIONS,
  type MarketplaceAutoReviewContentMode,
} from "@shared/marketplaceAutoReview/emotionalDirection";
import {
  isMarketplaceAutoReviewVisualStyle,
  marketplaceAutoReviewVisualStyleLabel,
} from "@shared/marketplaceAutoReview/visualStyle";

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
  product_showcase: {
    title: "Product Showcase",
    description:
      "ให้สินค้า สถานที่ หรือสถาปัตยกรรมเป็นจุดสนใจ รวมถึงเล่าการประกอบจากชิ้นส่วนเมื่อข้อมูลอ้างอิงรองรับ เปิดด้วยภาพที่สวยงามและโดดเด่น ใช้เสียงบรรยายได้โดยไม่ต้องมีคนพูดหน้ากล้อง",
  },
};

const STORY_STRUCTURE_LABELS: Record<string, string> = {
  hook_problem_insight_proof_cta: "Hook → ปัญหา → Insight → หลักฐาน → CTA",
  hook_problem_emotion_insight_solution_result_cta:
    "Hook → ปัญหา → อารมณ์ → Insight → วิธีแก้ → ผลลัพธ์ → CTA",
  product_review_situation_problem_try_result_fit:
    "สถานการณ์ → ปัญหา → ทดลองใช้ → ผลลัพธ์ → ความเหมาะสม",
  product_problem_feature_solution_proof_fit:
    "ปัญหา → คุณสมบัติจริง → วิธีช่วย → หลักฐาน → เหมาะกับใคร",
  before_after_bridge: "ก่อน → หลัง → จุดเปลี่ยน",
  pas: "PAS: ปัญหา → ขยายปัญหา → วิธีแก้",
  aida: "AIDA: ดึงความสนใจ → สร้างความสนใจ → ความต้องการ → ลงมือทำ",
  relatable_story: "เรื่องเล่าที่เข้าถึงได้",
  problem_struggle_solution_transformation:
    "ปัญหา → อุปสรรค → วิธีแก้ → การเปลี่ยนแปลง",
  product_sales_direct_feature_demo_proof_fit_cta:
    "จุดเด่นสินค้า → สาธิต → พิสูจน์ → ความเหมาะสม → CTA",
};

function cleanText(...values: unknown[]): string {
  return (
    values
      .find(value => typeof value === "string" && value.trim())
      ?.toString()
      .trim() ?? ""
  );
}

function uniqueText(values: unknown[]): string[] {
  return Array.from(
    new Set(
      values
        .filter((value): value is string => typeof value === "string")
        .map(value => value.trim())
        .filter(Boolean)
    )
  );
}

export function MarketplaceAutoReviewContentModeNotice(props: {
  contentMode?: MarketplaceAutoReviewContentMode | null;
  tone?: string | null;
  storytellingStructure?: string | null;
  visualStyle?: string | null;
  hybridShotPlanning?: boolean;
  shotCount?: number | null;
  storyPlan?: {
    title?: string | null;
    storySummary?: string | null;
    creativeMetadata?: {
      knowledgeTopic?: string | null;
      contentSubTone?: string | null;
      productIntegrationStrategy?: string | null;
      presentationStyle?: string | null;
      creativeFormat?: string | null;
      visualEntertainmentFormat?: string | null;
      narrativeApproach?: string | null;
      narrativePattern?: string | null;
      narrativeDynamics?: string | null;
      hookType?: string | null;
      plotStructure?: string | null;
      narrationMode?: string | null;
      durationSeconds?: number | null;
    } | null;
  } | null;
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
  const storyPlan = props.storyPlan;
  const creativeMetadata = storyPlan?.creativeMetadata;
  const productLinkage = cleanText(creativeMetadata?.productIntegrationStrategy);
  const storyTopic = uniqueText([
    cleanText(storyPlan?.title),
    cleanText(creativeMetadata?.knowledgeTopic)
      ? `หัวข้อความรู้: ${creativeMetadata.knowledgeTopic.trim()}`
      : "",
    cleanText(storyPlan?.storySummary),
  ]).join(" — ");
  const structure = cleanText(props.storytellingStructure);
  const structureLabel = structure
    ? (STORY_STRUCTURE_LABELS[structure] ?? structure.replaceAll("_", " "))
    : "";
  const visualStyleLabel = isMarketplaceAutoReviewVisualStyle(props.visualStyle)
    ? marketplaceAutoReviewVisualStyleLabel(props.visualStyle, "th")
    : "อัตโนมัติ (แนวทางเดิมของระบบ)";
  const storyFormat = uniqueText([
    cleanText(creativeMetadata?.creativeFormat),
    cleanText(creativeMetadata?.visualEntertainmentFormat),
    cleanText(
      creativeMetadata?.presentationStyle === "drama_universe"
        ? "โลกเรื่องแบบซีรีส์ดรามา"
        : creativeMetadata?.presentationStyle
    ),
    cleanText(creativeMetadata?.narrativeApproach),
    structureLabel,
  ]).join(" · ");
  const pacingAndMechanism = uniqueText([
    cleanText(creativeMetadata?.narrativeDynamics)
      ? `จังหวะ: ${creativeMetadata.narrativeDynamics.trim()}`
      : "",
    cleanText(creativeMetadata?.narrativePattern)
      ? `รูปแบบดำเนินเรื่อง: ${creativeMetadata.narrativePattern.trim()}`
      : "",
    cleanText(creativeMetadata?.hookType)
      ? `จุดดึงความสนใจ: ${creativeMetadata.hookType.trim()}`
      : "",
    cleanText(creativeMetadata?.plotStructure)
      ? `กลไกพล็อต: ${creativeMetadata.plotStructure.trim()}`
      : "",
    cleanText(creativeMetadata?.narrationMode)
      ? `วิธีถ่ายทอด: ${creativeMetadata.narrationMode.trim()}`
      : "",
    typeof props.shotCount === "number" && props.shotCount > 0
      ? `${props.shotCount} ฉาก${
          typeof creativeMetadata?.durationSeconds === "number" &&
          creativeMetadata.durationSeconds > 0
            ? ` · ประมาณ ${Math.round(creativeMetadata.durationSeconds / props.shotCount)} วินาทีต่อฉาก (${Math.round(creativeMetadata.durationSeconds)} วินาทีรวม)`
            : ""
        }`
      : "",
  ]).join(" · ");

  return (
    <Card variant="cyan" padding={3}>
      <VStack gap={1}>
        <Heading level={3}>{copy.title}</Heading>
        <Text type="supporting">{copy.description}</Text>
        <Text type="supporting" color="primary">
          <strong>หัวข้อหรือประกายเรื่อง:</strong>{" "}
          {storyTopic || "ยังไม่มีสรุปเรื่องที่บันทึกไว้"}
        </Text>
        <Text type="supporting" color="primary">
          <strong>รูปแบบการเล่าเรื่อง:</strong>{" "}
          {storyFormat || "ระบบกำลังเลือกแนวทางการเล่าเรื่อง"}
        </Text>
        {creativeMetadata?.contentSubTone === "curiosity_product_story" &&
        productLinkage ? (
          <Text type="supporting" color="primary">
            <strong>ความเชื่อมโยงกับสินค้า:</strong> {productLinkage}
          </Text>
        ) : null}
        <Text type="supporting" color="primary">
          <strong>จังหวะและกลไกการเล่าเรื่อง:</strong>{" "}
          {pacingAndMechanism ||
            "ระบบกำลังปรับจังหวะและโครงเรื่องให้เหมาะกับเนื้อหา"}
        </Text>
        {props.visualStyle !== undefined ? (
          <Text type="supporting" color="primary">
            <strong>แนวภาพและเอฟเฟกต์ที่เลือก:</strong> {visualStyleLabel}
          </Text>
        ) : null}
        {props.hybridShotPlanning !== undefined ? (
          <Text type="supporting" color="primary">
            <strong>เพิ่มแอนิเมชันช่วยเล่าเรื่อง:</strong>{" "}
            {props.hybridShotPlanning ? "เปิดใช้" : "ไม่ได้เปิดใช้"}
          </Text>
        ) : null}
        {props.tone !== undefined ? (
          <Text type="supporting">โทนที่เลือกตอนสร้าง: {toneLabel}</Text>
        ) : null}
      </VStack>
    </Card>
  );
}
