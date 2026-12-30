import { useEffect, useMemo, useRef, useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { DateTimeInput } from "@astryxdesign/core/DateTimeInput";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Selector } from "@astryxdesign/core/Selector";
import { Slider } from "@astryxdesign/core/Slider";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { VStack } from "@astryxdesign/core/VStack";
import { AUTO_REVIEW_PUBLISH_HASHTAG, AUTO_REVIEW_PUBLISH_MAX_HASHTAGS } from "@shared/marketplaceAutoReview/publishingHashtags";

import { AuthenticatedMediaImage } from "@/components/media/AuthenticatedMediaImage";
import { marketplaceSocialImageFailureMessage } from "./marketplaceSocialImageFailurePresentation";
import { MarketplaceAutoReviewContentModeNotice } from "./MarketplaceAutoReviewContentModeNotice";
import { trpc } from "@/lib/trpc";

type AffiliateMode = "description" | "first_comment" | "manual_native" | "none";
const IN_PROGRESS = new Set([
  "queued", "scheduled", "preflight", "token_check", "uploading", "processing",
  "publish_requested", "reconciling",
]);
const PHOTO_IN_PROGRESS = new Set(["queued", "uploading", "publish_requested", "reconciling"]);
const PHOTO_VARIANT_BLOCKING = new Set(["queued", "scheduled", "preflight", "token_check", "uploading", "processing", "publish_requested", "reconciling", "needs_user_action", "published"]);
const PHOTO_VARIANT_LABELS = {
  caption_source: "ภาพจาก Caption",
  character_reference: "ภาพอ้างอิงตัวละคร",
  product_reference: "ภาพอ้างอิงสินค้า",
  carousel_1: "ภาพชุดที่ 1", carousel_2: "ภาพชุดที่ 2", carousel_3: "ภาพชุดที่ 3",
  carousel_4: "ภาพชุดที่ 4", carousel_5: "ภาพชุดที่ 5", carousel_6: "ภาพชุดที่ 6",
} as const;
type PhotoVariant = keyof typeof PHOTO_VARIANT_LABELS;
function photoVariantIsUsable(image: { status: string; imageUrl: string | null }) {
  return Boolean(image.imageUrl && (image.status === "completed" || image.status === "review_required"));
}
type OverlayPosition = "bottom_center" | "bottom_left" | "bottom_right" | "top_left" | "top_center" | "top_right";
const OVERLAY_POSITION_OPTIONS = [
  { value: "bottom_center", label: "ล่างกลาง" },
  { value: "bottom_left", label: "ล่างซ้าย" },
  { value: "bottom_right", label: "ล่างขวา" },
  { value: "top_left", label: "บนซ้าย" },
  { value: "top_center", label: "บนกลาง" },
  { value: "top_right", label: "บนขวา" },
] satisfies { value: OverlayPosition; label: string }[];
type PhotoCaptionEntry = {
  status: "pending" | "queued" | "running" | "completed" | "failed";
  caption: string;
  hashtags: string[];
};
type VideoOverlayImageSet = {
  transparentTopFraction: number | null;
  variants: Partial<Record<PhotoVariant, {
    status: string;
    imageUrl: string | null;
    sourceLabel: string;
    transparentTopFraction?: number | null;
    errorCode?: string | null;
    repairRequested?: boolean;
  }>>;
} | null;

const STATUS_LABELS: Record<string, string> = {
  queued: "รอเริ่มเผยแพร่",
  scheduled: "ตั้งเวลาเผยแพร่แล้ว",
  preflight: "กำลังตรวจวิดีโอ",
  needs_connection: "ต้องเชื่อมต่อ Facebook Page",
  token_check: "กำลังตรวจการเชื่อมต่อ",
  uploading: "กำลังอัปโหลดวิดีโอ",
  processing: "Facebook กำลังประมวลผล",
  publish_requested: "ส่งคำขอเผยแพร่แล้ว",
  reconciling: "กำลังตรวจสถานะกับ Facebook",
  published: "Facebook ยืนยันเผยแพร่แล้ว",
  needs_user_action: "ต้องตรวจสอบก่อนดำเนินการต่อ",
  failed: "เผยแพร่ไม่สำเร็จ",
  cancelled: "ยกเลิกแล้ว",
};
const COMMENT_STATUS_LABELS: Record<string, string> = {
  waiting_for_facebook: "รอ Facebook ประมวลผลก่อนส่งคอมเมนต์",
  pending_confirmation: "คอมเมนต์ค้างรอยืนยันส่ง",
  requesting: "กำลังส่งคอมเมนต์",
  published: "ส่งคอมเมนต์แล้ว",
  uncertain: "ต้องตรวจ Facebook ก่อนส่งซ้ำ",
  needs_user_action: "รอผู้ใช้ตรวจสอบและยืนยันส่ง",
};

const REEL_SOURCE_ALREADY_PUBLISHED_MESSAGE = "วิดีโอชนิดนี้เผยแพร่บน Facebook Page ที่เลือกแล้ว ระบบปิดการเผยแพร่ซ้ำไว้ให้แล้ว";
const REELS_COMPOSITION_STAGE_LABELS: Record<string, string> = {
  queued: "รอ Worker รับงาน",
  pending: "รอ Worker รับงาน",
  leased: "กำลังจัดสรร Worker",
  claimed: "Worker รับงานแล้ว",
  preparing: "กำลังเตรียมงาน",
  resolve_inputs: "กำลังตรวจสอบไฟล์ต้นทาง",
  stage_assets: "กำลังโหลดวิดีโอและภาพต้นทาง",
  bundle_composition: "กำลังเตรียมชุด Render",
  select_composition: "กำลังเลือกแบบวิดีโอ",
  render_frames: "กำลัง render วิดีโอ",
  run_post_passes: "กำลังปรับไฟล์วิดีโอ",
  verify_outputs: "กำลังตรวจสอบไฟล์วิดีโอ",
  upload_artifacts: "กำลังอัปโหลดไฟล์ผลลัพธ์",
  server_verify_artifacts: "กำลังตรวจสอบไฟล์ผลลัพธ์บนระบบ",
  publish_artifacts: "กำลังบันทึกไฟล์ผลลัพธ์",
  retry_scheduled: "กำลังรอลองทำงานต่อ",
};

function normalizedHashtags(value: string): string[] {
  return value.split(/\s+/).filter(Boolean).map(tag => `#${tag.replace(/^#+/, "")}`);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function savedDraftHashtags(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > AUTO_REVIEW_PUBLISH_MAX_HASHTAGS || value.some(tag => typeof tag !== "string")) return null;
  const hashtags = (value as string[]).map(tag => `#${tag.replace(/^#+/, "")}`);
  return hashtags.every(tag => AUTO_REVIEW_PUBLISH_HASHTAG.test(tag)) ? hashtags : null;
}

function isAffiliateMode(value: unknown): value is AffiliateMode {
  return value === "description" || value === "first_comment" || value === "manual_native" || value === "none";
}

function isOverlayPosition(value: unknown): value is OverlayPosition {
  return OVERLAY_POSITION_OPTIONS.some(option => option.value === value);
}

function reelsCompositionProgressText(
  compositionMode: "split_screen" | "video_ad_overlay",
  composition: {
    stage?: string;
    progress?: number;
    workerAssigned?: boolean;
    workerLeaseExpired?: boolean;
  },
): string {
  const taskLabel = compositionMode === "split_screen"
    ? "กำลังสร้างวิดีโอแบ่งจอ 1:1"
    : "กำลังสร้างวิดีโอพร้อมโฆษณา 9:16";
  const stageLabel = REELS_COMPOSITION_STAGE_LABELS[composition.stage ?? ""]
    ?? (composition.stage ? `กำลังทำงาน (${composition.stage})` : "กำลังทำงาน");
  const progress = typeof composition.progress === "number" && Number.isFinite(composition.progress)
    ? ` · ${Math.round(composition.progress)}%`
    : "";
  const waitingForWorker = !composition.workerAssigned && ["queued", "pending"].includes(composition.stage ?? "")
    ? " · ตรวจว่า Worker App เชื่อมต่อและพร้อมรับงาน"
    : "";
  const recoveringWorker = composition.workerLeaseExpired
    ? " · Worker หลุดการเชื่อมต่อ กำลังรอให้รับงานเดิมต่อ"
    : "";
  return `${taskLabel} · ${stageLabel}${progress}${waitingForWorker}${recoveringWorker}`;
}

function publishErrorMessage(message: string, minimumScheduleMinutes = 30): string {
  if (message.includes("ยังตรวจวิเคราะห์ภาพและเสียงในสื่อโฆษณาโดยตรงไม่ได้")) {
    return "ระบบยังตรวจภาพและเสียงในสื่อโฆษณาโดยตรงไม่ได้ บันทึกฉบับร่างไว้ได้ แต่ยังส่งเผยแพร่ไม่ได้จนกว่าจะตรวจสื่อครบ";
  }
  if (message.includes("ยังตรวจสอบข้อมูลการอนุญาตของสินค้าไม่ได้")) {
    return "ยังยืนยันข้อมูลการอนุญาตของสินค้าไม่ได้ บันทึกฉบับร่างไว้ก่อน แล้วลองตรวจอีกครั้งเมื่อบริการพร้อม";
  }
  if (message.includes("ยังตรวจสอบการโฆษณาสินค้าไม่ได้")) {
    return "ยังตรวจเนื้อหาและสื่อกับนโยบายไม่ได้ บันทึกเป็นฉบับร่างได้ และจะยังไม่มีการส่งไป Facebook";
  }
  if (message.includes("ผลตรวจไม่ตรงกับเนื้อหาฉบับปัจจุบัน")) {
    return "เนื้อหาเปลี่ยนหลังการตรวจ กรุณาตรวจใหม่ก่อนเผยแพร่ หรือบันทึกเป็นฉบับร่างไว้ก่อน";
  }
  switch (message.split(":")[0]) {
    case "AUTO_REVIEW_FACEBOOK_SERIES_PAGE_CHANGED":
      return "เพจของซีรีส์เปลี่ยนแล้ว กรุณาตรวจเพจปลายทางก่อนกดเผยแพร่อีกครั้ง";
    case "FACEBOOK_PAGE_NOT_READY":
      return "เพจที่เลือกยังเผยแพร่ไม่ได้ กรุณาตรวจสิทธิ์เผยแพร่ของเพจใน Social Channels หรือเลือกเพจอื่น";
    case "REEL_SOURCE_ALREADY_PUBLISHED":
      return REEL_SOURCE_ALREADY_PUBLISHED_MESSAGE;
    case "REEL_SOURCE_PUBLICATION_IN_PROGRESS":
      return "วิดีโอชนิดนี้มีงานเผยแพร่ค้างอยู่ กรุณาตรวจสถานะงานเดิมก่อนส่งซ้ำ";
    case "REELS_COMPOSITION_ARTIFACT_SCOPE_MISMATCH":
      return "ไฟล์ Reel ที่เลือกไม่ใช่วิดีโอของงานนี้";
    case "FINAL_VIDEO_NOT_READY":
    case "PRIVATE_RENDER_ARTIFACT_UNAVAILABLE":
    case "RENDER_ARTIFACT_INTEGRITY_METADATA_MISSING":
      return message.slice(message.indexOf(":") + 1).trim();
    case "FIRST_COMMENT_PERMISSION_MISSING":
      return "Facebook ยังไม่อนุญาตให้ใส่คอมเมนต์แรก กรุณาเชื่อมต่อเพจใหม่พร้อมสิทธิ์ pages_manage_engagement";
    case "PHOTO_CAPTION_TOO_LONG":
      return "ข้อความรวมเกิน 2,000 ตัวอักษร กรุณาย่อ Caption หรือ Hashtag แล้วลองอีกครั้ง";
    case "SCHEDULED_AT_INVALID":
      return "วันและเวลาโพสต์ไม่ถูกต้อง กรุณาเลือกใหม่";
    case "SCHEDULED_AT_TOO_SOON":
      return `ตั้งเวลาโพสต์ล่วงหน้าอย่างน้อย ${minimumScheduleMinutes} นาที`;
    case "SCHEDULED_AT_TOO_LATE":
      return "ตั้งเวลาโพสต์ล่วงหน้าได้ไม่เกิน 30 วัน";
    default:
      return "ส่งงานเผยแพร่ไม่สำเร็จ กรุณาตรวจประวัติด้านล่างก่อนลองอีกครั้ง";
  }
}

function safeFacebookPermalink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || !["facebook.com", "www.facebook.com", "web.facebook.com", "m.facebook.com"].includes(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function toLocalDateTimeValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toLocalDateTimeValueCeiling(date: Date): string {
  return toLocalDateTimeValue(new Date(Math.ceil(date.getTime() / 60_000) * 60_000));
}

function facebookPostFallback(postId: unknown): string | null {
  if (typeof postId !== "string" || !postId.trim()) return null;
  return `https://www.facebook.com/${encodeURIComponent(postId.trim())}`;
}

function formatScheduledAt(value: unknown): string | null {
  if (!(value instanceof Date) && typeof value !== "string") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" }).format(date)
    : null;
}

function ScheduleQueueHint(props: {
  isFacebook: boolean;
  isChecking: boolean;
  isError: boolean;
  isManuallyEdited: boolean;
  latestScheduledAt: string | null;
  suggestedAt: string | null;
}) {
  if (!props.isFacebook) {
    return <Text type="supporting" color="secondary">การตั้งเวลา Instagram ใช้คิวของ Instagram แยกจาก Facebook Page</Text>;
  }
  if (props.isChecking) {
    return <Text type="supporting" color="secondary">กำลังตรวจโพสต์ที่ตั้งเวลาไว้ใน Facebook Page นี้…</Text>;
  }
  if (props.isError) {
    return <Text type="supporting" color="secondary">ตรวจคิวล่าสุดไม่ได้ กรุณารอให้ตรวจสำเร็จ ระบบจะตรวจเวลาปัจจุบันและคิวซ้ำก่อนบันทึก</Text>;
  }
  if (!props.suggestedAt) return null;

  const latest = props.latestScheduledAt ? formatScheduledAt(props.latestScheduledAt) : null;
  const suggested = formatScheduledAt(props.suggestedAt);
  return (
    <Text type="supporting" color="secondary">
      {latest
        ? `โพสต์ที่ตั้งเวลาไว้ล่าสุดของเพจนี้คือ ${latest} · แนะนำเวลา ${suggested} โดยเว้นอย่างน้อย 35 นาที`
        : `เพจนี้ยังไม่มีโพสต์ที่ตั้งเวลาไว้ · เวลาแนะนำอย่างน้อย ${suggested}`}
      {props.isManuallyEdited ? " · เลือกเวลาเอง ระบบกำลังตรวจคิวล่าสุดประกอบด้วย" : ""} ระบบตรวจเวลาปัจจุบันและคิวซ้ำก่อนบันทึก
    </Text>
  );
}

function commentFollowupIsActive(item: unknown): boolean {
  const status = String(asRecord(item)?.affiliateCommentStatus ?? "");
  return status === "waiting_for_facebook" || status === "requesting";
}

/** Optional downstream publishing; this card never starts a new render. */
export function FacebookReelsPublishCard(props: {
  runId: string;
  initialCaption?: string;
  initialHashtags?: string[];
  initialPhotoCaptions?: Partial<Record<PhotoVariant, PhotoCaptionEntry>>;
  initialFormat?: "reel" | "photo";
  initialPhotoVariants?: PhotoVariant[];
  photoImagesRevision?: string;
  isPhotoImageGenerationInProgress?: boolean;
  initialVideoOverlays?: VideoOverlayImageSet;
  videoOverlaysRevision?: string;
}) {
  const [manualPage, setManualPage] = useState<{ runId: string; pageId: number } | null>(null);
  const [format, setFormat] = useState<"reel" | "photo">(props.initialFormat ?? "reel");
  const [reelTargetPlatform, setReelTargetPlatform] = useState<"facebook" | "instagram">("facebook");
  const [reelVideoSource, setReelVideoSource] = useState<"original" | "split_screen" | "video_with_ad">("original");
  const [compositionImageVariant, setCompositionImageVariant] = useState<PhotoVariant>("caption_source");
  const [overlayPosition, setOverlayPosition] = useState<OverlayPosition>("bottom_center");
  const [overlayScalePercent, setOverlayScalePercent] = useState(100);
  const [compositionJobToWatch, setCompositionJobToWatch] = useState<{
    jobId: string | null;
    imageVariant: PhotoVariant;
    compositionMode: "split_screen" | "video_ad_overlay";
    overlayPosition: OverlayPosition;
    overlayScalePercent: number;
  } | null>(null);
  const [photoVariant, setPhotoVariant] = useState("caption_source");
  const [photoVariants, setPhotoVariants] = useState<PhotoVariant[]>(props.initialPhotoVariants?.length ? props.initialPhotoVariants : ["caption_source"]);
  const [photoDrafts, setPhotoDrafts] = useState<
    Partial<Record<PhotoVariant, { caption: string; hashtags: string }>>
  >({});
  const [affiliateMode, setAffiliateMode] = useState<AffiliateMode>("first_comment");
  const [aiGenerated, setAiGenerated] = useState(true);
  const [commercialDisclosure, setCommercialDisclosure] = useState("");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [scheduleClockNow, setScheduleClockNow] = useState(() => Date.now());
  const [scheduleSuggestionInput, setScheduleSuggestionInput] = useState<{
    pageId: number;
    requestedAt: string;
    initialValue: string;
  } | null>(null);
  const [scheduleManuallyEdited, setScheduleManuallyEdited] = useState(false);
  const scheduleAtRef = useRef(scheduleAt);
  scheduleAtRef.current = scheduleAt;
  const [error, setError] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [reelDraftOverride, setReelDraftOverride] = useState<{ caption: string; hashtags: string[] } | null>(null);
  const scheduleMinimumMinutes = format === "photo" || reelTargetPlatform === "facebook" ? 35 : 30;
  const scheduleMinimumAt = new Date(Math.ceil((scheduleClockNow + scheduleMinimumMinutes * 60_000) / 60_000) * 60_000);
  const scheduleMinimumValue = toLocalDateTimeValue(scheduleMinimumAt);
  const scheduleDate = scheduleAt ? new Date(scheduleAt) : null;
  const scheduleIsTooSoon = Boolean(scheduleEnabled && (
    !scheduleDate || !Number.isFinite(scheduleDate.getTime()) || scheduleDate.getTime() < scheduleMinimumAt.getTime()
  ));
  useEffect(() => {
    if (!scheduleEnabled) return;
    const refreshNow = () => setScheduleClockNow(Date.now());
    refreshNow();
    const timer = window.setInterval(refreshNow, 30_000);
    window.addEventListener("focus", refreshNow);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshNow);
    };
  }, [scheduleEnabled]);
  const readiness = trpc.marketplaceAutoReviewReels.readiness.useQuery({ runId: props.runId }, {
    retry: false,
    refetchInterval: query => /^(FINAL_VIDEO_NOT_READY|PRIVATE_RENDER_ARTIFACT_UNAVAILABLE):/.test(query.state.data?.reason ?? "") ? 5_000 : false,
  });
  const hasFinalVideo = Boolean(readiness.data?.finalArtifactId);
  const compositionMode = reelVideoSource === "video_with_ad" ? "video_ad_overlay" : "split_screen";
  const composition = trpc.marketplaceAutoReviewReels.composition.useQuery({ runId: props.runId, imageVariant: compositionImageVariant, compositionMode, overlayPosition, overlayScalePercent }, {
    retry: false,
    enabled: format === "reel" && reelVideoSource !== "original" && hasFinalVideo,
    refetchInterval: query => {
      const data = query.state.data;
      const watchingSubmittedJob = compositionJobToWatch !== null &&
        compositionJobToWatch.imageVariant === compositionImageVariant &&
        compositionJobToWatch.compositionMode === compositionMode &&
        compositionJobToWatch.overlayPosition === overlayPosition &&
        compositionJobToWatch.overlayScalePercent === overlayScalePercent &&
        (!compositionJobToWatch.jobId || data?.jobId !== compositionJobToWatch.jobId);
      return data?.state === "running" || watchingSubmittedJob ? 3_000 : false;
    },
    refetchIntervalInBackground: true,
  });
  const composeReel = trpc.marketplaceAutoReviewReels.compose.useMutation({
    onSuccess: async (result, variables) => {
      setError(null);
      setCompositionJobToWatch({
        jobId: result.jobId,
        imageVariant: variables.imageVariant,
        compositionMode: variables.compositionMode ?? "split_screen",
        overlayPosition: variables.overlayPosition ?? "bottom_center",
        overlayScalePercent: variables.overlayScalePercent ?? 100,
      });
      await composition.refetch();
    },
    onError: error => {
      setCompositionJobToWatch(null);
      setError(error.message.replace(/^[A-Z0-9_]+:\s*/, "") || "Render วิดีโอไม่สำเร็จ กรุณาลองใหม่");
    },
  });
  const reelDraftQuery = trpc.marketplaceAutoReviewReels.draft.useQuery({ runId: props.runId }, { retry: false });
  const history = trpc.marketplaceAutoReviewReels.history.useQuery({ runId: props.runId }, {
    retry: false,
    refetchInterval: query => {
      const items = query.state.data ?? [];
      if (items.some(item => IN_PROGRESS.has(String(item.status)))) return 5_000;
      return items.some(commentFollowupIsActive) ? 15_000 : false;
    },
  });
  const publish = trpc.marketplaceAutoReviewReels.publish.useMutation({
    onSuccess: async () => {
      setError(null);
      await history.refetch();
    },
    onError: async error => {
      setError(publishErrorMessage(error.message));
      if (/^REEL_SOURCE_(?:ALREADY_PUBLISHED|PUBLICATION_IN_PROGRESS):/.test(error.message)) {
        await history.refetch();
      }
      if (error.message === "AUTO_REVIEW_FACEBOOK_SERIES_PAGE_CHANGED") void pagePreference.refetch();
    },
  });
  const saveReelDraft = trpc.marketplaceAutoReviewReels.saveDraft.useMutation({
    onSuccess: async result => {
      setError(null);
      setDraftSavedAt(result.savedAt);
      await reelDraftQuery.refetch();
    },
    onError: () => setError("บันทึกฉบับร่าง Reel ไม่สำเร็จ งานยังไม่ถูกเผยแพร่ กรุณาลองอีกครั้ง"),
  });
  const reconcile = trpc.marketplaceAutoReviewReels.reconcile.useMutation({
    onSuccess: async () => { await history.refetch(); },
    onError: () => setError("ตรวจสถานะ Reel กับ Facebook ไม่สำเร็จ กรุณาลองใหม่ภายหลัง"),
  });
  const resume = trpc.marketplaceAutoReviewReels.resume.useMutation({
    onSuccess: async () => { setError(null); await history.refetch(); },
    onError: () => setError("ส่งงาน resume ไม่สำเร็จ กรุณาตรวจสถานะกับ Facebook ก่อนลองใหม่"),
  });
  const postAffiliateComment = trpc.marketplaceAutoReviewReels.postAffiliateComment.useMutation({
    onSuccess: async () => { setError(null); await history.refetch(); },
    onError: () => setError("โพสต์ Affiliate Link ในคอมเมนต์ไม่สำเร็จ กรุณาตรวจสอบสิทธิ์เพจและสถานะโพสต์ก่อน"),
  });
  const photoReadiness = trpc.marketplaceAutoReviewPhotoPosts.readiness.useQuery({ runId: props.runId }, { retry: false });
  const photoDraftQuery = trpc.marketplaceAutoReviewPhotoPosts.draft.useQuery({ runId: props.runId }, { retry: false });
  const { refetch: refetchPhotoReadiness } = photoReadiness;
  const pagePreference = trpc.marketplaceAutoReviewPhotoPosts.pagePreference.useQuery(
    { runId: props.runId },
    { retry: false },
  );
  const savePagePreference = trpc.marketplaceAutoReviewPhotoPosts.savePagePreference.useMutation({
    onSuccess: async () => { await pagePreference.refetch(); },
    onError: (_error, selection) => {
      setManualPage(current => current?.runId === selection.runId && current.pageId === selection.pageId ? null : current);
      setError("บันทึก Facebook Page สำหรับ Job นี้ไม่สำเร็จ กรุณาลองอีกครั้ง");
    },
  });
  const photoImagesRevision = props.photoImagesRevision;

  // Keep the image picker fresh while either Photo Post or split-screen Reel
  // is visible; the parent revision changes when a regenerated image lands.
  useEffect(() => {
    if (format === "photo" || reelVideoSource === "split_screen") {
      void refetchPhotoReadiness();
    }
  }, [format, photoImagesRevision, reelVideoSource, refetchPhotoReadiness]);

  useEffect(() => {
    if (
      reelVideoSource === "split_screen" &&
      hasFinalVideo &&
      photoImagesRevision
    ) {
      void composition.refetch();
    }
  }, [composition.refetch, hasFinalVideo, photoImagesRevision, reelVideoSource]);

  const photoHistory = trpc.marketplaceAutoReviewPhotoPosts.history.useQuery({ runId: props.runId }, {
    retry: false,
    refetchInterval: query => {
      const items = query.state.data ?? [];
      if (items.some(item => PHOTO_IN_PROGRESS.has(String(item.status)))) return 5_000;
      return items.some(commentFollowupIsActive) ? 15_000 : false;
    },
  });
  const publishPhoto = trpc.marketplaceAutoReviewPhotoPosts.publish.useMutation({
    onSuccess: async () => { setError(null); await photoHistory.refetch(); },
    onError: error => {
      setError(publishErrorMessage(error.message, 10));
      if (error.message === "AUTO_REVIEW_FACEBOOK_SERIES_PAGE_CHANGED") void pagePreference.refetch();
    },
  });
  const savePhotoDraft = trpc.marketplaceAutoReviewPhotoPosts.saveDraft.useMutation({
    onSuccess: async result => {
      setError(null);
      setDraftSavedAt(result.savedAt);
      await photoDraftQuery.refetch();
    },
    onError: () => setError("บันทึกฉบับร่าง Photo Post ไม่สำเร็จ งานยังไม่ถูกเผยแพร่ กรุณาลองอีกครั้ง"),
  });
  const reconcilePhoto = trpc.marketplaceAutoReviewPhotoPosts.reconcile.useMutation({
    onSuccess: async () => { await photoHistory.refetch(); },
    onError: () => setError("ตรวจสถานะ Photo Post กับ Facebook ไม่สำเร็จ กรุณาลองใหม่ภายหลัง"),
  });
  const confirmPhotoAbsent = trpc.marketplaceAutoReviewPhotoPosts.confirmAbsentAndAllowRetry.useMutation({
    onSuccess: async () => { setError(null); await photoHistory.refetch(); },
    onError: () => setError("ยืนยันการตรวจสอบโพสต์ไม่สำเร็จ กรุณาโหลดประวัติใหม่"),
  });
  const postPhotoAffiliateComment = trpc.marketplaceAutoReviewPhotoPosts.postAffiliateComment.useMutation({
    onSuccess: async () => { setError(null); await photoHistory.refetch(); },
    onError: () => setError("โพสต์ Affiliate Link ในคอมเมนต์ไม่สำเร็จ กรุณาตรวจสอบสิทธิ์เพจและสถานะโพสต์ก่อน"),
  });

  const reelCaption = reelDraftOverride?.caption ?? (props.initialCaption?.trim()
    ? props.initialCaption
    : readiness.data?.savedCaption ?? photoReadiness.data?.savedCaption ?? props.initialCaption ?? "");
  const sourceHashtags = reelDraftOverride?.hashtags ?? (props.initialHashtags?.length
    ? props.initialHashtags
    : readiness.data?.savedHashtags ?? photoReadiness.data?.savedHashtags ?? props.initialHashtags ?? []);
  const reelHashtags = sourceHashtags.map(tag => `#${tag.replace(/^#+/, "")}`).join(" ");
  const selectedPhotoVariant = photoVariant as PhotoVariant;
  const savedPhotoCaption = props.initialPhotoCaptions?.[selectedPhotoVariant];
  const usesSharedCarouselCaption = photoVariants.length > 1 || selectedPhotoVariant.startsWith("carousel_");
  const photoDraft = photoDrafts[selectedPhotoVariant] ?? {
    caption: usesSharedCarouselCaption ? photoReadiness.data?.savedCaption ?? savedPhotoCaption?.caption ?? "" : savedPhotoCaption?.caption ?? "",
    hashtags: (usesSharedCarouselCaption ? photoReadiness.data?.savedHashtags ?? savedPhotoCaption?.hashtags ?? [] : savedPhotoCaption?.hashtags ?? []).map(tag => `#${tag.replace(/^#+/, "")}`).join(" "),
  };
  const caption = format === "photo" ? photoDraft.caption : reelCaption;
  const hashtags = format === "photo" ? photoDraft.hashtags : reelHashtags;
  useEffect(() => {
    setManualPage(null);
    setFormat(props.initialFormat ?? "reel");
    setReelVideoSource("original");
    setCompositionImageVariant("caption_source");
    setOverlayPosition("bottom_center");
    setOverlayScalePercent(100);
    setCompositionJobToWatch(null);
    setPhotoVariant("caption_source");
    setPhotoVariants(props.initialPhotoVariants?.length ? props.initialPhotoVariants : ["caption_source"]);
    setPhotoDrafts({});
    setAffiliateMode("first_comment");
    setAiGenerated(true);
    setCommercialDisclosure("");
    setScheduleEnabled(false);
    setScheduleAt("");
    setError(null);
    setDraftSavedAt(null);
    setReelDraftOverride(null);
  }, [props.runId]);

  const initialPhotoVariantsKey = props.initialPhotoVariants?.join("|") ?? "";
  useEffect(() => {
    if (props.initialFormat === "photo") setFormat("photo");
    if (props.initialPhotoVariants?.length) {
      setPhotoVariants(props.initialPhotoVariants);
      setPhotoVariant(props.initialPhotoVariants[0]!);
    }
  }, [initialPhotoVariantsKey, props.initialFormat]);

  useEffect(() => {
    const watchedJob = compositionJobToWatch;
    if (!watchedJob?.jobId || watchedJob.imageVariant !== compositionImageVariant || watchedJob.compositionMode !== compositionMode || watchedJob.overlayPosition !== overlayPosition || watchedJob.overlayScalePercent !== overlayScalePercent) return;
    const data = composition.data;
    if (
      data?.jobId === watchedJob.jobId &&
      (data.state === "completed" || data.state === "failed")
    ) {
      setCompositionJobToWatch(current => current?.jobId === watchedJob.jobId ? null : current);
    }
  }, [composition.data, compositionImageVariant, compositionJobToWatch, compositionMode, overlayPosition, overlayScalePercent]);

  useEffect(() => {
    setPhotoDrafts({});
  }, [props.runId, props.photoImagesRevision]);

  const pagesForCurrentFormat = (format === "photo" ? photoReadiness.data?.pages : readiness.data?.pages) ?? [];
  const readyPages = pagesForCurrentFormat.filter(page => page.publishingReady &&
    (format === "photo" || reelTargetPlatform !== "instagram" || Boolean(page.instagramBusinessAccountId)));
  const preference = pagePreference.data;
  const overridePageId = (manualPage?.runId === props.runId ? manualPage.pageId : null) ?? preference?.pageId;
  const preferredPageId = reelTargetPlatform === "instagram"
    ? (manualPage?.runId === props.runId ? manualPage.pageId : null)
    : overridePageId ?? preference?.seriesPageId;
  const pageId = preferredPageId
    ? readyPages.some(page => page.id === preferredPageId) ? String(preferredPageId) : ""
    : (reelTargetPlatform === "instagram" || preference && (!preference.seriesRouting || preference.seriesRouting === "no_series")) && readyPages.length === 1
      ? String(readyPages[0].id)
      : "";
  const schedulePageId = Number(pageId);
  const canRecommendFacebookSchedule = scheduleEnabled && Boolean(pageId) && Number.isInteger(schedulePageId) &&
    (format === "photo" || reelTargetPlatform === "facebook");
  const scheduleSuggestionQuery = trpc.socialPublishing.recommendFacebookSchedule.useQuery(
    scheduleSuggestionInput
      ? { pageId: scheduleSuggestionInput.pageId, requestedAt: scheduleSuggestionInput.requestedAt }
      : { pageId: 1, requestedAt: new Date(0).toISOString() },
    {
      enabled: canRecommendFacebookSchedule &&
        Boolean(scheduleSuggestionInput && scheduleSuggestionInput.pageId === schedulePageId),
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: true,
    },
  );
  const activeScheduleSuggestion = scheduleSuggestionQuery.data && scheduleSuggestionInput &&
    scheduleSuggestionQuery.data.pageId === scheduleSuggestionInput.pageId &&
    scheduleSuggestionQuery.data.requestedAt === scheduleSuggestionInput.requestedAt
    ? scheduleSuggestionQuery.data
    : null;
  const scheduleIsBeforeQueueSuggestion = Boolean(scheduleEnabled && canRecommendFacebookSchedule && scheduleDate &&
    activeScheduleSuggestion && Number.isFinite(Date.parse(activeScheduleSuggestion.suggestedAt)) &&
    scheduleDate.getTime() < Date.parse(activeScheduleSuggestion.suggestedAt));
  const scheduleQueueCheckPending = Boolean(scheduleEnabled && canRecommendFacebookSchedule && (
    !activeScheduleSuggestion || scheduleSuggestionQuery.isFetching || scheduleSuggestionQuery.isError
  ));
  useEffect(() => {
    if (!canRecommendFacebookSchedule || !scheduleSuggestionInput) return;
    void scheduleSuggestionQuery.refetch();
  }, [reelVideoSource, history.dataUpdatedAt]);
  useEffect(() => {
    const isFacebook = format === "photo" || reelTargetPlatform === "facebook";
    if (!scheduleEnabled || !pageId || !Number.isInteger(schedulePageId) || !isFacebook) {
      setScheduleSuggestionInput(null);
      setScheduleManuallyEdited(false);
      return;
    }

    const initialValue = scheduleAtRef.current || toLocalDateTimeValueCeiling(new Date(Date.now() + scheduleMinimumMinutes * 60_000));
    const requestedAt = new Date(initialValue);
    if (!Number.isFinite(requestedAt.getTime())) return;
    if (!scheduleAtRef.current) setScheduleAt(initialValue);
    setScheduleSuggestionInput({ pageId: schedulePageId, requestedAt: requestedAt.toISOString(), initialValue });
  }, [format, pageId, reelTargetPlatform, reelVideoSource, scheduleEnabled, scheduleMinimumMinutes, schedulePageId]);
  useEffect(() => {
    const request = scheduleSuggestionInput;
    const result = activeScheduleSuggestion;
    if (!request || !result || scheduleAtRef.current !== request.initialValue || scheduleManuallyEdited) return;
    const suggestedValue = toLocalDateTimeValueCeiling(new Date(result.suggestedAt));
    if (suggestedValue !== scheduleAtRef.current) setScheduleAt(suggestedValue);
  }, [activeScheduleSuggestion, scheduleManuallyEdited, scheduleSuggestionInput]);
  const updateScheduleAt = (value: string | undefined) => {
    setScheduleAt(value ?? "");
    setScheduleManuallyEdited(Boolean(value));
    const requestedAt = value ? new Date(value) : null;
    if (value && requestedAt && Number.isFinite(requestedAt.getTime()) && canRecommendFacebookSchedule) {
      setScheduleSuggestionInput({
        pageId: schedulePageId,
        requestedAt: requestedAt.toISOString(),
        initialValue: value,
      });
    }
  };
  const useSeriesPage = reelTargetPlatform === "facebook" && Boolean(pageId && !overridePageId && preference?.seriesPageId);
  const pageDescription = reelTargetPlatform === "instagram"
    ? "เลือก Instagram Professional Account ที่เชื่อมกับ Facebook Page"
    : useSeriesPage
    ? "เลือกตามซีรีส์ของงานนี้ เปลี่ยนเพจได้ก่อนเผยแพร่"
    : pageId && overridePageId
      ? "เลือกเพจเองสำหรับงานนี้"
    : !pageId && preferredPageId
      ? "เพจปลายทางที่ตั้งไว้ยังเผยแพร่ไม่ได้ กรุณาเลือกเพจสำหรับงานนี้"
      : preference?.seriesRouting === "unlinked" || preference?.seriesRouting === "multiple_series"
        ? "เลือกเพจสำหรับงานนี้ หรือตั้งค่าเพจของซีรีส์ใน Social Channels"
        : undefined;

  const selectFacebookPage = (value: string) => {
    const selectedPageId = Number(value);
    if (!readyPages.some(page => page.id === selectedPageId)) return;
    setManualPage({ runId: props.runId, pageId: selectedPageId });
    setError(null);
    if (reelTargetPlatform === "facebook" && selectedPageId !== preference?.pageId) savePagePreference.mutate({ runId: props.runId, pageId: selectedPageId });
  };

  useEffect(() => {
    if (
      !photoReadiness.data ||
      photoReadiness.isFetching ||
      props.isPhotoImageGenerationInProgress
    ) return;
    const firstReady = photoReadiness.data?.imageVariants.find(photoVariantIsUsable);
    if (firstReady && !photoReadiness.data?.imageVariants.some(image => image.variant === photoVariant && photoVariantIsUsable(image))) {
      setPhotoVariant(firstReady.variant);
      setPhotoVariants([firstReady.variant as PhotoVariant]);
    }
    if (photoVariants.length && !photoVariants.every(variant => photoReadiness.data?.imageVariants.some(image => image.variant === variant && photoVariantIsUsable(image)))) {
      setPhotoVariants(firstReady ? [firstReady.variant as PhotoVariant] : []);
    }
  }, [photoReadiness.data, photoReadiness.isFetching, photoVariant, photoVariants, props.isPhotoImageGenerationInProgress]);

  useEffect(() => {
    const firstReady = photoReadiness.data?.imageVariants.find(photoVariantIsUsable);
    if (firstReady && !photoReadiness.data?.imageVariants.some(image => image.variant === compositionImageVariant && photoVariantIsUsable(image))) {
      setCompositionImageVariant(firstReady.variant as PhotoVariant);
    }
  }, [photoReadiness.data, compositionImageVariant]);

  useEffect(() => {
    if (reelVideoSource !== "video_with_ad") return;
    const readyOverlayImages = Object.entries(props.initialVideoOverlays?.variants ?? {})
      .filter(([, image]) =>
        (image?.status === "completed" || image?.status === "review_required") &&
        image.imageUrl
      );
    if (readyOverlayImages.length && !readyOverlayImages.some(([variant]) => variant === compositionImageVariant)) {
      setCompositionImageVariant(readyOverlayImages[0][0] as PhotoVariant);
    }
  }, [compositionImageVariant, props.initialVideoOverlays, reelVideoSource]);

  const blockedPhotoVariants = useMemo(() => {
    const blocked = new Set<string>();
    for (const item of photoHistory.data ?? []) {
      if (!PHOTO_VARIANT_BLOCKING.has(String(item.status))) continue;
      if (typeof item.selectedVariant === "string" && item.selectedVariant) blocked.add(item.selectedVariant);
      if (Array.isArray(item.selectedVariants)) {
        for (const variant of item.selectedVariants) if (typeof variant === "string") blocked.add(variant);
      } else if (typeof item.selectedVariant !== "string") {
        for (const variant of Object.keys(PHOTO_VARIANT_LABELS)) blocked.add(variant);
      }
    }
    return blocked;
  }, [photoHistory.data]);

  useEffect(() => {
    if (!blockedPhotoVariants.has(photoVariant)) return;
    const nextVariant = photoReadiness.data?.imageVariants.find(image => image.status === "completed" && !blockedPhotoVariants.has(image.variant));
    if (nextVariant) {
      setPhotoVariant(nextVariant.variant);
      setPhotoVariants([nextVariant.variant as PhotoVariant]);
    }
  }, [blockedPhotoVariants, photoReadiness.data, photoVariant]);

  const pages = readiness.data?.pages ?? [];
  const selectedPage = pages.find(page => String(page.id) === pageId);
  const reelHasNoProduct = readiness.data?.hasProduct === false;
  const photoHasNoProduct = photoReadiness.data?.hasProduct === false;
  const reelIsProductInspired = reelTargetPlatform === "facebook" && readiness.data?.contentMode === "product_inspired";
  const reelIsTipsKnowledge = readiness.data?.contentMode === "tips_knowledge_commerce";
  const photoIsProductInspired = photoReadiness.data?.contentMode === "product_inspired";
  const photoIsTipsKnowledge = photoReadiness.data?.contentMode === "tips_knowledge_commerce";
  const reelAffiliateMode: AffiliateMode = reelHasNoProduct
    ? "none"
    : reelIsProductInspired && !readiness.data?.hasAffiliateLink &&
      (affiliateMode === "description" || affiliateMode === "first_comment")
    ? "none"
    : reelIsTipsKnowledge && !readiness.data?.hasAffiliateLink &&
        (affiliateMode === "description" || affiliateMode === "first_comment")
      ? "none"
      : affiliateMode;
  const photoAffiliateMode: AffiliateMode = photoHasNoProduct
    ? "none"
    : photoIsProductInspired && !photoReadiness.data?.hasAffiliateLink &&
      (affiliateMode === "description" || affiliateMode === "first_comment")
    ? "none"
    : photoIsTipsKnowledge && !photoReadiness.data?.hasAffiliateLink &&
        (affiliateMode === "description" || affiliateMode === "first_comment")
      ? "none"
      : affiliateMode;
  const parsedHashtags = useMemo(() => normalizedHashtags(hashtags), [hashtags]);
  const tooManyHashtags = parsedHashtags.length > AUTO_REVIEW_PUBLISH_MAX_HASHTAGS;
  const invalidHashtags = tooManyHashtags || parsedHashtags.some(tag => !AUTO_REVIEW_PUBLISH_HASHTAG.test(tag));
  const readyVideoOverlayVariants = Object.entries(props.initialVideoOverlays?.variants ?? {}).flatMap(([variant, image]) =>
    (image?.status === "completed" || image?.status === "review_required") && image.imageUrl
      ? [{
          variant: variant as PhotoVariant,
          imageUrl: image.imageUrl,
          sourceLabel: image.sourceLabel,
          status: image.status,
          transparencyVerified: image.transparentTopFraction === 0.7,
        }]
      : []
  );
  const selectedCompositionArtifactId = reelVideoSource !== "original" && composition.data?.state === "completed"
    ? composition.data.artifactId
    : undefined;
  const compositionIsBeingPrepared = composeReel.isPending || Boolean(
    compositionJobToWatch &&
    compositionJobToWatch.imageVariant === compositionImageVariant &&
    compositionJobToWatch.compositionMode === compositionMode &&
    compositionJobToWatch.overlayPosition === overlayPosition &&
    compositionJobToWatch.overlayScalePercent === overlayScalePercent
  );
  const sourceReady = reelVideoSource === "original"
    ? Boolean(readiness.data?.finalArtifactId)
    : Boolean(selectedCompositionArtifactId && !composition.isFetching && !compositionIsBeingPrepared);
  const selectedVideoSource = reelVideoSource === "video_with_ad"
    ? "video_with_ad"
    : reelVideoSource === "split_screen" ? "split_screen" : "original";
  const selectedVideoSourceLabel = reelVideoSource === "video_with_ad"
    ? "วิดีโอพร้อมโฆษณา"
    : reelVideoSource === "split_screen" ? "วิดีโอแบ่งจอ" : "วิดีโอรวมเดิม";
  const selectedSourceHistory = (history.data ?? []).filter(item =>
    item.videoSource === selectedVideoSource &&
    (item.targetPlatform ?? "facebook") === reelTargetPlatform &&
    Number(item.pageId) === Number(pageId)
  );
  const selectedSourceAlreadyPublished = selectedSourceHistory.some(item => String(item.status) === "published");
  const selectedSourceActiveItem = selectedSourceHistory.find(item =>
    IN_PROGRESS.has(String(item.status)) || ["scheduled", "needs_user_action"].includes(String(item.status))
  );
  const activePublication = Boolean(selectedSourceActiveItem);
  const selectedSourceStatus = selectedSourceAlreadyPublished
    ? `${reelTargetPlatform === "instagram" ? "Instagram" : "Facebook"} ยืนยันเผยแพร่แล้ว`
    : selectedSourceActiveItem
      ? STATUS_LABELS[String(selectedSourceActiveItem.status)] ?? String(selectedSourceActiveItem.status)
      : selectedSourceHistory[0]
        ? STATUS_LABELS[String(selectedSourceHistory[0].status)] ?? String(selectedSourceHistory[0].status)
        : "ยังไม่เผยแพร่";
  const destinationLabel = reelTargetPlatform === "instagram" ? "บัญชี Instagram" : "Facebook Page";
  const reelBlockers: string[] = [];
  if (readiness.isError) reelBlockers.push("โหลดข้อมูลการเผยแพร่ไม่ได้ กรุณาโหลดหน้าใหม่");
  else if (!readiness.data) reelBlockers.push("กำลังตรวจความพร้อมของ Reel");
  else {
    if (!readiness.data.ready) {
      reelBlockers.push("ระบบยังไม่พร้อมเผยแพร่ กรุณาตรวจข้อความแจ้งเตือนด้านบน");
    }
    if (!sourceReady) reelBlockers.push(`รอให้${selectedVideoSourceLabel}พร้อมใช้งาน`);
    if (!pageId) {
      reelBlockers.push(readyPages.length
        ? `กรุณาเลือก ${destinationLabel} ที่จะเผยแพร่ด้านบน`
        : `ยังไม่มี${destinationLabel}ที่พร้อมเผยแพร่ ตรวจสอบสิทธิ์ใน Social Channels`);
    } else if (!selectedPage?.publishingReady) {
      reelBlockers.push(`${destinationLabel} ที่เลือกยังไม่พร้อมเผยแพร่ กรุณาตรวจสอบสิทธิ์หรือเลือกใหม่`);
    }
    if ((reelAffiliateMode === "description" || reelAffiliateMode === "first_comment") && !readiness.data.hasAffiliateLink) {
      reelBlockers.push("กรุณาเพิ่ม Affiliate Link หรือเลือกโพสต์โดยไม่แนบลิงก์");
    }
  }
  if (!caption.trim()) reelBlockers.push("กรุณาเพิ่ม Caption สำหรับโพสต์โซเชียล");
  if (caption.length > 2000) reelBlockers.push("ลด Caption ให้เหลือไม่เกิน 2,000 ตัวอักษร");
  if (commercialDisclosure.length > 500) reelBlockers.push("ลดข้อความเปิดเผยความสัมพันธ์เชิงพาณิชย์ให้เหลือไม่เกิน 500 ตัวอักษร");
  if (invalidHashtags) reelBlockers.push(tooManyHashtags ? "ลดแฮชแท็กให้เหลือไม่เกิน 20 รายการ" : "แก้ไขแฮชแท็กใน Caption ใช้ตัวอักษร ตัวเลข หรือขีดล่าง ไม่เกิน 80 ตัวต่อแท็ก");
  if (history.isLoading) reelBlockers.push("กำลังตรวจสอบประวัติการเผยแพร่");
  if (history.isError) reelBlockers.push("โหลดประวัติการเผยแพร่ไม่ได้ กรุณาโหลดหน้าใหม่");
  if (publish.isPending) reelBlockers.push("กำลังส่งคำขอเผยแพร่");
  if (savePagePreference.isPending) reelBlockers.push("กำลังบันทึกเพจที่เลือก");
  if (scheduleEnabled) {
    if (reelAffiliateMode === "manual_native") reelBlockers.push("ปิดการตั้งเวลาเพื่อส่งต่อให้ติดแท็กใน Facebook");
    if (!scheduleAt) reelBlockers.push("กรุณาเลือกวันและเวลาเผยแพร่");
    else if (scheduleIsTooSoon) reelBlockers.push(`เวลาที่เลือกใกล้เกินไป กรุณาเลือกเวลาล่วงหน้าอย่างน้อย ${scheduleMinimumMinutes} นาที`);
    if (scheduleQueueCheckPending) reelBlockers.push(scheduleSuggestionQuery.isError ? "ตรวจสอบคิวโพสต์ไม่ได้ กรุณาโหลดหน้าใหม่" : "กำลังตรวจสอบคิวโพสต์ของเพจ");
    else if (scheduleIsBeforeQueueSuggestion) reelBlockers.push("เวลาที่เลือกอยู่ก่อนคิวของเพจ กรุณาเลือกเวลาที่ระบบแนะนำหรือช้ากว่า");
  }
  const reelDisabled = activePublication || selectedSourceAlreadyPublished || reelBlockers.length > 0;
  const readyPhotoVariants = photoReadiness.data?.imageVariants.filter(photoVariantIsUsable) ?? [];
  const selectedPhotoVariantsNotReady = photoVariants.filter(variant =>
    !readyPhotoVariants.some(image => image.variant === variant)
  );
  const unavailablePhotoVariants = photoReadiness.data?.imageVariants.filter(image => image.status === "failed") ?? [];
  const selectedPhotoPage = (photoReadiness.data?.pages ?? []).find(page => String(page.id) === pageId);
  const selectedPhotoHistory = (photoHistory.data ?? []).filter(item => {
    const historicalVariants = Array.isArray(item.selectedVariants) && item.selectedVariants.length
      ? item.selectedVariants
      : item.selectedVariant ? [item.selectedVariant] : [];
    return historicalVariants.some(variant => photoVariants.includes(variant as PhotoVariant)) ||
      (!historicalVariants.length && PHOTO_VARIANT_BLOCKING.has(String(item.status)));
  });
  const photoHistoryHasUncertain = selectedPhotoHistory.some(item => PHOTO_VARIANT_BLOCKING.has(String(item.status)));
  const selectedPhotoAlreadyPublished = selectedPhotoHistory.some(item => String(item.status) === "published");
  const photoCanPublish = Boolean(
    !photoReadiness.isFetching && photoReadiness.data?.featureEnabled && photoVariants.length > 0 && (photoVariants.length === 1 || (photoVariants.length >= 4 && photoVariants.length <= 6)) && photoVariants.every(variant => readyPhotoVariants.some(image => image.variant === variant)) && selectedPhotoPage?.publishingReady && caption.trim() && caption.length <= 2000 &&
    commercialDisclosure.length <= 500 && !invalidHashtags &&
    (photoAffiliateMode === "description" ? photoReadiness.data?.hasAffiliateLink : photoAffiliateMode === "first_comment" ? photoReadiness.data?.hasAffiliateLink : photoAffiliateMode === "none" || photoAffiliateMode === "manual_native") &&
    !photoHistoryHasUncertain &&
    photoVariants.every(variant => !blockedPhotoVariants.has(variant)) &&
    !photoHistory.isLoading && !photoHistory.isError && !publishPhoto.isPending && !savePagePreference.isPending
  );

  const publishSelectedPhoto = () => {
    if (scheduleQueueCheckPending) {
      setError("ยังตรวจคิวของ Facebook Page ไม่เสร็จ กรุณารอสักครู่หรือลองตรวจใหม่");
      return;
    }
    if (scheduleIsTooSoon) {
      setError(`กรุณาเลือกเวลาอย่างน้อย ${scheduleMinimumMinutes} นาทีจากเวลาปัจจุบัน`);
      return;
    }
    if (scheduleIsBeforeQueueSuggestion) {
      setError("เวลาที่เลือกอยู่ก่อนคิวโพสต์ล่าสุด กรุณาเลือกเวลาแนะนำหรือหลังจากนั้น");
      return;
    }
    if (!photoCanPublish || (scheduleEnabled && (!scheduleAt || photoAffiliateMode === "manual_native"))) return;
    publishPhoto.mutate({
      runId: props.runId,
      pageId: Number(pageId),
      ...(useSeriesPage ? { useSeriesPage: true as const } : {}),
      ...(scheduleEnabled ? { scheduledAt: new Date(scheduleAt).toISOString() } : {}),
      snapshot: { variant: photoVariants[0] ?? "caption_source", variants: photoVariants, caption, hashtags: parsedHashtags, affiliateMode: photoAffiliateMode, commercialDisclosure },
    });
  };

  if (format === "photo") {
    return (
      <Card>
        <Collapsible defaultIsOpen={true} trigger={<Text type="label">เผยแพร่บน Facebook · Marketplace Auto Review</Text>}>
          <VStack gap={3}>
            <Heading level={3}>เผยแพร่บน Facebook</Heading>
            <HStack>
              <Button label="Facebook Reel" variant="secondary" onClick={() => setFormat("reel")} />
              <Button label="Facebook Photo Post" variant="primary" onClick={() => setFormat("photo")} />
            </HStack>
            <Text type="supporting" color="secondary">เลือกรูปเดียวสำหรับโพสต์ภาพปกติ หรือเลือก 4–6 ภาพเพื่อรวมเป็น Facebook โพสต์เดียว ระบบไม่สร้างภาพซ้ำ</Text>
            {photoReadiness.isFetching ? <Text>กำลังตรวจรูปและความพร้อมเผยแพร่</Text> : null}
            {photoReadiness.isError ? <Banner title="ตรวจความพร้อม Photo Post ไม่สำเร็จ" collapsible={false}><Text>กรุณาลองโหลดส่วนนี้ใหม่ก่อนเผยแพร่</Text></Banner> : null}
            {photoReadiness.data && !photoReadiness.data.featureEnabled ? <Banner title="ยังไม่ได้เปิด Meta Channels" collapsible={false}><Text>เปิดใช้ Meta Channels สำหรับ Workspace นี้ก่อนเผยแพร่</Text><Link href="/social/channels">ไปที่ Social Channels</Link></Banner> : null}
            {photoReadiness.data && !photoReadiness.isFetching && !readyPhotoVariants.length ? <Banner title="ยังไม่มีรูปที่พร้อมเผยแพร่" collapsible={false}><Text>{photoReadiness.data.reason || "สร้างภาพรีวิวสินค้าให้เสร็จก่อน"}</Text></Banner> : null}
            {photoReadiness.data && readyPhotoVariants.length && !photoReadiness.data.pages.some(page => page.publishingReady) ? (
              <Banner title="ยังไม่พร้อมเผยแพร่" collapsible={false}>
                <Text>Facebook Page ยังไม่เชื่อมต่อหรือยังไม่มีสิทธิ์เผยแพร่ กรุณาเชื่อมต่อ Meta App และเลือก Page ก่อน</Text>
                <Link href="/social/channels">ไปที่ Social Channels</Link>
              </Banner>
            ) : null}
            {readyPhotoVariants.length ? (
              <VStack gap={2}>
                <Text type="label">เลือกรูปสำหรับ Facebook Photo Post</Text>
                {selectedPhotoVariantsNotReady.length > 0 &&
                (props.isPhotoImageGenerationInProgress || photoReadiness.isFetching) ? (
                  <Banner title="กำลังเตรียมภาพที่เลือก" collapsible={false}>
                    <Text>ระบบจะเก็บรายการภาพที่เลือกไว้ระหว่างสร้างภาพและตรวจสถานะ ปุ่มเผยแพร่จะพร้อมเมื่อภาพที่เลือกโหลดครบและเงื่อนไขอื่นผ่าน</Text>
                  </Banner>
                ) : null}
                <Grid columns={{ minWidth: 220, max: 4 }} gap={2} align="start">
                  {readyPhotoVariants.map(image => (
                    <Card key={image.variant} variant="muted">
                      <CheckboxInput
                        label={PHOTO_VARIANT_LABELS[image.variant] ?? image.sourceLabel}
                        value={photoVariants.includes(image.variant as PhotoVariant)}
                        isDisabled={blockedPhotoVariants.has(image.variant)}
                        onChange={checked => {
                          const variant = image.variant as PhotoVariant;
                          setPhotoVariant(variant);
                          setPhotoVariants(current => {
                            if (!checked) return current.filter(item => item !== variant);
                            if (current.includes(variant)) return current;
                            if (current.length === 1 && !current[0].startsWith("carousel_") && !variant.startsWith("carousel_")) return [variant];
                            if (current.length === 1 && !current[0].startsWith("carousel_") && variant.startsWith("carousel_")) return [variant];
                            return [...current, variant];
                          });
                        }}
                      />
                      <AuthenticatedMediaImage
                        src={image.imageUrl!}
                        alt={image.sourceLabel}
                        style={{
                          aspectRatio: "4 / 5",
                          borderRadius: "var(--radius-md)",
                          objectFit: "contain",
                          width: "min(100%, calc(var(--spacing-12) * 3.5))",
                        }}
                      />
                    </Card>
                  ))}
                </Grid>
                {readyPhotoVariants.filter(image => image.status === "review_required").map(image => (
                  <Banner key={`brand-review-${image.variant}`} title={`ตรวจภาพก่อนใช้: ${PHOTO_VARIANT_LABELS[image.variant] ?? image.sourceLabel}`} collapsible={false}>
                    <Text>{marketplaceSocialImageFailureMessage(image.errorCode)}</Text>
                  </Banner>
                ))}
                <Text type="supporting" color={photoVariants.length === 1 || (photoVariants.length >= 4 && photoVariants.length <= 6) ? "secondary" : "primary"}>
                  เลือกอยู่ {photoVariants.length} ภาพ · โพสต์ชุดต้องเลือก 4–6 ภาพ
                </Text>
              </VStack>
            ) : null}
            {blockedPhotoVariants.size ? <Text type="supporting" color="secondary">ปิดตัวเลือกภาพที่เผยแพร่แล้วหรือมีคำขอส่งอยู่ เพื่อป้องกันการโพสต์ภาพเดิมซ้ำ</Text> : null}
            <Selector
              label="Facebook Page"
              description={pageDescription}
              options={(photoReadiness.data?.pages ?? []).map(page => ({ value: String(page.id), label: page.label, disabled: !page.publishingReady, description: page.publishingIssue ?? undefined }))}
              value={pageId}
              onChange={selectFacebookPage}
              placeholder="เลือก Page ที่จะเผยแพร่"
              emptyText="ยังไม่มี Page ที่เปิดใช้การเผยแพร่"
              isDisabled={!(photoReadiness.data?.pages.length)}
              width="100%"
            />
            <VStack gap={1}>
              <MarketplaceAutoReviewContentModeNotice contentMode={photoReadiness.data?.contentMode} />
              <Heading level={4}>Caption Facebook สำหรับภาพนี้ · แยกจาก Reel</Heading>
              <Text>
                {savedPhotoCaption?.status === "completed"
                  ? "Caption นี้สร้างจากภาพที่เลือกแล้ว และแก้ไขก่อนเผยแพร่ได้"
                  : savedPhotoCaption?.status === "queued" || savedPhotoCaption?.status === "running"
                    ? "กำลังสร้าง Caption เฉพาะภาพนี้ด้วย Skill"
                    : savedPhotoCaption?.status === "failed"
                      ? "สร้าง Caption ไม่สำเร็จ ลองใหม่จากส่วนภาพโพสต์ Facebook"
                      : "ยังไม่มี Caption เฉพาะภาพนี้ สามารถเขียนเองหรือรอระบบสร้างให้เมื่อภาพเสร็จ"}
              </Text>
            </VStack>
            <TextArea
              label="Caption สำหรับภาพนี้"
              value={caption}
              onChange={value =>
                setPhotoDrafts(current => ({
                  ...current,
                  [selectedPhotoVariant]: { ...photoDraft, caption: value },
                }))
              }
              rows={8}
              maxLength={2000}
              width="100%"
              placeholder="Caption Facebook ที่สร้างจากภาพนี้จะแสดงที่นี่"
            />
            <TextArea
              label="Hashtag สำหรับภาพนี้"
              value={hashtags}
              onChange={value =>
                setPhotoDrafts(current => ({
                  ...current,
                  [selectedPhotoVariant]: { ...photoDraft, hashtags: value },
                }))
              }
              rows={2}
              maxLength={309}
              width="100%"
              placeholder="#แต่งบ้าน #ของใช้ในบ้าน"
            />
            {invalidHashtags ? <Text>{tooManyHashtags ? "ใช้แฮชแท็กได้ไม่เกิน 20 รายการ" : "มีแฮชแท็กที่ใช้ไม่ได้ กรุณาตรวจในส่วน Caption สำหรับโพสต์โซเชียล แต่ละแท็กใช้ได้ไม่เกิน 80 ตัวอักษร และใช้ตัวอักษร ตัวเลข หรือขีดล่าง"}</Text> : null}
            <Selector
              label="ตำแหน่ง Affiliate Link เดิม"
              value={photoAffiliateMode}
              onChange={value => setAffiliateMode(value as AffiliateMode)}
              options={[
                { value: "description", label: "แนบในคำอธิบายโพสต์", disabled: !photoReadiness.data?.hasAffiliateLink },
                { value: "first_comment", label: "ใส่ในความคิดเห็นแรก", disabled: !photoReadiness.data?.hasAffiliateLink },
                { value: "manual_native", label: "นำไปติดแท็กผ่าน Facebook ด้วยตนเอง", disabled: photoHasNoProduct },
                { value: "none", label: "ไม่ใส่ Affiliate link" },
              ]}
              width="100%"
            />
            <Text type="supporting" color="secondary">
              Affiliate Link เดิม: {photoReadiness.data?.hasAffiliateLink ? "Available" : "Not configured"} · {photoAffiliateMode === "none" ? "โพสต์นี้จะไม่แนบ URL และไม่สร้างคอมเมนต์ Affiliate" : "ระบบใช้ URL ที่บันทึกไว้และคง tracking เดิม"}
            </Text>
            {photoHasNoProduct ? <Text type="supporting" color="secondary">งานนี้ไม่มีสินค้า ระบบจึงเลือกโพสต์โดยไม่ใส่ Affiliate link ให้อัตโนมัติ</Text> : (photoIsProductInspired || photoIsTipsKnowledge) && !photoReadiness.data?.hasAffiliateLink ? <Text type="supporting" color="secondary">โพสต์โหมดนี้ได้แม้ไม่มี Affiliate Link; ระบบจะไม่แนบ URL และไม่สร้างคอมเมนต์ Affiliate</Text> : null}
            {photoAffiliateMode === "first_comment" && selectedPhotoPage?.firstCommentReady ? <Text type="supporting" color="secondary">หลังเผยแพร่ภาพแล้ว ระบบจะรอให้ Facebook ประมวลผลเสร็จและสถานะคงที่ก่อน จึงส่ง Affiliate Link เป็นความคิดเห็นแรกให้อัตโนมัติ</Text> : null}
            {photoAffiliateMode === "first_comment" && selectedPhotoPage && !selectedPhotoPage.firstCommentReady ? <Banner title="ยังส่ง Affiliate Link ในคอมเมนต์อัตโนมัติไม่ได้" collapsible={false}><Text>ภาพยังเผยแพร่ได้ แต่ Facebook Page นี้ต้องมีสิทธิ์ pages_manage_engagement ก่อน ระบบจึงจะส่งลิงก์เป็นความคิดเห็นแรกได้ หลังโพสต์สำเร็จจะมีปุ่มให้ยืนยันส่งอีกครั้ง</Text></Banner> : null}
            <CheckboxInput label="ตั้งเวลาโพสต์" value={scheduleEnabled} onChange={enabled => {
              setScheduleEnabled(enabled);
              if (enabled) {
                setScheduleClockNow(Date.now());
                setScheduleAt(toLocalDateTimeValueCeiling(new Date(Date.now() + scheduleMinimumMinutes * 60_000)));
                setScheduleManuallyEdited(false);
              }
            }} />
            {scheduleEnabled ? <VStack gap={1}>
              <DateTimeInput label="วันและเวลาเผยแพร่" value={scheduleAt || undefined} onChange={updateScheduleAt} min={scheduleMinimumValue} max={toLocalDateTimeValue(new Date(Date.now() + 30 * 24 * 60 * 60_000))} hourFormat="24h" />
              <Text type="supporting" color="secondary">ตั้งเวลาได้ล่วงหน้า {scheduleMinimumMinutes} นาทีถึง 30 วัน ตามเขตเวลาของเครื่องนี้</Text>
              {scheduleIsTooSoon ? <Text type="supporting" color="secondary">เวลาที่เลือกใกล้หรือผ่านเวลาปัจจุบันเกินไป กรุณาเลือกเวลาใหม่ ระบบจะตรวจซ้ำก่อนบันทึก</Text> : null}
              {scheduleIsBeforeQueueSuggestion ? <Text type="supporting" color="secondary">เวลาที่เลือกชนกับคิวโพสต์ล่าสุด กรุณาเลือกเวลาแนะนำหรือหลังจากนั้น</Text> : null}
              <ScheduleQueueHint
                isFacebook={format === "photo" || reelTargetPlatform === "facebook"}
                isChecking={scheduleSuggestionQuery.isFetching && !activeScheduleSuggestion}
                isError={scheduleSuggestionQuery.isError}
                isManuallyEdited={scheduleManuallyEdited}
                latestScheduledAt={activeScheduleSuggestion?.latestScheduledAt ?? null}
                suggestedAt={activeScheduleSuggestion?.suggestedAt ?? null}
              />
              <Text type="supporting" color="secondary">Photo Post ใช้ Worker ส่งตามเวลาที่ตั้งไว้</Text>
            </VStack> : null}
            <TextArea label="ข้อความเปิดเผยความสัมพันธ์เชิงพาณิชย์ (ถ้ามี)" value={commercialDisclosure} onChange={setCommercialDisclosure} rows={2} maxLength={500} width="100%" placeholder="เว้นว่างได้ หากระบุไว้ใน Caption แล้วหรือไม่มีข้อความเพิ่มเติม" />
            <Banner title="ภาพนี้สร้างด้วย AI" collapsible={false}><Text>กรุณาตรวจและเปิดเผยตามข้อกำหนดของ Facebook ก่อนเผยแพร่ การเผยแพร่ภาพผ่าน API นี้ไม่มีช่องส่งค่า is_ai_generated โดยเฉพาะ</Text></Banner>
            {photoHistoryHasUncertain ? <Banner title={selectedPhotoAlreadyPublished ? "ภาพนี้เผยแพร่แล้ว" : "ต้องตรวจสอบสถานะก่อนส่งซ้ำ"} collapsible={false}><Text>{selectedPhotoAlreadyPublished ? "ภาพที่เลือกนี้มีประวัติ Facebook ยืนยันเผยแพร่แล้ว เลือกภาพอื่นเพื่อสร้างโพสต์ใหม่" : "Facebook อาจได้รับคำขอของภาพที่เลือกแล้ว กรุณาตรวจประวัติก่อนส่งภาพเดิมซ้ำ"}</Text></Banner> : null}
            {photoDraftQuery.data ? <Banner title="มีฉบับร่าง Photo Post ที่ยังไม่เผยแพร่" collapsible={false}><Text>บันทึกเมื่อ {formatScheduledAt(photoDraftQuery.data.savedAt) ?? photoDraftQuery.data.savedAt}</Text><Button label="โหลดฉบับร่าง" variant="secondary" onClick={restorePhotoDraft} /></Banner> : null}
            {draftSavedAt ? <Banner title="บันทึกฉบับร่างแล้ว" collapsible={false}><Text>ฉบับร่างนี้ยังไม่ถูกส่งไป Facebook</Text></Banner> : null}
            {error ? <Banner title="ส่งงานไม่สำเร็จ" collapsible={false}><Text>{error}</Text></Banner> : null}
            <HStack hAlign="end">
              <Button label="บันทึกฉบับร่าง Photo Post" variant="secondary" isLoading={savePhotoDraft.isPending} isDisabled={!caption.trim() || invalidHashtags} onClick={savePhotoUnpublishedDraft} />
          <Button label={photoAffiliateMode === "manual_native" ? "เตรียมข้อความและภาพสำหรับติดแท็กใน Facebook" : scheduleEnabled ? "ตั้งเวลา Photo Post" : "เผยแพร่ Photo Post"} variant="primary" isLoading={publishPhoto.isPending} isDisabled={!photoCanPublish || (scheduleEnabled && (!scheduleAt || scheduleIsTooSoon || scheduleIsBeforeQueueSuggestion || scheduleQueueCheckPending || photoAffiliateMode === "manual_native"))} onClick={publishSelectedPhoto} />
            </HStack>
            <Heading level={4}>สถานะและประวัติ Photo Post</Heading>
            {photoHistory.isLoading ? <Text>กำลังโหลดประวัติ</Text> : null}
            {photoHistory.isError ? <Text>โหลดประวัติไม่สำเร็จ กรุณาลองใหม่ก่อนส่งงาน</Text> : null}
            {!photoHistory.isLoading && !photoHistory.isError && !photoHistory.data?.length ? <Text type="supporting" color="secondary">ยังไม่มีประวัติ Photo Post</Text> : null}
            {(photoHistory.data ?? []).map(item => {
              const status = String(item.status);
              const permalink = safeFacebookPermalink(item.permalink) ?? (item.status === "published" ? facebookPostFallback(item.providerPostId) : null);
              return <VStack key={item.id} gap={1}>
                <Text type="label">{PHOTO_VARIANT_LABELS[String(item.selectedVariant)] ?? "Facebook Photo Post"} · {STATUS_LABELS[status] ?? status}</Text>
                {status === "scheduled" && item.scheduledAt ? <Text type="supporting">กำหนดเผยแพร่ {formatScheduledAt(item.scheduledAt)}</Text> : null}
                <Text type="supporting">Affiliate: {String(item.affiliateLinkStatus)}{item.affiliateCommentStatus ? ` · คอมเมนต์: ${COMMENT_STATUS_LABELS[String(item.affiliateCommentStatus)] ?? String(item.affiliateCommentStatus)}` : ""} · การเปิดเผยเชิงพาณิชย์: {String(item.commercialDisclosureStatus)} · การระบุยอดขาย: {String(item.attributionVerificationStatus)}</Text>
                {item.affiliateCommentStatus === "waiting_for_facebook" ? <Banner title="รอ Facebook ประมวลผลก่อนส่ง Affiliate Link" collapsible={false}><Text>โพสต์เผยแพร่แล้ว ระบบกำลังตรวจสถานะกับ Facebook และจะส่งลิงก์ในความคิดเห็นแรกเมื่อสถานะพร้อมและคงที่ การรอนี้ไม่เปลี่ยนสถานะการเผยแพร่โพสต์</Text></Banner> : null}
                {item.affiliateCommentStatus === "pending_confirmation" ? <Banner title="งานคอมเมนต์ค้างรอยืนยัน" collapsible={false}><Text>โพสต์ Facebook สำเร็จแล้ว แต่ยังไม่ได้ส่ง Affiliate Link กรุณาตรวจสอบโพสต์และลิงก์ แล้วกดยืนยันส่งคอมเมนต์</Text></Banner> : null}
                {item.affiliateCommentStatus === "uncertain" ? <Banner title="ตรวจคอมเมนต์ Affiliate ก่อนส่งซ้ำ" collapsible={false}><Text>Facebook อาจรับคอมเมนต์แล้ว กรุณาเปิดโพสต์ตรวจสอบก่อน เพื่อป้องกันการลงลิงก์ซ้ำ</Text></Banner> : null}
                {item.providerPostId ? <Text type="supporting">Facebook ID: {item.providerPostId}</Text> : null}
                {status === "published" && item.providerPostId && photoReadiness.data?.hasAffiliateLink && item.affiliateCommentStatus === "pending_confirmation" ? (
                  <Button label="ยืนยันส่ง Affiliate Link ในคอมเมนต์" variant="primary" isLoading={postPhotoAffiliateComment.isPending} onClick={() => postPhotoAffiliateComment.mutate({ postId: item.id, confirmPendingConfirmation: true })} />
                ) : null}
                {status === "published" && item.providerPostId && photoReadiness.data?.hasAffiliateLink && (item.affiliateCommentStatus === "uncertain" || ((!item.affiliateCommentStatus || item.affiliateCommentStatus === "needs_user_action") && ["none", "pending_first_comment", "comment_permission_missing", "manual_handoff"].includes(String(item.affiliateLinkStatus)))) ? (
                  <Button label={item.affiliateCommentStatus === "uncertain" ? "ตรวจแล้วไม่พบคอมเมนต์ · ส่งใหม่" : "เพิ่มงาน Affiliate Link ในคอมเมนต์"} variant="secondary" isLoading={postPhotoAffiliateComment.isPending} onClick={() => {
                    const confirmNoExistingComment = item.affiliateCommentStatus === "uncertain";
                    if (confirmNoExistingComment && !window.confirm("กรุณาตรวจโพสต์บน Facebook ก่อน หากไม่พบคอมเมนต์ Affiliate ให้กดยืนยันส่งใหม่")) return;
                    postPhotoAffiliateComment.mutate({ postId: item.id, ...(confirmNoExistingComment ? { confirmNoExistingComment: true } : { prepareConfirmation: true }) });
                  }} />
                ) : null}
                {item.affiliateCommentStatus === "requesting" ? <Text>กำลังส่ง Affiliate Link ไปยังคอมเมนต์ Facebook</Text> : null}
                {item.errorMessage ? <Text>{item.errorMessage}</Text> : null}
                {item.manualHandoff && typeof item.manualHandoff === "object" ? <VStack gap={1}>
                  <Text>{String((item.manualHandoff as Record<string, unknown>).instructions ?? "ใช้ Facebook เพื่อเผยแพร่และติดแท็กสินค้าด้วยตนเอง")}</Text>
                  {(item.manualHandoff as Record<string, unknown>).imageUrl ? <AuthenticatedMediaImage src={String((item.manualHandoff as Record<string, unknown>).imageUrl)} alt="ภาพที่เตรียมไว้สำหรับ Facebook" style={{ aspectRatio: "4 / 5", borderRadius: "var(--radius-md)", objectFit: "contain", width: "100%" }} /> : null}
                  {(item.manualHandoff as Record<string, unknown>).affiliateUrl ? <Text>Affiliate URL: {String((item.manualHandoff as Record<string, unknown>).affiliateUrl)}</Text> : null}
                  <Link href="/library">เปิด Library</Link>
                </VStack> : null}
                {item.canReconcile && status !== "published" ? <Button label="ตรวจสถานะกับ Facebook" variant="secondary" isLoading={reconcilePhoto.isPending} onClick={() => reconcilePhoto.mutate({ postId: item.id })} /> : null}
                {item.canConfirmNoPhotoExists ? <Button label="ตรวจแล้วไม่พบโพสต์ · อนุญาตให้ส่งใหม่" variant="secondary" isLoading={confirmPhotoAbsent.isPending} onClick={() => {
                  if (!window.confirm("กรุณาเปิด Facebook Page และตรวจว่าไม่มีภาพโพสต์นี้จริง การยืนยันจะปลดล็อกให้ส่งภาพเดิมใหม่ได้")) return;
                  confirmPhotoAbsent.mutate({ postId: item.id, confirmNoExistingPost: true });
                }} /> : null}
                {permalink ? <Link href={permalink} target="_blank" isStandalone isExternalLink hasUnderline>ดู Photo Post บน Facebook</Link> : null}
              </VStack>;
            })}
          </VStack>
        </Collapsible>
      </Card>
    );
  }

  const submit = () => {
    if (scheduleQueueCheckPending) {
      setError("ยังตรวจคิวของ Facebook Page ไม่เสร็จ กรุณารอสักครู่หรือลองตรวจใหม่");
      return;
    }
    if (scheduleIsTooSoon) {
      setError(`กรุณาเลือกเวลาอย่างน้อย ${scheduleMinimumMinutes} นาทีจากเวลาปัจจุบัน`);
      return;
    }
    if (scheduleIsBeforeQueueSuggestion) {
      setError("เวลาที่เลือกอยู่ก่อนคิวโพสต์ล่าสุด กรุณาเลือกเวลาแนะนำหรือหลังจากนั้น");
      return;
    }
    if (reelDisabled) return;
    publish.mutate({
      runId: props.runId,
      pageId: Number(pageId),
      targetPlatform: reelTargetPlatform,
      ...(useSeriesPage ? { useSeriesPage: true as const } : {}),
      ...(scheduleEnabled ? { scheduledAt: new Date(scheduleAt).toISOString() } : {}),
      snapshot: {
        caption,
        hashtags: parsedHashtags,
        affiliateMode: reelAffiliateMode,
        aiGenerated,
        commercialDisclosure,
        ...(selectedCompositionArtifactId ? {
          compositionArtifactId: selectedCompositionArtifactId,
          compositionImageVariant,
          compositionMode,
          ...(compositionMode === "video_ad_overlay" ? {
            compositionOverlayPosition: overlayPosition,
            compositionOverlayScalePercent: overlayScalePercent,
          } : {}),
        } : {}),
      },
    });
  };

  const saveReelUnpublishedDraft = () => {
    if (!caption.trim() || invalidHashtags) return;
    saveReelDraft.mutate({
      runId: props.runId,
      snapshot: {
        caption,
        hashtags: parsedHashtags,
        affiliateMode: reelAffiliateMode,
        aiGenerated,
        commercialDisclosure,
        ...(selectedCompositionArtifactId ? {
          compositionArtifactId: selectedCompositionArtifactId,
          compositionImageVariant,
          compositionMode,
          ...(compositionMode === "video_ad_overlay" ? {
            compositionOverlayPosition: overlayPosition,
            compositionOverlayScalePercent: overlayScalePercent,
          } : {}),
        } : {}),
      },
    });
  };

  function savePhotoUnpublishedDraft() {
    if (!caption.trim() || invalidHashtags) return;
    savePhotoDraft.mutate({
      runId: props.runId,
      snapshot: {
        variant: selectedPhotoVariant,
        variants: photoVariants,
        caption,
        hashtags: parsedHashtags,
        affiliateMode: photoAffiliateMode,
        commercialDisclosure,
      },
    });
  }

  const restoreReelDraft = () => {
    const snapshot = asRecord(reelDraftQuery.data?.snapshot);
    const hashtags = savedDraftHashtags(snapshot?.hashtags);
    if (!snapshot || typeof snapshot.caption !== "string" || !snapshot.caption.trim() || !hashtags || !isAffiliateMode(snapshot.affiliateMode)) return;
    setReelDraftOverride({ caption: snapshot.caption, hashtags });
    if (typeof snapshot.compositionImageVariant === "string" && Object.hasOwn(PHOTO_VARIANT_LABELS, snapshot.compositionImageVariant)) {
      setCompositionImageVariant(snapshot.compositionImageVariant as PhotoVariant);
    }
    if (isOverlayPosition(snapshot.compositionOverlayPosition)) setOverlayPosition(snapshot.compositionOverlayPosition);
    else setOverlayPosition("bottom_center");
    if (typeof snapshot.compositionOverlayScalePercent === "number" && snapshot.compositionOverlayScalePercent >= 25 && snapshot.compositionOverlayScalePercent <= 100 && snapshot.compositionOverlayScalePercent % 5 === 0) {
      setOverlayScalePercent(snapshot.compositionOverlayScalePercent);
    } else setOverlayScalePercent(100);
    setReelVideoSource(typeof snapshot.compositionArtifactId !== "string"
      ? "original"
      : snapshot.compositionMode === "video_ad_overlay" ? "video_with_ad" : "split_screen");
    setAffiliateMode(snapshot.affiliateMode);
    setAiGenerated(typeof snapshot.aiGenerated === "boolean" ? snapshot.aiGenerated : true);
    setCommercialDisclosure(typeof snapshot.commercialDisclosure === "string" ? snapshot.commercialDisclosure : "");
    setScheduleEnabled(false);
    setScheduleAt("");
    setDraftSavedAt(null);
    setError(null);
  };

  function restorePhotoDraft() {
    const snapshot = asRecord(photoDraftQuery.data?.snapshot);
    const hashtags = savedDraftHashtags(snapshot?.hashtags);
    if (!snapshot || typeof snapshot.caption !== "string" || !snapshot.caption.trim() || !hashtags || !isAffiliateMode(snapshot.affiliateMode) ||
        typeof snapshot.variant !== "string" || !Object.hasOwn(PHOTO_VARIANT_LABELS, snapshot.variant)) return;
    const variant = snapshot.variant as PhotoVariant;
    const variants = Array.isArray(snapshot.variants)
      ? snapshot.variants.filter((value): value is PhotoVariant => typeof value === "string" && Object.hasOwn(PHOTO_VARIANT_LABELS, value))
      : [variant];
    setPhotoVariant(variant);
    setPhotoVariants(variants.length ? variants : [variant]);
    setPhotoDrafts(current => ({ ...current, [variant]: { caption: snapshot.caption as string, hashtags: hashtags.join(" ") } }));
    setAffiliateMode(snapshot.affiliateMode);
    setCommercialDisclosure(typeof snapshot.commercialDisclosure === "string" ? snapshot.commercialDisclosure : "");
    setScheduleEnabled(false);
    setScheduleAt("");
    setDraftSavedAt(null);
    setError(null);
  }

  return (
    <Card>
      <Collapsible defaultIsOpen={props.initialFormat === "photo"} trigger={<Text type="label">เผยแพร่บน Facebook · Marketplace Auto Review</Text>}>
      <VStack gap={3}>
        <HStack>
          <Button label="Facebook Reel" variant="primary" onClick={() => setFormat("reel")} />
          <Button label="Facebook Photo Post" variant="secondary" onClick={() => setFormat("photo")} />
        </HStack>
        <Heading level={3}>เผยแพร่ {reelTargetPlatform === "instagram" ? "Instagram" : "Facebook"} Reel</Heading>
        <Text type="supporting" color="secondary">
          {reelVideoSource === "original"
            ? "โพสต์วิดีโอรวมของงานเดิม"
            : reelVideoSource === "video_with_ad"
              ? "โพสต์วิดีโอแนวตั้งที่ render พร้อม PNG โฆษณาซ้อนด้านล่าง"
              : "โพสต์ Reel แบ่งจอเพิ่ม โดยวิดีโอรวมเดิมยังเลือกโพสต์ได้แยกต่างหาก"} พร้อม Caption และ Hashtag จากส่วน Caption สำหรับโพสต์โซเชียล
        </Text>
        {readiness.isLoading ? <Text>กำลังตรวจความพร้อมเผยแพร่</Text> : null}
        {readiness.isError ? (
          <Banner title="ยังเปิดใช้ Facebook Publishing ไม่ได้" collapsible={false}>
            <Text>ตรวจการเปิดใช้ Meta Channels และเชื่อมต่อ Facebook Page ในหน้าตั้งค่า Social Channels</Text>
            <Link href="/social/channels">ไปที่ Social Channels</Link>
          </Banner>
        ) : null}
        {readiness.data && !readiness.data.ready ? (
          <Banner title="ยังไม่พร้อมเผยแพร่" collapsible={false}>
            <Text>{readiness.data.reason?.replace(/^[A-Z0-9_]+:\s*/, "") || "ตรวจไฟล์วิดีโอรวมและการเชื่อมต่อ Facebook Page"}</Text>
          </Banner>
        ) : null}
        <RadioList
          label="แพลตฟอร์มที่จะเผยแพร่ Reel"
          value={reelTargetPlatform}
          onChange={value => {
            const platform = value as "facebook" | "instagram";
            setReelTargetPlatform(platform);
            setAffiliateMode(platform === "instagram" ? "description" : "first_comment");
            setError(null);
          }}
          orientation="horizontal"
        >
          <RadioListItem value="facebook" label="Facebook Reel" description="เผยแพร่ไปยัง Page ที่เลือก" />
          <RadioListItem value="instagram" label="Instagram Reel" description="เผยแพร่ไปยัง Instagram Professional Account ที่เชื่อมกับ Page" />
        </RadioList>
        <RadioList
          label="เลือกวิดีโอสำหรับโพสต์ Reel"
          value={reelVideoSource}
          onChange={value => setReelVideoSource(value as "original" | "split_screen" | "video_with_ad")}
          orientation="horizontal"
        >
          <RadioListItem value="original" label="วิดีโอ" description="โพสต์วิดีโอรวมของทุกช็อต" />
          <RadioListItem value="split_screen" label="วิดีโอแบบแบ่งจอ 1:1" description="สร้างโพสต์วิดีโอเพิ่มแบบสี่เหลี่ยม วางวิดีโอซ้ายและภาพที่เลือกขวา พร้อมเติมสีและข้อความในขอบว่างโดยไม่ยืดภาพ" />
          <RadioListItem value="video_with_ad" label="วิดีโอพร้อมโฆษณา" description="ซ้อน PNG โปร่งใสด้านล่างบนวิดีโอแนวตั้ง 9:16" />
        </RadioList>
        {reelVideoSource === "original" && readiness.data?.finalVideoUrl ? (
          <video src={readiness.data.finalVideoUrl} controls playsInline style={{ aspectRatio: "9 / 16", borderRadius: "var(--radius-md)", maxHeight: "min(70vh, calc(var(--spacing-12) * 12))", width: "auto" }} />
        ) : null}
        {reelVideoSource === "split_screen" ? (
          <VStack gap={2}>
            <Text type="supporting" color="secondary">วิดีโอแบบแบ่งจอจะเรนเดอร์เป็น 1:1 (1080 × 1080) และเป็นโพสต์เพิ่มเติม วิดีโอรวมเดิมกับภาพทั้งสามใบไม่ถูกแก้ไข Meta แนะนำ 9:16 สำหรับ Reel; วิดีโอ 1:1 อาจไม่เต็มจอหรืออาจไม่รองรับในบางปลายทาง</Text>
            {!hasFinalVideo ? (
              <Banner title="ยัง Render Reel แบ่งจอไม่ได้" collapsible={false}>
                <Text>งานนี้ยังไม่มีไฟล์วิดีโอรวม ต้องสร้างวิดีโอจริงและรอให้ Render วิดีโอรวมเสร็จก่อน หากงานสร้างไว้เฉพาะ Prompt ให้กลับไปสร้างงานโดยเปิดสร้างวิดีโอจริง</Text>
              </Banner>
            ) : null}
            {readyPhotoVariants.length ? (
              <RadioList
                label="เลือกรูปหนึ่งใบไว้ฝั่งขวาของ Reel"
                value={compositionImageVariant}
                onChange={value => setCompositionImageVariant(value as PhotoVariant)}
                orientation="horizontal"
                controlStyle={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, calc(var(--spacing-12) * 4.5)), calc(var(--spacing-12) * 4.5)))" }}
              >
                {readyPhotoVariants.map(image => (
                  <RadioListItem key={image.variant} value={image.variant} align="first-line" label={PHOTO_VARIANT_LABELS[image.variant] ?? image.sourceLabel} description={
                    <AuthenticatedMediaImage src={image.imageUrl!} alt={image.sourceLabel} style={{ aspectRatio: "4 / 5", borderRadius: "var(--radius-md)", objectFit: "contain", width: "min(100%, calc(var(--spacing-12) * 3.5))" }} />
                  } />
                ))}
              </RadioList>
            ) : <Text>ยังไม่มีภาพที่สร้างเสร็จ เลือกใช้รูปแบบเดิมได้ หรือกลับมาสร้าง Reel แบ่งจอภายหลัง</Text>}
            {readyPhotoVariants.filter(image => image.status === "review_required").map(image => (
              <Banner key={`brand-review-${image.variant}`} title={`ตรวจภาพก่อนใช้: ${PHOTO_VARIANT_LABELS[image.variant] ?? image.sourceLabel}`} collapsible={false}>
                <Text>{marketplaceSocialImageFailureMessage(image.errorCode)}</Text>
              </Banner>
            ))}
            {readyPhotoVariants.filter(image => image.repairRequested).map(image => (
              <Text key={`repairing-${image.variant}`} type="supporting" color="secondary">
                กำลังสร้างภาพทดแทน {PHOTO_VARIANT_LABELS[image.variant] ?? image.variant} — ใช้ภาพเดิม render ได้ระหว่างนี้
              </Text>
            ))}
            {unavailablePhotoVariants.map(image => (
              <Text key={`unavailable-${image.variant}`} type="supporting" color="primary">
                {PHOTO_VARIANT_LABELS[image.variant] ?? image.variant}: {marketplaceSocialImageFailureMessage(image.errorCode)} กลับไปที่ส่วนภาพโพสต์เพื่อสร้างภาพนี้ใหม่เฉพาะใบ
              </Text>
            ))}
            <Button
              label={compositionIsBeingPrepared || composition.data?.state === "running" ? "กำลัง render Reel แบ่งจอ" : composition.data?.state === "completed" ? "Render ใหม่ด้วยรูปที่เลือก" : "Render Reel แบ่งจอ"}
              variant="secondary"
              isLoading={compositionIsBeingPrepared || composition.data?.state === "running"}
              isDisabled={!hasFinalVideo || !readyPhotoVariants.some(image => image.variant === compositionImageVariant) || compositionIsBeingPrepared || composition.data?.state === "running"}
              onClick={() => {
                setCompositionJobToWatch({ jobId: null, imageVariant: compositionImageVariant, compositionMode: "split_screen", overlayPosition, overlayScalePercent });
                composeReel.mutate({
                  runId: props.runId,
                  imageVariant: compositionImageVariant,
                  compositionMode: "split_screen",
                  overlayPosition,
                  overlayScalePercent,
                  ...(composition.data?.state === "completed" ? { forceRerender: true } : {}),
                });
              }}
            />
            {composition.isError ? <Banner title="ตรวจสถานะ Reel แบ่งจอไม่สำเร็จ" collapsible={false}><Text>โหลดสถานะใหม่ก่อนเผยแพร่</Text></Banner> : null}
            {composition.data?.state === "running" ? <Text>{reelsCompositionProgressText("split_screen", composition.data)}</Text> : compositionIsBeingPrepared ? <Text>กำลังเตรียมภาพและวิดีโอต้นทางล่าสุดเพื่อ Render Reel</Text> : null}
            {composition.data?.state === "failed" ? <Banner title="Render Reel แบ่งจอไม่สำเร็จ" collapsible={false}><Text>ลอง render ใหม่ได้ โดยวิดีโอรวมเดิมยังพร้อมใช้งาน</Text></Banner> : null}
            {composition.data?.state === "completed" && !compositionIsBeingPrepared ? (
              <VStack gap={1}>
                <Text type="label">พรีวิว Reel ที่จะเผยแพร่เพิ่ม</Text>
                <video src={composition.data.videoUrl} controls playsInline style={{ aspectRatio: "1 / 1", borderRadius: "var(--radius-md)", maxHeight: "min(70vh, calc(var(--spacing-12) * 12))", width: "min(100%, calc(var(--spacing-12) * 12))" }} />
              </VStack>
            ) : null}
          </VStack>
        ) : null}
        {reelVideoSource === "video_with_ad" ? (
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              เลือกภาพโฆษณาที่สร้างไว้ แล้ว render ซ้อนบนวิดีโอแนวตั้ง 9:16 โดยวิดีโอเดิมอยู่เต็มเฟรม วิดีโอและภาพต้นฉบับไม่ถูกแก้ไข ใช้ได้กับ Facebook Reels และ Instagram Reels
            </Text>
            {!hasFinalVideo ? (
              <Banner title="ยัง Render วิดีโอพร้อมโฆษณาไม่ได้" collapsible={false}>
                <Text>งานนี้ยังไม่มีไฟล์วิดีโอรวม ต้องสร้างวิดีโอจริงและรอให้ Render วิดีโอรวมเสร็จก่อน แล้วจึงนำ PNG มาซ้อนได้</Text>
              </Banner>
            ) : null}
            {readyVideoOverlayVariants.length ? (
              <RadioList
                label="เลือกภาพโฆษณาที่จะซ้อนในวิดีโอ"
                value={compositionImageVariant}
                onChange={value => setCompositionImageVariant(value as PhotoVariant)}
                orientation="horizontal"
                controlStyle={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, calc(var(--spacing-12) * 4.5)), calc(var(--spacing-12) * 4.5)))" }}
              >
                {readyVideoOverlayVariants.map(image => (
                  <RadioListItem key={`overlay-${image.variant}`} value={image.variant} align="first-line" label={`${PHOTO_VARIANT_LABELS[image.variant] ?? image.sourceLabel}${image.status === "review_required" ? " · รอตรวจสอบ" : ""}`} description={
                    <AuthenticatedMediaImage src={image.imageUrl} alt={`ภาพโฆษณาสำหรับซ้อนวิดีโอ · ${image.sourceLabel}`} style={{ aspectRatio: "9 / 16", background: "var(--color-surface-subtle)", borderRadius: "var(--radius-md)", objectFit: "contain", width: "min(100%, calc(var(--spacing-12) * 3.5))" }} />
                  } />
                ))}
              </RadioList>
            ) : (
              <Text>ยังไม่มีภาพโฆษณาที่สร้างเสร็จ กลับไปสร้างภาพในหัวข้อ “PNG โปร่งใสสำหรับวิดีโอ” ก่อน</Text>
            )}
            {readyVideoOverlayVariants.some(image => image.status === "review_required") ? (
              <Text type="supporting" color="secondary">
                ภาพที่รอตรวจยังเลือกและ Render ได้ คุณเป็นผู้ตัดสินใจจากภาพพรีวิวเอง หากภาพใช้ไม่ได้สามารถกลับไปสร้างภาพใบนั้นใหม่ได้
              </Text>
            ) : null}
            {readyVideoOverlayVariants.some(image => !image.transparencyVerified) ? (
              <Text type="supporting" color="secondary">
                บางภาพยังยืนยันความโปร่งใสไม่ได้ ภาพอาจบังวิดีโอบางส่วน ตรวจพรีวิวก่อนเผยแพร่ได้ และระบบยังอนุญาตให้ Render ตามที่คุณเลือก
              </Text>
            ) : null}
            {Object.entries(props.initialVideoOverlays?.variants ?? {}).filter(([, image]) => image?.status === "failed").map(([variant, image]) => (
              <Text key={`overlay-failed-${variant}`} type="supporting" color="primary">
                {PHOTO_VARIANT_LABELS[variant] ?? variant}: {marketplaceSocialImageFailureMessage(image?.errorCode)} กลับไปสร้าง PNG นี้ใหม่เฉพาะใบ
              </Text>
            ))}
            <Selector
              label="ตำแหน่งภาพโฆษณา"
              description="เลือกจุดวางแถบโฆษณาบนวิดีโอ"
              options={OVERLAY_POSITION_OPTIONS}
              value={overlayPosition}
              onChange={value => isOverlayPosition(value) && setOverlayPosition(value)}
              presentation="adaptive"
              width="100%"
            />
            <Slider
              label="ขนาดภาพโฆษณา"
              description="ขนาด 100% คือกว้างเต็มเฟรม โดยใช้เฉพาะแถบโฆษณาด้านล่างของ PNG พื้นที่โปร่งใสยังเห็นวิดีโอด้านหลัง"
              value={overlayScalePercent}
              min={25}
              max={100}
              step={5}
              valueDisplay="text"
              formatValue={value => `${value}%`}
              onChange={value => typeof value === "number" && setOverlayScalePercent(value)}
            />
            <Button
              label={compositionIsBeingPrepared || composition.data?.state === "running"
                ? "กำลัง render วิดีโอพร้อมโฆษณา"
                : composition.data?.state === "completed"
                  ? "Render ใหม่ด้วย PNG ที่เลือก"
                  : "Render วิดีโอพร้อมโฆษณา"}
              variant="secondary"
              isLoading={compositionIsBeingPrepared || composition.data?.state === "running"}
              isDisabled={!hasFinalVideo || !readyVideoOverlayVariants.some(image => image.variant === compositionImageVariant) || compositionIsBeingPrepared || composition.data?.state === "running"}
              onClick={() => {
                setCompositionJobToWatch({ jobId: null, imageVariant: compositionImageVariant, compositionMode: "video_ad_overlay", overlayPosition, overlayScalePercent });
                composeReel.mutate({
                  runId: props.runId,
                  imageVariant: compositionImageVariant,
                  compositionMode: "video_ad_overlay",
                  overlayPosition,
                  overlayScalePercent,
                  ...(composition.data?.state === "completed" ? { forceRerender: true } : {}),
                });
              }}
            />
            {composition.isError ? <Banner title="ตรวจสถานะวิดีโอพร้อมโฆษณาไม่สำเร็จ" collapsible={false}><Text>โหลดสถานะใหม่ก่อนเผยแพร่</Text></Banner> : null}
            {composition.data?.state === "running" ? <Text>{reelsCompositionProgressText("video_ad_overlay", composition.data)}</Text> : compositionIsBeingPrepared ? <Text>กำลังเตรียม PNG และวิดีโอต้นทางล่าสุดเพื่อ Render Reel</Text> : null}
            {composition.data?.state === "failed" ? <Banner title="Render วิดีโอพร้อมโฆษณาไม่สำเร็จ" collapsible={false}><Text>ลอง render ใหม่ได้ โดยวิดีโอรวมเดิมและ PNG ต้นฉบับยังพร้อมใช้งาน</Text></Banner> : null}
            {composition.data?.state === "completed" && !compositionIsBeingPrepared ? (
              <VStack gap={1}>
                <Text type="label">พรีวิววิดีโอพร้อมโฆษณา</Text>
                <video src={composition.data.videoUrl} controls playsInline style={{ aspectRatio: "9 / 16", borderRadius: "var(--radius-md)", maxHeight: "min(70vh, calc(var(--spacing-12) * 12))", width: "auto" }} />
              </VStack>
            ) : null}
          </VStack>
        ) : null}
        <Selector
          label={reelTargetPlatform === "instagram" ? "Instagram Professional Account" : "Facebook Page"}
          description={pageDescription}
          options={pagesForCurrentFormat.map(page => ({
            value: String(page.id),
            label: reelTargetPlatform === "instagram" && page.instagramUsername ? `@${page.instagramUsername}` : page.label,
            disabled: !page.publishingReady || reelTargetPlatform === "instagram" && !page.instagramBusinessAccountId,
            description: reelTargetPlatform === "instagram" && !page.instagramBusinessAccountId ? "Page นี้ยังไม่มี Instagram Professional Account ที่เชื่อมอยู่" : page.publishingIssue ?? undefined,
          }))}
          value={pageId}
          onChange={selectFacebookPage}
          placeholder={reelTargetPlatform === "instagram" ? "เลือก Instagram account ที่จะเผยแพร่" : "เลือก Page ที่จะเผยแพร่"}
          emptyText={reelTargetPlatform === "instagram" ? "ยังไม่มี Instagram account ที่เชื่อมกับ Page" : "ยังไม่มี Page ที่เปิดใช้การเผยแพร่"}
          isDisabled={!pagesForCurrentFormat.length}
          width="100%"
        />
        <VStack gap={2}>
          <MarketplaceAutoReviewContentModeNotice contentMode={readiness.data?.contentMode} />
          <Heading level={4}>เนื้อหาจาก Caption สำหรับโพสต์โซเชียล</Heading>
          <Text>Caption · {caption.trim() ? "Available" : "Not configured"}</Text>
          <Text>Hashtag · {parsedHashtags.length ? "Available" : "Not configured"}</Text>
          <Text type="supporting" color="secondary">ใช้ Caption และ Hashtag ที่บันทึกไว้ใน Auto Review โดยแก้ไขได้จากส่วน Caption สำหรับโพสต์โซเชียล</Text>
        </VStack>
        <Selector
          label={reelTargetPlatform === "instagram" ? "ตำแหน่ง Affiliate Link ใน Instagram" : "ตำแหน่ง Affiliate Link เดิม"}
          value={reelAffiliateMode}
          onChange={value => setAffiliateMode(value as AffiliateMode)}
          options={[
            { value: "description", label: reelTargetPlatform === "instagram" ? "ใส่ URL เป็นข้อความใน Caption" : "ใส่ Affiliate URL ในคำอธิบาย", disabled: !readiness.data?.hasAffiliateLink },
            ...(reelTargetPlatform === "facebook" ? [{ value: "first_comment", label: "ใส่ในความคิดเห็นแรก", disabled: !readiness.data?.hasAffiliateLink }] : []),
            { value: "manual_native", label: `ติดแท็กสินค้าผ่าน ${reelTargetPlatform === "instagram" ? "Instagram" : "Facebook"} ด้วยตนเอง`, disabled: reelHasNoProduct },
            { value: "none", label: "เผยแพร่โดยไม่ใส่ Affiliate link" },
          ]}
          width="100%"
        />
        <Text type="supporting" color="secondary">
          Affiliate Link: {readiness.data?.hasAffiliateLink ? "Available" : "Not configured"} · {reelAffiliateMode === "none" ? "โพสต์นี้จะไม่แนบ URL และไม่สร้างคอมเมนต์ Affiliate" : "ใช้ URL ที่บันทึกไว้และคง tracking เดิม"} {reelTargetPlatform === "instagram" ? "URL ใน Caption และความคิดเห็น Instagram เป็นข้อความที่กดไม่ได้ ใช้ Caption ชวนกดลิงก์ใน Bio หรือใช้ Instagram Shopping เพื่อให้เข้าถึงสินค้าได้" : "การคลิกและ Affiliate Attribution ต้องตรวจสอบกับ Meta อีกครั้ง"}
        </Text>
        {reelHasNoProduct ? <Text type="supporting" color="secondary">งานนี้ไม่มีสินค้า ระบบจึงเลือกโพสต์โดยไม่ใส่ Affiliate link ให้อัตโนมัติ</Text> : (reelIsProductInspired || reelIsTipsKnowledge) && !readiness.data?.hasAffiliateLink ? <Text type="supporting" color="secondary">โพสต์โหมดนี้ได้แม้ไม่มี Affiliate Link; ระบบจะไม่แนบ URL และไม่สร้างคอมเมนต์ Affiliate</Text> : null}
        {reelAffiliateMode === "first_comment" && selectedPage?.firstCommentReady ? <Text type="supporting" color="secondary">หลังเผยแพร่ Reel แล้ว ระบบจะรอให้ Facebook ประมวลผลเสร็จและสถานะคงที่ก่อน จึงส่ง Affiliate Link เป็นความคิดเห็นแรกให้อัตโนมัติ</Text> : null}
        {reelAffiliateMode === "first_comment" && selectedPage && !selectedPage.firstCommentReady ? <Text type="supporting" color="secondary">Reel ยังเผยแพร่ได้ และระบบจะแยกสถานะการส่ง Affiliate Link ออกจากสถานะวิดีโอ</Text> : null}
        <CheckboxInput label="ตั้งเวลาโพสต์" value={scheduleEnabled} onChange={enabled => {
          setScheduleEnabled(enabled);
          if (enabled) {
            setScheduleClockNow(Date.now());
            setScheduleAt(toLocalDateTimeValueCeiling(new Date(Date.now() + scheduleMinimumMinutes * 60_000)));
            setScheduleManuallyEdited(false);
          }
        }} />
        {scheduleEnabled ? <VStack gap={1}>
          <DateTimeInput label="วันและเวลาเผยแพร่" value={scheduleAt || undefined} onChange={updateScheduleAt} min={scheduleMinimumValue} max={toLocalDateTimeValue(new Date(Date.now() + 30 * 24 * 60 * 60_000))} hourFormat="24h" />
          <Text type="supporting" color="secondary">ตั้งเวลาได้ล่วงหน้า {scheduleMinimumMinutes} นาทีถึง 30 วัน ตามเขตเวลาของเครื่องนี้</Text>
          {scheduleIsTooSoon ? <Text type="supporting" color="secondary">เวลาที่เลือกใกล้หรือผ่านเวลาปัจจุบันเกินไป กรุณาเลือกเวลาใหม่ ระบบจะตรวจซ้ำก่อนบันทึก</Text> : null}
          {scheduleIsBeforeQueueSuggestion ? <Text type="supporting" color="secondary">เวลาที่เลือกชนกับคิวโพสต์ล่าสุด กรุณาเลือกเวลาแนะนำหรือหลังจากนั้น</Text> : null}
          <ScheduleQueueHint
            isFacebook={format === "photo" || reelTargetPlatform === "facebook"}
            isChecking={scheduleSuggestionQuery.isFetching && !activeScheduleSuggestion}
            isError={scheduleSuggestionQuery.isError}
            isManuallyEdited={scheduleManuallyEdited}
            latestScheduledAt={activeScheduleSuggestion?.latestScheduledAt ?? null}
            suggestedAt={activeScheduleSuggestion?.suggestedAt ?? null}
          />
          <Text type="supporting" color="secondary">ระบบจะส่งวิดีโอให้ {reelTargetPlatform === "instagram" ? "Instagram" : "Facebook"} จัดคิวเผยแพร่ตามเวลานี้{reelAffiliateMode === "first_comment" ? " และจะใส่ Affiliate Link ในความคิดเห็นแรกเมื่อ Reel เผยแพร่สำเร็จ" : ""}</Text>
        </VStack> : null}
        {reelAffiliateMode === "manual_native" ? (
          <Banner title="ดำเนินการติดแท็กสินค้าใน Facebook ด้วยตนเอง" collapsible={false}>
            <Text>การติดแท็กสินค้าแบบ Native ยังไม่มี API ที่ยืนยันว่าใช้ได้ กรุณาใช้เครื่องมือของ Facebook</Text>
          </Banner>
        ) : null}
        <TextArea
          label="ข้อความเปิดเผยความสัมพันธ์เชิงพาณิชย์ (ถ้ามี)"
          value={commercialDisclosure}
          onChange={setCommercialDisclosure}
          rows={2}
          maxLength={500}
          width="100%"
          placeholder="เว้นว่างได้ หากระบุไว้ใน Caption แล้วหรือไม่มีข้อความเพิ่มเติม"
        />
        <CheckboxInput label="วิดีโอนี้สร้างหรือดัดแปลงด้วย AI" value={aiGenerated} onChange={setAiGenerated} />
        <Text type="supporting" color="secondary">การระบุ AI แยกจากการเปิดเผยความสัมพันธ์เชิงพาณิชย์</Text>
        {reelDraftQuery.data ? <Banner title="มีฉบับร่าง Reel ที่ยังไม่เผยแพร่" collapsible={false}><Text>บันทึกเมื่อ {formatScheduledAt(reelDraftQuery.data.savedAt) ?? reelDraftQuery.data.savedAt}</Text><Button label="โหลดฉบับร่าง" variant="secondary" onClick={restoreReelDraft} /></Banner> : null}
        {draftSavedAt ? <Banner title="บันทึกฉบับร่างแล้ว" collapsible={false}><Text>ฉบับร่างนี้ยังไม่ถูกส่งไป Facebook</Text></Banner> : null}
        {error ? <Banner title={error === REEL_SOURCE_ALREADY_PUBLISHED_MESSAGE ? "วิดีโอนี้เผยแพร่แล้ว" : "ส่งงานไม่สำเร็จ"} collapsible={false}><Text>{error}</Text></Banner> : null}
        {pageId ? (
          <Text type="supporting" color="secondary">
            สถานะของ{selectedVideoSourceLabel}สำหรับ {destinationLabel} ที่เลือก: {history.isLoading ? "กำลังตรวจสอบ" : history.isError ? "ตรวจสอบไม่ได้" : selectedSourceStatus}
          </Text>
        ) : null}
        {selectedSourceAlreadyPublished ? (
          <Banner title={`${selectedVideoSourceLabel}เผยแพร่แล้ว`} collapsible={false}>
            <Text>ปิดการเผยแพร่ซ้ำสำหรับวิดีโอชนิดนี้และปลายทางนี้แล้ว สถานะวิดีโอรวม วิดีโอแบ่งจอ และวิดีโอพร้อมโฆษณาแยกจากกัน</Text>
          </Banner>
        ) : activePublication ? (
          <Banner title={`${selectedVideoSourceLabel}มีงานเผยแพร่ค้างอยู่`} collapsible={false}>
            <Text>{selectedSourceStatus} — ระบบปิดการส่งซ้ำจนกว่าสถานะของวิดีโอชนิดนี้จะชัดเจน</Text>
          </Banner>
        ) : reelBlockers.length ? (
          <Banner title={scheduleEnabled ? "ยังตั้งเวลา Reel ไม่ได้" : "ยังเผยแพร่ Reel ไม่ได้"} collapsible={false}>
            {reelBlockers.map(reason => <Text key={reason}>{reason}</Text>)}
          </Banner>
        ) : null}
        <HStack hAlign="end">
          <Button label="บันทึกฉบับร่าง Reel" variant="secondary" isLoading={saveReelDraft.isPending} isDisabled={!caption.trim() || invalidHashtags} onClick={saveReelUnpublishedDraft} />
          <Button label={selectedSourceAlreadyPublished ? "เผยแพร่แล้ว" : activePublication ? selectedSourceStatus : reelAffiliateMode === "manual_native" ? "เตรียมส่งต่อให้ติดแท็กใน Facebook" : scheduleEnabled ? "ตั้งเวลา Reel" : "เผยแพร่ Reel"} variant="primary" isLoading={publish.isPending} isDisabled={reelDisabled} onClick={submit} />
        </HStack>
        <Heading level={4}>สถานะและประวัติการเผยแพร่</Heading>
        {history.isLoading ? <Text>กำลังโหลดประวัติ</Text> : null}
        {history.isError ? <Text>โหลดประวัติไม่สำเร็จ กรุณาลองใหม่ก่อนส่งงาน</Text> : null}
        {!history.isLoading && !history.isError && !history.data?.length ? <Text type="supporting" color="secondary">ยังไม่มีประวัติการเผยแพร่</Text> : null}
        {(history.data ?? []).map(item => {
          const isInstagram = item.targetPlatform === "instagram";
          const permalink = isInstagram
            ? typeof item.permalink === "string" && /^https:\/\/(www\.)?instagram\.com\//.test(item.permalink)
              ? item.permalink
              : null
            : safeFacebookPermalink(item.permalink) ?? (item.status === "published" ? facebookPostFallback(item.providerPostId) : null);
          const status = String(item.status);
          return (
            <VStack key={item.id} gap={1}>
              <Text type="label">{isInstagram ? "Instagram" : "Facebook"} · {item.videoSource === "video_with_ad" ? "Reel วิดีโอพร้อมโฆษณา" : item.videoSource === "split_screen" ? "Reel แบ่งจอ" : item.videoSource === "unknown_composition" ? "Reel วิดีโอที่สร้างเพิ่ม (ยังระบุรูปแบบไม่ได้)" : "Reel วิดีโอรวม"} · {STATUS_LABELS[status] ?? status}</Text>
              {status === "scheduled" && item.scheduledAt ? <Text type="supporting">กำหนดเผยแพร่ {formatScheduledAt(item.scheduledAt)}</Text> : null}
              <Text type="supporting">Affiliate: {String(item.affiliateLinkStatus)}{item.affiliateCommentStatus ? ` · คอมเมนต์: ${COMMENT_STATUS_LABELS[String(item.affiliateCommentStatus)] ?? String(item.affiliateCommentStatus)}` : ""} · การเปิดเผยเชิงพาณิชย์: {String(item.commercialDisclosureStatus)} · การระบุยอดขาย: {String(item.attributionVerificationStatus)}</Text>
              {!isInstagram && item.affiliateCommentStatus === "waiting_for_facebook" ? <Banner title="รอ Facebook ประมวลผลก่อนส่ง Affiliate Link" collapsible={false}><Text>โพสต์เผยแพร่แล้ว ระบบกำลังตรวจสถานะกับ Facebook และจะส่งลิงก์ในความคิดเห็นแรกเมื่อสถานะพร้อมและคงที่ การรอนี้ไม่เปลี่ยนสถานะการเผยแพร่โพสต์</Text></Banner> : null}
              {!isInstagram && item.affiliateCommentStatus === "pending_confirmation" ? <Banner title="งานคอมเมนต์ค้างรอยืนยัน" collapsible={false}><Text>โพสต์ Facebook สำเร็จแล้ว แต่ยังไม่ได้ส่ง Affiliate Link กรุณาตรวจสอบโพสต์และลิงก์ แล้วกดยืนยันส่งคอมเมนต์</Text></Banner> : null}
              {!isInstagram && item.affiliateCommentStatus === "uncertain" ? <Banner title="ตรวจคอมเมนต์ Affiliate ก่อนส่งซ้ำ" collapsible={false}><Text>Facebook อาจรับคอมเมนต์แล้ว กรุณาเปิดโพสต์ตรวจสอบก่อน เพื่อป้องกันการลงลิงก์ซ้ำ</Text></Banner> : null}
              {item.providerPostId ? <Text type="supporting">{isInstagram ? "Instagram" : "Facebook"} ID: {item.providerPostId}</Text> : null}
              {status === "published" && !isInstagram && item.providerPostId && readiness.data?.hasAffiliateLink && item.affiliateCommentStatus === "pending_confirmation" ? (
                <Button label="ยืนยันส่ง Affiliate Link ในคอมเมนต์" variant="primary" isLoading={postAffiliateComment.isPending} onClick={() => postAffiliateComment.mutate({ postId: item.id, confirmPendingConfirmation: true })} />
              ) : null}
              {status === "published" && !isInstagram && item.providerPostId && readiness.data?.hasAffiliateLink && (item.affiliateCommentStatus === "uncertain" || ((!item.affiliateCommentStatus || item.affiliateCommentStatus === "needs_user_action") && ["none", "pending_first_comment", "comment_permission_missing", "manual_handoff"].includes(String(item.affiliateLinkStatus)))) ? (
                <Button label={item.affiliateCommentStatus === "uncertain" ? "ตรวจแล้วไม่พบคอมเมนต์ · ส่งใหม่" : "เพิ่มงาน Affiliate Link ในคอมเมนต์"} variant="secondary" isLoading={postAffiliateComment.isPending} onClick={() => {
                  const confirmNoExistingComment = item.affiliateCommentStatus === "uncertain";
                  if (confirmNoExistingComment && !window.confirm(`กรุณาตรวจโพสต์บน ${isInstagram ? "Instagram" : "Facebook"} ก่อน หากไม่พบคอมเมนต์ Affiliate ให้กดยืนยันส่งใหม่`)) return;
                  postAffiliateComment.mutate({ postId: item.id, ...(confirmNoExistingComment ? { confirmNoExistingComment: true } : { prepareConfirmation: true }) });
                }} />
              ) : null}
              {!isInstagram && item.affiliateCommentStatus === "requesting" ? <Text>กำลังส่ง Affiliate Link ไปยังคอมเมนต์ Facebook</Text> : null}
              {item.errorMessage ? <Text>{item.errorMessage}</Text> : null}
              {["needs_user_action", "reconciling"].includes(status) ? <Text>{isInstagram ? "Instagram" : "Facebook"} อาจได้รับคำขอแล้ว กรุณาตรวจสถานะก่อนส่งซ้ำเพื่อป้องกันโพสต์ซ้ำ</Text> : null}
              {item.manualHandoff && typeof item.manualHandoff === "object" ? (
                <VStack gap={1}>
                  <Text>{String((item.manualHandoff as Record<string, unknown>).instructions ?? "ไปที่ Library แล้วดำเนินการติดแท็กสินค้าผ่าน Facebook ด้วยตนเอง")}</Text>
                  {(item.manualHandoff as Record<string, unknown>).libraryItemId ? <Text type="supporting">Library item ID: {String((item.manualHandoff as Record<string, unknown>).libraryItemId)}</Text> : null}
                  <Link href="/library">เปิด Library</Link>
                </VStack>
              ) : null}
              {item.canReconcile && status !== "published" ? (
                <Button label="ตรวจสถานะกับ Facebook" variant="secondary" isLoading={reconcile.isPending} onClick={() => reconcile.mutate({ postId: item.id })} />
              ) : null}
              {item.canResume ? (
                <Button label="ดำเนินการอัปโหลดต่ออย่างปลอดภัย" variant="secondary" isLoading={resume.isPending} onClick={() => resume.mutate({ postId: item.id })} />
              ) : null}
              {permalink ? <Link href={permalink} target="_blank" isStandalone isExternalLink hasUnderline>ดู Reel บน {isInstagram ? "Instagram" : "Facebook"}</Link> : null}
            </VStack>
          );
        })}
      </VStack>
    </Collapsible>
    </Card>
  );
}
