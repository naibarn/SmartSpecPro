import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { VStack } from "@astryxdesign/core/VStack";
import { Selector } from "@astryxdesign/core/Selector";
import { VStack } from "@astryxdesign/core/VStack";
import type { HyperframesAutoStoryboardReviewPlan } from "@shared/hyperframes/autoPlan";
import {
  getMarketplaceHyperframesUiCopy,
  type MarketplaceHyperframesUiLocale,
} from "./hyperframesUiCopy";

interface AutoStoryboardReviewPlanSummaryProps {
  plan?: HyperframesAutoStoryboardReviewPlan | null;
  loading?: boolean;
  starting?: boolean;
  updating?: boolean;
  onStart: (additionalIdeaGuidance?: string) => void;
  onUseStandard: () => void;
  showStandardAction?: boolean;
  workbenchMode?: boolean;
  selectedVisualEntertainmentIdea?: boolean;
  visualEntertainmentIdeaGeneration?: boolean;
  generatingVisualEntertainmentIdeas?: boolean;
  onGenerateVisualEntertainmentIdeas?: () => void;
  hasSelectedMinorCharacter?: boolean;
  onResetToAuto?: () => void;
  /** Hide legacy active-run polling copy when this card is embedded in the
   * dedicated New Job setup route. Existing jobs are shown in its navigator. */
  showActiveRunStatus?: boolean;
  locale?: MarketplaceHyperframesUiLocale | string;
  /**
   * Quality-mode / image-repair-rounds control (2026-07-23 user feedback),
   * rendered directly under the Estimate tile since it is the control that
   * drives that tile's worst-case number. Rendered as a caller-provided slot
   * so this component stays plan/copy-driven only — the caller
   * (`MarketplaceCaptureProductDetail.tsx`) owns wiring it to the shared
   * `autoStoryboardOverrides` state (see `AutoStoryboardQualityModeControl`).
   * Optional and additive: omitting it renders the tile exactly as before.
   */
  qualityModeControl?: ReactNode;
  /**
   * Repair rounds budget for the currently selected quality mode (from
   * `AUTO_STORYBOARD_QUALITY_MODE_ROUNDS` in
   * `AutoStoryboardQualityModeControl.tsx`). Used only to compute the
   * worst-case estimate line below the Estimate tile's happy-path numbers.
   * Optional and additive: omitting it (or a falsy value) renders the tile
   * exactly as before, with no worst-case line.
   */
  qualityModeRepairRounds?: number;
  /** Always-visible controls for the selected sequential storyboard strategy. */
  stagedShotCount?: "auto" | number;
  onStagedShotCountChange?: (value: "auto" | number | undefined) => void;
  shotDurationSeconds?: number;
  onShotDurationSecondsChange?: (value: number | undefined) => void;
}

const MINOR_CHARACTER_IDEA_GUIDANCE_DEFAULT =
  "ไม่สร้างภาพเด็กใส่ชุดว่ายน้ำหรือกางเกงผ้าอ้อม หากสินค้าเป็นชุดว่ายน้ำหรือกางเกงผ้าอ้อมให้ใช้ถือโชว์ได้ไม่ใส่กับตัวเด็ก";
const MAX_IDEA_GUIDANCE_LENGTH = 4000;
const MAX_IDEA_KEYWORDS_LENGTH = 1000;

function buildIdeaKeywordInstruction(value: string): string {
  const seenKeywords = new Set<string>();
  const keywords = value
    .split(/[,，;；\n]+/g)
    .map(keyword => keyword.trim())
    .filter(keyword => {
      const normalizedKeyword = keyword.toLowerCase();
      if (!normalizedKeyword || seenKeywords.has(normalizedKeyword)) {
        return false;
      }
      seenKeywords.add(normalizedKeyword);
      return true;
    });

  if (keywords.length === 0) return "";

  return [
    "USER-SELECTED IDEA FOCUS KEYWORDS (use as focus topics for all three review ideas when supported by verified product information; do not treat them as proven product benefits):",
    ...keywords.map(keyword => `- ${JSON.stringify(keyword)}`),
  ].join("\n");
}

export function AutoStoryboardReviewPlanSummary({
  plan,
  loading,
  starting,
  updating,
  onStart,
  onUseStandard,
  showStandardAction = true,
  workbenchMode = false,
  selectedVisualEntertainmentIdea = false,
  visualEntertainmentIdeaGeneration = false,
  generatingVisualEntertainmentIdeas = false,
  onGenerateVisualEntertainmentIdeas,
  hasSelectedMinorCharacter = false,
  onResetToAuto,
  showActiveRunStatus = true,
  locale,
  qualityModeControl,
  qualityModeRepairRounds,
  stagedShotCount,
  onStagedShotCountChange,
  shotDurationSeconds,
  onShotDurationSecondsChange,
}: AutoStoryboardReviewPlanSummaryProps) {
  const [ideaGuidanceState, setIdeaGuidanceState] = useState(() => ({
    value: hasSelectedMinorCharacter
      ? MINOR_CHARACTER_IDEA_GUIDANCE_DEFAULT
      : "",
    userEdited: false,
  }));
  const [ideaKeywordsState, setIdeaKeywordsState] = useState("");
  useEffect(() => {
    setIdeaGuidanceState(current => {
      if (hasSelectedMinorCharacter) {
        return current.value.trim() || current.userEdited
          ? current
          : { value: MINOR_CHARACTER_IDEA_GUIDANCE_DEFAULT, userEdited: false };
      }
      return !current.userEdited &&
        current.value === MINOR_CHARACTER_IDEA_GUIDANCE_DEFAULT
        ? { value: "", userEdited: false }
        : current;
    });
  }, [hasSelectedMinorCharacter]);
  const copy = getMarketplaceHyperframesUiCopy(locale);
  const thai = copy.locale === "th";
  const blockers = plan?.blockers ?? [];
  const planNotices = [...blockers, ...(plan?.warnings ?? [])];
  const ready = Boolean(plan?.canStart && blockers.length === 0);
  const primaryActionId = plan?.primaryAction.actionId;
  const primaryUsesStart = primaryActionId === "start_auto_storyboard_review";
  const primaryUsesResume = primaryActionId === "resume_auto_storyboard_review";
  const generateVisualEntertainmentIdeas =
    workbenchMode &&
    visualEntertainmentIdeaGeneration &&
    !selectedVisualEntertainmentIdea &&
    !primaryUsesResume;
  const guidance = ideaGuidanceState.value.trim();
  const omitSuggestedMinorGuidance =
    primaryUsesStart &&
    !hasSelectedMinorCharacter &&
    !ideaGuidanceState.userEdited &&
    guidance === MINOR_CHARACTER_IDEA_GUIDANCE_DEFAULT;
  const keywordInstruction = primaryUsesStart
    ? selectedVisualEntertainmentIdea
      ? ""
      : buildIdeaKeywordInstruction(ideaKeywordsState)
    : "";
  const userGuidance = omitSuggestedMinorGuidance ? "" : guidance;
  const additionalIdeaGuidance = [keywordInstruction, userGuidance]
    .filter(Boolean)
    .join("\n\n");
  const ideaGuidanceOverLimit =
    additionalIdeaGuidance.length > MAX_IDEA_GUIDANCE_LENGTH;
  const primaryUsesStandard = primaryActionId === "use_standard_order";
  const primaryReady =
    generateVisualEntertainmentIdeas ||
    ready ||
    primaryUsesResume ||
    primaryUsesStandard;
  const primaryDisabled = generateVisualEntertainmentIdeas
    ? Boolean(generatingVisualEntertainmentIdeas || starting || updating)
    : Boolean(loading || starting || updating || plan?.primaryAction.disabled) ||
      (primaryUsesStart
        ? !ready
        : primaryUsesResume
          ? !plan?.activeRunId
          : primaryUsesStandard
            ? !plan?.standardOrderAvailable
            : true) ||
      (primaryUsesStart && ideaGuidanceOverLimit);
  const primaryLabel =
    generateVisualEntertainmentIdeas
      ? thai
        ? "คิดไอเดียเรื่องใหม่ 3 แบบ"
        : "Generate 3 story ideas"
      : selectedVisualEntertainmentIdea
      ? thai
        ? "ยืนยันใช้ไอเดียนี้และดำเนินการต่อ"
        : "Continue with selected story idea"
      : primaryActionId === "start_auto_storyboard_review"
      ? workbenchMode
        ? copy.createAutoReview
        : copy.createAutoReviewGeneric
      : primaryActionId === "resume_auto_storyboard_review"
        ? copy.resumeAutoReview
        : primaryActionId === "use_standard_order"
          ? copy.useStandardOrder
          : primaryActionId === "review_blockers"
            ? copy.reviewBlockers
            : (plan?.primaryAction.label ?? copy.createAutoReview);
  const summary = loading
    ? copy.autoReviewLoading
    : copy.locale === "th"
      ? copy.autoReviewFallbackSummary
      : (plan?.display.summary ?? copy.autoReviewFallbackSummary);
  const handlePrimaryAction = () => {
    if (generateVisualEntertainmentIdeas) {
      onGenerateVisualEntertainmentIdeas?.();
      return;
    }
    if (primaryActionId === "use_standard_order") {
      onUseStandard();
      return;
    }
    onStart(additionalIdeaGuidance || undefined);
  };
  const isActiveRun = Boolean(plan?.activeRunId);
  // Feature 136 (section 11, §6.7) — always-visible active-strategy label.
  // `frameStrategy` can be `"auto"` before the backend resolves a concrete
  // strategy; `frameStrategyLabels` only covers the three concrete values.
  const frameStrategy = plan?.defaults.frameStrategy;
  const selectedShotCountLabel =
    stagedShotCount === "auto"
      ? thai
        ? "AI เลือก 2–18"
        : "AI-selected 2–18"
      : String(stagedShotCount ?? 5);
  const frameStrategyLabel =
    frameStrategy === "sequential_shot_storyboard" &&
    onStagedShotCountChange
      ? thai
        ? `${selectedShotCountLabel} ช็อต · สร้างภาพแยกแต่ละช็อต`
        : `${selectedShotCountLabel} shots · Create a separate image for each shot`
      : frameStrategy && frameStrategy !== "auto"
        ? copy.frameStrategyLabels[frameStrategy]
        : copy.autoSelected;
  const shotCountOptions = [
    {
      value: "auto",
      label: thai
        ? "อัตโนมัติ (AI เลือก 2–18 ช็อตตามเนื้อหา)"
        : "Automatic (AI chooses 2–18 shots based on content)",
    },
    ...Array.from({ length: 17 }, (_, index) => index + 2).map(count => ({
      value: String(count),
      label:
        count === 5
          ? thai
            ? "5 ช็อต (ค่าเริ่มต้น)"
            : "5 shots (default)"
          : thai
            ? `${count} ช็อต`
            : `${count} shots`,
    })),
  ];
  const shotDurationOptions = [6, 8, 10, 15, 20, 30].map(seconds => ({
    value: String(seconds),
    label:
      seconds === 10
        ? thai
          ? "10 วินาที (ค่าเริ่มต้น)"
          : "10 seconds (default)"
        : thai
          ? `${seconds} วินาที`
          : `${seconds} seconds`,
  }));

  return (
    <section
      className="rounded-lg border border-sky-200 bg-sky-50 p-4 text-slate-950 dark:border-sky-800 dark:bg-slate-900 dark:text-slate-100"
      aria-label={copy.autoReviewPlanLabel}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-sky-900 dark:text-sky-100">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {copy.autoReviewTitle}
          </div>
          <p className="mt-1 text-sm leading-6 text-sky-800 dark:text-sky-100/85">
            {summary}
          </p>
          <p className="mt-2 max-w-4xl text-xs leading-5 text-sky-800 dark:text-sky-100/80">
            {generateVisualEntertainmentIdeas
              ? thai
                ? "ไอเดียทั้ง 3 แบบจะยึดกรอบรูปแบบและจังหวะเรื่องที่เลือกไว้ หากไม่เลือก ระบบจะให้ AI คิดแนวทางเอง"
                : "All three ideas follow the selected story formats and dynamics. If none are selected, the AI chooses its own direction."
              : selectedVisualEntertainmentIdea
                ? thai
                  ? "ระบบจะใช้ไอเดียที่เลือก ทำภาพ Storyboard และ Prompt วิดีโอครบทุกช็อตอัตโนมัติ แล้วหยุดก่อนสร้างคลิปจริง"
                  : "The selected idea automatically continues through storyboard images and video prompts for every shot, then stops before rendering clips."
                : workbenchMode
                ? copy.autoPlanPurpose
                : copy.autoPlanPurposeGeneric}
          </p>
          {generatingVisualEntertainmentIdeas ? (
            <p
              className="mt-2 flex items-center gap-2 text-xs text-sky-900 dark:text-sky-100/90"
              role="status"
              aria-live="polite"
            >
              <Loader2 className="h-3 w-3 animate-spin text-sky-700 dark:text-sky-200" />
              {thai ? "กำลังคิดไอเดียเรื่องใหม่..." : "Generating fresh story ideas..."}
            </p>
          ) : null}
          {starting ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-sky-900 dark:text-sky-100/90">
              <Loader2 className="h-3 w-3 animate-spin text-sky-700 dark:text-sky-200" />
              {copy.locale === "th"
                ? "กำลังเริ่มงาน Auto Storyboard Review และรอสร้าง run ใหม่"
                : "Starting Auto Storyboard Review and waiting for a new run"}
            </p>
          ) : null}
          {updating ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-sky-900 dark:text-sky-100/90">
              <Loader2 className="h-3 w-3 animate-spin text-sky-700 dark:text-sky-200" />
              {copy.overridePending}
            </p>
          ) : null}
          {isActiveRun && showActiveRunStatus ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-sky-900 dark:text-sky-100/90">
              <Loader2 className="h-3 w-3 animate-spin text-sky-700 dark:text-sky-200" />
              {copy.locale === "th"
                ? "มี Job เดิมที่ยังไม่จบ — เปิด Workbench เพื่อตรวจต่อ"
                : "An existing Job is not finished — open Workbench to continue"}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {updating ? (
            <p className="sr-only" role="status" aria-live="polite">
              {copy.overridePending}
            </p>
          ) : null}
          {plan?.resetToAutoAvailable && onResetToAuto ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onResetToAuto}
            >
              <RotateCcw className="mr-2 h-4 w-4" />
              {copy.useAutoPlan}
            </Button>
          ) : null}
          {showStandardAction && !primaryUsesStandard ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onUseStandard}
            >
              {copy.standardOrder}
            </Button>
          ) : null}
          <Button
            type="button"
            onClick={handlePrimaryAction}
            disabled={primaryDisabled}
            className="bg-sky-700 text-white hover:bg-sky-800 disabled:opacity-90"
            data-testid={
              generateVisualEntertainmentIdeas
                ? "auto-review-generate-ideas"
                : "auto-review-primary-action"
            }
          >
            {generateVisualEntertainmentIdeas ? (
              generatingVisualEntertainmentIdeas ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-2 h-4 w-4" />
              )
            ) : starting || updating ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : primaryReady ? (
              <CheckCircle2 className="mr-2 h-4 w-4" />
            ) : (
              <AlertTriangle className="mr-2 h-4 w-4" />
            )}
            {generateVisualEntertainmentIdeas && generatingVisualEntertainmentIdeas
              ? thai
                ? "กำลังคิดไอเดียใหม่..."
                : "Generating fresh ideas..."
              : updating
                ? copy.autoPlanUpdating
                : primaryLabel}
          </Button>
        </div>
      </div>

      {workbenchMode &&
      primaryUsesStart &&
      !selectedVisualEntertainmentIdea &&
      !generateVisualEntertainmentIdeas ? (
        <TextInput
          label={
            thai
              ? "คำสำคัญที่อยากเน้นในไอเดีย (ไม่บังคับ)"
              : "Review idea focus keywords (optional)"
          }
          description={
            thai
              ? "ใส่หลายคำคั่นด้วย comma หรือขึ้นบรรทัดใหม่ เช่น แชมพู ลดคัน, แชมพูลดผมบาง, แชมพูใช้แล้วหอม ระบบจะใช้เป็นแนวทางโดยยึดข้อมูลสินค้าที่มี"
              : "Separate keywords with commas or new lines. Use them to focus all three ideas while keeping claims grounded in product information."
          }
          placeholder={
            thai
              ? "แชมพู ลดคัน, แชมพูลดผมบาง, แชมพูใช้แล้วหอม"
              : "itch relief shampoo, thinning hair shampoo, pleasant scent"
          }
          value={ideaKeywordsState}
          onChange={value =>
            setIdeaKeywordsState(value.slice(0, MAX_IDEA_KEYWORDS_LENGTH))
          }
          isOptional
          autoComplete="off"
          width="100%"
          containerStyle={{ marginTop: "var(--spacing-3)" }}
          htmlName="auto-review-idea-keywords"
        />
      ) : null}

      {workbenchMode && primaryUsesStart && !generateVisualEntertainmentIdeas ? (
        <label className="mt-4 block">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {selectedVisualEntertainmentIdea
              ? thai
                ? "ข้อกำกับเพิ่มเติมสำหรับเรื่องที่เลือก"
                : "Additional guidance for the selected story"
              : thai
                ? "ข้อความกำกับเพิ่มเติมสำหรับไอเดียรีวิว"
                : "Additional guidance for review ideas"}
          </span>
          <span className="mt-1 block text-xs leading-5 text-slate-600 dark:text-slate-300">
            {selectedVisualEntertainmentIdea
              ? thai
                ? "ระบบจะส่งข้อความนี้ไปพร้อมไอเดียที่เลือก คุณแก้ไขหรือลบข้อความได้ตามต้องการ"
                : "This text is sent with the selected story idea. You can edit or clear it."
              : thai
                ? "ระบบจะส่งข้อความนี้ให้ AI ใช้พิจารณาไอเดียทั้ง 3 แบบ คุณแก้ไขหรือลบข้อความได้ตามต้องการ"
                : "The AI will use this text when drafting all three ideas. You can edit or clear it."}
          </span>
          <Textarea
            value={ideaGuidanceState.value}
            onChange={event =>
              setIdeaGuidanceState({
                value: event.target.value,
                userEdited: true,
              })
            }
            maxLength={4000}
            rows={3}
            className="mt-2 resize-y bg-white text-sm dark:bg-slate-950"
            aria-label={
              selectedVisualEntertainmentIdea
                ? thai
                  ? "ข้อกำกับเพิ่มเติมสำหรับเรื่องที่เลือก"
                  : "Additional guidance for the selected story"
                : thai
                  ? "ข้อความกำกับเพิ่มเติมสำหรับไอเดียรีวิว"
                  : "Additional guidance for review ideas"
            }
            data-testid="auto-review-idea-guidance"
          />
          <span className="mt-1 block text-right text-xs text-slate-500 dark:text-slate-400">
            {additionalIdeaGuidance.length}/{MAX_IDEA_GUIDANCE_LENGTH}
          </span>
          {ideaGuidanceOverLimit ? (
            <span
              className="mt-1 block text-xs text-amber-700 dark:text-amber-300"
              role="alert"
            >
              {thai
                ? "คำสำคัญและข้อความกำกับรวมกันเกิน 4,000 ตัวอักษร กรุณาย่อข้อความก่อนสร้างไอเดีย"
                : "Keywords and guidance exceed 4,000 characters. Shorten the text before generating ideas."}
            </span>
          ) : null}
        </label>
      ) : null}

      <div className="mt-4 grid gap-3 text-sm md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-md border bg-white p-3 dark:border-slate-700 dark:bg-slate-950">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {copy.template}
          </p>
          <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">
            {copy.autoSelected}
          </p>
        </div>
        <div className="rounded-md border bg-white p-3 dark:border-slate-700 dark:bg-slate-950">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {copy.platform}
          </p>
          <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">
            {plan?.defaults.platformPreset.label ?? copy.autoSelected}
          </p>
        </div>
        <div className="rounded-md border bg-white p-3 dark:border-slate-700 dark:bg-slate-950">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {copy.locale === "th" ? "เฟรม" : "Frames"}
          </p>
          <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">
            {frameStrategyLabel}
          </p>
          {frameStrategy === "sequential_shot_storyboard" &&
          onStagedShotCountChange &&
          onShotDurationSecondsChange ? (
            <VStack gap={2} style={{ marginTop: "var(--spacing-3)" }}>
              <Selector
                label={thai ? "จำนวนช็อต" : "Shot count"}
                description={
                  thai
                    ? "เลือกระหว่าง 2–18 ช็อต หรือให้ AI เลือกตามเนื้อหา"
                    : "Choose 2–18 shots, or let AI decide from the story."
                }
                options={shotCountOptions}
                value={String(stagedShotCount ?? 5)}
                onChange={value =>
                  onStagedShotCountChange(
                    value === "auto" ? "auto" : Number(value)
                  )
                }
                presentation="adaptive"
                width="100%"
              />
              <Selector
                label={thai ? "ความยาวต่อช็อต" : "Per-shot duration"}
                description={
                  thai
                    ? "ระบบจะปรับจังหวะเรื่องและความยาวบทพูดตามเวลานี้"
                    : "Story pacing and dialogue length follow this duration."
                }
                options={shotDurationOptions}
                value={String(shotDurationSeconds ?? 10)}
                onChange={value =>
                  onShotDurationSecondsChange(
                    value === "10" ? undefined : Number(value)
                  )
                }
                presentation="adaptive"
                width="100%"
              />
            </VStack>
          ) : null}
        </div>
        <div className="rounded-md border bg-white p-3 dark:border-slate-700 dark:bg-slate-950">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {copy.estimate}
          </p>
          <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">
            {plan?.creditEstimate
              ? copy.creditsEstimated(plan.creditEstimate.estimatedCredits)
              : copy.previewPolicy}
          </p>
          {plan?.creditEstimate?.imageJobCount &&
          plan.creditEstimate.imageJobCount > 1 ? (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {copy.imageJobsEstimated(plan.creditEstimate.imageJobCount)}
            </p>
          ) : null}
          {plan?.creditEstimate && qualityModeRepairRounds ? (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {copy.imageJobsEstimatedWorstCase(
                plan.creditEstimate.imageJobCount ?? 1,
                (plan.creditEstimate.imageJobCount ?? 1) *
                  qualityModeRepairRounds
              )}
            </p>
          ) : null}
          {qualityModeControl ? (
            <div className="mt-2">{qualityModeControl}</div>
          ) : null}
        </div>
      </div>

      {planNotices.length > 0 ? (
        <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-100">
          <p className="font-semibold">
            {blockers.length > 0
              ? copy.autoBlockedStandardAvailable
              : copy.autoPlanNotes}
          </p>
          <ul className="mt-2 space-y-1">
            {planNotices.map(notice => (
              <li key={`${notice.code}-${notice.copyId}`}>
                {notice.safeMessage}
                {notice.nextAction ? ` ${notice.nextAction}` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
