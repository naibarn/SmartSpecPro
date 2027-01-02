import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronDown,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  CircleCheck,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Video,
  X,
} from "lucide-react";
import {
  AuthenticatedMediaImage,
  AuthenticatedMediaVideo,
} from "@/components/media/AuthenticatedMediaImage";
import { Button } from "@astryxdesign/core/Button";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { HStack } from "@astryxdesign/core/HStack";
import {
  MetadataList,
  MetadataListItem,
} from "@astryxdesign/core/MetadataList";
import { Token } from "@astryxdesign/core/Token";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  MARKETPLACE_AUTO_CONTINUATION_STAGES,
  marketplaceAutoContinuationStageLabel,
} from "@shared/marketplaceAutoReview/autoContinuationPresentation";
import { isMarketplaceAutoReviewRunAwaitingUserInput } from "@/lib/marketplaceAutoReviewRunPolling";
import {
  MARKETPLACE_AUTO_REVIEW_EMOTIONS,
  getMarketplaceAutoReviewEmotionLabelForMode,
  resolveMarketplaceAutoReviewContentMode,
  type MarketplaceAutoReviewContentMode,
} from "@shared/marketplaceAutoReview/emotionalDirection";
import {
  getDocumentaryKnowledgeDomainLabel,
  getDocumentaryKnowledgeFormatLabel,
} from "@shared/marketplaceAutoReview/documentaryVisualExplainer";
import { getAutoReviewCreativePreset } from "@shared/hyperframes/autoReviewCreativePresets";
import { useMarketplaceAutoReviewVideoPoster } from "./useMarketplaceAutoReviewVideoPoster";

export type MarketplaceAutoReviewJobSummary = Record<string, any>;

interface MarketplaceAutoReviewJobNavigatorProps {
  runs: MarketplaceAutoReviewJobSummary[];
  selectedRunId?: string | null;
  loading?: boolean;
  error?: string | null;
  productId?: string;
  productName?: string;
  productOptions?: { productId: string; productName: string | null }[];
  onScheduledOnlyChange?: (scheduledOnly: boolean) => void;
  selectedProductFilter?: string;
  onProductFilterChange?: (productId: string) => void;
  allProducts?: boolean;
  /** Use the light Marketplace treatment for the full job-history page. */
  appearance?: "dark" | "light";
  /** Use a larger product image in the full job-history listing. */
  largeProductThumbnails?: boolean;
  setupMode?: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onOpenRun: (runId: string) => void;
  /** Open job links in a separate tab, preserving the current navigator state. */
  openRunsInNewTab?: boolean;
  onCreateNew: () => void;
  /** Refresh the source run data once after a media URL fails to load. */
  onMediaLoadError?: () => void;
  onLoadMore?: () => void;
  /** Delete one job. Omit to hide the affordance entirely (read-only mounts).
   *  Dependent rows cascade server-side; already-generated media stays in the
   *  user's Media library. */
  onDeleteRun?: (runId: string) => void;
  /** Run id currently being deleted, for the row's spinner. */
  deletingRunId?: string | null;
  /** Mark an unposted or scheduled review video as manually posted. */
  onMarkVideoManuallyPosted?: (
    runId: string,
    videoKind: "combined" | "split_screen"
  ) => void;
  /** Run/video key currently being marked as manually posted. */
  markingManualPostKey?: string | null;
  className?: string;
}

function text(...values: unknown[]): string {
  return (
    values
      .find(value => typeof value === "string" && value.trim())
      ?.toString()
      .trim() ?? ""
  );
}

function runContentModePresentation(run: MarketplaceAutoReviewJobSummary): {
  mode: MarketplaceAutoReviewContentMode;
  label: string;
  color: "purple" | "cyan" | "green";
} {
  const metadata =
    run.metadataJson && typeof run.metadataJson === "object"
      ? run.metadataJson
      : {};
  const referenceAnchors =
    metadata.referenceAnchors && typeof metadata.referenceAnchors === "object"
      ? metadata.referenceAnchors
      : {};
  const mode = resolveMarketplaceAutoReviewContentMode({
    contentMode: referenceAnchors.contentMode,
    legacyEmotionalDirection: referenceAnchors.emotionalDirection,
  });
  switch (mode) {
    case "product_inspired":
      return { mode, label: "โหมด Content จากสินค้า", color: "cyan" };
    case "tips_knowledge_commerce":
      return { mode, label: "โหมด Tips & Knowledge", color: "green" };
    case "visual_entertainment":
      return { mode, label: "Visual Entertainment", color: "cyan" };
    case "documentary_visual_explainer":
      return { mode, label: "Documentary & Visual Explainer", color: "green" };
    case "product_showcase":
      return { mode, label: "Product Showcase", color: "purple" };
    default:
      return { mode, label: "โหมดรีวิวสินค้า", color: "purple" };
  }
}

function runTonePresentation(run: MarketplaceAutoReviewJobSummary): {
  label: string;
  color: "blue" | "gray";
} {
  const metadata =
    run.metadataJson && typeof run.metadataJson === "object"
      ? run.metadataJson
      : {};
  const referenceAnchors =
    metadata.referenceAnchors && typeof metadata.referenceAnchors === "object"
      ? metadata.referenceAnchors
      : {};
  const emotionalDirection =
    referenceAnchors.emotionalDirection &&
    typeof referenceAnchors.emotionalDirection === "object"
      ? referenceAnchors.emotionalDirection
      : {};
  const tone =
    typeof emotionalDirection.primaryEmotion === "string"
      ? emotionalDirection.primaryEmotion
      : typeof referenceAnchors.reviewTone === "string"
        ? referenceAnchors.reviewTone
        : "";
  const contentMode = runContentModePresentation(run).mode;

  if (tone === "auto") {
    return {
      label: contentMode === "visual_entertainment" ? "โทนเรื่อง: ให้ AI เลือก" : "โทน: ให้ระบบเลือก",
      color: "gray",
    };
  }
  if (!tone) {
    return {
      label: contentMode === "visual_entertainment" ? "โทนเรื่อง: ให้ AI เลือก" : "โทน: ไม่ได้ระบุ",
      color: "gray",
    };
  }

  if (contentMode === "visual_entertainment") {
    const storyToneLabel = getMarketplaceAutoReviewEmotionLabelForMode(
      tone,
      contentMode,
    );
    return {
      label: storyToneLabel ? `โทนอารมณ์: ${storyToneLabel}` : "โทนเรื่อง: ให้ AI เลือก",
      color: storyToneLabel ? "blue" : "gray",
    };
  }

  const toneLabel =
    tone === "warm_friendly"
      ? "จริงใจเป็นกันเอง"
      : MARKETPLACE_AUTO_REVIEW_EMOTIONS.find(emotion => emotion.id === tone)
          ?.label ?? tone;
  return { label: `โทน: ${toneLabel}`, color: "blue" };
}

function runCreationDetails(
  run: MarketplaceAutoReviewJobSummary
): { label: string; value: string }[] {
  const metadata =
    run.metadataJson && typeof run.metadataJson === "object"
      ? run.metadataJson
      : {};
  const anchors =
    metadata.referenceAnchors && typeof metadata.referenceAnchors === "object"
      ? metadata.referenceAnchors
      : {};
  const details: { label: string; value: string }[] = [];
  const add = (label: string, value: unknown) => {
    if (typeof value === "string" && value.trim()) {
      details.push({ label, value: value.trim() });
    }
  };

  const creationInputs =
    anchors.creationInputs && typeof anchors.creationInputs === "object"
      ? anchors.creationInputs
      : null;
  if (creationInputs) {
    const creationMode = runContentModePresentation(run).mode;
    if (creationMode === "visual_entertainment") {
      add("หัวข้อหรือประกายเรื่อง", creationInputs.topic);
      if (Array.isArray(creationInputs.creativeFormats)) {
        details.push({
          label: "รูปแบบการเล่าที่เลือก",
          value: creationInputs.creativeFormats.length
            ? creationInputs.creativeFormats.join(" · ")
            : "ไม่ได้เลือก — ให้ AI เลือก",
        });
      }
      if (Array.isArray(creationInputs.narrativeDynamics)) {
        details.push({
          label: "จังหวะเรื่องที่เลือก",
          value: creationInputs.narrativeDynamics.length
            ? creationInputs.narrativeDynamics.join(" · ")
            : "ไม่ได้เลือก — ให้ AI เลือก",
        });
      }
      add("คำแนะนำเพิ่มเติม", creationInputs.additionalGuidance);
      add("รายละเอียดจากไอเดียที่เลือก", creationInputs.selectedIdeaGuidance);
    } else {
      add("หัวข้อ/คำถาม", creationInputs.topic);
      add("บริบทการค้นคว้า", creationInputs.researchContext);
    }
    if (
      Array.isArray(creationInputs.knowledgeFormats) &&
      creationInputs.knowledgeFormats.length > 0
    ) {
      details.push({
        label: "รูปแบบความรู้",
        value: creationInputs.knowledgeFormats
          .map((format: unknown) =>
            getDocumentaryKnowledgeFormatLabel(String(format))
          )
          .join(" · "),
      });
    }
    if (
      Array.isArray(creationInputs.knowledgeDomains) &&
      creationInputs.knowledgeDomains.length > 0
    ) {
      details.push({
        label: "หมวดความรู้",
        value: creationInputs.knowledgeDomains
          .map((domain: unknown) =>
            getDocumentaryKnowledgeDomainLabel(String(domain))
          )
          .join(" · "),
      });
    }
    add(
      "Mascot ผู้ช่วยภาพ",
      creationInputs.mascot === "auto"
        ? "ให้ AI สร้างให้เหมาะกับเรื่อง"
        : creationInputs.mascot
    );
  }

  add(
    "กลุ่มผู้ชม",
    anchors.targetAudience ?? anchors.tipsKnowledge?.targetAudience
  );
  add(
    "รูปแบบ",
    anchors.reviewFormat === "drama_tie_in"
      ? "เชื่อมโยงซีรีส์"
      : anchors.reviewFormat
  );
  const visualStyleLabels: Record<string, string> = {
    supernatural: "เหนือจริง",
    magic: "เวทมนตร์",
    futuristic: "โลกอนาคต",
    graphic_explainer: "กราฟิกอธิบาย",
  };
  add(
    "แนวภาพ",
    typeof anchors.visualStyle === "string"
      ? visualStyleLabels[anchors.visualStyle] ?? anchors.visualStyle
      : undefined
  );
  add(
    "โครงเรื่อง",
    typeof anchors.storytellingStructure === "string"
      ? anchors.storytellingStructure === "product_field_demo_proof_fit_cta"
        ? "ผลที่เห็น → สถานการณ์ → สินค้าและชิ้นส่วน → วิธีใช้ → ทดสอบหน้างาน → ความเหมาะสม → CTA"
        : anchors.storytellingStructure.replaceAll("_", " ")
      : undefined
  );
  const characterModeLabels: Record<string, string> = {
    product_only: "เน้นสินค้า ไม่มีผู้พูด",
    hands_only: "เห็นเฉพาะมือ",
    described_character: "ตัวละครตามคำบรรยาย",
    uploaded_reference: "ใช้ภาพอ้างอิงตัวละคร",
  };
  add(
    "ตัวละคร/ผู้พูด",
    typeof anchors.characterMode === "string"
      ? characterModeLabels[anchors.characterMode] ?? anchors.characterMode
      : undefined
  );
  add("รายละเอียดตัวละคร", anchors.characterBrief);
  if (
    Array.isArray(anchors.creativePresets) &&
    anchors.creativePresets.length > 0
  ) {
    const presetLabels = anchors.creativePresets
      .map((selection: { presetId?: unknown }) =>
        typeof selection?.presetId === "string"
          ? getAutoReviewCreativePreset(selection.presetId)?.thaiLabel ??
            selection.presetId
          : ""
      )
      .filter(Boolean);
    if (presetLabels.length > 0) {
      details.push({
        label: "แนวทางที่เลือก",
        value: presetLabels.join(" · "),
      });
    }
  }
  const productDemoLabels: Record<string, string> = {
    auto: "ให้ระบบเลือก",
    required: "ต้องแสดงการใช้สินค้า",
    none: "ไม่เน้นการสาธิตสินค้า",
  };
  add(
    "การสาธิตสินค้า",
    typeof anchors.productDemoMode === "string"
      ? productDemoLabels[anchors.productDemoMode] ?? anchors.productDemoMode
      : undefined
  );
  if (typeof anchors.excludePromotionalContent === "boolean") {
    details.push({
      label: "หลีกเลี่ยงเนื้อหาโปรโมต",
      value: anchors.excludePromotionalContent ? "ใช่" : "ไม่",
    });
  }
  if (typeof anchors.shotCount === "number" || anchors.shotCount === "auto") {
    details.push({
      label: "จำนวนช็อต",
      value:
        anchors.shotCount === "auto" ? "ให้ระบบเลือก" : String(anchors.shotCount),
    });
  }
  if (typeof anchors.shotDurationSeconds === "number") {
    details.push({
      label: "ความยาวต่อช็อต",
      value: `${anchors.shotDurationSeconds} วินาที`,
    });
  }

  return details;
}

function runTimestamp(run: MarketplaceAutoReviewJobSummary): number {
  const value = run.updatedAt ?? run.createdAt;
  const timestamp =
    value instanceof Date
      ? value.getTime()
      : typeof value === "number"
        ? value
        : Date.parse(String(value ?? ""));
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function facebookScheduleLabel(value: unknown): string | null {
  const date = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
  return date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" }).format(date)
    : null;
}

function facebookVideoTimeLabel(
  status: unknown,
  publishedAt: unknown,
  scheduledAt: unknown
): string {
  const isPublished = String(status) === "published";
  const timestamp = facebookScheduleLabel(isPublished ? publishedAt : scheduledAt);
  if (!timestamp || (!isPublished && String(status) !== "scheduled")) return "";
  return ` · ${isPublished ? "โพสต์เมื่อ" : "ตั้งเวลาโพสต์"} ${timestamp}`;
}

function facebookPublicationLabel(status: unknown): string {
  switch (String(status ?? "")) {
    case "published": return "โพสต์แล้ว";
    case "scheduled": return "ตั้งเวลาแล้ว";
    case "queued":
    case "preflight":
    case "processing":
    case "uploading":
    case "ready":
    case "upload_complete":
    case "token_check":
    case "publish_requested":
    case "reconciling": return "กำลังโพสต์";
    case "failed": return "โพสต์ไม่สำเร็จ";
    case "needs_user_action":
    case "needs_connection": return "ต้องดำเนินการ";
    default: return "ยังไม่โพสต์";
  }
}

const MANUALLY_MARKABLE_VIDEO_STATES = new Set([
  "scheduled",
  "not_published",
  "not_posted",
  "draft",
  "failed",
  "needs_user_action",
  "needs_connection",
  "cancelled",
  "canceled",
]);

function facebookPublicationTone(status: unknown, isLight: boolean): string {
  switch (String(status ?? "")) {
    case "published": return "border-emerald-200 bg-emerald-50 text-emerald-800";
    case "scheduled": return "border-violet-200 bg-violet-50 text-violet-800";
    case "queued":
    case "preflight":
    case "processing":
    case "uploading":
    case "ready":
    case "upload_complete":
    case "token_check":
    case "publish_requested":
    case "reconciling": return "border-sky-200 bg-sky-50 text-sky-800";
    case "failed":
    case "needs_user_action":
    case "needs_connection": return "border-red-200 bg-red-50 text-red-800";
    default: return isLight
      ? "border-slate-200 bg-slate-100 text-slate-600"
      : "border-white/10 bg-white/5 text-slate-400";
  }
}

function hasScheduledFacebookPost(
  run: MarketplaceAutoReviewJobSummary
): boolean {
  const progress = run.facebookPublicationProgress;
  if (!progress) return run.facebookPublishStatus === "scheduled";
  return (
    progress.video === "scheduled" ||
    progress.splitScreenVideo === "scheduled" ||
    progress.photos?.some(
      (photo: { status?: unknown }) => photo.status === "scheduled"
    ) === true
  );
}

export function sortMarketplaceAutoReviewRunsNewestFirst(
  runs: MarketplaceAutoReviewJobSummary[]
): MarketplaceAutoReviewJobSummary[] {
  return [...runs].sort((left, right) => {
    const timestampDelta = runTimestamp(right) - runTimestamp(left);
    if (timestampDelta !== 0) return timestampDelta;

    // Keep the ordering deterministic when old rows have no timestamp or the
    // provider returned the same timestamp for multiple jobs.
    return text(right.id, right.productionRunId).localeCompare(
      text(left.id, left.productionRunId)
    );
  });
}

function isStagedRun(run: MarketplaceAutoReviewJobSummary): boolean {
  return (
    text(
      run.metadataJson?.planningArchitecture,
      run.planningArchitecture,
      run.apiProjection?.metadataJson?.planningArchitecture
    ) === "staged_two_skill_v2"
  );
}

function autoContinuation(run: MarketplaceAutoReviewJobSummary) {
  const value = run.metadataJson?.autoContinuation;
  if (
    !value ||
    !["running", "paused_error", "completed"].includes(text(value.status))
  ) {
    return null;
  }
  return value as {
    status: "running" | "paused_error" | "completed";
    stage: string;
    waitingFor?: "wardrobe_reference_approval";
    waitingShotIds?: number[];
    waitingOnShotIds?: number[];
    safeMessage?: string;
    nextAction?: string;
    updatedAt?: string;
    failedAt?: string;
  };
}

function currentStageStatus(run: MarketplaceAutoReviewJobSummary): string {
  const currentStage = text(run.currentStage);
  const stage = Array.isArray(run.stages)
    ? run.stages.find((item: any) => text(item?.stageKey) === currentStage)
    : null;
  return text(stage?.status, run.statusDetail?.status);
}

function statusDetailState(run: MarketplaceAutoReviewJobSummary): string {
  return text(
    run.statusDetail?.state,
    run.apiProjection?.statusDetail?.state,
    run.metadataJson?.statusDetail?.state
  );
}

function isWaitingForUser(run: MarketplaceAutoReviewJobSummary): boolean {
  if (isMarketplaceAutoReviewRunAwaitingUserInput(run)) return true;
  if (!isStagedRun(run)) return false;
  if (["blocked_needs_user", "blocked", "qa_pending"].includes(text(run.status))) {
    return true;
  }
  const stageStatus = currentStageStatus(run);
  const detailState = statusDetailState(run);
  return (
    ["blocked_needs_user", "blocked", "qa_pending"].includes(stageStatus) ||
    detailState.includes("awaiting_")
  );
}

function stagedProgress(run: MarketplaceAutoReviewJobSummary) {
  const progress = run.metadataJson?.stagedProgress;
  if (!progress || typeof progress !== "object") return null;
  const total = Number(progress.totalShots);
  if (!Number.isFinite(total) || total <= 0) return null;
  return {
    total,
    imagePromptsReady: Number(progress.imagePromptsReady) || 0,
    imageArtifactsReady: Number(progress.imageArtifactsReady) || 0,
    imageTasksInFlight: Number(progress.imageTasksInFlight) || 0,
    videoPromptsReady: Number(progress.videoPromptsReady) || 0,
    videoArtifactsReady: Number(progress.videoArtifactsReady) || 0,
    videoTasksInFlight: Number(progress.videoTasksInFlight) || 0,
    missingVideoShotIds: Array.isArray(progress.missingVideoShotIds)
      ? progress.missingVideoShotIds
          .map((shotId: unknown) => Number(shotId))
          .filter(
            (shotId: number) => Number.isSafeInteger(shotId) && shotId > 0
          )
      : [],
  };
}

function hasMissingShotVideo(run: MarketplaceAutoReviewJobSummary): boolean {
  const progress = stagedProgress(run);
  return Boolean(
    progress &&
    (progress.videoArtifactsReady < progress.total ||
      progress.missingVideoShotIds.length > 0)
  );
}

function hasCombinedVideo(run: MarketplaceAutoReviewJobSummary): boolean {
  return Boolean(text(run.videoPreviewUrl));
}

function jobFilterButtonClass(selected: boolean, isLight: boolean): string {
  if (selected) {
    return isLight
      ? "border-sky-500 bg-sky-50 text-sky-900 ring-1 ring-sky-300"
      : "border-sky-300 bg-sky-900/70 text-sky-100 ring-1 ring-sky-300/60";
  }
  return isLight
    ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
    : "border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700";
}

function hasCompleteShotImages(run: MarketplaceAutoReviewJobSummary): boolean {
  const progress = stagedProgress(run);
  return Boolean(
    progress &&
    progress.total > 0 &&
    progress.imageArtifactsReady >= progress.total
  );
}

function hasUnpublishedVideoWithCompleteShotImages(
  run: MarketplaceAutoReviewJobSummary
): boolean {
  const publication = run.facebookPublicationProgress;
  return Boolean(
    hasCompleteShotImages(run) &&
    publication &&
    (publication.video !== "published" ||
      publication.splitScreenVideo !== "published")
  );
}

function hasStaleRunningStatus(run: MarketplaceAutoReviewJobSummary): boolean {
  if (text(run.status) !== "running") return false;
  const updatedAt = run.updatedAt ?? run.createdAt;
  const timestamp =
    updatedAt instanceof Date
      ? updatedAt.getTime()
      : typeof updatedAt === "number"
        ? updatedAt
        : Date.parse(String(updatedAt ?? ""));
  return Number.isFinite(timestamp) && Date.now() - timestamp >= 120_000;
}

function statusPresentation(run: MarketplaceAutoReviewJobSummary) {
  const currentStage = text(run.currentStage);
  const progress = stagedProgress(run);
  const continuation = autoContinuation(run);
  if (
    continuation?.status === "running" &&
    continuation.waitingFor === "wardrobe_reference_approval"
  ) {
    return {
      label: "รออนุมัติภาพอ้างอิง",
      className: "border-amber-200 bg-amber-50 text-amber-800",
      Icon: Clock3,
    };
  }
  if (continuation?.status === "paused_error") {
    return {
      label: "หยุดอัตโนมัติ",
      className: "border-red-200 bg-red-50 text-red-800",
      Icon: AlertTriangle,
    };
  }
  if (continuation?.status === "completed") {
    return {
      label:
        run.metadataJson?.generateVideo !== true
          ? "Prompt วิดีโอพร้อมแล้ว · หยุดก่อนสร้างคลิป"
          : "วิดีโอฉบับเต็มพร้อมตรวจ",
      className: "border-emerald-200 bg-emerald-50 text-emerald-800",
      Icon: CheckCircle2,
    };
  }
  if (
    isWaitingForUser(run) &&
    text(run.errorMessage).includes("ยืนยันการประกอบ")
  ) {
    return {
      label: "รอตรวจวิดีโอ/Library",
      className: "border-amber-200 bg-amber-50 text-amber-800",
      Icon: AlertTriangle,
    };
  }
  if (hasStaleRunningStatus(run)) {
    return {
      label: "ไม่มีอัปเดตเกิน 2 นาที",
      className: "border-amber-200 bg-amber-50 text-amber-800",
      Icon: Clock3,
    };
  }
  if (continuation?.status === "running" && !isWaitingForUser(run)) {
    return {
      label: `ทำอัตโนมัติ: ${marketplaceAutoContinuationStageLabel(continuation.stage)}`,
      className: "border-violet-200 bg-violet-50 text-violet-800",
      Icon: Loader2,
    };
  }
  if (
    progress &&
    ["image_generation", "storyboard_review"].includes(currentStage)
  ) {
    if (progress.imageTasksInFlight > 0) {
      return {
        label: `กำลังสร้างภาพ ${progress.imageArtifactsReady}/${progress.total}`,
        className: "border-violet-200 bg-violet-50 text-violet-800",
        Icon: Loader2,
      };
    }
    if (progress.imagePromptsReady < progress.total) {
      return {
        label: `รอ Prompt ภาพ ${progress.imagePromptsReady}/${progress.total}`,
        className: "border-amber-200 bg-amber-50 text-amber-800",
        Icon: Clock3,
      };
    }
    if (progress.imageArtifactsReady < progress.total) {
      return {
        label: `รอสร้างภาพ ${progress.imageArtifactsReady}/${progress.total}`,
        className: "border-sky-200 bg-sky-50 text-sky-800",
        Icon: Clock3,
      };
    }
    if (isWaitingForUser(run)) {
      return {
        label: `รอตรวจภาพ ${progress.imageArtifactsReady}/${progress.total}`,
        className: "border-amber-200 bg-amber-50 text-amber-800",
        Icon: Clock3,
      };
    }
  }
  if (isWaitingForUser(run)) {
    return {
      label: "รอตรวจ/ยืนยัน",
      className: "border-amber-200 bg-amber-50 text-amber-800",
      Icon: Clock3,
    };
  }
  switch (text(run.status)) {
    case "completed":
      return {
        label: "เสร็จแล้ว",
        className: "border-emerald-200 bg-emerald-50 text-emerald-800",
        Icon: CheckCircle2,
      };
    case "failed":
      return {
        label: "ต้องแก้ไข",
        className: "border-red-200 bg-red-50 text-red-800",
        Icon: AlertTriangle,
      };
    case "cancelled":
      return {
        label: "ยกเลิกแล้ว",
        className: "border-slate-200 bg-slate-100 text-slate-700",
        Icon: AlertTriangle,
      };
    case "queued":
      return {
        label: "รอเริ่มงาน",
        className: "border-sky-200 bg-sky-50 text-sky-800",
        Icon: Clock3,
      };
    case "waiting_provider":
      return {
        label: "รอผู้ให้บริการ",
        className: "border-violet-200 bg-violet-50 text-violet-800",
        Icon: Clock3,
      };
    case "running":
      return {
        label: "กำลังทำงาน",
        className: "border-violet-200 bg-violet-50 text-violet-800",
        Icon: Loader2,
      };
    default:
      return {
        label: "กำลังโหลด",
        className: "border-slate-200 bg-slate-50 text-slate-700",
        Icon: Clock3,
      };
  }
}

function stagedStageLabel(run: MarketplaceAutoReviewJobSummary): string {
  const continuation = autoContinuation(run);
  if (
    continuation?.status === "running" &&
    continuation.waitingFor === "wardrobe_reference_approval"
  ) {
    return `รออนุมัติภาพช็อต ${continuation.waitingOnShotIds?.join(", ") || "ก่อนหน้า"}`;
  }
  if (continuation?.status === "paused_error") {
    return `หยุดที่ ${marketplaceAutoContinuationStageLabel(continuation.stage)}`;
  }
  if (continuation?.status === "running") {
    return `ทำอัตโนมัติ · ${marketplaceAutoContinuationStageLabel(continuation.stage)}`;
  }
  if (continuation?.status === "completed") {
    return run.metadataJson?.generateVideo !== true
      ? "Prompt วิดีโอครบแล้ว · หยุดก่อนสร้างคลิป"
      : "วิดีโอฉบับเต็มพร้อมตรวจ";
  }
  const progress = stagedProgress(run);
  const stage = text(run.currentStage);
  if (
    progress &&
    ["image_generation", "storyboard_review"].includes(stage) &&
    progress.imagePromptsReady >= progress.total &&
    progress.imageArtifactsReady < progress.total
  ) {
    return "สร้างภาพรายช็อต";
  }
  return stageLabel(stage);
}

function stageLabel(stage: unknown): string {
  switch (text(stage)) {
    case "product_preflight":
      return "ตรวจข้อมูลสินค้า";
    case "concept_story":
      return "ตรวจเนื้อเรื่อง";
    case "prompt_plan":
      return "ตรวจ Prompt ภาพ";
    case "image_generation":
      return "สร้างภาพรายช็อต";
    case "storyboard_review":
      return "Storyboard Review / ผลภาพ";
    case "video_generation":
      return "ตรวจวิดีโอ";
    case "audio_generation":
      return "ตรวจเสียง";
    case "render":
      return "ยืนยันการประกอบ";
    default:
      return text(stage) || "รอเลือกขั้นตอน";
  }
}

function formatDate(value: unknown): string {
  const date =
    value instanceof Date
      ? value
      : new Date(typeof value === "number" ? value : String(value ?? ""));
  if (Number.isNaN(date.getTime())) return "ยังไม่มีเวลา";
  return date.toLocaleString("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function shortRunId(runId: string): string {
  return runId.length > 22 ? `${runId.slice(0, 10)}…${runId.slice(-8)}` : runId;
}

function jobTitle(run: MarketplaceAutoReviewJobSummary): string {
  const title = text(
    run.name,
    run.title,
    run.metadataJson?.jobName,
    run.metadataJson?.title
  );
  if (
    runContentModePresentation(run).mode === "visual_entertainment" &&
    (!title || title === "Job Review" || title === "Auto Review")
  ) {
    return "Visual Entertainment";
  }
  return title || "Job Review";
}

function MarketplaceAutoReviewVideoPreview({
  runId,
  updatedAt,
  src,
  posterUrl,
  title,
  appearance,
  onMediaLoadError,
}: {
  runId: string;
  updatedAt: unknown;
  src: string;
  posterUrl: string;
  title: string;
  appearance: "dark" | "light";
  onMediaLoadError: () => void;
}) {
  const updatedAtKey =
    updatedAt instanceof Date
      ? updatedAt.toISOString()
      : String(updatedAt ?? "");
  const thumbnail = useMarketplaceAutoReviewVideoPoster(
    `${runId}:${updatedAtKey}:${src}`,
    src,
    posterUrl
  );

  return (
    <figure
      className={`flex min-w-0 flex-row items-center justify-center gap-2 rounded-lg border p-2 sm:flex-col sm:justify-start ${appearance === "light" ? "border-slate-200 bg-slate-50" : "border-white/10 bg-white/[0.04]"}`}
    >
      <AuthenticatedMediaVideo
        ref={thumbnail.ref}
        src={src}
        poster={thumbnail.posterUrl}
        controls
        muted
        playsInline
        preload="none"
        aria-label={`ตัวอย่างวิดีโอที่รวมแล้ว: ${title}`}
        className="aspect-[9/16] h-36 w-20 shrink-0 rounded-md bg-black object-contain"
        fallback={
          <span className="flex aspect-[9/16] h-36 w-20 shrink-0 items-center justify-center rounded-md bg-black px-2 text-center text-[10px] text-slate-300">
            วิดีโอไม่พร้อมเล่น
          </span>
        }
        onError={onMediaLoadError}
        onStalled={onMediaLoadError}
      />
      <figcaption className="min-w-0 text-center">
        <span
          className={`inline-flex items-center gap-1 text-[10px] font-semibold ${appearance === "light" ? "text-emerald-700" : "text-emerald-300"}`}
        >
          <CircleCheck className="h-3 w-3" aria-hidden="true" />
          มีวิดีโอรวมแล้ว
        </span>
      </figcaption>
    </figure>
  );
}

export function MarketplaceAutoReviewJobNavigator({
  runs,
  selectedRunId,
  loading = false,
  error = null,
  productId,
  productName,
  productOptions,
  onScheduledOnlyChange,
  selectedProductFilter,
  onProductFilterChange,
  allProducts = false,
  appearance = "dark",
  largeProductThumbnails = false,
  setupMode = false,
  hasMore = false,
  loadingMore = false,
  onOpenRun,
  openRunsInNewTab = false,
  onCreateNew,
  onMediaLoadError,
  onLoadMore,
  onDeleteRun,
  deletingRunId = null,
  onMarkVideoManuallyPosted,
  markingManualPostKey = null,
  className = "",
}: MarketplaceAutoReviewJobNavigatorProps) {
  const { i18n } = useTranslation();
  const isThaiLocale = (i18n.resolvedLanguage ?? i18n.language) === "th";
  const isLight = appearance === "light";
  const navigatorRef = useRef<HTMLElement | null>(null);
  const mediaRefreshRequestedRef = useRef(false);
  const [navigatorWidth, setNavigatorWidth] = useState(0);

  const handleMediaLoadError = () => {
    if (!onMediaLoadError || mediaRefreshRequestedRef.current) return;
    mediaRefreshRequestedRef.current = true;
    onMediaLoadError();
  };

  useEffect(() => {
    const navigator = navigatorRef.current;
    if (!navigator) return;

    const updateWidth = () => {
      setNavigatorWidth(navigator.getBoundingClientRect().width);
    };

    updateWidth();
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === "number") setNavigatorWidth(width);
    });
    observer.observe(navigator);
    return () => observer.disconnect();
  }, []);

  // The merged video gets its own column only when the navigator has enough
  // room. This keeps the 280px workbench rail compact while wide/single-column
  // history layouts can show both the product image and video preview.
  const canShowVideoPreview = navigatorWidth >= 360;
  // Two-step inline confirm — this codebase's convention for a destructive
  // row action (see the character/look delete buttons in the VD panels).
  // Deleting a job is irreversible: the run row cascades to its stages,
  // attempts, artifacts and outbox jobs.
  const [confirmingDeleteRunId, setConfirmingDeleteRunId] = useState<
    string | null
  >(null);
  const [confirmingManualPostKey, setConfirmingManualPostKey] = useState<
    string | null
  >(null);
  const [jobFilter, setJobFilter] = useState("all");
  const allVisibleRuns = sortMarketplaceAutoReviewRunsNewestFirst(
    runs.filter(run => text(run.id, run.productionRunId))
  );
  const facebookStatusCounts = {
    notPublished: allVisibleRuns.filter(
      run => !["published", "scheduled"].includes(run.facebookPublishStatus)
    ).length,
    scheduled: allVisibleRuns.filter(hasScheduledFacebookPost).length,
    awaitingComment: allVisibleRuns.filter(
      run => run.awaitingAffiliateComment === true
    ).length,
    published: allVisibleRuns.filter(
      run => run.facebookPublishStatus === "published"
    ).length,
    incompleteRequiredPosts: allVisibleRuns.filter(
      run => run.facebookPublicationProgress?.allComplete !== true
    ).length,
    missingShotVideos: allVisibleRuns.filter(hasMissingShotVideo).length,
    unpublishedVideoWithCompleteShotImages: allVisibleRuns.filter(
      hasUnpublishedVideoWithCompleteShotImages
    ).length,
    missingCombinedVideo: allVisibleRuns.filter(
      run => !hasCombinedVideo(run)
    ).length,
    unpostedCombinedVideo: allVisibleRuns.filter(
      run =>
        hasCombinedVideo(run) &&
        run.facebookPublicationProgress?.video !== "published"
    ).length,
    unpostedSplitScreenVideo: allVisibleRuns.filter(
      run => run.facebookPublicationProgress?.splitScreenVideo !== "published"
    ).length,
  };
  const visibleRuns = allVisibleRuns.filter(run => {
    if (jobFilter === "combined_video_missing") return !hasCombinedVideo(run);
    if (jobFilter === "combined_video_unposted")
      return (
        hasCombinedVideo(run) &&
        run.facebookPublicationProgress?.video !== "published"
      );
    if (jobFilter === "split_screen_video_unposted")
      return run.facebookPublicationProgress?.splitScreenVideo !== "published";
    if (jobFilter === "fb_incomplete_required_posts")
      return run.facebookPublicationProgress?.allComplete !== true;
    if (jobFilter === "video_unpublished_images_complete")
      return hasUnpublishedVideoWithCompleteShotImages(run);
    if (jobFilter === "fb_not_published")
      return !["published", "scheduled"].includes(run.facebookPublishStatus);
    if (jobFilter === "fb_scheduled") return hasScheduledFacebookPost(run);
    if (jobFilter === "comment_pending")
      return run.awaitingAffiliateComment === true;
    if (jobFilter === "fb_published")
      return run.facebookPublishStatus === "published";
    if (jobFilter === "missing_shot_video") return hasMissingShotVideo(run);
    return true;
  });
  const productNameById = new Map(
    (productOptions ?? []).map(option => [option.productId, option.productName])
  );

  return (
    <aside
      ref={navigatorRef}
      className={`flex min-h-[26rem] flex-col overflow-hidden rounded-2xl border ${isLight ? "border-slate-200 bg-white text-slate-900 shadow-sm" : "border-slate-800 bg-slate-950 text-white shadow-xl shadow-slate-950/10"} ${className}`}
      aria-label={allProducts ? "Jobs ทั้งหมด" : "Jobs ของสินค้านี้"}
    >
      <header
        className={`border-b p-4 ${isLight ? "border-slate-200" : "border-white/10"}`}
      >
        <div className="flex items-start justify-between gap-3">
          <span
            className={`inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] ${isLight ? "text-violet-700" : "text-violet-300"}`}
          >
            <Sparkles className="h-4 w-4" /> Jobs
          </span>
          <span
            className={`rounded-full border px-2 py-1 text-[11px] ${isLight ? "border-slate-200 bg-slate-100 text-slate-600" : "border-white/10 bg-white/10 text-slate-300"}`}
          >
            {jobFilter === "all"
              ? `${allVisibleRuns.length} งาน`
              : `${visibleRuns.length}/${allVisibleRuns.length} งาน`}
          </span>
        </div>
        <h2
          className={`mt-2 text-base font-semibold ${isLight ? "text-slate-900" : "text-white"}`}
        >
          {allProducts
            ? "งานสร้างคอนเทนต์ทั้งหมด"
            : "งานสร้างคอนเทนต์ของสินค้านี้"}
        </h2>
        <p
          className={`mt-1 line-clamp-2 text-xs leading-5 ${isLight ? "text-slate-600" : "text-slate-400"}`}
        >
          {allProducts
            ? "งานทั้งหมดเรียงจากล่าสุด ใช้ตัวกรองด้านบนเพื่อค้นหา แล้วกดงานเพื่อเปิดรายละเอียด"
            : "เลือกงานเพื่อเปิดรายละเอียด หรือกรองสินค้าเพื่อค้นหางานอื่น"}
        </p>
        {productId ? (
          <div
            className={`mt-2 rounded-lg border px-2.5 py-2 ${isLight ? "border-slate-200 bg-slate-50" : "border-white/10 bg-white/5"}`}
          >
            <p
              className={`truncate text-xs font-medium ${isLight ? "text-slate-800" : "text-slate-200"}`}
              title={productName || productId}
            >
              สินค้า: {productName || "ไม่พบชื่อสินค้า"}
            </p>
            <p className="mt-0.5 break-all text-[10px] text-slate-500">
              รหัสสินค้า: {productId}
            </p>
          </div>
        ) : null}
        {onProductFilterChange && productOptions ? (
          <label
            className={`mt-3 block text-[11px] font-medium ${isLight ? "text-slate-700" : "text-slate-300"}`}
          >
            กรองรายการงานตามสินค้า
            <select
              aria-label="กรองรายการงานตามสินค้า"
              className={`mt-1.5 min-h-10 w-full rounded-lg border px-2.5 text-xs focus:outline-none focus:ring-2 ${isLight ? "border-slate-300 bg-white text-slate-900 focus:ring-violet-400" : "border-white/15 bg-slate-900 text-white focus:ring-sky-400"}`}
              value={selectedProductFilter ?? "__all_products__"}
              onChange={event => onProductFilterChange(event.target.value)}
            >
              <option value="__all_products__">ทุกสินค้า</option>
              {productOptions.map(option => (
                <option key={option.productId} value={option.productId}>
                  {option.productName
                    ? `${option.productName} · ${option.productId}`
                    : option.productId}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {allProducts ? (
          <div className="mt-3 min-w-0">
            <p
              className={`text-[11px] font-medium ${isLight ? "text-slate-700" : "text-slate-300"}`}
            >
              ตัวกรองงาน · เลื่อนแนวนอนได้
            </p>
            <div
              className="mt-1.5 flex min-w-0 gap-1.5 overflow-x-auto whitespace-nowrap pb-1"
              role="group"
              aria-label="ตัวกรองสถานะงาน Auto Review"
            >
              {[
                { value: "all", label: "ทุกสถานะ", count: allVisibleRuns.length },
                {
                  value: "combined_video_missing",
                  label: "ไม่มีวิดีโอรวมช็อต",
                  count: facebookStatusCounts.missingCombinedVideo,
                },
                {
                  value: "combined_video_unposted",
                  label: "วิดีโอรวมยังไม่โพสต์ Facebook",
                  count: facebookStatusCounts.unpostedCombinedVideo,
                },
                {
                  value: "split_screen_video_unposted",
                  label: "วิดีโอแบ่งจอยังไม่โพสต์ Facebook",
                  count: facebookStatusCounts.unpostedSplitScreenVideo,
                },
                {
                  value: "fb_incomplete_required_posts",
                  label: "ยังโพสต์ไม่ครบ 3 รูปแบบ",
                  count: facebookStatusCounts.incompleteRequiredPosts,
                },
                {
                  value: "video_unpublished_images_complete",
                  label: "วิดีโอยังไม่โพสต์และภาพครบทุกช็อต",
                  count: facebookStatusCounts.unpublishedVideoWithCompleteShotImages,
                },
                {
                  value: "fb_not_published",
                  label: "ยังไม่โพสต์ Facebook",
                  count: facebookStatusCounts.notPublished,
                },
                {
                  value: "fb_scheduled",
                  label: "รอโพสต์ล่วงหน้า",
                  count: facebookStatusCounts.scheduled,
                },
                {
                  value: "comment_pending",
                  label: "รอยืนยันส่งคอมเมนต์",
                  count: facebookStatusCounts.awaitingComment,
                },
                {
                  value: "fb_published",
                  label: "โพสต์ Facebook แล้ว",
                  count: facebookStatusCounts.published,
                },
                {
                  value: "missing_shot_video",
                  label: "ขาดวิดีโอรายช็อต",
                  count: facebookStatusCounts.missingShotVideos,
                },
              ].map(option => {
                const selected = jobFilter === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-label={`${option.label} (${option.count})`}
                    aria-pressed={selected}
                    title={`${option.label} (${option.count})`}
                    onClick={() => {
                      setJobFilter(option.value);
                      onScheduledOnlyChange?.(option.value === "fb_scheduled");
                    }}
                    className={`flex h-9 max-w-[12rem] min-w-[7.5rem] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 ${jobFilterButtonClass(selected, isLight)}`}
                  >
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    <span className="shrink-0 tabular-nums opacity-75">
                      {option.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        <p className="mt-2 text-[10px] text-slate-500">
          {isThaiLocale
            ? `กดการ์ดงานเพื่อเปิด Job Workbench${openRunsInNewTab ? " ในแท็บใหม่" : ""}`
            : `Select a job to open its workbench${openRunsInNewTab ? " in a new tab" : ""}`}
        </p>
      </header>

      <nav
        className="min-h-0 flex-1 overflow-y-auto p-3"
        aria-label="รายการงานสร้างคอนเทนต์"
      >
        {loading && visibleRuns.length === 0 ? (
          <p
            className={`flex items-center gap-2 rounded-lg border p-3 text-xs ${isLight ? "border-slate-200 bg-slate-50 text-slate-600" : "border-white/10 bg-white/5 text-slate-300"}`}
          >
            <Loader2 className="h-4 w-4 animate-spin" /> กำลังโหลดรายการงาน…
          </p>
        ) : null}
        {error && visibleRuns.length === 0 ? (
          <p
            className={`rounded-lg border p-4 text-xs leading-5 ${isLight ? "border-red-200 bg-red-50 text-red-700" : "border-red-300/30 bg-red-500/10 text-red-200"}`}
            role="alert"
          >
            โหลดรายการ Job ไม่สำเร็จ: {error}
          </p>
        ) : null}
        {!loading && !error && visibleRuns.length === 0 ? (
          <p
            className={`rounded-lg border border-dashed p-4 text-center text-xs leading-5 ${isLight ? "border-slate-300 bg-slate-50 text-slate-500" : "border-white/15 bg-white/5 text-slate-400"}`}
          >
            {allProducts
              ? "ไม่พบงานที่ตรงกับตัวกรอง"
              : "ยังไม่มีงานสร้างคอนเทนต์สำหรับสินค้านี้"}
          </p>
        ) : null}
        <ul className="space-y-2">
          {visibleRuns.map((run, index) => {
            const runId = text(run.id, run.productionRunId);
            const selected = runId === selectedRunId;
            const staged = isStagedRun(run);
            const status = statusPresentation(run);
            const StatusIcon = status.Icon;
            const continuation = autoContinuation(run);
            const stageCount = Number(run.stageCount) || 0;
            const stageIndex = Number(run.stageIndex) || 0;
            const automaticStageIndex = continuation
              ? MARKETPLACE_AUTO_CONTINUATION_STAGES.findIndex(
                  item => item.key === continuation.stage
                )
              : -1;
            const progress = continuation
              ? `อัตโนมัติ ${continuation.status === "completed" ? MARKETPLACE_AUTO_CONTINUATION_STAGES.length : Math.max(1, automaticStageIndex + 1)}/${MARKETPLACE_AUTO_CONTINUATION_STAGES.length}`
              : stageCount > 0
                ? `ขั้นตอน ${Math.min(stageIndex, stageCount)}/${stageCount}`
                : null;
            const mediaProgress = stagedProgress(run);
            const storyAnimationShotCount =
              Number(run.metadataJson?.storyAnimationShotCount) || 0;
            const contentMode = runContentModePresentation(run);
            const showStoryCardPreview = [
              "visual_entertainment",
              "documentary_visual_explainer",
            ].includes(contentMode.mode);
            const productThumbnailUrl = text(run.productThumbnailUrl);
            const firstShotStartFrameUrl = text(run.firstShotStartFrameUrl);
            const cardImageUrl = showStoryCardPreview
              ? firstShotStartFrameUrl
              : productThumbnailUrl;
            const cardStorySummary = showStoryCardPreview
              ? text(run.storySummary)
              : "";
            const videoPreviewUrl = text(run.videoPreviewUrl);
            const videoPreviewPosterUrl = text(run.videoPreviewPosterUrl);
            const characterSeriesNames = Array.isArray(run.characterSeriesNames)
              ? run.characterSeriesNames.filter(
                  (name: unknown): name is string =>
                    typeof name === "string" && Boolean(name.trim())
                )
              : [];
            const hasVideoPreview =
              canShowVideoPreview && Boolean(videoPreviewUrl);
            const manualPostActions = [
              {
                videoKind: "combined" as const,
                label: "วิดีโอรวม",
                status: run.facebookPublicationProgress?.video,
                alreadyManuallyPosted:
                  run.facebookPublicationProgress?.videoManuallyPosted === true,
              },
              {
                videoKind: "split_screen" as const,
                label: "วิดีโอแบ่งจอ",
                status: run.facebookPublicationProgress?.splitScreenVideo,
                alreadyManuallyPosted:
                  run.facebookPublicationProgress?.splitScreenVideoManuallyPosted === true,
              },
            ].filter(action =>
              !action.alreadyManuallyPosted &&
              MANUALLY_MARKABLE_VIDEO_STATES.has(
                String(action.status ?? "not_published")
              )
            );
            const productThumbnailClassName = `shrink-0 rounded-md border object-cover ${largeProductThumbnails ? "h-24 w-24" : "h-16 w-16"} ${isLight ? "border-slate-200 bg-slate-100" : "border-white/10 bg-white/10"}`;
            const productThumbnailFallbackClassName = `flex shrink-0 items-center justify-center rounded-md border px-1 text-center text-[9px] ${largeProductThumbnails ? "h-24 w-24" : "h-16 w-16"} ${isLight ? "border-slate-200 bg-slate-100 text-slate-500" : "border-white/10 bg-white/10 text-slate-400"}`;
            const cardImageFallbackClassName = showStoryCardPreview
              ? `flex shrink-0 items-center justify-center rounded-md border px-1 text-center text-[9px] ${largeProductThumbnails ? "h-24 w-20" : "h-16 w-14"} ${isLight ? "border-slate-200 bg-slate-100 text-slate-500" : "border-white/10 bg-white/10 text-slate-400"}`
              : productThumbnailFallbackClassName;
            const cardImageClassName = showStoryCardPreview
              ? `shrink-0 rounded-md border object-cover ${largeProductThumbnails ? "h-24 w-20" : "h-16 w-14"} ${isLight ? "border-slate-200 bg-slate-100" : "border-white/10 bg-white/10"}`
              : productThumbnailClassName;
            const deleteActionPosition = hasVideoPreview
              ? "right-2 top-2 sm:right-[8.5rem]"
              : "right-2 top-2";
            const deleteButtonPosition = hasVideoPreview
              ? "right-8 top-2 sm:right-[10rem]"
              : "right-8 top-2";
            const productLabel =
              productNameById.get(String(run.productId ?? "")) ||
              productName ||
              jobTitle(run);
            const tone = runTonePresentation(run);
            const creationDetails = runCreationDetails(run);
            return (
              <li key={runId} className="relative">
                <div
                  className={
                    hasVideoPreview
                      ? "grid gap-2 sm:grid-cols-[minmax(0,1fr)_8rem]"
                      : ""
                  }
                >
                  <a
                    href={`/marketplace/auto-review/${encodeURIComponent(runId)}`}
                    target={openRunsInNewTab ? "_blank" : undefined}
                    rel={openRunsInNewTab ? "noopener noreferrer" : undefined}
                    className={`block w-full rounded-xl border p-3 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
                      selected
                        ? isLight
                          ? "border-violet-300 bg-violet-50"
                          : "border-violet-300 bg-violet-950/90 text-slate-100 shadow-md shadow-violet-950/30"
                        : isLight
                          ? "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                          : "border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.08]"
                    }`}
                    aria-current={selected ? "page" : undefined}
                    onClick={event => {
                      if (
                        !openRunsInNewTab &&
                        event.button === 0 &&
                        !event.metaKey &&
                        !event.ctrlKey &&
                        !event.shiftKey &&
                        !event.altKey
                      ) {
                        event.preventDefault();
                        onOpenRun(runId);
                      }
                    }}
                  >
                    <VStack as="span" gap={2} align="stretch" width="100%">
                      <HStack as="span" gap={2} align="start" width="100%">
                        <HStack as="span" gap={3} align="start" className="min-w-0 flex-1">
                          {cardImageUrl ? (
                            <AuthenticatedMediaImage
                              src={cardImageUrl}
                              alt={showStoryCardPreview
                                ? `ภาพ start frame ช็อตแรก: ${jobTitle(run)}`
                                : `ภาพสินค้า: ${productLabel}`}
                              loading={largeProductThumbnails ? "eager" : "lazy"}
                              className={cardImageClassName}
                              fallback={
                                <HStack
                                  as="span"
                                  gap={0}
                                  hAlign="center"
                                  vAlign="center"
                                  className={cardImageFallbackClassName}
                                >
                                  <Text type="supporting" size="2xs">
                                    {showStoryCardPreview
                                      ? "ภาพช็อตแรกไม่พร้อม"
                                      : "ภาพสินค้าไม่พร้อม"}
                                  </Text>
                                </HStack>
                              }
                              onError={handleMediaLoadError}
                            />
                          ) : showStoryCardPreview ? (
                            <HStack
                              as="span"
                              gap={0}
                              hAlign="center"
                              vAlign="center"
                              className={cardImageFallbackClassName}
                            >
                              <Text type="supporting" size="2xs">
                                ภาพช็อตแรกยังไม่มี
                              </Text>
                            </HStack>
                          ) : null}
                          <VStack as="span" gap={0.5} align="start" className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span
                                className={`block truncate text-sm font-semibold ${isLight ? "text-slate-950" : "text-white"}`}
                              >
                                {jobTitle(run)}
                              </span>
                              {index === 0 ? (
                                <span
                                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${isLight ? "bg-violet-100 text-violet-800" : "bg-violet-400/20 text-violet-200"}`}
                                >
                                  ล่าสุด
                                </span>
                              ) : null}
                            </span>
                            <span
                              className={`mt-1 block truncate text-[11px] ${isLight ? "text-slate-500" : "text-slate-300"}`}
                            >
                              {shortRunId(runId)}
                            </span>
                            {cardStorySummary ? (
                              <VStack as="span" gap={0.5} align="start" className="mt-2 min-w-0">
                                <Text type="label">เรื่องย่อ</Text>
                                <Text type="supporting" maxLines={3} wordBreak="break-word">
                                  {cardStorySummary}
                                </Text>
                              </VStack>
                            ) : null}
                            {allProducts && run.productId ? (
                              <span
                                className="mt-1 block truncate text-[10px] text-slate-500"
                                title={String(run.productId)}
                              >
                                {productNameById.get(String(run.productId)) ||
                                  "สินค้าไม่พบ"}
                                <span className="ml-1">
                                  · {String(run.productId)}
                                </span>
                              </span>
                            ) : null}
                          </VStack>
                        </HStack>
                        <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                      </HStack>
                      {characterSeriesNames.length > 0 ? (
                        <VStack as="span" gap={0.5} align="stretch" width="100%">
                          <Text
                            type="supporting"
                            size="2xs"
                            color="inherit"
                            style={{
                              color: isLight
                                ? "var(--color-text-secondary)"
                                : "var(--color-on-dark)",
                              opacity: isLight ? 1 : 0.72,
                            }}
                          >
                            ซีรีส์ที่เลือก
                          </Text>
                          <Text
                            type="label"
                            size="sm"
                            color="inherit"
                            maxLines={2}
                            wordBreak="break-word"
                            style={{
                              width: "100%",
                              color: isLight
                                ? "var(--color-on-light)"
                                : "var(--color-on-dark)",
                            }}
                          >
                            {characterSeriesNames.join(" · ")}
                          </Text>
                        </VStack>
                      ) : null}
                    </VStack>
                    <span className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <Token label={contentMode.label} color={contentMode.color} size="lg" />
                      <Token label={tone.label} color={tone.color} size="lg" />
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 font-medium ${status.className}`}
                      >
                        <StatusIcon
                          className={`h-3 w-3 ${status.Icon === Loader2 ? "animate-spin" : ""}`}
                        />
                        {status.label}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-1 ${isLight ? "border-slate-200 bg-slate-100 text-slate-600" : "border-white/10 bg-white/5 text-slate-400"}`}
                      >
                        {staged ? "Staged" : "Legacy"}
                      </span>
                      {progress ? (
                        <span
                          className={`rounded-full border px-2 py-1 ${isLight ? "border-slate-200 bg-slate-100 text-slate-600" : "border-white/10 bg-white/5 text-slate-400"}`}
                        >
                          {progress}
                        </span>
                      ) : null}
                      {allProducts ? (
                        run.facebookPublicationProgress ? (
                          <span className="mt-1 flex w-full flex-col gap-1.5 rounded-lg border border-slate-200 bg-white p-2 text-[11px]">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold ${facebookPublicationTone(run.facebookPublicationProgress.video, isLight)}`}>
                                <Video className="h-3.5 w-3.5" aria-hidden="true" />
                                {run.facebookPublicationProgress.videoManuallyPosted
                                  ? "วิดีโอรวม: โพสต์เองแล้ว"
                                  : `วิดีโอ: ${facebookPublicationLabel(run.facebookPublicationProgress.video)}`}
                                {facebookVideoTimeLabel(
                                  run.facebookPublicationProgress.video,
                                  run.facebookPublicationProgress.videoPublishedAt,
                                  run.facebookPublicationProgress.videoScheduledAt
                                )}
                              </span>
                              <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold ${facebookPublicationTone(run.facebookPublicationProgress.splitScreenVideo, isLight)}`}>
                                <Video className="h-3.5 w-3.5" aria-hidden="true" />
                                {run.facebookPublicationProgress.splitScreenVideoManuallyPosted
                                  ? "วิดีโอแบ่งจอ: โพสต์เองแล้ว"
                                  : `วิดีโอแบบแบ่งจอ: ${facebookPublicationLabel(run.facebookPublicationProgress.splitScreenVideo)}`}
                                {facebookVideoTimeLabel(
                                  run.facebookPublicationProgress.splitScreenVideo,
                                  run.facebookPublicationProgress.splitScreenVideoPublishedAt,
                                  run.facebookPublicationProgress.splitScreenVideoScheduledAt
                                )}
                              </span>
                              <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold ${run.facebookPublicationProgress.publishedPhotoCount === 3 ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-100 text-slate-700"}`}>
                                <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                                ภาพ: โพสต์แล้ว {run.facebookPublicationProgress.publishedPhotoCount}/3 ภาพ
                              </span>
                            </span>
                            <span className="flex flex-wrap gap-1">
                              {run.facebookPublicationProgress.photos.map((photo: { variant: string; status: string; scheduledAt?: string | Date | null }) => {
                                const photoLabel = photo.variant === "caption_source"
                                  ? "ภาพจาก Caption"
                                  : photo.variant === "character_reference"
                                    ? "ภาพอ้างอิงตัวละคร"
                                    : "ภาพอ้างอิงสินค้า";
                                return (
                                  <span key={photo.variant} className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 ${facebookPublicationTone(photo.status, isLight)}`}>
                                    {photo.status === "published" ? <CircleCheck className="h-3 w-3" aria-hidden="true" /> : null}
                                    {photoLabel}: {facebookPublicationLabel(photo.status)}
                                    {photo.status === "scheduled" && facebookScheduleLabel(photo.scheduledAt)
                                      ? ` · ${facebookScheduleLabel(photo.scheduledAt)}`
                                      : ""}
                                  </span>
                                );
                              })}
                            </span>
                            {run.facebookPublicationProgress.allComplete ? (
                              <span className="inline-flex w-fit items-center gap-1 rounded-md border-2 border-emerald-500 bg-emerald-100 px-2.5 py-1 font-bold text-emerald-900" role="status">
                                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                โพสต์ครบทั้ง 3 รูปแบบ: วิดีโอรวม + วิดีโอแบ่งจอ + ภาพ 3/3
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          <span className={`rounded-full border px-2 py-1 ${run.facebookPublishStatus === "published" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : run.facebookPublishStatus === "scheduled" ? "border-violet-200 bg-violet-50 text-violet-800" : run.facebookPublishStatus === "publishing" ? "border-sky-200 bg-sky-50 text-sky-800" : run.facebookPublishStatus === "failed" ? "border-red-200 bg-red-50 text-red-800" : "border-slate-200 bg-slate-100 text-slate-600"}`}>
                            {run.facebookPublishStatus === "published"
                              ? "Facebook: โพสต์แล้ว"
                              : run.facebookPublishStatus === "scheduled"
                                ? `Facebook: ตั้งเวลาแล้ว${facebookScheduleLabel(run.facebookScheduledAt) ? ` · ${facebookScheduleLabel(run.facebookScheduledAt)}` : ""}`
                                : run.facebookPublishStatus === "publishing"
                                  ? "Facebook: กำลังโพสต์"
                                  : run.facebookPublishStatus === "failed"
                                    ? "Facebook: โพสต์ไม่สำเร็จ"
                                    : "Facebook: ยังไม่โพสต์"}
                          </span>
                        )
                      ) : null}
                      {allProducts && run.awaitingAffiliateComment ? (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-amber-800">
                          รอยืนยันส่งคอมเมนต์
                        </span>
                      ) : null}
                    </span>
                    <span
                      className={`mt-2 block truncate text-xs ${isLight ? "text-slate-700" : "text-slate-300"}`}
                    >
                      {stagedStageLabel(run)}
                    </span>
                    {continuation?.status === "paused_error" ? (
                      <Text type="supporting" color="primary">
                        {continuation.safeMessage ?? "ระบบหยุดเพราะขั้นตอนอัตโนมัติไม่สำเร็จ"}
                        {continuation.nextAction
                          ? ` · ขั้นตอนถัดไป: ${continuation.nextAction}`
                          : ""}
                      </Text>
                    ) : null}
                    {mediaProgress ? (
                      <span
                        className={`mt-1 block truncate text-[11px] ${isLight ? "text-sky-700" : "text-sky-300"}`}
                      >
                        Prompt ภาพ {mediaProgress.imagePromptsReady}/
                        {mediaProgress.total} · ภาพ{" "}
                        {mediaProgress.imageArtifactsReady}/
                        {mediaProgress.total}
                      </span>
                    ) : null}
                    {mediaProgress ? (
                      <span
                        className={`mt-1 block truncate text-[11px] ${mediaProgress.videoPromptsReady < mediaProgress.total ? "text-amber-700" : "text-emerald-700"}`}
                      >
                        Prompt วิดีโอ {mediaProgress.videoPromptsReady}/
                        {mediaProgress.total}
                      </span>
                    ) : null}
                    {mediaProgress ? (
                      <span
                        className={`mt-1 block truncate text-[11px] ${hasMissingShotVideo(run) ? "text-amber-700" : "text-emerald-700"}`}
                        title={
                          hasMissingShotVideo(run)
                            ? `ช็อตที่ยังไม่มีวิดีโอ: ${mediaProgress.missingVideoShotIds.join(", ")}`
                            : "วิดีโอครบทุกช็อตแล้ว"
                        }
                      >
                        วิดีโอรายช็อต {mediaProgress.videoArtifactsReady}/
                        {mediaProgress.total}
                        {hasMissingShotVideo(run)
                          ? ` · ขาดช็อต ${mediaProgress.missingVideoShotIds.length ? mediaProgress.missingVideoShotIds.join(", ") : "ยังระบุหมายเลขไม่ได้"}`
                          : " · ครบแล้ว"}
                      </span>
                    ) : staged ? (
                      <span className="mt-1 block truncate text-[11px] text-slate-500">
                        สถานะวิดีโอรายช็อตยังไม่มีข้อมูล
                      </span>
                    ) : null}
                    {storyAnimationShotCount > 0 ? (
                      <span
                        className={`mt-1 block truncate text-[11px] ${isLight ? "text-violet-700" : "text-violet-300"}`}
                        title={`บันทึก Animation ไว้ ${storyAnimationShotCount} ช็อต`}
                      >
                        ✨ Animation {storyAnimationShotCount} ช็อต
                      </span>
                    ) : null}
                    <span className={`mt-1 block truncate text-[10px] ${isLight ? "text-slate-500" : "text-slate-300"}`}>
                      สร้าง {formatDate(run.createdAt)}
                    </span>
                    <span className={`block truncate text-[10px] ${isLight ? "text-slate-500" : "text-slate-300"}`}>
                      อัปเดต {formatDate(run.updatedAt ?? run.createdAt)}
                    </span>
                  </a>
                  {hasVideoPreview ? (
                    <MarketplaceAutoReviewVideoPreview
                      runId={runId}
                      updatedAt={run.updatedAt ?? run.createdAt}
                      src={videoPreviewUrl}
                      posterUrl={videoPreviewPosterUrl}
                      title={jobTitle(run)}
                      appearance={appearance}
                      onMediaLoadError={handleMediaLoadError}
                    />
                  ) : null}
                </div>
                {creationDetails.length > 0 ? (
                  <VStack as="section" gap={1}>
                    <Collapsible
                      defaultIsOpen={false}
                      trigger={
                        <Text type="label">
                          ดูตัวเลือกและข้อมูลตอนสร้าง ({creationDetails.length})
                        </Text>
                      }
                    >
                      <MetadataList columns="single" label={{ position: "top" }}>
                        {creationDetails.map(detail => (
                          <MetadataListItem
                            key={detail.label}
                            label={detail.label}
                          >
                            <Text type="body" wordBreak="break-word">
                              {detail.value}
                            </Text>
                          </MetadataListItem>
                        ))}
                      </MetadataList>
                    </Collapsible>
                  </VStack>
                ) : null}
                {allProducts && hasVideoPreview && onMarkVideoManuallyPosted && manualPostActions.length > 0 ? (
                  <VStack as="section" gap={1}>
                    {manualPostActions.map(action => {
                      const actionKey = `${runId}:${action.videoKind}`;
                      return confirmingManualPostKey === actionKey ? (
                        <VStack key={actionKey} as="section" gap={1}>
                          <Text type="supporting" color="primary">
                            ยืนยันว่าโพสต์{action.label}เองแล้ว ระบบจะยกเลิกคิวโพสต์อัตโนมัติถ้ามี
                          </Text>
                          <HStack gap={1} wrap="wrap">
                            <Button
                              label="ยกเลิก"
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmingManualPostKey(null)}
                            />
                            <Button
                              label="ยืนยันว่าโพสต์เองแล้ว"
                              variant="primary"
                              size="sm"
                              isLoading={markingManualPostKey === actionKey}
                              onClick={() => onMarkVideoManuallyPosted(runId, action.videoKind)}
                            />
                          </HStack>
                        </VStack>
                      ) : (
                        <Button
                          key={actionKey}
                          label={`ทำเครื่องหมายว่า${action.label}โพสต์เองแล้ว`}
                          variant="secondary"
                          size="sm"
                          width="100%"
                          onClick={() => setConfirmingManualPostKey(actionKey)}
                        />
                      );
                    })}
                  </VStack>
                ) : null}
                {/* Delete — sits OUTSIDE the card button (buttons can't nest)
                    and is absolutely positioned over its top-right corner.
                    Two-step confirm, since a deleted job takes its stages,
                    attempts and artifacts with it. */}
                {onDeleteRun ? (
                  confirmingDeleteRunId === runId ? (
                    <span
                      className={`absolute ${deleteActionPosition} z-20 flex items-center gap-1 rounded-md border px-1 py-0.5 shadow-lg ${isLight ? "border-slate-200 bg-white" : "border-white/20 bg-slate-900/95"}`}
                    >
                      <span
                        className={`px-1 text-[10px] ${isLight ? "text-slate-700" : "text-slate-200"}`}
                      >
                        ลบงานนี้?
                      </span>
                      <button
                        type="button"
                        className={`rounded p-1 ${isLight ? "text-slate-500 hover:text-slate-900" : "text-slate-300 hover:text-white"}`}
                        aria-label={`ยกเลิกการลบ ${jobTitle(run)}`}
                        onClick={() => setConfirmingDeleteRunId(null)}
                      >
                        <X className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(deletingRunId)}
                        className="rounded bg-red-500/90 p-1 text-white hover:bg-red-500 disabled:opacity-60"
                        aria-label={`ยืนยันลบ ${jobTitle(run)}`}
                        data-testid={`job-delete-confirm-${runId}`}
                        onClick={() => {
                          setConfirmingDeleteRunId(null);
                          onDeleteRun(runId);
                        }}
                      >
                        {deletingRunId === runId ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(deletingRunId)}
                      // ALWAYS visible, never hover-only: an affordance the
                      // user cannot see is one they will report as missing —
                      // the same mistake the look selector made earlier today.
                      className={`absolute ${deleteButtonPosition} z-10 rounded-md border p-1 transition disabled:opacity-60 ${isLight ? "border-slate-200 bg-white text-slate-500 hover:border-red-300 hover:bg-red-50 hover:text-red-600" : "border-white/10 bg-slate-900/70 text-slate-400 hover:border-red-400/40 hover:bg-red-500/20 hover:text-red-300"}`}
                      aria-label={`ลบ ${jobTitle(run)}`}
                      title="ลบงานนี้"
                      data-testid={`job-delete-${runId}`}
                      onClick={() => setConfirmingDeleteRunId(runId)}
                    >
                      {deletingRunId === runId ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                    </button>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      </nav>

      <footer
        className={`border-t p-3 ${isLight ? "border-slate-200" : "border-white/10"}`}
      >
        {hasMore ? (
          <button
            type="button"
            disabled={loadingMore}
            className={`mb-2 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition disabled:opacity-60 ${isLight ? "border-slate-300 bg-white text-slate-700 hover:bg-slate-50" : "border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"}`}
            onClick={onLoadMore}
          >
            {loadingMore ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
            {loadingMore ? "กำลังโหลด…" : "ดูงานเพิ่มเติม"}
          </button>
        ) : null}
        <button
          type="button"
          className={`inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
            setupMode
              ? isLight
                ? "bg-slate-100 text-slate-900 hover:bg-slate-200"
                : "bg-slate-700 text-slate-50 hover:bg-slate-600"
              : "!bg-sky-700 !text-white shadow-sm hover:!bg-sky-800"
          }`}
          onClick={onCreateNew}
        >
          <Plus className="h-4 w-4" />
          {isThaiLocale
            ? "ตั้งค่างานวิดีโอใหม่"
            : "Set up a new video job"}
        </button>
      </footer>
    </aside>
  );
}
