import { resolveAutoReviewHookIntensity } from "@/lib/marketplaceCaptureAutoReviewPreferences";
import { hookIntensities, type HookIntensity } from "@shared/marketplaceAutoReview/visualHooks";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type SyntheticEvent,
} from "react";
import { Link, useLocation } from "wouter";
import { LocaleToggle } from "@/components/LocaleToggle";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { trpc } from "@/lib/trpc";
import { savedMarketplaceAiCategoryLabel } from "@/lib/marketplaceSavedAiCategory";
import { isLostUpstreamApiErrorMessage } from "@/lib/apiResponseDiagnostics";
import {
  resolveMarketplaceAutoReviewLaunchMode,
  shouldShowStandardOrderControls,
  shouldShowAutoStoryboardReviewSurface,
} from "@/lib/marketplaceHyperframesUiState";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Circle,
  Copy,
  Download,
  ExternalLink,
  Film,
  History,
  ImageIcon,
  Library,
  Loader2,
  Maximize2,
  Package,
  PackagePlus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm/ConfirmProvider";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { useTenantFeatureFlags } from "@/hooks/useTenantFeatureFlag";
import { Selector } from "@astryxdesign/core/Selector";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { VStack } from "@astryxdesign/core/VStack";
import {
  MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_STRUCTURE,
  MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE,
  MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_STRUCTURE,
  MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE,
  MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_STRUCTURE,
  MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE,
  DEFAULT_MARKETPLACE_AUTO_REVIEW_TIPS_KNOWLEDGE_CONFIG,
  isMarketplaceAutoReviewEmotionAllowedForMode,
  resolveMarketplaceAutoReviewStorytellingStructure,
  type MarketplaceAutoReviewContentMode,
  type MarketplaceAutoReviewEmotionalDirectionConfig,
  type MarketplaceAutoReviewTipsKnowledgeConfig,
} from "@shared/marketplaceAutoReview/emotionalDirection";
import {
  DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_DOMAINS,
  DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_FORMATS,
  getDocumentaryKnowledgeDomainLabel,
  getDocumentaryKnowledgeFormatLabel,
} from "@shared/marketplaceAutoReview/documentaryVisualExplainer";
import {
  decodeMarketplaceAutoReviewProductIdPathSegment,
  isMarketplaceAutoReviewNoProductId,
} from "@shared/marketplaceAutoReview/productContext";
import {
  MARKETPLACE_AUTO_REVIEW_VISUAL_STYLES,
  marketplaceAutoReviewVisualStyleLabel,
  marketplaceAutoReviewVisualStyleStoryDirective,
  type MarketplaceAutoReviewVisualStyle,
} from "@shared/marketplaceAutoReview/visualStyle";
import { MarketplaceInsightsSection } from "@/components/marketplace/MarketplaceInsightsSection";
import { MarketplaceAutoReviewLaunchModeSwitch } from "@/components/marketplaceCapture/MarketplaceAutoReviewLaunchModeSwitch";
import { MarketplaceAutoReviewCompliancePanel } from "@/components/marketplaceCapture/MarketplaceAutoReviewCompliancePanel";
import { MarketplaceAutoReviewJobNavigator } from "@/components/marketplaceCapture/MarketplaceAutoReviewJobNavigator";
import { MarketplaceAutoReviewProductImagePicker } from "@/components/marketplaceCapture/MarketplaceAutoReviewProductImagePicker";
import { MarketplaceProductSocialCaptionGenerator } from "@/components/marketplaceCapture/MarketplaceProductSocialCaptionGenerator";
import { MarketplaceProductPreviewVideos } from "@/components/marketplaceCapture/MarketplaceProductPreviewVideos";
import {
  getMarketplaceAutoReviewEmotionDisplayLabel,
  MarketplaceAutoReviewEmotionalDirectionControls,
  LEGACY_EMOTIONS,
} from "@/components/marketplaceCapture/MarketplaceAutoReviewEmotionalDirectionControls";
import { StagedCheckpointReviewSurface } from "@/components/marketplaceCapture/StagedCheckpointReviewSurface";
import { AutoStoryboardReviewPlanSummary } from "@/components/marketplaceCapture/AutoStoryboardReviewPlanSummary";
import {
  AutoStoryboardAdvancedOverrides,
  AutoStoryboardStoryMotionFields,
} from "@/components/marketplaceCapture/AutoStoryboardAdvancedOverrides";
// Feature 136 (frame-strategy discoverability fix) — top-level card
// promoting `frameStrategy` out of the collapsed advanced-overrides panel.
// Renders null when the tenant flag is off (see mount site below).
import { AutoStoryboardFrameStrategyCard } from "@/components/marketplaceCapture/AutoStoryboardFrameStrategyCard";
// Quality-mode (image-repair-rounds) control promotion (2026-07-23 user
// feedback) — always-visible next to the Estimate tile instead of buried in
// the collapsed advanced-overrides panel. Writes the SAME
// `autoStoryboardOverrides` state as AutoStoryboardAdvancedOverrides.
import {
  AutoStoryboardQualityModeControl,
  AUTO_STORYBOARD_QUALITY_MODE_ROUNDS,
  resolveAutoStoryboardQualityMode,
} from "@/components/marketplaceCapture/AutoStoryboardQualityModeControl";
// Feature 136 (section 11) — sequential 9-image storyboard UI. Data
// plumbing (section 02) already lives in this file; these components add
// the picker/meter/evidence-review/guardian-notice UI on top of it.
import { SequentialProductAngleChips } from "@/components/marketplaceCapture/SequentialProductAngleChips";
import { SequentialEvidenceReviewPanel } from "@/components/marketplaceCapture/SequentialEvidenceReviewPanel";
// Marketplace mandatory text-plan review gate (2026-07-23,
// planning/marketplace-storyboard-text-gate, commit f997ba1a9) — every Auto
// Review run holds after the text plan is authored and before any image
// credit is spent, until the user approves or asks for a redraft.
import {
  AutoReviewPlanReviewPanel,
  buildAutoReviewPlanReviewPlanData,
} from "@/components/marketplaceCapture/AutoReviewPlanReviewPanel";
import {
  buildSequentialAngleSelectionEntries,
  isSequentialEvidenceOnlyAngleLabel,
  isSequentialFrameStrategy,
  projectSequentialGuardianState,
  resolveSequentialCapacityMeter,
  SEQUENTIAL_ANGLE_LABELS,
  type SequentialAngleLabel,
} from "@/lib/marketplaceSequentialStoryboardUi";
import { McpConnectionPicker } from "@/components/media/McpConnectionPicker";
import { AuthenticatedMediaImage } from "@/components/media/AuthenticatedMediaImage";
import { getMarketplaceHyperframesUiCopy } from "@/components/marketplaceCapture/hyperframesUiCopy";
// Marketplace flexible-shots-and-creation-casting (planning/marketplace-
// flexible-shots-and-creation-casting/plan.md, W3) — reuses the SAME Drama
// Series character picker dialog the review panel already ships, so the
// creation page can seed `characterCast` before the first run/plan exists.
import { MarketplaceDramaCharacterPickerDialog } from "@/components/marketplaceCapture/MarketplaceDramaCharacterPickerDialog";
import type { ReferenceManifestItem } from "@/components/marketplaceCapture/StagedCheckpointReviewPanel";
import { buildStagedShotLookOptions } from "@/components/marketplaceCapture/StagedShotCharacterRow";
import type {
  MarketplaceCharacterCastEntryInput,
  MarketplaceCharacterCastRole,
  MarketplaceStoryWardrobeStyle,
} from "@shared/hyperframes/characterCast";
import {
  MARKETPLACE_CHARACTER_CAST_MAX,
  MARKETPLACE_CHARACTER_DESCRIPTOR_MAX,
  MARKETPLACE_STORY_WARDROBE_STYLES,
} from "@shared/hyperframes/characterCast";
import type {
  HyperframesAutoPlanOverrideInput,
  HyperframesAutoStoryboardReviewPlan,
} from "@shared/hyperframes/autoPlan";
import {
  loadStoredAutoStoryboardOverrides,
  loadStoredAutoReviewTone,
  persistStoredAutoReviewTone,
  persistStoredAutoStoryboardOverrides,
} from "@/lib/marketplaceCaptureAutoReviewPreferences";
import { type MarketplaceAutoReviewLaunchMode } from "@shared/hyperframes/contracts";
import { MARKETPLACE_AUTO_REVIEW_CURATED_VISION_QA_MODELS } from "@shared/marketplaceAutoReview/contracts";
import {
  AUTO_REVIEW_CREATIVE_PRESETS,
  autoReviewCreativePresetRequestedAudioStrategy,
  type AutoReviewCreativePresetFamily,
  type AutoReviewCreativePresetSelection,
} from "@shared/hyperframes/autoReviewCreativePresets";
import type { ProductReferenceCategory } from "@shared/marketplaceCapture";
import { resolveMediaModelTransportConfig } from "@shared/mediaModelTransport";
import { parseCharacterCastingAgeRange } from "@shared/verticalDramaSeries/characterCastingAge";

type ProductMediaTab = "image" | "video" | "audio";
type ProductPanelTab = "history" | "library" | "product";
const MARKETPLACE_INTELLIGENCE_FEATURE_FLAGS = [
  "marketplaceConnectorLabEnabled",
  "marketplaceIntelligenceImportsEnabled",
  "marketplaceKeywordDiscoveryEnabled",
  "marketplaceIntelligenceReportsEnabled",
  "marketplaceReportImageSkillsEnabled",
  "marketplaceIntelligenceShareableImageEnabled",
  "marketplaceIntelligenceWatchlistsEnabled",
  "marketplaceIntelligenceMcpWritesEnabled",
] as const;

function retainAutoStoryboardModelOverrides(
  overrides: HyperframesAutoPlanOverrideInput
): HyperframesAutoPlanOverrideInput {
  const retained: HyperframesAutoPlanOverrideInput = {};
  for (const key of [
    "imageModel",
    "videoModel",
    "visionQaModel",
    "storyPlanningModel",
  ] as const) {
    const value = overrides[key];
    if (typeof value === "string" && value.trim()) {
      retained[key] = value as never;
    }
  }
  return retained;
}

type AutoReviewModelPreferences = {
  imageModel?: string;
  visionQaModel?: string;
};

const AUTO_REVIEW_MODEL_PREFERENCES_STORAGE_KEY =
  "smartSpecPro.marketplaceCapture.autoReviewModelPreferences.v1";

function loadStoredAutoReviewModelPreferences(): AutoReviewModelPreferences {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(
      AUTO_REVIEW_MODEL_PREFERENCES_STORAGE_KEY
    );
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      ...(typeof parsed.imageModel === "string" &&
      parsed.imageModel.trim().length <= 120
        ? { imageModel: parsed.imageModel.trim() }
        : {}),
      ...(typeof parsed.visionQaModel === "string" &&
      parsed.visionQaModel.trim().length <= 120
        ? { visionQaModel: parsed.visionQaModel.trim() }
        : {}),
    };
  } catch {
    return {};
  }
}

function persistStoredAutoReviewModelPreferences(
  preferences: AutoReviewModelPreferences
) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      AUTO_REVIEW_MODEL_PREFERENCES_STORAGE_KEY,
      JSON.stringify(preferences)
    );
  } catch {
    // Keep the model selectors usable when browser storage is unavailable.
  }
}

// Standard Order ("flow เดิม") credit-cap selector — round-count display
// values mirror server/services/marketplaceAutoReviewService.ts
// buildMarketplaceAutoReviewQualityModePolicy()'s maxRepairAttemptsPerUnit
// (fast_draft=1, balanced=MAX_DIRECT_MEDIA_REPAIR_ATTEMPTS+1=3,
// premium_strict_qa=MAX_DIRECT_MEDIA_REPAIR_ATTEMPTS+2=4). Display-only —
// keep these numbers in sync if that server-side policy ever changes.
const AUTO_REVIEW_QUALITY_MODE_ROUNDS: Record<
  Exclude<AutoReviewQualityMode, "">,
  number
> = {
  fast_draft: 1,
  balanced: 3,
  premium_strict_qa: 4,
};
const AUTO_REVIEW_QUALITY_MODE_STORAGE_PREFIX =
  "smartSpecPro.marketplaceCapture.autoReviewQualityMode.v1";

function loadStoredAutoReviewQualityMode(
  productId: string
): AutoReviewQualityMode {
  if (typeof window === "undefined" || !productId) return "";
  try {
    const raw = window.localStorage.getItem(
      `${AUTO_REVIEW_QUALITY_MODE_STORAGE_PREFIX}:${productId}`
    );
    return raw === "fast_draft" ||
      raw === "balanced" ||
      raw === "premium_strict_qa"
      ? raw
      : "";
  } catch {
    return "";
  }
}

function persistStoredAutoReviewQualityMode(
  productId: string,
  qualityMode: AutoReviewQualityMode
) {
  if (typeof window === "undefined" || !productId) return;
  try {
    const key = `${AUTO_REVIEW_QUALITY_MODE_STORAGE_PREFIX}:${productId}`;
    if (!qualityMode) {
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(key, qualityMode);
  } catch {
    // Ignore storage failures so Auto Review controls remain usable.
  }
}

type ProductEditForm = {
  productName: string;
  descriptionText: string;
  priceCurrent: string;
  commissionRatePercent: string;
  productPageUrl: string;
  soldCountText: string;
  capturedCategoryText: string;
  shopName: string;
  productCategory: ProductReferenceCategory;
  ratingScore: string;
  reviewCountText: string;
  affiliateUrl: string;
};
type ProductMediaAsset = {
  url: string;
  title: string;
  mediaType: ProductMediaTab;
  source: string;
  createdAt?: string | Date | null;
  metadata?: Record<string, unknown>;
};
type AutoReviewOutputMode = "storyboard_images" | "full_video";
type AutoReviewFrameStrategy = "storyboard_3x3_split" | "video_shot_start_stop";
type AutoReviewAudioStrategy =
  | "auto"
  | "native_video_audio"
  | "separate_tts_voiceover"
  | "silent";
type AutoReviewShotCount = 7 | 8 | 9;
type AutoReviewOverlayTextMode = "no_text" | "allow_text";
type AutoReviewImageModel = string;
// Standard Order credit-cap selector — "" means "no selection", which keeps
// today's behavior exactly (the field is omitted from the mutate payload and
// the server falls back to its own "balanced" default). Values must match
// the router's own enum verbatim (server/routers/marketplaceCapture.ts
// `startAutoReview` input, `qualityMode`) — never invent new strings here.
const creativeModeOptions = [
  { value: "legacy", label: "รูปแบบเดิม" },
  { value: "auto", label: "ให้ระบบเลือก" },
  { value: "standard", label: "มาตรฐาน (Standard)" },
  { value: "creative", label: "สร้างสรรค์ (Creative)" },
  { value: "high_creative", label: "สร้างสรรค์สูง (High Creative)" },
  { value: "experimental", label: "ทดลอง (Experimental)" },
] as const;

const creativeFormatOptions = [
  { value: "auto", label: "ให้ระบบเลือก" },
  { value: "product_cinematic", label: "ภาพยนตร์สินค้า" },
  { value: "product_detail_reveal", label: "เปิดเผยรายละเอียดสินค้า" },
  { value: "product_faq", label: "คำถามเกี่ยวกับสินค้า" },
  { value: "motion_graphics_product_breakdown", label: "อธิบายสินค้าด้วย Motion Graphics" },
] as const;

type AutoReviewQualityMode =
  | ""
  | "fast_draft"
  | "balanced"
  | "premium_strict_qa";
type AutoReviewStartAction = "storyboard" | "video" | "auto_review_video";
type AutoReviewCharacterMode =
  | "product_only"
  | "hands_only"
  | "described_character"
  | "uploaded_reference";
type AutoReviewReviewTone =
  | ""
  | "warm_honest"
  | "funny_light"
  | "irritated_problem"
  | "energetic_excited"
  | "empathetic_soft"
  | "expert_confident"
  | "straight_serious"
  | "product_education"
  | "product_sales_direct"
  | "product_field_demo_review";
type AutoReviewFormat = "" | "drama_tie_in";
type AutoReviewStorytellingStructure =
  | ""
  | "hook_problem_emotion_insight_solution_result_cta"
  | "hook_problem_insight_proof_cta"
  | "product_review_situation_problem_try_result_fit"
  | "before_after_bridge"
  | "pas"
  | "aida"
  | "relatable_story"
  | "problem_struggle_solution_transformation"
  | "product_problem_feature_solution_proof_fit"
  | "product_sales_direct_feature_demo_proof_fit_cta"
  | "product_field_demo_proof_fit_cta";
type AutoReviewCharacterChoice = {
  id: string;
  label: string;
  description?: string;
};
type AutoReviewCreativePresetChoice = AutoReviewCharacterChoice & {
  id: string;
  family: AutoReviewCreativePresetFamily;
};
type UploadedReferenceAnchor = {
  url: string;
  uploadKey?: string | null;
  hash?: string | null;
  source: string;
  fileName?: string | null;
  fileType?: string | null;
  fileSizeBytes?: number | null;
};
type AutoReviewAnchorDropRole = "product" | "character" | "environment";
type ImageDimensions = { width: number; height: number };
// Feature 136 (section 02, §5.1) — multi-angle product reference layer, data
// plumbing only (selection UI/picker/meter land in section 11).
// Feature 136 (selection redesign, 2026-07-23) — `angleLabel` is now
// OPTIONAL. Enrollment is presence of an entry in
// `autoReviewProductAngleLabels` (a checkbox on the Product Images grid),
// never having a label; `undefined` means a normal, unlabeled supporting
// angle ("auto"), never evidence-only. Uses the shared `SequentialAngleLabel`
// union (`@/lib/marketplaceSequentialStoryboardUi`) directly rather than a
// duplicate local alias.
type AutoReviewProductAngleImageEntry = {
  url: string;
  ref: string;
  hash?: string | null;
  storageKey?: string | null;
  source: "marketplace_product_image" | "upload" | "library";
  angleLabel?: SequentialAngleLabel;
};

const PRODUCT_MEDIA_DRAG_MIME = "application/x-smartspec-product-media";
const PRODUCT_IMAGE_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
const PRODUCT_IMAGE_UPLOAD_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
]);
const MEDIA_PANEL_LIBRARY_PAGE_SIZE = 30;
const AUTO_REVIEW_TERMINAL_STATUSES = new Set([
  "completed",
  "completed_with_warnings",
  "failed",
  "cancelled",
  "skipped",
]);
const AUTO_REVIEW_RUN_ACTIVE_POLL_MS = 5_000;
const AUTO_REVIEW_RUN_START_WAIT_POLL_MS = 3_000;
const AUTO_REVIEW_RUN_START_RECOVERY_WINDOW_MS = 60_000;
const AUTO_REVIEW_RUN_STALE_MS = 5_000;
const AUTO_REVIEW_PLANNED_STAGES = [
  "product_preflight",
  "production_project",
  "concept_story",
  "prompt_plan",
  "image_generation",
  "storyboard_review",
  "video_generation",
  "audio_generation",
  "video_edit",
  "render",
  "library_finalize",
];
const AUTO_REVIEW_BLOCKER_STATE_MATCHES = [
  "evidence",
  "product_reference",
  "character_identity",
  "environment",
  "completion_evidence",
  "capability_manifest",
  "creative_brief",
  "blocked_needs_user",
  "provider_event_blocked",
  "payload_over_budget",
  "storage_quota_blocked",
  "dlq_recovery_required",
];
const AUTO_REVIEW_POLICY_STATE_MATCHES = [
  "policy",
  "warning",
  "synthetic_disclosure",
  "cta_landing",
  "privacy",
  "audio_rights",
  "distribution",
  "brand_policy",
  "human_review",
  "reuse_recheck",
  "duplicate_variation",
  "spend_anomaly",
  "campaign_batch",
  "media_quarantined",
];
const AUTO_REVIEW_OUTPUT_STAGES = new Set([
  "storyboard_review",
  "video_edit",
  "render",
  "library_finalize",
]);
const AUTO_REVIEW_CHARACTER_MODES: Array<
  AutoReviewCharacterChoice & { id: AutoReviewCharacterMode }
> = [
  {
    id: "hands_only",
    label: "Hands-only",
    description: "เห็นมือ/ลำตัวบางส่วน ไม่สร้างหน้าคน",
  },
  {
    id: "described_character",
    label: "เลือกตัวละคร",
    description: "เลือกเพศ วัย ลุค และบทบาทจากช้อย",
  },
  {
    id: "uploaded_reference",
    label: "อัปโหลดภาพ / ดึงตัวละครจากซีรีส์",
    // Names the Drama Series path explicitly: the cast picker lives inside
    // this mode only, so a user hunting for it has no other signpost
    // (`planning/marketplace-four-character-cast/plan.md`).
    description:
      "อัปโหลดภาพอ้างอิงเพื่อกำหนดหน้าตา หรือดึงตัวละครที่บันทึกไว้จาก Drama Series",
  },
  {
    id: "product_only",
    label: "Product-only",
    description: "ไม่ใช้คน เน้นสินค้าอย่างเดียว",
  },
];
const AUTO_REVIEW_STORY_WARDROBE_STYLE_LABELS: Record<
  MarketplaceStoryWardrobeStyle,
  string
> = {
  auto_content: "อัตโนมัติตามเนื้อหา (ค่าเริ่มต้น)",
  thai_traditional: "ชุดไทย",
  historical: "ชุดคนโบราณ",
  futuristic_fashion: "แฟชั่นล้ำยุค",
  future_era: "ชุดยุคอนาคต",
  chinese_historical: "ชุดจีนโบราณ",
  japanese_historical: "ชุดญี่ปุ่น",
  space_suit: "ชุดอวกาศ",
  mascot: "ชุดมาสคอส",
  different_eras_per_character: "ตัวละครแต่ละตัวต่างยุคกัน",
};
const VISUAL_ENTERTAINMENT_CHARACTER_MODE_COPY: Record<
  AutoReviewCharacterMode,
  AutoReviewCharacterChoice
> = {
  hands_only: {
    id: "hands_only",
    label: "มือหรือฉากไร้ใบหน้า",
    description: "ใช้เมื่อเรื่องต้องการรายละเอียดการกระทำโดยไม่ต้องเห็นใบหน้าตัวละคร",
  },
  described_character: {
    id: "described_character",
    label: "ตัวละครตามเรื่อง / ให้ AI สร้าง",
    description: "กำหนดตัวละครเองหรือให้ AI ออกแบบมนุษย์ ตัวละครแฟนตาซี หุ่นยนต์ มนุษย์ต่างดาว หรือสัตว์พูดได้",
  },
  uploaded_reference: {
    id: "uploaded_reference",
    label: "ตัวละครจากภาพ / Drama Universe",
    description: "ยึดตัวละครจากภาพอ้างอิงหรือตัวละครที่บันทึกไว้ใน Drama Universe",
  },
  product_only: {
    id: "product_only",
    label: "เล่าโดยไม่มีตัวละคร",
    description: "ให้ฉาก วัตถุ และเหตุการณ์เป็นผู้เล่าเรื่อง",
  },
};
const AUTO_REVIEW_CHARACTER_GENDERS: AutoReviewCharacterChoice[] = [
  { id: "female", label: "ผู้หญิง" },
  { id: "male", label: "ผู้ชาย" },
  { id: "gender_neutral", label: "ไม่ระบุเพศ" },
  { id: "auto", label: "ให้ระบบเลือก" },
];
const AUTO_REVIEW_CHARACTER_AGES: AutoReviewCharacterChoice[] = [
  { id: "young_adult_20_29", label: "20-29" },
  { id: "adult_30_39", label: "30-39" },
  { id: "middle_age_40_59", label: "40-59" },
  { id: "teen_16_19", label: "วัยรุ่น" },
  { id: "auto", label: "Auto" },
];
const AUTO_REVIEW_CHARACTER_APPEARANCES: AutoReviewCharacterChoice[] = [
  { id: "thai", label: "คนไทย" },
  { id: "southeast_asian", label: "เอเชียตะวันออกเฉียงใต้" },
  { id: "east_asian", label: "เอเชียตะวันออก" },
  { id: "international", label: "International" },
  { id: "auto", label: "Auto" },
];
const AUTO_REVIEW_CHARACTER_ROLES: AutoReviewCharacterChoice[] = [
  { id: "reviewer", label: "Reviewer" },
  { id: "buyer", label: "ผู้ซื้อจริง" },
  { id: "mom_parent", label: "แม่/ผู้ปกครอง" },
  { id: "office_worker", label: "คนทำงาน" },
  { id: "technician", label: "ผู้เชี่ยวชาญ" },
  { id: "creator_host", label: "Creator" },
];
const AUTO_REVIEW_CHARACTER_STYLES: AutoReviewCharacterChoice[] = [
  { id: "casual_home", label: "Casual home" },
  { id: "clean_ugc", label: "UGC สะอาด" },
  { id: "premium_neat", label: "Premium neat" },
  { id: "friendly_everyday", label: "เป็นกันเอง" },
  { id: "expert_practical", label: "ผู้เชี่ยวชาญ" },
];
const AUTO_REVIEW_REVIEW_TONES: Array<
  AutoReviewCharacterChoice & { id: AutoReviewReviewTone }
> = [
  { id: "", label: "Auto" },
  { id: "warm_honest", label: "จริงใจเป็นกันเอง" },
  { id: "funny_light", label: "ตลกขำเบา ๆ" },
  { id: "irritated_problem", label: "หงุดหงิดกับปัญหา" },
  { id: "energetic_excited", label: "ตื่นเต้นพลังสูง" },
  { id: "empathetic_soft", label: "อบอุ่นเห็นใจ" },
  { id: "expert_confident", label: "ผู้เชี่ยวชาญมั่นใจ" },
  { id: "straight_serious", label: "ตรงไปตรงมา จริงจัง" },
  { id: "product_education", label: "รีวิวให้ความรู้เรื่องสินค้า" },
  { id: "product_sales_direct", label: "รีวิวสินค้าแบบนำเสนอขาย" },
  { id: "product_field_demo_review", label: "สาธิตหน้างาน / รีวิวทดสอบจริง" },
];
const AUTO_REVIEW_FORMATS: Array<
  AutoReviewCharacterChoice & { id: AutoReviewFormat }
> = [
  { id: "", label: "รีวิวทั่วไป" },
  { id: "drama_tie_in", label: "ละคร Tie-in: เล่าเรื่องก่อนเชื่อมสินค้า" },
];
const AUTO_REVIEW_STORYTELLING_STRUCTURES: Array<
  AutoReviewCharacterChoice & { id: AutoReviewStorytellingStructure }
> = [
  { id: "", label: "Auto" },
  {
    id: "hook_problem_emotion_insight_solution_result_cta",
    label: "Hook → Problem → Emotion → Insight → Solution → Result → CTA",
  },
  {
    id: "product_problem_feature_solution_proof_fit",
    label: "ปัญหา → คุณสมบัติจริง → วิธีช่วย → หลักฐาน → เหมาะกับใคร",
  },
  {
    id: "hook_problem_insight_proof_cta",
    label: "Hook → Problem → Insight → Proof → CTA",
  },
  {
    id: "product_review_situation_problem_try_result_fit",
    label: "Situation → Problem → Try → Result → Fit",
  },
  {
    id: "product_sales_direct_feature_demo_proof_fit_cta",
    label: "Product Feature → Demo → Proof → Fit → CTA",
  },
  {
    id: "product_field_demo_proof_fit_cta",
    label: "ผลที่เห็น → สถานการณ์ → สินค้าและชิ้นส่วน → วิธีใช้ → ทดสอบหน้างาน → ความเหมาะสม → CTA",
  },
  { id: "before_after_bridge", label: "Before → After → Bridge" },
  { id: "pas", label: "PAS" },
  { id: "aida", label: "AIDA" },
  { id: "relatable_story", label: "Relatable Story" },
  {
    id: "problem_struggle_solution_transformation",
    label: "Problem → Struggle → Solution → Transformation",
  },
];
const AUTO_REVIEW_CREATIVE_PRESET_GROUPS: Array<{
  family: AutoReviewCreativePresetFamily;
  title: string;
  description: string;
}> = [
  {
    family: "pacing_preset",
    title: "Preset: จังหวะ",
    description: "คุมความเร็วและความกระชับของแต่ละ beat",
  },
  {
    family: "camera_motion_preset",
    title: "Preset: กล้อง",
    description: "คุมภาษากล้อง โดยต้องรักษา reference frame",
  },
  {
    family: "visual_style_preset",
    title: "Preset: ภาพ",
    description: "คุมบรรยากาศภาพ โดยห้ามเปลี่ยน product/character lock",
  },
  {
    family: "audio_preset",
    title: "Preset: เสียง",
    description: "เลือกไม่มีเสียง / TTS แยก / native audio อย่างปลอดภัย",
  },
  {
    family: "platform_preset",
    title: "Preset: แพลตฟอร์ม",
    description: "ปรับจังหวะให้เหมาะกับช่องทาง เช่น TikTok Shop",
  },
  {
    family: "segment_structure_preset",
    title: "Preset: Multi-shot / Sub-shot",
    description:
      "เลือกว่าจะสร้างแบบ per-shot หรือรวมหลาย sub-shot ใน 1 วิดีโอ แล้วดู preview ด้านล่าง",
  },
];
const VISUAL_ENTERTAINMENT_PRESET_GROUP_COPY: Partial<
  Record<AutoReviewCreativePresetFamily, { title: string; description: string }>
> = {
  pacing_preset: {
    title: "Preset: จังหวะของเรื่อง",
    description: "ปรับจังหวะเหตุการณ์และอารมณ์ให้เข้ากับเรื่อง",
  },
  camera_motion_preset: {
    title: "Preset: กล้องและมุมภาพ",
    description: "เลือกภาษากล้องให้เข้ากับตัวละครและสถานการณ์",
  },
  visual_style_preset: {
    title: "Preset: บรรยากาศภาพ",
    description: "กำหนดโทนภาพพร้อมรักษาอัตลักษณ์ตัวละครและฉาก",
  },
  audio_preset: {
    title: "Preset: เสียงและบทบรรยาย",
    description: "เลือกเสียงและวิธีบรรยายให้เหมาะกับเรื่อง",
  },
  segment_structure_preset: {
    title: "Preset: การจัดกลุ่มช็อต",
    description: "เลือกสร้างแยกช็อตหรือรวมหลาย sub-shot เมื่อโมเดลรองรับ",
  },
};
const VISUAL_ENTERTAINMENT_PRESET_GROUP_COPY_EN: Partial<
  Record<AutoReviewCreativePresetFamily, { title: string; description: string }>
> = {
  pacing_preset: {
    title: "Preset: Story pacing",
    description: "Adjust event and emotional pacing to fit the story.",
  },
  camera_motion_preset: {
    title: "Preset: Camera and framing",
    description: "Choose camera language that fits the characters and situation.",
  },
  visual_style_preset: {
    title: "Preset: Visual atmosphere",
    description: "Set the visual mood while preserving character and setting identity.",
  },
  audio_preset: {
    title: "Preset: Audio and narration",
    description: "Choose audio and narration to fit the story.",
  },
  segment_structure_preset: {
    title: "Preset: Shot grouping",
    description: "Choose separate shots or grouped sub-shots when supported.",
  },
};
const VISUAL_ENTERTAINMENT_PRESET_OPTION_LABELS: Record<string, string> = {
  pacing_compact_hook: "เปิดเรื่องกระชับ",
  pacing_premium_slow: "จังหวะช้า ละเมียด",
  camera_handheld_ugc: "กล้องถือแบบเป็นธรรมชาติ",
  camera_macro_detail: "มาโครเน้นรายละเอียด",
  visual_clean_studio: "ฉากสะอาดตา",
  visual_real_home_use: "สถานที่ชีวิตประจำวัน",
  audio_silent: "วิดีโอไม่มีเสียง",
  audio_thai_tts: "เสียงบรรยายไทย (TTS)",
  audio_english_native: "เสียงอังกฤษในวิดีโอ",
  segment_per_shot_control: "แยกช็อตสำหรับตรวจและแก้ไข",
  segment_adaptive_model: "ให้โมเดลจัดกลุ่ม sub-shot",
  segment_compact_multi: "รวมหลาย sub-shot แบบกระชับ",
};
const VISUAL_ENTERTAINMENT_PRESET_OPTION_LABELS_EN: Record<string, string> = {
  pacing_compact_hook: "Compact opening",
  pacing_premium_slow: "Slow and refined pacing",
  camera_handheld_ugc: "Natural handheld camera",
  camera_macro_detail: "Macro detail shots",
  visual_clean_studio: "Clean studio setting",
  visual_real_home_use: "Everyday setting",
  audio_silent: "Silent video",
  audio_thai_tts: "Thai narration (TTS)",
  audio_english_native: "English speech in video",
  segment_per_shot_control: "Separate shots for review and editing",
  segment_adaptive_model: "Let the model group sub-shots",
  segment_compact_multi: "Compact multi-shot grouping",
};
const VISUAL_ENTERTAINMENT_PRESET_FAMILIES = new Set<AutoReviewCreativePresetFamily>([
  "pacing_preset",
  "camera_motion_preset",
  "visual_style_preset",
  "audio_preset",
  "segment_structure_preset",
]);
const VISUAL_ENTERTAINMENT_CREATIVE_FORMATS = [
  "Surreal Comedy",
  "Absurd Storytelling",
  "Sci-fi Comedy",
  "Fantasy Adventure",
  "Everyday Fantasy",
  "Culture Clash",
  "Character Contrast Comedy",
  "Unexpected Ending",
  "Wholesome Comedy",
  "Recurring Character Series",
  "Narrator-driven Comedy",
  "Custom AI-generated Format",
] as const;
const VISUAL_ENTERTAINMENT_NARRATIVE_DYNAMICS = [
  "Unexpected Hook",
  "Curiosity Gap",
  "Character Contrast",
  "Incongruity Comedy",
  "Escalating Events",
  "Running Gag",
  "Unexpected Reveal",
  "Plot Reversal",
  "Emotional Shift",
  "Narrative Surprise",
  "Visual Payoff",
  "Comic Payoff",
  "Optional Cliffhanger",
  "Series Continuation",
] as const;

const VISUAL_ENTERTAINMENT_FORMAT_LABELS_TH: Record<string, string> = {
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
const VISUAL_ENTERTAINMENT_DYNAMIC_LABELS_TH: Record<string, string> = {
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
const VISUAL_ENTERTAINMENT_UI_COPY = {
  th: {
    modeLabel: "บันเทิงด้วยภาพและหนังสั้น",
    panelTitle: "แนวทางสร้างสรรค์และโครงเรื่อง",
    panelDescription:
      "ให้ตัวละครและเหตุการณ์เป็นแกนของเรื่อง เมื่อเลือกกรอบรูปแบบหรือจังหวะไว้ ไอเดียจะยึดเฉพาะตัวเลือกเหล่านั้น หากไม่เลือก AI จะคิดแนวทางเอง",
    contentModeLabel: "โหมดเนื้อหา",
    formatSummaryLabel: "รูปแบบการเล่า",
    dynamicsSummaryLabel: "จังหวะเรื่อง",
    emotionSummaryLabel: "อารมณ์เรื่อง",
    auto: "อัตโนมัติ",
    topicLabel: "หัวข้อหรือประกายเรื่อง (ไม่บังคับ)",
    topicDescription: "ระบุหัวข้อ เหตุการณ์ตั้งต้น โลกของเรื่อง หรือสิ่งที่อยากให้ผู้ชมติดตาม",
    topicPlaceholder:
      "เช่น มนุษย์ต่างดาวเปิดร้านซ่อมฝันในตลาดกลางคืน แล้วลูกค้าคนแรกกลับจำเจ้าของร้านได้",
    formatsHeading: "รูปแบบการเล่าเรื่อง — เลือกกรอบแนวทางได้หลายข้อ",
    dynamicsHeading: "จังหวะและกลไกการเล่าเรื่อง — เลือกกรอบที่ต้องการ",
    extraGuidanceLabel: "แนวเรื่องหรือลูกเล่นอื่นที่ต้องการ (ไม่บังคับ)",
    extraGuidanceDescription: "พิมพ์แนวเรื่อง ตัวละคร หรือรายละเอียดเพิ่มเติมได้ โดย AI จะยังยึดตัวเลือกที่ติ๊กไว้",
    extraGuidancePlaceholder: "AI จะผสมตัวเลือกที่ติ๊กไว้ให้เข้ากับเรื่อง หากไม่ได้เลือกจึงคิดรูปแบบใหม่ได้",
    creativeGuidance:
      "เมื่อเลือกตัวเลือกไว้ ไอเดียทั้ง 3 แบบจะใช้เฉพาะรูปแบบและกลไกที่เลือก โดยเลือกผสมบางข้อได้ ไม่จำเป็นต้องใช้ครบทุกข้อ หากไม่เลือกในหมวดใด AI เลือกหรือคิดแนวทางใหม่ในหมวดนั้นได้ เรื่องยังเปลี่ยนทิศทางและพลิกผันได้ตามความเหมาะสม ใช้ตัวละครจาก Character Management หรือ Drama Universe หรือตัวละครใหม่ พร้อมเลือกบทพูด ผู้บรรยาย หรือการเล่าด้วยภาพตามความเหมาะสม",
  },
  en: {
    modeLabel: "Visual Entertainment & Cinematic Shorts",
    panelTitle: "Creative direction and story",
    panelDescription:
      "Let characters and events drive the story. When you select formats or dynamics, ideas stay within those choices; if you leave them blank, the AI chooses its own direction.",
    contentModeLabel: "Content mode",
    formatSummaryLabel: "Creative format",
    dynamicsSummaryLabel: "Narrative dynamics",
    emotionSummaryLabel: "Story emotion",
    auto: "Auto",
    topicLabel: "Story topic or spark (optional)",
    topicDescription: "Add a topic, inciting event, story world, or something you want viewers to follow.",
    topicPlaceholder:
      "For example: An alien runs a dream-repair stall at a night market, and the first customer recognizes the owner.",
    formatsHeading: "Creative Formats — select the directions to use",
    dynamicsHeading: "Narrative Dynamics — select the story devices to use",
    extraGuidanceLabel: "Other story direction or device (optional)",
    extraGuidanceDescription: "Add a premise, character, or detail; selected formats and dynamics remain the guardrails.",
    extraGuidancePlaceholder:
      "The AI combines selected options to fit the story. It may invent a format only when none are selected.",
    creativeGuidance:
      "When choices are selected, all three ideas stay within those formats and dynamics, using any fitting subset rather than forcing every choice into every idea. If a category has no selection, the AI may choose or invent a direction for that category. Stories can still change direction and reveal surprises naturally. Reuse characters from Character Management or Drama Universe, or create fitting new characters. Choose dialogue, narration, or visual-only storytelling to fit the story.",
  },
} as const;

const DOCUMENTARY_VISUAL_EXPLAINER_COPY = {
  th: {
    title: "Documentary & Visual Explainer",
    topicLabel: "หัวข้อหรือคำถามที่อยากค้นคว้า (ไม่บังคับ)",
    topicDescription: "ระบุเรื่องที่สนใจ หรือเว้นว่างให้ AI ค้นคว้าและเสนอหัวข้อใหม่",
    topicPlaceholder: "เช่น ทำไมเมืองใหญ่จึงเกิดน้ำท่วม",
    formatHeading: "Knowledge Format — เลือกได้หลายแนว",
    domainHeading: "หมวดความรู้ — เลือกได้หลายหมวด",
    researchScopeLabel: "บริบทการค้นคว้า (ไม่บังคับ)",
    researchScopeDescription: "ระบุกลุ่มผู้ชม พื้นที่ หรือช่วงเวลาที่ต้องการ เช่น เด็กวัยประถมในไทย หรือข้อมูลปัจจุบัน",
    researchScopePlaceholder: "เช่น ผู้ชมทั่วไป · ประเทศไทย · ข้อมูลช่วงปี 2020–ปัจจุบัน",
    mascotLabel: "Mascot ผู้ช่วยภาพ (ไม่มีบทพูด)",
    mascotAuto: "ให้ AI สร้าง Mascot ให้เหมาะกับเรื่อง",
    mascotHelp: "เลือกอัตลักษณ์จากตัวละครด้านบนหรือให้ AI สร้าง mascot ตัวเล็กไว้ชี้ภาพ/กราฟิก โดยไม่แทนตัวละครที่พูด",
    sourceLabel: "แหล่งข้อมูล",
    generateLabel: "ค้นคว้าและสร้างไอเดีย 3 แบบ",
    selectedLabel: "ยืนยันไอเดียนี้และสร้าง Storyboard",
  },
  en: {
    title: "Documentary & Visual Explainer",
    topicLabel: "Topic or research question (optional)",
    topicDescription: "Enter a subject, or leave it blank for the AI to research fresh ideas.",
    topicPlaceholder: "For example: Why do large cities flood?",
    formatHeading: "Knowledge format — choose one or more",
    domainHeading: "Knowledge area — choose one or more",
    researchScopeLabel: "Research context (optional)",
    researchScopeDescription: "Set an audience, region, or timeframe, such as primary-school children in Thailand or current information.",
    researchScopePlaceholder: "For example: general audience · Thailand · 2020 to present",
    mascotLabel: "Visual mascot (silent)",
    mascotAuto: "Let AI create a mascot for this topic",
    mascotHelp: "Choose an identity from the characters above or let AI create a small mascot that points to graphics without replacing any speaker.",
    sourceLabel: "Sources",
    generateLabel: "Research and generate 3 ideas",
    selectedLabel: "Continue with this idea and create storyboard",
  },
} as const;

function buildAutoReviewIdeaGuidance(input: {
  additionalIdeaGuidance?: string;
  contentMode: MarketplaceAutoReviewContentMode;
  topic: string;
  creativeFormats: string[];
  narrativeDynamics: string[];
  additionalCreativeGuidance: string;
  generatedIdeaGuidance?: string;
}): string {
  const visualGuidance =
    input.contentMode === "visual_entertainment"
      ? [
          input.topic.trim()
            ? `Optional story topic or premise: ${input.topic.trim()}`
            : "",
          input.creativeFormats.length > 0
            ? `Selected creative format constraints (use only these formats): ${input.creativeFormats.join(", ")}`
            : "",
          input.narrativeDynamics.length > 0
            ? `Selected narrative dynamics constraints (use only these devices): ${input.narrativeDynamics.join(", ")}`
            : "",
          input.additionalCreativeGuidance.trim()
            ? `Additional open-ended creative guidance: ${input.additionalCreativeGuidance.trim()}`
            : "",
          input.generatedIdeaGuidance?.trim() ?? "",
        ]
          .filter(Boolean)
          .join("\n")
      : "";

  return [input.additionalIdeaGuidance?.trim(), visualGuidance]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 4000);
}

type VisualEntertainmentGeneratedIdea = {
  ideaId: string;
  title: string;
  storySpark: string;
  creativeFormats: string[];
  narrativeDynamics: string[];
  creativeDirection: string;
  viewerAppeal: string;
};

type DocumentaryVisualExplainerGeneratedIdea = {
  ideaId: string;
  title: string;
  knowledgeFormat: string;
  knowledgeDomain: string;
  researchScope: string;
  summary: string;
  keyFacts: Array<{ text: string; sourceIds: string[] }>;
  visualApproach: string;
  mascotName: string;
  mascotDescription: string;
  mascotRole: string;
  viewerHook: string;
  sources: Array<{
    title: string;
    url: string;
    publisher: string;
    supports: string;
    sourceId: string;
    retrievedAt?: string;
  }>;
};

function matchVisualEntertainmentInspiration(
  value: string,
  options: readonly string[],
  thaiLabels: Record<string, string>
): string | null {
  const normalized = value.trim();
  return (
    options.find(
      option => option === normalized || thaiLabels[option] === normalized
    ) ?? null
  );
}

function getVisualEntertainmentIdeaSelection(
  idea: VisualEntertainmentGeneratedIdea,
  isThaiLocale: boolean
) {
  const matchedFormats = idea.creativeFormats
    .map(value =>
      matchVisualEntertainmentInspiration(
        value,
        VISUAL_ENTERTAINMENT_CREATIVE_FORMATS,
        VISUAL_ENTERTAINMENT_FORMAT_LABELS_TH
      )
    )
    .filter((value): value is string => value !== null);
  const matchedDynamics = idea.narrativeDynamics
    .map(value =>
      matchVisualEntertainmentInspiration(
        value,
        VISUAL_ENTERTAINMENT_NARRATIVE_DYNAMICS,
        VISUAL_ENTERTAINMENT_DYNAMIC_LABELS_TH
      )
    )
    .filter((value): value is string => value !== null);
  const customFormats = idea.creativeFormats.filter(
    value =>
      !matchVisualEntertainmentInspiration(
        value,
        VISUAL_ENTERTAINMENT_CREATIVE_FORMATS,
        VISUAL_ENTERTAINMENT_FORMAT_LABELS_TH
      )
  );
  const customDynamics = idea.narrativeDynamics.filter(
    value =>
      !matchVisualEntertainmentInspiration(
        value,
        VISUAL_ENTERTAINMENT_NARRATIVE_DYNAMICS,
        VISUAL_ENTERTAINMENT_DYNAMIC_LABELS_TH
      )
  );

  return {
    topic: `${idea.title}\n\n${idea.storySpark}`.slice(0, 1200),
    creativeFormats: [...new Set(matchedFormats)],
    narrativeDynamics: [...new Set(matchedDynamics)],
    generatedIdeaGuidance: [
      idea.creativeDirection,
      `${isThaiLocale ? "จุดดึงดูดผู้ชม" : "Viewer appeal"}: ${idea.viewerAppeal}`,
      customFormats.length > 0
        ? `${isThaiLocale ? "รูปแบบใหม่ที่เสนอ" : "New format ideas"}: ${customFormats.join(", ")}`
        : "",
      customDynamics.length > 0
        ? `${isThaiLocale ? "กลไกการเล่าเรื่องที่เสนอ" : "Additional narrative dynamics"}: ${customDynamics.join(", ")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2000),
  };
}

function buildDocumentaryIdeaGuidance(
  idea: DocumentaryVisualExplainerGeneratedIdea,
  mascotName: string,
  isThaiLocale: boolean,
  mascotDescriptor?: string,
  researchScope = ""
): string {
  const selectedMascotName = mascotName === "auto" ? idea.mascotName : mascotName;
  const selectedMascotDescription =
    mascotName === "auto"
      ? idea.mascotDescription
      : mascotDescriptor?.trim() || "preserve the exact selected character reference";
  const formatLabel = getDocumentaryKnowledgeFormatLabel(
    idea.knowledgeFormat,
    isThaiLocale ? "th" : "en"
  );
  const sourceLines = idea.sources.slice(0, 3).map(
    source => `- [${source.sourceId}] ${source.title} (${source.publisher}): ${source.url} — ${source.supports.slice(0, 160)}`
  );
  const appliedResearchScope = idea.researchScope || researchScope;
  const researchContext = {
    topic: idea.title.slice(0, 180),
    knowledgeFormat: idea.knowledgeFormat,
    knowledgeDomain: idea.knowledgeDomain,
    ...(appliedResearchScope.trim() ? { researchScope: appliedResearchScope.trim().slice(0, 250) } : {}),
    sources: idea.sources.slice(0, 3).map(source => ({
      sourceId: source.sourceId,
      title: source.title.slice(0, 80),
      url: source.url,
      publisher: source.publisher.slice(0, 50),
      supports: source.supports.slice(0, 90),
    })),
    facts: idea.keyFacts.slice(0, 4).map(fact => ({
      text: fact.text.slice(0, 160),
      sourceIds: fact.sourceIds.slice(0, 3),
    })),
  };
  return [
    `DOCUMENTARY_RESEARCH_CONTEXT_JSON: ${JSON.stringify(researchContext)}`,
    `Selected research idea: ${idea.title}`,
    ...(appliedResearchScope.trim() ? [`Research context: ${appliedResearchScope.trim().slice(0, 500)}`] : []),
    `Knowledge format: ${formatLabel}`,
    `Knowledge area: ${getDocumentaryKnowledgeDomainLabel(idea.knowledgeDomain, isThaiLocale ? "th" : "en")}`,
    `Researched summary: ${idea.summary.slice(0, 520)}`,
    `Source-grounded facts: ${idea.keyFacts.slice(0, 4).map(fact => `${fact.text} [${fact.sourceIds.join(", ")}]`).join("; ")}`,
    `Sources consulted:\n${sourceLines.join("\n")}`,
    `Visual explanation direction: ${idea.visualApproach.slice(0, 320)}`,
    `Mascot identity and appearance: ${selectedMascotName}; ${selectedMascotDescription}`,
    `Mascot presenter role: ${idea.mascotRole.slice(0, 160)}`,
    mascotName === "auto"
      ? "Mascot rule: use the same mascot identity in every shot. It is a silent visual guide, separate from all speaking/story characters. Keep it small near the frame edge and let it point or gesture toward the explanation; never make it a speaker or replace a cast member."
      : `Mascot rule: use “${mascotName}” as the same silent visual mascot guide in every shot. If this identity comes from a series character, make a separate tiny mascot-like visual representation; do not replace, rename, recast, or alter any speaking/story character. Keep it near the frame edge and let it point or gesture toward the explanation.`,
    `Viewer hook: ${idea.viewerHook.slice(0, 160)}`,
    isThaiLocale
      ? "ภาพหลักของทุกช็อตต้องเป็นกราฟิก แผนผัง กระบวนการ หรือภาพที่อธิบายเรื่อง โดยกินพื้นที่อย่างน้อย 75% ของเฟรม mascot เป็นผู้ช่วยภาพที่ไม่มีบทพูด อยู่ริมเฟรมและมีขนาดไม่เกิน 10% ห้ามแทนหรือเปลี่ยนตัวละครที่พูด"
      : "Diagrams, graphics, processes, or explanatory images must dominate at least 75% of each frame. The silent visual mascot stays near the edge and occupies no more than 10%; it never replaces or changes a speaking character.",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 3800);
}

const AUTO_REVIEW_CREATIVE_PRESET_OPTIONS: AutoReviewCreativePresetChoice[] =
  AUTO_REVIEW_CREATIVE_PRESETS.map(preset => ({
    id: preset.id,
    family: preset.family,
    label: preset.thaiLabel,
    description: preset.description,
  }));
const AUTO_REVIEW_SEGMENT_PRESET_VIDEO_STRUCTURE: Record<
  string,
  NonNullable<HyperframesAutoPlanOverrideInput["videoStructureMode"]>
> = {
  segment_per_shot_control: "per_shot",
  segment_adaptive_model: "adaptive_multi_shot",
  segment_compact_multi: "compact_multi_shot",
};
const PRODUCT_REFERENCE_CATEGORY_LABELS: Record<string, string> = {
  auto: "Auto / ให้ระบบเดาหมวดสินค้า",
  household_product: "เครื่องใช้ในบ้าน",
  computer_laptop: "คอมพิวเตอร์และแล็ปท็อป",
  electrical_appliance: "เครื่องใช้ไฟฟ้า",
  food_beverage: "อาหารและเครื่องดื่ม",
  electronics: "อุปกรณ์อิเล็กทรอนิกส์",
  fashion_clothing: "เสื้อผ้าแฟชั่น",
  shoes: "รองเท้า",
  watch_eyewear: "นาฬิกาและแว่นตา",
  mobile_tablet: "มือถือและแท็บเล็ต",
  jewelry: "เครื่องประดับ",
  mother_baby: "สินค้าแม่และเด็ก",
  pet_supplies: "ของใช้และอาหารสัตว์",
  sports_equipment: "อุปกรณ์กีฬา",
  camera_photography: "กล้องและอุปกรณ์ถ่ายภาพ",
  gaming_accessories: "เกมส์และอุปกรณ์เสริม",
  automotive: "ยานยนต์",
  stationery: "เครื่องเขียน",
  books: "หนังสือ",
  furniture: "เฟอร์นิเจอร์",
  cosmetics: "เครื่องสำอางและสกินแคร์",
};
const PRODUCT_REFERENCE_CATEGORY_OPTIONS = Object.entries(
  PRODUCT_REFERENCE_CATEGORY_LABELS
).map(([id, label]) => ({ id, label }));

function getProductId(pathname: string) {
  const encodedProductId =
    pathname.match(/\/marketplace-capture\/products\/([^/]+)/)?.[1] ??
    pathname.match(/\/marketplace\/auto-review\/new\/([^/]+)/)?.[1] ??
    "";
  return decodeMarketplaceAutoReviewProductIdPathSegment(encodedProductId);
}

function productlessAutoReviewContentMode(
  search: string
): MarketplaceAutoReviewContentMode {
  return new URLSearchParams(search).get("contentMode") ===
    "documentary_visual_explainer"
    ? "documentary_visual_explainer"
    : "visual_entertainment";
}

function parseCompactCount(
  raw: string | number | null | undefined
): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (!raw) return null;
  const text = String(raw).toLowerCase().replace(/,/g, "").replace(/\s+/g, "");
  const match = text.match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const value = Number(match[0]);
  if (!Number.isFinite(value)) return null;
  if (/m\+?/.test(text) || /ล้าน/.test(text))
    return Math.round(value * 1_000_000);
  if (/k\+?/.test(text) || /พัน/.test(text)) return Math.round(value * 1_000);
  if (/หมื่น/.test(text)) return Math.round(value * 10_000);
  return Math.round(value);
}

function formatCount(
  value: string | number | null | undefined,
  fallbackText?: string | number | null
): string {
  const normalized =
    parseCompactCount(value) ?? parseCompactCount(fallbackText);
  if (normalized != null) {
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(
      normalized
    );
  }
  return value == null || value === "" ? "-" : String(value);
}

function snapshotNumericValue(value: unknown): number | null {
  if (value == null || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function snapshotDelta(current: unknown, previous: unknown): number | null {
  const currentValue = snapshotNumericValue(current);
  const previousValue = snapshotNumericValue(previous);
  return currentValue == null || previousValue == null
    ? null
    : currentValue - previousValue;
}

function formatSignedCount(delta: number | null): string {
  if (delta == null) return "-";
  if (delta === 0) return "0";
  const formatted = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 0,
  }).format(Math.abs(delta));
  return `${delta > 0 ? "+" : "−"}${formatted}`;
}

function formatSignedDecimal(delta: number | null, digits: number): string {
  if (delta == null) return "-";
  if (Math.abs(delta) < 10 ** -digits / 2) return "0";
  return `${delta > 0 ? "+" : "−"}${Math.abs(delta).toFixed(digits)}`;
}

function formatPerDayRate(perDay: number | null): string {
  if (perDay == null || !Number.isFinite(perDay)) return "-";
  return `${perDay >= 10 || perDay <= -10 ? Math.round(perDay).toLocaleString("en-US") : perDay.toFixed(1)} / วัน`;
}

function deltaToneClassName(delta: number | null): string {
  if (delta == null) return "text-slate-400";
  if (delta > 0) return "text-emerald-600";
  if (delta < 0) return "text-rose-600";
  return "text-slate-500";
}

function compactLinkText(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" ? value.trim() : "";
}

function appendStoryboardReviewHyperframesContext(
  value: string,
  context?: {
    productId?: unknown;
    runId?: unknown;
    renderJobId?: unknown;
  }
): string {
  const renderJobId = compactLinkText(context?.renderJobId);
  if (!renderJobId) return value;
  try {
    const parsed = new URL(value, "https://smartaihub.app");
    if (
      parsed.pathname !== "/storyboard-review" &&
      !parsed.pathname.startsWith("/storyboard-review/")
    ) {
      return value;
    }
    parsed.searchParams.set("hyperframesRenderJobId", renderJobId);
    const productId = compactLinkText(context?.productId);
    const runId = compactLinkText(context?.runId);
    if (productId) parsed.searchParams.set("productId", productId);
    if (runId) parsed.searchParams.set("runId", runId);
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return value;
  }
}

function normalizeStoryboardReviewLink(
  value?: string | null,
  context?: {
    productId?: unknown;
    runId?: unknown;
    renderJobId?: unknown;
  }
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const queryMatch = trimmed.match(/^\/storyboard-review\?reviewId=([0-9]+)$/i);
  if (queryMatch?.[1]) {
    return appendStoryboardReviewHyperframesContext(
      `/storyboard-review/${queryMatch[1]}`,
      context
    );
  }

  try {
    const parsed = new URL(trimmed, "https://smartaihub.app");
    if (
      parsed.pathname === "/storyboard-review" &&
      /^[0-9]+$/.test(parsed.searchParams.get("reviewId") ?? "")
    ) {
      const reviewId = parsed.searchParams.get("reviewId");
      parsed.searchParams.delete("reviewId");
      const normalized = `/storyboard-review/${reviewId}${parsed.search}${parsed.hash}`;
      return appendStoryboardReviewHyperframesContext(normalized, context);
    }
  } catch {
    return trimmed;
  }

  return appendStoryboardReviewHyperframesContext(trimmed, context);
}

function normalizeAutoReviewOutputLinkUrl(
  link: unknown,
  context?: {
    productId?: unknown;
    runId?: unknown;
    renderJobId?: unknown;
  }
): string {
  const record = asRecord(link);
  const url = compactLinkText(record.url);
  if (!url) return "";
  const kind = compactLinkText(record.kind);
  if (kind === "storyboard_review" || url.includes("/storyboard-review")) {
    return normalizeStoryboardReviewLink(url, context) ?? url;
  }
  return url;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function compactText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function safeHttpUrl(value: unknown): string {
  const raw = compactText(value);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : "";
  } catch {
    return "";
  }
}

function isTikTokShowcaseListUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      /(^|\.)shop\.tiktok\.com$/i.test(url.hostname) &&
      /\/streamer\/showcase\/product\/list\/?$/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}

function tiktokProductPageUrlFromId(value: unknown): string {
  const id = compactText(value);
  return /^\d{8,}$/.test(id) ? `https://shop.tiktok.com/th/pdp/${id}` : "";
}

function marketplaceProductPageUrl(
  item: Record<string, unknown>,
  platformRaw: Record<string, unknown>
): string {
  const platform = compactText(item.platform);
  const explicitUrl = safeHttpUrl(
    firstCompactText(
      platformRaw.productPageUrl,
      platformRaw.latestProductPageUrl,
      platformRaw.productUrl,
      platformRaw.latestProductUrl,
      platformRaw.canonicalSourceUrl,
      platformRaw.sourceUrl,
      item.sourceUrl
    )
  );
  if (
    explicitUrl &&
    !(platform === "tiktok_shop" && isTikTokShowcaseListUrl(explicitUrl))
  ) {
    return explicitUrl;
  }
  return platform === "tiktok_shop"
    ? tiktokProductPageUrlFromId(item.externalProductId)
    : explicitUrl;
}

function compactDisplayValue(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "yes" : "no";
  return compactText(value);
}

function parseDecimalValue(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = compactDisplayValue(value).replace(/,/g, "");
  if (!text) return null;
  const match = text.match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatDecimalValue(value: number): string {
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  }).format(value);
}

function formatCommissionRateValue(value: unknown): string {
  const rate = parseDecimalValue(value);
  return rate == null ? "-" : `${formatDecimalValue(rate)}%`;
}

function formatCommissionAmountValue(
  priceCurrent: unknown,
  commissionRatePercent: unknown,
  currency: unknown
): string {
  const price = parseDecimalValue(priceCurrent);
  const rate = parseDecimalValue(commissionRatePercent);
  if (price == null || rate == null) return "-";
  return `${formatDecimalValue(price * (rate / 100))} ${compactText(currency) || "THB"}`;
}

function formatDiagnosticDateTime(value: unknown): string {
  const text = compactDisplayValue(value);
  if (!text) return "-";
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? text : date.toLocaleString();
}

function autoStoryboardPlanOverrideValue(
  plan: HyperframesAutoStoryboardReviewPlan | null | undefined,
  key: keyof HyperframesAutoPlanOverrideInput
): unknown {
  const defaults = plan?.defaults;
  if (!defaults) return undefined;
  if (key === "platformPresetId") return defaults.platformPreset.presetId;
  return defaults[key as keyof typeof defaults];
}

function autoStoryboardPlanOverrideValuesEqual(
  left: unknown,
  right: unknown
): boolean {
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) =>
        autoStoryboardPlanOverrideValuesEqual(item, right[index])
      )
    );
  }
  if (
    left !== null &&
    right !== null &&
    typeof left === "object" &&
    typeof right === "object"
  ) {
    const leftRecord = left as Record<string, unknown>;
    const rightRecord = right as Record<string, unknown>;
    const leftKeys = Object.keys(leftRecord).sort();
    const rightKeys = Object.keys(rightRecord).sort();
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every(
        (key, index) =>
          key === rightKeys[index] &&
          autoStoryboardPlanOverrideValuesEqual(
            leftRecord[key],
            rightRecord[key]
          )
      )
    );
  }
  return String(left ?? "") === String(right ?? "");
}

function autoStoryboardPlanMatchesOverrides(
  plan: HyperframesAutoStoryboardReviewPlan | null | undefined,
  overrides: HyperframesAutoPlanOverrideInput
): boolean {
  const entries = Object.entries(overrides) as [
    keyof HyperframesAutoPlanOverrideInput,
    unknown,
  ][];
  if (!plan) return false;
  return entries.every(([key, value]) => {
    const planValue = autoStoryboardPlanOverrideValue(plan, key);
    return autoStoryboardPlanOverrideValuesEqual(planValue, value);
  });
}

function categoryPathParts(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(categoryPathParts).slice(0, 8);
  }
  const text = compactText(value);
  if (!text) return [];
  return text
    .split(/\s*(?:>|›|\/|\||,|\n)\s*/)
    .map(compactText)
    .filter(Boolean)
    .slice(0, 8);
}

function firstCategoryPathParts(...values: unknown[]): string[] {
  for (const value of values) {
    const parts = categoryPathParts(value);
    if (parts.length > 0) return parts;
  }
  return [];
}

function productCategoryLabel(value: unknown): string {
  const key = compactText(value);
  if (!key) return "-";
  const label = PRODUCT_REFERENCE_CATEGORY_LABELS[key];
  return label ? `${label} (${key})` : key;
}

function autoReviewDisplayMessage(value: unknown): string {
  const text = compactText(value);
  if (!text) return "";
  if (
    /^Failed query:/i.test(text) ||
    /insert into "marketplace_auto_review_stages"/i.test(text)
  ) {
    return "ระบบบันทึกสถานะขั้นตอนล้มเหลวหลังส่งงานให้ provider แล้ว กรุณาดู log/backend trace หรือเริ่มใหม่จาก checkpoint";
  }
  return text.length > 360 ? `${text.slice(0, 357)}...` : text;
}

function autoReviewFriendlyReason(value: string): string {
  const normalized = value.replace(/^reason:/, "").replace(/^repair:/, "");
  const labels: Record<string, string> = {
    productMismatch: "สินค้า/รูปทรงยังไม่ตรงกับรูปอ้างอิง",
    product_mismatch: "สินค้า/รูปทรงยังไม่ตรงกับรูปอ้างอิง",
    product_reference_missing: "ยังเห็นสินค้าอ้างอิงไม่ชัดพอ",
    continuityIssue: "ความต่อเนื่องของภาพหรือช็อตยังไม่ลื่น",
    continuity_issue: "ความต่อเนื่องของภาพหรือช็อตยังไม่ลื่น",
    character_anchor_missing: "ยังไม่เห็นคน/ตัวแบบตาม reference ชัดพอ",
    marketplace_ui_detected: "มีหน้าจอ/โลโก้ marketplace ติดมาในภาพ",
    text_detected: "มีข้อความบนภาพ ทั้งที่เลือกไม่มีข้อความ",
    overlay_text_detected: "มีข้อความ/label บนภาพมากเกินไป",
    grid_border_detected: "มีเส้นขอบหรือช่องว่างคั่นเฟรมชัดเกินไป",
    vision_qa_repair_required: "QA พบจุดที่ต้องซ่อมก่อนส่งต่อ",
    repair_budget_exhausted_storyboard_review_required:
      "ซ่อมครบโควตาแล้ว ส่งให้ผู้ใช้ตรวจต่อใน Storyboard Review",
    storyboard_grid_image: "ภาพ storyboard 3x3 ต้องซ่อมทั้ง grid",
    "storyboard-grid-image": "ภาพ storyboard 3x3 ต้องซ่อมทั้ง grid",
  };
  return labels[normalized] ?? normalized.replaceAll("_", " ");
}

function autoReviewTimelineQualitySummary(input: {
  status?: unknown;
  reasonCodes: string[];
  qaRefs: string[];
  repairRefs: string[];
}) {
  const status = compactText(input.status);
  const reasons = input.reasonCodes.map(autoReviewFriendlyReason);
  const repairs = input.repairRefs.map(autoReviewFriendlyReason);
  const qaCount = input.qaRefs.length;
  const hasRepairSignal = input.repairRefs.length > 0 || reasons.length > 0;
  if (status === "completed" && qaCount > 0 && !hasRepairSignal) {
    return {
      tone: "success",
      title: "ผลตรวจรอบนี้ผ่าน",
      items: [`QA ผ่านแล้ว ${qaCount} รายการ พร้อมส่งต่อขั้นตอนถัดไป`],
    };
  }
  if (status === "completed_with_warnings") {
    return {
      tone: "warning",
      title: "ผลตรวจรอบนี้ผ่านพร้อมคำเตือน",
      items:
        reasons.length > 0
          ? reasons
          : ["ภาพครบแล้ว ระบบส่งต่อให้ตรวจใน Storyboard Review"],
    };
  }
  if (status === "repairing" || hasRepairSignal) {
    return {
      tone: "warning",
      title: "ผลตรวจรอบนี้ต้องซ่อม",
      items: [...reasons, ...repairs].filter(Boolean).slice(0, 5),
    };
  }
  if (status === "failed") {
    return {
      tone: "error",
      title: "รอบนี้หยุดจากข้อผิดพลาด",
      items:
        reasons.length > 0 ? reasons : ["ต้องดูรายละเอียด error ก่อนเริ่มใหม่"],
    };
  }
  return null;
}

function autoReviewImageTaskSummary(run: any): string {
  const tasks: any[] = Array.isArray(run?.metadataJson?.directImageTasks)
    ? (run.metadataJson.directImageTasks as any[])
    : [];
  if (tasks.length === 0) return "";
  const counts = tasks.reduce(
    (memo, task) => {
      const status = compactText(task?.status) || "unknown";
      memo[status] = (memo[status] ?? 0) + 1;
      return memo;
    },
    {} as Record<string, number>
  );
  const gridDone = tasks.some(
    task =>
      compactText(task?.unitId) === "storyboard-grid-image" &&
      compactText(task?.status) === "completed"
  );
  const repairCount = tasks.filter(task =>
    compactText(task?.unitId).includes("repair")
  ).length;
  const parts = [
    gridDone ? "3x3 grid เสร็จแล้ว" : "",
    repairCount > 0 ? `มีงานซ่อมรายเฟรม ${repairCount} งาน` : "",
    `completed ${counts.completed ?? 0}/${tasks.length}`,
    (counts.processing ?? 0) > 0 ? `processing ${counts.processing}` : "",
    (counts.pending ?? 0) > 0 ? `pending ${counts.pending}` : "",
    (counts.failed ?? 0) > 0 ? `failed ${counts.failed}` : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

type AutoReviewImageAttemptCard = {
  attempt: number;
  status: string;
  tone: "success" | "warning" | "error" | "pending";
  title: string;
  message: string;
  reasons: string[];
  thumbnails: Array<{
    url: string;
    title: string;
    status: string;
    unitId: string;
  }>;
  promptHash: string;
  promptLengthChars: number;
  prompt: string;
  promptSnippet: string;
  qaRefs: string[];
  repairRefs: string[];
  storyboardGridUrl: string;
  storyboardFrameUrls: string[];
  startFrameUrls: string[];
  stopFrameUrls: string[];
  selected: boolean;
  canCreateStoryboardReview: boolean;
  hasPublishSafetyBlocker: boolean;
};

function autoReviewAttemptTone(
  status: string
): AutoReviewImageAttemptCard["tone"] {
  if (status === "passed") return "success";
  if (status === "accepted_with_warnings" || status === "repair_required")
    return "warning";
  if (status === "failed") return "error";
  return "pending";
}

function autoReviewAttemptTitle(attempt: number, status: string): string {
  if (status === "passed") return `รูปชุดที่ ${attempt} ผ่าน`;
  if (status === "accepted_with_warnings")
    return `รูปชุดที่ ${attempt} ผ่านพร้อมคำเตือน`;
  if (status === "repair_required") return `รูปชุดที่ ${attempt} ต้องซ่อม`;
  if (status === "failed") return `รูปชุดที่ ${attempt} ล้มเหลว`;
  return `รูปชุดที่ ${attempt} กำลังตรวจ`;
}

function autoReviewAttemptMessage(status: string, reasons: string[]): string {
  if (status === "passed") return "QA ผ่านแล้ว ใช้ภาพชุดนี้ส่งต่อได้";
  if (status === "accepted_with_warnings")
    return "ระบบซ่อมครบโควตาหรือมีคำเตือน แต่จะส่งต่อให้ตรวจใน Storyboard Review";
  if (status === "repair_required")
    return reasons.length > 0
      ? "พบจุดที่ต้องซ่อมก่อนส่งต่อ"
      : "ภาพชุดนี้ยังไม่ผ่าน QA ต้องสร้างรอบซ่อม";
  if (status === "failed")
    return "รอบนี้หยุดเพราะ provider หรือระบบบันทึกผลล้มเหลว";
  return "รอผลจาก provider หรือ QA";
}

function autoReviewReasonBlocksPublishSafety(reason: string): boolean {
  return /shirtless|bare.*(chest|torso)|(diaper|underwear).*only|nudit|semi.*nude|เด็ก.*(ไม่ใส่เสื้อ|เปลือย|เสื้อผ้าไม่ครบ)|เด็ก.*ผ้าอ้อมอย่างเดียว/i.test(
    reason
  );
}

function autoReviewImageAttemptCards(run: any): AutoReviewImageAttemptCard[] {
  const metadata = asRecord(run?.metadataJson);
  const acceptance = asRecord(metadata.generatedMediaAcceptanceEnvelope);
  const manualSelection = asRecord(metadata.manualImageAttemptSelection);
  const selectedAttempt =
    Number(manualSelection.attempt) ||
    Number(acceptance.selectedImageAttempt) ||
    Number(metadata.selectedImageAttempt) ||
    0;
  const reviews = Array.isArray(metadata.imageAttemptReviews)
    ? (metadata.imageAttemptReviews as unknown[]).map(item => asRecord(item))
    : [];
  if (reviews.length > 0) {
    return reviews.map(review => {
      const attempt = Number(review.attempt) || 1;
      const status = compactText(review.status) || "pending";
      const taskRefs = Array.isArray(review.taskRefs)
        ? (review.taskRefs as unknown[]).map(item => asRecord(item))
        : [];
      const thumbnails = taskRefs
        .map(ref => ({
          url: compactText(ref.resultUrl),
          title:
            compactText(ref.role) ||
            compactText(ref.unitId) ||
            `รูปชุดที่ ${attempt}`,
          status: compactText(ref.status),
          unitId: compactText(ref.unitId),
        }))
        .filter(item => item.url);
      const fallbackThumbs = Array.isArray(review.thumbnailUrls)
        ? (review.thumbnailUrls as unknown[])
            .map((url, index) => ({
              url: compactText(url),
              title: `ภาพ ${index + 1}`,
              status,
              unitId: `attempt-${attempt}-${index + 1}`,
            }))
            .filter(item => item.url)
        : [];
      const resultThumbs = [
        compactText(review.storyboardGridUrl),
        ...compactStringList(review.resultUrls),
        ...compactStringList(review.storyboardFrameUrls),
        ...compactStringList(review.startFrameUrls),
        ...compactStringList(review.stopFrameUrls),
      ]
        .filter(
          (url, index, urls) => Boolean(url) && urls.indexOf(url) === index
        )
        .map((url, index) => ({
          url,
          title:
            index === 0 && compactText(review.storyboardGridUrl) === url
              ? `รูปชุดที่ ${attempt}`
              : `ภาพ ${index + 1}`,
          status,
          unitId: `attempt-${attempt}-result-${index + 1}`,
        }));
      const reasons = compactStringList(review.reasonCodes);
      const publishSafetyBlockers = [
        ...reasons,
        ...compactStringList(
          asRecord(review.scoreBreakdown).publishSafetyBlockers
        ),
        ...compactStringList(review.selectionBlockers),
      ].filter(autoReviewReasonBlocksPublishSafety);
      const promptAudits = Array.isArray(review.promptAudits)
        ? (review.promptAudits as unknown[]).map(item => asRecord(item))
        : [];
      const promptFromAudit = firstCompactText(
        ...promptAudits.map(audit => audit.prompt)
      );
      const promptSnippetFromAudit = firstCompactText(
        ...promptAudits.map(audit => audit.promptSnippet)
      );
      const promptHashFromAudit = firstCompactText(
        ...promptAudits.map(audit => audit.promptHash)
      );
      const promptLengthFromAudit =
        Number(
          promptAudits.find(audit => Number(audit.promptLengthChars))
            ?.promptLengthChars
        ) || 0;
      const storyboardGridUrl = compactText(review.storyboardGridUrl);
      const storyboardFrameUrls = compactStringList(review.storyboardFrameUrls);
      const startFrameUrls = compactStringList(review.startFrameUrls);
      const stopFrameUrls = compactStringList(review.stopFrameUrls);
      const canCreateStoryboardReview =
        publishSafetyBlockers.length === 0 &&
        Boolean(
          storyboardGridUrl ||
          storyboardFrameUrls.length > 0 ||
          startFrameUrls.length > 0 ||
          stopFrameUrls.length > 0
        );
      return {
        attempt,
        status,
        tone: autoReviewAttemptTone(status),
        title: autoReviewAttemptTitle(attempt, status),
        message: autoReviewAttemptMessage(status, reasons),
        reasons,
        thumbnails:
          thumbnails.length > 0
            ? thumbnails
            : fallbackThumbs.length > 0
              ? fallbackThumbs
              : resultThumbs,
        promptHash: compactText(review.promptHash) || promptHashFromAudit,
        promptLengthChars:
          Number(review.promptLengthChars) || promptLengthFromAudit,
        prompt: compactText(review.prompt) || promptFromAudit,
        promptSnippet:
          compactText(review.promptSnippet) || promptSnippetFromAudit,
        qaRefs: compactStringList(review.qaVerdictRefs),
        repairRefs: compactStringList(review.repairRefs),
        storyboardGridUrl,
        storyboardFrameUrls,
        startFrameUrls,
        stopFrameUrls,
        selected: selectedAttempt === attempt,
        canCreateStoryboardReview,
        hasPublishSafetyBlocker: publishSafetyBlockers.length > 0,
      };
    });
  }

  const tasks = Array.isArray(metadata.directImageTasks)
    ? (metadata.directImageTasks as unknown[]).map(item => asRecord(item))
    : [];
  const grouped = new Map<number, Record<string, unknown>[]>();
  tasks.forEach(task => {
    const attempt = Number(task.attempt) || 1;
    grouped.set(attempt, [...(grouped.get(attempt) ?? []), task]);
  });
  return Array.from(grouped.entries())
    .sort(([a], [b]) => a - b)
    .map(([attempt, attemptTasks]) => {
      const failed = attemptTasks.some(
        task => compactText(task.status) === "failed"
      );
      const completed = attemptTasks.filter(
        task => compactText(task.status) === "completed"
      );
      const status = failed
        ? "failed"
        : completed.length === attemptTasks.length
          ? "passed"
          : "pending";
      const reasons = Array.from(
        new Set(
          attemptTasks.flatMap(task =>
            compactStringList(task.repairReasonCodes)
          )
        )
      );
      const publishSafetyBlockers = reasons.filter(
        autoReviewReasonBlocksPublishSafety
      );
      const promptAudits = attemptTasks
        .map(task =>
          asRecord(asRecord(task.providerSubmitEvidence).promptAudit)
        )
        .filter(audit => compactText(audit.promptHash));
      const promptFromAudit = firstCompactText(
        ...promptAudits.map(audit => audit.prompt)
      );
      const promptSnippetFromAudit = firstCompactText(
        ...promptAudits.map(audit => audit.promptSnippet)
      );
      const promptHashFromAudit = firstCompactText(
        ...promptAudits.map(audit => audit.promptHash)
      );
      const promptLengthFromAudit =
        Number(
          promptAudits.find(audit => Number(audit.promptLengthChars))
            ?.promptLengthChars
        ) || 0;
      const resultUrls = attemptTasks
        .map(task => compactText(task.resultUrl))
        .filter(Boolean);
      return {
        attempt,
        status,
        tone: autoReviewAttemptTone(status),
        title: autoReviewAttemptTitle(attempt, status),
        message: autoReviewAttemptMessage(status, reasons),
        reasons,
        thumbnails: attemptTasks
          .map(task => ({
            url: compactText(task.resultUrl),
            title:
              compactText(task.role) ||
              compactText(task.unitId) ||
              `รูปชุดที่ ${attempt}`,
            status: compactText(task.status),
            unitId: compactText(task.unitId),
          }))
          .filter(item => item.url),
        promptHash:
          firstCompactText(...attemptTasks.map(task => task.promptHash)) ||
          promptHashFromAudit,
        promptLengthChars:
          Number(
            attemptTasks.find(task => Number(task.promptLengthChars))
              ?.promptLengthChars
          ) || promptLengthFromAudit,
        prompt: promptFromAudit,
        promptSnippet:
          firstCompactText(...attemptTasks.map(task => task.promptSnippet)) ||
          promptSnippetFromAudit,
        qaRefs: [],
        repairRefs: reasons,
        storyboardGridUrl: resultUrls[0] ?? "",
        storyboardFrameUrls: [],
        startFrameUrls: [],
        stopFrameUrls: [],
        selected: selectedAttempt === attempt,
        canCreateStoryboardReview:
          resultUrls.length > 0 && publishSafetyBlockers.length === 0,
        hasPublishSafetyBlocker: publishSafetyBlockers.length > 0,
      };
    });
}

function compactStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(item => compactText(item)).filter(Boolean)
    : [];
}

function firstCompactText(...values: unknown[]): string {
  for (const value of values) {
    const text = compactText(value);
    if (text) return text;
  }
  return "";
}

function optionLabel(options: AutoReviewCharacterChoice[], id: string): string {
  return options.find(option => option.id === id)?.label ?? id;
}

function hyperframesRenderRefFromAutoReviewRun(
  run: unknown
): { renderJobId: string; runId: string } | null {
  const record = asRecord(run);
  const metadata = asRecord(record.metadataJson);
  const result = asRecord(record.resultJson);
  const autoPreview = asRecord(metadata.hyperframesAutoPreview);
  const resultAutoPreview = asRecord(result.hyperframesAutoPreview);
  const render = asRecord(result.render);
  const renderJobId = firstCompactText(
    record.renderJobId,
    autoPreview.renderJobId,
    resultAutoPreview.renderJobId,
    result.hyperframesRenderJobId,
    render.renderJobId
  );
  if (!renderJobId) return null;
  return {
    renderJobId,
    runId: firstCompactText(
      record.id,
      record.runId,
      autoPreview.runId,
      result.runId
    ),
  };
}

function shortAuditRef(value: unknown, max = 28): string {
  const text = compactText(value);
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max - 1)}...` : text;
}

function autoReviewPromptSkillDebug(value: unknown) {
  const debug = asRecord(value);
  const prompt = firstCompactText(
    debug.rawOutput,
    debug.prompt,
    debug.output,
    debug.text
  );
  if (!prompt) return null;
  const preflight = asRecord(debug.preflight);
  const blockers = [
    ...compactStringList(preflight.blockers),
    ...compactStringList(debug.blockers),
  ].filter((item, index, items) => items.indexOf(item) === index);
  const length =
    Number(
      debug.trimmedOutputLengthChars ??
        debug.rawOutputLengthChars ??
        debug.promptLengthChars
    ) || prompt.length;
  const maxOutputChars = Number(debug.maxOutputChars) || 0;
  return {
    prompt,
    length,
    maxOutputChars,
    skillId: firstCompactText(debug.skillId, "product-reference-storyboard"),
    unitId: compactText(debug.unitId),
    runId: compactText(debug.runId),
    attempt: Number(debug.attempt) || 0,
    promptAttempt: Number(debug.promptAttempt) || 0,
    status: compactText(debug.status),
    reasonCode: compactText(debug.reasonCode),
    modelId: compactText(debug.modelId),
    providerName: compactText(debug.providerName),
    finishReason: compactText(debug.finishReason),
    fullOutputLogPath: compactText(debug.fullOutputLogPath),
    blockers,
  };
}

function autoReviewRefHref(value: unknown): string {
  const text = compactText(value);
  return /^(https?:\/\/|\/(?!\/))/i.test(text) ? text : "";
}

function isAutoReviewRunBlockingStart(run: any): boolean {
  const status = compactText(run?.status).toLowerCase();
  return Boolean(status) && !AUTO_REVIEW_TERMINAL_STATUSES.has(status);
}

function autoReviewRunIdentityKeys(run: any): string[] {
  const projection = asRecord(run?.apiProjection);
  return [
    compactText(run?.id),
    compactText(run?.productionRunId),
    compactText(run?.runId),
    compactText(projection.id),
    compactText(projection.productionRunId),
  ].filter((key, index, keys) => key && keys.indexOf(key) === index);
}

function isAutoReviewRunSuppressed(
  run: any,
  suppressedRunIds: Set<string>
): boolean {
  return autoReviewRunIdentityKeys(run).some(key => suppressedRunIds.has(key));
}

function buildUploadedAnchorRef(
  role: "character" | "environment",
  anchor: UploadedReferenceAnchor | null
): string | null {
  if (!anchor?.url) return null;
  if (anchor.hash) return `${role}-upload-sha256:${anchor.hash}`;
  if (anchor.uploadKey) return `${role}-upload-key:${anchor.uploadKey}`;
  return `${role}-url:${anchor.url}`;
}

async function sha256File(file: File): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const buffer = await file.arrayBuffer();
  const digest = await subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

function getProductNeedles(product: Record<string, unknown>): string[] {
  return [
    compactText(product.id),
    compactText(product.sourceUrl),
    compactText(product.affiliateUrl),
    compactText(product.externalProductId),
    compactText(product.externalShopId),
    compactText(product.productName),
  ].filter(
    (value, index, values) =>
      value.length >= 3 && values.indexOf(value) === index
  );
}

function valueMatchesProduct(
  value: unknown,
  product: Record<string, unknown>
): boolean {
  const needles = getProductNeedles(product);
  if (needles.length === 0) return false;
  const haystack = JSON.stringify(value ?? {}).toLowerCase();
  return needles.some(needle => haystack.includes(needle.toLowerCase()));
}

function extractTaskResultUrl(task: any): string {
  const direct = compactText(task?.resultUrl ?? task?.url ?? task?.outputUrl);
  if (direct) return direct;
  const result = asRecord(task?.result);
  const artifacts = Array.isArray(result.artifacts) ? result.artifacts : [];
  for (const artifact of artifacts) {
    const url = compactText(asRecord(artifact).uri ?? asRecord(artifact).url);
    if (url) return url;
  }
  const outputs = Array.isArray(task?.outputs) ? task.outputs : [];
  for (const output of outputs) {
    const url = compactText(asRecord(output).url ?? asRecord(output).uri);
    if (url) return url;
  }
  return "";
}

function extractTaskTitle(task: any): string {
  return (
    compactText(task?.title) ||
    compactText(task?.prompt).slice(0, 90) ||
    compactText(task?.model) ||
    "Media task"
  );
}

function taskMatchesProduct(
  task: any,
  product: Record<string, unknown>
): boolean {
  return (
    valueMatchesProduct(task?.parameters, product) ||
    valueMatchesProduct(task?.generationExtraParams, product) ||
    valueMatchesProduct(task?.prompt, product) ||
    valueMatchesProduct(task, product)
  );
}

function libraryItemMatchesProduct(
  item: any,
  product: Record<string, unknown>
): boolean {
  return (
    valueMatchesProduct(item?.metadata, product) ||
    valueMatchesProduct(item?.title, product) ||
    valueMatchesProduct(item?.description, product) ||
    valueMatchesProduct(item, product)
  );
}

function getLibraryItemUrl(item: any): string {
  return compactText(item?.source_url ?? item?.sourceUrl ?? item?.url);
}

function mediaTabLabel(tab: ProductMediaTab): string {
  if (tab === "video") return "Video";
  if (tab === "audio") return "Audio";
  return "Image";
}

function mediaIcon(tab: ProductMediaTab) {
  if (tab === "video") return <Video className="h-4 w-4" />;
  if (tab === "audio") return <Film className="h-4 w-4" />;
  return <ImageIcon className="h-4 w-4" />;
}

function formatImageDimensions(dimensions?: ImageDimensions): string {
  if (!dimensions?.width || !dimensions?.height) return "กำลังอ่านขนาดรูป";
  return `${dimensions.width}x${dimensions.height} px`;
}

function productImageTypeLabel(value: unknown): string {
  const text = compactText(value).toLowerCase();
  if (text === "main") return "รูปหลักสินค้า";
  if (text === "thumbnail") return "ภาพตัวอย่างสินค้า";
  if (text === "gallery") return "รูปสินค้าในแกลเลอรี";
  if (text === "variant") return "รูปตัวเลือกสินค้า";
  return compactText(value) || "รูปสินค้า";
}

function productImageSourceLabel(value: unknown): string {
  const text = compactText(value);
  const normalized = text.toLowerCase();
  const labels: Record<string, string> = {
    marketplace_product_image: "ภาพสินค้าจาก Marketplace Capture",
    product_detail_upload: "อัปโหลดจากผู้ใช้",
    product_detail_drag_drop_upload: "ลากไฟล์สินค้าเข้า Product Detail",
    product_detail_drag_drop: "แนบจาก Media Panel",
    product_detail_panel_action: "แนบจาก Library/History",
    "Product images": "ภาพที่ผูกกับสินค้านี้",
  };
  return labels[normalized] ?? labels[text] ?? text.replaceAll("_", " ");
}

function multiViewReferencePolicyText(role: AutoReviewAnchorDropRole): string {
  if (role === "product") {
    return "รองรับไฟล์เดียวแบบ multi-view sheet ได้ แต่ทุกมุมต้องเป็นสินค้ารุ่น/สี/รูปทรงเดียวกัน";
  }
  if (role === "character") {
    return "รองรับไฟล์เดียวแบบ multi-view sheet เช่น หน้าตรง ด้านข้าง สามส่วน และหลัง เพื่อช่วยล็อกตัวตนเดียวกัน";
  }
  return "รองรับไฟล์เดียวแบบ multi-view sheet ของสถานที่เดียวกัน เช่น wide, medium, detail และมุมแสง";
}

function autoReviewStatusLabel(status: string): string {
  if (status === "completed") return "เสร็จแล้ว";
  if (status === "completed_with_warnings") return "เสร็จแล้ว มีคำเตือน";
  if (status === "failed") return "ล้มเหลว";
  if (status === "cancelled") return "ยกเลิกแล้ว";
  if (status === "blocked" || status === "blocked_needs_user")
    return "ติดเงื่อนไข";
  if (status === "repairing") return "กำลังซ่อมงาน";
  if (status === "recheck_required") return "ต้องตรวจซ้ำ";
  if (status === "paused") return "หยุดพักงาน";
  if (status === "awaiting_review") return "รอตรวจงาน";
  if (status === "awaiting_credit_authorization") return "รออนุมัติเครดิต";
  if (status === "waiting_provider") return "รอผลจาก provider";
  if (status === "running") return "กำลังทำงาน";
  return "อยู่ในคิว";
}

function autoReviewStageLabel(stage: string): string {
  const labels: Record<string, string> = {
    product_preflight: "ตรวจข้อมูลสินค้า",
    production_project: "สร้าง Production Project",
    concept_story: "สร้างแนวคิด/บทพูด",
    prompt_plan: "สร้าง prompt ทั้งหมด",
    image_generation: "สร้างภาพ/เฟรม",
    storyboard_review: "ส่งเข้า Storyboard Review",
    video_generation: "สร้างวิดีโอรายช็อต",
    audio_generation: "เตรียมเสียง/บทพูด",
    video_edit: "ประกอบ Video Editor",
    render: "Render วิดีโอ",
    library_finalize: "บันทึกเข้า Library",
  };
  return labels[stage] ?? stage;
}

function autoReviewStatusClass(status: string): string {
  if (status === "completed")
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "completed_with_warnings")
    return "border-amber-200 bg-amber-50 text-amber-700";
  if (status === "failed") return "border-red-200 bg-red-50 text-red-700";
  if (status === "blocked" || status === "blocked_needs_user")
    return "border-red-200 bg-red-50 text-red-700";
  if (status === "cancelled")
    return "border-slate-200 bg-slate-50 text-slate-600";
  if (status === "paused" || status === "recheck_required")
    return "border-amber-200 bg-amber-50 text-amber-700";
  return "border-sky-200 bg-sky-50 text-sky-700";
}

function autoReviewTimelineStatusClass(status: string): string {
  if (status === "completed" || status === "completed_with_warnings")
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "failed" || status === "blocked")
    return "border-red-200 bg-red-50 text-red-700";
  if (
    status === "running" ||
    status === "waiting_provider" ||
    status === "repairing"
  )
    return "border-sky-200 bg-sky-50 text-sky-700";
  if (
    status === "paused" ||
    status === "recheck_required" ||
    status === "awaiting_review" ||
    status === "awaiting_credit_authorization"
  )
    return "border-amber-200 bg-amber-50 text-amber-700";
  if (status === "skipped" || status === "cancelled")
    return "border-slate-200 bg-slate-50 text-slate-600";
  return "border-amber-200 bg-amber-50 text-amber-700";
}

function autoReviewCurrentStageAccentClass(input: {
  status?: unknown;
  detail?: Record<string, unknown>;
}) {
  const status = compactText(input.status).toLowerCase();
  const detail = input.detail ?? {};
  const state = compactText(detail.state).toLowerCase();
  const severity = compactText(detail.severity).toLowerCase();
  if (
    status === "failed" ||
    status === "blocked" ||
    status === "blocked_needs_user" ||
    severity === "error" ||
    severity === "blocked" ||
    state.includes("failed") ||
    state.includes("blocked")
  ) {
    return "bg-red-500";
  }
  if (
    status === "awaiting_credit_authorization" ||
    status === "recheck_required" ||
    severity === "warning" ||
    state.includes("credit") ||
    state.includes("authorization")
  ) {
    return "bg-amber-500";
  }
  if (status === "qa_pending" || state.includes("qa")) {
    return "bg-violet-500";
  }
  if (status === "repairing" || state.includes("repair")) {
    return "bg-blue-500";
  }
  if (status === "queued" || status === "pending" || status === "not_started") {
    return "bg-amber-400";
  }
  return "bg-sky-500";
}

function autoReviewCurrentStageContainerClass(input: {
  status?: unknown;
  detail?: Record<string, unknown>;
}) {
  const status = compactText(input.status).toLowerCase();
  const detail = input.detail ?? {};
  const severity = compactText(detail.severity).toLowerCase();
  if (
    status === "failed" ||
    status === "blocked" ||
    status === "blocked_needs_user" ||
    severity === "error" ||
    severity === "blocked"
  ) {
    return "border-red-300 bg-red-50/60 pl-4 shadow-sm ring-1 ring-red-100";
  }
  if (status === "queued" || status === "pending" || status === "not_started") {
    return "border-amber-300 bg-amber-50/60 pl-4 shadow-sm ring-1 ring-amber-100";
  }
  return "border-sky-300 bg-sky-50/60 pl-4 shadow-sm ring-1 ring-sky-100";
}

function getAutoReviewTimelineProjection(run: any): any {
  return asRecord(run?.apiProjection?.timeline ?? run?.timeline);
}

function autoReviewStateFamily(input: {
  status?: unknown;
  detail?: Record<string, unknown>;
  stageKey?: unknown;
}) {
  const status = compactText(input.status).toLowerCase();
  const detail = input.detail ?? {};
  const state = compactText(detail.state).toLowerCase();
  const stageKey = compactText(input.stageKey).toLowerCase();
  const reasonText = compactStringList(detail.reasonCodes)
    .join(" ")
    .toLowerCase();
  const combined = `${status} ${state} ${stageKey} ${reasonText}`;
  if (status === "cancelled" || state === "cancelled") {
    return {
      label: "ยกเลิกแล้ว",
      description: "งานนี้ถูกยกเลิกแล้ว เริ่มใหม่ได้เมื่อพร้อม",
      className: "border-slate-200 bg-slate-50 text-slate-600",
    };
  }
  if (status === "failed" || state === "failed_terminal") {
    return {
      label: "ล้มเหลว",
      description: "งานหยุดจากข้อผิดพลาด ต้องตรวจสาเหตุหรือเริ่มใหม่",
      className: "border-red-200 bg-red-50 text-red-700",
    };
  }
  if (
    state.includes("credit") ||
    state.includes("authorization") ||
    status === "awaiting_credit_authorization"
  ) {
    return {
      label: "รออนุมัติเครดิต",
      description: "ระบบยังไม่ใช้เครดิตเพิ่มจนกว่าจะได้รับสิทธิ์จ่าย",
      className: "border-amber-200 bg-amber-50 text-amber-700",
    };
  }
  if (state.includes("provider") || status === "waiting_provider") {
    return {
      label: "รอ Provider",
      description: "ส่งงานออกไปแล้วและกำลังรอผลจาก provider",
      className: "border-sky-200 bg-sky-50 text-sky-700",
    };
  }
  if (state.includes("qa") || status === "qa_pending") {
    return {
      label: "ตรวจ QA",
      description: "กำลังตรวจคุณภาพ ความถูกต้อง และหลักฐานของชิ้นงาน",
      className: "border-violet-200 bg-violet-50 text-violet-700",
    };
  }
  if (state.includes("repair") || status === "repairing") {
    return {
      label: "ซ่อมเฉพาะจุด",
      description: "ระบบกำลังซ่อมเฉพาะส่วนที่ QA หรือหลักฐานไม่ผ่าน",
      className: "border-blue-200 bg-blue-50 text-blue-700",
    };
  }
  if (
    AUTO_REVIEW_BLOCKER_STATE_MATCHES.some(token => combined.includes(token))
  ) {
    return {
      label: "ติดข้อมูลสินค้า/หลักฐาน",
      description:
        "ต้องแก้หลักฐานสินค้า ตัวแบบ ฉาก หรือข้อมูลอ้างอิงก่อนเดินต่อ",
      className: "border-red-200 bg-red-50 text-red-700",
    };
  }
  if (
    AUTO_REVIEW_POLICY_STATE_MATCHES.some(token => combined.includes(token))
  ) {
    return {
      label: "นโยบาย/คำเตือนโฆษณา",
      description:
        "มีเงื่อนไขด้าน policy คำเตือน โฆษณา หรือการเผยแพร่ที่ต้องตรวจ",
      className: "border-amber-200 bg-amber-50 text-amber-700",
    };
  }
  if (
    status === "completed" ||
    status === "completed_with_warnings" ||
    state === "completed" ||
    state === "completed_with_warnings" ||
    AUTO_REVIEW_OUTPUT_STAGES.has(stageKey)
  ) {
    return {
      label: "ผลลัพธ์/แพ็กเกจสุดท้าย",
      description: "ขั้นตอนนี้สร้าง output หรือส่งต่อแพ็กเกจงานแล้ว",
      className:
        status === "completed_with_warnings" ||
        state === "completed_with_warnings"
          ? "border-amber-200 bg-amber-50 text-amber-700"
          : "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }
  if (status === "queued" || status === "pending" || state === "queued") {
    return {
      label: "งานที่เหลือ",
      description: "ยังไม่เริ่มขั้นตอนนี้ ระบบจะทำหลังขั้นตอนก่อนหน้าจบ",
      className: "border-slate-200 bg-slate-50 text-slate-600",
    };
  }
  return {
    label: "กำลังทำงาน",
    description: "ขั้นตอนปัจจุบันกำลังรันหรือเตรียมรัน",
    className: "border-sky-200 bg-sky-50 text-sky-700",
  };
}

function autoReviewTechnicalIds(input: {
  status?: unknown;
  detail?: Record<string, unknown>;
  stageKey?: unknown;
}): string[] {
  const detail = input.detail ?? {};
  return [
    compactText(input.status),
    compactText(detail.state),
    compactText(input.stageKey),
    compactText(detail.technicalRef),
  ].filter((value, index, values) => value && values.indexOf(value) === index);
}

function autoReviewLinkLabel(link: any): string {
  const label = compactText(link?.label);
  if (label) return label;
  const kind = compactText(link?.kind);
  if (kind === "library_item") return "Library";
  if (kind === "storyboard_review") return "Storyboard";
  if (kind === "video_editor") return "Video Editor";
  if (kind === "production_project") return "Production";
  if (kind === "render") return "Render";
  return kind ? kind.replaceAll("_", " ") : "Output";
}

function formatAutoReviewCreditSummary(value: unknown): string {
  const credit = asRecord(value);
  const parts = (
    [
      ["est", credit.estimateCredits],
      ["reserved", credit.reservedCredits],
      ["spent", credit.spentCredits],
      ["refund", credit.refundedCredits],
      ["open", credit.outstandingCredits],
    ] as const
  )
    .map(([label, raw]) => {
      const amount = typeof raw === "number" && raw > 0 ? raw : 0;
      return amount ? `${label} ${amount}` : "";
    })
    .filter(Boolean);
  const authorizationStatus = compactText(credit.authorizationStatus);
  if (authorizationStatus && authorizationStatus !== "not_required") {
    parts.push(authorizationStatus.replaceAll("_", " "));
  }
  return parts.join(" · ");
}

function normalizeAutoReviewTimelineItem(item: any, index: number): any {
  const stageKey = compactText(item?.stageKey ?? item?.key ?? item?.stage);
  return {
    ...item,
    stageKey,
    label:
      compactText(item?.label) ||
      (stageKey ? autoReviewStageLabel(stageKey) : ""),
    order: Number(item?.order ?? item?.stageOrder ?? index + 1),
    status: compactText(item?.status) || "queued",
    detail: item?.detail ?? item?.statusDetail ?? null,
    qaVerdictRefs: compactStringList(item?.qaVerdictRefs ?? item?.qaRefs),
    repairRefs: compactStringList(item?.repairRefs),
    evidenceRefs: compactStringList(item?.evidenceRefs),
    credit: item?.credit ?? item?.creditSummary ?? {},
    outputLinks: Array.isArray(item?.outputLinks) ? item.outputLinks : [],
    promptSkillDebug: item?.promptSkillDebug ?? null,
  };
}

function normalizeAutoReviewStageItem(stage: any, index: number): any {
  const output = asRecord(stage?.outputJson);
  const stageKey = compactText(stage?.stageKey);
  return {
    stageKey,
    label: autoReviewStageLabel(stageKey),
    order: Number(stage?.stageOrder ?? index + 1),
    status: compactText(stage?.status) || "queued",
    detail: output.statusDetail ?? null,
    startedAt: stage?.startedAt ?? null,
    completedAt: stage?.completedAt ?? null,
    activeSubstep: output.activeSubstep ?? null,
    qaVerdictRefs: compactStringList(output.qaVerdictRefs ?? output.qaRefs),
    repairRefs: compactStringList(output.repairRefs),
    evidenceRefs: compactStringList(output.evidenceRefs),
    credit: output.creditSummary ?? {},
    outputLinks: Array.isArray(output.outputLinks) ? output.outputLinks : [],
    promptSkillDebug: output.promptSkillDebug ?? null,
  };
}

function autoReviewStageOutputByKey(
  run: any
): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  const stages = Array.isArray(run?.stages) ? run.stages : [];
  stages.forEach((stage: any) => {
    const stageKey = compactText(stage?.stageKey);
    if (!stageKey) return;
    map.set(stageKey, asRecord(stage?.outputJson));
  });
  return map;
}

function attachAutoReviewStageDebugOutput(run: any, items: any[]): any[] {
  const outputByStage = autoReviewStageOutputByKey(run);
  return items.map(item => {
    const stageKey = compactText(item?.stageKey);
    const output = stageKey ? outputByStage.get(stageKey) : null;
    if (!output) return item;
    return {
      ...item,
      promptSkillDebug:
        item?.promptSkillDebug ?? output.promptSkillDebug ?? null,
    };
  });
}

function buildAutoReviewTimelineFallback(run: any, items: any[]): any[] {
  const normalizedItems = items
    .map(normalizeAutoReviewTimelineItem)
    .filter(item => item.stageKey);
  const byStage = new Map<string, any>();
  for (const item of normalizedItems) {
    byStage.set(item.stageKey, item);
  }

  const outputMode = compactText(run?.outputMode);
  const plannedStageKeys =
    outputMode === "storyboard_images"
      ? AUTO_REVIEW_PLANNED_STAGES.slice(
          0,
          AUTO_REVIEW_PLANNED_STAGES.indexOf("storyboard_review") + 1
        )
      : AUTO_REVIEW_PLANNED_STAGES;
  const stageKeys = [
    ...plannedStageKeys,
    ...normalizedItems
      .map(item => item.stageKey)
      .filter(stageKey => !plannedStageKeys.includes(stageKey)),
  ];
  const currentStage = compactText(run?.currentStage);
  const runStatus = compactText(run?.status) || "queued";
  const currentOrder =
    Number(run?.stageIndex) ||
    normalizedItems.find(item => item.stageKey === currentStage)?.order ||
    stageKeys.indexOf(currentStage) + 1 ||
    1;
  const isTerminal = AUTO_REVIEW_TERMINAL_STATUSES.has(runStatus);

  return stageKeys.map((stageKey, index) => {
    const existing = byStage.get(stageKey);
    const order = index + 1;
    if (existing) {
      if (
        isTerminal &&
        runStatus !== "completed" &&
        order > currentOrder &&
        compactText(existing.status) === "queued"
      ) {
        return {
          ...existing,
          order,
          status: "skipped",
          detail: {
            state: "skipped",
            severity: "info",
            reasonCodes: [`run_${runStatus}_before_stage`],
            safeMessage: "ข้ามขั้นตอนนี้ เพราะงานหยุดก่อนถึงขั้นตอนนี้",
            nextAction: "ตรวจขั้นตอนที่ล้มเหลวหรือถูกยกเลิกก่อนหน้า",
          },
        };
      }
      return {
        ...existing,
        order,
      };
    }
    let status = "queued";
    if (isTerminal && runStatus === "completed") status = "completed";
    else if (isTerminal && runStatus !== "completed" && order < currentOrder)
      status = "completed";
    else if (isTerminal && runStatus !== "completed" && order > currentOrder)
      status = "skipped";
    else if (order < currentOrder) status = "completed";
    else if (order === currentOrder || stageKey === currentStage)
      status = runStatus;
    return {
      stageKey,
      label: autoReviewStageLabel(stageKey),
      order,
      status,
      detail:
        status === "queued"
          ? { safeMessage: "รอทำขั้นตอนนี้" }
          : status === "skipped"
            ? {
                state: "skipped",
                severity: "info",
                reasonCodes: [`run_${runStatus}_before_stage`],
                safeMessage: "ข้ามขั้นตอนนี้ เพราะงานหยุดก่อนถึงขั้นตอนนี้",
                nextAction: "ตรวจขั้นตอนที่ล้มเหลวหรือถูกยกเลิกก่อนหน้า",
              }
            : status === "completed"
              ? { safeMessage: "ทำขั้นตอนนี้แล้ว" }
              : (run?.statusDetail ?? null),
      qaVerdictRefs: [],
      repairRefs: [],
      evidenceRefs: [],
      credit: {},
      outputLinks: [],
    };
  });
}

function getAutoReviewTimelineItems(run: any): any[] {
  const apiItems = Array.isArray(run?.apiProjection?.timeline?.items)
    ? run.apiProjection.timeline.items
    : [];
  if (apiItems.length > 0) {
    return attachAutoReviewStageDebugOutput(
      run,
      buildAutoReviewTimelineFallback(run, apiItems)
    );
  }

  const directItems = Array.isArray(run?.timeline?.items)
    ? run.timeline.items
    : [];
  if (directItems.length > 0) {
    return attachAutoReviewStageDebugOutput(
      run,
      buildAutoReviewTimelineFallback(run, directItems)
    );
  }

  const stages = Array.isArray(run?.stages)
    ? run.stages.map(normalizeAutoReviewStageItem)
    : [];
  return attachAutoReviewStageDebugOutput(
    run,
    buildAutoReviewTimelineFallback(run, stages)
  );
}

function getAutoReviewLockedAnchors(run: any) {
  const metadata = asRecord(run?.metadataJson ?? run?.metadata);
  const apiProjection = asRecord(run?.apiProjection);
  const anchors = asRecord(
    metadata.referenceAnchors ??
      apiProjection.referenceAnchors ??
      run?.referenceAnchors
  );
  return [
    {
      role: "Product",
      url: compactText(anchors.productImageUrl),
      ref: firstCompactText(
        anchors.productImageRef,
        anchors.productImageId,
        anchors.productImageHash
      ),
      source: firstCompactText(
        anchors.productImageSource,
        anchors.productSource
      ),
      hash: firstCompactText(anchors.productImageHash, anchors.productHash),
    },
    {
      role: "Character",
      url: compactText(anchors.characterImageUrl),
      ref: firstCompactText(
        anchors.characterImageRef,
        anchors.characterImageUploadKey,
        anchors.characterImageHash
      ),
      source: firstCompactText(
        anchors.characterImageSource,
        anchors.characterSource
      ),
      hash: firstCompactText(anchors.characterImageHash, anchors.characterHash),
    },
    {
      role: "Environment",
      url: compactText(anchors.environmentImageUrl),
      ref: firstCompactText(
        anchors.environmentImageRef,
        anchors.environmentImageUploadKey,
        anchors.environmentImageHash
      ),
      source: firstCompactText(
        anchors.environmentImageSource,
        anchors.environmentSource
      ),
      hash: firstCompactText(
        anchors.environmentImageHash,
        anchors.environmentHash
      ),
    },
  ].filter(anchor => anchor.url || anchor.ref || anchor.hash || anchor.source);
}

function getAutoReviewAutomationSummary(run: any) {
  const automation = asRecord(run?.apiProjection?.automation);
  const controlPlane = asRecord(automation.controlPlane);
  const lease = asRecord(controlPlane.lease);
  const provider = asRecord(automation.providerReconciliation);
  const repair = asRecord(automation.targetedRepairPolicyLedger);
  const artifactManifest = asRecord(automation.qaArtifactManifest);
  const mediaInspection = asRecord(automation.mediaArtifactInspection);
  const durableRuntime = asRecord(automation.durableRuntimePlan);
  const qualityMode = asRecord(automation.qualityModePolicy);
  const creativeMemory = asRecord(automation.creativePerformanceMemory);
  const metrics = asRecord(automation.metrics);
  return [
    {
      label: "Control",
      value:
        compactText(controlPlane.status) ||
        shortAuditRef(compactText(lease.leaseId)),
    },
    {
      label: "Provider",
      value: compactText(provider.status),
    },
    {
      label: "Repair",
      value: compactText(repair.status),
    },
    {
      label: "QA cache",
      value:
        typeof metrics.qaCacheEntryCount === "number"
          ? String(metrics.qaCacheEntryCount)
          : "",
    },
    {
      label: "Runtime",
      value: compactText(durableRuntime.status),
    },
    {
      label: "Mode",
      value: compactText(qualityMode.mode),
    },
    {
      label: "Media proof",
      value: compactText(mediaInspection.status),
    },
    {
      label: "Memory",
      value: compactText(creativeMemory.status),
    },
    {
      label: "Artifacts",
      value: compactText(artifactManifest.status),
    },
  ].filter(item => compactText(item.value));
}

function startMediaDrag(
  event: DragEvent<HTMLElement>,
  asset: {
    url: string;
    title?: string;
    mediaType: ProductMediaTab;
    source: string;
    metadata?: Record<string, unknown>;
  }
) {
  event.dataTransfer.effectAllowed =
    asset.mediaType === "image" ? "copy" : "none";
  event.dataTransfer.setData(PRODUCT_MEDIA_DRAG_MIME, JSON.stringify(asset));
  event.dataTransfer.setData("text/uri-list", asset.url);
  event.dataTransfer.setData("text/plain", asset.url);
}

function readDroppedMedia(event: DragEvent<HTMLElement>): {
  url: string;
  title?: string;
  mediaType?: ProductMediaTab;
  source?: string;
  metadata?: Record<string, unknown>;
} | null {
  const raw = event.dataTransfer.getData(PRODUCT_MEDIA_DRAG_MIME);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      const url = compactText(parsed.url);
      if (url) return { ...parsed, url };
    } catch {
      // Fall back to URL/text below.
    }
  }
  const url = compactText(
    event.dataTransfer.getData("text/uri-list") ||
      event.dataTransfer.getData("text/plain")
  );
  return url ? { url, mediaType: "image", source: "dragged_url" } : null;
}

function readDroppedFiles(event: DragEvent<HTMLElement>): File[] {
  return Array.from(event.dataTransfer.files ?? []).filter(
    file => Boolean(file.name) || file.size > 0
  );
}

function inferImageFileType(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "gif") return "image/gif";
  if (ext === "webp") return "image/webp";
  if (ext === "svg") return "image/svg+xml";
  return "application/octet-stream";
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.readAsDataURL(file);
  });
}

function inferImageFileTypeFromUrl(url: string): string {
  const dataMatch = url.match(/^data:([^;,]+)[;,]/i);
  if (dataMatch?.[1]) return dataMatch[1].toLowerCase();
  try {
    const pathname = new URL(url, globalThis.location?.href).pathname;
    const ext = pathname.split(".").pop()?.toLowerCase();
    if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
    if (ext === "png") return "image/png";
    if (ext === "gif") return "image/gif";
    if (ext === "webp") return "image/webp";
    if (ext === "svg") return "image/svg+xml";
  } catch {
    // Keep the generic fallback below.
  }
  return "application/octet-stream";
}

function extensionForImageFileType(fileType: string): string {
  if (fileType === "image/jpeg") return "jpg";
  if (fileType === "image/png") return "png";
  if (fileType === "image/gif") return "gif";
  if (fileType === "image/webp") return "webp";
  if (fileType === "image/svg+xml") return "svg";
  return "png";
}

function safeAnchorImageFileName(
  title: string | undefined,
  url: string,
  fileType: string
): string {
  const fallback = `reference.${extensionForImageFileType(fileType)}`;
  const rawName =
    compactText(title) ||
    (() => {
      try {
        return decodeURIComponent(
          new URL(url, globalThis.location?.href).pathname.split("/").pop() ||
            ""
        );
      } catch {
        return "";
      }
    })() ||
    fallback;
  const sanitized = rawName
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  const ext = extensionForImageFileType(fileType);
  return `${sanitized || "reference"}.${ext}`;
}

function imageDataUrlToBlob(url: string, anchorLabel: string): Blob {
  const match = url.match(/^data:([^;,]+)(;base64)?,(.*)$/i);
  const fileType = match?.[1]?.toLowerCase() ?? "";
  if (!match || !PRODUCT_IMAGE_UPLOAD_TYPES.has(fileType)) {
    throw new Error(
      `${anchorLabel}: dropped data URL is not a supported image`
    );
  }
  const payload = match[3] ?? "";
  const bytes = match[2]
    ? Uint8Array.from(atob(payload), char => char.charCodeAt(0))
    : new TextEncoder().encode(decodeURIComponent(payload));
  return new Blob([bytes], { type: fileType });
}

function anchorFileFromBlob(
  blob: Blob,
  media: { url: string; title?: string },
  fileType: string,
  anchorLabel: string
): File {
  if (!PRODUCT_IMAGE_UPLOAD_TYPES.has(fileType)) {
    throw new Error(`${anchorLabel}: dropped media is not a supported image`);
  }
  if (blob.size > PRODUCT_IMAGE_UPLOAD_MAX_BYTES) {
    throw new Error(`${anchorLabel}: dropped image is larger than 10MB`);
  }
  return new File(
    [blob],
    safeAnchorImageFileName(media.title, media.url, fileType),
    { type: fileType, lastModified: Date.now() }
  );
}

async function fetchMediaUrlAsAnchorFile(
  media: { url: string; title?: string },
  anchorLabel: string
): Promise<File> {
  if (/^data:image\//i.test(media.url)) {
    const blob = imageDataUrlToBlob(media.url, anchorLabel);
    return anchorFileFromBlob(
      blob,
      media,
      compactText(blob.type).toLowerCase(),
      anchorLabel
    );
  }

  let requestUrl: URL;
  try {
    requestUrl = new URL(media.url, globalThis.location?.href);
  } catch {
    throw new Error(`${anchorLabel}: dropped image URL is invalid`);
  }
  const sameOrigin = requestUrl.origin === globalThis.location?.origin;
  const response = await fetch(requestUrl.href, {
    credentials: sameOrigin ? "include" : "omit",
  });
  if (!response.ok) {
    throw new Error(`${anchorLabel}: could not read the dropped image`);
  }
  const blob = await response.blob();
  const headerType = compactText(response.headers.get("content-type"))
    .split(";")[0]
    .trim()
    .toLowerCase();
  const fileType =
    compactText(blob.type).toLowerCase() ||
    headerType ||
    inferImageFileTypeFromUrl(media.url);
  if (!PRODUCT_IMAGE_UPLOAD_TYPES.has(fileType)) {
    throw new Error(`${anchorLabel}: dropped media is not a supported image`);
  }
  return anchorFileFromBlob(blob, media, fileType, anchorLabel);
}

function ProductMediaCard({
  asset,
  isAttaching = false,
  isDeleting = false,
  onAttachImage,
  onDelete,
}: {
  asset: ProductMediaAsset;
  isAttaching?: boolean;
  isDeleting?: boolean;
  onAttachImage?: (asset: ProductMediaAsset) => void | Promise<void>;
  onDelete?: (asset: ProductMediaAsset) => void | Promise<void>;
}) {
  const canDragToProduct = asset.mediaType === "image";
  return (
    <article
      className="overflow-hidden rounded-lg border bg-white shadow-sm"
      draggable={canDragToProduct}
      onDragStart={event => startMediaDrag(event, asset)}
      title={canDragToProduct ? "Drag to product images" : undefined}
    >
      <div className="relative aspect-video bg-slate-100">
        {asset.mediaType === "image" ? (
          <AuthenticatedMediaImage
            src={asset.url}
            alt={asset.title}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : asset.mediaType === "video" ? (
          <video
            src={asset.url}
            className="h-full w-full object-cover"
            muted
            playsInline
          />
        ) : (
          <div className="flex h-full items-center justify-center text-slate-600">
            {mediaIcon(asset.mediaType)}
          </div>
        )}
        <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-1 text-[11px] font-medium text-slate-600 shadow-sm">
          {mediaTabLabel(asset.mediaType)}
        </span>
        {onDelete ? (
          <button
            type="button"
            className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full border border-red-100 bg-white/95 text-red-700 shadow-sm transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-90"
            title="Delete from Media Library"
            aria-label={`Delete ${asset.title} from Media Library`}
            disabled={isDeleting}
            onClick={event => {
              event.preventDefault();
              event.stopPropagation();
              void onDelete(asset);
            }}
          >
            {isDeleting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
          </button>
        ) : null}
      </div>
      <div className="space-y-1 p-2">
        <p className="line-clamp-2 text-xs font-medium text-slate-800">
          {asset.title}
        </p>
        <p className="truncate text-[11px] text-slate-500">{asset.source}</p>
        {canDragToProduct && onAttachImage ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-1 h-7 w-full gap-1 text-xs"
            disabled={isAttaching}
            onClick={() => void onAttachImage(asset)}
          >
            <PackagePlus className="h-3.5 w-3.5" />
            Attach as product image
          </Button>
        ) : null}
      </div>
    </article>
  );
}

function AutoReviewRefChip({
  value,
  className,
  labelMax = 44,
}: {
  value: string;
  className: string;
  labelMax?: number;
}) {
  const href = autoReviewRefHref(value);
  const label = shortAuditRef(value, labelMax);
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className={`${className} inline-flex items-center gap-1 hover:underline`}
      >
        <ExternalLink className="h-3 w-3 shrink-0" />
        {label}
      </a>
    );
  }
  return <span className={className}>{label}</span>;
}

export default function MarketplaceCaptureProductDetail() {
  const { confirm } = useConfirm();
  const { t, locale } = useScopedTranslation(["common"]);
  const isThaiLocale = locale === "th";
  const hookPreferences = trpc.users.getPreferences.useQuery();
  const saveHookPreferences = trpc.users.updatePreferences.useMutation({
    onSuccess: () => { void hookPreferences.refetch(); },
    onError: () => toast.error(isThaiLocale
      ? "ใช้ค่านี้กับงานปัจจุบัน แต่บันทึกค่าเริ่มต้นไม่สำเร็จ"
      : "Applied to this job. Could not save the default."),
  });
  const [jobHookIntensity, setJobHookIntensity] = useState<HookIntensity | undefined>();
  const [hookConceptCount, setHookConceptCount] = useState<3 | 5>(3);
  const hookIntensity = resolveAutoReviewHookIntensity(jobHookIntensity, hookPreferences.data?.marketplaceAutoReviewHookIntensity);

  const visualEntertainmentCopy = VISUAL_ENTERTAINMENT_UI_COPY[
    isThaiLocale ? "th" : "en"
  ];
  const documentaryVisualExplainerCopy = DOCUMENTARY_VISUAL_EXPLAINER_COPY[
    isThaiLocale ? "th" : "en"
  ];
  const hyperframesCopy = getMarketplaceHyperframesUiCopy();
  const [location, setLocation] = useLocation();
  const isAutoReviewJobSetupRoute = location.startsWith(
    "/marketplace/auto-review/new/"
  );
  const productId = getProductId(location);
  const isProductlessAutoReview =
    isAutoReviewJobSetupRoute && isMarketplaceAutoReviewNoProductId(productId);
  const productlessContentMode = isProductlessAutoReview
    ? productlessAutoReviewContentMode(
        typeof window === "undefined" ? "" : window.location.search
      )
    : null;
  const socialGrowthActionId = isAutoReviewJobSetupRoute
    ? new URLSearchParams(window.location.search).get("socialGrowthActionId")
    : null;
  const socialGrowthContextQuery = trpc.socialGrowth.autoReviewContext.useQuery(
    {
      dailyActionId: socialGrowthActionId ?? "",
      productId,
    },
    {
      enabled: Boolean(socialGrowthActionId && productId),
      retry: false,
      staleTime: 0,
    }
  );
  const socialGrowthContext = socialGrowthContextQuery.data;
  const appliedSocialGrowthContextIdRef = useRef("");
  const [panelTab, setPanelTab] = useState<ProductPanelTab>("product");
  const [mediaTab, setMediaTab] = useState<ProductMediaTab>("image");
  const [productFilterEnabled, setProductFilterEnabled] = useState(true);
  const [libraryPageIndex, setLibraryPageIndex] = useState(0);
  const [libraryPanelItems, setLibraryPanelItems] = useState<any[]>([]);
  const [isEditingProduct, setIsEditingProduct] = useState(false);
  const [affiliateLinksDraft, setAffiliateLinksDraft] = useState("");
  const [productEditForm, setProductEditForm] = useState<ProductEditForm>({
    productName: "",
    descriptionText: "",
    priceCurrent: "",
    commissionRatePercent: "",
    productPageUrl: "",
    soldCountText: "",
    capturedCategoryText: "",
    shopName: "",
    productCategory: "auto",
    ratingScore: "",
    reviewCountText: "",
    affiliateUrl: "",
  });
  const [deletedLibraryItemIds, setDeletedLibraryItemIds] = useState<
    Set<number>
  >(() => new Set());
  const [deletingLibraryItemId, setDeletingLibraryItemId] = useState<
    number | null
  >(null);
  const [isDropActive, setIsDropActive] = useState(false);
  const [autoReviewOutputMode, setAutoReviewOutputMode] =
    useState<AutoReviewOutputMode>("storyboard_images");
  const [autoReviewFrameStrategy, setAutoReviewFrameStrategy] =
    useState<AutoReviewFrameStrategy>("storyboard_3x3_split");
  const [autoReviewAudioStrategy, setAutoReviewAudioStrategy] =
    useState<AutoReviewAudioStrategy>("native_video_audio");
  const [autoReviewShotCount, setAutoReviewShotCount] =
    useState<AutoReviewShotCount>(9);
  const [autoReviewOverlayTextMode, setAutoReviewOverlayTextMode] =
    useState<AutoReviewOverlayTextMode>("no_text");
  const [autoReviewModelPreferences, setAutoReviewModelPreferencesState] =
    useState<AutoReviewModelPreferences>(() =>
      loadStoredAutoReviewModelPreferences()
    );
  const setAutoReviewModelPreferences = useCallback(
    (action: Parameters<typeof setAutoReviewModelPreferencesState>[0]) => {
      setAutoReviewModelPreferencesState(current => {
        const next = typeof action === "function" ? action(current) : action;
        persistStoredAutoReviewModelPreferences(next);
        return next;
      });
    },
    []
  );
  const autoReviewImageModel =
    autoReviewModelPreferences.imageModel ?? "google-banana-2";
  // Empty string means "auto (follow quality mode)" — the historical
  // fixed mapping of fast_draft/balanced -> gpt-4o-mini, premium_strict_qa
  // -> gpt-4o. Vision-capable models change often, so users can override it.
  const autoReviewVisionQaModel =
    autoReviewModelPreferences.visionQaModel ?? "";
  const setAutoReviewVisionQaModel = useCallback(
    (visionQaModel: string) =>
      setAutoReviewModelPreferences(current => ({
        ...current,
        visionQaModel,
      })),
    [setAutoReviewModelPreferences]
  );
  // Standard Order credit-cap selector (image repair rounds). "" = no
  // selection, which omits the field from startAutoReviewMutation and keeps
  // today's behavior exactly. Persisted per productId (route has no `key`,
  // so this component instance can survive a product-to-product
  // navigation) via the safe localStorage helpers above.
  const [hybridShotPlanning, setHybridShotPlanning] = useState(false);
  const [allowBasicVideoFallback, setAllowBasicVideoFallback] = useState(false);
  const [autoReviewGenerateVideo, setAutoReviewGenerateVideo] = useState(false);
  const [creativeMode, setCreativeMode] =
    useState<(typeof creativeModeOptions)[number]["value"]>("legacy");
  const [creativeFormat, setCreativeFormat] =
    useState<(typeof creativeFormatOptions)[number]["value"]>("auto");
  const [autoReviewQualityMode, setAutoReviewQualityMode] =
    useState<AutoReviewQualityMode>(() =>
      loadStoredAutoReviewQualityMode(productId)
    );
  // Guards the productId -> reload effect and the autoReviewQualityMode ->
  // persist effect from racing each other. Without this, switching product
  // (this route has no `key`, so the component never remounts) would run
  // both effects in the same commit while `autoReviewQualityMode` still
  // holds the PREVIOUS product's value, and the persist effect would
  // overwrite the new product's saved choice with the old product's
  // leftover state. Skip exactly one persist right after a reload.
  const skipNextAutoReviewQualityModePersistRef = useRef(false);
  useEffect(() => {
    skipNextAutoReviewQualityModePersistRef.current = true;
    setAutoReviewQualityMode(loadStoredAutoReviewQualityMode(productId));
  }, [productId]);
  useEffect(() => {
    if (skipNextAutoReviewQualityModePersistRef.current) {
      skipNextAutoReviewQualityModePersistRef.current = false;
      return;
    }
    persistStoredAutoReviewQualityMode(productId, autoReviewQualityMode);
  }, [productId, autoReviewQualityMode]);
  // Display-only estimate for the Standard Order quality-mode selector.
  // Falls back to "balanced" (today's server-side default) when the user
  // hasn't picked anything yet, so the helper text always reflects what
  // will actually happen.
  const autoReviewQualityModeEstimateRounds =
    AUTO_REVIEW_QUALITY_MODE_ROUNDS[autoReviewQualityMode || "balanced"];
  const autoReviewQualityModeMaxImages =
    autoReviewShotCount * autoReviewQualityModeEstimateRounds;
  const autoReviewQualityModeEstimateTextTh = `${autoReviewShotCount} ช็อต × สูงสุด ${autoReviewQualityModeEstimateRounds} รอบ/ช็อต = สูงสุดประมาณ ${autoReviewQualityModeMaxImages} ภาพ (ปกติใช้ ~${autoReviewShotCount} ภาพ ถ้าผ่าน QA รอบแรก)${
    autoReviewQualityMode
      ? ""
      : " • ยังไม่เลือก = ใช้ค่าเริ่มต้นของระบบ (มาตรฐาน)"
  }`;
  const autoReviewQualityModeEstimateTextEn = `${autoReviewShotCount} shots × up to ${autoReviewQualityModeEstimateRounds} round(s)/shot = up to ~${autoReviewQualityModeMaxImages} images worst case (typically ~${autoReviewShotCount} if QA passes on the first try).${
    autoReviewQualityMode ? "" : " No selection = system default (Standard)."
  }`;
  const autoReviewQualityModeEstimateText = `${autoReviewQualityModeEstimateTextTh} | ${autoReviewQualityModeEstimateTextEn}`;
  const [autoReviewMcpConnectionId, setAutoReviewMcpConnectionId] = useState<
    string | null
  >(null);
  const [autoReviewMcpSharedGroupId, setAutoReviewMcpSharedGroupId] = useState<
    number | null
  >(null);
  const [autoReviewLaunchMode, setAutoReviewLaunchMode] =
    useState<MarketplaceAutoReviewLaunchMode>("auto_storyboard_review");
  const [showAutoStoryboardAdvanced, setShowAutoStoryboardAdvanced] =
    useState(false);
  const [autoStoryboardOverrides, setAutoStoryboardOverridesState] =
    useState<HyperframesAutoPlanOverrideInput>(() => {
      const storedOverrides = loadStoredAutoStoryboardOverrides();
      const selectedImageModel =
        loadStoredAutoReviewModelPreferences().imageModel?.trim();
      return selectedImageModel
        ? { ...storedOverrides, imageModel: selectedImageModel }
        : storedOverrides;
    });
  const setAutoStoryboardOverrides = useCallback(
    (action: Parameters<typeof setAutoStoryboardOverridesState>[0]) => {
      setAutoStoryboardOverridesState(current => {
        const next = typeof action === "function" ? action(current) : action;
        persistStoredAutoStoryboardOverrides(next);
        return next;
      });
    },
    []
  );
  const setAutoReviewImageModel = useCallback(
    (imageModel: AutoReviewImageModel) => {
      setAutoReviewModelPreferences(current => ({ ...current, imageModel }));
      setAutoStoryboardOverrides(current => ({ ...current, imageModel }));
    },
    [setAutoReviewModelPreferences, setAutoStoryboardOverrides]
  );
  // Marketplace two-character-conversation feature (planning/marketplace-
  // two-character-conversation/plan.md §3.6/§3.8) — STAGED pipeline's
  // requested per-shot video duration. `undefined` (the default) omits
  // `referenceAnchors.shotDurationSeconds` entirely, matching today's
  // implicit 10s default byte-for-byte; kept as its own piece of state
  // rather than folded into `autoStoryboardOverrides` (see the doc comment
  // on `AutoStoryboardAdvancedOverrides`'s `shotDurationSeconds` prop for why).
  const [autoReviewShotDurationSeconds, setAutoReviewShotDurationSeconds] =
    useState<number | undefined>(undefined);
  // Marketplace flexible-shots-and-creation-casting (planning/marketplace-
  // flexible-shots-and-creation-casting/plan.md, W1/W3) — STAGED pipeline's
  // flexible shot count. Four shots is the common Auto Storyboard Review
  // default; send it explicitly so the plan and run use the same count.
  const [autoReviewStagedShotCount, setAutoReviewStagedShotCount] = useState<
    "auto" | number | undefined
  >(4);
  // This page is reused when the route switches to another listing, so reset
  // this per-job setting instead of carrying the previous listing's choice.
  useEffect(() => {
    setAutoReviewStagedShotCount(4);
  }, [productId]);
  const [autoReviewLanguagePlan, setAutoReviewLanguagePlan] = useState({
    summaryLanguage: "th" as "th" | "en",
    dialogueLanguage: "th" as "th" | "en",
    promptLanguage: "en" as "th" | "en",
  });
  useEffect(() => {
    setAutoReviewLanguagePlan({
      summaryLanguage: "th",
      dialogueLanguage: "th",
      promptLanguage: "en",
    });
  }, [productId]);
  // Display-only estimate for the Auto flow's promoted quality-mode control
  // (2026-07-23 user feedback). Reads the SAME `autoStoryboardOverrides`
  // state AutoStoryboardAdvancedOverrides's qualityMode dropdown reads, so
  // both controls always agree on the selected value and this number never
  // drifts from what will actually be sent on start.
  const autoStoryboardQualityMode = resolveAutoStoryboardQualityMode(
    autoStoryboardOverrides
  );
  const autoStoryboardQualityModeRounds =
    AUTO_STORYBOARD_QUALITY_MODE_ROUNDS[autoStoryboardQualityMode];
  const [pendingAutoReviewAction, setPendingAutoReviewAction] =
    useState<AutoReviewStartAction | null>(null);
  const [showAutoReviewRuns, setShowAutoReviewRuns] = useState(false);
  const [showAutoReviewHistory, setShowAutoReviewHistory] = useState(false);
  const [optimisticAutoStoryboardStart, setOptimisticAutoStoryboardStart] =
    useState(false);
  const [conceptSelectionRunId, setConceptSelectionRunId] = useState("");
  const autoStoryboardStartAttemptRef = useRef(0);
  const autoStoryboardStalePlanRetryKeysRef = useRef(new Set<string>());
  const [collapsedAutoReviewRunIds, setCollapsedAutoReviewRunIds] = useState<
    Set<string>
  >(() => new Set());
  const [collapsedAutoReviewPanelIds, setCollapsedAutoReviewPanelIds] =
    useState<Set<string>>(() => new Set());
  const [suppressedAutoReviewRunIds, setSuppressedAutoReviewRunIds] = useState<
    Set<string>
  >(() => new Set());
  const [previewAutoReviewImage, setPreviewAutoReviewImage] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [activeAnchorDrop, setActiveAnchorDrop] =
    useState<AutoReviewAnchorDropRole | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const characterAnchorUploadInputRef = useRef<HTMLInputElement | null>(null);
  const environmentAnchorUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [productAnchorSelection, setProductAnchorSelection] = useState<{
    productId: string;
    imageId: string | null;
    explicit: boolean;
  }>(() => ({ productId, imageId: null, explicit: false }));
  const currentProductAnchorSelection =
    productAnchorSelection.productId === productId
      ? productAnchorSelection
      : null;
  const selectedProductImageId =
    currentProductAnchorSelection?.imageId ?? null;
  const setSelectedProductImageId = useCallback(
    (imageId: string | null) => {
      setProductAnchorSelection({ productId, imageId, explicit: true });
    },
    [productId]
  );
  const [optimisticProductImage, setOptimisticProductImage] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [imageDimensions, setImageDimensions] = useState<
    Record<string, ImageDimensions>
  >({});
  const [characterAnchor, setCharacterAnchor] =
    useState<UploadedReferenceAnchor | null>(null);
  const [environmentAnchor, setEnvironmentAnchor] =
    useState<UploadedReferenceAnchor | null>(null);
  const [autoReviewCharacterMode, setAutoReviewCharacterMode] =
    useState<AutoReviewCharacterMode>(
      isProductlessAutoReview ? "described_character" : "uploaded_reference"
    );
  // Marketplace flexible-shots-and-creation-casting (planning/marketplace-
  // flexible-shots-and-creation-casting/plan.md, W3) — creation-time drama
  // cast, picked via the SAME `MarketplaceDramaCharacterPickerDialog` the
  // review panel already uses (`feedback_reuse_existing_ui_patterns`). Max 2
  // entries. Empty array = today's byte-identical behavior — `characterCast`
  // is omitted entirely from both the legacy and hyperframes run-start
  // mutations (see `autoReviewCharacterCastPayload` below).
  const [autoReviewCharacterCast, setAutoReviewCharacterCast] = useState<
    ReferenceManifestItem[]
  >([]);
  const [autoReviewStoryWardrobeContinuity, setAutoReviewStoryWardrobeContinuity] =
    useState(true);
  const [autoReviewStoryWardrobeStyle, setAutoReviewStoryWardrobeStyle] =
    useState<MarketplaceStoryWardrobeStyle>("auto_content");
  const [autoReviewProductDemoMode, setAutoReviewProductDemoMode] = useState<
    "auto" | "required" | "none"
  >("auto");
  const [documentaryMascotName, setDocumentaryMascotName] = useState("auto");
  const [autoReviewContentMode, setAutoReviewContentMode] =
    useState<MarketplaceAutoReviewContentMode>(
      productlessContentMode ?? "product_review"
    );
  const [autoReviewVisualStyle, setAutoReviewVisualStyle] = useState<
    MarketplaceAutoReviewVisualStyle | "auto"
  >("auto");
  const autoReviewModeUsesCast =
    autoReviewCharacterMode === "uploaded_reference";
  // Resolve the selected Drama Series cast before querying the plan so the
  // plan hash and the eventual start request use the exact same overrides.
  const autoReviewCharacterCastPayload = useMemo(
    (): MarketplaceCharacterCastEntryInput[] =>
      !autoReviewModeUsesCast
        ? []
        : autoReviewCharacterCast
            .slice(0, MARKETPLACE_CHARACTER_CAST_MAX)
            .map((item, index) => {
              const characterName =
                item.characterName || item.label || `Character ${index + 1}`;
              return {
                characterName,
                ...(item.characterRole
                  ? { characterRole: item.characterRole }
                  : {}),
                ...(item.vdCharacterId
                  ? { vdCharacterId: item.vdCharacterId }
                  : {}),
                ...(item.vdBaseCharacterId
                  ? { vdBaseCharacterId: item.vdBaseCharacterId }
                  : {}),
                ...(item.variantLabel ? { variantLabel: item.variantLabel } : {}),
                ...(typeof item.depictsMinor === "boolean"
                  ? { depictsMinor: item.depictsMinor }
                  : {}),
                ...(item.vdSeriesId ? { vdSeriesId: item.vdSeriesId } : {}),
                ...(item.vdCharacterId && autoReviewStoryWardrobeContinuity
                  ? { storyWardrobeContinuity: true }
                  : {}),
                ...(item.vdCharacterId && autoReviewStoryWardrobeContinuity
                  ? { storyWardrobeStyle: autoReviewStoryWardrobeStyle }
                  : {}),
                ...(item.portraitAssetId
                  ? { portraitAssetId: item.portraitAssetId }
                  : {}),
                ...(item.url ? { url: item.url } : {}),
                ...(item.ageRange ? { ageRange: item.ageRange } : {}),
                ...(item.descriptor ? { descriptor: item.descriptor } : {}),
              };
            }),
    [
      autoReviewCharacterCast,
      autoReviewModeUsesCast,
      autoReviewStoryWardrobeContinuity,
      autoReviewStoryWardrobeStyle,
    ]
  );
  const autoReviewHasTieInLeadCast = (["host", "guest"] as const).every(role =>
    autoReviewCharacterCastPayload.some(member => member.characterRole === role)
  );
  const autoReviewHasSelectedMinorCharacter =
    autoReviewModeUsesCast &&
    autoReviewCharacterCastPayload.some(member => {
      const ageRange = parseCharacterCastingAgeRange(member.ageRange);
      return member.depictsMinor === true || (ageRange?.min ?? 18) < 18;
    });
  const autoStoryboardOverridesWithCast = useMemo(
    () =>
      autoReviewCharacterCastPayload.length > 0
        ? {
            ...autoStoryboardOverrides,
            characterCast: autoReviewCharacterCastPayload,
          }
        : autoStoryboardOverrides,
    [autoReviewCharacterCastPayload, autoStoryboardOverrides]
  );
  /** Hidden file input for uploading character images straight into the cast
   *  roster (shares the 4-person cap with Drama Series picks). */
  const autoReviewCastUploadInputRef = useRef<HTMLInputElement>(null);
  const [autoReviewDramaPickerOpen, setAutoReviewDramaPickerOpen] =
    useState(false);
  const [autoReviewCharacterGender, setAutoReviewCharacterGender] =
    useState("female");
  const [autoReviewCharacterAge, setAutoReviewCharacterAge] =
    useState("young_adult_20_29");
  const [autoReviewCharacterAppearance, setAutoReviewCharacterAppearance] =
    useState("thai");
  const [autoReviewCharacterRole, setAutoReviewCharacterRole] =
    useState("reviewer");
  const [autoReviewCharacterStyle, setAutoReviewCharacterStyle] =
    useState("friendly_everyday");
  const [autoReviewTone, setAutoReviewTone] =
    useState<AutoReviewReviewTone>(() => {
      const storedTone = loadStoredAutoReviewTone();
      if (!storedTone) return "irritated_problem";
      return LEGACY_EMOTIONS.has(storedTone)
        ? (storedTone as AutoReviewReviewTone)
        : "";
    });
  const [autoReviewEmotionalDirection, setAutoReviewEmotionalDirection] =
    useState<MarketplaceAutoReviewEmotionalDirectionConfig | undefined>(() => {
      const storedTone = loadStoredAutoReviewTone();
      return storedTone && !LEGACY_EMOTIONS.has(storedTone)
        ? { primaryEmotion: storedTone }
        : undefined;
    });
  const [autoReviewTipsKnowledgeConfig, setAutoReviewTipsKnowledgeConfig] =
    useState<MarketplaceAutoReviewTipsKnowledgeConfig>(
      DEFAULT_MARKETPLACE_AUTO_REVIEW_TIPS_KNOWLEDGE_CONFIG
    );
  const [visualEntertainmentStoryTopic, setVisualEntertainmentStoryTopic] =
    useState("");
  const [visualEntertainmentSelectedFormats, setVisualEntertainmentSelectedFormats] =
    useState<string[]>([]);
  const [visualEntertainmentSelectedDynamics, setVisualEntertainmentSelectedDynamics] =
    useState<string[]>([]);
  const [visualEntertainmentAdditionalGuidance, setVisualEntertainmentAdditionalGuidance] =
    useState("");
  const [visualEntertainmentGeneratedIdeas, setVisualEntertainmentGeneratedIdeas] =
    useState<VisualEntertainmentGeneratedIdea[]>([]);
  const [visualEntertainmentIdeaHistory, setVisualEntertainmentIdeaHistory] =
    useState<string[]>([]);
  const [visualEntertainmentSelectedIdeaId, setVisualEntertainmentSelectedIdeaId] =
    useState("");
  const [visualEntertainmentGeneratedIdeaGuidance, setVisualEntertainmentGeneratedIdeaGuidance] =
    useState("");
  const [documentaryVisualExplainerTopic, setDocumentaryVisualExplainerTopic] =
    useState("");
  const [documentaryVisualExplainerResearchScope, setDocumentaryVisualExplainerResearchScope] =
    useState("");
  const [documentaryVisualExplainerFormats, setDocumentaryVisualExplainerFormats] =
    useState<string[]>([]);
  const [documentaryVisualExplainerDomains, setDocumentaryVisualExplainerDomains] =
    useState<string[]>([]);
  const [documentaryVisualExplainerIdeas, setDocumentaryVisualExplainerIdeas] =
    useState<DocumentaryVisualExplainerGeneratedIdea[]>([]);
  const [documentaryVisualExplainerIdeaHistory, setDocumentaryVisualExplainerIdeaHistory] =
    useState<string[]>([]);
  const [documentaryVisualExplainerSelectedIdeaId, setDocumentaryVisualExplainerSelectedIdeaId] =
    useState("");
  const [documentaryVisualExplainerSelectedIdeaGuidance, setDocumentaryVisualExplainerSelectedIdeaGuidance] =
    useState("");
  const [autoReviewFormat, setAutoReviewFormat] =
    useState<AutoReviewFormat>("");
  const [autoReviewStorytellingStructure, setAutoReviewStorytellingStructure] =
    useState<AutoReviewStorytellingStructure>("");
  const [autoReviewCreativePresets, setAutoReviewCreativePresets] = useState<
    AutoReviewCreativePresetSelection[]
  >([]);
  const [
    autoReviewExcludePromotionalContent,
    setAutoReviewExcludePromotionalContent,
  ] = useState(true);
  useEffect(() => {
    setAutoReviewExcludePromotionalContent(true);
    setAutoReviewContentMode(
      productlessContentMode ?? "product_review"
    );
    setAutoReviewCharacterMode(
      isProductlessAutoReview ? "described_character" : "uploaded_reference"
    );
    setVisualEntertainmentStoryTopic("");
    setVisualEntertainmentSelectedFormats([]);
    setVisualEntertainmentSelectedDynamics([]);
    setVisualEntertainmentAdditionalGuidance("");
    setVisualEntertainmentGeneratedIdeas([]);
    setVisualEntertainmentIdeaHistory([]);
    setVisualEntertainmentSelectedIdeaId("");
    setVisualEntertainmentGeneratedIdeaGuidance("");
    setDocumentaryVisualExplainerTopic("");
    setDocumentaryVisualExplainerResearchScope("");
    setDocumentaryVisualExplainerFormats([]);
    setDocumentaryVisualExplainerDomains([]);
    setDocumentaryVisualExplainerIdeas([]);
    setDocumentaryVisualExplainerIdeaHistory([]);
    setDocumentaryVisualExplainerSelectedIdeaId("");
    setDocumentaryVisualExplainerSelectedIdeaGuidance("");
    setDocumentaryMascotName("auto");
    setConceptSelectionRunId("");
  }, [productId, isProductlessAutoReview, productlessContentMode]);
  useEffect(() => {
    if (
      !socialGrowthActionId ||
      !socialGrowthContext ||
      socialGrowthContext.dailyActionId !== socialGrowthActionId ||
      appliedSocialGrowthContextIdRef.current === socialGrowthContext.dailyActionId
    ) return;

    const direction = socialGrowthContext.creativeDirection;
    appliedSocialGrowthContextIdRef.current = socialGrowthContext.dailyActionId;
    setAutoReviewContentMode(direction.autoReviewContentMode);
    setAutoReviewTone(direction.autoReviewTone);
    setAutoReviewEmotionalDirection(undefined);
    setAutoReviewFormat(
      direction.reviewFormat === "drama_tie_in" ? "drama_tie_in" : ""
    );
    setAutoReviewStorytellingStructure(
      AUTO_REVIEW_STORYTELLING_STRUCTURES.some(item => item.id === direction.storyStructure)
        ? direction.storyStructure as AutoReviewStorytellingStructure
        : ""
    );

    const series = socialGrowthContext.channelSeries;
    const characters = series?.characters ?? [];
    const preferredNames = [
      ...direction.characterReferences,
      ...direction.characterPreferences,
    ].map(value => value.trim().toLocaleLowerCase()).filter(Boolean);
    const selectedCharacters = characters
      .map((character, index) => ({
        character,
        index,
        score: preferredNames.some(preference => [
          character.characterId,
          character.name,
          character.role ?? "",
          character.narrativeRole ?? "",
        ].some(value => value.trim().toLocaleLowerCase() === preference)) ? 1 : 0,
      }))
      .sort((left, right) => right.score - left.score || left.index - right.index)
      .slice(0, 2)
      .map(({ character }, index) => ({
        role: "character",
        label: character.name,
        characterName: character.name,
        characterRole: index === 0 ? "host" : "guest",
        active: true,
        vdCharacterId: character.characterId,
        vdSeriesId: series!.seriesId,
        ...(character.portraitUrl ? { url: character.portraitUrl } : {}),
        ...(character.portraitAssetId ? { portraitAssetId: character.portraitAssetId } : {}),
        ...(character.ageRange ? { ageRange: character.ageRange } : {}),
        ...([character.role, character.narrativeRole, character.occupation, character.description]
          .filter((value): value is string => Boolean(value?.trim()))
          .length
          ? { descriptor: [character.role, character.narrativeRole, character.occupation, character.description]
              .filter((value): value is string => Boolean(value?.trim()))
              .join(" · ") }
          : {}),
      } as ReferenceManifestItem));
    setAutoReviewCharacterCast(selectedCharacters);
    setAutoReviewCharacterMode(selectedCharacters.length ? "uploaded_reference" : "product_only");
    if (direction.reviewFormat === "drama_tie_in" && selectedCharacters.length < 2) {
      setAutoReviewFormat("");
    }
  }, [socialGrowthActionId, socialGrowthContext]);
  // Feature 136 (section 02) — selected multi-angle product reference
  // images; default empty. Section 11 owns the picker UI (chips/meter) that
  // populates this via `setAutoReviewProductAngleLabels`; this exact state
  // identifier is a cross-section contract section 11 depends on.
  const [autoReviewProductAngleLabels, setAutoReviewProductAngleLabels] =
    useState<AutoReviewProductAngleImageEntry[]>([]);
  const autoReviewAngleHydratedProductIdRef = useRef<string | null>(null);
  const [optimisticHeroProductImageId, setOptimisticHeroProductImageId] =
    useState<string | null>(null);
  const [
    autoReviewPrimaryCharacterDetails,
    setAutoReviewPrimaryCharacterDetails,
  ] = useState("");
  const [
    autoReviewSecondaryCharacterDetails,
    setAutoReviewSecondaryCharacterDetails,
  ] = useState("");
  const [autoReviewPropDetails, setAutoReviewPropDetails] = useState("");
  const [autoReviewMotionDirection, setAutoReviewMotionDirection] =
    useState("");
  const [autoReviewCharacterPresenceMode, setAutoReviewCharacterPresenceMode] =
    useState<"auto" | "every_frame" | "most_frames">("auto");
  const suppressAddImageToastRef = useRef(false);
  const requestedLibraryPageRef = useRef(0);
  const utils = trpc.useUtils();
  const tenantFeatureFlags = useTenantFeatureFlags();
  const marketplaceIntelligenceEnabled =
    MARKETPLACE_INTELLIGENCE_FEATURE_FLAGS.some(
      flag => tenantFeatureFlags[flag] === true
    );

  const product = trpc.marketplaceCapture.getProduct.useQuery(
    { productId },
    { enabled: Boolean(productId) && !isProductlessAutoReview }
  );
  const productComplianceProfile =
    trpc.marketplaceCapture.getProductComplianceProfile.useQuery(
      { productId },
      {
        enabled: Boolean(productId) && !isProductlessAutoReview,
        retry: false,
        staleTime: 60_000,
      }
    );
  const productData = product.data as any;
  const productItem = productData?.product ?? productData;
  const generateVisualEntertainmentIdeasMutation =
    trpc.marketplaceCapture.generateVisualEntertainmentIdeas.useMutation({
      onSuccess: result => {
        setVisualEntertainmentGeneratedIdeas(result.ideas);
        setVisualEntertainmentSelectedIdeaId("");
        setVisualEntertainmentIdeaHistory(current => {
          const combined = [...current, ...result.ideas.map(idea => idea.title)];
          const unique = combined.filter(
            (title, index) =>
              combined.findIndex(
                candidate =>
                  candidate.trim().toLocaleLowerCase() ===
                  title.trim().toLocaleLowerCase()
              ) === index
          );
          return unique.slice(-24);
        });
        toast.success(
          isThaiLocale
            ? "ได้ไอเดีย Visual Entertainment ชุดใหม่แล้ว"
            : "Fresh Visual Entertainment ideas are ready"
        );
      },
      onError: () => {
        toast.error(
          isThaiLocale
            ? "สร้างไอเดียไม่สำเร็จ กรุณาลองอีกครั้ง"
            : "Could not generate ideas. Please try again."
        );
      },
    });
  const generateDocumentaryVisualExplainerIdeasMutation =
    trpc.marketplaceCapture.generateDocumentaryVisualExplainerIdeas.useMutation({
      onSuccess: result => {
        setDocumentaryVisualExplainerIdeas(result.ideas);
        setDocumentaryVisualExplainerSelectedIdeaId("");
        setDocumentaryVisualExplainerIdeaHistory(current =>
          [...current, ...result.ideas.map(idea => idea.title)]
            .filter(
              (title, index, all) =>
                all.findIndex(
                  candidate =>
                    candidate.trim().toLocaleLowerCase() ===
                    title.trim().toLocaleLowerCase()
                ) === index
            )
            .slice(-24)
        );
        toast.success(
          isThaiLocale
            ? "ค้นคว้าและสร้างไอเดียพร้อมแหล่งอ้างอิงแล้ว"
            : "Researched ideas with sources are ready"
        );
      },
      onError: error => {
        const webSearchUnavailable = error.message.includes(
          "documentary_visual_explainer_web_search_unavailable"
        );
        const sourcesUnavailable = error.message.includes(
          "documentary_visual_explainer_sources_unavailable"
        );
        toast.error(
          webSearchUnavailable
            ? isThaiLocale
              ? "ยังไม่มีโมเดลที่ค้นเว็บได้ กรุณาเปิดใช้โมเดลที่รองรับ Web Search ก่อน"
              : "No web-search model is enabled. Enable a model with web search and try again."
            : sourcesUnavailable
              ? isThaiLocale
                ? "ค้นเว็บแล้วแต่ตรวจสอบแหล่งอ้างอิงไม่ได้ กรุณาลองสร้างไอเดียใหม่อีกครั้ง"
                : "Search completed without verifiable citations. Please research the ideas again."
            : isThaiLocale
              ? "ค้นคว้าไอเดียไม่สำเร็จ กรุณาลองอีกครั้ง"
              : "Could not research ideas. Please try again."
        );
      },
    });
  const productInsights =
    trpc.marketplaceCapture.listInsightsByProduct.useQuery(
      { productId },
      { enabled: Boolean(productId) && !isProductlessAutoReview }
    );
  const marketplaceSnapshotsQuery =
    trpc.marketplaceIntelligence.listSnapshots.useQuery(undefined, {
      enabled:
        Boolean(productId) &&
        !isProductlessAutoReview &&
        marketplaceIntelligenceEnabled,
    });
  const marketplaceMetricEnrichmentsQuery =
    trpc.marketplaceIntelligence.listProductMetricEnrichments.useQuery(
      { productId },
      {
        enabled:
          Boolean(productId) &&
          !isProductlessAutoReview &&
          marketplaceIntelligenceEnabled,
      }
    );
  const createMarketplaceMetricEnrichment =
    trpc.marketplaceIntelligence.createProductMetricEnrichment.useMutation({
      onSuccess: async () => {
        toast.success("Marketplace metric enrichment saved");
        await marketplaceMetricEnrichmentsQuery.refetch();
      },
      onError: (error: any) => {
        toast.error(
          error?.message || "Unable to save marketplace metric enrichment"
        );
      },
    });
  const imageMediaModelsQuery = trpc.mediaModels.list.useQuery({
    type: "image",
  });
  const videoMediaModelsQuery = trpc.mediaModels.list.useQuery({
    type: "video",
  });
  const mcpConnectionsQuery = trpc.mcpConnections.listConnections.useQuery(
    undefined,
    { retry: false }
  );
  const eligibleImageMcpProviderKeys = useMemo(
    () =>
      new Set(
        (mcpConnectionsQuery.data ?? [])
          .filter(connection => {
            if (connection.status !== "connected") return false;
            return (
              !connection.allowedAssetTypes?.length ||
              connection.allowedAssetTypes.includes("image")
            );
          })
          .map(connection => String(connection.providerKey ?? "").trim())
          .filter(Boolean)
      ),
    [mcpConnectionsQuery.data]
  );
  const eligibleVideoMcpProviderKeys = useMemo(
    () =>
      new Set(
        (mcpConnectionsQuery.data ?? [])
          .filter(connection => {
            if (connection.status !== "connected") return false;
            return (
              !connection.allowedAssetTypes?.length ||
              connection.allowedAssetTypes.includes("video")
            );
          })
          .map(connection => String(connection.providerKey ?? "").trim())
          .filter(Boolean)
      ),
    [mcpConnectionsQuery.data]
  );
  useEffect(() => {
    persistStoredAutoStoryboardOverrides(autoStoryboardOverrides);
  }, [autoStoryboardOverrides]);
  const autoReviewImageModelRecords = useMemo(
    () => (imageMediaModelsQuery.data?.models as any[] | undefined) ?? [],
    [imageMediaModelsQuery.data?.models]
  );
  const autoReviewVideoModelRecords = useMemo(
    () => (videoMediaModelsQuery.data?.models as any[] | undefined) ?? [],
    [videoMediaModelsQuery.data?.models]
  );
  const autoReviewImageModelById = useMemo(() => {
    const map = new Map<string, any>();
    for (const model of autoReviewImageModelRecords) {
      const modelId = String(model?.modelId ?? "").trim();
      if (modelId) map.set(modelId, model);
    }
    return map;
  }, [autoReviewImageModelRecords]);
  const resolveAutoReviewImageModelTransport = useCallback(
    (modelId: string) => {
      const model = autoReviewImageModelById.get(modelId);
      return resolveMediaModelTransportConfig({
        provider: model?.provider,
        modelId,
        configJson: model?.configJson,
      });
    },
    [autoReviewImageModelById]
  );
  const autoReviewVideoModelById = useMemo(() => {
    const map = new Map<string, any>();
    for (const model of autoReviewVideoModelRecords) {
      const modelId = String(model?.modelId ?? "").trim();
      if (modelId) map.set(modelId, model);
    }
    return map;
  }, [autoReviewVideoModelRecords]);
  const resolveAutoReviewVideoModelTransport = useCallback(
    (modelId: string) => {
      const model = autoReviewVideoModelById.get(modelId);
      return resolveMediaModelTransportConfig({
        provider: model?.provider,
        modelId,
        configJson: model?.configJson,
      });
    },
    [autoReviewVideoModelById]
  );
  const autoReviewImageModelOptions = useMemo(() => {
    const options = autoReviewImageModelRecords
      .map(model => {
        const modelId = String(model?.modelId ?? "").trim();
        if (!modelId) return null;
        const transport = resolveMediaModelTransportConfig({
          provider: model?.provider,
          modelId,
          configJson: model?.configJson,
        });
        if (
          transport.transport === "mcp" &&
          (!transport.providerKey ||
            !eligibleImageMcpProviderKeys.has(transport.providerKey))
        ) {
          return null;
        }
        const provider = String(
          model?.provider ?? transport.providerKey ?? ""
        ).trim();
        const routeLabel = transport.transport === "mcp" ? "MCP" : "API";
        const providerLabel = provider ? ` • ${provider}` : "";
        return {
          value: modelId,
          label: String(model?.name ?? modelId),
          description:
            String(model?.description ?? "").trim() ||
            `${routeLabel}${providerLabel}`,
          provider,
          transport: transport.transport,
          providerKey: transport.providerKey ?? null,
          creditCost:
            typeof model?.creditCost === "number" ? model.creditCost : null,
          runnerReady:
            modelId === "codex-cli-image-generation"
              ? typeof model?.providerReady === "boolean"
                ? model.providerReady
                : null
              : null,
        };
      })
      .filter(Boolean) as Array<{
      value: string;
      label: string;
      description: string;
      provider: string;
      transport: "gateway_api" | "mcp";
      providerKey: string | null;
      creditCost: number | null;
      runnerReady: boolean | null;
    }>;
    const codexModelId = "codex-cli-image-generation";
    if (!options.some(option => option.value === codexModelId)) {
      options.push({
        value: codexModelId,
        label: "Codex CLI",
        description:
          "ตัวเลือกคงที่ผ่าน Runner — ระบบตรวจความพร้อมตอนเริ่มสร้างภาพและไม่เปลี่ยนโมเดลให้อัตโนมัติ",
        provider: "codex_runner",
        transport: "gateway_api",
        providerKey: "codex_runner",
        creditCost: null,
        runnerReady: null,
      });
    }
    return options;
  }, [
    autoReviewImageModelRecords,
    eligibleImageMcpProviderKeys,
  ]);
  const autoReviewVideoModelOptions = useMemo(() => {
    return autoReviewVideoModelRecords
      .map(model => {
        const modelId = String(model?.modelId ?? "").trim();
        if (!modelId) return null;
        const transport = resolveMediaModelTransportConfig({
          provider: model?.provider,
          modelId,
          configJson: model?.configJson,
        });
        if (
          transport.transport === "mcp" &&
          (!transport.providerKey ||
            !eligibleVideoMcpProviderKeys.has(transport.providerKey))
        ) {
          return null;
        }
        const provider = String(
          model?.provider ?? transport.providerKey ?? ""
        ).trim();
        const routeLabel = transport.transport === "mcp" ? "MCP" : "API";
        const providerLabel = provider ? ` • ${provider}` : "";
        return {
          value: modelId,
          label: String(model?.name ?? modelId),
          description:
            String(model?.description ?? "").trim() ||
            `${routeLabel}${providerLabel}`,
          provider,
          transport: transport.transport,
          providerKey: transport.providerKey ?? null,
          creditCost:
            typeof model?.creditCost === "number" ? model.creditCost : null,
        };
      })
      .filter(Boolean) as Array<{
      value: string;
      label: string;
      description: string;
      provider: string;
      transport: "gateway_api" | "mcp";
      providerKey: string | null;
      creditCost: number | null;
    }>;
  }, [autoReviewVideoModelRecords, eligibleVideoMcpProviderKeys]);
  const autoReviewVisionQaModelsQuery =
    trpc.llmProviders.availableModels.useQuery(undefined, {
      staleTime: 5 * 60 * 1000,
    });
  /**
   * LLM choices for authoring the story plan / running the storyboard skill.
   *
   * `listQualityPlanningModels` returns every enabled public-chat model so
   * creation and redraft choices use the same complete list. Leaving the
   * select on "แนะนำ (อัตโนมัติ)" sends nothing and lets the server resolve
   * from its curated set (`planning/marketplace-four-character-cast/plan.md`).
   */
  const autoReviewStoryPlanningModelsQuery =
    trpc.marketplaceCapture.listQualityPlanningModels.useQuery(undefined, {
      staleTime: 5 * 60 * 1000,
    });
  const autoReviewStoryPlanningModelOptions = useMemo(() => {
    const rows = (autoReviewStoryPlanningModelsQuery.data ?? []) as Array<{
      modelId?: string;
      label?: string;
    }>;
    return rows
      .map(row => ({
        value: String(row?.modelId ?? "").trim(),
        label: String(row?.label ?? row?.modelId ?? "").trim(),
      }))
      .filter(option => option.value);
  }, [autoReviewStoryPlanningModelsQuery.data]);
  const autoReviewVisionQaModelOptions = useMemo(() => {
    // Quality QA picker: restrict to the admin-curated recommended set
    // (model_provider_map.isRecommended) so users can only pick vetted
    // models — the same set the recommendedOnly skills draw from.
    const liveModels = (autoReviewVisionQaModelsQuery.data?.models ?? [])
      .map(model => ({
        value: String(model?.id ?? "").trim(),
        label: String(model?.name ?? model?.id ?? "").trim(),
        isRecommended:
          (model as { isRecommended?: boolean } | null)?.isRecommended === true,
      }))
      .filter(option => option.value);

    if (liveModels.length > 0) {
      const recommended = liveModels.filter(option => option.isRecommended);
      // No curated model yet ⇒ never leave the picker empty (the admin may
      // not have flagged anything); fall back to the full list.
      if (recommended.length === 0) {
        return liveModels.map(({ value, label }) => ({ value, label }));
      }
      const options = recommended.map(({ value, label }) => ({ value, label }));
      // A previously-saved model that has since left the curated set (or was
      // auto-revoked by the quality breaker) must stay visible and labelled —
      // hiding it would leave the select showing a value it cannot display.
      const storedVisionQaModel = String(
        (autoStoryboardOverrides as Record<string, unknown> | null | undefined)
          ?.visionQaModel ?? ""
      ).trim();
      if (
        storedVisionQaModel &&
        !options.some(option => option.value === storedVisionQaModel)
      ) {
        const stored = liveModels.find(
          option => option.value === storedVisionQaModel
        );
        options.push({
          value: storedVisionQaModel,
          label: `${stored?.label || storedVisionQaModel} (ไม่อยู่ในชุดแนะนำ)`,
        });
      }
      return options;
    }
    return MARKETPLACE_AUTO_REVIEW_CURATED_VISION_QA_MODELS.map(modelId => ({
      value: modelId,
      label: modelId,
    }));
  }, [autoReviewVisionQaModelsQuery.data, autoStoryboardOverrides]);
  // Model options load from TWO async sources: mediaModels.list AND
  // mcpConnections.listConnections (MCP models are filtered out of the options
  // until the connections query resolves). Pruning a stored selection before
  // BOTH sources have settled successfully permanently erases the user's saved
  // MCP model choice (the pruned value is immediately re-persisted to
  // localStorage). Only prune once every source is loaded; on query error we
  // keep the stored value — the server fails closed on truly invalid models.
  const autoReviewImageModelSourcesReady =
    imageMediaModelsQuery.isSuccess && mcpConnectionsQuery.isSuccess;
  const autoReviewVideoModelSourcesReady =
    videoMediaModelsQuery.isSuccess && mcpConnectionsQuery.isSuccess;
  useEffect(() => {
    if (!autoReviewImageModelSourcesReady) return;
    if (!autoReviewImageModelOptions.length) return;
    if (
      !autoReviewImageModelOptions.some(
        option => option.value === autoReviewImageModel
      )
    ) {
      setAutoReviewImageModel(autoReviewImageModelOptions[0].value);
    }
  }, [
    autoReviewImageModel,
    autoReviewImageModelOptions,
    autoReviewImageModelSourcesReady,
  ]);
  useEffect(() => {
    if (!autoReviewImageModelSourcesReady) return;
    const overrideImageModel = String(
      autoStoryboardOverrides.imageModel ?? ""
    ).trim();
    if (!overrideImageModel || !autoReviewImageModelOptions.length) return;
    if (
      autoReviewImageModelOptions.some(
        option => option.value === overrideImageModel
      )
    ) {
      return;
    }
    setAutoStoryboardOverrides(previous => {
      if (!previous.imageModel) return previous;
      const next = { ...previous };
      delete next.imageModel;
      return next;
    });
  }, [
    autoReviewImageModelOptions,
    autoReviewImageModelSourcesReady,
    autoStoryboardOverrides.imageModel,
  ]);
  useEffect(() => {
    if (!autoReviewVideoModelSourcesReady) return;
    const overrideVideoModel = String(
      autoStoryboardOverrides.videoModel ?? ""
    ).trim();
    if (!overrideVideoModel || !autoReviewVideoModelOptions.length) return;
    if (
      autoReviewVideoModelOptions.some(
        option => option.value === overrideVideoModel
      )
    ) {
      return;
    }
    setAutoStoryboardOverrides(previous => {
      if (!previous.videoModel) return previous;
      const next = { ...previous };
      delete next.videoModel;
      return next;
    });
  }, [
    autoReviewVideoModelOptions,
    autoReviewVideoModelSourcesReady,
    autoStoryboardOverrides.videoModel,
  ]);
  const buildAutoReviewTransportMetadata = useCallback(
    (imageModelId: string, videoModelId?: string) => {
      const imageTransport = resolveAutoReviewImageModelTransport(imageModelId);
      const videoTransport = videoModelId
        ? resolveAutoReviewVideoModelTransport(videoModelId)
        : null;
      const transport =
        imageTransport.transport === "mcp"
          ? imageTransport
          : videoTransport?.transport === "mcp"
            ? videoTransport
            : null;
      if (!transport) return undefined;
      return {
        transport: "mcp" as const,
        connectionId: autoReviewMcpConnectionId ?? undefined,
        mcpConnectionId: autoReviewMcpConnectionId ?? undefined,
        sharedGroupId: autoReviewMcpSharedGroupId ?? undefined,
      };
    },
    [
      autoReviewMcpConnectionId,
      autoReviewMcpSharedGroupId,
      resolveAutoReviewImageModelTransport,
      resolveAutoReviewVideoModelTransport,
    ]
  );
  const autoStoryboardPlanQuery =
    trpc.marketplaceCapture.getAutoStoryboardReviewPlan.useQuery(
      {
        productId,
        overrides: autoStoryboardOverridesWithCast,
        ...(typeof autoReviewStagedShotCount === "number"
          ? { stagedShotCount: autoReviewStagedShotCount }
          : {}),
        ...(isAutoReviewJobSetupRoute
          ? { workflowMode: "job_workbench" as const }
          : {}),
      },
      {
        enabled: Boolean(productId),
        refetchOnMount: "always",
        refetchOnWindowFocus: true,
        staleTime: 30_000,
      }
    );
  const autoStoryboardPlan = autoStoryboardPlanQuery.data?.plan ?? null;
  // Feature 136 (section 11) — siblings of `plan` on the query response
  // (section 05), present only when the tenant flag is on AND the
  // resolved strategy is sequential. Read directly from the query result;
  // never re-derived here.
  const autoStoryboardEvidencePreview =
    autoStoryboardPlanQuery.data?.evidencePreview ?? null;
  const autoStoryboardReferenceCapacity =
    autoStoryboardPlanQuery.data?.referenceCapacity ?? null;
  const sequentialStrategyEnabled =
    tenantFeatureFlags.marketplaceSequentialStoryboard === true ||
    isAutoReviewJobSetupRoute;
  const autoStoryboardDefaultFrameStrategy = sequentialStrategyEnabled
    ? "sequential_shot_storyboard"
    : "storyboard_3x3_split";
  const sequentialStrategySelected = isSequentialFrameStrategy(
    autoStoryboardOverrides.frameStrategy ??
      autoStoryboardDefaultFrameStrategy
  );
  const hybridAvailable = isAutoReviewJobSetupRoute && sequentialStrategySelected && !isProductlessAutoReview &&
    !["visual_entertainment", "documentary_visual_explainer"].includes(autoReviewContentMode);
  const hybridShotsEnabled = hybridAvailable && hybridShotPlanning;
  const autoStoryboardPlanLoading =
    autoStoryboardPlanQuery.isLoading && !autoStoryboardPlan;
  const autoStoryboardPlanHadError = Boolean(
    autoStoryboardPlanQuery.error || autoStoryboardPlanQuery.failureCount > 0
  );
  const autoStoryboardPlanErrored =
    autoStoryboardPlanHadError && !autoStoryboardPlan;
  const autoStoryboardPlanRetrying =
    autoStoryboardPlanErrored && autoStoryboardPlanQuery.isFetching;
  const showAutoStoryboardReviewSurface = shouldShowAutoStoryboardReviewSurface(
    autoStoryboardPlan,
    {
      loading: autoStoryboardPlanLoading,
      error: autoStoryboardPlanErrored,
    }
  );
  const effectiveAutoReviewLaunchMode = resolveMarketplaceAutoReviewLaunchMode({
    current: autoReviewLaunchMode,
    plan: autoStoryboardPlan,
    loading: autoStoryboardPlanLoading,
    error: autoStoryboardPlanErrored,
  });
  const autoStoryboardPlanMatchesCurrentOverrides =
    autoStoryboardPlanMatchesOverrides(
      autoStoryboardPlan,
      autoStoryboardOverridesWithCast
    );
  const autoStoryboardPlanRefreshingForOverrides = Boolean(
    autoStoryboardPlanQuery.isFetching &&
      autoStoryboardPlanQuery.isFetchedAfterMount &&
      autoStoryboardPlan &&
      !autoStoryboardPlanMatchesCurrentOverrides
  );
  const selectedStandardImageModelTransport =
    resolveAutoReviewImageModelTransport(autoReviewImageModel);
  const selectedStandardImageModelProviderKey =
    selectedStandardImageModelTransport.transport === "mcp"
      ? (selectedStandardImageModelTransport.providerKey ?? null)
      : null;
  const autoStoryboardSelectedImageModel = String(
    autoStoryboardOverrides.imageModel ??
      autoStoryboardPlan?.defaults?.imageModel ??
      "google-banana-2"
  );
  const autoStoryboardSelectedVideoModel = String(
    autoStoryboardOverrides.videoModel ??
      autoStoryboardPlan?.defaults?.videoModel ??
      "veo3/generate-veo-3-video-lite"
  );
  const selectedAutoStoryboardImageModelTransport =
    resolveAutoReviewImageModelTransport(autoStoryboardSelectedImageModel);
  const selectedAutoStoryboardVideoModelTransport =
    resolveAutoReviewVideoModelTransport(autoStoryboardSelectedVideoModel);
  const selectedAutoStoryboardImageModelProviderKey =
    selectedAutoStoryboardImageModelTransport.transport === "mcp"
      ? (selectedAutoStoryboardImageModelTransport.providerKey ?? null)
      : null;
  const selectedAutoStoryboardVideoModelProviderKey =
    selectedAutoStoryboardVideoModelTransport.transport === "mcp"
      ? (selectedAutoStoryboardVideoModelTransport.providerKey ?? null)
      : null;
  const selectedAutoStoryboardMcpProviderKey =
    selectedAutoStoryboardImageModelProviderKey ??
    selectedAutoStoryboardVideoModelProviderKey;
  const autoStoryboardVideoSegmentTransportMetadata = useMemo(
    () =>
      buildAutoReviewTransportMetadata(
        autoStoryboardSelectedImageModel,
        autoStoryboardSelectedVideoModel
      ),
    [
      autoStoryboardSelectedImageModel,
      autoStoryboardSelectedVideoModel,
      buildAutoReviewTransportMetadata,
    ]
  );
  const shouldLoadAutoReviewRuns =
    Boolean(productId) &&
    (isAutoReviewJobSetupRoute ||
      showAutoReviewRuns ||
      Boolean(pendingAutoReviewAction) ||
      optimisticAutoStoryboardStart ||
      effectiveAutoReviewLaunchMode === "auto_storyboard_review");
  const autoReviewRunsQueryInput = useMemo(
    () => ({ productId, limit: 50, summary: true }),
    [productId]
  );
  const shouldPollAutoReviewRunStart =
    Boolean(pendingAutoReviewAction) || optimisticAutoStoryboardStart;
  const autoReviewRuns = trpc.marketplaceCapture.listAutoReviewRuns.useQuery(
    autoReviewRunsQueryInput,
    {
      enabled: shouldLoadAutoReviewRuns,
      refetchInterval: query => {
        const runs = ((query.state.data as any[]) ?? []) as any[];
        if (runs.some(isAutoReviewRunBlockingStart)) {
          return AUTO_REVIEW_RUN_ACTIVE_POLL_MS;
        }
        return shouldPollAutoReviewRunStart
          ? AUTO_REVIEW_RUN_START_WAIT_POLL_MS
          : false;
      },
      refetchOnMount: "always",
      refetchOnReconnect: true,
      refetchOnWindowFocus: true,
      staleTime: shouldPollAutoReviewRunStart ? 0 : AUTO_REVIEW_RUN_STALE_MS,
    }
  );
  const mediaHistory = trpc.media.listTasks.useQuery(
    { mediaType: mediaTab, limit: 60 },
    {
      enabled: Boolean(productId) && panelTab === "history",
      refetchInterval: panelTab === "history" ? 30000 : false,
      refetchOnWindowFocus: true,
      staleTime: 30_000,
    }
  );
  const libraryItems = trpc.library.listDocuments.useQuery(
    {
      query: productFilterEnabled ? productId : undefined,
      scope: "all",
      sort: "created_desc",
      limit: MEDIA_PANEL_LIBRARY_PAGE_SIZE,
      offset: libraryPageIndex * MEDIA_PANEL_LIBRARY_PAGE_SIZE,
      filters: {
        itemType: mediaTab,
      },
    },
    {
      enabled: Boolean(productId) && panelTab === "library",
      refetchOnWindowFocus: false,
      staleTime: 60_000,
    }
  );
  useEffect(() => {
    requestedLibraryPageRef.current = 0;
    setLibraryPageIndex(0);
    setLibraryPanelItems([]);
    setDeletedLibraryItemIds(new Set());
  }, [mediaTab, productFilterEnabled, productId]);

  useEffect(() => {
    const results = (libraryItems.data?.results ?? []) as any[];
    requestedLibraryPageRef.current = libraryPageIndex;
    setLibraryPanelItems(previous => {
      if (libraryPageIndex === 0) return results;
      const byId = new Map<number, any>();
      for (const item of previous) byId.set(Number(item.id), item);
      for (const item of results) byId.set(Number(item.id), item);
      return Array.from(byId.values());
    });
  }, [libraryItems.data?.results, libraryPageIndex]);

  const uploadMutation = trpc.ai.upload.useMutation();
  const deleteLibraryItemMutation = trpc.library.deleteItem.useMutation();
  const addProductImageMutation =
    trpc.marketplaceCapture.addProductImageFromUrl.useMutation({
      onSuccess: async result => {
        const image = asRecord((result as Record<string, unknown>).image);
        const imageUrl = compactText(image.url);
        const imageId = compactText(image.id) || imageUrl;
        if (imageUrl) {
          setOptimisticProductImage(image);
        }
        if (imageId) {
          setSelectedProductImageId(imageId);
        }
        await Promise.all([
          utils.marketplaceCapture.getProduct.invalidate({ productId }),
          utils.marketplaceCapture.listProductImages.invalidate(),
        ]);
        if (!suppressAddImageToastRef.current) {
          toast.success(
            result.created
              ? "Added image to product"
              : "This image is already attached"
          );
        }
      },
      onError: error => toast.error(error.message),
      onSettled: () => setPendingAutoReviewAction(null),
    });
  const removeProductImageMutation =
    trpc.marketplaceCapture.removeProductImage.useMutation({
      onSuccess: async () => {
        await Promise.all([
          utils.marketplaceCapture.getProduct.invalidate({ productId }),
          utils.marketplaceCapture.listProductImages.invalidate(),
        ]);
        toast.success("Removed image from product");
      },
      onError: error => toast.error(error.message),
    });
  const setProductHeroImageMutation =
    trpc.marketplaceCapture.setProductHeroImage.useMutation({
      onSuccess: async () => {
        await Promise.all([
          utils.marketplaceCapture.getProduct.invalidate({ productId }),
          utils.marketplaceCapture.listProductImages.invalidate(),
        ]);
        toast.success("ตั้งรูป Hero / Default image แล้ว");
      },
      onError: error => toast.error(error.message),
    });
  const setProductImageAutoReviewAngleMutation =
    trpc.marketplaceCapture.setProductImageAutoReviewAngle.useMutation({
      onSuccess: async () => {
        await Promise.all([
          utils.marketplaceCapture.getProduct.invalidate({ productId }),
          utils.marketplaceCapture.listProductImages.invalidate(),
        ]);
      },
      onError: error => toast.error(error.message),
    });
  const updateProductDetailsMutation =
    trpc.marketplaceCapture.updateProductDetails.useMutation({
      onSuccess: async () => {
        await Promise.all([
          utils.marketplaceCapture.getProduct.invalidate({ productId }),
          utils.marketplaceCapture.listProducts.invalidate(),
        ]);
        setIsEditingProduct(false);
        toast.success("บันทึกข้อมูลสินค้าแล้ว");
      },
      onError: error => toast.error(error.message),
    });
  const updateProductAffiliateLinksMutation =
    trpc.marketplaceCapture.updateProductAffiliateLinks.useMutation({
      onSuccess: async () => {
        await Promise.all([
          utils.marketplaceCapture.getProduct.invalidate({ productId }),
          utils.marketplaceCapture.listProducts.invalidate(),
        ]);
        toast.success("Affiliate links saved");
      },
      onError: error => toast.error(error.message),
    });
  const enhanceProductDescriptionMutation =
    trpc.marketplaceCapture.enhanceProductDescription.useMutation({
      onSuccess: async result => {
        setProductEditForm(current => ({
          ...current,
          descriptionText: result.descriptionText ?? current.descriptionText,
        }));
        await Promise.all([
          utils.marketplaceCapture.getProduct.invalidate({ productId }),
          utils.marketplaceCapture.listProducts.invalidate(),
        ]);
        toast.success("เติมรายละเอียด Description แล้ว");
      },
      onError: error => toast.error(error.message),
    });
  const analyzeProductInsightsMutation =
    trpc.marketplaceCapture.analyzeProductInsights.useMutation({
      onSuccess: async result => {
        await Promise.all([
          utils.marketplaceCapture.listInsightsByProduct.invalidate({
            productId,
          }),
          utils.marketplaceCapture.getProduct.invalidate({ productId }),
        ]);
        toast.success(
          `วิเคราะห์ AI Insights แล้ว (${result.count ?? 0} records)`
        );
      },
      onError: error => toast.error(error.message),
    });
  const linkPreparedAutoReviewRunMutation =
    trpc.socialGrowth.linkPreparedAutoReviewRun.useMutation({
      onSuccess: async () => {
        if (socialGrowthContext) {
          await utils.socialGrowth.dailyPlan.invalidate({ pageId: socialGrowthContext.pageId });
        }
      },
      onError: error => toast.error(error.message),
    });
  const startAutoReviewMutation =
    trpc.marketplaceCapture.startAutoReview.useMutation({
      onSuccess: async (result: any) => {
        const linkedRunId = compactText(result?.run?.id ?? result?.id);
        if (socialGrowthContext && linkedRunId) {
          await linkPreparedAutoReviewRunMutation.mutateAsync({
            dailyActionId: socialGrowthContext.dailyActionId,
            requestId: window.crypto.randomUUID(),
            autoReviewRunId: linkedRunId,
          }).catch(() => undefined);
        }
        const startedRunKeys = autoReviewRunIdentityKeys(result);
        if (startedRunKeys.length > 0) {
          setSuppressedAutoReviewRunIds(previous => {
            const next = new Set(previous);
            for (const key of startedRunKeys) next.delete(key);
            return next;
          });
        }
        await Promise.all([
          utils.marketplaceCapture.listAutoReviewRuns.invalidate(),
          utils.marketplaceCapture.getProduct.invalidate({ productId }),
        ]);
        setShowAutoReviewRuns(true);
        setShowAutoReviewHistory(false);
        setCollapsedAutoReviewRunIds(new Set());
        setCollapsedAutoReviewPanelIds(new Set());
        const startedRun = result?.run ?? result;
        if (
          compactText(startedRun?.id) &&
          (compactText(
            asRecord(startedRun?.metadataJson).planningArchitecture
          ) === "staged_two_skill_v2" ||
            (tenantFeatureFlags.marketplaceStagedSequentialStoryboardV2 ===
              true &&
              isSequentialFrameStrategy(
                startedRun?.frameStrategy ?? autoReviewFrameStrategy
              )) ||
            isAutoReviewJobSetupRoute)
        ) {
          window.location.assign(
            `/marketplace/auto-review/${encodeURIComponent(compactText(startedRun?.id))}`
          );
          return;
        }
        toast.success(
          result?.productionRunId
            ? "เริ่มสร้างรีวิวสินค้าอัตโนมัติแล้ว"
            : "เริ่มงานแล้ว"
        );
      },
      onError: error => toast.error(error.message),
      onSettled: () => setPendingAutoReviewAction(null),
    });
  const startAutoStoryboardReviewMutation =
    trpc.marketplaceCapture.startAutoStoryboardReview.useMutation({
      onSuccess: async (result, variables) => {
        const linkedRunId = compactText(result.run?.id);
        if (socialGrowthContext && linkedRunId) {
          await linkPreparedAutoReviewRunMutation.mutateAsync({
            dailyActionId: socialGrowthContext.dailyActionId,
            requestId: window.crypto.randomUUID(),
            autoReviewRunId: linkedRunId,
          }).catch(() => undefined);
        }
        if (variables.idempotencyKey) {
          autoStoryboardStalePlanRetryKeysRef.current.delete(
            variables.idempotencyKey
          );
        }
        const startedRunKeys = autoReviewRunIdentityKeys(result.run);
        if (startedRunKeys.length > 0) {
          setSuppressedAutoReviewRunIds(previous => {
            const next = new Set(previous);
            for (const key of startedRunKeys) next.delete(key);
            return next;
          });
        }
        await Promise.all([
          utils.marketplaceCapture.listAutoReviewRuns.invalidate(),
          utils.marketplaceCapture.getProduct.invalidate({ productId }),
          utils.marketplaceCapture.getAutoStoryboardReviewPlan.invalidate({
            productId,
          }),
        ]);
        setShowAutoReviewRuns(true);
        setShowAutoReviewHistory(false);
        setOptimisticAutoStoryboardStart(false);
        const startedRunId = compactText(result.run?.id);
        if (startedRunId && isAutoReviewJobSetupRoute) {
          if (variables.useSelectedVisualEntertainmentIdea === true) {
            toast.success(
              isThaiLocale
                ? "ยืนยันไอเดียแล้ว กำลังทำ Storyboard และ Prompt วิดีโออัตโนมัติ"
                : "Selected idea confirmed. Automatically preparing the storyboard and video prompts."
            );
            window.location.assign(
              `/marketplace/auto-review/${encodeURIComponent(startedRunId)}`
            );
            return;
          }
          setConceptSelectionRunId(startedRunId);
          toast.success(
            "ได้ Job สำหรับร่างไอเดียแล้ว เลือกและยืนยันแนวคิดด้านล่างก่อนเปิด Storyboard"
          );
          return;
        }
        if (
          startedRunId &&
          (compactText(
            asRecord(result.run?.metadataJson).planningArchitecture
          ) === "staged_two_skill_v2" ||
            (tenantFeatureFlags.marketplaceStagedSequentialStoryboardV2 ===
              true &&
              isSequentialFrameStrategy(
                result.run?.frameStrategy ??
                  autoStoryboardPlan?.defaults.frameStrategy
              )))
        ) {
          window.location.assign(
            `/marketplace/auto-review/${encodeURIComponent(startedRunId)}`
          );
          return;
        }
        toast.success("เริ่ม Auto Storyboard Review แล้ว");
      },
      onError: (error, variables) => {
        const idempotencyKey = variables.idempotencyKey ?? "";
        const isStalePlanError =
          error.data?.code === "PRECONDITION_FAILED" &&
          error.message.includes("Auto Storyboard Review plan is stale");
        if (
          isStalePlanError &&
          idempotencyKey &&
          !autoStoryboardStalePlanRetryKeysRef.current.has(idempotencyKey)
        ) {
          autoStoryboardStalePlanRetryKeysRef.current.add(idempotencyKey);
          toast.info(
            "แผนมีการเปลี่ยนแปลง กำลังโหลดแผนใหม่และเริ่มด้วยค่าที่เลือกไว้"
          );
          void (async () => {
            try {
              const refreshed =
                await utils.marketplaceCapture.getAutoStoryboardReviewPlan.fetch(
                  {
                    productId: variables.productId,
                    overrides: variables.overrides,
                    ...(variables.workflowMode
                      ? { workflowMode: variables.workflowMode }
                      : {}),
                  }
                );
              await utils.marketplaceCapture.getAutoStoryboardReviewPlan.invalidate(
                { productId: variables.productId }
              );
              if (!refreshed.plan.canStart && !refreshed.plan.activeRunId) {
                const blocker = refreshed.plan.blockers.find(
                  item => item.severity === "blocking"
                );
                setOptimisticAutoStoryboardStart(false);
                toast.error(
                  blocker?.safeMessage ||
                    refreshed.plan.primaryAction.label ||
                    "แผนเปลี่ยนและต้องตรวจสอบก่อนเริ่มงาน"
                );
                autoStoryboardStalePlanRetryKeysRef.current.delete(
                  idempotencyKey
                );
                return;
              }
              startAutoStoryboardReviewMutation.mutate({
                ...variables,
                expectedPlanHash: refreshed.plan.planHash,
              });
            } catch (refreshError) {
              autoStoryboardStalePlanRetryKeysRef.current.delete(
                idempotencyKey
              );
              setOptimisticAutoStoryboardStart(false);
              toast.error(
                refreshError instanceof Error
                  ? refreshError.message
                  : "โหลดแผน Auto Storyboard Review ล่าสุดไม่สำเร็จ"
              );
            }
          })();
          return;
        }
        if (idempotencyKey) {
          autoStoryboardStalePlanRetryKeysRef.current.delete(idempotencyKey);
        }
        if (isLostUpstreamApiErrorMessage(error.message)) {
          const recoveryAttempt = autoStoryboardStartAttemptRef.current;
          toast.warning(
            "การเชื่อมต่อหมดเวลาก่อนรับคำตอบ กำลังตรวจสอบงานที่อาจเริ่มทำไปแล้ว"
          );
          window.setTimeout(() => {
            if (autoStoryboardStartAttemptRef.current === recoveryAttempt) {
              setOptimisticAutoStoryboardStart(false);
            }
          }, AUTO_REVIEW_RUN_START_RECOVERY_WINDOW_MS);
          return;
        }
        setOptimisticAutoStoryboardStart(false);
        toast.error(error.message);
      },
    });
  const selectAutoReviewImageAttemptMutation =
    trpc.marketplaceCapture.selectAutoReviewImageAttemptForStoryboardReview.useMutation(
      {
        onSuccess: async (result: any) => {
          await Promise.all([
            utils.marketplaceCapture.listAutoReviewRuns.invalidate(),
            utils.marketplaceCapture.getProduct.invalidate({ productId }),
          ]);
          setShowAutoReviewRuns(true);
          setShowAutoReviewHistory(false);
          const storyboardUrl = compactText(result?.links?.storyboardReview);
          toast.success(
            storyboardUrl
              ? "ใช้ภาพชุดที่เลือกสร้าง Storyboard Review แล้ว"
              : "เลือกภาพชุดนี้สำหรับ Storyboard Review แล้ว"
          );
        },
        onError: error => toast.error(error.message),
      }
    );
  const advanceAutoReviewMutation =
    trpc.marketplaceCapture.advanceAutoReviewRun.useMutation({
      onSuccess: async () => {
        await autoReviewRuns.refetch();
        toast.success("อัปเดตสถานะงานแล้ว");
      },
      onError: error => toast.error(error.message),
    });
  const cancelAutoReviewMutation =
    trpc.marketplaceCapture.cancelAutoReviewRun.useMutation({
      onSuccess: async () => {
        await autoReviewRuns.refetch();
        toast.success("ยกเลิกงานแล้ว");
      },
      onError: error => toast.error(error.message),
    });
  const resolveAutoReviewRunawayReviewMutation =
    trpc.marketplaceCapture.resolveAutoReviewRunawayReview.useMutation({
      onSuccess: async (result, variables) => {
        await autoReviewRuns.refetch();
        const resolvedRun = result?.run ?? result;
        if (resolvedRun?.id !== variables.runId) {
          toast.error("ตรวจสอบ run ที่อัปเดตไม่ตรงกับงานปัจจุบัน กรุณารีเฟรชสถานะ");
          return;
        }
        toast.success(
          variables.decision === "stop"
            ? "ยกเลิก run ปัจจุบันแล้ว"
            : "สั่งทำต่อ run ปัจจุบันแล้ว"
        );
      },
      onError: error => toast.error(error.message),
    });
  // Marketplace mandatory text-plan review gate (2026-07-23,
  // planning/marketplace-storyboard-text-gate) — "ยืนยัน สร้างภาพ" / "ให้ AI
  // ร่างใหม่". Both mutations return the SAME full (`includeHeavyMetadata`)
  // run shape as `getAutoReviewRun`, so a successful redraft can seed that
  // query's cache directly (instant fresh plan text, no extra round trip)
  // while `autoReviewRuns.refetch()` keeps the polled summary list (which is
  // what the gate/close detection reads) in sync — mirrors
  // `cancelAutoReviewMutation`/`advanceAutoReviewMutation` above (toast on
  // error is this page's existing convention for these single-run lifecycle
  // actions); an inline error string is also kept for the panel itself since
  // this is a credit-gating action worth more than an auto-dismissing toast.
  const [
    autoReviewPlanReviewApproveError,
    setAutoReviewPlanReviewApproveError,
  ] = useState<string | null>(null);
  const [
    autoReviewPlanReviewRedraftError,
    setAutoReviewPlanReviewRedraftError,
  ] = useState<string | null>(null);
  const [autoReviewCreativeQcError, setAutoReviewCreativeQcError] =
    useState<string | null>(null);
  const approveAutoReviewPlanReviewMutation =
    trpc.marketplaceCapture.approveAutoReviewPlanReview.useMutation({
      onSuccess: async () => {
        setAutoReviewPlanReviewApproveError(null);
        await autoReviewRuns.refetch();
      },
      onError: error => {
        setAutoReviewPlanReviewApproveError(error.message);
        toast.error(error.message);
      },
    });
  const startAutoReviewCreativeQcMutation =
    trpc.marketplaceCapture.startAutoReviewDraftQualityQc.useMutation({
      onSuccess: async result => {
        setAutoReviewCreativeQcError(null);
        const freshRunId = compactText(
          (result as Record<string, unknown> | undefined)?.id
        );
        if (freshRunId) {
          utils.marketplaceCapture.getAutoReviewRun.setData(
            { runId: freshRunId },
            result
          );
        }
        await autoReviewRuns.refetch();
      },
      onError: error => {
        setAutoReviewCreativeQcError(error.message);
        toast.error(error.message);
      },
    });
  const repairAutoReviewCreativeQcMutation =
    trpc.marketplaceCapture.startAutoReviewDraftQualityQcRepair.useMutation({
      onSuccess: async result => {
        setAutoReviewCreativeQcError(null);
        const freshRunId = compactText(
          (result as Record<string, unknown> | undefined)?.id
        );
        if (freshRunId) {
          utils.marketplaceCapture.getAutoReviewRun.setData(
            { runId: freshRunId },
            result
          );
        }
        await autoReviewRuns.refetch();
        toast.success("เริ่มซ่อม Draft และจะตรวจ QC ฉบับใหม่ให้อัตโนมัติ");
      },
      onError: error => {
        setAutoReviewCreativeQcError(error.message);
        toast.error(error.message);
      },
    });
  const selectAutoReviewCreativeQcRepairMutation =
    trpc.marketplaceCapture.selectAutoReviewDraftQualityQcRepair.useMutation({
      onSuccess: async result => {
        setAutoReviewCreativeQcError(null);
        const freshRunId = compactText(
          (result as Record<string, unknown> | undefined)?.id
        );
        if (freshRunId) {
          utils.marketplaceCapture.getAutoReviewRun.setData(
            { runId: freshRunId },
            result
          );
        }
        await autoReviewRuns.refetch();
        toast.success("เลือก Draft ที่ซ่อมผ่านแล้ว");
      },
      onError: error => {
        setAutoReviewCreativeQcError(error.message);
        toast.error(error.message);
      },
    });
  const requestAutoReviewPlanRedraftMutation =
    trpc.marketplaceCapture.requestAutoReviewPlanRedraft.useMutation({
      onSuccess: async result => {
        setAutoReviewPlanReviewRedraftError(null);
        const freshRunId = compactText(
          (result as Record<string, unknown> | undefined)?.id
        );
        if (freshRunId) {
          utils.marketplaceCapture.getAutoReviewRun.setData(
            { runId: freshRunId },
            result
          );
        }
        await autoReviewRuns.refetch();
        toast.success("ร่างสตอรีบอร์ดข้อความใหม่แล้ว");
      },
      onError: error => {
        setAutoReviewPlanReviewRedraftError(error.message);
        toast.error(error.message);
      },
    });
  // Marketplace mandatory text-plan review gate follow-up (2026-07-23 user
  // feedback on the live gate) — inline per-shot dialogue edit. Nullable-
  // single-id pending state + shotId-keyed inline error mirror
  // `sequentialSavingShotId`/`sequentialShotError` in StoryboardReviewPage.tsx
  // (same convention for `SequentialShotEditorCard`'s save flow).
  const [dialogueSavingShotId, setDialogueSavingShotId] = useState<
    number | null
  >(null);
  const [dialogueSaveError, setDialogueSaveError] = useState<{
    shotId: number;
    message: string;
  } | null>(null);
  const updateAutoReviewPlanShotDialogueMutation =
    trpc.marketplaceCapture.updateAutoReviewPlanShotDialogue.useMutation({
      onSuccess: async result => {
        setDialogueSaveError(null);
        const freshRunId = compactText(
          (result as Record<string, unknown> | undefined)?.id
        );
        if (freshRunId) {
          utils.marketplaceCapture.getAutoReviewRun.setData(
            { runId: freshRunId },
            result
          );
        }
        await autoReviewRuns.refetch();
      },
      onError: (error, variables) => {
        setDialogueSaveError({
          shotId: variables.shotId,
          message: error.message,
        });
        toast.error(error.message);
      },
      onSettled: () => setDialogueSavingShotId(null),
    });
  const item = (isProductlessAutoReview
    ? {
        id: productId,
        productName:
          autoReviewContentMode === "documentary_visual_explainer"
            ? `${documentaryVisualExplainerCopy.title} · ${isThaiLocale ? "ไม่มีสินค้า" : "No product"}`
            : "Visual Entertainment · ไม่มีสินค้า",
        descriptionText: "เนื้อหานี้ไม่ได้เชื่อมกับสินค้าใน Marketplace",
      }
    : productItem ?? {}) as Record<string, unknown>;
  const itemAffiliateUrls = Array.isArray(item.affiliateUrls)
    ? item.affiliateUrls.map(compactText).filter(Boolean)
    : compactText(item.affiliateUrl)
      ? [compactText(item.affiliateUrl)]
      : [];
  const currentAffiliateLinksText = itemAffiliateUrls.join("\n");
  const affiliateLinksDraftEntries = affiliateLinksDraft
    .split(/\r?\n/)
    .map(affiliateUrl => affiliateUrl.trim())
    .filter(Boolean);
  const hasAffiliateLinksDraftChanges =
    affiliateLinksDraftEntries.join("\n") !== currentAffiliateLinksText;
  useEffect(() => {
    setAffiliateLinksDraft(currentAffiliateLinksText);
  }, [currentAffiliateLinksText, productId]);
  const itemDescription = asRecord(item.descriptionJson);
  const itemSpecs = asRecord(item.specsJson);
  const itemPlatformRaw = asRecord(item.platformRawJson);
  const commissionCheckUrl =
    safeHttpUrl(
      itemPlatformRaw.commissionCheckUrl ||
        itemPlatformRaw.latestCommissionCheckUrl ||
        itemPlatformRaw.offerUrl ||
        itemPlatformRaw.offerSpecificUrl
    ) ||
    (compactText(item.platform) === "shopee" &&
    compactText(item.externalProductId)
      ? `https://affiliate.shopee.co.th/offer/product_offer/${compactText(item.externalProductId)}`
      : "");
  const productPageUrl = marketplaceProductPageUrl(item, itemPlatformRaw);
  const sourceUrl = safeHttpUrl(item.sourceUrl);
  const capturedCategoryText = firstCompactText(
    itemDescription.categoryText,
    itemSpecs.categoryText,
    itemPlatformRaw.categoryText,
    itemPlatformRaw.category
  );
  const mainProductCategory = firstCompactText(
    item.productCategory,
    itemDescription.productCategory,
    itemSpecs.productCategory,
    itemPlatformRaw.productCategory,
    itemPlatformRaw.latestProductCategory
  );
  const categoryPath = firstCategoryPathParts(
    itemDescription.categoryPath,
    itemDescription.categoryPathText,
    itemSpecs.categoryPath,
    itemSpecs.categoryPathText,
    itemPlatformRaw.categoryPath,
    itemPlatformRaw.categoryPathText,
    itemPlatformRaw.marketplaceCategoryPath,
    itemPlatformRaw.breadcrumbs
  );
  const marketplaceIntelligenceKeyword = firstCompactText(
    item.productName,
    itemPlatformRaw.productName,
    capturedCategoryText,
    item.shopName,
    item.externalProductId,
    productId
  );
  const marketplaceIntelligenceHref = `/marketplace-capture/intelligence?keyword=${encodeURIComponent(marketplaceIntelligenceKeyword || productId)}&sourceProductId=${encodeURIComponent(productId)}&auto=1`;
  const marketplaceIntelligenceEvidence = [
    {
      label: "Price",
      value: `${compactText(item.priceCurrent) || "-"} ${compactText(item.currency) || "THB"}`,
    },
    {
      label: "Sold",
      value: formatCount(
        item.soldCountNormalized as any,
        item.soldCountText as any
      ),
    },
    {
      label: "Rating",
      value: compactText(item.ratingScore) || "-",
    },
    {
      label: "Reviews",
      value: formatCount(
        item.reviewCountText as any,
        itemPlatformRaw.reviewCountNormalized as any
      ),
    },
  ];
  const marketplaceSnapshots = marketplaceSnapshotsQuery.data?.snapshots ?? [];
  const marketplaceMetricEnrichments =
    marketplaceMetricEnrichmentsQuery.data ?? [];
  const productExternalProductId = compactText(item.externalProductId);
  const productExternalShopId = compactText(item.externalShopId);
  const matchingMarketplaceSnapshotItem = useMemo(() => {
    if (!productExternalProductId) return null;
    for (const snapshot of marketplaceSnapshots) {
      const match = (snapshot.items ?? []).find((snapshotItem: any) => {
        const itemIdMatches =
          String(snapshotItem.itemId ?? "") === productExternalProductId;
        const shopIdMatches = productExternalShopId
          ? String(snapshotItem.shopId ?? "") === productExternalShopId
          : true;
        return itemIdMatches && shopIdMatches;
      });
      if (match) return { snapshot, item: match };
    }
    return null;
  }, [marketplaceSnapshots, productExternalProductId, productExternalShopId]);
  const productFormFromCurrent = useCallback(
    (): ProductEditForm => ({
      productName: compactText(item.productName),
      descriptionText: compactText(item.descriptionText),
      priceCurrent: compactDisplayValue(item.priceCurrent),
      commissionRatePercent: compactDisplayValue(item.commissionRatePercent),
      productPageUrl,
      soldCountText: compactText(item.soldCountText),
      capturedCategoryText,
      shopName: compactText(item.shopName),
      productCategory: PRODUCT_REFERENCE_CATEGORY_LABELS[mainProductCategory]
        ? (mainProductCategory as ProductReferenceCategory)
        : "auto",
      ratingScore: compactDisplayValue(item.ratingScore),
      reviewCountText: compactText(item.reviewCountText),
      affiliateUrl: itemAffiliateUrls.join("\n"),
    }),
    [
      capturedCategoryText,
      item.affiliateUrl,
      item.affiliateUrls,
      item.commissionRatePercent,
      item.descriptionText,
      item.priceCurrent,
      item.productName,
      item.ratingScore,
      item.reviewCountText,
      item.shopName,
      item.soldCountText,
      mainProductCategory,
      productPageUrl,
    ]
  );
  useEffect(() => {
    if (!isEditingProduct) setProductEditForm(productFormFromCurrent());
  }, [isEditingProduct, productFormFromCurrent]);
  function updateProductEditField<Key extends keyof ProductEditForm>(
    key: Key,
    value: ProductEditForm[Key]
  ) {
    setProductEditForm(current => ({ ...current, [key]: value }));
  }
  function saveProductEdits() {
    const affiliateUrls = productEditForm.affiliateUrl
      .split(/\r?\n/)
      .map(affiliateUrl => affiliateUrl.trim())
      .filter(Boolean);
    if (affiliateUrls.length > 10) {
      toast.error("You can add up to 10 affiliate links per product");
      return;
    }
    updateProductDetailsMutation.mutate({
      productId,
      data: { ...productEditForm, affiliateUrls },
    });
  }
  function saveAffiliateLinks() {
    if (affiliateLinksDraftEntries.length > 10) {
      toast.error("You can add up to 10 affiliate links per product");
      return;
    }
    updateProductAffiliateLinksMutation.mutate({
      productId,
      affiliateUrls: affiliateLinksDraftEntries,
    });
  }
  const baseImages = (productData?.images ?? []) as any[];
  const images = useMemo(() => {
    if (!optimisticProductImage) return baseImages;
    const optimisticUrl = compactText(optimisticProductImage.url);
    const optimisticId = compactText(optimisticProductImage.id);
    const alreadyLoaded = baseImages.some(image => {
      const imageRecord = asRecord(image);
      return (
        (optimisticId && compactText(imageRecord.id) === optimisticId) ||
        (optimisticUrl && compactText(imageRecord.url) === optimisticUrl)
      );
    });
    return alreadyLoaded ? baseImages : [...baseImages, optimisticProductImage];
  }, [baseImages, optimisticProductImage]);
  const coverImageAssetId = compactText(item.coverImageAssetId);
  const storedHeroProductImageId = compactText(itemPlatformRaw.heroProductImageId);
  const heroProductImageId =
    optimisticHeroProductImageId ?? storedHeroProductImageId;
  const heroProductImageUrl = optimisticHeroProductImageId
    ? ""
    : compactText(itemPlatformRaw.heroProductImageUrl);
  const heroProductImage = useMemo(() => {
    const hasExplicitHero = Boolean(heroProductImageId || heroProductImageUrl);
    const matched = images.find((image: any) =>
      hasExplicitHero
        ? (heroProductImageId &&
            compactText(image?.id) === heroProductImageId) ||
          (heroProductImageUrl &&
            compactText(image?.url) === heroProductImageUrl)
        : coverImageAssetId &&
          compactText(image?.captureAssetId) === coverImageAssetId
    );
    if (matched || hasExplicitHero) return matched ?? null;
    return (
      images.find(
        (image: any) => asRecord(image?.metadataJson).role === "hero"
      ) ??
      null
    );
  }, [coverImageAssetId, heroProductImageId, heroProductImageUrl, images]);
  const history = (productData?.history ?? []) as any[];
  const historyTimeline = useMemo(() => {
    const ordered = [...history].sort(
      (left, right) =>
        new Date(right.capturedAt).getTime() -
        new Date(left.capturedAt).getTime()
    );
    return ordered.map((snapshot, index) => {
      const previous = ordered[index + 1] ?? null;
      return {
        snapshot,
        previous,
        soldDelta: snapshotDelta(
          snapshot.soldCountNormalized,
          previous?.soldCountNormalized
        ),
        reviewDelta: snapshotDelta(
          snapshot.reviewCountNormalized,
          previous?.reviewCountNormalized
        ),
      };
    });
  }, [history]);
  const historyGrowth = useMemo(() => {
    if (historyTimeline.length < 2) return null;
    const latest = historyTimeline[0].snapshot;
    const first = historyTimeline[historyTimeline.length - 1].snapshot;
    const spanMs =
      new Date(latest.capturedAt).getTime() -
      new Date(first.capturedAt).getTime();
    const days = Number.isFinite(spanMs)
      ? Math.max(0, Math.round(spanMs / 86_400_000))
      : 0;
    const soldDelta = snapshotDelta(
      latest.soldCountNormalized,
      first.soldCountNormalized
    );
    const reviewDelta = snapshotDelta(
      latest.reviewCountNormalized,
      first.reviewCountNormalized
    );
    return {
      snapshotCount: historyTimeline.length,
      firstCapturedAt: first.capturedAt,
      latestCapturedAt: latest.capturedAt,
      days,
      soldDelta,
      reviewDelta,
      ratingDelta: snapshotDelta(latest.ratingScore, first.ratingScore),
      priceDelta: snapshotDelta(latest.priceCurrent, first.priceCurrent),
      soldPerDay: days > 0 && soldDelta != null ? soldDelta / days : null,
      reviewPerDay: days > 0 && reviewDelta != null ? reviewDelta / days : null,
    };
  }, [historyTimeline]);
  const health = productData?.health;
  const insights = [...((productInsights.data as any[] | undefined) ?? [])];
  const combinedOpportunityInsights = insights.filter(
    insight => insight.insightType === "combined_opportunity"
  );
  const otherInsights = insights.filter(
    insight => insight.insightType !== "combined_opportunity"
  );
  const autoReviewRunItems = (autoReviewRuns.data ?? []) as any[];
  // Resolve the safety prompt against the same current run used by the page's
  // active-work controls; older runs can retain stale confirmation metadata.
  const activeAutoReviewRun = autoReviewRunItems.find(run =>
    isAutoReviewRunBlockingStart(run)
  );
  const activeRunAdmissionReview = asRecord(
    asRecord(activeAutoReviewRun?.metadataJson).workerJobAdmissionReview
  );
  const runawayReviewRun =
    activeRunAdmissionReview.status === "awaiting_confirmation" &&
    (!activeRunAdmissionReview.runId ||
      activeRunAdmissionReview.runId === activeAutoReviewRun?.id)
      ? activeAutoReviewRun
      : undefined;
  const runawayReviewDialog = (
    <AlertDialog open={Boolean(runawayReviewRun)} onOpenChange={() => undefined}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-600" aria-hidden="true" />
            พบการสร้างงานซ้ำใน run นี้
          </AlertDialogTitle>
          <AlertDialogDescription>
            ระบบพักการสร้างงานถัดไปแล้ว พบงานต้นทางเดียวกัน{" "}
            {asRecord(
              asRecord(runawayReviewRun?.metadataJson).workerJobAdmissionReview
            ).recentJobCount ?? 3}{" "}
            ครั้งใน 5 นาที ต้องการทำงานต่ออีก 1 งาน หรือหยุด run นี้ทันที?
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={resolveAutoReviewRunawayReviewMutation.isPending}
            className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
            onClick={event => {
              event.preventDefault();
              if (runawayReviewRun?.id) {
                resolveAutoReviewRunawayReviewMutation.mutate({
                  runId: runawayReviewRun.id,
                  decision: "stop",
                });
              }
            }}
          >
            {resolveAutoReviewRunawayReviewMutation.isPending
              ? "กำลังหยุดงาน…"
              : "หยุดและยกเลิก run"}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={resolveAutoReviewRunawayReviewMutation.isPending}
            onClick={event => {
              event.preventDefault();
              if (runawayReviewRun?.id) {
                resolveAutoReviewRunawayReviewMutation.mutate({
                  runId: runawayReviewRun.id,
                  decision: "continue_once",
                });
              }
            }}
          >
            {resolveAutoReviewRunawayReviewMutation.isPending
              ? "กำลังทำต่อ…"
              : "ทำต่ออีก 1 งาน"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  const stagedAutoReviewRunItems = autoReviewRunItems.filter(
    run =>
      compactText(asRecord(run?.metadataJson).planningArchitecture) ===
      "staged_two_skill_v2"
  );
  const activeStagedAutoReviewRun = stagedAutoReviewRunItems.find(run =>
    isAutoReviewRunBlockingStart(run)
  );
  const conceptSelectionRun = autoReviewRunItems.find(
    run => compactText(run?.id) === conceptSelectionRunId
  );
  const conceptSelectionRunFailed =
    compactText(conceptSelectionRun?.status).toLowerCase() === "failed";
  const ideaGenerationLocked =
    Boolean(conceptSelectionRunId) && !conceptSelectionRunFailed;
  const isStartingAutoReviewRun =
    Boolean(pendingAutoReviewAction) ||
    startAutoReviewMutation.isPending ||
    startAutoStoryboardReviewMutation.isPending ||
    optimisticAutoStoryboardStart;
  const hideOldTerminalAutoReviewRuns =
    isStartingAutoReviewRun && !showAutoReviewHistory;
  const latestAutoReviewRunId = compactText(autoReviewRunItems[0]?.id);
  const latestJobWorkbenchRunId = compactText(stagedAutoReviewRunItems[0]?.id);
  const defaultAutoReviewRunItems = autoReviewRunItems.filter(
    (run, index) =>
      !isAutoReviewRunSuppressed(run, suppressedAutoReviewRunIds) &&
      (!hideOldTerminalAutoReviewRuns || isAutoReviewRunBlockingStart(run)) &&
      (index === 0 || isAutoReviewRunBlockingStart(run))
  );
  const visibleAutoReviewRunItems = showAutoReviewHistory
    ? autoReviewRunItems
    : defaultAutoReviewRunItems;
  const latestVisibleAutoReviewRun = visibleAutoReviewRunItems[0];
  const isHidingPreviousAutoReviewFailures =
    (suppressedAutoReviewRunIds.size > 0 || hideOldTerminalAutoReviewRuns) &&
    !showAutoReviewHistory &&
    visibleAutoReviewRunItems.length === 0;
  const statusAutoReviewRun = activeAutoReviewRun ?? latestVisibleAutoReviewRun;
  const stagedAutoReviewRunId =
    compactText(
      asRecord(statusAutoReviewRun?.metadataJson).planningArchitecture
    ) === "staged_two_skill_v2"
      ? compactText(statusAutoReviewRun?.id)
      : "";
  // Marketplace mandatory text-plan review gate — the run currently held for
  // text-plan review, gated on (1) the SUMMARY metadata's own `planReview`
  // flag (present even in the trimmed `listAutoReviewRuns` payload — see
  // `serializeRun`'s `includeHeavyMetadata: false` branch), (2) the run
  // itself still being non-terminal, and (3) `currentStage` actually being
  // the held `image_generation` stage — defense in depth against a stale
  // `planReview.status: "awaiting"` surviving on an otherwise-terminal run
  // (`cancelMarketplaceAutoReviewRun` never clears `planReview`). The
  // server's own `assertMarketplaceAutoReviewAwaitingPlanReview` remains the
  // real fail-closed guard either way — this only controls what the client
  // shows.
  const statusAutoReviewRunPlanReview = asRecord(
    asRecord(statusAutoReviewRun?.metadataJson).planReview
  );
  const isStatusAutoReviewRunAwaitingPlanReview =
    Boolean(statusAutoReviewRun) &&
    isAutoReviewRunBlockingStart(statusAutoReviewRun) &&
    compactText(statusAutoReviewRun?.currentStage) === "image_generation" &&
    statusAutoReviewRunPlanReview.required === true &&
    statusAutoReviewRunPlanReview.status === "awaiting";
  // Heavy metadata (`concept.storyboardGuide`/`voiceoverScript`/
  // `productDetail`, `sequentialStoryboard.shots`) is NOT in the polled
  // `listAutoReviewRuns` summary payload (`summary: true` →
  // `includeHeavyMetadata: false`) — only fetched here, for the ONE run
  // currently held, while it is held.
  const planReviewRunId = isStatusAutoReviewRunAwaitingPlanReview
    ? compactText(statusAutoReviewRun?.id)
    : "";
  const planReviewRunQuery = trpc.marketplaceCapture.getAutoReviewRun.useQuery(
    { runId: planReviewRunId },
    {
      enabled: Boolean(planReviewRunId),
      staleTime: 0,
      refetchOnWindowFocus: true,
    }
  );
  const planReviewPlanData = useMemo(() => {
    const heavyRun = planReviewRunQuery.data as
      | Record<string, unknown>
      | undefined;
    if (!heavyRun || compactText(heavyRun.id) !== planReviewRunId) return null;
    return buildAutoReviewPlanReviewPlanData(
      heavyRun.metadataJson,
      heavyRun.frameStrategy,
      heavyRun.outputMode
    );
  }, [planReviewRunQuery.data, planReviewRunId]);
  const planReviewLoadErrorMessage = planReviewRunQuery.error
    ? ((planReviewRunQuery.error as { message?: string })?.message ??
      "โหลดแผนข้อความไม่สำเร็จ")
    : null;
  const statusTimelineItems = statusAutoReviewRun
    ? getAutoReviewTimelineItems(statusAutoReviewRun)
    : [];
  const statusProjection = statusAutoReviewRun
    ? getAutoReviewTimelineProjection(statusAutoReviewRun)
    : {};
  const statusProjectionDetail = asRecord(statusProjection.statusDetail);
  const statusAutoReviewRunMetadata = asRecord(
    statusAutoReviewRun?.metadataJson
  );
  const statusAutoReviewRunStoryboardFrameCount = Array.isArray(
    statusAutoReviewRunMetadata.storyboardFrameUrls
  )
    ? statusAutoReviewRunMetadata.storyboardFrameUrls.filter(Boolean).length
    : 0;
  const statusAutoReviewRunHasSelectableBestAttempt = Array.isArray(
    statusAutoReviewRunMetadata.imageAttemptReviews
  )
    ? statusAutoReviewRunMetadata.imageAttemptReviews.some(review => {
        const reviewRecord = asRecord(review);
        return (
          reviewRecord.selectionEligible !== false &&
          Array.isArray(reviewRecord.storyboardFrameUrls) &&
          reviewRecord.storyboardFrameUrls.filter(Boolean).length >= 3
        );
      })
    : false;
  const statusAutoReviewRunBestAttemptHint =
    statusAutoReviewRunStoryboardFrameCount >= 3 &&
    statusAutoReviewRunHasSelectableBestAttempt &&
    statusProjectionDetail.state === "frame_vision_qa_repairing"
      ? "ภาพครบแล้ว ระบบกำลังเลือกภาพที่ดีที่สุดเพื่อส่งเข้า Storyboard Review"
      : "";
  const statusAutoReviewRunState = statusAutoReviewRun
    ? autoReviewStateFamily({
        status: statusAutoReviewRun.status,
        detail: statusProjectionDetail,
        stageKey:
          statusProjection.currentStage ?? statusAutoReviewRun.currentStage,
      })
    : null;
  const statusAutoReviewRunUpdatedAtText = statusAutoReviewRun?.updatedAt
    ? formatDiagnosticDateTime(statusAutoReviewRun.updatedAt)
    : "";
  const statusActiveTimelineItem =
    statusTimelineItems.find(item =>
      [
        "running",
        "waiting_provider",
        "qa_pending",
        "repairing",
        "awaiting_credit_authorization",
        "blocked",
        "blocked_needs_user",
        "cancelled",
        "failed",
      ].includes(String(item?.status))
    ) ??
    statusTimelineItems.find(
      item =>
        compactText(item?.stageKey) ===
        compactText(
          statusProjection.currentStage ?? statusAutoReviewRun?.currentStage
        )
    );
  const statusCompletedTimelineCount = statusTimelineItems.filter(item =>
    ["completed", "completed_with_warnings", "skipped"].includes(
      String(item?.status)
    )
  ).length;
  const statusProgressPercent =
    typeof statusProjection.progressPercent === "number"
      ? Math.round(statusProjection.progressPercent)
      : statusAutoReviewRun?.stageCount
        ? Math.round(
            (Number(statusAutoReviewRun.stageIndex || 0) /
              Number(statusAutoReviewRun.stageCount)) *
              100
          )
        : null;
  const statusNextAction = compactText(
    statusProjection.nextAction ?? statusProjectionDetail.nextAction
  );
  const optimisticAutoReviewStatusText = isStartingAutoReviewRun
    ? optimisticAutoStoryboardStart
      ? "กำลังเริ่มงาน Auto Storyboard Review และรอ backend สร้าง run ใหม่"
      : "กำลังส่งคำสั่งเริ่มงาน"
    : "";
  const statusImageTaskSummary =
    autoReviewImageTaskSummary(statusAutoReviewRun);
  const statusHyperframesRenderRef = statusAutoReviewRun
    ? hyperframesRenderRefFromAutoReviewRun(statusAutoReviewRun)
    : null;
  const statusOutputLinks = statusAutoReviewRun
    ? [
        ...(Array.isArray(statusAutoReviewRun?.apiProjection?.outputLinks)
          ? statusAutoReviewRun.apiProjection.outputLinks
          : []),
        ...(Array.isArray(statusProjection.outputLinks)
          ? statusProjection.outputLinks
          : []),
      ]
        .map(link => ({
          ...asRecord(link),
          url: normalizeAutoReviewOutputLinkUrl(link, {
            productId: statusAutoReviewRun.productId ?? productId,
            runId:
              statusHyperframesRenderRef?.runId ||
              statusAutoReviewRun.id ||
              statusAutoReviewRun.productionRunId,
            renderJobId: statusHyperframesRenderRef?.renderJobId,
          }),
        }))
        .filter(
          (link, index, links) =>
            compactText(link?.url) &&
            links.findIndex(
              candidate =>
                compactText(candidate?.url) === compactText(link?.url)
            ) === index
        )
    : [];
  const hiddenAutoReviewHistoryCount = Math.max(
    0,
    autoReviewRunItems.length - defaultAutoReviewRunItems.length
  );

  const toggleAutoReviewRunCollapsed = useCallback((runId: string) => {
    if (!runId) return;
    setCollapsedAutoReviewRunIds(previous => {
      const next = new Set(previous);
      if (next.has(runId)) next.delete(runId);
      else next.add(runId);
      return next;
    });
  }, []);

  const toggleAutoReviewPanelCollapsed = useCallback((panelId: string) => {
    if (!panelId) return;
    setCollapsedAutoReviewPanelIds(previous => {
      const next = new Set(previous);
      if (next.has(panelId)) next.delete(panelId);
      else next.add(panelId);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!optimisticProductImage) return;
    const optimisticUrl = compactText(optimisticProductImage.url);
    const optimisticId = compactText(optimisticProductImage.id);
    if (
      baseImages.some(image => {
        const imageRecord = asRecord(image);
        return (
          (optimisticId && compactText(imageRecord.id) === optimisticId) ||
          (optimisticUrl && compactText(imageRecord.url) === optimisticUrl)
        );
      })
    ) {
      setOptimisticProductImage(null);
    }
  }, [baseImages, optimisticProductImage]);

  const historyAssets = useMemo(() => {
    const tasks = (mediaHistory.data?.tasks ?? []) as any[];
    return tasks
      .filter(task => !productFilterEnabled || taskMatchesProduct(task, item))
      .map(task => {
        const url = extractTaskResultUrl(task);
        if (!url) return null;
        return {
          url,
          title: extractTaskTitle(task),
          mediaType: mediaTab,
          source: "Media History",
          createdAt: task.createdAt ?? task.created_at ?? null,
          metadata: {
            taskId: task.id ?? task.taskId ?? null,
            providerTaskId: task.taskId ?? null,
            parameters: task.parameters ?? null,
          },
        };
      })
      .filter((asset): asset is NonNullable<typeof asset> => Boolean(asset));
  }, [item, mediaHistory.data?.tasks, mediaTab, productFilterEnabled]);

  const libraryAssets = useMemo(() => {
    return libraryPanelItems
      .filter(libraryItem => !deletedLibraryItemIds.has(Number(libraryItem.id)))
      .filter(
        libraryItem =>
          !productFilterEnabled || libraryItemMatchesProduct(libraryItem, item)
      )
      .map(libraryItem => {
        const url = getLibraryItemUrl(libraryItem);
        if (!url) return null;
        return {
          url,
          title: compactText(libraryItem.title) || "Library media",
          mediaType: mediaTab,
          source: "Library",
          createdAt: libraryItem.created_at ?? libraryItem.createdAt ?? null,
          metadata: {
            libraryItemId: libraryItem.id,
            source: libraryItem.source,
            metadata: libraryItem.metadata ?? null,
          },
        };
      })
      .filter((asset): asset is NonNullable<typeof asset> => Boolean(asset));
  }, [
    deletedLibraryItemIds,
    item,
    libraryPanelItems,
    mediaTab,
    productFilterEnabled,
  ]);

  const copyAffiliateLink = () => {
    const affiliateUrl = compactText(item.affiliateUrl);
    if (affiliateUrl && navigator.clipboard)
      void navigator.clipboard
        .writeText(affiliateUrl)
        .then(() => toast.success("Affiliate link copied"));
  };

  const uploadProductImageFiles = useCallback(
    async (
      files: File[],
      source: "product_detail_upload" | "product_detail_drag_drop_upload"
    ) => {
      if (files.length === 0) return;

      const imageFiles = files
        .map(file => ({ file, fileType: inferImageFileType(file) }))
        .filter(({ file, fileType }) => {
          if (!PRODUCT_IMAGE_UPLOAD_TYPES.has(fileType)) {
            toast.error(`${file.name} is not a supported image type`);
            return false;
          }
          if (file.size > PRODUCT_IMAGE_UPLOAD_MAX_BYTES) {
            toast.error(`${file.name} is larger than 10MB`);
            return false;
          }
          return true;
        });
      if (imageFiles.length === 0) return;

      let attachedCount = 0;
      let duplicateCount = 0;
      try {
        suppressAddImageToastRef.current = imageFiles.length > 1;
        for (const { file, fileType } of imageFiles) {
          const fileBase64 = await readFileAsDataUrl(file);
          const uploaded = await uploadMutation.mutateAsync({
            fileName: file.name,
            fileType,
            fileBase64,
          });
          if (!uploaded.url) {
            throw new Error(`Upload response missing URL for ${file.name}`);
          }
          const attachResult = await addProductImageMutation.mutateAsync({
            productId,
            url: uploaded.url,
            type: "main",
            title: file.name,
            source,
            originalSourceUrl: uploaded.url,
            metadata: {
              source,
              fileName: file.name,
              fileType,
              fileSizeBytes: file.size,
              storageKey: uploaded.key,
            },
          });
          if (attachResult.created) attachedCount += 1;
          else duplicateCount += 1;
        }
        if (imageFiles.length > 1) {
          toast.success(
            duplicateCount > 0
              ? `Uploaded ${attachedCount} new images (${duplicateCount} already attached)`
              : `Uploaded and attached ${attachedCount} images`
          );
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to upload product image"
        );
      } finally {
        suppressAddImageToastRef.current = false;
      }
    },
    [addProductImageMutation, productId, uploadMutation]
  );

  const handleDropImage = useCallback(
    async (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDropActive(false);
      const files = readDroppedFiles(event);
      if (files.length > 0) {
        await uploadProductImageFiles(files, "product_detail_drag_drop_upload");
        return;
      }
      const media = readDroppedMedia(event);
      if (!media?.url) return;
      if (media.mediaType && media.mediaType !== "image") {
        toast.error("Only images can be attached to product images");
        return;
      }
      try {
        await addProductImageMutation.mutateAsync({
          productId,
          url: media.url,
          type: "main",
          title: media.title,
          source: media.source ?? "product_detail_drag_drop",
          originalSourceUrl: media.url,
          metadata: media.metadata,
        });
      } catch {
        // Mutation onError displays the user-facing message.
      }
    },
    [addProductImageMutation, productId, uploadProductImageFiles]
  );

  const attachPanelAssetAsProductImage = useCallback(
    async (asset: ProductMediaAsset) => {
      if (asset.mediaType !== "image") {
        toast.error("Only images can be attached to product images");
        return;
      }
      try {
        await addProductImageMutation.mutateAsync({
          productId,
          url: asset.url,
          type: "main",
          title: asset.title,
          source: asset.source || "product_detail_panel_action",
          originalSourceUrl: asset.url,
          metadata: asset.metadata,
        });
      } catch {
        // Mutation onError displays the user-facing message.
      }
    },
    [addProductImageMutation, productId]
  );

  const deletePanelLibraryAsset = useCallback(
    async (asset: ProductMediaAsset) => {
      const libraryItemId = Number(asset.metadata?.libraryItemId);
      if (!Number.isFinite(libraryItemId) || libraryItemId <= 0) {
        toast.error(
          "Cannot delete this Library item because its id is missing"
        );
        return;
      }
      const confirmed = await confirm({
        title: `ลบ "${asset.title}" ออกจาก Media Library?`,
        tone: "danger",
      });
      if (!confirmed) return;

      setDeletingLibraryItemId(libraryItemId);
      setDeletedLibraryItemIds(previous =>
        new Set(previous).add(libraryItemId)
      );
      setLibraryPanelItems(previous =>
        previous.filter(item => Number(item.id) !== libraryItemId)
      );
      try {
        await deleteLibraryItemMutation.mutateAsync({ id: libraryItemId });
        await utils.library.listDocuments.invalidate();
        toast.success("ลบรายการออกจาก Media Library แล้ว");
      } catch (error) {
        setDeletedLibraryItemIds(previous => {
          const next = new Set(previous);
          next.delete(libraryItemId);
          return next;
        });
        await utils.library.listDocuments.invalidate();
        toast.error(
          error instanceof Error
            ? error.message
            : "ลบรายการ Media Library ไม่สำเร็จ"
        );
      } finally {
        setDeletingLibraryItemId(null);
      }
    },
    [confirm, deleteLibraryItemMutation, utils.library.listDocuments]
  );

  const handleMediaPanelScroll = useCallback(
    (event: SyntheticEvent<HTMLDivElement>) => {
      if (panelTab !== "library") return;
      if (!libraryItems.data?.has_more || libraryItems.isFetching) return;
      const element = event.currentTarget;
      const distanceToBottom =
        element.scrollHeight - element.scrollTop - element.clientHeight;
      if (distanceToBottom > 240) return;
      if (requestedLibraryPageRef.current > libraryPageIndex) return;
      requestedLibraryPageRef.current = libraryPageIndex + 1;
      setLibraryPageIndex(current => current + 1);
    },
    [
      libraryItems.data?.has_more,
      libraryItems.isFetching,
      libraryPageIndex,
      panelTab,
    ]
  );

  const handleUploadProductImages = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = "";
      await uploadProductImageFiles(files, "product_detail_upload");
    },
    [uploadProductImageFiles]
  );

  const removeProductImage = useCallback(
    async (imageId: string) => {
      const ok = await confirm({
        title: "Remove this image from the product?",
        description: "The original media file will stay in History/Library.",
      });
      if (!ok) return;
      removeProductImageMutation.mutate({ productId, imageId });
    },
    [confirm, productId, removeProductImageMutation]
  );

  const setProductImageAsHero = useCallback(
    (imageId: string) => {
      if (!imageId) return;
      const selectedImage = images.find(
        (image: any) => compactText(image?.id) === imageId
      );
      const selectedImageUrl = compactText(selectedImage?.url);
      if (selectedImageUrl) {
        setAutoReviewProductAngleLabels(previous =>
          previous.filter(entry => entry.url !== selectedImageUrl)
        );
      }
      setOptimisticHeroProductImageId(imageId);
      setProductHeroImageMutation.mutate(
        { productId, imageId },
        { onError: () => setOptimisticHeroProductImageId(null) }
      );
      setSelectedProductImageId(imageId);
    },
    [
      images,
      productId,
      setAutoReviewProductAngleLabels,
      setProductHeroImageMutation,
      setSelectedProductImageId,
    ]
  );

  const productImageOptions = useMemo(
    () =>
      images
        .map((image: any, index: number) => {
          const url = compactText(image?.url);
          const rawId = image?.id == null ? "" : String(image.id).trim();
          const id = rawId || `${url}-${index}`;
          const metadata = asRecord(image?.metadataJson ?? image?.metadata);
          return {
            id,
            url,
            type: compactText(image?.type) || "product image",
            source:
              compactText(metadata.source) ||
              compactText(image?.source) ||
              "marketplace_product_image",
            sourceUrl: firstCompactText(
              metadata.originalSourceUrl,
              metadata.sourceUrl,
              image?.originalSourceUrl,
              image?.sourceUrl
            ),
            storageKey: firstCompactText(
              metadata.storageKey,
              metadata.uploadKey,
              image?.storageKey,
              image?.key
            ),
            hash: firstCompactText(
              metadata.sha256,
              metadata.hash,
              metadata.sourceHash,
              metadata.contentHash,
              image?.sha256,
              image?.hash
            ),
            autoReviewAngleSelected:
              metadata.autoReviewAngleSelected === true,
            autoReviewAngleLabel:
              typeof metadata.autoReviewAngleLabel === "string"
                ? metadata.autoReviewAngleLabel
                : undefined,
            isHero: Boolean(
              (heroProductImageId && id === heroProductImageId) ||
              (heroProductImageUrl && url === heroProductImageUrl) ||
              (!heroProductImageId &&
                !heroProductImageUrl &&
                coverImageAssetId &&
                compactText(image?.captureAssetId) === coverImageAssetId) ||
              (!heroProductImageId &&
                !heroProductImageUrl &&
                !coverImageAssetId &&
                metadata.role === "hero")
            ),
            index,
            removableId: rawId,
          };
        })
        .filter(image => image.url),
    [coverImageAssetId, heroProductImageId, heroProductImageUrl, images]
  );
  const selectedProductImage = useMemo(() => {
    if (selectedProductImageId === null) return null;
    return (
      productImageOptions.find(image => image.id === selectedProductImageId) ??
      null
    );
  }, [productImageOptions, selectedProductImageId]);
  const resolvedProductAnchorImage = selectedProductImage;
  const resolvedProductAnchorImageUrl = compactText(
    resolvedProductAnchorImage?.url
  );
  const resolvedProductAnchorImageDimensions = resolvedProductAnchorImage
    ? imageDimensions[resolvedProductAnchorImage.id]
    : undefined;
  const autoStoryboardVideoSegmentPreviewInput = useMemo(
    () => ({
      productId,
      overrides: autoStoryboardOverrides,
      transportMetadata: autoStoryboardVideoSegmentTransportMetadata,
      referenceAnchors: {
        schemaVersion: 1,
        creationIntent: "auto_review_video" as const,
        productImageUrl: resolvedProductAnchorImageUrl || undefined,
        creativePresets:
          autoReviewContentMode === "documentary_visual_explainer"
            ? []
            : autoReviewContentMode === "visual_entertainment"
            ? autoReviewCreativePresets.filter(selection =>
                VISUAL_ENTERTAINMENT_PRESET_FAMILIES.has(selection.family)
              )
            : autoReviewCreativePresets,
      },
    }),
    [
      autoReviewContentMode,
      autoReviewCreativePresets,
      autoStoryboardOverrides,
      autoStoryboardVideoSegmentTransportMetadata,
      productId,
      resolvedProductAnchorImageUrl,
    ]
  );
  const autoStoryboardVideoSegmentPreviewQuery =
    trpc.marketplaceCapture.getVideoSegmentPlanPreview.useQuery(
      autoStoryboardVideoSegmentPreviewInput,
      {
        enabled:
          Boolean(productId) &&
          Boolean(resolvedProductAnchorImageUrl) &&
          effectiveAutoReviewLaunchMode === "auto_storyboard_review",
        staleTime: 30_000,
        refetchOnWindowFocus: false,
      }
    );
  const productDiagnosticsRows = [
    {
      label: t("marketplaceCapture.productDiagnostics.productId"),
      value: compactDisplayValue(item.id) || productId || "-",
    },
    {
      label: t("marketplaceCapture.productDiagnostics.platform"),
      value: compactDisplayValue(item.platform) || "-",
    },
    {
      label: t("marketplaceCapture.productDiagnostics.productName"),
      value: firstCompactText(item.productName, item.title, item.name) || "-",
    },
    {
      label: t("marketplaceCapture.productDiagnostics.category"),
      value:
        mainProductCategory ||
        capturedCategoryText ||
        categoryPath.join(" > ") ||
        "-",
    },
    {
      label: t("marketplaceCapture.productDiagnostics.access"),
      value: compactDisplayValue(item.accessType) || "owner",
    },
    {
      label: t("marketplaceCapture.productDiagnostics.images"),
      value: String(productImageOptions.length),
    },
    {
      label: t("marketplaceCapture.productDiagnostics.snapshots"),
      value: String(health?.snapshotCount ?? history.length),
    },
    {
      label: t("marketplaceCapture.productDiagnostics.health"),
      value: compactDisplayValue(health?.status) || "ok",
    },
    {
      label: t("marketplaceCapture.productDiagnostics.autoReviewRuns"),
      value: String(autoReviewRunItems.length),
    },
    {
      label: t("marketplaceCapture.productDiagnostics.lastChecked"),
      value: formatDiagnosticDateTime(health?.lastCheckedAt),
    },
    {
      label: t("marketplaceCapture.productDiagnostics.updated"),
      value: formatDiagnosticDateTime(item.updatedAt),
    },
  ];
  const characterAnchorUrl = compactText(characterAnchor?.url);
  const environmentAnchorUrl = compactText(environmentAnchor?.url);
  const selectedCharacterMode = AUTO_REVIEW_CHARACTER_MODES.find(
    option => option.id === autoReviewCharacterMode
  );
  const selectedReviewTone = AUTO_REVIEW_REVIEW_TONES.find(
    option => option.id === autoReviewTone
  );
  const effectiveAutoReviewStorytellingStructure =
    autoReviewStorytellingStructure ||
    resolveMarketplaceAutoReviewStorytellingStructure({
      contentMode: autoReviewContentMode,
      reviewTone: autoReviewTone,
    }) ||
    "";
  const visualEmotionPrimaryValue =
    autoReviewEmotionalDirection?.primaryEmotion &&
    isMarketplaceAutoReviewEmotionAllowedForMode(
      autoReviewEmotionalDirection.primaryEmotion,
      "visual_entertainment"
    )
      ? autoReviewEmotionalDirection.primaryEmotion
      : "auto";
  const selectedEmotionLabel = getMarketplaceAutoReviewEmotionDisplayLabel(
    autoReviewContentMode === "visual_entertainment"
      ? visualEmotionPrimaryValue
      : autoReviewEmotionalDirection?.primaryEmotion ?? autoReviewTone,
    autoReviewContentMode,
    isThaiLocale ? "th" : "en"
  );
  const selectedAutoReviewContentMode =
    autoReviewContentMode === "visual_entertainment"
      ? visualEntertainmentCopy.modeLabel
      : autoReviewContentMode === "documentary_visual_explainer"
        ? documentaryVisualExplainerCopy.title
      : autoReviewContentMode === "product_inspired"
      ? "Content จากสินค้า (ไม่เน้นขาย)"
      : autoReviewContentMode === "tips_knowledge_commerce"
        ? "เคล็ดลับและเรื่องน่ารู้พร้อมแนะนำสินค้า"
        : "รีวิวสินค้า";
  const selectedReviewFormat = AUTO_REVIEW_FORMATS.find(
    option => option.id === autoReviewFormat
  );
  const selectedStorytellingStructure =
    AUTO_REVIEW_STORYTELLING_STRUCTURES.find(
      option => option.id === effectiveAutoReviewStorytellingStructure
    );
  const creativePresetsForContentMode = useMemo(
    () =>
      autoReviewContentMode === "documentary_visual_explainer"
        ? []
        : autoReviewContentMode === "visual_entertainment"
        ? autoReviewCreativePresets.filter(selection =>
            VISUAL_ENTERTAINMENT_PRESET_FAMILIES.has(selection.family)
          )
        : autoReviewCreativePresets,
    [autoReviewContentMode, autoReviewCreativePresets]
  );
  const selectedCreativePresetLabels = creativePresetsForContentMode
    .map(selection =>
      AUTO_REVIEW_CREATIVE_PRESET_OPTIONS.find(
        option =>
          option.id === selection.presetId && option.family === selection.family
      )
    )
    .filter((option): option is AutoReviewCreativePresetChoice =>
      Boolean(option)
    )
    .map(option =>
      autoReviewContentMode === "visual_entertainment"
        ? isThaiLocale
          ? VISUAL_ENTERTAINMENT_PRESET_OPTION_LABELS[option.id] ?? option.label
          : VISUAL_ENTERTAINMENT_PRESET_OPTION_LABELS_EN[option.id] ?? option.label
        : option.label
    );
  const selectedAudioCreativePreset = autoReviewCreativePresets.find(
    selection => selection.family === "audio_preset"
  );
  const selectAutoReviewCreativePreset = useCallback(
    (family: AutoReviewCreativePresetFamily, presetId: string) => {
      const nextSelections =
        presetId === ""
          ? autoReviewCreativePresets.filter(item => item.family !== family)
          : [
              ...autoReviewCreativePresets.filter(
                item => item.family !== family
              ),
              { family, presetId },
            ];
      setAutoReviewCreativePresets(nextSelections);
      if (family === "audio_preset") {
        const requestedAudioStrategy =
          autoReviewCreativePresetRequestedAudioStrategy(nextSelections);
        setAutoStoryboardOverrides(previous => {
          const next = { ...previous };
          if (requestedAudioStrategy) {
            next.audioStrategy = requestedAudioStrategy;
          } else {
            delete next.audioStrategy;
          }
          return next;
        });
      }
      if (family === "segment_structure_preset") {
        setAutoStoryboardOverrides(previous => {
          const next = { ...previous };
          const videoStructureMode =
            AUTO_REVIEW_SEGMENT_PRESET_VIDEO_STRUCTURE[presetId];
          if (videoStructureMode) {
            next.videoStructureMode = videoStructureMode;
          } else {
            delete next.videoStructureMode;
            delete next.manualVideoGroupSize;
          }
          return next;
        });
      }
    },
    [autoReviewCreativePresets]
  );
  const autoReviewCharacterBrief = useMemo(() => {
    const isVisualEntertainment =
      autoReviewContentMode === "visual_entertainment";
    const isDocumentaryVisualExplainer =
      autoReviewContentMode === "documentary_visual_explainer";
    const genderLabel = optionLabel(
      AUTO_REVIEW_CHARACTER_GENDERS,
      autoReviewCharacterGender
    );
    const ageLabel = optionLabel(
      AUTO_REVIEW_CHARACTER_AGES,
      autoReviewCharacterAge
    );
    const appearanceLabel = optionLabel(
      AUTO_REVIEW_CHARACTER_APPEARANCES,
      autoReviewCharacterAppearance
    );
    const roleLabel = optionLabel(
      AUTO_REVIEW_CHARACTER_ROLES,
      autoReviewCharacterRole
    );
    const styleLabel = optionLabel(
      AUTO_REVIEW_CHARACTER_STYLES,
      autoReviewCharacterStyle
    );
    const primaryCharacterDetails = compactText(
      autoReviewPrimaryCharacterDetails
    );
    const secondaryCharacterDetails = compactText(
      autoReviewSecondaryCharacterDetails
    );
    const propDetails = compactText(autoReviewPropDetails);
    const describedSummary = compactStringList([
      `${appearanceLabel} ${genderLabel}, ${ageLabel}, role ${roleLabel}, style ${styleLabel}.`,
      primaryCharacterDetails
        ? `Character 1 additional details: ${primaryCharacterDetails}.`
        : null,
      secondaryCharacterDetails
        ? `Character 2 details: ${secondaryCharacterDetails}.`
        : null,
      propDetails ? `Prop details: ${propDetails}.` : null,
    ]).join(" ");
    const visualEntertainmentCharacterSummary = compactStringList([
      "Create characters that fit the Visual Entertainment story; characters may be human, fantastical, robotic, alien, talking animals, or original characters invented by the model.",
      primaryCharacterDetails
        ? `Main character direction: ${primaryCharacterDetails}.`
        : null,
      secondaryCharacterDetails
        ? `Supporting character direction: ${secondaryCharacterDetails}.`
        : null,
      propDetails ? `Scene and prop details: ${propDetails}.` : null,
      !primaryCharacterDetails && !secondaryCharacterDetails
        ? "Invent suitable characters when the story benefits from them."
        : null,
    ]).join(" ");
    const documentaryMascotSummary = compactStringList([
      documentaryMascotName === "auto"
        ? "Create one small visual mascot guide suited to the researched topic and keep the same mascot identity and appearance in every shot. The mascot is separate from every speaking/story character, has no dialogue, and only points or gestures toward the explanation."
        : `Use ${documentaryMascotName} only as the small visual mascot guide and preserve this same mascot identity in every shot. If this identity comes from a series character, depict a separate tiny mascot-like visual representation of that identity; do not replace, rename, recast, or alter any speaking/story character. The mascot has no dialogue and only points or gestures toward the explanation.`,
      primaryCharacterDetails ? `Mascot visual identity details: ${primaryCharacterDetails}.` : null,
      "Make diagrams, graphics, or explanatory images the dominant composition (at least 75% of the frame); keep the mascot near an edge and at most 10% of the frame.",
      propDetails ? `Topic-related scene details: ${propDetails}.` : null,
    ]).join(" ");

    return {
      mode: autoReviewCharacterMode,
      gender: isVisualEntertainment || isDocumentaryVisualExplainer ? "auto" : autoReviewCharacterGender,
      genderLabel: isVisualEntertainment || isDocumentaryVisualExplainer ? "Auto" : genderLabel,
      age: isVisualEntertainment || isDocumentaryVisualExplainer ? "auto" : autoReviewCharacterAge,
      ageLabel: isVisualEntertainment || isDocumentaryVisualExplainer ? "Auto" : ageLabel,
      appearance: isVisualEntertainment || isDocumentaryVisualExplainer ? "auto" : autoReviewCharacterAppearance,
      appearanceLabel: isVisualEntertainment || isDocumentaryVisualExplainer ? "Auto" : appearanceLabel,
      role: isVisualEntertainment || isDocumentaryVisualExplainer ? "auto" : autoReviewCharacterRole,
      roleLabel: isVisualEntertainment || isDocumentaryVisualExplainer ? "Auto" : roleLabel,
      style: isVisualEntertainment || isDocumentaryVisualExplainer ? "auto" : autoReviewCharacterStyle,
      styleLabel: isVisualEntertainment || isDocumentaryVisualExplainer ? "Auto" : styleLabel,
      ...(primaryCharacterDetails ? { primaryCharacterDetails } : {}),
      ...(secondaryCharacterDetails ? { secondaryCharacterDetails } : {}),
      ...(propDetails ? { propDetails } : {}),
      summary:
        isDocumentaryVisualExplainer
          ? documentaryMascotSummary
          : autoReviewCharacterMode === "product_only"
          ? isVisualEntertainment
            ? "Do not create a recurring character; tell the story through the setting, objects, and visual events."
            : "Product-only review. Do not generate a visible person."
          : autoReviewCharacterMode === "hands_only"
            ? isVisualEntertainment
              ? "Use hands or non-face framing when it serves the story; do not require a recurring face."
              : "Hands-only product review. Use hands or non-face body framing only; do not generate a recurring face."
            : autoReviewCharacterMode === "uploaded_reference"
              ? isVisualEntertainment
                ? "Use selected image references or Drama Universe characters as the identity source of truth."
                : "Use the uploaded character reference as the identity source of truth."
              : isVisualEntertainment
                ? visualEntertainmentCharacterSummary
                : describedSummary,
    };
  }, [
    autoReviewCharacterAge,
    autoReviewCharacterAppearance,
    autoReviewCharacterGender,
    autoReviewCharacterMode,
    autoReviewCharacterRole,
    autoReviewCharacterStyle,
    autoReviewContentMode,
    documentaryMascotName,
    autoReviewPrimaryCharacterDetails,
    autoReviewPropDetails,
    autoReviewSecondaryCharacterDetails,
  ]);
  // Drama Series cast members satisfy the character-reference requirement —
  // each carries its own portrait, seeded into the run's manifest server-side
  // (field incident 2026-07-30: start was blocked with 2 VD characters
  // already picked).
  /**
   * A Drama Series cast belongs to ONE presenter mode: `uploaded_reference`.
   *
   * A picked character IS a reference identity — a real portrait, name, age and
   * personality. Every other mode contradicts that:
   *
   * - `hands_only` ("ไม่สร้างหน้าคน") and `product_only` ("ไม่ใช้คน") instruct the
   *   model NOT to render a person at all, yet the request would still ship
   *   2-4 character portraits and a two-person conversation cast.
   * - `described_character` builds its identity from the เพศ/วัย/ลักษณะ/ลุค
   *   dropdowns and sends a `describedSummary` for a GENERATED person. Layering
   *   real portraits on top gives the model two competing identities — pick
   *   "ผู้หญิง 20-29" while casting คิริน (male) and the directive and the
   *   reference image flatly disagree.
   *
   * So the mode wins and the cast is offered in `uploaded_reference` only. The
   * picked cast is KEPT in state, so switching modes never destroys casting
   * work (`planning/marketplace-four-character-cast/plan.md`).
   */
  const hasCharacterReference = Boolean(
    characterAnchorUrl ||
      // Only counts when the mode actually renders people — a cast picked and
      // then left behind under Hands-only/Product-only must not satisfy the
      // character-reference requirement
      // (`planning/marketplace-four-character-cast/plan.md`).
      (autoReviewModeUsesCast && autoReviewCharacterCast.length > 0)
  );
  const canStartAutoReview = Boolean(
    (isProductlessAutoReview || resolvedProductAnchorImageUrl) &&
    (autoReviewCharacterMode !== "uploaded_reference" || hasCharacterReference)
  );
  const missingAutoReviewAnchors = useMemo(() => {
    const missing: string[] = [];
    if (!isProductlessAutoReview && !resolvedProductAnchorImageUrl) {
      missing.push("Product image anchor");
    }
    if (
      autoReviewCharacterMode === "uploaded_reference" &&
      !hasCharacterReference
    ) {
      missing.push("Character/person reference");
    }
    return missing;
  }, [
    autoReviewCharacterMode,
    isProductlessAutoReview,
    resolvedProductAnchorImageUrl,
    hasCharacterReference,
  ]);

  useEffect(() => {
    const selectedImageExists =
      selectedProductImageId !== null &&
      productImageOptions.some(image => image.id === selectedProductImageId);
    if (currentProductAnchorSelection?.explicit) {
      if (selectedProductImageId !== null && !selectedImageExists) {
        setSelectedProductImageId(null);
      }
      return;
    }
    if (selectedImageExists) return;
    const heroOption = productImageOptions.find(image => image.isHero);
    const defaultOption = heroOption ??
      (productImageOptions.length === 1 ? productImageOptions[0] : null);
    if (defaultOption) setSelectedProductImageId(defaultOption.id);
  }, [
    currentProductAnchorSelection,
    productImageOptions,
    selectedProductImageId,
    setSelectedProductImageId,
  ]);

  const rememberImageDimensions = useCallback(
    (key: string, event: SyntheticEvent<HTMLImageElement>) => {
      const width = event.currentTarget.naturalWidth;
      const height = event.currentTarget.naturalHeight;
      if (!key || !width || !height) return;
      setImageDimensions(current => {
        const previous = current[key];
        if (previous?.width === width && previous.height === height) {
          return current;
        }
        return { ...current, [key]: { width, height } };
      });
    },
    []
  );

  const uploadAnchorFile = useCallback(
    async (
      file: File,
      setAnchor: (anchor: UploadedReferenceAnchor) => void,
      anchorRole: "character" | "environment",
      anchorLabel: string,
      sourceMode: "upload" | "drag_drop" | "media_panel_drag_drop" = "upload"
    ) => {
      const fileType = inferImageFileType(file);
      if (!PRODUCT_IMAGE_UPLOAD_TYPES.has(fileType)) {
        toast.error(
          `${anchorLabel}: ${file.name} is not a supported image type`
        );
        return;
      }
      if (file.size > PRODUCT_IMAGE_UPLOAD_MAX_BYTES) {
        toast.error(`${anchorLabel}: ${file.name} is larger than 10MB`);
        return;
      }

      try {
        const [fileBase64, fileHash] = await Promise.all([
          readFileAsDataUrl(file),
          sha256File(file),
        ]);
        const uploaded = await uploadMutation.mutateAsync({
          fileName: file.name,
          fileType,
          fileBase64,
        });
        if (!uploaded.url) {
          throw new Error(`Upload response missing URL for ${file.name}`);
        }
        setAnchor({
          url: uploaded.url,
          uploadKey: uploaded.key ?? null,
          hash: fileHash,
          source: `${anchorRole}_anchor_${sourceMode}`,
          fileName: file.name,
          fileType,
          fileSizeBytes: file.size,
        });
        toast.success(`${anchorLabel}: uploaded`);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : `Failed to upload ${anchorLabel.toLowerCase()}`
        );
      }
    },
    [uploadMutation]
  );

  const handleUploadAnchorImage = useCallback(
    async (
      event: ChangeEvent<HTMLInputElement>,
      setAnchor: (anchor: UploadedReferenceAnchor) => void,
      anchorRole: "character" | "environment",
      anchorLabel: string
    ) => {
      const file = (event.target.files ?? [])[0];
      event.target.value = "";
      if (!file) return;
      await uploadAnchorFile(file, setAnchor, anchorRole, anchorLabel);
    },
    [uploadAnchorFile]
  );

  const handleDropAnchorImage = useCallback(
    async (
      event: DragEvent<HTMLElement>,
      setAnchor: (anchor: UploadedReferenceAnchor) => void,
      anchorRole: "character" | "environment",
      anchorLabel: string
    ) => {
      event.preventDefault();
      event.stopPropagation();
      setActiveAnchorDrop(null);
      const [file] = readDroppedFiles(event);
      if (file) {
        await uploadAnchorFile(
          file,
          setAnchor,
          anchorRole,
          anchorLabel,
          "drag_drop"
        );
        return;
      }
      const media = readDroppedMedia(event);
      if (!media?.url) {
        toast.error(
          `${anchorLabel}: drop a local image file, Library image, or click to upload.`
        );
        return;
      }
      if (media.mediaType && media.mediaType !== "image") {
        toast.error(`${anchorLabel}: only image assets can be used here`);
        return;
      }
      try {
        const mediaFile = await fetchMediaUrlAsAnchorFile(media, anchorLabel);
        await uploadAnchorFile(
          mediaFile,
          setAnchor,
          anchorRole,
          anchorLabel,
          "media_panel_drag_drop"
        );
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : `${anchorLabel}: failed to prepare dropped image`
        );
      }
    },
    [uploadAnchorFile]
  );

  const handleUploadCharacterAnchor = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      void handleUploadAnchorImage(
        event,
        setCharacterAnchor,
        "character",
        "Character anchor"
      );
    },
    [handleUploadAnchorImage]
  );

  /**
   * Upload one or more images straight into the CAST list
   * (`planning/marketplace-four-character-cast/plan.md`).
   *
   * The single "Reference / character sheet" box could only ever hold ONE
   * image — a second upload replaced the first — so an uploaded-reference run
   * could never have more than one person, while a Drama Series run could have
   * four. Uploads now land in the same roster as drama picks and share the same
   * ceiling, so both routes feed the story planner identically.
   *
   * Reuses `uploadAnchorFile` (type/size validation, hashing, upload) and just
   * swaps its "set the single anchor" callback for an append.
   */
  const handleUploadCharacterCastImages = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      // Reset immediately so re-picking the SAME file still fires onChange.
      event.target.value = "";
      for (const file of files) {
        await uploadAnchorFile(
          file,
          anchor => {
            setAutoReviewCharacterCast(current => {
              if (current.length >= MARKETPLACE_CHARACTER_CAST_MAX) {
                return current;
              }
              const url = compactText(anchor?.url);
              if (!url) return current;
              // Never add the same image twice (double-drop, or the file that
              // is already the single character sheet).
              if (current.some(item => item.url === url)) return current;
              return [
                ...current,
                {
                  url,
                  role: "character",
                  label: anchor?.fileName || `ตัวละครที่ ${current.length + 1}`,
                  active: true,
                  characterName:
                    anchor?.fileName?.replace(/\.[^/.]+$/, "") ||
                    `ตัวละครที่ ${current.length + 1}`,
                } as ReferenceManifestItem,
              ];
            });
          },
          "character",
          "ภาพตัวละคร"
        );
      }
    },
    [uploadAnchorFile]
  );

  const handleUploadEnvironmentAnchor = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      void handleUploadAnchorImage(
        event,
        setEnvironmentAnchor,
        "environment",
        "Environment anchor"
      );
    },
    [handleUploadAnchorImage]
  );

  const handleAnchorDragOver = useCallback(
    (event: DragEvent<HTMLElement>, role: AutoReviewAnchorDropRole) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setActiveAnchorDrop(role);
    },
    []
  );

  const handleAnchorDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setActiveAnchorDrop(null);
  }, []);

  const handleDropProductAnchor = useCallback(
    async (event: DragEvent<HTMLElement>) => {
      setActiveAnchorDrop(null);
      await handleDropImage(event);
    },
    [handleDropImage]
  );

  const selectProductAnchor = useCallback(
    (imageId: string | null) => {
      if (imageId === null) {
        setSelectedProductImageId(null);
        return;
      }
      const image = productImageOptions.find(option => option.id === imageId);
      if (!image) return;
      setAutoReviewProductAngleLabels(previous =>
        previous.filter(entry => entry.url !== image.url)
      );
      if (image.removableId && !image.isHero) {
        setProductImageAsHero(image.removableId);
      } else {
        setSelectedProductImageId(imageId);
      }
      if (
        selectedProductImageId !== imageId &&
        (image.isHero || !image.removableId)
      ) {
        toast.success("Product anchor selected");
      }
    },
    [
      productImageOptions,
      selectedProductImageId,
      setProductImageAsHero,
      setSelectedProductImageId,
    ]
  );

  const addAutoReviewDramaCharacters = useCallback(
    (items: ReferenceManifestItem[]) => {
      if (items.length === 0) return;
      setAutoReviewCharacterMode("uploaded_reference");
      setAutoReviewCharacterCast(current => {
        const remaining = Math.max(
          0,
          MARKETPLACE_CHARACTER_CAST_MAX - current.length
        );
        return [...current, ...items.slice(0, remaining)];
      });
    },
    []
  );
  /** Patch one creation-time cast member in place — role, look, or minor
   *  grounding. Position is preserved so positional `castId`s stay stable. */
  const updateAutoReviewCastMember = useCallback(
    (index: number, patch: Partial<ReferenceManifestItem>) => {
      setAutoReviewCharacterCast(current =>
        current.map((item, itemIndex) =>
          itemIndex === index ? { ...item, ...patch } : item
        )
      );
    },
    []
  );
  /** Look families for the creation-page look selector — the same
   *  `listDramaCharactersForPicker` data the picker dialog uses. */
  const autoReviewCastSeriesId = autoReviewCharacterCast.find(
    item => item.vdSeriesId
  )?.vdSeriesId;
  const autoReviewCastLookQuery =
    trpc.marketplaceCapture.listDramaCharactersForPicker.useQuery(
      { seriesId: autoReviewCastSeriesId ?? "" },
      { enabled: Boolean(autoReviewCastSeriesId), staleTime: 60_000 }
    );
  const autoReviewCastLookSourcesByCharacterId = useMemo(() => {
    const map: Record<
      string,
      {
        characterId: string;
        parentCharacterId?: string | null;
        name?: string;
        variantLabel?: string | null;
        portraitUrl?: string | null;
      }
    > = {};
    const characters =
      (autoReviewCastLookQuery.data as { characters?: Array<any> } | undefined)
        ?.characters ?? [];
    for (const character of characters) {
      map[String(character.characterId)] = {
        characterId: String(character.characterId),
        parentCharacterId: null,
        name: character.name,
        portraitUrl: character.portraitUrl,
      };
      for (const look of character.looks ?? []) {
        map[String(look.characterId)] = {
          characterId: String(look.characterId),
          parentCharacterId: String(character.characterId),
          name: character.name,
          variantLabel: look.variantLabel,
          portraitUrl: look.portraitUrl,
        };
      }
    }
    return map;
  }, [autoReviewCastLookQuery.data]);

  const removeAutoReviewCastMember = useCallback((index: number) => {
    setAutoReviewCharacterCast(current =>
      current.filter((_, itemIndex) => itemIndex !== index)
    );
  }, []);

  const buildAutoReviewReferenceAnchors = useCallback(
    (
      creationIntent: AutoReviewStartAction,
      visualIdeaSelection?: ReturnType<typeof getVisualEntertainmentIdeaSelection>
    ) => {
      const productImageRef = resolvedProductAnchorImage?.hash
        ? `product-image-sha256:${resolvedProductAnchorImage.hash}`
        : resolvedProductAnchorImage?.removableId
          ? `marketplace-product-image:${resolvedProductAnchorImage.removableId}`
          : resolvedProductAnchorImage?.id
            ? `product-image-option:${resolvedProductAnchorImage.id}`
            : null;
      const characterRef = buildUploadedAnchorRef("character", characterAnchor);
      const environmentRef = buildUploadedAnchorRef(
        "environment",
        environmentAnchor
      );
      const requiredRoles = isProductlessAutoReview
        ? []
        : (compactStringList([
            "product",
            autoReviewContentMode === "documentary_visual_explainer"
              ? autoReviewCharacterMode === "uploaded_reference"
                ? "character"
                : null
              : autoReviewCharacterMode === "described_character" ||
            autoReviewCharacterMode === "uploaded_reference"
              ? "character"
              : null,
            environmentAnchorUrl ? "environment" : null,
          ]) as ("product" | "character" | "environment")[]);
      const sourceRefs = Array.from(
        new Set(
          compactStringList([
            resolvedProductAnchorImage?.removableId
              ? `product-image:${resolvedProductAnchorImage.removableId}`
              : resolvedProductAnchorImage?.id
                ? `product-image:${resolvedProductAnchorImage.id}`
                : null,
            resolvedProductAnchorImage?.hash
              ? `product-image-sha256:${resolvedProductAnchorImage.hash}`
              : null,
            characterRef,
            environmentRef,
          ])
        )
      );

      const visualEmotionalDirection = autoReviewEmotionalDirection
        ? { ...autoReviewEmotionalDirection }
        : undefined;
      if (visualEmotionalDirection) {
        if (
          visualEmotionalDirection.primaryEmotion &&
          visualEmotionalDirection.primaryEmotion !== "auto" &&
          !isMarketplaceAutoReviewEmotionAllowedForMode(
            visualEmotionalDirection.primaryEmotion,
            "visual_entertainment"
          )
        ) {
          visualEmotionalDirection.primaryEmotion = "auto";
        }
        if (
          visualEmotionalDirection.secondaryEmotion &&
          visualEmotionalDirection.secondaryEmotion !== "auto" &&
          !isMarketplaceAutoReviewEmotionAllowedForMode(
            visualEmotionalDirection.secondaryEmotion,
            "visual_entertainment"
          )
        ) {
          delete visualEmotionalDirection.secondaryEmotion;
        }
      }
      const emotionalDirectionForAnchors =
        autoReviewContentMode === "visual_entertainment"
          ? visualEmotionalDirection
          : autoReviewEmotionalDirection;

      return {
        schemaVersion: 2,
        creationIntent,
        requiredRoles,
        contentMode: autoReviewContentMode,
        ...(autoReviewContentMode === "documentary_visual_explainer"
          ? {
              creationInputs: {
                topic: documentaryVisualExplainerTopic.trim() || null,
                researchContext:
                  documentaryVisualExplainerResearchScope
                    .trim()
                    .slice(0, 500) || null,
                knowledgeFormats: documentaryVisualExplainerFormats,
                knowledgeDomains: documentaryVisualExplainerDomains,
                mascot: documentaryMascotName,
              },
            }
          : autoReviewContentMode === "visual_entertainment"
            ? {
                creationInputs: {
                  topic:
                    (visualIdeaSelection?.topic ??
                      visualEntertainmentStoryTopic.trim()) || null,
                  creativeFormats:
                    visualIdeaSelection?.creativeFormats ??
                    visualEntertainmentSelectedFormats,
                  narrativeDynamics:
                    visualIdeaSelection?.narrativeDynamics ??
                    visualEntertainmentSelectedDynamics,
                  additionalGuidance:
                    visualEntertainmentAdditionalGuidance.trim().slice(0, 3000) ||
                    null,
                  selectedIdeaGuidance:
                    (visualIdeaSelection?.generatedIdeaGuidance ??
                      visualEntertainmentGeneratedIdeaGuidance.trim()).slice(0, 3000) ||
                    null,
                },
              }
          : {}),
        ...(creationIntent === "auto_review_video" || creationIntent === "video"
          ? { hookIntensity, ...(hookConceptCount === 5 ? { hookConceptCount: 5 as const } : {}) }
          : {}),
        productDemoMode: autoReviewProductDemoMode,
        ...(autoReviewVisualStyle !== "auto"
          ? { visualStyle: autoReviewVisualStyle }
          : {}),
        ...(autoReviewContentMode === "tips_knowledge_commerce"
          ? { tipsKnowledge: autoReviewTipsKnowledgeConfig }
          : {}),
        ...(["tips_knowledge_commerce", "documentary_visual_explainer"].includes(autoReviewContentMode) &&
        typeof autoStoryboardOverrides.targetAudience === "string" &&
        autoStoryboardOverrides.targetAudience.trim()
          ? { targetAudience: autoStoryboardOverrides.targetAudience.trim() }
          : {}),
        ...(!["visual_entertainment", "documentary_visual_explainer"].includes(autoReviewContentMode) && autoReviewFormat
          ? { reviewFormat: autoReviewFormat }
          : {}),
        ...(!["visual_entertainment", "documentary_visual_explainer"].includes(autoReviewContentMode) && autoReviewTone
          ? { reviewTone: autoReviewTone }
          : {}),
        ...(emotionalDirectionForAnchors
          ? { emotionalDirection: emotionalDirectionForAnchors }
          : {}),
        ...(!["visual_entertainment", "documentary_visual_explainer"].includes(autoReviewContentMode) &&
        effectiveAutoReviewStorytellingStructure
          ? { storytellingStructure: effectiveAutoReviewStorytellingStructure }
          : {}),
        ...(creativePresetsForContentMode.length > 0
          ? { creativePresets: creativePresetsForContentMode }
          : {}),
        excludePromotionalContent: autoReviewExcludePromotionalContent,
        characterMode: autoReviewCharacterMode,
        characterBrief: autoReviewCharacterBrief.summary,
        characterPreset: autoReviewCharacterBrief,
        lockPolicy: {
          mode: "strict_reference_anchor_lock",
          bindingPolicy:
            "user_selected_anchor_images_and_character_choices_are_generation_truth",
          product: isProductlessAutoReview
            ? "not_applicable_no_marketplace_product"
            : "preserve_exact_visible_product_identity",
          character:
            autoReviewCharacterMode === "uploaded_reference"
              ? "preserve_same_person_identity_across_all_shots"
              : autoReviewCharacterMode === "described_character"
                ? "preserve_selected_character_brief_without_inventing_a_different_demographic"
                : autoReviewCharacterMode === "hands_only"
                  ? "hands_only_or_non_face_body_framing_no_recurring_face"
                  : "not_required_product_only",
          environment: environmentAnchorUrl
            ? "preserve_selected_environment_as_scene_truth"
            : "not_required_for_auto_product_review",
          multiViewReferenceSheet:
            "A single uploaded image may contain multiple views or panels of the same product, person, or environment. Treat every panel in that one file as reference evidence for the same subject, not as separate variants.",
          allowSingleFileMultiViewSheet: true,
          requireSameSubjectAcrossMultiViewPanels: true,
          allowProductRecolorOrShapeChange: false,
          ...(autoReviewVisualStyle !== "auto"
            ? {
                visualStyleScope: "scene_lighting_surrounding_graphics_only",
                allowVisualStyleToAlterProduct: false,
                preserveProductScaleAndPackaging: true,
                keepEffectsOffProduct: true,
              }
            : {}),
          allowFaceMorphingBetweenShots: false,
          allowEnvironmentReplacement: false,
          auditMetadataRequired: true,
        },
        ...(!isProductlessAutoReview
          ? { productImageUrl: resolvedProductAnchorImageUrl }
          : {}),
        productImageId:
          resolvedProductAnchorImage?.removableId ||
          resolvedProductAnchorImage?.id ||
          null,
        productImageRef,
        productImageSource: resolvedProductAnchorImage?.source || null,
        productImageSourceUrl: resolvedProductAnchorImage?.sourceUrl || null,
        productImageStorageKey: resolvedProductAnchorImage?.storageKey || null,
        productImageHash: resolvedProductAnchorImage?.hash || null,
        productImageIndex: resolvedProductAnchorImage?.index ?? null,
        characterImageUrl: characterAnchorUrl || null,
        characterImageRef: characterRef,
        characterImageSource: characterAnchor?.source ?? null,
        characterImageUploadKey: characterAnchor?.uploadKey ?? null,
        characterImageHash: characterAnchor?.hash ?? null,
        characterImageFileName: characterAnchor?.fileName ?? null,
        characterImageFileType: characterAnchor?.fileType ?? null,
        characterImageFileSizeBytes: characterAnchor?.fileSizeBytes ?? null,
        environmentImageUrl: environmentAnchorUrl || null,
        environmentImageRef: environmentRef,
        environmentImageSource: environmentAnchor?.source ?? null,
        environmentImageUploadKey: environmentAnchor?.uploadKey ?? null,
        environmentImageHash: environmentAnchor?.hash ?? null,
        environmentImageFileName: environmentAnchor?.fileName ?? null,
        environmentImageFileType: environmentAnchor?.fileType ?? null,
        environmentImageFileSizeBytes: environmentAnchor?.fileSizeBytes ?? null,
        auditMetadata: {
          product: {
            source: resolvedProductAnchorImage?.source || null,
            sourceUrl: resolvedProductAnchorImage?.sourceUrl || null,
            storageKey: resolvedProductAnchorImage?.storageKey || null,
            hash: resolvedProductAnchorImage?.hash || null,
            id:
              resolvedProductAnchorImage?.removableId ||
              resolvedProductAnchorImage?.id ||
              null,
            index: resolvedProductAnchorImage?.index ?? null,
            referenceFormat: "single_image_or_single_file_multi_view_sheet",
            multiViewSheetAllowed: true,
            dimensions: resolvedProductAnchorImageDimensions ?? null,
          },
          character: {
            mode: autoReviewCharacterMode,
            brief: autoReviewCharacterBrief,
            source: characterAnchor?.source || null,
            sourceRef: characterRef,
            uploadKey: characterAnchor?.uploadKey || null,
            hash: characterAnchor?.hash || null,
            fileName: characterAnchor?.fileName || null,
            fileType: characterAnchor?.fileType || null,
            fileSizeBytes: characterAnchor?.fileSizeBytes ?? null,
            referenceFormat: characterAnchorUrl
              ? "single_image_or_single_file_multi_view_sheet"
              : "choice_preset_brief",
            multiViewSheetAllowed: true,
          },
          environment: {
            source: environmentAnchor?.source || null,
            sourceRef: environmentRef,
            uploadKey: environmentAnchor?.uploadKey || null,
            hash: environmentAnchor?.hash || null,
            fileName: environmentAnchor?.fileName || null,
            fileType: environmentAnchor?.fileType || null,
            fileSizeBytes: environmentAnchor?.fileSizeBytes ?? null,
            referenceFormat: environmentAnchorUrl
              ? "single_image_or_single_file_multi_view_sheet"
              : "not_required",
            multiViewSheetAllowed: true,
          },
        },
        fileEvidence: {
          productImage: {
            url: resolvedProductAnchorImageUrl,
            source: resolvedProductAnchorImage?.source || null,
            sourceUrl: resolvedProductAnchorImage?.sourceUrl || null,
            storageKey: resolvedProductAnchorImage?.storageKey || null,
            hash: resolvedProductAnchorImage?.hash || null,
            id:
              resolvedProductAnchorImage?.removableId ||
              resolvedProductAnchorImage?.id ||
              null,
            index: resolvedProductAnchorImage?.index ?? null,
            dimensions: resolvedProductAnchorImageDimensions ?? null,
            multiViewSheetAllowed: true,
          },
          characterImage: characterAnchorUrl
            ? {
                url: characterAnchorUrl,
                source: characterAnchor?.source || null,
                sourceRef: characterRef,
                uploadKey: characterAnchor?.uploadKey || null,
                hash: characterAnchor?.hash || null,
                fileName: characterAnchor?.fileName || null,
                fileType: characterAnchor?.fileType || null,
                fileSizeBytes: characterAnchor?.fileSizeBytes ?? null,
                multiViewSheetAllowed: true,
              }
            : null,
          environmentImage: environmentAnchorUrl
            ? {
                url: environmentAnchorUrl,
                source: environmentAnchor?.source || null,
                sourceRef: environmentRef,
                uploadKey: environmentAnchor?.uploadKey || null,
                hash: environmentAnchor?.hash || null,
                fileName: environmentAnchor?.fileName || null,
                fileType: environmentAnchor?.fileType || null,
                fileSizeBytes: environmentAnchor?.fileSizeBytes ?? null,
                multiViewSheetAllowed: true,
              }
            : null,
        },
        sourceRefs,
        // Feature 136 (section 02, §5.1) — additive; omitted entirely when
        // no angle images are selected (back-compat, router field optional).
        ...(autoReviewProductAngleLabels.length > 0
          ? { productAngleImages: autoReviewProductAngleLabels }
          : {}),
        // Marketplace two-character-conversation feature (planning/
        // marketplace-two-character-conversation/plan.md §3.6) — omitted
        // entirely when the user never touches the duration selector, so
        // the STAGED pipeline's implicit 10s default stays byte-identical.
        ...(autoReviewShotDurationSeconds
          ? { shotDurationSeconds: autoReviewShotDurationSeconds }
          : {}),
        // Marketplace flexible-shots-and-creation-casting (planning/
        // marketplace-flexible-shots-and-creation-casting/plan.md, W1/W3) —
        // STAGED-only. Keep five shots as the default; "auto" remains a
        // separate planner-selected option.
        shotCount: autoReviewStagedShotCount ?? 4,
        // Story/skill LLM. Omitted when left on "แนะนำ (อัตโนมัติ)", which is
        // what lets the server resolve from the curated recommended set.
        ...(typeof autoStoryboardOverrides.storyPlanningModel === "string" &&
        autoStoryboardOverrides.storyPlanningModel.trim()
          ? { storyPlanningModel: autoStoryboardOverrides.storyPlanningModel.trim() }
          : {}),
      };
    },
    [
      hookIntensity,
      hookConceptCount,
      autoReviewCharacterBrief,
      autoReviewCharacterMode,
      creativePresetsForContentMode,
      autoReviewExcludePromotionalContent,
      autoReviewProductAngleLabels,
      autoReviewShotDurationSeconds,
      autoReviewStagedShotCount,
      autoReviewStorytellingStructure,
      effectiveAutoReviewStorytellingStructure,
      autoReviewTone,
      autoReviewEmotionalDirection,
      autoReviewContentMode,
      documentaryMascotName,
      documentaryVisualExplainerDomains,
      documentaryVisualExplainerFormats,
      documentaryVisualExplainerResearchScope,
      documentaryVisualExplainerTopic,
      visualEntertainmentAdditionalGuidance,
      visualEntertainmentGeneratedIdeaGuidance,
      visualEntertainmentSelectedDynamics,
      visualEntertainmentSelectedFormats,
      visualEntertainmentStoryTopic,
      autoReviewProductDemoMode,
      autoReviewVisualStyle,
      autoReviewTipsKnowledgeConfig,
      autoReviewFormat,
      autoStoryboardOverrides,
      characterAnchor,
      characterAnchorUrl,
      environmentAnchor,
      environmentAnchorUrl,
      isProductlessAutoReview,
      resolvedProductAnchorImage,
      resolvedProductAnchorImageDimensions,
      resolvedProductAnchorImageUrl,
    ]
  );

  // Marketplace flexible-shots-and-creation-casting (planning/marketplace-
  // flexible-shots-and-creation-casting/plan.md, W2/W3) — the hyperframes
  // run-start twin threads `characterCast` through `overrides.characterCast`
  // (added to `HyperframesAutoPlanOverrideInputSchema` in W2), never through
  // `referenceAnchors` — that field only exists on the legacy top-level
  // mutation input. Deliberately NOT folded into `autoStoryboardOverrides`
  // state itself so resetting plan overrides never silently drops a cast the
  // user explicitly picked.
  async function startAutoStoryboardReview(
    additionalIdeaGuidance?: string,
    selectedStoryIdea?:
      | VisualEntertainmentGeneratedIdea
      | DocumentaryVisualExplainerGeneratedIdea
  ) {
    if (!productId || !autoStoryboardPlan) return;
    if (
      autoStoryboardPlanQuery.isFetching &&
      autoStoryboardPlanRefreshingForOverrides
    ) {
      toast.info(hyperframesCopy.autoPlanUpdating);
      return;
    }
    if (!isProductlessAutoReview && !resolvedProductAnchorImageUrl) {
      toast.error(
        "Missing product anchor URL. กรุณาเลือก Hero/Product image ก่อนเริ่ม Auto Storyboard Review"
      );
      return;
    }
    if (
      !["visual_entertainment", "documentary_visual_explainer"].includes(autoReviewContentMode) &&
      autoReviewFormat === "drama_tie_in"
    ) {
      if (
        autoReviewCharacterMode !== "uploaded_reference" ||
        !autoReviewHasTieInLeadCast
      ) {
        toast.error(
          "ละคร Tie-in ต้องเลือกนักแสดงและกำหนดบทบาท host กับ guest ในส่วน Character / Presenter ก่อนเริ่ม เพื่อให้ระบบผูกบทพูดกับคนในภาพได้ถูกต้อง"
        );
        return;
      }
    }
    if (
      autoReviewCharacterMode === "uploaded_reference" &&
      !characterAnchorUrl &&
      // Drama Series cast members ARE the character reference — each carries
      // its own portrait URL/assetId that the server seeds into the run's
      // manifest. Blocking here when cast is picked (field incident
      // 2026-07-30: "Missing character/person reference" toast with 2 VD
      // characters already selected) forced a redundant manual upload.
      autoReviewCharacterCastPayload.length === 0
    ) {
      toast.error(
        "Missing character/person reference. กรุณาอัปโหลดรูปตัวแบบ เลือกตัวละครจาก Drama Series หรือเลือก Hands-only/Product-only ก่อนเริ่ม"
      );
      return;
    }
    if (
      selectedAutoStoryboardImageModelProviderKey &&
      selectedAutoStoryboardVideoModelProviderKey &&
      selectedAutoStoryboardImageModelProviderKey !==
        selectedAutoStoryboardVideoModelProviderKey
    ) {
      toast.error(
        "โมเดลภาพและโมเดลวิดีโอใช้ MCP คนละ provider กรุณาเลือก provider เดียวกัน หรือใช้ API model อย่างใดอย่างหนึ่ง"
      );
      return;
    }
    const transportMetadata = buildAutoReviewTransportMetadata(
      autoStoryboardSelectedImageModel,
      autoStoryboardSelectedVideoModel
    );
    if (
      (selectedAutoStoryboardImageModelTransport.transport === "mcp" ||
        selectedAutoStoryboardVideoModelTransport.transport === "mcp") &&
      !transportMetadata?.connectionId
    ) {
      toast.error("กรุณาเลือก MCP account สำหรับโมเดลนี้ก่อนเริ่มงาน");
      return;
    }
    const visualEntertainmentSelectedStoryIdea =
      selectedStoryIdea && "storySpark" in selectedStoryIdea
        ? selectedStoryIdea
        : undefined;
    const documentarySelectedStoryIdea =
      selectedStoryIdea && "knowledgeFormat" in selectedStoryIdea
        ? selectedStoryIdea
        : undefined;
    const selectedStoryIdeaValues = visualEntertainmentSelectedStoryIdea
      ? getVisualEntertainmentIdeaSelection(
          visualEntertainmentSelectedStoryIdea,
          isThaiLocale
        )
      : undefined;
    const selectedVisualEntertainmentIdea =
      isAutoReviewJobSetupRoute &&
      ((autoReviewContentMode === "visual_entertainment" &&
        (Boolean(visualEntertainmentSelectedStoryIdea) ||
          Boolean(visualEntertainmentSelectedIdeaId))) ||
        (autoReviewContentMode === "documentary_visual_explainer" &&
          (Boolean(documentarySelectedStoryIdea) ||
            Boolean(documentaryVisualExplainerSelectedIdeaId))));
    if (
      !selectedVisualEntertainmentIdea &&
      autoStoryboardPlan.primaryAction.actionId ===
        "resume_auto_storyboard_review" &&
      autoStoryboardPlan.activeRunId
    ) {
      const confirmed = await confirm({
        title: "พบ Auto Storyboard Review run เดิมที่ยังต่อได้",
        description: "ยืนยันว่าต้องการดำเนินต่อจาก run เดิมนี้?",
      });
      if (!confirmed) return;
      setAutoReviewLaunchMode("auto_storyboard_review");
      autoStoryboardStartAttemptRef.current += 1;
      setOptimisticAutoStoryboardStart(true);
      setShowAutoReviewRuns(true);
      setShowAutoReviewHistory(false);
      setCollapsedAutoReviewRunIds(previous => {
        const next = new Set(previous);
        next.delete(autoStoryboardPlan.activeRunId ?? "");
        return next;
      });
      setSuppressedAutoReviewRunIds(previous => {
        const next = new Set(previous);
        next.delete(autoStoryboardPlan.activeRunId ?? "");
        return next;
      });
      const startAttemptKey = Date.now().toString(36);
      startAutoStoryboardReviewMutation.mutate({
        productId,
        expectedPlanHash: autoStoryboardPlan.planHash,
        idempotencyKey: socialGrowthContext
          ? `social-growth:${socialGrowthContext.dailyActionId}`
          : `hf-auto-resume:${autoStoryboardPlan.planHash}:${startAttemptKey}`,
        ...(socialGrowthContext ? { socialGrowthContext } : {}),
        generateVideo: autoReviewGenerateVideo,
        overrides: autoStoryboardOverridesWithCast,
        ...(isAutoReviewJobSetupRoute
          ? { workflowMode: "job_workbench" as const }
          : {}),
        transportMetadata,
        referenceAnchors: buildAutoReviewReferenceAnchors("auto_review_video"),
      });
      return;
    }
    const tipsTopicCount = 3;
    const confirmed = await confirm({
      title: isAutoReviewJobSetupRoute
        ? autoReviewContentMode === "tips_knowledge_commerce"
          ? `เริ่มสร้างหัวข้อ Tips & Knowledge ${tipsTopicCount} แบบ?`
          : autoReviewContentMode === "documentary_visual_explainer"
            ? documentarySelectedStoryIdea
              ? "ยืนยันใช้ไอเดียสารคดีนี้และสร้างภาพอธิบายต่อ?"
              : "ค้นคว้าและเสนอไอเดีย Documentary & Visual Explainer 3 แบบ?"
          : autoReviewContentMode === "visual_entertainment"
            ? selectedVisualEntertainmentIdea
              ? "ยืนยันใช้ไอเดียนี้และร่างเรื่องต่อ?"
              : "เริ่มสร้างไอเดีย Visual Entertainment 3 แบบ?"
            : autoReviewContentMode === "product_inspired"
            ? "เริ่มสร้างไอเดีย Content 3 แบบ?"
            : "เริ่มสร้างไอเดียรีวิว 3 แบบ?"
        : "ยืนยันเริ่ม Auto Storyboard Review ใหม่?",
      description: isAutoReviewJobSetupRoute
        ? autoReviewContentMode === "tips_knowledge_commerce"
          ? `ระบบจะคิดหัวข้อความรู้ที่สัมพันธ์กับสินค้าที่เลือก ${tipsTopicCount} แบบ คุณเลือกหัวข้อก่อนสร้าง Storyboard ขั้นตอนนี้ยังไม่สร้างภาพหรือวิดีโอ`
          : autoReviewContentMode === "documentary_visual_explainer"
            ? documentarySelectedStoryIdea ||
              documentaryVisualExplainerSelectedIdeaId
              ? "ระบบจะยึดข้อมูลและแหล่งอ้างอิงของไอเดียที่เลือก แล้วสร้าง Storyboard โดยใช้ภาพอธิบายเป็นหลักและมี mascot ตัวเล็กไม่มีบทพูดคอยชี้ภาพ"
              : "ระบบจะค้นคว้าหัวข้อจาก Knowledge Format ที่เลือกและแสดงแหล่งอ้างอิงก่อนเริ่มสร้าง Storyboard"
          : autoReviewContentMode === "visual_entertainment"
            ? selectedVisualEntertainmentIdea
              ? "ระบบจะใช้ไอเดียนี้เป็นเรื่องหลัก แล้วทำงานต่ออัตโนมัติจนได้ภาพ Storyboard และ Prompt วิดีโอครบทุกช็อต โดยหยุดก่อนสร้างคลิปจริง"
              : "ระบบจะคิดเรื่องสั้นและเหตุการณ์ภาพยนตร์ที่ดึงดูด โดยเลือกภาพ เสียง และวิธีเล่าให้เหมาะกับตัวละครและเรื่อง ไม่บังคับรีวิวหรือพูดขาย ขั้นตอนนี้ยังไม่สร้างภาพหรือวิดีโอ"
            : autoReviewContentMode === "product_inspired"
            ? "ระบบจะใช้หมวดสินค้าเป็นแรงบันดาลใจเพื่อร่างไอเดีย Content 3 แบบ โดยไม่บังคับให้รีวิวหรือแสดงสินค้าในทุกฉาก ขั้นตอนนี้ยังไม่สร้างภาพหรือวิดีโอ"
            : "ระบบจะอ่านข้อมูลสินค้าและ Product brief เพื่อร่างไอเดียรีวิว 3 แบบใน Job Workbench ขั้นตอนนี้ยังไม่สร้างภาพหรือวิดีโอ คุณจะเลือกแนวทาง ตรวจและแก้ Storyboard ก่อนยืนยันสร้างสื่อได้"
        : "ระบบจะสร้าง run ใหม่จาก Hero/Product image ปัจจุบัน และซ่อน error จาก run เก่าไว้ระหว่างรอสถานะล่าสุด",
    });
    if (!confirmed) return;
    const startAttemptKey = Date.now().toString(36);
    setConceptSelectionRunId("");
    setAutoReviewLaunchMode("auto_storyboard_review");
    autoStoryboardStartAttemptRef.current += 1;
    setOptimisticAutoStoryboardStart(true);
    setShowAutoReviewRuns(true);
    setShowAutoReviewHistory(false);
    setCollapsedAutoReviewRunIds(new Set());
    setCollapsedAutoReviewPanelIds(new Set());
    setSuppressedAutoReviewRunIds(previous => {
      const next = new Set(previous);
      for (const run of autoReviewRunItems) {
        if (!isAutoReviewRunBlockingStart(run)) {
          for (const key of autoReviewRunIdentityKeys(run)) next.add(key);
        }
      }
      return next;
    });
    toast.info(
      isAutoReviewJobSetupRoute
        ? selectedVisualEntertainmentIdea
          ? "กำลังใช้ไอเดียที่เลือก ทำ Storyboard และ Prompt วิดีโอต่ออัตโนมัติ"
          : "กำลังร่างไอเดีย 3 แบบ หน้านี้จะยังไม่เปลี่ยนจนกว่าคุณจะเลือกและยืนยันไอเดีย"
        : "ส่งคำสั่งเริ่ม Auto Storyboard Review แล้ว กำลังรอ backend สร้าง run ใหม่"
    );
    void autoReviewRuns.refetch();
    const selectedDocumentaryMascot = autoReviewCharacterCastPayload.find(
      member => member.characterName === documentaryMascotName
    );
    const submittedIdeaGuidance =
      autoReviewContentMode === "documentary_visual_explainer"
        ? [
            documentarySelectedStoryIdea
              ? buildDocumentaryIdeaGuidance(
                  documentarySelectedStoryIdea,
                  documentaryMascotName,
                  isThaiLocale,
                  selectedDocumentaryMascot?.descriptor,
                  documentaryVisualExplainerResearchScope
                )
              : documentaryVisualExplainerSelectedIdeaGuidance,
            additionalIdeaGuidance?.trim(),
            !documentarySelectedStoryIdea && documentaryVisualExplainerTopic.trim()
              ? `User topic/question: ${documentaryVisualExplainerTopic.trim()}`
              : "",
            !documentarySelectedStoryIdea && documentaryVisualExplainerResearchScope.trim()
              ? `Research context: ${documentaryVisualExplainerResearchScope.trim().slice(0, 500)}`
              : "",
          ]
            .filter(Boolean)
            .join("\n\n")
            .slice(0, 4000)
        : buildAutoReviewIdeaGuidance({
      additionalIdeaGuidance,
      contentMode: autoReviewContentMode,
      topic:
        selectedStoryIdeaValues?.topic ?? visualEntertainmentStoryTopic,
      creativeFormats:
        selectedStoryIdeaValues?.creativeFormats ??
        visualEntertainmentSelectedFormats,
      narrativeDynamics:
        selectedStoryIdeaValues?.narrativeDynamics ??
        visualEntertainmentSelectedDynamics,
      additionalCreativeGuidance: visualEntertainmentAdditionalGuidance,
      generatedIdeaGuidance:
        selectedStoryIdeaValues?.generatedIdeaGuidance ??
        visualEntertainmentGeneratedIdeaGuidance,
    });
    startAutoStoryboardReviewMutation.mutate({
      productId,
      expectedPlanHash: autoStoryboardPlan.planHash,
      idempotencyKey: socialGrowthContext
        ? `social-growth:${socialGrowthContext.dailyActionId}`
        : `hf-auto-start:${autoStoryboardPlan.planHash}:${startAttemptKey}`,
      ...(socialGrowthContext ? { socialGrowthContext } : {}),
      generateVideo: selectedVisualEntertainmentIdea
        ? false
        : autoReviewGenerateVideo,
      ...(creativeMode !== "legacy" ? { creativeDirection: {
        enabled: true as const,
        mode: creativeMode,
        ...(creativeFormat !== "auto" ? { format: creativeFormat } : {}),
      } } : {}),
      ...(hybridShotsEnabled ? { hybridShotPlanning: true } : {}),
      ...(allowBasicVideoFallback ? { allowBasicVideoFallback: true } : {}),
      overrides: autoStoryboardOverridesWithCast,
      summaryLanguage: autoReviewLanguagePlan.summaryLanguage,
      dialogueLanguage: autoReviewLanguagePlan.dialogueLanguage,
      promptLanguage: autoReviewLanguagePlan.promptLanguage,
      ...(isAutoReviewJobSetupRoute && submittedIdeaGuidance
        ? { additionalIdeaGuidance: submittedIdeaGuidance }
        : {}),
      ...(selectedVisualEntertainmentIdea
        ? { useSelectedVisualEntertainmentIdea: true }
        : {}),
      ...(isAutoReviewJobSetupRoute
        ? { workflowMode: "job_workbench" as const }
        : {}),
      transportMetadata,
      referenceAnchors: buildAutoReviewReferenceAnchors(
        "auto_review_video",
        selectedStoryIdeaValues
      ),
    });
  }

  const startAutoReview = useCallback(
    (action: AutoReviewStartAction) => {
      // Product Detail is the scope/asset surface. All new Auto Review work
      // must enter the dedicated Job Workbench so the run is created with
      // staged checkpoints and the 9-shot board instead of the legacy
      // fire-and-forget pipeline.
      if (!isAutoReviewJobSetupRoute) {
        setLocation(
          `/marketplace/auto-review/new/${encodeURIComponent(productId)}${socialGrowthActionId ? `?socialGrowthActionId=${encodeURIComponent(socialGrowthActionId)}` : ""}`
        );
        toast.info(
          "เปิด Job Workbench แล้ว กรุณาตรวจ Prompt และผลลัพธ์รายช็อตก่อนใช้เครดิต"
        );
        return;
      }
      if (activeAutoReviewRun) {
        toast.error(
          "มีงาน Auto Review ที่ยังไม่จบอยู่แล้ว กรุณาเช็กสถานะ/ซ่อม/ยกเลิกงานเดิมก่อนเริ่มงานใหม่ | Existing run is still active."
        );
        return;
      }
      if (!isProductlessAutoReview && !resolvedProductAnchorImageUrl) {
        toast.error(
          "Missing product anchor URL. กรุณาเลือกภาพสินค้าที่จะใช้เป็น Anchor ก่อนเริ่ม | Product anchor image is required to start."
        );
        return;
      }
      if (
        autoReviewCharacterMode === "uploaded_reference" &&
        !hasCharacterReference
      ) {
        toast.error(
          "Missing character/person anchor URL. กรุณาอัปโหลดรูปตัวแบบ เลือกตัวละครจาก Drama Series หรือเลือกโหมด Hands-only/Product-only ก่อนเริ่ม"
        );
        return;
      }

      const requestedOutputMode: AutoReviewOutputMode =
        action === "storyboard" ? "storyboard_images" : "full_video";
      const requestedFrameStrategy: AutoReviewFrameStrategy =
        autoReviewFrameStrategy;
      const selectedAudioStrategy: AutoReviewAudioStrategy =
        autoReviewAudioStrategy === "auto"
          ? "native_video_audio"
          : autoReviewAudioStrategy;
      const requestedAudioStrategy: AutoReviewAudioStrategy =
        selectedAudioStrategy;
      const referenceAnchors = buildAutoReviewReferenceAnchors(action);
      const transportMetadata =
        buildAutoReviewTransportMetadata(autoReviewImageModel);
      if (
        selectedStandardImageModelTransport.transport === "mcp" &&
        !transportMetadata?.connectionId
      ) {
        toast.error("กรุณาเลือก MCP account สำหรับโมเดลนี้ก่อนเริ่มงาน");
        return;
      }

      setAutoReviewOutputMode(requestedOutputMode);
      setAutoReviewFrameStrategy(requestedFrameStrategy);
      setAutoReviewAudioStrategy(requestedAudioStrategy);
      setPendingAutoReviewAction(action);
      setShowAutoReviewRuns(true);
      setShowAutoReviewHistory(false);
      setCollapsedAutoReviewRunIds(new Set());
      setCollapsedAutoReviewPanelIds(new Set());
      setSuppressedAutoReviewRunIds(
        new Set(
          autoReviewRunItems
            .flatMap(run => autoReviewRunIdentityKeys(run))
            .filter(Boolean)
        )
      );
      const trimmedVisionQaModel = autoReviewVisionQaModel.trim();
      startAutoReviewMutation.mutate({
        productId,
        ...(socialGrowthContext
          ? {
              socialGrowthContext,
              idempotencyKey: `social-growth:${socialGrowthContext.dailyActionId}`,
            }
          : {}),
        creationIntent: action,
        generateVideo: autoReviewGenerateVideo,
        ...(hybridShotsEnabled && requestedFrameStrategy === "sequential_shot_storyboard" ? { hybridShotPlanning: true } : {}),
        ...(allowBasicVideoFallback ? { allowBasicVideoFallback: true } : {}),
        ...(creativeMode !== "legacy" && requestedFrameStrategy === "sequential_shot_storyboard"
          ? { creativeDirection: {
              enabled: true as const,
              mode: creativeMode,
              ...(creativeFormat !== "auto" ? { format: creativeFormat } : {}),
            } }
          : {}),
        outputMode: requestedOutputMode,
        frameStrategy: requestedFrameStrategy,
        audioStrategy: requestedAudioStrategy,
        shotCount: autoReviewShotCount,
        overlayTextMode: autoReviewOverlayTextMode,
        imageModel: autoReviewImageModel,
        visionQaModel: trimmedVisionQaModel || undefined,
        summaryLanguage: autoReviewLanguagePlan.summaryLanguage,
        dialogueLanguage: autoReviewLanguagePlan.dialogueLanguage,
        promptLanguage: autoReviewLanguagePlan.promptLanguage,
        // Feature: Standard Order credit-cap selector. "" (no selection)
        // omits the key entirely — byte-identical to today's payload for
        // every caller that never touches the new selector; the server's
        // own "balanced" default policy still applies.
        qualityMode: autoReviewQualityMode || undefined,
        transportMetadata,
        referenceAnchors,
        motionDirection: autoReviewMotionDirection.trim()
          ? autoReviewMotionDirection.trim().slice(0, 2000)
          : undefined,
        characterPresenceMode:
          autoReviewCharacterPresenceMode !== "auto"
            ? autoReviewCharacterPresenceMode
            : undefined,
        // Marketplace flexible-shots-and-creation-casting (planning/
        // marketplace-flexible-shots-and-creation-casting/plan.md, W2/W3) —
        // top-level field, same convention as `characterPresenceMode`/
        // `motionDirection` above. Omitted when no cast was picked.
        characterCast:
          autoReviewCharacterCastPayload.length > 0
            ? autoReviewCharacterCastPayload
            : undefined,
      });
    },
    [
      activeAutoReviewRun,
      autoReviewAudioStrategy,
      autoReviewEmotionalDirection,
      autoReviewFormat,
      autoReviewCharacterCastPayload,
      autoReviewFrameStrategy,
      autoReviewImageModel,
      autoReviewLanguagePlan,
      autoReviewMotionDirection,
      autoReviewCharacterPresenceMode,
      autoReviewQualityMode,
      creativeMode,
      hybridShotsEnabled,
      allowBasicVideoFallback,
      creativeFormat,
      autoReviewVisionQaModel,
      autoReviewOverlayTextMode,
      autoReviewRunItems,
      autoReviewShotCount,
      autoReviewCharacterMode,
      buildAutoReviewTransportMetadata,
      buildAutoReviewReferenceAnchors,
      characterAnchorUrl,
      isAutoReviewJobSetupRoute,
      productId,
      resolvedProductAnchorImageUrl,
      selectedStandardImageModelTransport.transport,
      setLocation,
      startAutoReviewMutation,
    ]
  );

  const requestFreshVisualEntertainmentIdeas = useCallback(() => {
    const requestId = `${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 14)}`;
    generateVisualEntertainmentIdeasMutation.mutate({
      ...(productId && !isProductlessAutoReview ? { productId } : {}),
      requestId,
      variationSeed: requestId,
      language: autoReviewLanguagePlan.summaryLanguage,
      topic: visualEntertainmentStoryTopic.trim(),
      creativeFormats: visualEntertainmentSelectedFormats,
      availableCreativeFormats: [...VISUAL_ENTERTAINMENT_CREATIVE_FORMATS],
      narrativeDynamics: visualEntertainmentSelectedDynamics,
      availableNarrativeDynamics: [...VISUAL_ENTERTAINMENT_NARRATIVE_DYNAMICS],
      additionalGuidance: [
        autoReviewVisualStyle !== "auto"
          ? `Selected visual style: ${marketplaceAutoReviewVisualStyleLabel(autoReviewVisualStyle, autoReviewLanguagePlan.summaryLanguage)}. ${marketplaceAutoReviewVisualStyleStoryDirective(autoReviewVisualStyle, autoReviewLanguagePlan.summaryLanguage)}`
          : "",
        visualEntertainmentAdditionalGuidance.trim(),
        visualEntertainmentGeneratedIdeaGuidance.trim(),
      ]
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 3000),
      priorIdeaTitles: visualEntertainmentIdeaHistory.slice(-24),
      characters: autoReviewCharacterCastPayload.map(member => ({
        characterName: member.characterName,
        ...(member.characterRole ? { characterRole: member.characterRole } : {}),
        ...(member.descriptor ? { descriptor: member.descriptor } : {}),
      })),
    });
  }, [
    autoReviewCharacterCastPayload,
    autoReviewLanguagePlan.summaryLanguage,
    autoReviewVisualStyle,
    generateVisualEntertainmentIdeasMutation,
    isProductlessAutoReview,
    productId,
    visualEntertainmentAdditionalGuidance,
    visualEntertainmentGeneratedIdeaGuidance,
    visualEntertainmentIdeaHistory,
    visualEntertainmentSelectedDynamics,
    visualEntertainmentSelectedFormats,
    visualEntertainmentStoryTopic,
  ]);

  const selectVisualEntertainmentIdea = useCallback(
    (idea: VisualEntertainmentGeneratedIdea) => {
      const selection = getVisualEntertainmentIdeaSelection(idea, isThaiLocale);

      setVisualEntertainmentStoryTopic(selection.topic);
      setVisualEntertainmentSelectedFormats(selection.creativeFormats);
      setVisualEntertainmentSelectedDynamics(selection.narrativeDynamics);
      setVisualEntertainmentGeneratedIdeaGuidance(
        selection.generatedIdeaGuidance
      );
      setVisualEntertainmentSelectedIdeaId(idea.ideaId);
      toast.success(
        isThaiLocale
          ? "เลือกไอเดียแล้ว โปรดยืนยันเพื่อสร้าง Storyboard และบทพูดต่อ"
          : "Story idea selected. Confirm to continue with its storyboard and dialogue."
      );
      void startAutoStoryboardReview(undefined, idea);
    },
    [isThaiLocale, startAutoStoryboardReview]
  );

  const requestFreshDocumentaryVisualExplainerIdeas = useCallback(() => {
    const requestId = `${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 14)}`;
    const selectedMascot = autoReviewCharacterCastPayload.find(
      member => member.characterName === documentaryMascotName
    );
    generateDocumentaryVisualExplainerIdeasMutation.mutate({
      requestId,
      language: autoReviewLanguagePlan.summaryLanguage,
      topic: documentaryVisualExplainerTopic.trim(),
      researchScope: documentaryVisualExplainerResearchScope.trim(),
      knowledgeFormats: documentaryVisualExplainerFormats,
      knowledgeDomains: documentaryVisualExplainerDomains,
      priorIdeaTitles: documentaryVisualExplainerIdeaHistory.slice(-24),
      mascot: selectedMascot
        ? {
            name: selectedMascot.characterName,
            ...(selectedMascot.descriptor
              ? { descriptor: selectedMascot.descriptor }
              : {}),
          }
        : null,
    });
  }, [
    autoReviewCharacterCastPayload,
    autoReviewLanguagePlan.summaryLanguage,
    documentaryMascotName,
    documentaryVisualExplainerDomains,
    documentaryVisualExplainerFormats,
    documentaryVisualExplainerIdeaHistory,
    documentaryVisualExplainerTopic,
    documentaryVisualExplainerResearchScope,
    generateDocumentaryVisualExplainerIdeasMutation,
  ]);

  const selectDocumentaryVisualExplainerIdea = useCallback(
    (idea: DocumentaryVisualExplainerGeneratedIdea) => {
      setDocumentaryVisualExplainerTopic(`${idea.title}\n\n${idea.summary}`.slice(0, 1200));
      setDocumentaryVisualExplainerResearchScope(idea.researchScope);
      setDocumentaryVisualExplainerFormats([idea.knowledgeFormat]);
      setDocumentaryVisualExplainerDomains([idea.knowledgeDomain]);
      setDocumentaryVisualExplainerSelectedIdeaGuidance(
        buildDocumentaryIdeaGuidance(
          idea,
          documentaryMascotName,
          isThaiLocale,
          autoReviewCharacterCastPayload.find(
            member => member.characterName === documentaryMascotName
          )?.descriptor,
          documentaryVisualExplainerResearchScope
        )
      );
      setDocumentaryVisualExplainerSelectedIdeaId(idea.ideaId);
      toast.success(
        isThaiLocale
          ? "เลือกไอเดียแล้ว ระบบจะยึดแหล่งอ้างอิงและภาพประกอบตามหัวข้อนี้"
          : "Idea selected. The storyboard will follow its sources and visual explanation."
      );
      void startAutoStoryboardReview(undefined, idea);
    },
    [
      autoReviewCharacterCastPayload,
      documentaryMascotName,
      documentaryVisualExplainerResearchScope,
      isThaiLocale,
      startAutoStoryboardReview,
    ]
  );

  // Feature 136 (section 11, §6.8) — multi-angle product reference picker +
  // capacity meter + evidence review. `autoReviewProductAngleLabels` /
  // `setAutoReviewProductAngleLabels` (section 02) stay the single source
  // of truth `buildAutoReviewReferenceAnchors` reads to emit
  // `productAngleImages[]`; this block only derives a
  // `Record<imageId, angleLabel>` view for the picker UI and the set of
  // selected image ids (checkbox state), so the payload is never
  // re-plumbed.
  const autoReviewProductAngleLabelsByImageId = useMemo(() => {
    const map: Record<string, SequentialAngleLabel | undefined> = {};
    for (const image of productImageOptions) {
      const entry = autoReviewProductAngleLabels.find(
        candidate => candidate.url === image.url
      );
      if (entry) map[image.id] = entry.angleLabel;
    }
    return map;
  }, [productImageOptions, autoReviewProductAngleLabels]);
  // Feature 136 (selection redesign, 2026-07-23) — enrollment is presence of
  // an entry in `autoReviewProductAngleLabels` (checkbox), never having a
  // label. `autoReviewProductAngleLabelsByImageId` only gets a key for
  // images that ARE enrolled (see loop above), so its key set IS the
  // selected-id set — reused here rather than re-derived.
  const autoReviewSelectedProductAngleImageIds = useMemo(
    () => new Set(Object.keys(autoReviewProductAngleLabelsByImageId)),
    [autoReviewProductAngleLabelsByImageId]
  );
  const buildAutoReviewProductAngleEntry = useCallback(
    (
      image: (typeof productImageOptions)[number],
      angleLabel: SequentialAngleLabel | undefined
    ): AutoReviewProductAngleImageEntry => ({
      url: image.url,
      ref: image.removableId
        ? `product-image:${image.removableId}`
        : `product-image-option:${image.id}`,
      hash: image.hash || null,
      storageKey: null,
      source: "marketplace_product_image",
      angleLabel,
    }),
    []
  );
  useEffect(() => {
    if (
      !productData ||
      !productId ||
      autoReviewAngleHydratedProductIdRef.current === productId
    ) {
      return;
    }
    const persistedEntries = productImageOptions
      .filter(image => image.autoReviewAngleSelected && !image.isHero)
      .map(image =>
        buildAutoReviewProductAngleEntry(
          image,
          image.autoReviewAngleLabel as SequentialAngleLabel | undefined
        )
      );
    setAutoReviewProductAngleLabels(persistedEntries);
    autoReviewAngleHydratedProductIdRef.current = productId;
  }, [
    productData,
    productId,
    productImageOptions,
    buildAutoReviewProductAngleEntry,
  ]);
  const handleAutoReviewAngleLabelChange = useCallback(
    async (imageId: string, label: SequentialAngleLabel | undefined) => {
      const image = productImageOptions.find(
        candidate => candidate.id === imageId
      );
      if (!image || !image.url) return;
      if (image.removableId) {
        try {
          await setProductImageAutoReviewAngleMutation.mutateAsync({
            productId,
            imageId: image.removableId,
            selected: true,
            angleLabel: label ?? null,
          });
        } catch {
          return;
        }
      }
      setAutoReviewProductAngleLabels(previous => {
        const next = previous.filter(entry => entry.url !== image.url);
        next.push(buildAutoReviewProductAngleEntry(image, label));
        return next;
      });
    },
    [
      productImageOptions,
      productId,
      buildAutoReviewProductAngleEntry,
      setProductImageAutoReviewAngleMutation,
    ]
  );
  // Feature 136 (selection redesign) — the checkbox overlay on the Product
  // Images grid. Adds/removes an entry with `angleLabel: undefined` (a
  // normal, unlabeled supporting angle); never called for the locked hero
  // anchor (the grid never renders a toggle for it).
  const toggleAutoReviewReferenceSelect = useCallback(
    async (imageId: string) => {
      const image = productImageOptions.find(
        candidate => candidate.id === imageId
      );
      if (!image || !image.url) return;
      if (
        resolvedProductAnchorImage &&
        resolvedProductAnchorImage.id === imageId
      ) {
        return;
      }
      const isSelected = autoReviewSelectedProductAngleImageIds.has(imageId);
      if (image.removableId) {
        try {
          await setProductImageAutoReviewAngleMutation.mutateAsync({
            productId,
            imageId: image.removableId,
            selected: !isSelected,
            angleLabel: null,
          });
        } catch {
          return;
        }
      }
      setAutoReviewProductAngleLabels(previous => {
        if (isSelected) {
          return previous.filter(entry => entry.url !== image.url);
        }
        return [
          ...previous,
          buildAutoReviewProductAngleEntry(image, undefined),
        ];
      });
    },
    [
      productImageOptions,
      resolvedProductAnchorImage,
      buildAutoReviewProductAngleEntry,
      autoReviewSelectedProductAngleImageIds,
      productId,
      setProductImageAutoReviewAngleMutation,
    ]
  );
  // Feature 136 (selection redesign) — only ENROLLED (checked) images ever
  // become angle entries; unchecked images must never phantom-populate the
  // capacity meter (the exact confusion this redesign fixes — the meter
  // used to show up to 8 candidate images as "attached" before any
  // checkbox was ever clicked).
  const autoReviewAngleSelectionEntries = useMemo(
    () =>
      buildSequentialAngleSelectionEntries({
        images: productImageOptions.filter(image =>
          autoReviewSelectedProductAngleImageIds.has(image.id)
        ),
        primaryImageId: resolvedProductAnchorImage?.id ?? null,
        angleLabels: autoReviewProductAngleLabelsByImageId,
      }),
    [
      productImageOptions,
      resolvedProductAnchorImage,
      autoReviewProductAngleLabelsByImageId,
      autoReviewSelectedProductAngleImageIds,
    ]
  );
  // `modelCap` always comes from the server (`referenceCapacity.modelCap`,
  // binding decision §3.2) — never the model registry.
  const autoReviewReferenceCapacityMeter = useMemo(
    () =>
      resolveSequentialCapacityMeter({
        modelCap: autoStoryboardReferenceCapacity?.modelCap ?? 0,
        entries: autoReviewAngleSelectionEntries,
        guardianReserved:
          autoReviewCharacterMode === "uploaded_reference" ||
          Boolean(characterAnchorUrl),
        environmentAttached: Boolean(environmentAnchorUrl),
      }),
    [
      autoStoryboardReferenceCapacity,
      autoReviewAngleSelectionEntries,
      autoReviewCharacterMode,
      characterAnchorUrl,
      environmentAnchorUrl,
    ]
  );
  const autoReviewGuardianState = useMemo(
    () =>
      projectSequentialGuardianState({
        planChildSubjectPolicy:
          autoStoryboardEvidencePreview?.childSubjectPolicy ?? null,
        characterReferenceAttached: Boolean(characterAnchorUrl),
      }),
    [autoStoryboardEvidencePreview, characterAnchorUrl]
  );

  if (!isProductlessAutoReview) {
    if (product.isLoading)
      return <main className="p-8">Loading product...</main>;
    if (!product.data) return <main className="p-8">Product not found</main>;
  }

  const panelAssets =
    panelTab === "history"
      ? historyAssets
      : panelTab === "library"
        ? libraryAssets
        : images.map(image => ({
            url: image.url,
            title: `${image.type ?? "product image"}`,
            mediaType: "image" as const,
            source: "Product images",
            createdAt: image.createdAt,
            metadata: { marketplaceProductImageId: image.id },
          }));
  const panelLoading =
    panelTab === "history"
      ? mediaHistory.isFetching
      : panelTab === "library"
        ? libraryItems.isFetching && libraryPanelItems.length === 0
        : false;
  const isUploadingProductImage =
    uploadMutation.isPending || addProductImageMutation.isPending;
  const autoReviewStartDisabled =
    startAutoReviewMutation.isPending ||
    Boolean(activeAutoReviewRun) ||
    !canStartAutoReview;
  const autoReviewActionItems = [
    {
      action: "storyboard" as const,
      label: "Create Storyboard",
      description: "สตอรี่บอร์ด + รูป",
      icon: Sparkles,
      active: autoReviewOutputMode === "storyboard_images",
    },
    {
      action: "video" as const,
      label: "Create Video",
      description: "สร้างวิดีโอ",
      icon: Video,
      active:
        autoReviewOutputMode === "full_video" &&
        autoReviewAudioStrategy !== "auto",
    },
    {
      action: "auto_review_video" as const,
      label: "Auto Create Review Video",
      description: "ระบบเลือกเส้นทาง",
      icon: Film,
      active:
        autoReviewOutputMode === "full_video" &&
        autoReviewAudioStrategy === "auto",
    },
  ];
  const renderCharacterChoiceGroup = (
    label: string,
    options: AutoReviewCharacterChoice[],
    value: string,
    onChange: (value: string) => void
  ) => (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <div className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {options.map(option => (
          <button
            key={option.id || "auto"}
            type="button"
            aria-pressed={value === option.id}
            onClick={() => onChange(option.id)}
            className={`min-h-10 rounded-lg border px-3 py-2 text-left text-sm font-medium transition ${
              value === option.id
                ? "border-sky-500 bg-sky-50 text-sky-900 ring-2 ring-sky-100"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
  const renderCharacterDetailField = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    placeholder: string
  ) => (
    <label className="block">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </span>
      <textarea
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder}
        rows={3}
        className="mt-2 min-h-20 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-slate-700 shadow-inner outline-none transition placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
      />
    </label>
  );

  const characterChoicePanel = (
    <section
      className="mt-4 rounded-lg border border-slate-200 bg-white p-4"
      aria-label="Auto Review character choices"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            {autoReviewContentMode === "documentary_visual_explainer"
              ? "Mascot ผู้ช่วยภาพ (ไม่มีบทพูด)"
              : autoReviewContentMode === "visual_entertainment"
              ? "ตัวละครและนักแสดง"
              : "Character / Presenter"}
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            {autoReviewContentMode === "documentary_visual_explainer"
              ? "ให้ AI สร้าง mascot หรือใช้อัตลักษณ์ตัวละครเป็น mascot ตัวเล็กที่ชี้ภาพ โดยไม่เปลี่ยน cast/บทพูด"
              : autoReviewContentMode === "visual_entertainment"
              ? "ใช้ตัวละครจาก Drama Universe อัปโหลดภาพ หรือให้ AI คิดตัวละครที่เหมาะกับเรื่อง"
              : "เลือกแบบตัวละครด้วยช้อย เพื่อลดการพิมพ์และคุมภาพให้ตรง intent"}
          </p>
        </div>
        <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700">
          {autoReviewContentMode === "documentary_visual_explainer"
            ? documentaryMascotName === "auto"
              ? "AI สร้าง mascot"
              : documentaryMascotName
            : autoReviewContentMode === "visual_entertainment"
            ? VISUAL_ENTERTAINMENT_CHARACTER_MODE_COPY[autoReviewCharacterMode]?.label ?? autoReviewCharacterMode
            : selectedCharacterMode?.label ?? autoReviewCharacterMode}
        </span>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {AUTO_REVIEW_CHARACTER_MODES.filter(option =>
          autoReviewContentMode !== "documentary_visual_explainer" ||
          ["described_character", "uploaded_reference"].includes(option.id)
        ).map(option => (
          <button
            key={option.id}
            type="button"
            aria-pressed={autoReviewCharacterMode === option.id}
            onClick={() =>
              setAutoReviewCharacterMode(option.id as AutoReviewCharacterMode)
            }
            className={`min-h-[4.75rem] rounded-lg border p-3 text-left transition ${
              autoReviewCharacterMode === option.id
                ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-100"
                : "border-slate-200 bg-white hover:bg-slate-50"
            }`}
          >
            <span className="block text-sm font-semibold text-slate-900">
              {autoReviewContentMode === "visual_entertainment"
                ? VISUAL_ENTERTAINMENT_CHARACTER_MODE_COPY[option.id].label
                : option.label}
            </span>
            <span className="mt-1 block text-xs leading-5 text-slate-500">
              {autoReviewContentMode === "visual_entertainment"
                ? VISUAL_ENTERTAINMENT_CHARACTER_MODE_COPY[option.id].description
                : option.description}
            </span>
          </button>
        ))}
      </div>

      {/* Hands-only / Product-only explicitly instruct the model NOT to render
          a person, so offering a cast there is a contradiction. The already
          picked cast is KEPT in state (not cleared) so switching back restores
          it — losing the user's casting work on a mis-click would be worse
          than hiding the panel
          (`planning/marketplace-four-character-cast/plan.md`). */}
      {tenantFeatureFlags.verticalDramaSeries && !autoReviewModeUsesCast ? (
        <>
          <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-4 text-slate-600">
            {autoReviewContentMode === "visual_entertainment"
              ? "🎬 เลือกตัวละครจาก Drama Universe ได้จากปุ่มด้านล่าง หรือเว้นไว้ให้ AI สร้างตัวละครตามเรื่อง"
              : '🎬 เลือกนักแสดงจาก Drama Series ได้จากปุ่มด้านล่าง เมื่อยืนยันเลือก ระบบจะสลับเป็นโหมด "อัปโหลดภาพ / ดึงตัวละครจากซีรีส์"'}
            {autoReviewCharacterCast.length > 0
              ? ` (ยังเก็บตัวละคร ${autoReviewCharacterCast.length} คนไว้ — กดปุ่มด้านล่างเพื่อใช้ต่อ)`
              : ""}
          </p>
          <button
            type="button"
            onClick={() => setAutoReviewDramaPickerOpen(true)}
            disabled={
              autoReviewCharacterCast.length >= MARKETPLACE_CHARACTER_CAST_MAX
            }
            className="mt-2 w-full rounded-lg border border-violet-300 bg-white px-3 py-2 text-xs font-semibold text-violet-800 shadow-2xs transition hover:border-violet-400 hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-60"
            data-testid="auto-review-drama-series-picker-shortcut"
          >
            🎬 ดึงตัวละครจากซีรีส์
          </button>
        </>
      ) : null}
      {tenantFeatureFlags.verticalDramaSeries && autoReviewModeUsesCast ? (
        <div className="mt-4 space-y-3 rounded-lg border border-violet-200 bg-violet-50/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-violet-900">
              🎬 นักแสดงจาก Drama Series (ไม่บังคับ)
            </p>
            {autoReviewCharacterCast.length > 0 ? (
              <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-violet-800 shadow-2xs">
                {/* Leads only — supporting characters add people to the frame
                    without making it a conversation, matching the server's
                    `resolveStagedConversationMode`. */}
                {autoReviewCharacterCast.filter(
                  item => item.characterRole !== "support"
                ).length >= 2
                  ? "👥 โหมดสนทนา 2 คน"
                  : "🎤 พูดคนเดียว"}
                {autoReviewCharacterCast.filter(
                  item => item.characterRole === "support"
                ).length > 0
                  ? ` + ตัวประกอบ ${autoReviewCharacterCast.filter(item => item.characterRole === "support").length}`
                  : ""}
              </span>
            ) : null}
          </div>
          <div
            className="rounded-lg border border-violet-200 bg-white px-3 py-2"
            data-testid="auto-review-story-wardrobe-continuity"
          >
            <CheckboxInput
              label="แต่งกายให้สอดคล้องกับเนื้อเรื่องและคงชุดเดิมข้ามช็อต"
              size="sm"
              value={autoReviewStoryWardrobeContinuity}
              onChange={setAutoReviewStoryWardrobeContinuity}
            />
            <p className="mt-1 text-[11px] leading-4 text-slate-500">
              มีผลกับตัวละครที่เลือกจาก Drama Series เท่านั้น —
              จะระบุชุดในเรื่องและการกระทำของช็อตแรก แล้วอ้างอิงภาพช็อตก่อนหน้าเพื่อรักษาชุดเดิมเมื่อสร้าง Prompt และภาพ
            </p>
            <Selector
              label="รูปแบบชุด"
              options={[
                {
                  type: "section",
                  title: "ค่าเริ่มต้น",
                  options: [
                    {
                      value: "auto_content",
                      label:
                        AUTO_REVIEW_STORY_WARDROBE_STYLE_LABELS.auto_content,
                    },
                  ],
                },
                {
                  type: "section",
                  title: "รูปแบบชุด",
                  options: MARKETPLACE_STORY_WARDROBE_STYLES.filter(
                    style => style !== "auto_content"
                  ).map(style => ({
                    value: style,
                    label: AUTO_REVIEW_STORY_WARDROBE_STYLE_LABELS[style],
                  })),
                },
              ]}
              value={autoReviewStoryWardrobeStyle}
              onChange={value =>
                setAutoReviewStoryWardrobeStyle(
                  value as MarketplaceStoryWardrobeStyle
                )
              }
              isDisabled={!autoReviewStoryWardrobeContinuity}
              description="ใช้รูปแบบนี้กับเนื้อเรื่อง การกระทำของช็อต และ Prompt ภาพ โดยคงชุดเดิมในช็อตถัดไป"
              size="sm"
            />
          </div>
          {autoReviewCharacterCast.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {autoReviewCharacterCast.map((item, index) => (
                <div
                  key={`${item.vdCharacterId ?? item.url}-${index}`}
                  className="relative rounded-lg border border-violet-200 bg-white p-2 text-center shadow-2xs"
                >
                  <AuthenticatedMediaImage
                    src={item.url}
                    alt={item.characterName || `Character ${index + 1}`}
                    className="mx-auto h-12 w-12 rounded-full object-cover"
                  />
                  <p className="mt-1 truncate text-[11px] font-semibold text-slate-800">
                    {item.characterName}
                  </p>
                  {/* Casting is completed HERE, before the story is authored
                      — role, look and minor grounding are all editable so a
                      change never costs a second story generation
                      (`planning/marketplace-four-character-cast/plan.md`). */}
                  <select
                    value={item.characterRole ?? ""}
                    onChange={event =>
                      updateAutoReviewCastMember(index, {
                        characterRole:
                          event.target.value === ""
                            ? undefined
                            : (event.target.value as MarketplaceCharacterCastRole),
                      })
                    }
                    className="mt-1 w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px] text-slate-700"
                    aria-label={`บทบาทของ ${item.characterName || `ตัวละครที่ ${index + 1}`}`}
                  >
                    <option value="">บทบาท…</option>
                    <option value="host">
                      {autoReviewContentMode === "visual_entertainment"
                        ? "ตัวละครนำ / เปิดเรื่อง"
                        : "เปิดเรื่อง/ถาม"}
                    </option>
                    <option value="guest">
                      {autoReviewContentMode === "visual_entertainment"
                        ? "ตัวละครร่วม / โต้ตอบ"
                        : "ตอบ/รีวิว"}
                    </option>
                    <option value="support">ตัวประกอบ</option>
                  </select>
                  {(() => {
                    const options = buildStagedShotLookOptions({
                      member: {
                        castId: `cast-${index + 1}`,
                        name: item.characterName || "",
                        url: item.url,
                        vdCharacterId: item.vdCharacterId,
                      },
                      lookSourcesByCharacterId:
                        autoReviewCastLookSourcesByCharacterId,
                    });
                    // See the staged panel's matching branch: rendering
                    // nothing for a look-less VD character reads as a broken
                    // feature, so say it explicitly.
                    if (options.length === 0) {
                      if (!item.vdCharacterId) return null;
                      return (
                        <span
                          className="mt-1 block truncate rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-[10px] text-slate-500"
                          title="ตัวละครนี้ยังไม่มีลุคอื่นในซีรีย์ — สร้างลุคได้ที่หน้า Drama Series > ตัวละคร > เพิ่มลุค"
                          data-testid={`creation-cast-look-empty-${index + 1}`}
                        >
                          👕 ยังไม่มีลุคอื่น
                        </span>
                      );
                    }
                    return (
                      <select
                        value={item.vdCharacterId ?? ""}
                        onChange={event => {
                          const chosen = options.find(
                            option => option.characterId === event.target.value
                          );
                          if (!chosen?.portraitUrl) return;
                          updateAutoReviewCastMember(index, {
                            url: chosen.portraitUrl,
                            vdCharacterId: chosen.characterId,
                            variantLabel: chosen.isBase ? undefined : chosen.label,
                            // Cleared because it points at the PREVIOUS look's
                            // asset and wins over `url` at generation time.
                            portraitAssetId: undefined,
                          });
                        }}
                        className="mt-1 w-full rounded border border-violet-200 bg-violet-50 px-1 py-0.5 text-[10px] text-violet-800"
                        aria-label={`ลุคของ ${item.characterName || `ตัวละครที่ ${index + 1}`}`}
                        data-testid={`creation-cast-look-${index + 1}`}
                      >
                        {options.map(option => (
                          <option key={option.key} value={option.characterId}>
                            {option.isBase ? "👕 ลุคหลัก" : `👕 ${option.label}`}
                          </option>
                        ))}
                      </select>
                    );
                  })()}
                  {/* Optional free-text identity. Left blank, the planner
                      defaults from the ROLE (presenter / assistant / support)
                      in the run's own language — see
                      `resolveStagedCastDescriptor`. Typed in Thai or English,
                      it is passed through verbatim and wins outright. */}
                  <input
                    type="text"
                    value={item.descriptor ?? ""}
                    onChange={event =>
                      updateAutoReviewCastMember(index, {
                        descriptor: event.target.value || undefined,
                      })
                    }
                    maxLength={MARKETPLACE_CHARACTER_DESCRIPTOR_MAX}
                    placeholder={
                      autoReviewContentMode === "visual_entertainment"
                        ? item.characterRole === "guest"
                          ? "เช่น มนุษย์ต่างดาวที่เข้าใจโลกผิด / alien visitor"
                          : item.characterRole === "support"
                            ? "เช่น แมวพูดได้คอยช่วยตัวเอก / talking cat"
                            : "เช่น หุ่นยนต์นักสืบ / robot detective"
                        : item.characterRole === "guest"
                          ? "เช่น ผู้ช่วยสาธิต / assistant"
                          : item.characterRole === "support"
                            ? "เช่น ลูกค้าที่เดินผ่าน / passer-by"
                            : "เช่น ผู้บรรยายสินค้า / presenter"
                    }
                    className="mt-1 w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px] text-slate-700 placeholder:text-slate-400"
                    aria-label={`คำอธิบายตัวละคร ${item.characterName || `ที่ ${index + 1}`} (ไม่บังคับ)`}
                    data-testid={`creation-cast-descriptor-${index + 1}`}
                  />
                  <label className="mt-1 flex items-center justify-center gap-1 text-[10px] text-slate-600">
                    <input
                      type="checkbox"
                      checked={item.depictsMinor === true}
                      onChange={event =>
                        updateAutoReviewCastMember(index, {
                          depictsMinor: event.target.checked ? true : false,
                        })
                      }
                      aria-label={`${item.characterName || `ตัวละครที่ ${index + 1}`} เป็นเด็ก/เยาวชน`}
                    />
                    เป็นเด็ก/เยาวชน
                  </label>
                  <button
                    type="button"
                    onClick={() => removeAutoReviewCastMember(index)}
                    className="absolute right-1 top-1 rounded-full bg-white/90 p-0.5 text-slate-500 hover:text-rose-600"
                    aria-label={`ลบ ${item.characterName || `ตัวละครที่ ${index + 1}`}`}
                  >
                    🗑️
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          {/* Upload straight into the roster — shares the 4-person ceiling with
              Drama Series picks so both routes reach the story planner the
              same way (`planning/marketplace-four-character-cast/plan.md`). */}
          <input
            ref={autoReviewCastUploadInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={event => void handleUploadCharacterCastImages(event)}
          />
          <button
            type="button"
            onClick={() => autoReviewCastUploadInputRef.current?.click()}
            disabled={autoReviewCharacterCast.length >= MARKETPLACE_CHARACTER_CAST_MAX}
            className="w-full rounded-lg border border-dashed border-violet-300 bg-white px-3 py-2 text-xs font-semibold text-violet-800 shadow-2xs transition hover:border-violet-400 hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-60"
            data-testid="auto-review-cast-upload"
          >
            ⬆️ อัปโหลดภาพตัวละคร (เลือกได้หลายรูป)
          </button>
          <button
            type="button"
            onClick={() => setAutoReviewDramaPickerOpen(true)}
            disabled={autoReviewCharacterCast.length >= MARKETPLACE_CHARACTER_CAST_MAX}
            className="w-full rounded-lg border border-violet-300 bg-white px-3 py-2 text-xs font-semibold text-violet-800 shadow-2xs transition hover:border-violet-400 hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            🎬 ดึงตัวละครจากซีรีส์
          </button>
          {/* Cast-first: the story LLM call happens the moment the run starts,
              so any cast change after that costs a second generation. Say so
              here, where it can still be acted on for free
              (`planning/marketplace-four-character-cast/plan.md`). */}
          <p className="text-[10px] leading-4 text-violet-700">
            เลือกได้สูงสุด {MARKETPLACE_CHARACTER_CAST_MAX} คน — ผู้พูดหลัก 2 คน (host/guest)
            ที่เหลือเป็น "ตัวประกอบ" ซึ่งจะปรากฏเฉพาะช็อตที่มีบทบาทช่วยเล่าเรื่อง
          </p>
          <p className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] leading-4 text-amber-800">
            ⚠️ เลือกตัวละคร ลุค และบทบาทให้ครบก่อนกดเริ่มงาน — ระบบจะเขียนเนื้อเรื่องทันทีที่เริ่ม
            ถ้ามาแก้ตัวละครทีหลังจะต้องสั่ง "ร่างเนื้อเรื่องใหม่" และเสียเครดิตรอบสอง
          </p>
        </div>
      ) : null}

      {autoReviewCharacterMode === "described_character" ? (
        <div className="mt-4 grid gap-4">
          {autoReviewContentMode === "visual_entertainment" ? (
            <Text type="supporting">
              ระบุตัวละครตามต้องการหรือเว้นว่างให้ AI คิดเอง รองรับตัวละครมนุษย์
              แฟนตาซี หุ่นยนต์ มนุษย์ต่างดาว และสัตว์พูดได้
            </Text>
          ) : (
            <>
              {renderCharacterChoiceGroup(
                "ลักษณะ",
                AUTO_REVIEW_CHARACTER_APPEARANCES,
                autoReviewCharacterAppearance,
                setAutoReviewCharacterAppearance
              )}
              {renderCharacterChoiceGroup(
                "วัย",
                AUTO_REVIEW_CHARACTER_AGES,
                autoReviewCharacterAge,
                setAutoReviewCharacterAge
              )}
              {renderCharacterChoiceGroup(
                "เพศ",
                AUTO_REVIEW_CHARACTER_GENDERS,
                autoReviewCharacterGender,
                setAutoReviewCharacterGender
              )}
              {renderCharacterChoiceGroup(
                "บทบาท",
                AUTO_REVIEW_CHARACTER_ROLES,
                autoReviewCharacterRole,
                setAutoReviewCharacterRole
              )}
              {renderCharacterChoiceGroup(
                "สไตล์",
                AUTO_REVIEW_CHARACTER_STYLES,
                autoReviewCharacterStyle,
                setAutoReviewCharacterStyle
              )}
            </>
          )}
          <div className="grid gap-4 lg:grid-cols-3">
            {renderCharacterDetailField(
              autoReviewContentMode === "visual_entertainment"
                ? "ตัวละครหลัก"
                : "Character แรกเพิ่มเติม",
              autoReviewPrimaryCharacterDetails,
              setAutoReviewPrimaryCharacterDetails,
              autoReviewContentMode === "visual_entertainment"
                ? "เช่น หุ่นยนต์ส่งพัสดุที่กลัวฝน หรือเว้นว่างให้ AI สร้างตัวละคร"
                : "เช่น ใบหน้ารูปไข่ ผมบ๊อบสีน้ำตาล ตาสีน้ำตาล ใส่เสื้อเชิ้ตขาว"
            )}
            {renderCharacterDetailField(
              autoReviewContentMode === "visual_entertainment"
                ? "ตัวละครสมทบ"
                : "ตัวละครที่ 2",
              autoReviewSecondaryCharacterDetails,
              setAutoReviewSecondaryCharacterDetails,
              autoReviewContentMode === "visual_entertainment"
                ? "เช่น มนุษย์ต่างดาวที่เข้าใจมารยาทไทยผิด ๆ หรือสัตว์พูดได้"
                : "เช่น เด็กผู้ชายวัย 6 ขวบ ใส่เสื้อสีฟ้า ยืนข้างแม่"
            )}
            {renderCharacterDetailField(
              autoReviewContentMode === "visual_entertainment"
                ? "ฉากและอุปกรณ์ประกอบเรื่อง"
                : "Prop เพิ่มเติม",
              autoReviewPropDetails,
              setAutoReviewPropDetails,
              autoReviewContentMode === "visual_entertainment"
                ? "รายละเอียดฉาก วัตถุ หรือกฎเหนือจริงที่ช่วยให้เรื่องดำเนินไป"
                : "เช่น มีหมา มีแมว มีสิงโต มีช้าง หรือมีอุปกรณ์เสริมในฉาก"
            )}
          </div>
        </div>
      ) : null}

      {autoReviewCharacterMode === "uploaded_reference" ? (
        <div
          onDragOver={event => handleAnchorDragOver(event, "character")}
          onDragLeave={handleAnchorDragLeave}
          onDrop={event =>
            void handleDropAnchorImage(
              event,
              setCharacterAnchor,
              "character",
              "Character anchor"
            )
          }
          className={`mt-4 rounded-lg border p-3 transition ${
            activeAnchorDrop === "character"
              ? "border-sky-400 bg-sky-50 ring-4 ring-sky-100"
              : characterAnchorUrl
                ? "border-emerald-300 bg-emerald-50"
                : "border-dashed border-slate-300 bg-slate-50"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">
                Reference / character sheet
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                อัปโหลดหรือวางรูปตัวแบบเดียวที่ต้องการให้ระบบยึดเป็น identity
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => characterAnchorUploadInputRef.current?.click()}
              >
                <Upload className="mr-2 h-4 w-4" />
                {characterAnchorUrl ? "เปลี่ยนรูป" : "อัปโหลด"}
              </Button>
              {characterAnchorUrl ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCharacterAnchor(null)}
                  className="text-red-600 hover:text-red-700"
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  ลบ
                </Button>
              ) : null}
            </div>
          </div>
          {characterAnchorUrl ? (
            <div className="mt-3 flex items-start gap-3">
              <AuthenticatedMediaImage
                src={characterAnchorUrl}
                alt="Character anchor"
                className="h-24 w-24 rounded-md border bg-white object-cover"
              />
              <p className="text-xs leading-5 text-slate-600">
                {multiViewReferencePolicyText("character")}
              </p>
            </div>
          ) : null}
          <div className="mt-4">
            <label className="block">
              <span className="text-sm font-semibold text-slate-900">
                การปรากฏของบุคคลในภาพ 3x3
              </span>
              <select
                className="mt-1 w-full rounded-md border px-2 py-1 text-sm"
                value={autoReviewCharacterPresenceMode}
                onChange={event =>
                  setAutoReviewCharacterPresenceMode(
                    event.target.value as "auto" | "every_frame" | "most_frames"
                  )
                }
              >
                <option value="auto">อัตโนมัติ (ค่าเริ่มต้น)</option>
                <option value="every_frame">มีคนทุกเฟรม (9/9)</option>
                <option value="most_frames">
                  มีคนเกือบทุกเฟรม (อย่างน้อย 7/9)
                </option>
              </select>
            </label>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              ใช้เมื่อแนบรูปบุคคล/ตัวแบบ —
              บังคับให้บุคคลตามรูปอ้างอิงปรากฏในเฟรม storyboard
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
          {autoReviewContentMode === "visual_entertainment"
            ? autoReviewCharacterBrief.summary
            : autoReviewCharacterMode === "hands_only"
            ? "ระบบจะใช้มือหรือ framing ที่ไม่เห็นหน้า เพื่อเลี่ยง identity ผิดคน"
            : autoReviewCharacterMode === "product_only"
              ? "ระบบจะไม่สร้างคน/ตัวละคร และจะเน้นสินค้าเป็นหลัก"
              : autoReviewCharacterBrief.summary}
        </p>
      )}
      {tenantFeatureFlags.verticalDramaSeries ? (
        <MarketplaceDramaCharacterPickerDialog
          open={autoReviewDramaPickerOpen}
          onOpenChange={setAutoReviewDramaPickerOpen}
          maxSelectable={Math.max(
            0,
            MARKETPLACE_CHARACTER_CAST_MAX - autoReviewCharacterCast.length
          )}
          existingRoles={autoReviewCharacterCast
            .map(item => item.characterRole)
            .filter((role): role is MarketplaceCharacterCastRole => !!role)}
          onConfirm={addAutoReviewDramaCharacters}
        />
      ) : null}
    </section>
  );

  const creativeDirectionPanel = (
    <section
      className="mt-4 rounded-lg border border-slate-200 bg-white p-4"
      aria-label="Auto Review creative direction choices"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            {autoReviewContentMode === "documentary_visual_explainer"
              ? documentaryVisualExplainerCopy.title
              : autoReviewContentMode === "visual_entertainment"
              ? visualEntertainmentCopy.panelTitle
              : "อารมณ์และโครงเรื่อง"}
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            {autoReviewContentMode === "documentary_visual_explainer"
              ? isThaiLocale
                ? "เลือกหัวข้อความรู้และภาพอธิบาย โดย mascot เป็นตัวเล็กที่ไม่มีบทพูดและไม่แทนผู้พูด"
                : "Choose the knowledge topic and explanatory visuals; keep the mascot small, silent, and separate from speakers."
              : autoReviewContentMode === "visual_entertainment"
              ? visualEntertainmentCopy.panelDescription
              : "เลือกรูปแบบการเล่าแยกจาก tone การพูด แล้วกำหนดโครงเรื่องให้ตรงเจตนา"}
          </p>
        </div>
        <span className="rounded-full bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700">
          {[
            `${autoReviewContentMode === "visual_entertainment" ? visualEntertainmentCopy.contentModeLabel : "โหมดเนื้อหา"}: ${selectedAutoReviewContentMode}`,
            autoReviewContentMode === "documentary_visual_explainer"
              ? isThaiLocale
                ? "สารคดีความรู้"
                : "Documentary explainer"
              : autoReviewContentMode === "visual_entertainment"
              ? `${visualEntertainmentCopy.formatSummaryLabel}: ${visualEntertainmentSelectedFormats.length > 0
                ? isThaiLocale
                  ? `${visualEntertainmentSelectedFormats.length} แนวทาง`
                  : `${visualEntertainmentSelectedFormats.length} ${visualEntertainmentSelectedFormats.length === 1 ? "format" : "formats"} selected`
                : isThaiLocale
                  ? "ให้ AI เลือกหรือคิดขึ้นใหม่"
                  : "AI chooses or invents"}`
              : selectedReviewFormat?.label || "รีวิวทั่วไป",
            autoReviewContentMode === "documentary_visual_explainer"
              ? selectedEmotionLabel || "Auto"
              : autoReviewContentMode === "visual_entertainment"
              ? `${visualEntertainmentCopy.emotionSummaryLabel}: ${selectedEmotionLabel || visualEntertainmentCopy.auto}`
              : selectedEmotionLabel || selectedReviewTone?.label || "Auto",
            isThaiLocale
              ? `แนวภาพ: ${autoReviewVisualStyle === "auto" ? "อัตโนมัติ" : marketplaceAutoReviewVisualStyleLabel(autoReviewVisualStyle, "th")}`
              : `Visual style: ${autoReviewVisualStyle === "auto" ? "Auto" : marketplaceAutoReviewVisualStyleLabel(autoReviewVisualStyle, "en")}`,
            ...(autoReviewContentMode === "visual_entertainment" &&
            visualEntertainmentSelectedDynamics.length > 0
              ? [`${visualEntertainmentCopy.dynamicsSummaryLabel}: ${isThaiLocale
                ? `${visualEntertainmentSelectedDynamics.length} แนวทาง`
                : `${visualEntertainmentSelectedDynamics.length} ${visualEntertainmentSelectedDynamics.length === 1 ? "dynamic" : "dynamics"} selected`}`]
              : []),
            ...(["visual_entertainment", "documentary_visual_explainer"].includes(autoReviewContentMode)
              ? []
              : [selectedStorytellingStructure?.label || "Auto"]),
          ].join(" / ")}
        </span>
      </div>
      <div className="mt-4 grid gap-4">
        <RadioList
          label={isThaiLocale ? "แนวภาพและเอฟเฟกต์" : "Visual style and effects"}
          description={isThaiLocale
            ? "มีผลกับแนวเรื่อง, prompt ภาพแต่ละช็อต และ prompt วิดีโอ โดยปรับเฉพาะฉากและเอฟเฟกต์รอบสินค้า ไม่เปลี่ยนตัวสินค้า"
            : "Guides the story, each shot image prompt, and video prompt. It changes the scene and surrounding effects only; the product stays true to its reference."}
          value={autoReviewVisualStyle}
          orientation="vertical"
          size="sm"
          onChange={value => {
            if (
              value === "auto" ||
              MARKETPLACE_AUTO_REVIEW_VISUAL_STYLES.some(style => style === value)
            ) {
              setAutoReviewVisualStyle(value as MarketplaceAutoReviewVisualStyle | "auto");
            }
          }}
        >
          <RadioListItem
            value="auto"
            label={isThaiLocale ? "อัตโนมัติ (แนวทางเดิม)" : "Auto (existing direction)"}
            description={isThaiLocale ? "ใช้แนวทางภาพเดิมของระบบ" : "Use the existing image direction"}
          />
          {MARKETPLACE_AUTO_REVIEW_VISUAL_STYLES.map(style => (
            <RadioListItem
              key={style}
              value={style}
              label={marketplaceAutoReviewVisualStyleLabel(
                style,
                isThaiLocale ? "th" : "en"
              )}
              description={isThaiLocale
                ? style === "supernatural"
                  ? "ฉากเหนือจริง โดยคงตัวสินค้าเดิม"
                  : style === "magic"
                    ? "เอฟเฟกต์เวทมนตร์รอบฉาก โดยไม่แตะตัวสินค้า"
                    : style === "futuristic"
                      ? "บรรยากาศโลกอนาคตรอบฉาก โดยไม่เปลี่ยนสินค้า"
                      : "กราฟิกหรือเอฟเฟกต์ช่วยอธิบายจากข้อมูลที่มี"
                : style === "supernatural"
                  ? "Surreal scene, with the product kept intact"
                  : style === "magic"
                    ? "Magical effects around the scene, not the product"
                    : style === "futuristic"
                      ? "Futuristic setting, with the product unchanged"
                      : "Explanatory graphics grounded in supplied facts"}
            />
          ))}
        </RadioList>
        {autoReviewContentMode === "visual_entertainment" ? (
          <Card variant="cyan" padding={3}>
            <VStack gap={3}>
              <TextArea
                label={visualEntertainmentCopy.topicLabel}
                description={visualEntertainmentCopy.topicDescription}
                placeholder={visualEntertainmentCopy.topicPlaceholder}
                value={visualEntertainmentStoryTopic}
                onChange={value => setVisualEntertainmentStoryTopic(value)}
                rows={3}
                maxLength={1200}
              />
              <Text type="supporting">
                {isThaiLocale
                  ? "ใช้ปุ่มสร้างไอเดียเพียงปุ่มเดียวด้านบน ระบบจะเลือกวิธีคิดตามโหมดเนื้อหาและใช้กรอบที่คุณติ๊กไว้ การคิดแต่ละครั้งอาจใช้เครดิต AI"
                  : "Use the single idea button above. It follows the selected content mode and checked directions. Each generation may use AI credits."}
              </Text>
              {visualEntertainmentGeneratedIdeas.length > 0 ? (
                <VStack gap={2}>
                  <Text type="label">
                    {isThaiLocale
                      ? "เลือกไอเดียเพื่อใส่ลงในหัวข้อ รูปแบบ และจังหวะการเล่า"
                      : "Choose an idea to fill the topic, format, and narrative guidance"}
                  </Text>
                  <Grid columns={{ minWidth: 260, max: 3 }} gap={2}>
                    {visualEntertainmentGeneratedIdeas.map(idea => {
                      const isSelected =
                        visualEntertainmentSelectedIdeaId === idea.ideaId;
                      const formatSummary = idea.creativeFormats
                        .map(format =>
                          isThaiLocale
                            ? VISUAL_ENTERTAINMENT_FORMAT_LABELS_TH[format] ??
                              format
                            : format
                        )
                        .join(" · ");
                      const dynamicsSummary = idea.narrativeDynamics
                        .map(dynamic =>
                          isThaiLocale
                            ? VISUAL_ENTERTAINMENT_DYNAMIC_LABELS_TH[dynamic] ??
                              dynamic
                            : dynamic
                        )
                        .join(" · ");

                      return (
                        <Button
                          key={idea.ideaId}
                          type="button"
                          variant="outline"
                          className={`h-full min-h-0 w-full items-start justify-start whitespace-normal p-3 text-left ${isSelected ? "border-sky-500 bg-sky-50" : ""}`}
                          aria-pressed={isSelected}
                          onClick={() => selectVisualEntertainmentIdea(idea)}
                          data-testid="visual-entertainment-idea-option"
                        >
                          <VStack gap={2}>
                            <Text type="label">
                              {isSelected
                                ? `${isThaiLocale ? "เลือกแล้ว · " : "Selected · "}${idea.title}`
                                : idea.title}
                            </Text>
                            <Text type="body">{idea.storySpark}</Text>
                            <Text type="supporting">
                              {isThaiLocale ? "รูปแบบ" : "Formats"}: {formatSummary || (isThaiLocale ? "ให้ AI เลือก" : "AI choice")}
                            </Text>
                            <Text type="supporting">
                              {isThaiLocale ? "จังหวะเรื่อง" : "Narrative dynamics"}: {dynamicsSummary || (isThaiLocale ? "ให้ AI เลือก" : "AI choice")}
                            </Text>
                            <Text type="supporting">
                              {isThaiLocale ? "จุดชวนติดตาม" : "Viewer appeal"}: {idea.viewerAppeal}
                            </Text>
                            <Text type="supporting">{idea.creativeDirection}</Text>
                          </VStack>
                        </Button>
                      );
                    })}
                  </Grid>
                </VStack>
              ) : null}
              <Text type="label">
                {visualEntertainmentCopy.formatsHeading}
              </Text>
              <Grid columns={{ minWidth: 220, max: 3 }} gap={2}>
                {VISUAL_ENTERTAINMENT_CREATIVE_FORMATS.map(format => (
                  <CheckboxInput
                    key={format}
                    label={
                      isThaiLocale
                        ? VISUAL_ENTERTAINMENT_FORMAT_LABELS_TH[format] ?? format
                        : format
                    }
                    size="sm"
                    value={visualEntertainmentSelectedFormats.includes(format)}
                    onChange={checked =>
                      setVisualEntertainmentSelectedFormats(current =>
                        checked
                          ? current.includes(format)
                            ? current
                            : [...current, format]
                          : current.filter(item => item !== format)
                      )
                    }
                  />
                ))}
              </Grid>
              <Text type="label">
                {visualEntertainmentCopy.dynamicsHeading}
              </Text>
              <Grid columns={{ minWidth: 220, max: 3 }} gap={2}>
                {VISUAL_ENTERTAINMENT_NARRATIVE_DYNAMICS.map(dynamic => (
                  <CheckboxInput
                    key={dynamic}
                    label={
                      isThaiLocale
                        ? VISUAL_ENTERTAINMENT_DYNAMIC_LABELS_TH[dynamic] ?? dynamic
                        : dynamic
                    }
                    size="sm"
                    value={visualEntertainmentSelectedDynamics.includes(dynamic)}
                    onChange={checked =>
                      setVisualEntertainmentSelectedDynamics(current =>
                        checked
                          ? current.includes(dynamic)
                            ? current
                            : [...current, dynamic]
                          : current.filter(item => item !== dynamic)
                      )
                    }
                  />
                ))}
              </Grid>
              <TextArea
                label={visualEntertainmentCopy.extraGuidanceLabel}
                description={visualEntertainmentCopy.extraGuidanceDescription}
                placeholder={visualEntertainmentCopy.extraGuidancePlaceholder}
                value={visualEntertainmentAdditionalGuidance}
                onChange={value => setVisualEntertainmentAdditionalGuidance(value)}
                rows={3}
                maxLength={2000}
              />
              <Text type="supporting">
                {visualEntertainmentCopy.creativeGuidance}
              </Text>
            </VStack>
          </Card>
        ) : autoReviewContentMode === "documentary_visual_explainer" ? (
          <Card variant="cyan" padding={3}>
            <VStack gap={3}>
              <TextArea
                label={documentaryVisualExplainerCopy.topicLabel}
                description={documentaryVisualExplainerCopy.topicDescription}
                placeholder={documentaryVisualExplainerCopy.topicPlaceholder}
                value={documentaryVisualExplainerTopic}
                onChange={value => setDocumentaryVisualExplainerTopic(value)}
                rows={3}
                maxLength={1200}
              />
              <TextArea
                label={documentaryVisualExplainerCopy.researchScopeLabel}
                description={documentaryVisualExplainerCopy.researchScopeDescription}
                placeholder={documentaryVisualExplainerCopy.researchScopePlaceholder}
                value={documentaryVisualExplainerResearchScope}
                onChange={value => setDocumentaryVisualExplainerResearchScope(value)}
                rows={2}
                maxLength={500}
              />
              <Text type="label">{documentaryVisualExplainerCopy.formatHeading}</Text>
              <Grid columns={{ minWidth: 220, max: 3 }} gap={2}>
                {DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_FORMATS.map(format => (
                  <CheckboxInput
                    key={format.id}
                    label={isThaiLocale ? format.labelTh : format.label}
                    size="sm"
                    value={documentaryVisualExplainerFormats.includes(format.id)}
                    onChange={checked =>
                      setDocumentaryVisualExplainerFormats(current =>
                        checked
                          ? current.includes(format.id)
                            ? current
                            : [...current, format.id]
                          : current.filter(item => item !== format.id)
                      )
                    }
                  />
                ))}
              </Grid>
              <Text type="label">{documentaryVisualExplainerCopy.domainHeading}</Text>
              <Grid columns={{ minWidth: 220, max: 3 }} gap={2}>
                {DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_DOMAINS.map(domain => (
                  <CheckboxInput
                    key={domain.id}
                    label={isThaiLocale ? domain.labelTh : domain.label}
                    size="sm"
                    value={documentaryVisualExplainerDomains.includes(domain.id)}
                    onChange={checked =>
                      setDocumentaryVisualExplainerDomains(current =>
                        checked
                          ? current.includes(domain.id)
                            ? current
                            : [...current, domain.id]
                          : current.filter(item => item !== domain.id)
                      )
                    }
                  />
                ))}
              </Grid>
              <Selector
                label={documentaryVisualExplainerCopy.mascotLabel}
                description={documentaryVisualExplainerCopy.mascotHelp}
                value={documentaryMascotName}
                options={[
                  {
                    value: "auto",
                    label: documentaryVisualExplainerCopy.mascotAuto,
                  },
                  ...autoReviewCharacterCastPayload.map(member => ({
                    value: member.characterName,
                    label: member.characterName,
                  })),
                ]}
                onChange={setDocumentaryMascotName}
              />
              {documentaryVisualExplainerIdeas.length > 0 ? (
                <VStack gap={2}>
                  <Text type="label">
                    {isThaiLocale
                      ? "เลือกไอเดียที่ค้นคว้าพร้อมแหล่งอ้างอิง"
                      : "Choose a researched idea with its sources"}
                  </Text>
                  <Grid columns={{ minWidth: 260, max: 3 }} gap={2}>
                    {documentaryVisualExplainerIdeas.map(idea => {
                      const isSelected =
                        documentaryVisualExplainerSelectedIdeaId === idea.ideaId;
                      return (
                        <Card
                          key={idea.ideaId}
                          variant={isSelected ? "green" : "neutral"}
                          padding={2}
                        >
                          <VStack gap={2}>
                            <Button
                              type="button"
                              variant="outline"
                              className="h-full w-full whitespace-normal text-left"
                              aria-pressed={isSelected}
                              onClick={() =>
                                selectDocumentaryVisualExplainerIdea(idea)
                              }
                              data-testid="documentary-visual-explainer-idea-option"
                            >
                              <VStack gap={2}>
                                <Text type="label">{idea.title}</Text>
                                <Text type="supporting">
                                  {getDocumentaryKnowledgeFormatLabel(
                                    idea.knowledgeFormat,
                                    isThaiLocale ? "th" : "en"
                                  )}
                                </Text>
                                <Text type="supporting">
                                  {getDocumentaryKnowledgeDomainLabel(
                                    idea.knowledgeDomain,
                                    isThaiLocale ? "th" : "en"
                                  )}
                                </Text>
                                <Text type="body">{idea.summary}</Text>
                                {idea.keyFacts.map((fact, index) => (
                                  <Text key={`${idea.ideaId}-fact-${index}`} type="supporting">
                                    • {fact.text} [{fact.sourceIds.join(", ")}]
                                  </Text>
                                ))}
                                <Text type="supporting">
                                  {idea.visualApproach}
                                </Text>
                                <Text type="supporting">
                                  Mascot {idea.mascotName}: {idea.mascotDescription} · {idea.mascotRole}
                                </Text>
                                <Text type="supporting">{idea.viewerHook}</Text>
                              </VStack>
                            </Button>
                            <Text type="label">
                              {documentaryVisualExplainerCopy.sourceLabel}
                            </Text>
                            {idea.sources.map((source, index) => (
                              <Text
                                key={`${idea.ideaId}-source-${index}`}
                                type="supporting"
                              >
                                <a
                                  href={source.url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  [{source.sourceId}] {source.title} · {source.publisher}
                                </a>
                                <br />
                                {source.supports}
                              </Text>
                            ))}
                          </VStack>
                        </Card>
                      );
                    })}
                  </Grid>
                </VStack>
              ) : null}
              <Text type="supporting">
                {isThaiLocale
                  ? "ระบบค้นข้อมูลจากเว็บและแสดงแหล่งอ้างอิงก่อนใช้ไอเดียสร้างภาพ ภาพหรือกราฟิกเป็นเนื้อหาหลัก ส่วน mascot ตัวเล็กไม่มีบทพูดและคอยชี้ภาพโดยไม่บังเนื้อหา"
                  : "The AI researches the web and shows sources before you use an idea. Explanatory images and graphics remain primary; the small silent mascot points to them without covering the content."}
              </Text>
            </VStack>
          </Card>
        ) : (
          <>
            {renderCharacterChoiceGroup(
              "รูปแบบรีวิว (แยกจากโทน)",
              AUTO_REVIEW_FORMATS,
              autoReviewFormat,
              value => {
                const format = value as AutoReviewFormat;
                setAutoReviewFormat(format);
                if (format === "drama_tie_in") {
                  setAutoReviewCharacterMode("uploaded_reference");
                }
              }
            )}
            <p className="-mt-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs leading-5 text-violet-900">
              <strong>รีวิวทั่วไป:</strong> เริ่มพูดถึงหรือสาธิตสินค้าและข้อมูลจริงโดยตรงตั้งแต่ต้น
              <br />
              <strong>ละคร Tie-in:</strong> เริ่มจากเหตุการณ์หรือบทสนทนาของตัวละคร
              โดยทั่วไปให้เรื่องนำก่อนราว 3–4 ช็อต แล้วเชื่อมสินค้าเมื่อมีเหตุผลตามเนื้อเรื่อง
              ก่อนสาธิตและพูดข้อมูลสินค้าจริง
              <br />
              จังหวะเข้าเรื่องสินค้าให้ขึ้นกับเนื้อหา ไม่ล็อกช็อตตายตัว;
              ไม่บังคับให้เป็นคู่รักหรือใช้มุกจีบ/แซว
              ให้บทพูดและการกระทำยึด Story skill และเนื้อเรื่องที่เลือกเป็นหลัก
              {autoReviewFormat === "drama_tie_in"
                ? " กรุณาเลือก Cast ให้ครบ 2 คน"
                : ""}
            </p>
          </>
        )}
        <div
          className="mb-3 rounded-lg border border-sky-200 bg-sky-50/60 p-3"
          data-testid="auto-review-product-demo-mode"
        >
          <Selector
            label="การทดลองหรือสาธิตสินค้า"
            value={autoReviewProductDemoMode}
            options={[
              { value: "auto", label: "ให้ระบบเลือกตามเนื้อเรื่อง (ค่าเริ่มต้น)" },
              { value: "required", label: "ต้องมีการทดลองหรือสาธิตสินค้าอย่างน้อย 1 ช็อต" },
              { value: "none", label: "ไม่ต้องทดลองหรือสาธิตสินค้า" },
            ]}
            onChange={value =>
              setAutoReviewProductDemoMode(value as "auto" | "required" | "none")
            }
            description="แยกจากการกำหนดชุดตัวละคร: ตัวเลือกนี้กำหนดการกระทำในเนื้อเรื่องและช็อต โดยไม่บังคับตำแหน่งช็อตตายตัว"
            size="sm"
          />
        </div>
        <Selector
          label={isThaiLocale ? "ความดึงดูดช่วงเปิดเรื่อง" : "Opening hook intensity"}
          value={hookIntensity}
          options={hookIntensities.map((value, index) => ({
            value,
            label: (isThaiLocale
              ? ["Auto · ให้ AI เลือก", "Natural · เป็นธรรมชาติ", "Attention · สะดุดตา", "WOW · เหนือความคาดหมาย", "Extreme Fantasy · แฟนตาซีเต็มรูปแบบ"]
              : ["Auto · AI chooses", "Natural", "Attention", "WOW", "Extreme Fantasy"])[index],
          }))}
          description={isThaiLocale
            ? ({ auto: "AI เลือกจากสินค้าและบริบท", natural: "เริ่มจากเหตุการณ์จริงที่คุ้นเคย", attention: "ใช้มุมแปลกหรือปริศนาใกล้ตัว", wow: "ใช้ภาพเปลี่ยนฉากหรือสัดส่วนที่น่าประหลาดใจ", extreme_fantasy: "ใช้โลกสมมติชัดเจนโดยคงตัวตนสินค้า" }[hookIntensity] + " · มีผลเมื่อสร้างไอเดียใหม่")
            : ({ auto: "AI chooses for the product and context", natural: "Start with a familiar real-life moment", attention: "Use an unusual view or relatable puzzle", wow: "Surprise with a visual transition or scale", extreme_fantasy: "Use a clearly fictional world while retaining product identity" }[hookIntensity] + " · Applies to new ideas") }
          onChange={value => {
            const selected = value as HookIntensity;
            setJobHookIntensity(selected);
            saveHookPreferences.mutate({ marketplaceAutoReviewHookIntensity: selected });
          }}
          size="sm"
        />
        <Selector
          label={isThaiLocale ? "จำนวนแนวคิด" : "Number of ideas"}
          value={String(hookConceptCount)}
          options={[{ value: "3", label: isThaiLocale ? "3 แนวคิด (ค่าเริ่มต้น)" : "3 ideas (default)" }, { value: "5", label: isThaiLocale ? "5 แนวคิด" : "5 ideas" }]}
          onChange={value => setHookConceptCount(value === "5" ? 5 : 3)}
          description={isThaiLocale ? "ใช้กับการสร้างแนวคิดครั้งถัดไป" : "Applies to the next idea generation"}
          size="sm"
        />
        <Text type="supporting">{isThaiLocale
          ? `ตัวอย่างสำหรับ ${firstCompactText(item.productName, item.title, item.name) || "หัวข้อนี้"}: ${{ auto: "เริ่มด้วยรายละเอียดที่ชวนสงสัยแล้วเฉลย", natural: "เปิดด้วยการหยิบมาใช้ในชีวิตประจำวัน", attention: "เปิดด้วยมุมใกล้ที่ทำให้สงสัยก่อนเผยภาพเต็ม", wow: "ให้เงาของสินค้าเปลี่ยนเป็นภาพฉากก่อนเผยสินค้า", extreme_fantasy: "สำรวจโลกจำลองรอบสินค้าก่อนกลับมาเห็นของจริง" }[hookIntensity]}`
          : `Example for ${firstCompactText(item.productName, item.title, item.name) || "this topic"}: ${{ auto: "start with an intriguing detail and reveal it", natural: "begin with a familiar everyday moment", attention: "show a puzzling close-up before the full view", wow: "transform its silhouette into a scene before revealing it", extreme_fantasy: "explore a fictional world around it before returning to the real item" }[hookIntensity]}.`}</Text>
        <MarketplaceAutoReviewEmotionalDirectionControls
          locale={isThaiLocale ? "th" : "en"}
          primaryValue={
            autoReviewContentMode === "visual_entertainment"
              ? visualEmotionPrimaryValue
              : autoReviewEmotionalDirection?.primaryEmotion ?? autoReviewTone ?? "auto"
          }
          contentMode={autoReviewContentMode}
          config={autoReviewEmotionalDirection}
          tipsKnowledgeConfig={autoReviewTipsKnowledgeConfig}
          onTipsKnowledgeConfigChange={setAutoReviewTipsKnowledgeConfig}
          onContentModeChange={value => {
            setAutoReviewContentMode(value);
            if (
              value === "documentary_visual_explainer" &&
              ["hands_only", "product_only"].includes(autoReviewCharacterMode)
            ) {
              setAutoReviewCharacterMode("described_character");
            }
            if (
                ["visual_entertainment", "documentary_visual_explainer"].includes(value) &&
              autoReviewCharacterMode === "uploaded_reference" &&
              !characterAnchorUrl &&
              autoReviewCharacterCast.length === 0
            ) {
              setAutoReviewCharacterMode("described_character");
            }
            if (
              ["product_inspired", "visual_entertainment", "documentary_visual_explainer"].includes(value) &&
              autoReviewTone === MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE
            ) {
              setAutoReviewTone("");
              setAutoReviewStorytellingStructure(current =>
                current === MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_STRUCTURE
                  ? ""
                  : current
              );
            }
            if (
              value !== "product_review" &&
              (autoReviewTone === MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE ||
                autoReviewTone === MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE ||
                autoReviewStorytellingStructure ===
                  MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_STRUCTURE ||
                autoReviewStorytellingStructure ===
                  MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_STRUCTURE)
            ) {
              if (
                autoReviewTone === MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE ||
                autoReviewTone === MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE
              ) {
                setAutoReviewTone("");
              }
              setAutoReviewStorytellingStructure(current =>
                current === MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_STRUCTURE ||
                current === MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_STRUCTURE
                  ? ""
                  : current
              );
            }
          }}
          onPrimaryChange={value => {
            const isVisualEntertainment =
              autoReviewContentMode === "visual_entertainment";
            if (!isVisualEntertainment) persistStoredAutoReviewTone(value);
            const selectingDirectSales =
              value === MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE;
            const replacingDirectSales =
              autoReviewTone === MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_TONE &&
              autoReviewStorytellingStructure ===
                MARKETPLACE_AUTO_REVIEW_DIRECT_SALES_STRUCTURE;
            const selectingFieldDemo =
              value === MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE;
            const replacingFieldDemo =
              autoReviewTone === MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE &&
              autoReviewStorytellingStructure ===
                MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_STRUCTURE;
            if (isVisualEntertainment) {
              setAutoReviewEmotionalDirection(current => ({
                ...(current ?? {}),
                primaryEmotion: value as MarketplaceAutoReviewEmotionalDirectionConfig["primaryEmotion"],
              }));
            } else if (value === "auto") {
              setAutoReviewTone("");
              setAutoReviewEmotionalDirection(current => ({ ...(current ?? {}), primaryEmotion: "auto" }));
            } else if (LEGACY_EMOTIONS.has(value)) {
              setAutoReviewTone(value as AutoReviewReviewTone);
              setAutoReviewEmotionalDirection(current => {
                if (!current) return undefined;
                const next = { ...current };
                delete next.primaryEmotion;
                return Object.keys(next).length ? next : undefined;
              });
            } else {
              setAutoReviewTone("");
              setAutoReviewEmotionalDirection(current => ({
                ...(current ?? {}),
                primaryEmotion: value as MarketplaceAutoReviewEmotionalDirectionConfig["primaryEmotion"],
              }));
            }
            if (selectingDirectSales || selectingFieldDemo) {
              setAutoReviewStorytellingStructure(
                resolveMarketplaceAutoReviewStorytellingStructure({
                  contentMode: autoReviewContentMode,
                  reviewTone: value,
                }) as AutoReviewStorytellingStructure
              );
            } else if (replacingDirectSales || replacingFieldDemo) {
              setAutoReviewStorytellingStructure("");
            }
          }}
          onConfigChange={setAutoReviewEmotionalDirection}
        />
        {!['visual_entertainment', 'documentary_visual_explainer'].includes(autoReviewContentMode) ? (
          <>
            {renderCharacterChoiceGroup(
              "โครงสร้างการเล่าเรื่อง",
              autoReviewContentMode === "product_review"
                ? AUTO_REVIEW_STORYTELLING_STRUCTURES
                : AUTO_REVIEW_STORYTELLING_STRUCTURES.filter(
                    option =>
                      option.id !==
                      MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_STRUCTURE &&
                      option.id !== MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_STRUCTURE
                  ),
              autoReviewStorytellingStructure,
              value =>
                setAutoReviewStorytellingStructure(
                  value as AutoReviewStorytellingStructure
                )
            )}
            <p className="-mt-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs leading-5 text-sky-900">
              <strong>สำหรับช่องที่เลือก Auto:</strong> Story skill จะเลือกโทนและโครงเรื่องจากข้อมูลสินค้า
              กับไอเดียที่ยืนยัน โดยเริ่มจากปัญหาที่มีหลักฐานและเหมาะกับเรื่อง
              แล้วพาไปสู่แอ็กชันหรือการสาธิตที่เห็นภาพชัด โน้มน้าวด้วยข้อเท็จจริงและความเหมาะสม
              ไม่พูดขายแข็ง ๆ; หากเลือกโทนหรือโครงเรื่องเอง ระบบจะยึดค่าที่เลือก
            </p>
          </>
        ) : null}
        {(autoReviewContentMode === "documentary_visual_explainer"
          ? []
          : autoReviewContentMode === "visual_entertainment"
          ? AUTO_REVIEW_CREATIVE_PRESET_GROUPS.filter(group =>
              VISUAL_ENTERTAINMENT_PRESET_FAMILIES.has(group.family)
            ).map(group => ({
              ...group,
              ...(isThaiLocale
                ? VISUAL_ENTERTAINMENT_PRESET_GROUP_COPY[group.family]
                : VISUAL_ENTERTAINMENT_PRESET_GROUP_COPY_EN[group.family]),
            }))
          : AUTO_REVIEW_CREATIVE_PRESET_GROUPS
        ).map(group => {
          const selected =
            autoReviewCreativePresets.find(
              preset => preset.family === group.family
            )?.presetId ?? "";
          const options = [
            { id: "", label: "Auto", description: "ให้ระบบเลือกเอง" },
            ...AUTO_REVIEW_CREATIVE_PRESET_OPTIONS.filter(
              option => option.family === group.family
            ).map(option => ({
              ...option,
              label:
                autoReviewContentMode === "visual_entertainment"
                  ? isThaiLocale
                    ? VISUAL_ENTERTAINMENT_PRESET_OPTION_LABELS[option.id] ??
                      option.label
                    : VISUAL_ENTERTAINMENT_PRESET_OPTION_LABELS_EN[option.id] ??
                      option.label
                  : option.label,
            })),
          ];
          return (
            <div key={group.family}>
              {renderCharacterChoiceGroup(
                group.title,
                options,
                selected,
                value => selectAutoReviewCreativePreset(group.family, value)
              )}
              <p className="mt-1 text-xs leading-5 text-slate-500">
                {group.description}
              </p>
            </div>
          );
        })}
        {isAutoReviewJobSetupRoute ? (
          <Selector
            label="แนวทางการกำกับวิดีโอ"
            options={[...creativeModeOptions]}
            value={creativeMode}
            onChange={value => {
              const option = creativeModeOptions.find(item => item.value === value);
              if (option) setCreativeMode(option.value);
            }}
          />
        ) : null}
        {isAutoReviewJobSetupRoute &&
        !isProductlessAutoReview &&
        !["visual_entertainment", "documentary_visual_explainer"].includes(autoReviewContentMode) &&
        creativeMode !== "legacy" ? (
          <Selector
            label="รูปแบบการนำเสนอสินค้า"
            options={[...creativeFormatOptions]}
            value={creativeFormat}
            onChange={value => {
              const option = creativeFormatOptions.find(item => item.value === value);
              if (option) setCreativeFormat(option.value);
            }}
          />
        ) : null}
        {hybridAvailable ? (
          <CheckboxInput
            label="เพิ่มแอนิเมชันช่วยเล่าเรื่อง"
            description="เพิ่มป้ายข้อความหรือแผนภาพในช็อตที่เหมาะสมเมื่อรวมวิดีโอด้วย Remotion"
            value={hybridShotPlanning}
            onChange={setHybridShotPlanning}
          />
        ) : null}
        {isAutoReviewJobSetupRoute ? (
          <CheckboxInput
            label="รวมเป็นวิดีโอร่างเมื่อใช้การผลิตอัตโนมัติ"
            description="ใช้คลิปเดิมและภาพอ้างอิงที่มี ระบบส่งงานเรนเดอร์ร่างหนึ่งครั้งโดยไม่สร้างคลิป AI เพิ่ม"
            value={allowBasicVideoFallback}
            onChange={setAllowBasicVideoFallback}
          />
        ) : null}
        {!['visual_entertainment', 'documentary_visual_explainer'].includes(autoReviewContentMode) ? (
          <CheckboxInput
            label="ไม่ใส่โปรโมชัน ราคา หรือของแถมในไอเดียและเนื้อหารีวิว"
            description={
              autoReviewExcludePromotionalContent
                ? "ค่าเริ่มต้น: งดราคา ส่วนลด คูปอง ซื้อ 1 แถม 1 และของแถมในไอเดียกับบทรีวิว"
                : "อนุญาตให้กล่าวถึงราคาและข้อเสนอที่มีหลักฐานในข้อมูลสินค้า โดยระบบจะไม่แต่งข้อมูลเพิ่ม"
            }
            value={autoReviewExcludePromotionalContent}
            onChange={setAutoReviewExcludePromotionalContent}
            isDisabled={
              Boolean(conceptSelectionRunId) ||
              startAutoStoryboardReviewMutation.isPending
            }
          />
        ) : null}
        {effectiveAutoReviewLaunchMode !== "auto_storyboard_review" ? (
          <div>
            {renderCharacterDetailField(
              "คำกำกับการเคลื่อนไหวในวิดีโอ (ไม่บังคับ)",
              autoReviewMotionDirection,
              setAutoReviewMotionDirection,
              autoReviewContentMode === "visual_entertainment"
                ? "เช่น หุ่นยนต์พยายามทำตามคำสั่งจากดวงจันทร์จนเกิดเหตุการณ์เหนือจริง แล้วจบด้วยการเปิดเผยความสัมพันธ์ระหว่างตัวละคร"
                : "เช่น นางแบบหยิบขวดแชมพูขึ้นมา กดหัวปั๊มให้แชมพูไหลลงบนฝ่ามือ นำมาชะโลมบนศีรษะ เกิดฟองนุ่มทั่วเส้นผม แล้วปิดท้ายด้วยการโชว์สินค้าให้เห็นชัดเจน"
            )}
            <p className="mt-1 text-xs leading-5 text-slate-500">
              ใช้กำกับท่วงท่า/ลำดับการเคลื่อนไหวของวิดีโอ (โหมดวิดีโอ)
            </p>
          </div>
        ) : null}
      </div>
      {selectedAudioCreativePreset?.presetId === "audio_thai_tts" ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
          เลือกเสียงไทยแบบ TTS แยก: ระบบจะใช้บทพูดจาก storyboard/shot voiceover
          เป็น source เดียว และจะไม่สั่งให้โมเดลวิดีโอสร้างเสียงไทยเอง
          โดยเฉพาะเมื่อใช้ Seedance 2.0
        </p>
      ) : null}
      <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
        {autoReviewContentMode === "visual_entertainment" ||
        autoReviewFormat ||
        (autoReviewContentMode !== "visual_entertainment" && autoReviewTone) ||
        effectiveAutoReviewStorytellingStructure ||
        selectedCreativePresetLabels.length > 0
          ? compactStringList([
              autoReviewContentMode === "visual_entertainment"
                ? visualEntertainmentSelectedFormats.length > 0
                  ? `${visualEntertainmentCopy.formatSummaryLabel}: ${visualEntertainmentSelectedFormats
                      .map(format =>
                        isThaiLocale
                          ? VISUAL_ENTERTAINMENT_FORMAT_LABELS_TH[format] ?? format
                          : format
                      )
                      .join(", ")}`
                  : `${visualEntertainmentCopy.formatSummaryLabel}: ${
                      isThaiLocale ? "ให้ AI เลือกหรือคิดขึ้นใหม่" : "AI chooses or invents"
                    }`
                : null,
              autoReviewContentMode === "visual_entertainment" &&
              visualEntertainmentSelectedDynamics.length > 0
                ? `${visualEntertainmentCopy.dynamicsSummaryLabel}: ${visualEntertainmentSelectedDynamics
                    .map(dynamic =>
                      isThaiLocale
                        ? VISUAL_ENTERTAINMENT_DYNAMIC_LABELS_TH[dynamic] ?? dynamic
                        : dynamic
                    )
                    .join(", ")}`
                : null,
              autoReviewContentMode === "visual_entertainment" &&
              visualEntertainmentStoryTopic.trim()
                ? `${isThaiLocale ? "หัวข้อ" : "Topic"}: ${visualEntertainmentStoryTopic.trim().slice(0, 120)}`
                : null,
              autoReviewContentMode !== "visual_entertainment" && autoReviewFormat
                ? `Format: ${selectedReviewFormat?.label ?? autoReviewFormat}`
                : null,
              autoReviewContentMode !== "visual_entertainment" && autoReviewTone
                ? `Tone: ${selectedEmotionLabel ?? selectedReviewTone?.label ?? autoReviewTone}`
                : null,
              autoReviewContentMode !== "visual_entertainment" &&
              effectiveAutoReviewStorytellingStructure
                ? `Storytelling: ${
                    selectedStorytellingStructure?.label ??
                    effectiveAutoReviewStorytellingStructure
                  }`
                : null,
              selectedCreativePresetLabels.length > 0
                ? `Presets: ${selectedCreativePresetLabels.join(" · ")}`
                : null,
            ]).join(" · ")
          : "Auto: ไม่ส่ง directive เพิ่ม ระบบใช้ creative planner ปัจจุบัน"}
      </p>
    </section>
  );

  const autoVideoGenerationChoicePanel = (
    <section
      className="rounded-lg border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-900 dark:bg-sky-950/30"
      aria-label="ตัวเลือกการสร้างคลิปวิดีโอ"
      data-testid="auto-review-video-generation-choice"
    >
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={autoReviewGenerateVideo}
          onChange={event => setAutoReviewGenerateVideo(event.target.checked)}
          className="mt-1 h-4 w-4 rounded border-sky-300 text-sky-700 focus:ring-sky-600"
          aria-label="สร้างคลิปวิดีโอและรวมช็อตต่ออัตโนมัติ"
          data-testid="auto-review-generate-video-checkbox"
        />
        <span>
          <span className="block text-sm font-semibold text-sky-950 dark:text-sky-100">
            สร้างคลิปวิดีโอและรวมช็อตต่ออัตโนมัติ
          </span>
          <span className="mt-1 block text-xs leading-5 text-sky-800 dark:text-sky-200">
            {autoReviewGenerateVideo
              ? "เมื่อ Prompt วิดีโอครบ ระบบจะสร้างคลิป ใส่เสียง และประกอบวิดีโอต่อ"
              : "ค่าเริ่มต้น: หยุดเมื่อสร้าง Prompt วิดีโอครบทุกช็อต ยังไม่สร้างคลิปหรือรวมวิดีโอ"}
          </span>
        </span>
      </label>
    </section>
  );

  const autoStoryboardPlanForSummary =
    ideaGenerationLocked &&
    autoStoryboardPlan &&
    autoStoryboardPlan.primaryAction.actionId ===
      "start_auto_storyboard_review"
      ? {
          ...autoStoryboardPlan,
          primaryAction: {
            ...autoStoryboardPlan.primaryAction,
            disabled: true,
          },
        }
      : autoStoryboardPlan;
  const autoStoryboardReviewSurface =
    isAutoReviewJobSetupRoute && showAutoStoryboardReviewSurface ? (
      <div className="mt-4 space-y-3">
        {autoStoryboardPlan?.primaryAction.actionId ===
          "resume_auto_storyboard_review" && autoStoryboardPlan.activeRunId ? (
          <div className="rounded-lg border border-sky-200 bg-sky-50 p-4 shadow-sm dark:border-sky-800 dark:bg-sky-950/30">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-sky-900 dark:text-sky-100">
                  พบงาน Auto Storyboard Review เดิมที่ยังต่อได้
                </p>
                <p className="mt-1 text-sm leading-6 text-sky-800 dark:text-sky-100/85">
                  งานนี้มีเฟรมพร้อมแล้ว ระบบจะกลับไปทำต่อจาก run
                  เดิมถ้าคุณยืนยัน
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                className="bg-sky-700 text-white hover:bg-sky-800"
                aria-label="ทำงานต่อจากงานเดิม"
                onClick={() => startAutoStoryboardReview()}
              >
                <RefreshCw className="mr-2 h-4 w-4" />
                ทำงานต่อจากงานเดิม
              </Button>
            </div>
          </div>
        ) : null}
        <MarketplaceAutoReviewLaunchModeSwitch
          value={effectiveAutoReviewLaunchMode}
          onChange={setAutoReviewLaunchMode}
          autoEnabled={Boolean(
            autoStoryboardPlanLoading ||
            autoStoryboardPlan?.access.capabilities.canAccessAuto
          )}
          standardAvailable={Boolean(
            autoStoryboardPlan?.standardOrderAvailable ?? true
          )}
          showStandardOption={!isAutoReviewJobSetupRoute}
        />
        {autoVideoGenerationChoicePanel}
        {autoStoryboardPlanErrored ? (
          <div
            className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-100"
            role="status"
            aria-live="polite"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  {hyperframesCopy.autoPlanLoadFailed}
                </div>
                <p className="mt-1 leading-6 text-amber-800 dark:text-amber-200">
                  {hyperframesCopy.autoPlanLoadFailedDescription}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={autoStoryboardPlanRetrying}
                  onClick={() => void autoStoryboardPlanQuery.refetch()}
                >
                  <RefreshCw
                    className={`mr-2 h-4 w-4 ${
                      autoStoryboardPlanRetrying ? "animate-spin" : ""
                    }`}
                  />
                  {hyperframesCopy.retryAutoPlan}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setAutoReviewLaunchMode("standard_order")}
                >
                  {hyperframesCopy.useStandardOrder}
                </Button>
              </div>
            </div>
          </div>
        ) : effectiveAutoReviewLaunchMode === "auto_storyboard_review" ? (
          <>
            <AutoStoryboardReviewPlanSummary
              plan={autoStoryboardPlanForSummary}
              loading={autoStoryboardPlanQuery.isLoading}
              starting={startAutoStoryboardReviewMutation.isPending}
              updating={autoStoryboardPlanRefreshingForOverrides}
              onStart={startAutoStoryboardReview}
              visualEntertainmentIdeaGeneration={
                isAutoReviewJobSetupRoute &&
                [
                  "visual_entertainment",
                  "documentary_visual_explainer",
                ].includes(autoReviewContentMode)
              }
              generatingVisualEntertainmentIdeas={
                generateVisualEntertainmentIdeasMutation.isPending ||
                generateDocumentaryVisualExplainerIdeasMutation.isPending
              }
              onGenerateVisualEntertainmentIdeas={
                autoReviewContentMode === "documentary_visual_explainer"
                  ? requestFreshDocumentaryVisualExplainerIdeas
                  : requestFreshVisualEntertainmentIdeas
              }
              ideaGenerationCopy={
                autoReviewContentMode === "documentary_visual_explainer"
                  ? {
                      generateLabel: documentaryVisualExplainerCopy.generateLabel,
                      generatingLabel: isThaiLocale
                        ? "กำลังค้นคว้าหัวข้อและสร้างไอเดีย..."
                        : "Researching topics and generating ideas...",
                      purpose: isThaiLocale
                        ? "ระบบใช้ skill สารคดีค้นคว้าจากเว็บและแนบแหล่งอ้างอิง ก่อนคุณเลือกไอเดียไปทำภาพอธิบาย"
                        : "The documentary skill researches the web and cites sources before you choose an idea for visual explanation.",
                      selectedLabel: documentaryVisualExplainerCopy.selectedLabel,
                    }
                  : undefined
              }
              onUseStandard={() => setAutoReviewLaunchMode("standard_order")}
              showStandardAction={!isAutoReviewJobSetupRoute}
              workbenchMode={isAutoReviewJobSetupRoute}
              selectedVisualEntertainmentIdea={Boolean(
                isAutoReviewJobSetupRoute &&
                  ((autoReviewContentMode === "visual_entertainment" &&
                    visualEntertainmentSelectedIdeaId) ||
                    (autoReviewContentMode ===
                      "documentary_visual_explainer" &&
                      documentaryVisualExplainerSelectedIdeaId))
              )}
              hasSelectedMinorCharacter={autoReviewHasSelectedMinorCharacter}
              showActiveRunStatus={!isAutoReviewJobSetupRoute}
              onResetToAuto={() => {
                setAutoStoryboardOverrides(retainAutoStoryboardModelOverrides);
                setAutoReviewShotDurationSeconds(undefined);
                setAutoReviewStagedShotCount(4);
                setShowAutoStoryboardAdvanced(false);
              }}
              qualityModeControl={
                <AutoStoryboardQualityModeControl
                  value={autoStoryboardOverrides}
                  onChange={setAutoStoryboardOverrides}
                />
              }
              qualityModeRepairRounds={autoStoryboardQualityModeRounds}
              stagedShotCount={autoReviewStagedShotCount}
              onStagedShotCountChange={setAutoReviewStagedShotCount}
              shotDurationSeconds={autoReviewShotDurationSeconds}
              onShotDurationSecondsChange={setAutoReviewShotDurationSeconds}
            />
            {conceptSelectionRunId ? (
              <StagedCheckpointReviewSurface
                runId={conceptSelectionRunId}
                preferredImageModel={autoStoryboardSelectedImageModel}
                productName={firstCompactText(
                  item.productName,
                  item.title,
                  item.name
                )}
                productDescription={compactText(item.descriptionText)}
                productAiCategory={savedMarketplaceAiCategoryLabel(
                  productComplianceProfile.data
                )}
                onStoryConceptConfirmed={() => {
                  window.location.assign(
                    `/marketplace/auto-review/${encodeURIComponent(conceptSelectionRunId)}`
                  );
                }}
              />
            ) : null}
            <AutoStoryboardFrameStrategyCard
              enabled={sequentialStrategyEnabled}
              defaultFrameStrategy={autoStoryboardDefaultFrameStrategy}
              plan={autoStoryboardPlan}
              value={autoStoryboardOverrides}
              onChange={setAutoStoryboardOverrides}
            />
            {characterChoicePanel}
            {creativeDirectionPanel}
            <AutoStoryboardStoryMotionFields
              value={autoStoryboardOverrides}
              onChange={setAutoStoryboardOverrides}
            />
            <section
              className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/70 p-4 shadow-sm dark:border-sky-900 dark:bg-sky-950/30"
              aria-label={
                isThaiLocale
                  ? "ภาษาสำหรับสร้าง Auto Storyboard"
                  : "Auto Storyboard language settings"
              }
            >
              <div>
                <h3 className="text-sm font-semibold text-sky-950 dark:text-sky-100">
                  {isThaiLocale
                    ? "ภาษาเนื้อหาแยกตามประเภท"
                    : "Content languages by type"}
                </h3>
                <p className="mt-1 text-xs leading-5 text-sky-800 dark:text-sky-200">
                  {isThaiLocale
                    ? "เลือกภาษาเรื่องย่อ บทพูด และ Prompt แยกกันได้ ระบบจะใช้ค่าชุดนี้เป็นค่าเริ่มต้นของ Job และยังเปลี่ยนใหม่รายช็อตใน Job Workbench ได้"
                    : "Choose separate languages for the summary, dialogue, and prompts. These settings become the job defaults and can be changed per shot in Job Workbench."}
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                {(
                  [
                    [
                      "summaryLanguage",
                      isThaiLocale ? "ภาษาเรื่องย่อ" : "Summary language",
                    ],
                    [
                      "dialogueLanguage",
                      isThaiLocale ? "ภาษาบทพูด" : "Dialogue language",
                    ],
                    [
                      "promptLanguage",
                      isThaiLocale
                        ? "ภาษา Prompt ภาพ/วิดีโอ"
                        : "Image/video prompt language",
                    ],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="space-y-1 text-xs font-medium text-sky-950 dark:text-sky-100"
                  >
                    <span>{label}</span>
                    <select
                      value={autoReviewLanguagePlan[key]}
                      onChange={event =>
                        setAutoReviewLanguagePlan(current => ({
                          ...current,
                          [key]: event.target.value as "th" | "en",
                        }))
                      }
                      className="min-h-10 w-full rounded-md border border-sky-200 bg-white px-3 text-sm text-slate-900 dark:border-sky-800 dark:bg-slate-950 dark:text-slate-100"
                      data-testid={`auto-review-language-${key}`}
                    >
                      <option value="th">ไทย</option>
                      <option value="en">English</option>
                    </select>
                  </label>
                ))}
              </div>
            </section>
            {/* Feature 136 (section 11) — SequentialEvidenceReviewPanel renders
              SequentialGuardianNotice internally per its own composition
              order (disclosure header -> guardian notice -> highlights ->
              needsConfirmation -> free-text fields); writes through the
              SAME `autoStoryboardOverrides` state as the advanced panel
              below, never a separate payload. */}
            <SequentialEvidenceReviewPanel
              enabled={sequentialStrategyEnabled && sequentialStrategySelected}
              evidencePreview={autoStoryboardEvidencePreview}
              value={autoStoryboardOverrides}
              onChange={setAutoStoryboardOverrides}
              guardian={autoReviewGuardianState}
              onOpenCharacterUpload={() =>
                setAutoReviewCharacterMode("uploaded_reference")
              }
            />
            <AutoStoryboardAdvancedOverrides
              plan={autoStoryboardPlan}
              open={showAutoStoryboardAdvanced}
              onOpenChange={setShowAutoStoryboardAdvanced}
              value={autoStoryboardOverrides}
              onChange={setAutoStoryboardOverrides}
              onImageModelChange={setAutoReviewImageModel}
              sequentialStrategyEnabled={sequentialStrategyEnabled}
              defaultFrameStrategy={autoStoryboardDefaultFrameStrategy}
              onResetToAuto={() => {
                setAutoStoryboardOverrides(retainAutoStoryboardModelOverrides);
                setAutoReviewShotDurationSeconds(undefined);
                setAutoReviewStagedShotCount(4);
                setShowAutoStoryboardAdvanced(false);
              }}
              imageModelOptions={autoReviewImageModelOptions.map(option => ({
                value: option.value,
                label: `${option.label} (${option.transport === "mcp" ? "MCP" : "API"}${option.provider ? ` • ${option.provider}` : ""}${option.value === "codex-cli-image-generation" && option.runnerReady !== true ? ` • ${option.runnerReady === false ? "Runner ยังไม่พร้อม" : "ตรวจสถานะ Runner"}` : ""})`,
              }))}
              videoModelOptions={autoReviewVideoModelOptions.map(option => ({
                value: option.value,
                label: `${option.label} (${option.transport === "mcp" ? "MCP" : "API"}${option.provider ? ` • ${option.provider}` : ""})`,
              }))}
              shotDurationSeconds={autoReviewShotDurationSeconds}
              onShotDurationSecondsChange={setAutoReviewShotDurationSeconds}
              stagedShotCount={autoReviewStagedShotCount}
              onStagedShotCountChange={setAutoReviewStagedShotCount}
              visionQaModelOptions={autoReviewVisionQaModelOptions}
              storyPlanningModelOptions={autoReviewStoryPlanningModelOptions}
              videoSegmentPreview={{
                loading: autoStoryboardVideoSegmentPreviewQuery.isFetching,
                error:
                  autoStoryboardVideoSegmentPreviewQuery.error?.message ?? null,
                effectiveMode:
                  autoStoryboardVideoSegmentPreviewQuery.data?.videoSegmentPlan
                    .effectiveMode ?? null,
                creditSource:
                  autoStoryboardVideoSegmentPreviewQuery.data?.creditEstimate
                    .creditSource ?? null,
                fallbackReason:
                  autoStoryboardVideoSegmentPreviewQuery.data?.fallbackReason ??
                  null,
                segments:
                  autoStoryboardVideoSegmentPreviewQuery.data?.videoSegmentPlan.segments.map(
                    segment => ({
                      segmentId: segment.segmentId,
                      shotIds: segment.shotIds,
                      durationSeconds: segment.durationSeconds,
                      referenceMode: segment.referenceMode,
                    })
                  ) ?? [],
                warnings:
                  autoStoryboardVideoSegmentPreviewQuery.data?.warnings ?? [],
              }}
            />
            {selectedAutoStoryboardMcpProviderKey ? (
              <div className="rounded-lg border bg-white p-4">
                <McpConnectionPicker
                  assetType={
                    selectedAutoStoryboardVideoModelProviderKey
                      ? "video"
                      : "image"
                  }
                  providerKey={selectedAutoStoryboardMcpProviderKey}
                  value={autoReviewMcpConnectionId}
                  sharedGroupId={autoReviewMcpSharedGroupId}
                  onChange={setAutoReviewMcpConnectionId}
                  onSharedGroupChange={setAutoReviewMcpSharedGroupId}
                />
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    ) : null;
  const showStandardOrderControlPanel = shouldShowStandardOrderControls({
    autoSurfaceVisible: showAutoStoryboardReviewSurface,
    effectiveLaunchMode: effectiveAutoReviewLaunchMode,
  });

  if (isAutoReviewJobSetupRoute) {
    const setupProductName =
      compactText(item.productName) || compactText(item.title) || productId;
    const setupProductImageCount = productImageOptions.length;

    return (
      <main className="min-h-dvh bg-[radial-gradient(circle_at_top,_rgba(124,58,237,0.08),_transparent_42%),#f8fafc] px-3 py-4 text-slate-900 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <nav
            aria-label={isThaiLocale ? "เส้นทางตั้งค่างาน" : "Job setup path"}
            className="mb-4 flex flex-wrap items-center gap-2 text-xs text-slate-500"
          >
            <Link
              href="/marketplace-capture"
              className="transition hover:text-slate-950"
            >
              Marketplace Capture
            </Link>
            <span aria-hidden="true">/</span>
            <Link
              href={
                isProductlessAutoReview
                  ? "/marketplace/auto-review"
                  : `/marketplace-capture/products/${encodeURIComponent(productId)}`
              }
              className="max-w-[18rem] truncate transition hover:text-slate-950"
            >
              {isProductlessAutoReview ? "Auto Review" : setupProductName}
            </Link>
            <span aria-hidden="true">/</span>
            <span className="font-medium text-slate-700">
              {autoReviewContentMode === "visual_entertainment"
                ? isThaiLocale
                  ? "สร้างเรื่องบันเทิงด้วยภาพ"
                  : "Create Visual Entertainment"
                : isThaiLocale
                  ? "สร้าง Job Review"
                  : "Create Job Review"}
            </span>
          </nav>

          <div className="grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
            <MarketplaceAutoReviewJobNavigator
              runs={autoReviewRunItems}
              selectedRunId={null}
              loading={autoReviewRuns.isFetching}
              productId={productId}
              setupMode
              onOpenRun={runId =>
                setLocation(
                  `/marketplace/auto-review/${encodeURIComponent(runId)}`
                )
              }
              onCreateNew={() =>
                setLocation(
                  `/marketplace/auto-review/new/${encodeURIComponent(productId)}`
                )
              }
              className="order-2 xl:order-1 xl:sticky xl:top-4 xl:h-[calc(100dvh-2rem)] xl:min-h-0"
            />

            <div className="min-w-0 order-1 space-y-4 xl:order-2">
          <header className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-white shadow-xl shadow-violet-950/10">
            <div className="flex flex-wrap items-start justify-between gap-5 p-5 sm:p-7">
              <div className="min-w-0">
                <Link
                  href={
                    isProductlessAutoReview
                      ? "/marketplace/auto-review"
                      : `/marketplace-capture/products/${encodeURIComponent(productId)}`
                  }
                  className="inline-flex min-h-11 items-center rounded-lg text-sm text-slate-300 transition hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
                >
                  <ArrowLeft className="mr-1.5 h-4 w-4" />
                  {isProductlessAutoReview
                    ? isThaiLocale ? "กลับหน้า Auto Review" : "Back to Auto Review"
                    : isThaiLocale ? "กลับรายละเอียดสินค้า" : "Back to product details"}
                </Link>
                <div className="mt-5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">
                  <Sparkles className="h-4 w-4" /> Marketplace Auto Review
                </div>
                <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                  {isProductlessAutoReview
                    ? autoReviewContentMode ===
                      "documentary_visual_explainer"
                      ? "Documentary & Visual Explainer · N/A"
                      : isThaiLocale
                        ? "สร้างเรื่องบันเทิงด้วยภาพ · N/A"
                        : "Create Visual Entertainment · N/A"
                    : autoReviewContentMode === "visual_entertainment"
                      ? isThaiLocale
                        ? "ตั้งค่าคลิปบันเทิงด้วยภาพ"
                        : "Set up Visual Entertainment"
                      : isThaiLocale ? "ตั้งค่า Job Review" : "Set up Job Review"}
                </h1>
                <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
                  {isProductlessAutoReview
                    ? autoReviewContentMode ===
                      "documentary_visual_explainer"
                      ? isThaiLocale
                        ? "ค้นคว้าหัวข้อความรู้และสร้างภาพอธิบายโดยไม่ผูกสินค้า แล้วตรวจร่างใน Job Workbench ก่อนใช้เครดิต"
                        : "Research a knowledge topic and create visual explainers without a product, then review the draft in Job Workbench before using credits."
                      : isThaiLocale
                        ? "ใช้ workflow Auto Review เพื่อสร้างเรื่องบันเทิงด้วยภาพโดยไม่ผูกสินค้า แล้วตรวจร่างเรื่องและ storyboard ใน Job Workbench"
                        : "Create a Visual Entertainment story without a product, then review the story and storyboard draft in Job Workbench."
                    : autoReviewContentMode === "visual_entertainment"
                      ? isThaiLocale
                        ? "สร้างเรื่องและภาพยนตร์สั้นเป็นหลัก ใช้ข้อมูลหรือภาพสินค้าเมื่อเข้ากับเรื่อง แล้วตรวจร่างใน Job Workbench ก่อนใช้เครดิต"
                        : "Build a story and cinematic short first. Use product details or images only when they fit, then review the draft in Job Workbench before using credits."
                      : isThaiLocale
                        ? "เลือกสินค้าและขอบเขตข้อมูลอ้างอิง แล้วตรวจแต่ละ checkpoint ใน Job Workbench ก่อนใช้เครดิต"
                        : "Choose a product and reference scope, then review each checkpoint in Job Workbench before using credits."}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/10 px-3 py-1.5">
                    <Package className="h-3.5 w-3.5" /> {setupProductName}
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/10 px-3 py-1.5">
                    {isThaiLocale ? "รหัสสินค้า" : "Product ID"}: {productId}
                  </span>
                  {socialGrowthActionId ? (
                    <span role="status" aria-live="polite" className="rounded-full border border-sky-300/30 bg-sky-300/10 px-3 py-1.5 text-sky-100">
                      {socialGrowthContext
                        ? `${isThaiLocale ? "คำแนะนำ Social Growth" : "Social Growth brief"}: ${socialGrowthContext.contentObjective}${socialGrowthContext.contentKeywords.length ? ` · ${socialGrowthContext.contentKeywords.join(", ")}` : ""}`
                        : socialGrowthContextQuery.isFetching
                          ? (isThaiLocale ? "กำลังตรวจสอบคำแนะนำ Social Growth…" : "Checking Social Growth brief…")
                          : (isThaiLocale ? "โหลดคำแนะนำ Social Growth ไม่สำเร็จ" : "Social Growth brief could not be loaded")}
                    </span>
                  ) : null}
                  {!isProductlessAutoReview ? (
                    <span className="rounded-full border border-white/10 bg-white/10 px-3 py-1.5">
                      {isThaiLocale
                        ? `รูปอ้างอิง ${setupProductImageCount} รูป`
                        : `${setupProductImageCount} reference images`}
                    </span>
                  ) : null}
                </div>
              </div>
              <LocaleToggle className="shrink-0" />
            </div>
            <div className="grid gap-px border-t border-white/10 bg-white/10 sm:grid-cols-3">
              <div className="bg-white/[0.04] px-5 py-4 sm:px-7">
                <p className="text-xs font-semibold uppercase tracking-wide text-violet-300">
                  {isThaiLocale ? "1 · ขอบเขต" : "1 · Scope"}
                </p>
                <p className="mt-1 text-sm text-slate-200">
                  {isProductlessAutoReview
                    ? isThaiLocale
                      ? "ใช้ตัวละครและแนวทางเรื่องเป็นบริบท"
                      : "Use story guidance and characters as context"
                    : isThaiLocale
                      ? "ใช้ข้อมูลสินค้านี้เป็นต้นทาง"
                      : "Use this product as the source"}
                </p>
              </div>
              <div className="bg-white/[0.04] px-5 py-4 sm:px-7">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-300">
                  {isThaiLocale ? "2 · จุดตรวจสอบ" : "2 · Checkpoint"}
                </p>
                <p className="mt-1 text-sm text-slate-200">
                  {isThaiLocale
                    ? "ตรวจและย้อนแก้ได้ทุกขั้นตอน"
                    : "Review and revise at each checkpoint"}
                </p>
              </div>
              <div className="bg-white/[0.04] px-5 py-4 sm:px-7">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                  {isThaiLocale ? "3 · เครดิต" : "3 · Credit"}
                </p>
                <p className="mt-1 text-sm text-slate-200">
                  {isThaiLocale
                    ? "ใช้เครดิตเมื่อกดยืนยันเท่านั้น"
                    : "Credits are used only after confirmation"}
                </p>
              </div>
            </div>
            {!isProductlessAutoReview ? (
              <MarketplaceAutoReviewCompliancePanel productId={productId} />
            ) : null}
          </header>

          {!isProductlessAutoReview ? (
            <MarketplaceAutoReviewProductImagePicker
              images={productImageOptions}
              productName={setupProductName}
              productAiCategory={savedMarketplaceAiCategoryLabel(
                productComplianceProfile.data
              )}
              productDescription={compactText(item.descriptionText)}
              productHref={`/marketplace-capture/products/${encodeURIComponent(productId)}`}
              primaryImageId={resolvedProductAnchorImage?.id ?? null}
              selectedSupportingImageIds={autoReviewSelectedProductAngleImageIds}
              angleLabelsByImageId={autoReviewProductAngleLabelsByImageId}
              sequentialEnabled={sequentialStrategyEnabled && sequentialStrategySelected}
              capacity={autoReviewReferenceCapacityMeter}
              modelLabel={
                autoStoryboardOverrides.imageModel ||
                autoStoryboardPlan?.defaults.imageModel ||
                ""
              }
              onPrimaryChange={selectProductAnchor}
              onToggleSupportingImage={toggleAutoReviewReferenceSelect}
              onAngleLabelChange={handleAutoReviewAngleLabelChange}
            />
          ) : null}

          {autoStoryboardReviewSurface ? (
            <section
              className="mt-4 rounded-2xl border border-violet-200 bg-white p-4 shadow-sm md:p-6"
              aria-label="ตั้งค่า Auto Review Job"
            >
              {autoStoryboardReviewSurface}
            </section>
          ) : (
            <section
              className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950"
              role="alert"
            >
              <p className="font-semibold">
                {autoReviewContentMode === "visual_entertainment"
                  ? "ยังไม่สามารถสร้าง Visual Entertainment ได้"
                  : "ยังไม่สามารถสร้าง Job Review ได้"}
              </p>
              <p className="mt-1 leading-6">
                ตรวจสิทธิ์ Auto Review หรือกลับไปตรวจข้อมูลสินค้าก่อน
                แล้วลองใหม่อีกครั้ง
              </p>
            </section>
          )}
            </div>
          </div>
        </div>
        {runawayReviewDialog}
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900 md:px-6">
      <input
        ref={characterAnchorUploadInputRef}
        type="file"
        accept="image/jpeg,image/png,image/gif,image/webp,image/svg+xml"
        className="hidden"
        onChange={handleUploadCharacterAnchor}
      />
      <input
        ref={environmentAnchorUploadInputRef}
        type="file"
        accept="image/jpeg,image/png,image/gif,image/webp,image/svg+xml"
        className="hidden"
        onChange={handleUploadEnvironmentAnchor}
      />
      <div
        className={`mx-auto grid max-w-[1800px] gap-5 ${
          isAutoReviewJobSetupRoute
            ? "xl:grid-cols-[280px_minmax(0,1fr)_420px]"
            : "xl:grid-cols-[minmax(0,1fr)_420px]"
        }`}
      >
        {isAutoReviewJobSetupRoute ? (
          <MarketplaceAutoReviewJobNavigator
            runs={autoReviewRunItems}
            selectedRunId={null}
            loading={autoReviewRuns.isFetching}
            productId={productId}
            setupMode
            onOpenRun={runId =>
              setLocation(`/marketplace/auto-review/${encodeURIComponent(runId)}`)
            }
            onCreateNew={() =>
              setLocation(
                `/marketplace/auto-review/new/${encodeURIComponent(productId)}`
              )
            }
            className="xl:sticky xl:top-4 xl:h-[calc(100dvh-2rem)] xl:min-h-0"
          />
        ) : null}
        <div className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/marketplace-capture">
                <Button type="button" variant="outline" size="sm">
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  Back to Marketplace Capture
                </Button>
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => product.refetch()}
              >
                <RefreshCw className="mr-2 h-4 w-4" />
                Refresh
              </Button>
            </div>
            <LocaleToggle className="shrink-0" />
          </div>

          <section
            className="sticky top-2 z-30 flex flex-col gap-3 rounded-xl border border-sky-200 bg-white/95 p-3 shadow-md backdrop-blur sm:flex-row sm:items-center sm:justify-between xl:hidden"
            aria-label={
              isThaiLocale
                ? "เข้าถึงการตั้งค่ารีวิววิดีโอ"
                : "Quick access to video review settings"
            }
          >
            <header className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">
                {isThaiLocale ? "ตั้งค่ารีวิววิดีโอ" : "Set up video review"}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                {isThaiLocale
                  ? "ตั้งค่างานและตรวจขั้นตอนใน Job Workbench"
                  : "Configure and review the workflow in Job Workbench"}
              </p>
            </header>
            <Link
              href={`/marketplace/auto-review/new/${encodeURIComponent(productId)}`}
              className="shrink-0"
            >
              <Button
                type="button"
                className="min-h-11 w-full bg-slate-900 text-white shadow-sm hover:bg-slate-800 focus-visible:ring-sky-300 sm:w-auto"
              >
                <Sparkles className="mr-2 h-4 w-4" />
                {isThaiLocale ? "ตั้งค่ารีวิววิดีโอ" : "Set up video review"}
              </Button>
            </Link>
          </section>

          {!isAutoReviewJobSetupRoute ? (
            <section
              className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-white shadow-xl shadow-slate-950/10"
              aria-label="Auto Review jobs"
            >
              <div className="flex flex-wrap items-start justify-between gap-5 p-5 sm:p-6">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-violet-300">
                    <Sparkles className="h-4 w-4" /> Auto Review Jobs
                  </div>
                  <h2 className="mt-2 text-xl font-semibold text-white">
                    งานวิดีโอของสินค้านี้
                  </h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">
                    หน้านี้ใช้ดูและแก้ไขข้อมูลสินค้าเท่านั้น
                    การตั้งค่าและการสร้างวิดีโอทำใน Job Workbench แยกต่างหาก
                    โดยระบบจะหยุดรอการตรวจทุก checkpoint ก่อนใช้เครดิตขั้นถัดไป
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-300">
                    <span className="rounded-full border border-white/10 bg-white/10 px-3 py-1.5">
                      สินค้า: {productId}
                    </span>
                    <span className="rounded-full border border-white/10 bg-white/10 px-3 py-1.5">
                      รูปอ้างอิง {productImageOptions.length} รูป
                    </span>
                    {activeStagedAutoReviewRun ? (
                      <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1.5 text-amber-200">
                        มี Job ที่ยังทำต่อได้
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 sm:justify-end">
                  <Link
                    href={`/marketplace/auto-review/new/${encodeURIComponent(productId)}`}
                  >
                    <Button
                      type="button"
                      className="min-h-11 bg-slate-900 text-white shadow-md hover:bg-slate-800 focus-visible:ring-sky-300"
                    >
                      <Sparkles className="mr-2 h-4 w-4" />
                      {isThaiLocale
                        ? "ตั้งค่ารีวิววิดีโอ"
                        : "Set up video review"}
                    </Button>
                  </Link>
                  {latestJobWorkbenchRunId ? (
                    <Link
                      href={`/marketplace/auto-review/${encodeURIComponent(latestJobWorkbenchRunId)}`}
                    >
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11 border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white"
                      >
                        <ExternalLink className="mr-2 h-4 w-4" />
                        เปิด Job ล่าสุด
                      </Button>
                    </Link>
                  ) : null}
                </div>
              </div>
              <div className="border-t border-white/10 bg-white/[0.04] px-5 py-3 text-xs text-slate-300 sm:px-6">
                ตรวจเนื้อเรื่อง → แก้บทพูด/shot → ยืนยัน Prompt → สร้างภาพ →
                Storyboard Review / ตรวจผลภาพ → สร้างวิดีโอ → เสียง → ประกอบ
              </div>
            </section>
          ) : null}

          {isAutoReviewJobSetupRoute && autoStoryboardReviewSurface ? (
            <section
              className="rounded-2xl border border-violet-200 bg-white p-4 shadow-sm md:p-6"
              aria-label="Auto Review Job setup"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700">
                    <Sparkles className="h-3.5 w-3.5" />
                    Job Workbench · ตั้งค่างาน
                  </div>
                  <h2 className="mt-3 text-xl font-semibold">
                    {autoReviewContentMode === "visual_entertainment"
                      ? "สร้าง Visual Entertainment โดยใช้สินค้านี้เป็นข้อมูลเสริม"
                      : "สร้าง Job Review สำหรับสินค้านี้"}
                  </h2>
                  <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500">
                    {autoReviewContentMode === "visual_entertainment"
                      ? "เลือกตัวละครและแนวทางสร้างสรรค์ก่อนเริ่ม ระบบจะใช้สินค้าเฉพาะเมื่อเหมาะกับเนื้อเรื่อง และพาไป Workbench เพื่อตรวจแก้ทุก checkpoint ก่อนประกอบวิดีโอ"
                      : "เลือกขอบเขตและข้อมูลอ้างอิงของสินค้าก่อนเริ่ม หลังจากกดเริ่ม ระบบจะพาไป Workbench เพื่อหยุดรอตรวจทุกจุด และแก้ย้อนกลับได้จนกว่าจะยืนยันประกอบวิดีโอ"}
                  </p>
                </div>
                <Link
                  href={`/marketplace-capture/products/${encodeURIComponent(productId)}`}
                >
                  <Button type="button" variant="outline" size="sm">
                    <ArrowLeft className="mr-2 h-4 w-4" /> กลับรายละเอียดสินค้า
                  </Button>
                </Link>
              </div>
              {autoStoryboardReviewSurface}
            </section>
          ) : null}

          <section
            className="rounded-lg border bg-white p-6 shadow-sm"
            aria-label="Product summary"
          >
            <div className="grid gap-5 md:grid-cols-[260px_minmax(0,1fr)]">
              {heroProductImage ? (
                <div className="relative overflow-hidden rounded-lg border border-emerald-200 bg-emerald-50">
                  <div className="absolute left-3 top-3 z-10 rounded-full bg-emerald-700 px-3 py-1 text-xs font-semibold text-white shadow-sm">
                    Hero / Default
                  </div>
                  <div className="absolute right-3 top-3 z-10 flex items-center gap-2">
                    <button
                      type="button"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-slate-700 shadow-sm hover:bg-white"
                      onClick={() =>
                        setPreviewAutoReviewImage({
                          url: compactText((heroProductImage as any).url),
                          title: "Hero / Default image",
                        })
                      }
                      aria-label="ดู Hero image แบบเต็มจอ"
                      title="ดูภาพเต็มจอ"
                    >
                      <Maximize2 className="h-4 w-4" />
                    </button>
                    <a
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-slate-700 shadow-sm hover:bg-white"
                      href={compactText((heroProductImage as any).url)}
                      download
                      target="_blank"
                      rel="noreferrer"
                      aria-label="ดาวน์โหลด Hero image"
                      title="ดาวน์โหลดภาพ"
                    >
                      <Download className="h-4 w-4" />
                    </a>
                  </div>
                  <button
                    type="button"
                    className="block w-full bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
                    onClick={() =>
                      setPreviewAutoReviewImage({
                        url: compactText((heroProductImage as any).url),
                        title: "Hero / Default image",
                      })
                    }
                    aria-label="ดู Hero image แบบเต็มจอ"
                  >
                    <AuthenticatedMediaImage
                      src={compactText((heroProductImage as any).url)}
                      alt=""
                      className="h-72 w-full object-contain p-3 md:h-80"
                    />
                  </button>
                </div>
              ) : (
                <div className="flex h-72 items-center justify-center rounded-lg border border-dashed border-amber-300 bg-amber-50 p-5 text-center text-sm font-medium text-amber-900 md:h-80">
                  ยังไม่ได้ตั้ง Hero / Default image
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-500">
                  {compactText(item.platform)}
                </p>
                {isEditingProduct ? (
                  <input
                    className="mt-2 w-full rounded-md border px-3 py-2 text-2xl font-semibold leading-tight"
                    value={productEditForm.productName}
                    onChange={event =>
                      updateProductEditField("productName", event.target.value)
                    }
                  />
                ) : (
                  <h1 className="mt-2 text-3xl font-semibold leading-tight">
                    {compactText(item.productName)}
                  </h1>
                )}
                {heroProductImage ? (
                  <p className="mt-3 text-sm text-emerald-700">
                    รูปนี้เป็นภาพหลักของระบบสำหรับสินค้า
                    และเป็นค่าเริ่มต้นสำหรับ Product Anchor
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-amber-700">
                    เลือก Hero image จากส่วน Product Images ด้านล่าง
                    เพื่อกำหนดรูปหลักของสินค้า
                  </p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  {isEditingProduct ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        disabled={updateProductDetailsMutation.isPending}
                        onClick={saveProductEdits}
                      >
                        {updateProductDetailsMutation.isPending ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : null}
                        Save
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setProductEditForm(productFormFromCurrent());
                          setIsEditingProduct(false);
                        }}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setIsEditingProduct(true)}
                    >
                      Edit product
                    </Button>
                  )}
                  <Button asChild type="button" variant="default" size="sm">
                    <Link
                      href={`/marketplace-capture/products/${encodeURIComponent(productId)}/compliance`}
                    >
                      <ShieldCheck className="mr-2 h-4 w-4" aria-hidden="true" />
                      {isThaiLocale ? "ดูผลวิเคราะห์และหมวดสินค้า" : "View product analysis & category"}
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={enhanceProductDescriptionMutation.isPending}
                    onClick={() =>
                      enhanceProductDescriptionMutation.mutate({ productId })
                    }
                  >
                    {enhanceProductDescriptionMutation.isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="mr-2 h-4 w-4" />
                    )}
                    Enhance description
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={analyzeProductInsightsMutation.isPending}
                    onClick={() =>
                      analyzeProductInsightsMutation.mutate({ productId })
                    }
                  >
                    {analyzeProductInsightsMutation.isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="mr-2 h-4 w-4" />
                    )}
                    Analyze AI Insights
                  </Button>
                </div>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
              {productPageUrl ? (
                <>
                  <a
                    className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-3 py-2 font-medium text-blue-700 hover:bg-blue-100"
                    href={productPageUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink className="mr-2 h-4 w-4" />
                    เปิดหน้าสินค้าปัจจุบัน
                  </a>
                  <span className="break-all text-xs text-slate-500">
                    {productPageUrl}
                  </span>
                </>
              ) : null}
              {sourceUrl && sourceUrl !== productPageUrl ? (
                <a
                  className="text-blue-700 underline"
                  href={sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Source marketplace page
                </a>
              ) : null}
            </div>
            {itemAffiliateUrls.length > 0 ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                {itemAffiliateUrls.map((affiliateUrl, index) => (
                  <a
                    key={`${affiliateUrl}-${index}`}
                    className="max-w-xl truncate text-emerald-700 underline"
                    href={affiliateUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Affiliate link {index + 1}
                  </a>
                ))}
                <button
                  className="inline-flex items-center rounded border bg-white px-2 py-1 text-xs"
                  type="button"
                  onClick={copyAffiliateLink}
                >
                  <Copy className="mr-1 h-3.5 w-3.5" />
                  Copy
                </button>
              </div>
            ) : null}
            {commissionCheckUrl ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <a
                  className="inline-flex items-center rounded-md border border-orange-200 bg-orange-50 px-3 py-2 font-medium text-orange-700 hover:bg-orange-100"
                  href={commissionCheckUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink className="mr-2 h-4 w-4" />
                  ตรวจคอมมิชชั่นปัจจุบัน
                </a>
                <span className="break-all text-xs text-slate-500">
                  {commissionCheckUrl}
                </span>
              </div>
            ) : null}
            {!isProductlessAutoReview ? (
              <MarketplaceProductSocialCaptionGenerator
                productId={compactText(item.id)}
                hasImage={images.length > 0}
              />
            ) : null}
            <div className="mt-4 rounded-md border bg-slate-50 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded px-2 py-1 text-xs font-medium ${
                    health?.status === "critical"
                      ? "bg-red-100 text-red-700"
                      : health?.status === "warning"
                        ? "bg-amber-100 text-amber-700"
                        : "bg-emerald-100 text-emerald-700"
                  }`}
                >
                  Health: {health?.status ?? "ok"}
                </span>
                <span className="text-sm text-slate-500">
                  Access: {compactText(item.accessType) || "owner"}
                </span>
                <span className="text-sm text-slate-500">
                  Snapshots: {health?.snapshotCount ?? history.length}
                </span>
                <span className="text-sm text-slate-500">
                  Last checked:{" "}
                  {health?.lastCheckedAt
                    ? new Date(health.lastCheckedAt).toLocaleString()
                    : "-"}
                </span>
              </div>
              {health?.warnings?.length ? (
                <ul className="mt-2 space-y-1 text-sm text-amber-700">
                  {health.warnings.map((warning: any) => (
                    <li key={warning.code}>{warning.message}</li>
                  ))}
                </ul>
              ) : null}
            </div>
            <dl className="mt-6 grid gap-4 md:grid-cols-2">
              <div>
                <dt className="text-sm font-medium text-slate-500">Price</dt>
                <dd>
                  {isEditingProduct ? (
                    <input
                      className="mt-1 w-full rounded-md border px-2 py-1 text-sm"
                      value={productEditForm.priceCurrent}
                      onChange={event =>
                        updateProductEditField(
                          "priceCurrent",
                          event.target.value
                        )
                      }
                    />
                  ) : (
                    <>
                      {compactText(item.priceCurrent) || "-"}{" "}
                      {compactText(item.currency) || "THB"}
                    </>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-slate-500">
                  Commission
                </dt>
                <dd>
                  {isEditingProduct ? (
                    <>
                      <input
                        className="mt-1 w-full rounded-md border px-2 py-1 text-sm"
                        value={productEditForm.commissionRatePercent}
                        onChange={event =>
                          updateProductEditField(
                            "commissionRatePercent",
                            event.target.value
                          )
                        }
                      />
                      <div className="mt-1 text-xs text-slate-500">
                        {formatCommissionAmountValue(
                          productEditForm.priceCurrent,
                          productEditForm.commissionRatePercent,
                          item.currency
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        {formatCommissionRateValue(item.commissionRatePercent)}
                      </div>
                      <div className="text-xs text-slate-500">
                        {formatCommissionAmountValue(
                          item.priceCurrent,
                          item.commissionRatePercent,
                          item.currency
                        )}
                      </div>
                    </>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-slate-500">
                  Affiliate links ({affiliateLinksDraftEntries.length}/10)
                </dt>
                <dd>
                  {isEditingProduct ? (
                    <div className="mt-1 flex flex-col gap-1">
                      <textarea
                        className="min-h-28 w-full rounded-md border px-2 py-1 font-mono text-xs"
                        maxLength={40960}
                        placeholder="One http/https affiliate URL per line (up to 10)"
                        value={productEditForm.affiliateUrl}
                        onChange={event =>
                          updateProductEditField(
                            "affiliateUrl",
                            event.target.value
                          )
                        }
                      />
                      <span className="text-xs text-slate-500">
                        {productEditForm.affiliateUrl
                          .split(/\r?\n/)
                          .filter(affiliateUrl => affiliateUrl.trim()).length} / 10 links
                      </span>
                      <button
                        className="inline-flex w-fit items-center rounded border bg-white px-2 py-1 text-xs"
                        type="button"
                        onClick={() => {
                          const affiliateUrl = compactText(
                            productEditForm.affiliateUrl
                          );
                          if (affiliateUrl && navigator.clipboard)
                            void navigator.clipboard
                              .writeText(affiliateUrl)
                              .then(() =>
                                toast.success("Affiliate link copied")
                              );
                        }}
                      >
                        <Copy className="mr-1 h-3.5 w-3.5" />
                        Copy
                      </button>
                    </div>
                  ) : (
                    <div className="mt-1 flex flex-col gap-2">
                      <textarea
                        className="min-h-28 w-full rounded-md border px-2 py-1 font-mono text-xs"
                        maxLength={40960}
                        placeholder="One http/https affiliate URL per line (up to 10)"
                        value={affiliateLinksDraft}
                        onChange={event => setAffiliateLinksDraft(event.target.value)}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-slate-500">
                          One link per line. These links are private to your account.
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            updateProductAffiliateLinksMutation.isPending ||
                            !hasAffiliateLinksDraftChanges
                          }
                          onClick={saveAffiliateLinks}
                        >
                          {updateProductAffiliateLinksMutation.isPending ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          ) : null}
                          Save affiliate links
                        </Button>
                      </div>
                      {itemAffiliateUrls.length > 0 ? (
                        <ul className="space-y-1">
                          {itemAffiliateUrls.map((affiliateUrl, index) => (
                            <li
                              key={`${affiliateUrl}-${index}`}
                              className="flex flex-wrap items-center gap-2"
                            >
                              <a
                                className="max-w-xl truncate text-emerald-700 underline"
                                href={affiliateUrl}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Affiliate link {index + 1}
                              </a>
                              <span className="max-w-xl truncate text-xs text-slate-500">
                                {affiliateUrl}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-xs text-slate-500">
                          No affiliate links saved for your account.
                        </span>
                      )}
                    </div>
                  )}
                </dd>
              </div>
              <div className="md:col-span-2">
                <dt className="sr-only">วิดีโอตัวอย่างสินค้า</dt>
                <dd><MarketplaceProductPreviewVideos productId={productId} /></dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-slate-500">
                  Product page
                </dt>
                <dd>
                  {isEditingProduct ? (
                    <textarea
                      className="mt-1 min-h-16 w-full rounded-md border px-2 py-1 text-sm"
                      value={productEditForm.productPageUrl}
                      onChange={event =>
                        updateProductEditField(
                          "productPageUrl",
                          event.target.value
                        )
                      }
                    />
                  ) : productPageUrl ? (
                    <a
                      className="inline-flex max-w-full items-center gap-1 break-all text-blue-700 underline"
                      href={productPageUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      {productPageUrl}
                    </a>
                  ) : (
                    "-"
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-slate-500">
                  Commission check page
                </dt>
                <dd>
                  {commissionCheckUrl ? (
                    <a
                      className="inline-flex max-w-full items-center gap-1 break-all text-orange-700 underline"
                      href={commissionCheckUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      {commissionCheckUrl}
                    </a>
                  ) : (
                    "-"
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-slate-500">Sold</dt>
                <dd>
                  {isEditingProduct ? (
                    <input
                      className="mt-1 w-full rounded-md border px-2 py-1 text-sm"
                      value={productEditForm.soldCountText}
                      onChange={event =>
                        updateProductEditField(
                          "soldCountText",
                          event.target.value
                        )
                      }
                    />
                  ) : (
                    formatCount(
                      item.soldCountNormalized as any,
                      item.soldCountText as any
                    )
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-slate-500">Shop</dt>
                <dd>
                  {isEditingProduct ? (
                    <input
                      className="mt-1 w-full rounded-md border px-2 py-1 text-sm"
                      value={productEditForm.shopName}
                      onChange={event =>
                        updateProductEditField("shopName", event.target.value)
                      }
                    />
                  ) : (
                    compactText(item.shopName) || "-"
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-slate-500">
                  Captured category
                </dt>
                <dd>
                  {isEditingProduct ? (
                    <input
                      className="mt-1 w-full rounded-md border px-2 py-1 text-sm"
                      value={productEditForm.capturedCategoryText}
                      onChange={event =>
                        updateProductEditField(
                          "capturedCategoryText",
                          event.target.value
                        )
                      }
                    />
                  ) : (
                    capturedCategoryText || "-"
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-slate-500">
                  Main storyboard category
                </dt>
                <dd>
                  {isEditingProduct ? (
                    <select
                      className="mt-1 w-full rounded-md border px-2 py-1 text-sm"
                      value={productEditForm.productCategory}
                      onChange={event =>
                        updateProductEditField(
                          "productCategory",
                          event.target.value as ProductReferenceCategory
                        )
                      }
                    >
                      {PRODUCT_REFERENCE_CATEGORY_OPTIONS.map(option => (
                        <option key={option.id} value={option.id}>
                          {option.label} ({option.id})
                        </option>
                      ))}
                    </select>
                  ) : (
                    productCategoryLabel(mainProductCategory)
                  )}
                </dd>
              </div>
              {categoryPath.length > 0 ? (
                <div className="md:col-span-2">
                  <dt className="text-sm font-medium text-slate-500">
                    Marketplace category path
                  </dt>
                  <dd className="text-sm text-slate-700">
                    {categoryPath.join(" > ")}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt className="text-sm font-medium text-slate-500">Rating</dt>
                <dd>
                  {isEditingProduct ? (
                    <input
                      className="mt-1 w-full rounded-md border px-2 py-1 text-sm"
                      value={productEditForm.ratingScore}
                      onChange={event =>
                        updateProductEditField(
                          "ratingScore",
                          event.target.value
                        )
                      }
                    />
                  ) : (
                    compactText(item.ratingScore) || "-"
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-slate-500">Reviews</dt>
                <dd>
                  {isEditingProduct ? (
                    <input
                      className="mt-1 w-full rounded-md border px-2 py-1 text-sm"
                      value={productEditForm.reviewCountText}
                      onChange={event =>
                        updateProductEditField(
                          "reviewCountText",
                          event.target.value
                        )
                      }
                    />
                  ) : (
                    formatCount(
                      item.reviewCountText as any,
                      history[0]?.reviewCountNormalized
                    )
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-slate-500">Updated</dt>
                <dd>
                  {item.updatedAt
                    ? new Date(item.updatedAt as string).toLocaleString()
                    : "-"}
                </dd>
              </div>
            </dl>
          </section>

          <section
            className={`rounded-lg border bg-white p-6 shadow-sm transition ${isDropActive ? "border-sky-400 ring-4 ring-sky-100" : ""}`}
            onDragOver={event => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
              setIsDropActive(true);
            }}
            onDragLeave={() => setIsDropActive(false)}
            onDrop={handleDropImage}
          >
            <input
              ref={uploadInputRef}
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp,image/svg+xml"
              multiple
              className="hidden"
              onChange={handleUploadProductImages}
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Product Images</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Drag an image from the right panel here or upload files to
                  attach them to this product. ใช้ไฟล์เดียวแบบ multi-view sheet
                  ได้ ถ้าทุกมุมเป็นสินค้าชิ้น/รุ่น/สีเดียวกัน
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => uploadInputRef.current?.click()}
                  disabled={isUploadingProductImage}
                >
                  {uploadMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="mr-2 h-4 w-4" />
                  )}
                  Upload images
                </Button>
                <div className="rounded-full border bg-slate-50 px-3 py-1 text-xs text-slate-600">
                  {images.length} images
                </div>
              </div>
            </div>
            {productImageOptions.length > 0 ? (
              <div className="mt-4 max-h-[32rem] overflow-y-auto">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {productImageOptions.map((image, index) => {
                    const imageId = image.id;
                    const isSelected = selectedProductImageId === imageId;
                    const isHero = Boolean(image.isHero);
                    // Feature 136 (selection redesign, 2026-07-23) —
                    // sequential-mode-only checkbox overlay.
                    // `isAutoReviewAnchor` is the locked @Image1 anchor
                    // (never a toggle); `isAutoReviewAngleAttached` reflects
                    // real enrollment in `autoReviewProductAngleLabels`
                    // (checkbox state), never a phantom default.
                    const sequentialPickerActive =
                      sequentialStrategyEnabled && sequentialStrategySelected;
                    const isAutoReviewAnchor = Boolean(
                      resolvedProductAnchorImage &&
                      resolvedProductAnchorImage.id === imageId
                    );
                    const isAutoReviewAngleAttached =
                      sequentialPickerActive &&
                      !isAutoReviewAnchor &&
                      autoReviewSelectedProductAngleImageIds.has(imageId);
                    const currentAutoReviewAngleLabel =
                      autoReviewProductAngleLabelsByImageId[imageId];
                    // Bugfix (2026-07-23 follow-up to the checkbox redesign)
                    // — clicking the image itself must toggle sequential
                    // reference selection, not reassign the anchor
                    // (`selectProductAnchor`, which is 3x3-mode-only now).
                    // The locked anchor image is never toggle-able from the
                    // card click; it only ever changes via "Set as Hero
                    // image".
                    const canToggleAutoReviewSelection =
                      sequentialPickerActive && !isAutoReviewAnchor;
                    const cardAriaLabel = sequentialPickerActive
                      ? isAutoReviewAnchor
                        ? hyperframesCopy.referenceAnchorAriaLabel(index + 1)
                        : isAutoReviewAngleAttached
                          ? hyperframesCopy.referenceDeselectAriaLabel(
                              index + 1
                            )
                          : hyperframesCopy.referenceSelectAriaLabel(index + 1)
                      : `Select product anchor image ${index + 1}. ${isSelected ? "Currently selected." : "Not selected."}`;
                    return (
                      <figure
                        key={imageId}
                        className={`relative rounded-md border bg-slate-50 p-2 text-left transition ${isHero ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-100" : isSelected ? "border-sky-600 bg-sky-50 ring-2 ring-sky-100" : isAutoReviewAngleAttached ? "border-violet-500 bg-violet-50 ring-2 ring-violet-100" : "border-slate-200"}`}
                      >
                        <div className="absolute left-2 top-2 z-10 flex items-center gap-1">
                          <button
                            type="button"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-slate-700 shadow-sm hover:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-1"
                            onClick={event => {
                              event.preventDefault();
                              event.stopPropagation();
                              setPreviewAutoReviewImage({
                                url: image.url,
                                title: `Product image ${index + 1}`,
                              });
                            }}
                            aria-label={`ดู product image ${index + 1} แบบเต็มจอ`}
                            title="ดูภาพเต็มจอ"
                          >
                            <Maximize2 className="h-4 w-4" />
                          </button>
                          <a
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-slate-700 shadow-sm hover:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-1"
                            href={image.url}
                            download
                            target="_blank"
                            rel="noreferrer"
                            onClick={event => event.stopPropagation()}
                            aria-label={`ดาวน์โหลด product image ${index + 1}`}
                            title="ดาวน์โหลดภาพ"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                        </div>
                        <div className="absolute right-2 top-2 z-10 flex flex-col items-end gap-1">
                          {sequentialPickerActive ? (
                            isAutoReviewAnchor ? (
                              <span
                                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-violet-600 text-white shadow-sm"
                                aria-hidden="true"
                                title={hyperframesCopy.referenceAnchorBadge}
                              >
                                <CheckCircle2 className="h-5 w-5" />
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={
                                  setProductImageAutoReviewAngleMutation.isPending
                                }
                                onClick={event => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  toggleAutoReviewReferenceSelect(imageId);
                                }}
                                aria-pressed={isAutoReviewAngleAttached}
                                aria-label={
                                  isAutoReviewAngleAttached
                                    ? hyperframesCopy.referenceDeselectAriaLabel(
                                        index + 1
                                      )
                                    : hyperframesCopy.referenceSelectAriaLabel(
                                        index + 1
                                      )
                                }
                                title={
                                  isAutoReviewAngleAttached
                                    ? hyperframesCopy.referenceDeselectAriaLabel(
                                        index + 1
                                      )
                                    : hyperframesCopy.referenceSelectAriaLabel(
                                        index + 1
                                      )
                                }
                                // Corner control was slate-400-on-white
                                // (nearly invisible); now a bordered status
                                // indicator that reads as "clickable to
                                // select" even before hover, since the whole
                                // card is also clickable in sequential mode.
                                className={`inline-flex h-9 w-9 items-center justify-center rounded-full border-2 shadow-sm transition focus:outline-none focus:ring-2 focus:ring-violet-500 focus:ring-offset-1 ${isAutoReviewAngleAttached ? "border-violet-600 bg-violet-600 text-white hover:bg-violet-700" : "border-slate-300 bg-white text-slate-600 hover:border-violet-500 hover:text-violet-600"}`}
                              >
                                {isAutoReviewAngleAttached ? (
                                  <CheckCircle2 className="h-5 w-5" />
                                ) : (
                                  <Circle className="h-5 w-5" />
                                )}
                              </button>
                            )
                          ) : null}
                          {image.removableId ? (
                            <button
                              type="button"
                              className="flex h-8 items-center justify-center rounded-full bg-white/95 px-2 text-red-600 shadow-sm hover:bg-red-50 hover:text-red-700"
                              onClick={event => {
                                event.preventDefault();
                                event.stopPropagation();
                                removeProductImage(image.removableId);
                              }}
                              disabled={removeProductImageMutation.isPending}
                            >
                              <Trash2 className="h-4 w-4" />
                              <span className="sr-only">
                                Remove product image {index + 1}
                              </span>
                            </button>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (canToggleAutoReviewSelection) {
                              toggleAutoReviewReferenceSelect(imageId);
                              return;
                            }
                            if (!sequentialPickerActive) {
                              selectProductAnchor(imageId);
                            }
                            // sequentialPickerActive && isAutoReviewAnchor:
                            // locked anchor, no-op — change it via "Set as
                            // Hero image" below instead.
                          }}
                          aria-pressed={
                            sequentialPickerActive
                              ? isAutoReviewAnchor
                                ? undefined
                                : isAutoReviewAngleAttached
                              : isSelected
                          }
                          aria-label={cardAriaLabel}
                          title={
                            sequentialPickerActive ? cardAriaLabel : undefined
                          }
                          className={`block w-full rounded text-left focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-2 ${sequentialPickerActive && isAutoReviewAnchor ? "cursor-default" : ""}`}
                        >
                          <div className="relative">
                            <AuthenticatedMediaImage
                              src={image.url}
                              alt={`Product image ${index + 1}`}
                              className="h-44 w-full object-contain"
                              loading="lazy"
                              onLoad={event =>
                                rememberImageDimensions(image.id, event)
                              }
                            />
                            {sequentialPickerActive &&
                            isAutoReviewAngleAttached ? (
                              <span className="absolute inset-x-1 bottom-1 flex items-center justify-center gap-1 rounded bg-violet-600/95 px-2 py-1 text-xs font-semibold text-white shadow">
                                <CheckCircle2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                {hyperframesCopy.referenceSelectedBadge}
                              </span>
                            ) : null}
                          </div>
                          <figcaption className="mt-2 space-y-1 text-xs text-slate-500">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-slate-700">
                                {productImageTypeLabel(image.type)}
                              </span>
                              <span className="shrink-0">
                                {formatImageDimensions(
                                  imageDimensions[image.id]
                                )}
                              </span>
                            </div>
                            {image.source ? (
                              <span className="block truncate">
                                {productImageSourceLabel(image.source)}
                              </span>
                            ) : null}
                          </figcaption>
                          {isSelected ? (
                            <span className="mt-1 inline-block rounded bg-sky-700 px-2 py-0.5 text-xs text-white">
                              Selected Anchor
                            </span>
                          ) : null}
                          {isHero ? (
                            <span className="ml-1 mt-1 inline-block rounded bg-emerald-700 px-2 py-0.5 text-xs text-white">
                              Hero / Default
                            </span>
                          ) : null}
                          {sequentialPickerActive && isAutoReviewAnchor ? (
                            <>
                              <span className="ml-1 mt-1 inline-block rounded bg-violet-600 px-2 py-0.5 text-xs text-white">
                                {hyperframesCopy.referenceAnchorBadge}
                              </span>
                              <span className="mt-1 block text-[11px] text-slate-500">
                                {hyperframesCopy.referenceAnchorLockedHint}
                              </span>
                            </>
                          ) : null}
                        </button>
                        {sequentialPickerActive && isAutoReviewAngleAttached ? (
                          <div className="mt-2">
                            <label
                              className="sr-only"
                              htmlFor={`auto-review-angle-${imageId}`}
                            >
                              {hyperframesCopy.referenceAngleSelectLabel}
                            </label>
                            <select
                              id={`auto-review-angle-${imageId}`}
                              value={currentAutoReviewAngleLabel ?? ""}
                              disabled={
                                setProductImageAutoReviewAngleMutation.isPending
                              }
                              onChange={event => {
                                const value = event.target.value;
                                handleAutoReviewAngleLabelChange(
                                  imageId,
                                  value
                                    ? (value as SequentialAngleLabel)
                                    : undefined
                                );
                              }}
                              className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-violet-500"
                            >
                              <option value="">
                                {hyperframesCopy.referenceAutoAngleOption}
                              </option>
                              {SEQUENTIAL_ANGLE_LABELS.map(label => (
                                <option key={label} value={label}>
                                  {hyperframesCopy.angleChipLabels[label]}
                                </option>
                              ))}
                            </select>
                            {currentAutoReviewAngleLabel &&
                            isSequentialEvidenceOnlyAngleLabel(
                              currentAutoReviewAngleLabel
                            ) ? (
                              <span className="mt-1 inline-block rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                                {hyperframesCopy.referenceEvidenceOnly}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        {image.removableId ? (
                          <button
                            type="button"
                            className="mt-2 w-full rounded-md border border-emerald-200 bg-white px-2 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-90"
                            onClick={() =>
                              setProductImageAsHero(image.removableId)
                            }
                            disabled={
                              isHero || setProductHeroImageMutation.isPending
                            }
                          >
                            {isHero
                              ? "Hero image selected"
                              : "Set as Hero image"}
                          </button>
                        ) : null}
                      </figure>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-lg border border-dashed bg-slate-50 p-8 text-center text-sm text-slate-500">
                Drop generated or library images here, or use Upload images to
                add local product photos.
              </div>
            )}

            {/* Feature 136 (section 11, selection redesign) — capacity meter
                + trim warning + discoverability hint header strip, mounted
                on the Product Images surface. The per-image checkbox +
                optional angle select now live directly on each card above
                (`toggleAutoReviewReferenceSelect` / `SEQUENTIAL_ANGLE_LABELS`
                select wired to `handleAutoReviewAngleLabelChange`).
                `capacity.modelCap` always comes from the server
                (`plan.referenceCapacity`); this component never consults
                the model registry. */}
            <div className="mt-4">
              <SequentialProductAngleChips
                enabled={
                  sequentialStrategyEnabled && sequentialStrategySelected
                }
                capacity={autoReviewReferenceCapacityMeter}
                modelLabel={
                  autoStoryboardOverrides.imageModel ||
                  autoStoryboardPlan?.defaults.imageModel ||
                  ""
                }
                showDiscoverabilityHint={
                  productImageOptions.length > 1 &&
                  autoReviewProductAngleLabels.length === 0
                }
              />
            </div>
          </section>
          {combinedOpportunityInsights.length > 0 ? (
            <MarketplaceInsightsSection
              insights={combinedOpportunityInsights}
              isLoading={productInsights.isLoading}
              title="Video Opportunity"
              emptyText="No combined opportunity insight has been generated for this product yet."
            />
          ) : null}

          {marketplaceIntelligenceEnabled ? (
            <section
              className="rounded-lg border border-sky-200 bg-white p-6 shadow-sm"
              aria-label="Market Intelligence"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700">
                    <Search className="h-3.5 w-3.5" />
                    Market Intelligence
                  </div>
                  <h2 className="mt-3 text-xl font-semibold">
                    วิเคราะห์ตลาดจาก keyword ก่อนผูกกับ SKU นี้
                  </h2>
                  <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500">
                    ใช้ชื่อสินค้า ร้าน หรือหมวดหมู่จาก Marketplace Capture
                    เพื่อสร้าง keyword snapshot, report, watchlist และ candidate
                    batch โดยข้อมูล connector/evidence เป็นสิทธิ์ของ user
                    ที่เชื่อมต่อเท่านั้น
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href={marketplaceIntelligenceHref}>
                    <Button type="button" variant="outline" size="sm">
                      <Search className="mr-2 h-4 w-4" />
                      Find competitors
                    </Button>
                  </Link>
                  <Link href="/marketplace-capture/intelligence/reports">
                    <Button type="button" variant="outline" size="sm">
                      <Sparkles className="mr-2 h-4 w-4" />
                      Reports
                    </Button>
                  </Link>
                  <Link href="/settings?tab=integrations">
                    <Button type="button" variant="outline" size="sm">
                      <Settings2 className="mr-2 h-4 w-4" />
                      Connector settings
                    </Button>
                  </Link>
                </div>
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-4">
                {marketplaceIntelligenceEvidence.map(metric => (
                  <div
                    key={metric.label}
                    className="rounded-lg border bg-slate-50 p-3"
                  >
                    <div className="text-xs font-medium text-slate-500">
                      {metric.label}
                    </div>
                    <div className="mt-1 break-words text-sm font-semibold text-slate-900">
                      {metric.value}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-4 grid gap-3 lg:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="text-sm font-semibold text-slate-900">
                    Linked snapshot metric update
                  </div>
                  {matchingMarketplaceSnapshotItem ? (
                    <div className="mt-2 space-y-3 text-sm text-slate-600">
                      <p>
                        พบ exact snapshot item จาก keyword{" "}
                        <span className="font-medium text-slate-900">
                          {matchingMarketplaceSnapshotItem.snapshot.keyword}
                        </span>{" "}
                        rank #{matchingMarketplaceSnapshotItem.item.rank} ·{" "}
                        {matchingMarketplaceSnapshotItem.snapshot.capturedAt}
                      </p>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <div className="rounded-md bg-slate-50 p-2">
                          <div className="text-xs text-slate-500">
                            Snapshot price
                          </div>
                          <div className="font-semibold text-slate-900">
                            {Number(
                              matchingMarketplaceSnapshotItem.item.price ?? 0
                            ).toLocaleString()}{" "}
                            THB
                          </div>
                        </div>
                        <div className="rounded-md bg-slate-50 p-2">
                          <div className="text-xs text-slate-500">
                            Monthly sold
                          </div>
                          <div className="font-semibold text-slate-900">
                            {formatCount(
                              matchingMarketplaceSnapshotItem.item
                                .monthlySoldCount as any,
                              null
                            )}
                          </div>
                        </div>
                        <div className="rounded-md bg-slate-50 p-2">
                          <div className="text-xs text-slate-500">Rating</div>
                          <div className="font-semibold text-slate-900">
                            {compactText(
                              matchingMarketplaceSnapshotItem.item.rating
                            ) || "-"}
                          </div>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          createMarketplaceMetricEnrichment.mutate({
                            productId,
                            snapshotId:
                              matchingMarketplaceSnapshotItem.snapshot.id,
                            itemId: matchingMarketplaceSnapshotItem.item.itemId,
                          })
                        }
                        disabled={createMarketplaceMetricEnrichment.isPending}
                      >
                        {createMarketplaceMetricEnrichment.isPending ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="mr-2 h-4 w-4" />
                        )}
                        Confirm metric enrichment
                      </Button>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-slate-600">
                      ยังไม่พบ snapshot item ที่ match ด้วย shop_id + item_id
                      สำหรับ product นี้ ให้สร้าง keyword snapshot หรือ
                      candidate batch ก่อนยืนยัน metric update.
                    </p>
                  )}
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="text-sm font-semibold text-slate-900">
                    Enrichment history
                  </div>
                  <div className="mt-2 space-y-2">
                    {marketplaceMetricEnrichments.length > 0 ? (
                      marketplaceMetricEnrichments
                        .slice(0, 3)
                        .map((entry: any) => (
                          <div
                            key={entry.id}
                            className="rounded-md bg-slate-50 p-2 text-sm"
                          >
                            <div className="font-medium text-slate-900">
                              {entry.provenance?.title || entry.snapshotItemId}
                            </div>
                            <div className="mt-1 text-xs text-slate-500">
                              {entry.capturedAt} · rank #
                              {entry.metrics?.rank ?? "-"} · confidence{" "}
                              {Math.round(Number(entry.confidence ?? 0) * 100)}%
                            </div>
                          </div>
                        ))
                    ) : (
                      <p className="text-sm text-slate-600">
                        ยังไม่มี metric enrichment ที่ user นี้ยืนยันไว้
                      </p>
                    )}
                  </div>
                </div>
              </div>
              <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm leading-6 text-slate-600">
                Keyword seed:{" "}
                <span className="font-medium text-slate-900">
                  {marketplaceIntelligenceKeyword || productId}
                </span>{" "}
                · Product evidence remains provenance-only until a snapshot item
                is explicitly linked or converted into a candidate batch.
              </div>
            </section>
          ) : null}

          {isAutoReviewJobSetupRoute && showStandardOrderControlPanel ? (
            <section className="rounded-lg border bg-white p-6 shadow-sm">
              {showStandardOrderControlPanel ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
                        <Settings2 className="h-3.5 w-3.5" />
                        Standard Order
                      </div>
                      <h2 className="mt-3 text-xl font-semibold">
                        Custom controls สำหรับ flow เดิม
                      </h2>
                      <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500">
                        ปรับ output, frame strategy, โมเดล, anchor
                        และรายละเอียดอื่น สำหรับการสั่งงานแบบมาตรฐาน โดยไม่กระทบ
                        Auto Storyboard Review ด้านบน
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 rounded-lg border bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          Standard Order
                        </p>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          ใช้ flow เดิมสำหรับ storyboard/full video และ custom
                          controls ทั้งหมด
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant={
                          effectiveAutoReviewLaunchMode === "standard_order"
                            ? "default"
                            : "outline"
                        }
                        size="sm"
                        onClick={() =>
                          setAutoReviewLaunchMode("standard_order")
                        }
                      >
                        Use Standard
                      </Button>
                    </div>
                    <div className="mt-3 grid w-full gap-2 sm:grid-cols-3">
                      {autoReviewActionItems.map(actionItem => {
                        const Icon = actionItem.icon;
                        const isPending =
                          startAutoReviewMutation.isPending &&
                          pendingAutoReviewAction === actionItem.action;
                        return (
                          <Button
                            key={actionItem.action}
                            type="button"
                            variant={actionItem.active ? "default" : "outline"}
                            onClick={() => startAutoReview(actionItem.action)}
                            disabled={autoReviewStartDisabled}
                            aria-label={actionItem.label}
                            aria-pressed={actionItem.active}
                            className={`min-h-[4.5rem] justify-start whitespace-normal text-left disabled:cursor-not-allowed ${
                              actionItem.active
                                ? "bg-sky-700 text-white hover:bg-sky-800 disabled:opacity-90"
                                : "bg-white"
                            }`}
                          >
                            {isPending ? (
                              <Loader2 className="mr-2 h-4 w-4 shrink-0 animate-spin" />
                            ) : (
                              <Icon className="mr-2 h-4 w-4 shrink-0" />
                            )}
                            <span className="min-w-0">
                              <span className="block text-sm font-semibold leading-5">
                                {actionItem.label}
                              </span>
                              <span className="block text-xs leading-4 opacity-90">
                                {activeAutoReviewRun
                                  ? "มีงานกำลังรัน"
                                  : actionItem.description}
                              </span>
                            </span>
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  {characterChoicePanel}

                  <div className="mt-5 grid gap-4 lg:grid-cols-3">
                    <div className="rounded-lg border bg-slate-50 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        ผลลัพธ์ที่ต้องการ
                      </p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {(
                          [
                            [
                              "storyboard_images",
                              "Storyboard + รูป",
                              "สร้าง project และรูปพร้อมตรวจใน Storyboard Review",
                            ],
                            [
                              "full_video",
                              "สร้างวิดีโอจนจบ",
                              "สร้างภาพ วิดีโอรายช็อต ประกอบ editor และ render เข้า Library",
                            ],
                          ] as const
                        ).map(([mode, label, description]) => (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={autoReviewOutputMode === mode}
                            onClick={() => {
                              setAutoReviewOutputMode(mode);
                              if (autoReviewAudioStrategy === "auto") {
                                setAutoReviewAudioStrategy(
                                  "native_video_audio"
                                );
                              }
                            }}
                            className={`rounded-lg border p-3 text-left transition ${
                              autoReviewOutputMode === mode
                                ? "border-sky-500 bg-white shadow-sm ring-2 ring-sky-100"
                                : "bg-white/70 hover:bg-white"
                            }`}
                          >
                            <span className="block text-sm font-semibold text-slate-900">
                              {label}
                            </span>
                            <span className="mt-1 block text-xs leading-5 text-slate-500">
                              {description}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                    {autoReviewOutputMode === "full_video"
                      ? autoVideoGenerationChoicePanel
                      : null}
                    <div className="rounded-lg border bg-slate-50 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        เส้นทางการสร้างภาพ
                      </p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {(
                          [
                            [
                              "storyboard_3x3_split",
                              "3x3 + cut",
                              "เร็วและเหมาะกับ storyboard",
                            ],
                            [
                              "video_shot_start_stop",
                              "Start/Stop",
                              "คมชัดกว่าและเหมาะกับวิดีโอ",
                            ],
                          ] as const
                        ).map(([strategy, label, description]) => (
                          <button
                            key={strategy}
                            type="button"
                            aria-pressed={autoReviewFrameStrategy === strategy}
                            onClick={() => setAutoReviewFrameStrategy(strategy)}
                            className={`rounded-lg border p-3 text-left transition ${
                              autoReviewFrameStrategy === strategy
                                ? "border-emerald-500 bg-white shadow-sm ring-2 ring-emerald-100"
                                : "bg-white/70 hover:bg-white"
                            }`}
                          >
                            <span className="block text-sm font-semibold text-slate-900">
                              {label}
                            </span>
                            <span className="mt-1 block text-xs leading-5 text-slate-500">
                              {description}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="rounded-lg border bg-slate-50 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        โมเดลสร้างภาพ
                      </p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                        {autoReviewImageModelOptions.length === 0 ? (
                          <div className="rounded-lg border border-dashed bg-white/60 p-3 text-xs text-slate-500">
                            ยังไม่มี image model ที่พร้อมใช้งานสำหรับบัญชีนี้
                          </div>
                        ) : (
                          autoReviewImageModelOptions.map(option => (
                            <button
                              key={option.value}
                              type="button"
                              aria-pressed={
                                autoReviewImageModel === option.value
                              }
                              onClick={() =>
                                setAutoReviewImageModel(option.value)
                              }
                              className={`rounded-lg border p-3 text-left transition ${
                                autoReviewImageModel === option.value
                                  ? "border-cyan-500 bg-white shadow-sm ring-2 ring-cyan-100"
                                  : "bg-white/70 hover:bg-white"
                              }`}
                            >
                              <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                                {option.label}
                                <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                  {option.transport === "mcp" ? "MCP" : "API"}
                                </span>
                                {option.value === "codex-cli-image-generation" ? (
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                      option.runnerReady === true
                                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                        : "border-amber-200 bg-amber-50 text-amber-800"
                                    }`}
                                  >
                                    {option.runnerReady === true
                                      ? "Codex Runner พร้อม"
                                      : option.runnerReady === false
                                        ? "Codex Runner ยังไม่พร้อม"
                                        : "ตรวจสถานะ Runner ตอนสร้าง"}
                                  </span>
                                ) : null}
                                {option.provider ? (
                                  <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                    {option.provider}
                                  </span>
                                ) : null}
                                {option.creditCost != null ? (
                                  <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                    {option.creditCost}c
                                  </span>
                                ) : null}
                              </span>
                              <span className="mt-1 block text-xs leading-5 text-slate-500">
                                {option.description}
                              </span>
                              {option.runnerReady === false ? (
                                <span className="mt-1 block text-xs leading-5 text-amber-800">
                                  ค่าที่เลือกจะคงเดิม ระบบจะไม่สลับไปใช้โมเดลอื่น
                                  และอาจสร้างภาพไม่ได้จนกว่า Runner จะพร้อม
                                </span>
                              ) : option.value === "codex-cli-image-generation" &&
                                option.runnerReady === null ? (
                                <span className="mt-1 block text-xs leading-5 text-amber-800">
                                  สถานะ Runner ยังตรวจสอบไม่ได้ ค่าที่เลือกจะคงเดิม
                                  และระบบจะไม่สลับไปใช้โมเดลอื่น
                                </span>
                              ) : null}
                            </button>
                          ))
                        )}
                      </div>
                      {selectedStandardImageModelProviderKey ? (
                        <div className="mt-3 rounded-lg border bg-white p-3">
                          <McpConnectionPicker
                            assetType="image"
                            providerKey={selectedStandardImageModelProviderKey}
                            value={autoReviewMcpConnectionId}
                            sharedGroupId={autoReviewMcpSharedGroupId}
                            onChange={setAutoReviewMcpConnectionId}
                            onSharedGroupChange={setAutoReviewMcpSharedGroupId}
                          />
                        </div>
                      ) : null}
                    </div>
                    <div className="rounded-lg border bg-slate-50 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        โมเดลตรวจ QA (Vision)
                      </p>
                      <select
                        aria-label="โมเดลตรวจ QA (Vision)"
                        className="mt-3 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                        value={autoReviewVisionQaModel}
                        onChange={event =>
                          setAutoReviewVisionQaModel(event.target.value)
                        }
                      >
                        <option value="">
                          อัตโนมัติตามคุณภาพ (gpt-4o-mini / gpt-4o)
                        </option>
                        {autoReviewVisionQaModelOptions.map(option => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-xs leading-5 text-slate-500">
                        เลือกโมเดลตรวจสอบภาพ/วิดีโอ (Vision QA) เอง
                        แทนค่าที่ผูกกับโหมดคุณภาพ
                      </p>
                    </div>
                    <div className="rounded-lg border bg-slate-50 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        จำนวนช็อต
                      </p>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        {([7, 8, 9] as const).map(count => (
                          <button
                            key={count}
                            type="button"
                            aria-pressed={autoReviewShotCount === count}
                            onClick={() => setAutoReviewShotCount(count)}
                            className={`rounded-lg border p-3 text-center transition ${
                              autoReviewShotCount === count
                                ? "border-indigo-500 bg-white shadow-sm ring-2 ring-indigo-100"
                                : "bg-white/70 hover:bg-white"
                            }`}
                          >
                            <span className="block text-sm font-semibold text-slate-900">
                              {count}
                            </span>
                            <span className="mt-1 block text-xs leading-5 text-slate-500">
                              shots
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                    {sequentialStrategyEnabled && sequentialStrategySelected ? (
                      <div className="rounded-lg border bg-slate-50 p-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          จำนวนรอบซ่อมภาพ (Quality mode)
                        </p>
                        <div className="mt-3 grid grid-cols-3 gap-2">
                          {(
                            [
                              ["fast_draft", "ประหยัด", "Economy", 1],
                              ["balanced", "มาตรฐาน", "Standard", 3],
                              ["premium_strict_qa", "พรีเมียม", "Premium", 4],
                            ] as const
                          ).map(([mode, labelTh, labelEn, rounds]) => (
                            <button
                              key={mode}
                              type="button"
                              aria-pressed={autoReviewQualityMode === mode}
                              onClick={() =>
                                setAutoReviewQualityMode(previous =>
                                  previous === mode ? "" : mode
                                )
                              }
                              className={`rounded-lg border p-3 text-center transition ${
                                autoReviewQualityMode === mode
                                  ? "border-rose-500 bg-white shadow-sm ring-2 ring-rose-100"
                                  : "bg-white/70 hover:bg-white"
                              }`}
                            >
                              <span className="block text-sm font-semibold text-slate-900">
                                {labelTh} · {labelEn}
                              </span>
                              <span className="mt-1 block text-xs leading-5 text-slate-500">
                                สูงสุด {rounds} รอบ/ช็อต
                              </span>
                            </button>
                          ))}
                        </div>
                        <p className="mt-2 text-xs leading-5 text-slate-500">
                          {autoReviewQualityModeEstimateText}
                        </p>
                      </div>
                    ) : null}
                    <div className="rounded-lg border bg-slate-50 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        เสียงพูด / บทพากย์
                      </p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                        {(
                          [
                            [
                              "native_video_audio",
                              "มีเสียงพูด",
                              "ให้ storyboard มีบทพูดไทยตามช็อต และใช้ต่อกับวิดีโอหรืออัดเสียงภายหลังได้",
                            ],
                            [
                              "silent",
                              "ไม่มีเสียงพูด",
                              "ทำ storyboard แบบไม่มีบทพูด เหมาะกับงานภาพหรือเสียงพากย์ที่เตรียมเอง",
                            ],
                          ] as const
                        ).map(([strategy, label, description]) => (
                          <button
                            key={strategy}
                            type="button"
                            aria-pressed={autoReviewAudioStrategy === strategy}
                            onClick={() => setAutoReviewAudioStrategy(strategy)}
                            className={`rounded-lg border p-3 text-left transition ${
                              autoReviewAudioStrategy === strategy
                                ? "border-orange-500 bg-white shadow-sm ring-2 ring-orange-100"
                                : "bg-white/70 hover:bg-white"
                            }`}
                          >
                            <span className="block text-sm font-semibold text-slate-900">
                              {label}
                            </span>
                            <span className="mt-1 block text-xs leading-5 text-slate-500">
                              {description}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="rounded-lg border bg-slate-50 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        ข้อความบนภาพ
                      </p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                        {(
                          [
                            [
                              "no_text",
                              "ไม่มีข้อความ",
                              "ภาพสะอาด ไม่มี caption/label บนภาพ",
                            ],
                            [
                              "allow_text",
                              "มีข้อความประกอบ",
                              "อนุญาตข้อความสั้นที่ตรงกับ story เท่านั้น",
                            ],
                          ] as const
                        ).map(([mode, label, description]) => (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={autoReviewOverlayTextMode === mode}
                            onClick={() => setAutoReviewOverlayTextMode(mode)}
                            className={`rounded-lg border p-3 text-left transition ${
                              autoReviewOverlayTextMode === mode
                                ? "border-violet-500 bg-white shadow-sm ring-2 ring-violet-100"
                                : "bg-white/70 hover:bg-white"
                            }`}
                          >
                            <span className="block text-sm font-semibold text-slate-900">
                              {label}
                            </span>
                            <span className="mt-1 block text-xs leading-5 text-slate-500">
                              {description}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 rounded-lg border bg-slate-50 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          เลือก anchors ก่อนเริ่ม
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          ต้องมีทั้ง 3 anchor: product + character + environment
                          (required) | Required: product, character/person, and
                          environment/place.
                        </p>
                      </div>
                      <div className="text-xs text-slate-500">
                        {canStartAutoReview
                          ? "พร้อมเริ่ม / Ready"
                          : `ยังไม่พร้อม / Missing: ${missingAutoReviewAnchors.join(", ")}`}
                      </div>
                    </div>
                    <div className="mt-3 grid gap-2 lg:grid-cols-3">
                      <article
                        onDragOver={event =>
                          handleAnchorDragOver(event, "product")
                        }
                        onDragLeave={handleAnchorDragLeave}
                        onDrop={handleDropProductAnchor}
                        className={`relative rounded-lg border bg-white p-3 text-left transition ${
                          activeAnchorDrop === "product"
                            ? "border-sky-400 ring-4 ring-sky-100"
                            : resolvedProductAnchorImageUrl
                              ? "border-emerald-500 ring-2 ring-emerald-50"
                              : "border-slate-200"
                        }`}
                      >
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Product anchor
                        </p>
                        <p className="mt-2 text-sm font-medium text-slate-900">
                          {resolvedProductAnchorImageUrl
                            ? "รูปสินค้าที่เลือกแล้ว"
                            : "เลือก/วางรูปสินค้าที่ต้องใช้จริง"}
                        </p>
                        {resolvedProductAnchorImageUrl ? (
                          <div className="mt-2 flex items-start gap-3">
                            <AuthenticatedMediaImage
                              src={resolvedProductAnchorImageUrl}
                              alt="Selected product anchor"
                              className="h-20 w-20 rounded-md border object-cover"
                              onLoad={event =>
                                resolvedProductAnchorImage
                                  ? rememberImageDimensions(
                                      resolvedProductAnchorImage.id,
                                      event
                                    )
                                  : undefined
                              }
                            />
                            <div className="min-w-0 space-y-1 text-xs text-slate-500">
                              <p className="font-medium text-slate-700">
                                {formatImageDimensions(
                                  resolvedProductAnchorImageDimensions
                                )}
                              </p>
                              <p className="truncate">
                                {productImageSourceLabel(
                                  resolvedProductAnchorImage?.source
                                )}
                              </p>
                              <p className="leading-5">
                                {multiViewReferencePolicyText("product")}
                              </p>
                            </div>
                          </div>
                        ) : productImageOptions.length > 0 ? (
                          <>
                            <div className="mt-2 grid grid-cols-3 gap-2">
                              {productImageOptions
                                .slice(0, 6)
                                .map((image, index) => (
                                  <button
                                    key={image.id}
                                    type="button"
                                    onClick={() =>
                                      selectProductAnchor(image.id)
                                    }
                                    className="h-16 rounded-md border bg-slate-50 p-1 transition hover:border-sky-500 hover:bg-sky-50 focus:outline-none focus:ring-2 focus:ring-sky-500"
                                    aria-label={`Use product image ${index + 1} as product anchor`}
                                  >
                                    <AuthenticatedMediaImage
                                      src={image.url}
                                      alt=""
                                      className="h-full w-full object-contain"
                                      loading="lazy"
                                    />
                                  </button>
                                ))}
                            </div>
                            <p className="mt-2 text-xs leading-5 text-slate-500">
                              เลือกรูปที่ตรงสี/รุ่น/รูปทรงจริง
                              หรือวางไฟล์ใหม่ลงช่องนี้ หากใช้ multi-view sheet
                              ต้องเป็นไฟล์เดียวที่รวมหลายมุมของสินค้าชิ้นเดียวกัน
                            </p>
                          </>
                        ) : (
                          <p className="mt-2 text-xs leading-5 text-slate-500">
                            ลากไฟล์รูปสินค้ามาวาง หรือกดอัปโหลดเพื่อแนบเป็น
                            anchor รองรับไฟล์เดียวแบบ multi-view sheet
                          </p>
                        )}
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => uploadInputRef.current?.click()}
                            disabled={isUploadingProductImage}
                          >
                            {isUploadingProductImage ? (
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : (
                              <Upload className="mr-2 h-4 w-4" />
                            )}
                            อัปโหลดสินค้า
                          </Button>
                          {resolvedProductAnchorImageUrl ? (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => uploadInputRef.current?.click()}
                                disabled={isUploadingProductImage}
                              >
                                <RefreshCw className="mr-2 h-4 w-4" />
                                เปลี่ยนรูป
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setSelectedProductImageId(null)}
                                className="text-red-600 hover:text-red-700"
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                ลบรูปที่เลือก
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </article>
                      <article
                        onDragOver={event =>
                          handleAnchorDragOver(event, "character")
                        }
                        onDragLeave={handleAnchorDragLeave}
                        onDrop={event =>
                          void handleDropAnchorImage(
                            event,
                            setCharacterAnchor,
                            "character",
                            "Character anchor"
                          )
                        }
                        className={`rounded-lg border bg-white p-3 text-left transition ${
                          activeAnchorDrop === "character"
                            ? "border-sky-400 ring-4 ring-sky-100"
                            : characterAnchorUrl
                              ? "border-emerald-500 ring-2 ring-emerald-50"
                              : "border-slate-200"
                        }`}
                      >
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Character/person anchor
                        </p>
                        <p className="mt-2 text-sm font-medium text-slate-900">
                          {characterAnchorUrl
                            ? "อัปโหลดแล้ว"
                            : "อัปโหลด/วางรูปคนหรือตัวแบบ"}
                        </p>
                        {characterAnchorUrl ? (
                          <div className="mt-2 flex items-start gap-3">
                            <AuthenticatedMediaImage
                              src={characterAnchorUrl}
                              alt="Character anchor"
                              className="h-20 w-20 rounded-md border object-cover"
                            />
                            <p className="text-xs leading-5 text-slate-500">
                              {multiViewReferencePolicyText("character")}
                            </p>
                          </div>
                        ) : (
                          <p className="mt-2 text-xs leading-5 text-slate-500">
                            ลากไฟล์รูปคน/ตัวแบบมาวาง หรือคลิกเพื่ออัปโหลด
                            PNG/JPG/SVG/WEBP ≤10MB รองรับไฟล์เดียวแบบ multi-view
                            sheet
                          </p>
                        )}
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              characterAnchorUploadInputRef.current?.click()
                            }
                          >
                            <Upload className="mr-2 h-4 w-4" />
                            {characterAnchorUrl ? "เปลี่ยนรูป" : "อัปโหลดคน"}
                          </Button>
                          {characterAnchorUrl ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setCharacterAnchor(null)}
                              className="text-red-600 hover:text-red-700"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              ลบรูปที่เลือก
                            </Button>
                          ) : null}
                        </div>
                      </article>
                      <article
                        onDragOver={event =>
                          handleAnchorDragOver(event, "environment")
                        }
                        onDragLeave={handleAnchorDragLeave}
                        onDrop={event =>
                          void handleDropAnchorImage(
                            event,
                            setEnvironmentAnchor,
                            "environment",
                            "Environment anchor"
                          )
                        }
                        className={`rounded-lg border bg-white p-3 text-left transition ${
                          activeAnchorDrop === "environment"
                            ? "border-sky-400 ring-4 ring-sky-100"
                            : environmentAnchorUrl
                              ? "border-emerald-500 ring-2 ring-emerald-50"
                              : "border-slate-200"
                        }`}
                      >
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Environment/place anchor
                        </p>
                        <p className="mt-2 text-sm font-medium text-slate-900">
                          {environmentAnchorUrl
                            ? "อัปโหลดแล้ว"
                            : "อัปโหลดรูปฉาก/พื้นที่"}
                        </p>
                        {environmentAnchorUrl ? (
                          <div className="mt-2 flex items-start gap-3">
                            <AuthenticatedMediaImage
                              src={environmentAnchorUrl}
                              alt="Environment anchor"
                              className="h-20 w-20 rounded-md border object-cover"
                            />
                            <p className="text-xs leading-5 text-slate-500">
                              {multiViewReferencePolicyText("environment")}
                            </p>
                          </div>
                        ) : (
                          <p className="mt-2 text-xs leading-5 text-slate-500">
                            ลากไฟล์รูปฉากมาวาง หรือคลิกเพื่ออัปโหลด
                            PNG/JPG/SVG/WEBP ≤10MB รองรับไฟล์เดียวแบบ multi-view
                            sheet
                          </p>
                        )}
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              environmentAnchorUploadInputRef.current?.click()
                            }
                          >
                            <Upload className="mr-2 h-4 w-4" />
                            {environmentAnchorUrl ? "เปลี่ยนรูป" : "อัปโหลดฉาก"}
                          </Button>
                          {environmentAnchorUrl ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setEnvironmentAnchor(null)}
                              className="text-red-600 hover:text-red-700"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              ลบรูปที่เลือก
                            </Button>
                          ) : null}
                        </div>
                      </article>
                    </div>
                  </div>
                </>
              ) : null}

              <div
                className={`${showStandardOrderControlPanel ? "mt-4" : ""} ${
                  isAutoReviewJobSetupRoute ? "" : "hidden"
                } flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-slate-50 px-3 py-2`}
              >
                <div className="flex flex-1 flex-col gap-1 text-sm text-slate-600">
                  {activeAutoReviewRun ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
                        <span>
                          {statusAutoReviewRunState?.label ?? "กำลังทำงาน"}:{" "}
                          {autoReviewStageLabel(
                            String(activeAutoReviewRun.currentStage)
                          )}
                        </span>
                        <span className="text-xs text-slate-600">
                          ({activeAutoReviewRun.stageIndex}/
                          {activeAutoReviewRun.stageCount})
                        </span>
                      </div>
                      {statusAutoReviewRunState?.description ? (
                        <p className="text-xs text-slate-500">
                          {statusAutoReviewRunState.description}
                        </p>
                      ) : null}
                      {statusAutoReviewRunBestAttemptHint ? (
                        <p className="text-xs text-amber-700">
                          {statusAutoReviewRunBestAttemptHint}
                        </p>
                      ) : null}
                      {statusAutoReviewRun?.updatedAt ? (
                        <p className="text-xs text-slate-600">
                          อัปเดตล่าสุด {statusAutoReviewRunUpdatedAtText} ·
                          ยังเช็กสถานะต่อเนื่อง
                        </p>
                      ) : null}
                    </>
                  ) : isHidingPreviousAutoReviewFailures ||
                    startAutoReviewMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
                      <span>กำลังเริ่ม run ใหม่</span>
                    </>
                  ) : latestVisibleAutoReviewRun?.status === "completed" ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span>งานล่าสุดเสร็จแล้ว</span>
                    </>
                  ) : latestVisibleAutoReviewRun?.status === "failed" ? (
                    <>
                      <AlertTriangle className="h-4 w-4 text-red-600" />
                      <span>งานล่าสุดล้มเหลว</span>
                    </>
                  ) : latestVisibleAutoReviewRun?.status === "cancelled" ? (
                    <>
                      <AlertTriangle className="h-4 w-4 text-slate-500" />
                      <span>งานล่าสุดถูกยกเลิกแล้ว</span>
                    </>
                  ) : (
                    <span>ยังไม่มีงานอัตโนมัติสำหรับสินค้านี้</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {activeAutoReviewRun ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        advanceAutoReviewMutation.mutate({
                          runId: String(activeAutoReviewRun.id),
                        })
                      }
                      disabled={advanceAutoReviewMutation.isPending}
                    >
                      {advanceAutoReviewMutation.isPending ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <RefreshCw className="mr-2 h-4 w-4" />
                      )}
                      เช็กสถานะ
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowAutoReviewRuns(value => !value)}
                  >
                    {showAutoReviewRuns ? "ซ่อนสถานะงาน" : "ดูสถานะงาน"}
                  </Button>
                </div>
              </div>

              {isAutoReviewJobSetupRoute && showAutoReviewRuns ? (
                <div className="mt-4 space-y-3">
                  {stagedAutoReviewRunId ? (
                    <section
                      className="overflow-hidden rounded-2xl border border-violet-300 bg-slate-950 text-white shadow-xl shadow-violet-950/10"
                      aria-label="Staged Job Workbench"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-5 p-5 sm:p-6">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-violet-300">
                            <Sparkles className="h-4 w-4" /> Staged Job
                            Workbench
                          </div>
                          <h3 className="mt-2 text-xl font-semibold text-white">
                            งานนี้ย้ายไปทำใน Job Workbench แล้ว
                          </h3>
                          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">
                            Product Detail ใช้ตั้งค่าและดูประวัติเท่านั้น
                            ส่วนการตรวจเนื้อเรื่อง Prompt ผลภาพ วิดีโอ เสียง
                            และการประกอบ จะทำในหน้า job
                            แยกโดยไม่ปะปนกับฟอร์มสินค้า
                          </p>
                          {statusNextAction ? (
                            <p className="mt-3 text-sm font-medium text-violet-200">
                              ถัดไป: {statusNextAction}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex min-w-[12rem] flex-col items-start gap-3 sm:items-end">
                          <div className="text-left sm:text-right">
                            <p className="text-xs uppercase tracking-wide text-slate-400">
                              สถานะงาน
                            </p>
                            <p className="mt-1 text-sm font-semibold text-white">
                              {statusAutoReviewRunState?.label ??
                                "กำลังโหลดสถานะ"}
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              ความคืบหน้า {statusProgressPercent ?? 0}%
                            </p>
                          </div>
                          <a
                            href={`/marketplace/auto-review/${encodeURIComponent(stagedAutoReviewRunId)}`}
                            className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-violet-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 sm:w-auto"
                          >
                            เปิด Job Workbench{" "}
                            <ExternalLink className="ml-2 h-4 w-4" />
                          </a>
                        </div>
                      </div>
                      <div className="border-t border-white/10 bg-white/[0.04] px-5 py-3 text-xs text-slate-300 sm:px-6">
                        ลำดับงาน: ตรวจเนื้อเรื่อง → Prompt ภาพ → ผลภาพ → Prompt
                        วิดีโอ → เสียง → การประกอบ
                      </div>
                    </section>
                  ) : null}
                  {!stagedAutoReviewRunId ? (
                    <>
                      {isHidingPreviousAutoReviewFailures ||
                      isStartingAutoReviewRun ? (
                        <div className="rounded-lg border border-sky-200 bg-sky-50 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <p className="text-sm font-semibold text-sky-900">
                                {optimisticAutoReviewStatusText ||
                                  "ส่งคำสั่งเริ่ม Auto Storyboard Review แล้ว"}
                              </p>
                              <p className="mt-1 text-xs text-sky-700">
                                ระบบกำลังสร้าง run ใหม่และซ่อน error จาก run
                                เก่าไว้ ระหว่างรอสถานะล่าสุดจาก backend
                              </p>
                            </div>
                            <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
                          </div>
                        </div>
                      ) : statusAutoReviewRun ? (
                        <div className="rounded-lg border border-sky-200 bg-white p-4 shadow-sm">
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div>
                              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                สรุปงานล่าสุด
                              </p>
                              <h3 className="mt-1 text-base font-semibold text-slate-950">
                                ตอนนี้อยู่ที่:{" "}
                                {compactText(statusActiveTimelineItem?.label) ||
                                  autoReviewStageLabel(
                                    compactText(
                                      statusActiveTimelineItem?.stageKey ??
                                        statusProjection.currentStage ??
                                        statusAutoReviewRun.currentStage
                                    )
                                  )}
                              </h3>
                              <p className="mt-1 text-sm text-slate-600">
                                {statusAutoReviewRun.productionRunId}
                              </p>
                              {statusNextAction ? (
                                <p className="mt-2 text-sm text-amber-700">
                                  ถัดไป: {statusNextAction}
                                </p>
                              ) : null}
                              {statusAutoReviewRunBestAttemptHint ? (
                                <p className="mt-2 text-sm text-amber-700">
                                  {statusAutoReviewRunBestAttemptHint}
                                </p>
                              ) : null}
                              {statusImageTaskSummary ? (
                                <p className="mt-2 text-sm text-slate-700">
                                  งานภาพ: {statusImageTaskSummary}
                                </p>
                              ) : null}
                              {statusOutputLinks.length > 0 ? (
                                <div className="mt-3 flex flex-wrap gap-2">
                                  {statusOutputLinks
                                    .slice(0, 4)
                                    .map((link: any) => (
                                      <a
                                        key={`${compactText(link.kind)}-${compactText(link.url)}`}
                                        href={compactText(link.url)}
                                        target="_blank"
                                        rel="noreferrer"
                                        className={`inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium shadow-sm ${
                                          compactText(link.kind) ===
                                          "storyboard_review"
                                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                            : "bg-white text-slate-700 hover:bg-slate-50"
                                        }`}
                                      >
                                        <ExternalLink className="mr-2 h-4 w-4" />
                                        {autoReviewLinkLabel(link)}
                                      </a>
                                    ))}
                                </div>
                              ) : null}
                            </div>
                            <div className="min-w-[11rem] text-right">
                              <p className="text-sm font-semibold text-slate-900">
                                {statusProgressPercent ?? 0}%
                              </p>
                              <p className="text-xs text-slate-500">
                                จบแล้ว {statusCompletedTimelineCount}/
                                {statusTimelineItems.length || 0} ขั้นตอน
                              </p>
                              {statusAutoReviewRun?.updatedAt ? (
                                <p className="mt-1 text-[11px] text-slate-600">
                                  อัปเดตล่าสุด{" "}
                                  {statusAutoReviewRunUpdatedAtText}
                                </p>
                              ) : null}
                              <div className="mt-2 h-2 rounded-full bg-slate-100">
                                <div
                                  className="h-2 rounded-full bg-sky-600"
                                  style={{
                                    width: `${Math.min(100, Math.max(0, statusProgressPercent ?? 0))}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : null}
                      {isStatusAutoReviewRunAwaitingPlanReview ? (
                        <AutoReviewPlanReviewPanel
                          planReview={statusAutoReviewRunPlanReview}
                          plan={planReviewPlanData}
                          planLoadError={planReviewLoadErrorMessage}
                          onRetryLoadPlan={() => planReviewRunQuery.refetch()}
                          onApprove={() =>
                            approveAutoReviewPlanReviewMutation.mutate({
                              runId: String(statusAutoReviewRun.id),
                            })
                          }
                          approving={
                            approveAutoReviewPlanReviewMutation.isPending
                          }
                          approveError={autoReviewPlanReviewApproveError}
                          onRequestRedraft={notes =>
                            requestAutoReviewPlanRedraftMutation.mutate({
                              runId: String(statusAutoReviewRun.id),
                              notes: notes || undefined,
                            })
                          }
                          redrafting={
                            requestAutoReviewPlanRedraftMutation.isPending
                          }
                          redraftError={autoReviewPlanReviewRedraftError}
                          creativeQc={
                            (statusAutoReviewRunMetadata.creativeQc as any) ?? null
                          }
                          onStartCreativeQc={rounds => {
                            setAutoReviewCreativeQcError(null);
                            startAutoReviewCreativeQcMutation.mutate({
                              runId: String(statusAutoReviewRun.id),
                              maxImprovementRounds: rounds,
                            });
                          }}
                          creativeQcStarting={
                            startAutoReviewCreativeQcMutation.isPending
                          }
                          creativeQcError={autoReviewCreativeQcError}
                          onRepairCreativeQc={() => {
                            setAutoReviewCreativeQcError(null);
                            repairAutoReviewCreativeQcMutation.mutate({
                              runId: String(statusAutoReviewRun.id),
                            });
                          }}
                          onSelectCreativeQcRepair={() => {
                            setAutoReviewCreativeQcError(null);
                            selectAutoReviewCreativeQcRepairMutation.mutate({
                              runId: String(statusAutoReviewRun.id),
                            });
                          }}
                          creativeQcRepairing={
                            repairAutoReviewCreativeQcMutation.isPending
                          }
                          creativeQcRepairError={autoReviewCreativeQcError}
                          onCancelRun={() =>
                            cancelAutoReviewMutation.mutate({
                              runId: String(statusAutoReviewRun.id),
                            })
                          }
                          cancelling={cancelAutoReviewMutation.isPending}
                          onSaveShotDialogue={input => {
                            setDialogueSaveError(null);
                            setDialogueSavingShotId(input.shotId);
                            updateAutoReviewPlanShotDialogueMutation.mutate({
                              runId: String(statusAutoReviewRun.id),
                              shotId: input.shotId,
                              dialogue: input.dialogue,
                            });
                          }}
                          dialogueSavingShotId={dialogueSavingShotId}
                          dialogueSaveError={dialogueSaveError}
                        />
                      ) : null}
                      {isStartingAutoReviewRun && !statusAutoReviewRun ? (
                        <div className="rounded-lg border border-dashed border-sky-200 bg-white p-4 shadow-sm">
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold uppercase tracking-wide text-sky-600">
                                Timeline
                              </p>
                              <h3 className="mt-1 text-base font-semibold text-slate-950">
                                กำลังสร้าง Timeline ของงานใหม่
                              </h3>
                              <p className="mt-1 text-sm text-slate-600">
                                เริ่มงานแล้ว กำลังรอ backend สร้าง run
                                และส่งลำดับ ขั้นตอนมาแสดง
                              </p>
                              <div className="mt-4 space-y-2">
                                <div className="h-3 w-44 rounded bg-slate-100 animate-pulse" />
                                <div className="h-3 w-72 rounded bg-slate-100 animate-pulse" />
                                <div className="h-3 w-60 rounded bg-slate-100 animate-pulse" />
                              </div>
                            </div>
                            <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
                          </div>
                        </div>
                      ) : null}
                      {hiddenAutoReviewHistoryCount > 0 ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                          <p className="text-xs text-slate-600">
                            แสดงเฉพาะงานล่าสุดและงานที่ยังทำงานอยู่ เพื่อไม่ให้
                            error เก่าปะปนกับ run ใหม่
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setShowAutoReviewHistory(value => !value)
                            }
                          >
                            {showAutoReviewHistory
                              ? "ซ่อนประวัติเก่า"
                              : `แสดงประวัติเก่า ${hiddenAutoReviewHistoryCount}`}
                          </Button>
                        </div>
                      ) : null}
                      {autoReviewRuns.isFetching ? (
                        <div className="inline-flex items-center gap-2 text-sm text-slate-500">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          กำลังโหลดสถานะงาน
                        </div>
                      ) : null}
                      {visibleAutoReviewRunItems.length === 0 &&
                      !autoReviewRuns.isFetching &&
                      !isHidingPreviousAutoReviewFailures &&
                      !isStartingAutoReviewRun ? (
                        <div className="rounded-lg border border-dashed bg-slate-50 p-4 text-sm text-slate-500">
                          ยังไม่มีประวัติงานอัตโนมัติ
                        </div>
                      ) : null}
                      {visibleAutoReviewRunItems.map(run => {
                        const timelineItems = getAutoReviewTimelineItems(run);
                        const projection = getAutoReviewTimelineProjection(run);
                        const projectionDetail = asRecord(
                          projection.statusDetail
                        );
                        const runStateFamily = autoReviewStateFamily({
                          status: run.status,
                          detail: projectionDetail,
                          stageKey: projection.currentStage ?? run.currentStage,
                        });
                        const firstIncompleteTimelineItem = timelineItems.find(
                          item =>
                            ![
                              "completed",
                              "completed_with_warnings",
                              "skipped",
                            ].includes(String(item?.status))
                        );
                        const liveTimelineItem = timelineItems.find(item =>
                          [
                            "running",
                            "waiting_provider",
                            "qa_pending",
                            "repairing",
                            "awaiting_credit_authorization",
                            "blocked",
                            "blocked_needs_user",
                            "cancelled",
                            "failed",
                          ].includes(String(item?.status))
                        );
                        const projectedTimelineItem = timelineItems.find(
                          item =>
                            compactText(item?.stageKey) ===
                            compactText(
                              projection.currentStage ?? run.currentStage
                            )
                        );
                        const activeTimelineItem =
                          liveTimelineItem ??
                          firstIncompleteTimelineItem ??
                          projectedTimelineItem;
                        const activeTimelineStageKey = compactText(
                          activeTimelineItem?.stageKey ??
                            projection.currentStage ??
                            run.currentStage
                        );
                        const completedTimelineCount = timelineItems.filter(
                          item =>
                            [
                              "completed",
                              "completed_with_warnings",
                              "skipped",
                            ].includes(String(item?.status))
                        ).length;
                        const remainingTimelineCount = Math.max(
                          0,
                          timelineItems.length - completedTimelineCount
                        );
                        const runNextAction = compactText(
                          projection.nextAction ?? projectionDetail.nextAction
                        );
                        const projectionProgress =
                          typeof projection.progressPercent === "number"
                            ? Math.round(projection.progressPercent)
                            : null;
                        const runId =
                          compactText(run.id) ||
                          compactText(run.productionRunId);
                        const runHyperframesRenderRef =
                          hyperframesRenderRefFromAutoReviewRun(run);
                        const runOutputLinks = [
                          ...(Array.isArray(run?.apiProjection?.outputLinks)
                            ? run.apiProjection.outputLinks
                            : []),
                          ...(Array.isArray(projection.outputLinks)
                            ? projection.outputLinks
                            : []),
                        ]
                          .map(link => ({
                            ...asRecord(link),
                            url: normalizeAutoReviewOutputLinkUrl(link, {
                              productId: run.productId ?? productId,
                              runId: runHyperframesRenderRef?.runId || runId,
                              renderJobId: runHyperframesRenderRef?.renderJobId,
                            }),
                          }))
                          .filter(
                            (link, index, links) =>
                              compactText(link?.url) &&
                              links.findIndex(
                                candidate =>
                                  compactText(candidate?.url) ===
                                  compactText(link?.url)
                              ) === index
                          );
                        const runCreditSummary = formatAutoReviewCreditSummary(
                          run.creditSummary ?? run.apiProjection?.creditSummary
                        );
                        const usesPreferredTimeline =
                          Array.isArray(run?.apiProjection?.timeline?.items) &&
                          run.apiProjection.timeline.items.length > 0;
                        const lockedAnchors = getAutoReviewLockedAnchors(run);
                        const automationSummary =
                          getAutoReviewAutomationSummary(run);
                        const isHistoricalAutoReviewRun =
                          Boolean(
                            showAutoReviewHistory &&
                            latestAutoReviewRunId &&
                            runId &&
                            runId !== latestAutoReviewRunId
                          ) && !isAutoReviewRunBlockingStart(run);
                        const isRunCollapsed =
                          Boolean(runId) &&
                          (isHistoricalAutoReviewRun
                            ? !collapsedAutoReviewRunIds.has(runId)
                            : collapsedAutoReviewRunIds.has(runId));
                        const timelinePanelId = runId
                          ? `${runId}:timeline`
                          : "";
                        const isTimelineCollapsed =
                          Boolean(timelinePanelId) &&
                          collapsedAutoReviewPanelIds.has(timelinePanelId);
                        const storyboardReviewLink =
                          normalizeStoryboardReviewLink(
                            run.links?.storyboardReview,
                            {
                              productId: run.productId ?? productId,
                              runId: runHyperframesRenderRef?.runId || runId,
                              renderJobId: runHyperframesRenderRef?.renderJobId,
                            }
                          );
                        return (
                          <article
                            key={run.id}
                            className="rounded-lg border bg-white p-4 shadow-sm"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${runStateFamily.className}`}
                                  >
                                    {runStateFamily.label}
                                  </span>
                                  <span className="text-xs text-slate-500">
                                    {autoReviewStageLabel(
                                      String(run.currentStage)
                                    )}
                                  </span>
                                  <span className="text-xs text-slate-600">
                                    {run.stageIndex}/{run.stageCount}
                                  </span>
                                  {projectionProgress != null ? (
                                    <span className="text-xs text-slate-600">
                                      {projectionProgress}%
                                    </span>
                                  ) : null}
                                  {isHistoricalAutoReviewRun ? (
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                                      ประวัติเก่า
                                    </span>
                                  ) : null}
                                </div>
                                <p className="mt-2 text-sm font-medium text-slate-900">
                                  {run.productionRunId}
                                </p>
                                <p className="mt-1 text-xs text-slate-500">
                                  {run.outputMode === "full_video"
                                    ? "Full video"
                                    : "Storyboard + images"}{" "}
                                  ·{" "}
                                  {run.frameStrategy === "video_shot_start_stop"
                                    ? "Start/Stop frame"
                                    : "3x3 split"}
                                  {run.metadataJson?.resolvedAudioStrategy
                                    ? ` · ${String(run.metadataJson.resolvedAudioStrategy).replaceAll("_", " ")}`
                                    : ""}
                                </p>
                                {!isRunCollapsed ? (
                                  <>
                                    <p className="mt-2 text-xs leading-5 text-slate-600">
                                      {runStateFamily.description}
                                      {projectionDetail.safeMessage
                                        ? ` · ${autoReviewDisplayMessage(projectionDetail.safeMessage)}`
                                        : ""}
                                    </p>
                                    <div className="mt-2 flex flex-wrap gap-1 text-[11px] text-slate-500">
                                      {autoReviewTechnicalIds({
                                        status: run.status,
                                        detail: projectionDetail,
                                        stageKey:
                                          projection.currentStage ??
                                          run.currentStage,
                                      }).map(id => (
                                        <span
                                          key={id}
                                          className="max-w-[12rem] truncate rounded bg-slate-100 px-2 py-0.5 text-slate-600"
                                        >
                                          {id}
                                        </span>
                                      ))}
                                    </div>
                                    {activeTimelineItem ? (
                                      <p className="mt-2 text-xs text-slate-500">
                                        ตอนนี้:{" "}
                                        {compactText(
                                          activeTimelineItem.label
                                        ) ||
                                          autoReviewStageLabel(
                                            compactText(
                                              activeTimelineItem.stageKey
                                            )
                                          )}{" "}
                                        · เหลืออีก {remainingTimelineCount}{" "}
                                        ขั้นตอน
                                      </p>
                                    ) : null}
                                    {runNextAction ? (
                                      <p className="mt-1 text-xs text-amber-700">
                                        ถัดไป: {runNextAction}
                                      </p>
                                    ) : null}
                                    {run.errorMessage ? (
                                      <p className="mt-2 text-sm text-red-600">
                                        {autoReviewDisplayMessage(
                                          run.errorMessage
                                        )}
                                      </p>
                                    ) : null}
                                    {lockedAnchors.length > 0 ? (
                                      <div className="mt-3 grid gap-2 sm:grid-cols-3">
                                        {lockedAnchors.map(anchor => (
                                          <div
                                            key={`${anchor.role}-${anchor.ref || anchor.url}`}
                                            className="rounded-md border bg-slate-50 p-2"
                                          >
                                            <div className="flex items-center gap-2">
                                              {anchor.url ? (
                                                <AuthenticatedMediaImage
                                                  src={anchor.url}
                                                  alt={`${anchor.role} locked anchor`}
                                                  className="h-10 w-10 rounded border bg-white object-cover"
                                                  loading="lazy"
                                                />
                                              ) : null}
                                              <div className="min-w-0">
                                                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                                  {anchor.role} lock
                                                </p>
                                                <p className="truncate text-xs text-slate-700">
                                                  {shortAuditRef(anchor.ref) ||
                                                    shortAuditRef(
                                                      anchor.source
                                                    ) ||
                                                    "locked"}
                                                </p>
                                              </div>
                                            </div>
                                            {anchor.hash ? (
                                              <p className="mt-1 truncate text-[11px] text-slate-500">
                                                hash{" "}
                                                {shortAuditRef(anchor.hash, 18)}
                                              </p>
                                            ) : null}
                                            {anchor.source ? (
                                              <p className="mt-1 truncate text-[11px] text-slate-500">
                                                source {anchor.source}
                                              </p>
                                            ) : null}
                                          </div>
                                        ))}
                                      </div>
                                    ) : null}
                                    {automationSummary.length > 0 ? (
                                      <div className="mt-3 flex flex-wrap gap-1">
                                        {automationSummary.map(item => (
                                          <span
                                            key={`${item.label}-${item.value}`}
                                            className="rounded border bg-white px-2 py-1 text-[11px] text-slate-600"
                                          >
                                            <span className="font-semibold">
                                              {item.label}
                                            </span>{" "}
                                            {item.value}
                                          </span>
                                        ))}
                                      </div>
                                    ) : null}
                                  </>
                                ) : null}
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {autoStoryboardPlan?.primaryAction.actionId ===
                                  "resume_auto_storyboard_review" &&
                                autoStoryboardPlan.activeRunId ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100"
                                    onClick={() => startAutoStoryboardReview()}
                                  >
                                    <RefreshCw className="mr-2 h-4 w-4" />
                                    {hyperframesCopy.resumeAutoReview}
                                  </Button>
                                ) : null}
                                {runId ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                      toggleAutoReviewRunCollapsed(runId)
                                    }
                                  >
                                    {isRunCollapsed ? (
                                      <ChevronDown className="mr-2 h-4 w-4" />
                                    ) : (
                                      <ChevronUp className="mr-2 h-4 w-4" />
                                    )}
                                    {isRunCollapsed ? "ขยาย" : "ย่อ"}
                                  </Button>
                                ) : null}
                                {run.links?.productionProject ? (
                                  <a
                                    href={run.links.productionProject}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label="Open Production project"
                                    className="inline-flex h-9 items-center rounded-md border bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
                                  >
                                    <ExternalLink className="mr-2 h-4 w-4" />
                                    Production
                                  </a>
                                ) : null}
                                {storyboardReviewLink ? (
                                  <a
                                    href={storyboardReviewLink}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label="Open Storyboard review"
                                    className="inline-flex h-9 items-center rounded-md border bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
                                  >
                                    Storyboard
                                  </a>
                                ) : null}
                                {run.links?.videoEditor ? (
                                  <a
                                    href={run.links.videoEditor}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label="Open Video Editor"
                                    className="inline-flex h-9 items-center rounded-md border bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
                                  >
                                    Video Editor
                                  </a>
                                ) : null}
                                {run.links?.libraryItem ? (
                                  <a
                                    href={run.links.libraryItem}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label="Open final Library video"
                                    className="inline-flex h-9 items-center rounded-md border border-emerald-200 bg-emerald-50 px-3 text-sm font-medium text-emerald-700 shadow-sm hover:bg-emerald-100"
                                  >
                                    Library
                                  </a>
                                ) : null}
                                {isAutoReviewRunBlockingStart(run) ? (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="text-red-600 hover:bg-red-50 hover:text-red-700"
                                    onClick={() =>
                                      cancelAutoReviewMutation.mutate({
                                        runId: String(run.id),
                                      })
                                    }
                                    disabled={
                                      cancelAutoReviewMutation.isPending
                                    }
                                  >
                                    ยกเลิก
                                  </Button>
                                ) : null}
                              </div>
                            </div>

                            {!isRunCollapsed ? (
                              <div className="mt-4 rounded-lg border bg-slate-50 p-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h3 className="text-sm font-semibold text-slate-900">
                                      Timeline
                                    </h3>
                                    <span className="rounded-full bg-white px-2 py-0.5 text-[11px] text-slate-500">
                                      {usesPreferredTimeline
                                        ? "ละเอียด"
                                        : "สรุป"}
                                    </span>
                                    <span className="rounded-full bg-white px-2 py-0.5 text-[11px] text-slate-500">
                                      จบแล้ว {completedTimelineCount}/
                                      {timelineItems.length}
                                    </span>
                                  </div>
                                  {runCreditSummary ? (
                                    <p className="text-xs text-slate-600">
                                      Credit: {runCreditSummary}
                                    </p>
                                  ) : null}
                                  {timelinePanelId ? (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() =>
                                        toggleAutoReviewPanelCollapsed(
                                          timelinePanelId
                                        )
                                      }
                                    >
                                      {isTimelineCollapsed ? (
                                        <ChevronDown className="mr-2 h-4 w-4" />
                                      ) : (
                                        <ChevronUp className="mr-2 h-4 w-4" />
                                      )}
                                      {isTimelineCollapsed ? "ขยาย" : "ย่อ"}
                                    </Button>
                                  ) : null}
                                </div>
                                {!isTimelineCollapsed ? (
                                  <>
                                    <p className="mt-2 text-xs leading-5 text-slate-600">
                                      แสดงสิ่งที่เกิดขึ้นแล้ว ขั้นตอนปัจจุบัน
                                      งานที่เหลือ blocker, output และสถานะ
                                      repair จาก backend projection
                                    </p>
                                    {runOutputLinks.length > 0 ? (
                                      <div className="mt-2 flex flex-wrap gap-1">
                                        <span className="mr-1 text-[11px] font-medium text-slate-500">
                                          Outputs
                                        </span>
                                        {runOutputLinks
                                          .slice(0, 5)
                                          .map((link: any) => (
                                            <a
                                              key={`${compactText(link.kind)}-${compactText(link.url)}`}
                                              href={compactText(link.url)}
                                              target="_blank"
                                              rel="noreferrer"
                                              className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100"
                                            >
                                              {autoReviewLinkLabel(link)}
                                            </a>
                                          ))}
                                        {runOutputLinks.length > 5 ? (
                                          <span className="text-[11px] text-slate-500">
                                            +{runOutputLinks.length - 5}
                                          </span>
                                        ) : null}
                                      </div>
                                    ) : null}
                                    <ol className="mt-3 space-y-2">
                                      {timelineItems.map((item, index) => {
                                        const detail = asRecord(item?.detail);
                                        const detailMessage =
                                          autoReviewDisplayMessage(
                                            detail.safeMessage ??
                                              item?.blockerMessage ??
                                              item?.errorMessage
                                          );
                                        const nextAction = compactText(
                                          detail.nextAction
                                        );
                                        const reasonCodes = compactStringList(
                                          detail.reasonCodes
                                        );
                                        const evidenceRefs = compactStringList(
                                          item?.evidenceRefs
                                        );
                                        const qaRefs = compactStringList(
                                          item?.qaVerdictRefs ?? item?.qaRefs
                                        );
                                        const repairRefs = compactStringList(
                                          item?.repairRefs
                                        );
                                        const qualitySummary =
                                          autoReviewTimelineQualitySummary({
                                            status: item?.status,
                                            reasonCodes,
                                            qaRefs,
                                            repairRefs,
                                          });
                                        const itemCreditSummary =
                                          formatAutoReviewCreditSummary(
                                            item?.credit
                                          );
                                        const outputLinks = Array.isArray(
                                          item?.outputLinks
                                        )
                                          ? item.outputLinks
                                          : [];
                                        const itemStateFamily =
                                          autoReviewStateFamily({
                                            status: item?.status,
                                            detail,
                                            stageKey: item?.stageKey,
                                          });
                                        const technicalIds =
                                          autoReviewTechnicalIds({
                                            status: item?.status,
                                            detail,
                                            stageKey: item?.stageKey,
                                          });
                                        const imageAttemptCards =
                                          compactText(item?.stageKey) ===
                                          "image_generation"
                                            ? autoReviewImageAttemptCards(run)
                                            : [];
                                        const promptSkillDebug =
                                          autoReviewPromptSkillDebug(
                                            item?.promptSkillDebug
                                          );
                                        const isCurrentTimelineStage =
                                          activeTimelineStageKey &&
                                          compactText(item?.stageKey) ===
                                            activeTimelineStageKey;
                                        return (
                                          <li
                                            key={`${compactText(item?.stageKey) || "stage"}-${index}`}
                                            className={`relative overflow-hidden rounded-md border p-3 ${
                                              isCurrentTimelineStage
                                                ? autoReviewCurrentStageContainerClass(
                                                    {
                                                      status: item?.status,
                                                      detail,
                                                    }
                                                  )
                                                : "bg-white"
                                            }`}
                                          >
                                            {isCurrentTimelineStage ? (
                                              <span
                                                className={`absolute inset-y-0 left-0 w-1.5 ${autoReviewCurrentStageAccentClass(
                                                  {
                                                    status: item?.status,
                                                    detail,
                                                  }
                                                )}`}
                                                aria-hidden="true"
                                              />
                                            ) : null}
                                            <div className="flex flex-wrap items-start justify-between gap-2">
                                              <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-2">
                                                  <span
                                                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${itemStateFamily.className}`}
                                                  >
                                                    {itemStateFamily.label}
                                                  </span>
                                                  <span className="text-sm font-medium text-slate-900">
                                                    {compactText(item?.label) ||
                                                      autoReviewStageLabel(
                                                        compactText(
                                                          item?.stageKey
                                                        )
                                                      )}
                                                  </span>
                                                  {isCurrentTimelineStage ? (
                                                    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                                                      ขั้นตอนปัจจุบัน
                                                    </span>
                                                  ) : null}
                                                  {typeof item?.progressPercent ===
                                                  "number" ? (
                                                    <span className="text-xs text-slate-600">
                                                      {Math.round(
                                                        item.progressPercent
                                                      )}
                                                      %
                                                    </span>
                                                  ) : null}
                                                </div>
                                                <p className="mt-1 text-xs text-slate-500">
                                                  {itemStateFamily.description}
                                                </p>
                                                {technicalIds.length > 0 ? (
                                                  <div className="mt-1 flex flex-wrap gap-1">
                                                    {technicalIds.map(id => (
                                                      <span
                                                        key={id}
                                                        className="max-w-[11rem] truncate rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                                                      >
                                                        {id}
                                                      </span>
                                                    ))}
                                                  </div>
                                                ) : null}
                                                {compactText(
                                                  item?.activeSubstep
                                                ) ? (
                                                  <p className="mt-1 text-xs text-slate-500">
                                                    ขั้นตอนย่อย:{" "}
                                                    {compactText(
                                                      item.activeSubstep
                                                    )}
                                                  </p>
                                                ) : null}
                                                {qualitySummary ? (
                                                  <div
                                                    className={`mt-2 rounded-md border px-3 py-2 text-xs ${
                                                      qualitySummary.tone ===
                                                      "success"
                                                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                                        : qualitySummary.tone ===
                                                            "error"
                                                          ? "border-red-200 bg-red-50 text-red-800"
                                                          : "border-amber-200 bg-amber-50 text-amber-800"
                                                    }`}
                                                  >
                                                    <p className="font-semibold">
                                                      {qualitySummary.title}
                                                    </p>
                                                    {qualitySummary.items
                                                      .length > 0 ? (
                                                      <ul className="mt-1 space-y-1">
                                                        {qualitySummary.items.map(
                                                          item => (
                                                            <li key={item}>
                                                              {item}
                                                            </li>
                                                          )
                                                        )}
                                                      </ul>
                                                    ) : null}
                                                  </div>
                                                ) : null}
                                                {imageAttemptCards.length >
                                                0 ? (
                                                  <div className="mt-3 space-y-2">
                                                    <p className="text-[11px] font-semibold text-slate-500">
                                                      ประวัติรูปแต่ละรอบ
                                                    </p>
                                                    {imageAttemptCards.map(
                                                      card => (
                                                        <div
                                                          key={`${run.id}-image-attempt-${card.attempt}`}
                                                          className={`rounded-md border p-2 text-xs ${
                                                            card.tone ===
                                                            "success"
                                                              ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                                                              : card.tone ===
                                                                  "error"
                                                                ? "border-red-200 bg-red-50/70 text-red-900"
                                                                : card.tone ===
                                                                    "warning"
                                                                  ? "border-amber-200 bg-amber-50/70 text-amber-900"
                                                                  : "border-slate-200 bg-slate-50 text-slate-700"
                                                          }`}
                                                        >
                                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <span className="font-semibold">
                                                              {card.title}
                                                            </span>
                                                            <div className="flex flex-wrap items-center gap-1">
                                                              {card.selected ? (
                                                                <span className="rounded bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                                                                  ใช้สร้าง
                                                                  Storyboard
                                                                  Review แล้ว
                                                                </span>
                                                              ) : null}
                                                              <span className="rounded bg-white/80 px-2 py-0.5 text-[11px]">
                                                                {card.status}
                                                              </span>
                                                            </div>
                                                          </div>
                                                          <p className="mt-1">
                                                            {card.message}
                                                          </p>
                                                          <div className="mt-2 flex flex-wrap items-center gap-2">
                                                            <Button
                                                              type="button"
                                                              size="sm"
                                                              variant={
                                                                card.selected
                                                                  ? "secondary"
                                                                  : "default"
                                                              }
                                                              disabled={
                                                                card.selected ||
                                                                !card.canCreateStoryboardReview ||
                                                                selectAutoReviewImageAttemptMutation.isPending
                                                              }
                                                              onClick={() =>
                                                                selectAutoReviewImageAttemptMutation.mutate(
                                                                  {
                                                                    runId:
                                                                      compactText(
                                                                        run.id
                                                                      ),
                                                                    attempt:
                                                                      card.attempt,
                                                                  }
                                                                )
                                                              }
                                                              className="h-8 gap-1 rounded-md text-xs"
                                                            >
                                                              {selectAutoReviewImageAttemptMutation.isPending ? (
                                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                              ) : (
                                                                <ExternalLink className="h-3.5 w-3.5" />
                                                              )}
                                                              {card.selected
                                                                ? "ใช้ชุดนี้อยู่"
                                                                : "ใช้ภาพชุดนี้สร้าง Storyboard Review"}
                                                            </Button>
                                                            {card.hasPublishSafetyBlocker ? (
                                                              <span className="text-[11px] font-semibold text-red-700">
                                                                บล็อกการส่งต่อ:
                                                                ภาพเด็กเสื้อผ้าไม่ครบหรือไม่เหมาะกับ
                                                                publish
                                                              </span>
                                                            ) : !card.canCreateStoryboardReview ? (
                                                              <span className="text-[11px] text-amber-700">
                                                                ยังไม่มีภาพหรือเฟรมที่ใช้สร้างได้
                                                              </span>
                                                            ) : card.selected ? (
                                                              <span className="text-[11px] text-sky-700">
                                                                สร้าง Storyboard
                                                                Review
                                                                จากชุดนี้แล้ว
                                                              </span>
                                                            ) : (
                                                              <span className="text-[11px] text-slate-500">
                                                                ใช้เมื่อระบบเลือกชุดอื่นผิดจากที่ต้องการ
                                                              </span>
                                                            )}
                                                          </div>
                                                          {card.reasons.length >
                                                          0 ? (
                                                            <div className="mt-2 flex flex-wrap gap-1">
                                                              {card.reasons
                                                                .slice(0, 5)
                                                                .map(reason => (
                                                                  <span
                                                                    key={reason}
                                                                    className="rounded bg-white/80 px-2 py-0.5 text-[11px]"
                                                                  >
                                                                    {autoReviewFriendlyReason(
                                                                      reason
                                                                    )}
                                                                  </span>
                                                                ))}
                                                            </div>
                                                          ) : null}
                                                          {card.thumbnails
                                                            .length > 0 ? (
                                                            <div className="mt-2 flex flex-wrap gap-2">
                                                              {card.thumbnails.map(
                                                                thumb => (
                                                                  <button
                                                                    key={`${card.attempt}-${thumb.unitId}-${thumb.url}`}
                                                                    type="button"
                                                                    onClick={() =>
                                                                      setPreviewAutoReviewImage(
                                                                        {
                                                                          url: thumb.url,
                                                                          title:
                                                                            thumb.title,
                                                                        }
                                                                      )
                                                                    }
                                                                    className="group relative h-20 w-14 overflow-hidden rounded border bg-white shadow-sm"
                                                                    aria-label={`ดูภาพ ${thumb.title}`}
                                                                  >
                                                                    <AuthenticatedMediaImage
                                                                      src={
                                                                        thumb.url
                                                                      }
                                                                      alt={
                                                                        thumb.title
                                                                      }
                                                                      className="h-full w-full object-cover"
                                                                      loading="lazy"
                                                                    />
                                                                    <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1 py-0.5 text-[10px] text-white">
                                                                      {thumb.status ||
                                                                        "image"}
                                                                    </span>
                                                                    <span className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-slate-700 opacity-0 shadow transition group-hover:opacity-100">
                                                                      <Maximize2 className="h-3 w-3" />
                                                                    </span>
                                                                  </button>
                                                                )
                                                              )}
                                                            </div>
                                                          ) : null}
                                                          {card.promptHash ||
                                                          card.promptLengthChars ? (
                                                            <p className="mt-2 text-[11px] text-slate-500">
                                                              prompt{" "}
                                                              {card.promptHash
                                                                ? shortAuditRef(
                                                                    card.promptHash,
                                                                    18
                                                                  )
                                                                : "-"}{" "}
                                                              {card.promptLengthChars
                                                                ? `· ${card.promptLengthChars} chars`
                                                                : ""}
                                                            </p>
                                                          ) : null}
                                                          {card.prompt ||
                                                          card.promptSnippet ? (
                                                            <details className="mt-2 rounded-md border border-white/70 bg-white/70 px-2 py-1.5 text-[11px] text-slate-700">
                                                              <summary className="cursor-pointer select-none font-semibold text-slate-700">
                                                                ตรวจ Prompt
                                                                รอบนี้{" "}
                                                                <span className="font-normal text-slate-500">
                                                                  {card.prompt
                                                                    ? `เต็ม ${card.prompt.length.toLocaleString()} chars`
                                                                    : `preview ${card.promptLengthChars ? `${card.promptLengthChars.toLocaleString()} chars` : ""}`}
                                                                </span>
                                                              </summary>
                                                              <textarea
                                                                readOnly
                                                                spellCheck={
                                                                  false
                                                                }
                                                                rows={14}
                                                                value={
                                                                  card.prompt ||
                                                                  card.promptSnippet
                                                                }
                                                                className="mt-2 min-h-[18rem] w-full resize-y rounded-md border border-slate-200 bg-white p-2 font-mono text-[11px] leading-5 text-slate-700 shadow-inner"
                                                                aria-label={`Prompt รูปชุดที่ ${card.attempt}`}
                                                              />
                                                            </details>
                                                          ) : null}
                                                        </div>
                                                      )
                                                    )}
                                                  </div>
                                                ) : null}
                                                {promptSkillDebug ? (
                                                  <details
                                                    className="mt-3 rounded-md border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs text-slate-700"
                                                    open={
                                                      Boolean(
                                                        isCurrentTimelineStage
                                                      ) ||
                                                      compactText(
                                                        item?.status
                                                      ) === "failed"
                                                    }
                                                  >
                                                    <summary className="cursor-pointer select-none font-semibold text-sky-800">
                                                      Prompt จาก skill{" "}
                                                      <span className="font-normal text-sky-700">
                                                        {promptSkillDebug.length.toLocaleString()}{" "}
                                                        chars
                                                        {promptSkillDebug.maxOutputChars
                                                          ? ` / limit ${promptSkillDebug.maxOutputChars.toLocaleString()}`
                                                          : ""}
                                                      </span>
                                                    </summary>
                                                    <div className="mt-2 flex flex-wrap gap-1">
                                                      {[
                                                        promptSkillDebug.skillId,
                                                        promptSkillDebug.unitId,
                                                        promptSkillDebug.reasonCode,
                                                        promptSkillDebug.status,
                                                        promptSkillDebug.modelId,
                                                        promptSkillDebug.providerName,
                                                        promptSkillDebug.finishReason,
                                                      ]
                                                        .filter(Boolean)
                                                        .slice(0, 8)
                                                        .map(
                                                          (meta, metaIndex) => (
                                                            <span
                                                              key={`${meta}-${metaIndex}`}
                                                              className="max-w-[14rem] truncate rounded bg-white px-2 py-0.5 text-[11px] text-slate-600"
                                                            >
                                                              {meta}
                                                            </span>
                                                          )
                                                        )}
                                                      {promptSkillDebug.attempt ? (
                                                        <span className="rounded bg-white px-2 py-0.5 text-[11px] text-slate-600">
                                                          attempt{" "}
                                                          {
                                                            promptSkillDebug.attempt
                                                          }
                                                        </span>
                                                      ) : null}
                                                      {promptSkillDebug.promptAttempt ? (
                                                        <span className="rounded bg-white px-2 py-0.5 text-[11px] text-slate-600">
                                                          prompt attempt{" "}
                                                          {
                                                            promptSkillDebug.promptAttempt
                                                          }
                                                        </span>
                                                      ) : null}
                                                    </div>
                                                    {promptSkillDebug.blockers
                                                      .length > 0 ? (
                                                      <div className="mt-2 flex flex-wrap gap-1">
                                                        <span className="mr-1 text-[11px] font-medium text-slate-500">
                                                          Blockers
                                                        </span>
                                                        {promptSkillDebug.blockers
                                                          .slice(0, 10)
                                                          .map(blocker => (
                                                            <span
                                                              key={blocker}
                                                              className="max-w-[14rem] truncate rounded bg-red-50 px-2 py-0.5 text-[11px] text-red-700"
                                                            >
                                                              {blocker}
                                                            </span>
                                                          ))}
                                                        {promptSkillDebug
                                                          .blockers.length >
                                                        10 ? (
                                                          <span className="text-[11px] text-slate-500">
                                                            +
                                                            {promptSkillDebug
                                                              .blockers.length -
                                                              10}
                                                          </span>
                                                        ) : null}
                                                      </div>
                                                    ) : null}
                                                    {promptSkillDebug.fullOutputLogPath ? (
                                                      <p className="mt-2 truncate font-mono text-[11px] text-slate-500">
                                                        log:{" "}
                                                        {
                                                          promptSkillDebug.fullOutputLogPath
                                                        }
                                                      </p>
                                                    ) : null}
                                                    <textarea
                                                      readOnly
                                                      spellCheck={false}
                                                      rows={10}
                                                      value={
                                                        promptSkillDebug.prompt
                                                      }
                                                      className="mt-2 min-h-[12rem] w-full resize-y rounded-md border border-sky-200 bg-white p-2 font-mono text-[11px] leading-5 text-slate-700 shadow-inner"
                                                      aria-label="Prompt จาก skill product-reference-storyboard"
                                                    />
                                                  </details>
                                                ) : null}
                                              </div>
                                              {itemCreditSummary ? (
                                                <span className="rounded bg-slate-50 px-2 py-1 text-[11px] text-slate-500">
                                                  Credit: {itemCreditSummary}
                                                </span>
                                              ) : null}
                                            </div>
                                            {detailMessage ? (
                                              <p
                                                className={`mt-2 text-xs leading-5 ${
                                                  String(detail.severity) ===
                                                    "error" ||
                                                  String(detail.severity) ===
                                                    "blocked"
                                                    ? "text-red-700"
                                                    : "text-slate-600"
                                                }`}
                                              >
                                                {detailMessage}
                                              </p>
                                            ) : null}
                                            {nextAction ? (
                                              <p className="mt-1 text-xs text-slate-500">
                                                ถัดไป: {nextAction}
                                              </p>
                                            ) : null}
                                            {reasonCodes.length > 0 ? (
                                              <div className="mt-2 flex flex-wrap gap-1">
                                                <span className="mr-1 text-[11px] font-medium text-slate-500">
                                                  ตัวบล็อก
                                                </span>
                                                {reasonCodes
                                                  .slice(0, 4)
                                                  .map(ref => (
                                                    <span
                                                      key={ref}
                                                      className="max-w-[12rem] truncate rounded bg-red-50 px-2 py-0.5 text-[11px] text-red-700"
                                                    >
                                                      {ref}
                                                    </span>
                                                  ))}
                                              </div>
                                            ) : null}
                                            <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-500">
                                              {evidenceRefs.length > 0 ? (
                                                <div className="flex min-w-0 flex-wrap gap-1">
                                                  <span className="font-medium">
                                                    Evidence
                                                  </span>
                                                  {evidenceRefs
                                                    .slice(0, 3)
                                                    .map(ref => (
                                                      <AutoReviewRefChip
                                                        key={ref}
                                                        value={ref}
                                                        className="max-w-[11rem] truncate rounded bg-slate-100 px-2 py-0.5 text-slate-600"
                                                      />
                                                    ))}
                                                  {evidenceRefs.length > 3 ? (
                                                    <span>
                                                      +{evidenceRefs.length - 3}
                                                    </span>
                                                  ) : null}
                                                </div>
                                              ) : null}
                                              {qaRefs.length > 0 ? (
                                                <div className="flex min-w-0 flex-wrap gap-1">
                                                  <span className="font-medium">
                                                    QA
                                                  </span>
                                                  {qaRefs
                                                    .slice(0, 3)
                                                    .map(ref => (
                                                      <AutoReviewRefChip
                                                        key={ref}
                                                        value={ref}
                                                        className="max-w-[11rem] truncate rounded bg-sky-50 px-2 py-0.5 text-sky-700"
                                                      />
                                                    ))}
                                                  {qaRefs.length > 3 ? (
                                                    <span>
                                                      +{qaRefs.length - 3}
                                                    </span>
                                                  ) : null}
                                                </div>
                                              ) : null}
                                              {repairRefs.length > 0 ? (
                                                <div className="flex min-w-0 flex-wrap gap-1">
                                                  <span className="font-medium">
                                                    Repair
                                                  </span>
                                                  {repairRefs
                                                    .slice(0, 3)
                                                    .map(ref => (
                                                      <AutoReviewRefChip
                                                        key={ref}
                                                        value={ref}
                                                        className="max-w-[11rem] truncate rounded bg-amber-50 px-2 py-0.5 text-amber-700"
                                                      />
                                                    ))}
                                                  {repairRefs.length > 3 ? (
                                                    <span>
                                                      +{repairRefs.length - 3}
                                                    </span>
                                                  ) : null}
                                                </div>
                                              ) : null}
                                            </div>
                                            {outputLinks.length > 0 ? (
                                              <div className="mt-2 flex flex-wrap gap-2">
                                                {outputLinks.map(
                                                  (link: any) => {
                                                    const href =
                                                      normalizeAutoReviewOutputLinkUrl(
                                                        link,
                                                        {
                                                          productId:
                                                            run.productId ??
                                                            productId,
                                                          runId:
                                                            runHyperframesRenderRef?.runId ||
                                                            runId,
                                                          renderJobId:
                                                            runHyperframesRenderRef?.renderJobId,
                                                        }
                                                      );
                                                    if (!href) return null;
                                                    const label =
                                                      autoReviewLinkLabel(link);
                                                    return (
                                                      <a
                                                        key={`${href}-${label}`}
                                                        href={href}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="inline-flex items-center rounded border bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                                                        aria-label={`Open timeline output ${label}`}
                                                      >
                                                        <ExternalLink className="mr-1 h-3 w-3" />
                                                        {label}
                                                      </a>
                                                    );
                                                  }
                                                )}
                                              </div>
                                            ) : null}
                                          </li>
                                        );
                                      })}
                                    </ol>
                                  </>
                                ) : null}
                              </div>
                            ) : null}
                          </article>
                        );
                      })}
                    </>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="rounded-lg border bg-white p-6 shadow-sm">
            {history.length > 0 ? (
              <>
                <h2 className="mt-8 text-lg font-semibold">Update History</h2>
                <p className="mt-1 text-sm text-slate-500">
                  ทุกครั้งที่อัปโหลดสินค้านี้ซ้ำ ระบบจะบันทึกยอดขายและจำนวนรีวิว
                  ณ วันนั้นไว้ ใช้ดูว่าสินค้ายังโตอยู่หรือไม่ก่อนตัดสินใจโปรโมท
                </p>
                {historyGrowth ? (
                  <div className="mt-3 grid gap-3 rounded-md border bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <div className="text-xs uppercase text-slate-500">
                        ช่วงที่เก็บข้อมูล
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-800">
                        {historyGrowth.days} วัน
                      </div>
                      <div className="text-xs text-slate-500">
                        {new Date(
                          historyGrowth.firstCapturedAt
                        ).toLocaleDateString()}{" "}
                        →{" "}
                        {new Date(
                          historyGrowth.latestCapturedAt
                        ).toLocaleDateString()}{" "}
                        ({historyGrowth.snapshotCount} ครั้ง)
                      </div>
                    </div>
                    <div>
                      <div className="text-xs uppercase text-slate-500">
                        ยอดขายเพิ่มขึ้น
                      </div>
                      <div
                        className={`mt-1 text-sm font-semibold ${deltaToneClassName(historyGrowth.soldDelta)}`}
                      >
                        {formatSignedCount(historyGrowth.soldDelta)}
                      </div>
                      <div className="text-xs text-slate-500">
                        {formatPerDayRate(historyGrowth.soldPerDay)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs uppercase text-slate-500">
                        รีวิวเพิ่มขึ้น
                      </div>
                      <div
                        className={`mt-1 text-sm font-semibold ${deltaToneClassName(historyGrowth.reviewDelta)}`}
                      >
                        {formatSignedCount(historyGrowth.reviewDelta)}
                      </div>
                      <div className="text-xs text-slate-500">
                        {formatPerDayRate(historyGrowth.reviewPerDay)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs uppercase text-slate-500">
                        Rating / ราคา
                      </div>
                      <div
                        className={`mt-1 text-sm font-semibold ${deltaToneClassName(historyGrowth.ratingDelta)}`}
                      >
                        {formatSignedDecimal(historyGrowth.ratingDelta, 2)}
                      </div>
                      <div className="text-xs text-slate-500">
                        ราคา {formatSignedDecimal(historyGrowth.priceDelta, 2)}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 rounded-md border bg-slate-50 p-3 text-sm text-slate-500">
                    มีข้อมูลบันทึกไว้เพียงครั้งเดียว
                    ยังเทียบการเปลี่ยนแปลงไม่ได้ — อัปโหลดสินค้านี้อีกครั้งในภายหลัง
                    ระบบจะเทียบยอดขายและจำนวนรีวิวให้อัตโนมัติ
                  </p>
                )}
                <div className="mt-3 overflow-x-auto rounded-md border">
                  <table className="min-w-full divide-y text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Captured at</th>
                        <th className="px-3 py-2">Price</th>
                        <th className="px-3 py-2">Commission</th>
                        <th className="px-3 py-2">Sold</th>
                        <th className="px-3 py-2">Δ Sold</th>
                        <th className="px-3 py-2">Rating</th>
                        <th className="px-3 py-2">Reviews</th>
                        <th className="px-3 py-2">Δ Reviews</th>
                        <th className="px-3 py-2">By user</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y bg-white">
                      {historyTimeline.map(
                        ({ snapshot, previous, soldDelta, reviewDelta }) => (
                          <tr key={snapshot.id}>
                            <td className="px-3 py-2">
                              {new Date(snapshot.capturedAt).toLocaleString()}
                            </td>
                            <td className="px-3 py-2">
                              {snapshot.priceCurrent ?? "-"}{" "}
                              {snapshot.currency ?? "THB"}
                            </td>
                            <td className="px-3 py-2">
                              <div>
                                {formatCommissionRateValue(
                                  snapshot.commissionRatePercent
                                )}
                              </div>
                              <div className="text-xs text-slate-500">
                                {formatCommissionAmountValue(
                                  snapshot.priceCurrent,
                                  snapshot.commissionRatePercent,
                                  snapshot.currency
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              {formatCount(
                                snapshot.soldCountNormalized,
                                snapshot.soldCountText
                              )}
                            </td>
                            <td
                              className={`px-3 py-2 font-medium ${deltaToneClassName(soldDelta)}`}
                            >
                              {previous
                                ? formatSignedCount(soldDelta)
                                : "baseline"}
                            </td>
                            <td className="px-3 py-2">
                              {snapshot.ratingScore ?? "-"}
                            </td>
                            <td className="px-3 py-2">
                              {formatCount(
                                snapshot.reviewCountNormalized,
                                snapshot.reviewCountText
                              )}
                            </td>
                            <td
                              className={`px-3 py-2 font-medium ${deltaToneClassName(reviewDelta)}`}
                            >
                              {previous
                                ? formatSignedCount(reviewDelta)
                                : "baseline"}
                            </td>
                            <td className="px-3 py-2">
                              {snapshot.capturedByUserId ?? "-"}
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}

            <h2 className="mt-8 text-lg font-semibold">Description</h2>
            {isEditingProduct ? (
              <textarea
                className="mt-2 min-h-72 w-full rounded-md border px-3 py-2 text-sm leading-6"
                value={productEditForm.descriptionText}
                onChange={event =>
                  updateProductEditField("descriptionText", event.target.value)
                }
              />
            ) : (
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                {compactText(item.descriptionText) || "-"}
              </p>
            )}
            <details className="mt-6 rounded-md border bg-slate-50 p-3">
              <summary className="cursor-pointer select-none text-sm font-semibold text-slate-700">
                {t("marketplaceCapture.productDiagnostics.summary")}
              </summary>
              <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                {productDiagnosticsRows.map(row => (
                  <div
                    key={row.label}
                    className="rounded-md border border-slate-200 bg-white p-2"
                  >
                    <dt className="font-medium text-slate-500">{row.label}</dt>
                    <dd className="mt-1 break-words text-slate-800">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          </section>
          <MarketplaceInsightsSection
            insights={otherInsights}
            isLoading={productInsights.isLoading}
            emptyText="No AI insights have been synced for this product or its source capture yet."
            allowStorytellingAction
          />
        </div>

        <aside className="min-w-0 xl:sticky xl:top-4 xl:h-[calc(100dvh-2rem)]">
          <section className="flex h-full min-h-[640px] flex-col overflow-hidden rounded-xl border bg-white shadow-sm">
            <div className="border-b p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">Media Panel</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    History and Library assets tied to this product.
                  </p>
                </div>
                <div className="flex items-center gap-2 rounded-full border px-2 py-1">
                  <span className="text-xs font-medium text-slate-600">
                    Product filter
                  </span>
                  <Switch
                    checked={productFilterEnabled}
                    onCheckedChange={setProductFilterEnabled}
                  />
                </div>
              </div>
              <div
                className="mt-4 grid grid-cols-3 gap-2"
                role="tablist"
                aria-label="Media panel source"
              >
                {(
                  [
                    ["history", History, "History"],
                    ["library", Library, "Library"],
                    ["product", PackagePlus, "Product"],
                  ] as const
                ).map(([tab, Icon, label]) => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={panelTab === tab}
                    onClick={() => {
                      setPanelTab(tab);
                      if (tab === "product") setMediaTab("image");
                    }}
                    className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                      panelTab === tab
                        ? "border-sky-500 bg-sky-50 text-sky-700"
                        : "bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>
              <div
                className="mt-3 grid grid-cols-3 gap-2"
                role="tablist"
                aria-label="Media type"
              >
                {(["image", "video", "audio"] as ProductMediaTab[]).map(tab => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={mediaTab === tab}
                    onClick={() => setMediaTab(tab)}
                    disabled={panelTab === "product" && tab !== "image"}
                    className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-90 ${
                      mediaTab === tab
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {mediaIcon(tab)}
                    {mediaTabLabel(tab)}
                  </button>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                <Search className="h-3.5 w-3.5" />
                {productFilterEnabled
                  ? "Showing assets that match this product. Turn off to show all."
                  : "Filter is off. Showing all recent assets."}
              </div>
            </div>
            <div
              className="min-h-0 flex-1 overflow-y-auto p-4"
              onScroll={handleMediaPanelScroll}
            >
              {panelLoading ? (
                <div className="flex items-center gap-2 rounded-lg border bg-slate-50 p-3 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading media...
                </div>
              ) : null}
              {panelAssets.length === 0 && !panelLoading ? (
                <div className="rounded-lg border border-dashed bg-slate-50 p-6 text-center text-sm text-slate-500">
                  No {mediaTabLabel(mediaTab).toLowerCase()} assets found for
                  this view.
                </div>
              ) : (
                <div className="grid gap-3">
                  {panelAssets.map((asset, index) => (
                    <ProductMediaCard
                      key={`${asset.url}-${index}`}
                      asset={asset}
                      isAttaching={addProductImageMutation.isPending}
                      isDeleting={
                        panelTab === "library" &&
                        deletingLibraryItemId ===
                          Number(asRecord(asset.metadata).libraryItemId)
                      }
                      onAttachImage={attachPanelAssetAsProductImage}
                      onDelete={
                        panelTab === "library"
                          ? deletePanelLibraryAsset
                          : undefined
                      }
                    />
                  ))}
                  {panelTab === "library" &&
                  libraryItems.isFetching &&
                  libraryPanelItems.length > 0 ? (
                    <div className="flex items-center justify-center gap-2 rounded-lg border bg-slate-50 p-3 text-xs text-slate-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Loading more Library items...
                    </div>
                  ) : null}
                </div>
              )}
            </div>
            <div className="border-t bg-slate-50 p-3 text-xs text-slate-500">
              <div className="flex items-center justify-between">
                <span>
                  {panelAssets.length} visible assets
                  {panelTab === "library" && libraryItems.data?.total
                    ? ` / ${libraryItems.data.total} total`
                    : ""}
                </span>
                <a
                  className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
                  href="/media-history"
                  target="_blank"
                  rel="noreferrer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Media History
                </a>
              </div>
            </div>
          </section>
        </aside>
      </div>
      {runawayReviewDialog}
      {previewAutoReviewImage ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={previewAutoReviewImage.title}
          onClick={() => setPreviewAutoReviewImage(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-[92vw] overflow-hidden rounded-md bg-white shadow-2xl"
            onClick={event => event.stopPropagation()}
          >
            <a
              className="absolute right-14 top-2 z-10 inline-flex items-center gap-2 rounded-full bg-white/90 px-3 py-2 text-sm font-medium text-slate-700 shadow hover:bg-white"
              href={previewAutoReviewImage.url}
              download
              target="_blank"
              rel="noreferrer"
              aria-label="ดาวน์โหลดภาพตัวอย่าง"
            >
              <Download className="h-4 w-4" />
              Download
            </a>
            <button
              type="button"
              className="absolute right-2 top-2 z-10 rounded-full bg-white/90 p-2 text-slate-700 shadow hover:bg-white"
              onClick={() => setPreviewAutoReviewImage(null)}
              aria-label="ปิดภาพตัวอย่าง"
            >
              <X className="h-4 w-4" />
            </button>
            <AuthenticatedMediaImage
              src={previewAutoReviewImage.url}
              alt={previewAutoReviewImage.title}
              className="max-h-[90vh] max-w-[92vw] object-contain"
            />
            <div className="absolute inset-x-0 bottom-0 bg-black/60 px-3 py-2 text-sm text-white">
              {previewAutoReviewImage.title}
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
