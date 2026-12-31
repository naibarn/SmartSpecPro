import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import type { OpeningHook } from "@shared/marketplaceAutoReview/visualHooks";
import { useEffect, useId, useState } from "react";
import { Grid } from "@astryxdesign/core/Grid";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type {
  MarketplaceAutoReviewContentMode,
  MarketplaceAutoReviewTipsSubtone,
} from "@shared/marketplaceAutoReview/emotionalDirection";

const hookMechanismLabels: Record<string, [string, string]> = {
  impossible_world: ["โลกเหนือจริง", "Impossible world"], extreme_action: ["แอ็กชันสุดขั้ว", "Extreme action"],
  luxury_fantasy: ["แฟนตาซีหรูหรา", "Luxury fantasy"], giant_product: ["สินค้าขนาดยักษ์", "Giant product"],
  miniature_world: ["โลกจิ๋ว", "Miniature world"], gravity_break: ["ท้าทายแรงโน้มถ่วง", "Gravity break"],
  time_freeze: ["หยุดเวลา", "Time freeze"], unexpected_pov: ["มุมมองคาดไม่ถึง", "Unexpected viewpoint"],
  macro_reveal: ["เผยภาพระยะใกล้", "Macro reveal"], visual_transformation: ["ภาพเปลี่ยนรูป", "Visual transformation"],
  comedy_chaos: ["ความวุ่นวายชวนขำ", "Comedy chaos"], emotional_surprise: ["อารมณ์เหนือคาด", "Emotional surprise"],
  relatable_pain: ["ปัญหาใกล้ตัว", "Relatable problem"], curiosity_gap: ["ปริศนาชวนติดตาม", "Curiosity gap"],
  satisfying_visual: ["ภาพชวนเพลิน", "Satisfying visual"],
};

export type StagedStoryConceptOption = {
  conceptId: string;
  title: string;
  angle: string;
  storySummary: string;
  dialoguePreview: string;
  storyDraft?: string;
  dialogueDraft?: string;
  openingHook?: OpeningHook;
};

export function StagedStoryConceptPicker(props: {
  options: StagedStoryConceptOption[];
  selectedConceptId?: string | null;
  planRevision: number;
  expectedShotCount?: number | "auto";
  generatedShotCount?: number;
  generationStatus?: "idle" | "generating" | "complete" | "failed";
  disabled?: boolean;
  locale?: "th" | "en";
  contentMode?: MarketplaceAutoReviewContentMode;
  contentSubTone?: MarketplaceAutoReviewTipsSubtone;
  onApply: (option: StagedStoryConceptOption, autoContinue: boolean) => void;
}) {
  const groupId = useId();
  const firstConceptId = props.options[0]?.conceptId ?? "";
  const defaultConceptId = props.options.some(
    option => option.conceptId === props.selectedConceptId
  )
    ? props.selectedConceptId!
    : firstConceptId;
  const [chosenConceptId, setChosenConceptId] = useState(defaultConceptId);
  const [firstFrameEdits, setFirstFrameEdits] = useState<Record<string, string>>({});
  const thai = props.locale !== "en";

  useEffect(() => {
    setChosenConceptId(defaultConceptId);
    setFirstFrameEdits({});
  }, [props.planRevision, props.selectedConceptId, firstConceptId]);

  const chosenConcept = props.options.find(
    option => option.conceptId === chosenConceptId
  );
  const editedFirstFrame = firstFrameEdits[chosenConceptId];
  const currentConceptSelected =
    Boolean(chosenConcept) && chosenConceptId === props.selectedConceptId && editedFirstFrame === undefined;
  const selectedWithEdit = chosenConcept && editedFirstFrame !== undefined && chosenConcept.openingHook
    ? { ...chosenConcept, openingHook: { ...chosenConcept.openingHook, firstFrame: editedFirstFrame.trim() } }
    : chosenConcept;
  const expectedShotLabel =
    typeof props.expectedShotCount === "number"
      ? `${props.expectedShotCount} ช็อต`
      : props.expectedShotCount === "auto"
        ? "ครบทุกช็อตตามแผน"
        : "ครบทุกช็อตตามที่ตั้งไว้";
  const generatedShotProgress =
    typeof props.expectedShotCount === "number"
      ? `${props.generatedShotCount ?? 0}/${props.expectedShotCount}`
      : `${props.generatedShotCount ?? 0}`;
  const isProductInspiredContent = props.contentMode === "product_inspired";
  const isTipsKnowledgeContent =
    props.contentMode === "tips_knowledge_commerce";
  const isCuriosityProductStory =
    props.contentSubTone === "curiosity_product_story";
  const isVisualEntertainmentContent =
    props.contentMode === "visual_entertainment";
  const isDocumentaryVisualExplainerContent =
    props.contentMode === "documentary_visual_explainer";
  const isProductShowcaseContent = props.contentMode === "product_showcase";
  const hasCompleteDrafts = props.options.every(
    option => Boolean(option.storyDraft?.trim() && option.dialogueDraft?.trim())
  );

  if (props.options.length === 0) return null;

  return (
    <section className="mt-3 rounded-lg border-2 border-sky-300 bg-sky-50 p-3 shadow-sm">
      <header className="rounded-md border border-sky-200 bg-white px-3 py-2">
        <p className="text-sm font-bold text-sky-950">
          {isCuriosityProductStory
            ? "เลือกเรื่องชวนรู้และความเชื่อมโยงสินค้า"
            : isTipsKnowledgeContent || isDocumentaryVisualExplainerContent
              ? "เลือกหัวข้อความรู้"
              : isVisualEntertainmentContent
                ? "เลือกแนวคิดภาพยนตร์สั้น"
                : isProductShowcaseContent
                  ? "เลือกแนวทางนำเสนอสินค้า"
                  : "เลือกแนวคิด"} จาก {props.options.length} แบบ เพื่อสร้าง Storyboard
        </p>
        <p className="mt-1 text-xs leading-5 text-slate-700">
          {hasCompleteDrafts
            ? isVisualEntertainmentContent
              ? "ตรวจร่างเรื่องและวิธีเล่าของแต่ละแนวได้ก่อนเลือก"
              : "ตรวจร่างเรื่องและบทพูดฉบับเต็มของแต่ละแนวได้ก่อนเลือก"
            : "ไอเดียบางรายการสร้างไว้ก่อนมีร่างเต็ม ระบบยังแสดงเรื่องย่อและบทพูดตัวอย่างเดิมให้ตรวจได้"}{" "}
          เมื่อยืนยัน ระบบจะสร้าง Storyboard และ Prompt ภาพ/วิดีโอให้อัตโนมัติ
        </p>
      </header>

      <RadioGroup
        value={chosenConceptId}
        onValueChange={setChosenConceptId}
        aria-label={
          isCuriosityProductStory
            ? "เลือกหนึ่งเรื่องชวนรู้"
            : isProductInspiredContent ||
                isVisualEntertainmentContent ||
                isDocumentaryVisualExplainerContent ||
                isProductShowcaseContent
              ? "เลือกหนึ่งไอเดียคอนเทนต์"
              : isTipsKnowledgeContent
                ? "เลือกหนึ่งหัวข้อความรู้"
                : "เลือกหนึ่งแนวคิดรีวิว"
        }
        className="mt-3"
        disabled={props.disabled || props.generationStatus === "generating"}
      >
        <Grid columns={{ minWidth: 240, max: 3 }} gap={2}>
          {props.options.map((option, index) => {
            const selected = chosenConceptId === option.conceptId;
            const recommended = index === 0;
            const optionId = `${groupId}-concept-${index}`;
            return (
              <label
                key={option.conceptId}
                htmlFor={optionId}
                className={`relative flex cursor-pointer flex-col rounded-lg bg-white p-3 transition-colors ${
                  selected
                    ? "border-2 border-sky-600 bg-sky-50 ring-2 ring-sky-300 shadow-sm"
                    : "border border-slate-300 hover:border-sky-400 hover:bg-sky-50/70"
                } ${props.disabled || props.generationStatus === "generating" ? "cursor-not-allowed opacity-70" : ""}`}
              >
                <span className="flex items-start gap-2">
                  <RadioGroupItem
                    id={optionId}
                    value={option.conceptId}
                    aria-label={`เลือกแนวคิด ${index + 1}: ${option.title}`}
                    className="mt-0.5 shrink-0"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-950">
                        {index + 1}. {option.title}
                      </span>
                      {recommended ? (
                        <span className="rounded-full border border-sky-300 bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                          แนวคิดแนะนำ · ค่าเริ่มต้น
                        </span>
                      ) : null}
                      {selected ? (
                        <span className="rounded-full bg-sky-700 px-2 py-0.5 text-[10px] font-bold text-white">
                          เลือกอยู่
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-1 block text-xs font-semibold text-slate-800">
                      {isCuriosityProductStory ? (
                        <>
                          <strong>{thai ? "ความเชื่อมโยงกับสินค้า: " : "Product link: "}</strong>
                          {option.angle}
                        </>
                      ) : (
                        option.angle
                      )}
                    </span>
                  </span>
                </span>
                {option.openingHook ? (
                  <Text as="span" type="supporting">
                    <strong>{thai ? "ภาพเปิด" : "Opening hook"}: </strong>
                    {option.openingHook.customName || hookMechanismLabels[option.openingHook.mechanism]?.[thai ? 0 : 1] || option.openingHook.mechanism} · {option.openingHook.resolvedIntensity}
                    {([ [thai ? "เฟรมแรก" : "First frame", option.openingHook.firstFrame],
                      [thai ? "เหตุการณ์" : "Tension", option.openingHook.tension],
                      [thai ? "เบาะแส" : "First clue", option.openingHook.firstClue],
                      [thai ? "จุดเฉลย" : "Payoff", option.openingHook.payoff],
                      [thai ? "ความเชื่อมโยง" : "Subject link", option.openingHook.subjectLink],
                      [thai ? "เหตุผล" : "Why it fits", option.openingHook.reason] ] as const).map(([label, value]) => (
                      <Text as="span" type="supporting" key={label}><br /><strong>{label}: </strong>{value}</Text>
                    ))}
                  </Text>
                ) : null}
                <span className="mt-2 block text-xs leading-5 text-slate-700">
                  {option.storySummary}
                </span>
                <span className="mt-3 block max-h-56 overflow-y-auto rounded-md border border-slate-300 bg-slate-50 p-2.5">
                  <span className="block text-xs font-bold text-slate-900">
                    {option.storyDraft ? "ร่างเรื่องตั้งแต่ต้นจนจบ" : "เรื่องย่อ"}
                  </span>
                  <span className="mt-1.5 block whitespace-pre-wrap text-xs leading-5 text-slate-700">
                    {option.storyDraft || option.storySummary}
                  </span>
                </span>
                <span className="mt-2 block max-h-56 overflow-y-auto rounded-md border border-slate-300 bg-white p-2.5">
                  <span className="block text-xs font-bold text-slate-900">
                    {isVisualEntertainmentContent
                      ? option.dialogueDraft ? "บทพูด/เสียงบรรยาย หรือแนวทางเล่าด้วยภาพ" : "ตัวอย่างบทพูด/แนวทางการเล่า"
                      : option.dialogueDraft ? "บทพูดฉบับร่าง" : "ตัวอย่างบทพูด"}
                  </span>
                  <span className="mt-1.5 block whitespace-pre-wrap text-xs leading-5 text-slate-700">
                    {option.dialogueDraft || option.dialoguePreview}
                  </span>
                </span>
              </label>
            );
          })}
        </Grid>
      </RadioGroup>

      {chosenConcept?.openingHook ? (
        <TextArea
          label={thai ? "แก้คำบรรยายเฟรมแรก" : "Edit the first-frame description"}
          value={editedFirstFrame ?? chosenConcept.openingHook.firstFrame}
          maxLength={300}
          isDisabled={props.disabled || props.generationStatus === "generating"}
          onChange={value => setFirstFrameEdits(previous => ({ ...previous, [chosenConceptId]: value }))}
        />
      ) : null}
      {props.generationStatus === "generating" ? (
        <p
          role="status"
          aria-live="polite"
          className="mt-3 rounded-md border-2 border-amber-400 bg-amber-50 px-3 py-3 text-sm font-semibold text-amber-950"
        >
          กำลังร่างเนื้อหา Storyboard {expectedShotLabel} — กรุณารอจนระบบทำครบทุกช็อต
          สถานะจะเปลี่ยนเมื่อเนื้อหาพร้อมให้ตรวจ
        </p>
      ) : null}
      {props.generationStatus === "complete" ? (
        <p
          role="status"
          aria-live="polite"
          className="mt-3 rounded-md border-2 border-emerald-500 bg-emerald-50 px-3 py-3 text-sm font-semibold text-emerald-950"
        >
          ร่างเนื้อหาครบ {generatedShotProgress} ช็อตแล้ว
          ตรวจเนื้อหาและบทพูดด้านล่างก่อนยืนยันขั้นตอนถัดไป
        </p>
      ) : null}
      {props.generationStatus === "failed" ? (
        <p
          role="alert"
          className="mt-3 rounded-md border-2 border-red-400 bg-red-50 px-3 py-3 text-sm font-semibold text-red-950"
        >
          งานก่อนหน้าหยุดระหว่างสร้าง Storyboard แต่แนวคิดที่บันทึกไว้ยังเลือกและเริ่มต่อได้
        </p>
      ) : null}

      {chosenConcept && !currentConceptSelected ? (
        <footer className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={props.disabled || props.generationStatus === "generating" || !selectedWithEdit?.openingHook?.firstFrame && editedFirstFrame !== undefined}
            onClick={() => selectedWithEdit && props.onApply(selectedWithEdit, true)}
          >
            {props.generationStatus === "generating"
              ? "กำลังทำ Storyboard และ Prompt..."
              : "ยืนยันแนวคิดและทำต่ออัตโนมัติ"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={props.disabled || props.generationStatus === "generating" || !selectedWithEdit?.openingHook?.firstFrame && editedFirstFrame !== undefined}
            onClick={() => selectedWithEdit && props.onApply(selectedWithEdit, false)}
          >
            ทำ Storyboard แล้วตรวจเอง
          </Button>
        </footer>
      ) : null}
    </section>
  );
}
