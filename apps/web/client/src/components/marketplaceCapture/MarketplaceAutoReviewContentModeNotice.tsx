import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import {
  MetadataList,
  MetadataListItem,
} from "@astryxdesign/core/MetadataList";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  MARKETPLACE_AUTO_REVIEW_EMOTIONS,
  type MarketplaceAutoReviewContentMode,
} from "@shared/marketplaceAutoReview/emotionalDirection";
import {
  getDocumentaryKnowledgeDomainLabel,
  getDocumentaryKnowledgeFormatLabel,
} from "@shared/marketplaceAutoReview/documentaryVisualExplainer";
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
  product_field_demo_proof_fit_cta:
    "ผลที่เห็น → สถานการณ์ → สินค้าและชิ้นส่วน → วิธีใช้ → ทดสอบหน้างาน → ความเหมาะสม → CTA",
};

const VISUAL_CREATIVE_FORMAT_LABELS: Record<string, string> = {
  "Surreal Comedy": "ตลกเหนือจริง",
  "Absurd Storytelling": "การเล่าเรื่องไร้เหตุผล",
  "Sci-fi Comedy": "ตลกไซไฟ",
  "Fantasy Adventure": "ผจญภัยแฟนตาซี",
  "Everyday Fantasy": "แฟนตาซีในชีวิตประจำวัน",
  "Culture Clash": "ความต่างทางวัฒนธรรม",
  "Character Contrast Comedy": "ตลกจากความต่างของตัวละคร",
  "Unexpected Ending": "ตอนจบเหนือความคาดหมาย",
  "Wholesome Comedy": "ตลกอบอุ่นหัวใจ",
  "Recurring Character Series": "ซีรีส์ตัวละครต่อเนื่อง",
  "Narrator-driven Comedy": "ตลกเล่าผ่านผู้บรรยาย",
  "Custom AI-generated Format": "รูปแบบใหม่ที่ AI สร้าง",
};

const VISUAL_NARRATIVE_DYNAMIC_LABELS: Record<string, string> = {
  "Unexpected Hook": "เปิดเรื่องเหนือคาด",
  "Curiosity Gap": "เว้นปริศนาให้อยากรู้ต่อ",
  "Character Contrast": "ความต่างของตัวละคร",
  "Incongruity Comedy": "มุกจากความไม่เข้ากัน",
  "Escalating Events": "เหตุการณ์ทวีความเข้มข้น",
  "Running Gag": "มุกต่อเนื่อง",
  "Unexpected Reveal": "เฉลยเหนือคาด",
  "Plot Reversal": "พลิกทิศทางเรื่อง",
  "Emotional Shift": "เปลี่ยนอารมณ์",
  "Narrative Surprise": "จุดพลิกผันน่าประหลาดใจ",
  "Visual Payoff": "คลี่คลายด้วยภาพ",
  "Comic Payoff": "มุกส่งท้าย",
  "Optional Cliffhanger": "ทิ้งปมได้ตามเหมาะสม",
  "Series Continuation": "เล่าต่อเป็นตอน",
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

function legacyVisualCreationInputDetails(
  value: string
): { label: string; value: string }[] | null {
  const markers = [
    { key: "topic", text: "Optional story topic or premise:" },
    {
      key: "formats",
      text: "Selected creative format constraints (use only these formats):",
    },
    {
      key: "dynamics",
      text: "Selected narrative dynamics constraints (use only these devices):",
    },
    {
      key: "guidance",
      text: "Additional open-ended creative guidance:",
    },
  ] as const;
  const found = markers
    .map(marker => ({ ...marker, index: value.indexOf(marker.text) }))
    .filter(marker => marker.index >= 0)
    .sort((left, right) => left.index - right.index);
  if (found.length === 0) return null;

  const details: { label: string; value: string }[] = [];
  const prefix = value.slice(0, found[0].index).trim();
  if (prefix) details.push({ label: "คำแนะนำเพิ่มเติม", value: prefix });

  let trailingIdeaGuidance = "";
  for (const [index, marker] of found.entries()) {
    const start = marker.index + marker.text.length;
    const end = found[index + 1]?.index ?? value.length;
    const section = value.slice(start, end).trim();
    if (!section) continue;

    if (marker.key === "topic") {
      details.push({
        label: "หัวข้อหรือประกายเรื่องที่ใช้เริ่มงาน",
        value: section,
      });
    } else if (marker.key === "formats") {
      const [selectedLine, ...remainingLines] = section.split(/\r?\n/);
      details.push({
        label: "รูปแบบการเล่าที่เลือก",
        value: (selectedLine ?? "")
          .split(",")
          .map(format => format.trim())
          .filter(Boolean)
          .map(format => VISUAL_CREATIVE_FORMAT_LABELS[format] ?? format)
          .join(" · "),
      });
      trailingIdeaGuidance = remainingLines.join("\n").trim();
    } else if (marker.key === "dynamics") {
      const [selectedLine, ...remainingLines] = section.split(/\r?\n/);
      details.push({
        label: "จังหวะเรื่องที่เลือก",
        value: (selectedLine ?? "")
          .split(",")
          .map(dynamic => dynamic.trim())
          .filter(Boolean)
          .map(dynamic => VISUAL_NARRATIVE_DYNAMIC_LABELS[dynamic] ?? dynamic)
          .join(" · "),
      });
      trailingIdeaGuidance = [
        trailingIdeaGuidance,
        remainingLines.join("\n").trim(),
      ]
        .filter(Boolean)
        .join("\n");
    } else {
      details.push({ label: "คำแนะนำเพิ่มเติม", value: section });
    }
  }

  if (
    trailingIdeaGuidance &&
    !found.some(marker => marker.key === "guidance")
  ) {
    details.push({
      label: "รายละเอียดจากไอเดียที่เลือก",
      value: trailingIdeaGuidance,
    });
  }
  return details.filter(detail => detail.value).length > 0 ? details : null;
}

function legacyDocumentaryCreationInputDetails(
  value: string
): { label: string; value: string }[] | null {
  const marker = "DOCUMENTARY_RESEARCH_CONTEXT_JSON:";
  const contextLine = value
    .split(/\r?\n/)
    .find(line => line.trimStart().startsWith(marker));
  if (!contextLine) return null;

  let context: Record<string, unknown>;
  try {
    context = JSON.parse(
      contextLine.slice(contextLine.indexOf(marker) + marker.length).trim()
    ) as Record<string, unknown>;
  } catch {
    return null;
  }

  const guidanceLine = (label: string) => {
    const prefix = `${label}:`;
    return (
      value
        .split(/\r?\n/)
        .find(line => line.trimStart().startsWith(prefix))
        ?.trimStart()
        .slice(prefix.length)
        .trim() ?? ""
    );
  };
  const topic = cleanText(context.topic, guidanceLine("Selected research idea"));
  const researchContext = cleanText(
    context.researchScope,
    guidanceLine("Research context")
  );
  const knowledgeFormat = cleanText(
    context.knowledgeFormat,
    guidanceLine("Knowledge format")
  );
  const knowledgeDomain = cleanText(
    context.knowledgeDomain,
    guidanceLine("Knowledge area")
  );
  const details = [
    ...(topic
      ? [{ label: "หัวข้อหรือไอเดียที่ใช้เริ่มงาน", value: topic }]
      : []),
    ...(researchContext
      ? [{ label: "บริบทการค้นคว้า", value: researchContext }]
      : []),
    ...(knowledgeFormat
      ? [
          {
            label: "รูปแบบความรู้ที่เลือก",
            value: getDocumentaryKnowledgeFormatLabel(knowledgeFormat),
          },
        ]
      : []),
    ...(knowledgeDomain
      ? [
          {
            label: "หมวดความรู้ที่เลือก",
            value: getDocumentaryKnowledgeDomainLabel(knowledgeDomain),
          },
        ]
      : []),
  ];
  return details.length > 0 ? details : null;
}

export function MarketplaceAutoReviewContentModeNotice(props: {
  contentMode?: MarketplaceAutoReviewContentMode | null;
  tone?: string | null;
  storytellingStructure?: string | null;
  visualStyle?: string | null;
  hybridShotPlanning?: boolean;
  shotCount?: number | null;
  creationInputs?: {
    topic?: string | null;
    researchContext?: string | null;
    knowledgeFormats?: string[] | null;
    knowledgeDomains?: string[] | null;
    mascot?: string | null;
    creativeFormats?: string[] | null;
    narrativeDynamics?: string[] | null;
    additionalGuidance?: string | null;
    selectedIdeaGuidance?: string | null;
  } | null;
  additionalIdeaGuidance?: string | null;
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
  const creationInputs = props.creationInputs;
  const legacyIdeaGuidance = cleanText(props.additionalIdeaGuidance);
  const creationInputDetails = creationInputs
    ? props.contentMode === "visual_entertainment"
      ? [
          {
            label: "หัวข้อหรือประกายเรื่องที่ใช้เริ่มงาน",
            value: cleanText(creationInputs.topic) || "ไม่ได้ระบุ",
          },
          {
            label: "รูปแบบการเล่าที่เลือก",
            value:
              uniqueText(creationInputs.creativeFormats ?? [])
                .map(format => VISUAL_CREATIVE_FORMAT_LABELS[format] ?? format)
                .join(" · ") ||
              "ไม่ได้เลือก — ให้ AI เลือก",
          },
          {
            label: "จังหวะเรื่องที่เลือก",
            value:
              uniqueText(creationInputs.narrativeDynamics ?? [])
                .map(dynamic => VISUAL_NARRATIVE_DYNAMIC_LABELS[dynamic] ?? dynamic)
                .join(" · ") ||
              "ไม่ได้เลือก — ให้ AI เลือก",
          },
          {
            label: "คำแนะนำเพิ่มเติม",
            value: cleanText(creationInputs.additionalGuidance) || "ไม่ได้ระบุ",
          },
          ...(cleanText(creationInputs.selectedIdeaGuidance)
            ? [
                {
                  label: "รายละเอียดจากไอเดียที่เลือก",
                  value: cleanText(creationInputs.selectedIdeaGuidance),
                },
              ]
            : []),
        ]
      : [
          {
            label: "หัวข้อหรือคำถามที่ใช้เริ่มงาน",
            value: cleanText(creationInputs.topic) || "ไม่ได้ระบุ",
          },
          {
            label: "บริบทการค้นคว้า",
            value: cleanText(creationInputs.researchContext) || "ไม่ได้ระบุ",
          },
          {
            label: "รูปแบบความรู้ที่เลือก",
            value:
              uniqueText(creationInputs.knowledgeFormats ?? [])
                .map(getDocumentaryKnowledgeFormatLabel)
                .join(" · ") ||
              "ไม่ได้เลือก",
          },
          {
            label: "หมวดความรู้ที่เลือก",
            value:
              uniqueText(creationInputs.knowledgeDomains ?? [])
                .map(getDocumentaryKnowledgeDomainLabel)
                .join(" · ") ||
              "ไม่ได้เลือก",
          },
          {
            label: "Mascot ผู้ช่วยภาพ",
            value:
              cleanText(creationInputs.mascot) === "auto"
                ? "ให้ AI สร้างให้เหมาะกับเรื่อง"
                : cleanText(creationInputs.mascot) || "ไม่ได้ระบุ",
          },
        ]
    : legacyIdeaGuidance
      ? props.contentMode === "visual_entertainment"
        ? legacyVisualCreationInputDetails(legacyIdeaGuidance) ?? [
            {
              label: "ข้อมูลตั้งต้น",
              value: "งานนี้ไม่มีข้อมูลตัวเลือกแยกฟิลด์ที่บันทึกไว้",
            },
          ]
        : props.contentMode === "documentary_visual_explainer"
          ? legacyDocumentaryCreationInputDetails(legacyIdeaGuidance) ?? [
              {
                label: "ข้อมูลตั้งต้น",
                value: "งานนี้ไม่มีข้อมูลตัวเลือกแยกฟิลด์ที่บันทึกไว้",
              },
            ]
          : [
              {
                label: "ข้อมูลตั้งต้น",
                value: "งานนี้ไม่มีข้อมูลตัวเลือกแยกฟิลด์ที่บันทึกไว้",
              },
            ]
    : null;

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
        {creationInputDetails ? (
          <MetadataList
            title="ตัวเลือกและข้อมูลที่ให้ตอนสร้างงาน"
            columns="single"
            label={{ position: "top" }}
          >
            {creationInputDetails.map(item => (
              <MetadataListItem key={item.label} label={item.label}>
                {item.value}
              </MetadataListItem>
            ))}
          </MetadataList>
        ) : null}
      </VStack>
    </Card>
  );
}
